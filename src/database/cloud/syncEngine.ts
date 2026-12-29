import { localDb } from "../local/db";
import { assertTenantAccess, getServiceAccess } from "../local/serviceAccess";
import {
  DEFAULT_MAX_SYNC_ATTEMPTS,
  computeContentHash,
  computeRetryDelayMs,
  recoverStuckSyncOperations,
  sanitizeSyncPayload,
} from "../local/syncQueueService";
import { createFirestoreSyncAdapter, type CloudSyncAdapter } from "./syncAdapter";
import { firestore } from "./firebase";
import { buildGstNoteNumberKey } from "../../utils/gst";
import type { StoreRole, SyncOperation } from "../../types/domain";

/**
 * Deterministic mapping from local syncQueue entity names (including legacy
 * singular/plural aliases) to Firestore subcollections under `tenants/{tenantId}`.
 */
export const ENTITY_COLLECTION_MAP: Record<string, string> = {
  medicine: "medicines",
  medicines: "medicines",
  batch: "batches",
  batches: "batches",
  stockMovement: "stockMovements",
  stockMovements: "stockMovements",
  sale: "sales",
  sales: "sales",
  saleItem: "saleItems",
  saleItems: "saleItems",
  purchase: "purchases",
  purchases: "purchases",
  purchaseItem: "purchaseItems",
  purchaseItems: "purchaseItems",
  salesReturn: "salesReturns",
  salesReturns: "salesReturns",
  salesReturnItem: "salesReturnItems",
  salesReturnItems: "salesReturnItems",
  purchaseReturn: "purchaseReturns",
  purchaseReturns: "purchaseReturns",
  purchaseReturnItem: "purchaseReturnItems",
  purchaseReturnItems: "purchaseReturnItems",
  paymentLedger: "paymentLedger",
  paymentAllocation: "paymentAllocations",
  paymentAllocations: "paymentAllocations",
  customer: "customers",
  customers: "customers",
  supplier: "suppliers",
  suppliers: "suppliers",
  expense: "expenses",
  expenses: "expenses",
  auditLog: "auditLogs",
  auditLogs: "auditLogs",
  drugLicence: "drugLicences",
  drugLicences: "drugLicences",
  prescription: "prescriptions",
  prescriptions: "prescriptions",
  restrictedRegister: "restrictedRegister",
  gstNote: "gstNotes",
  gstNotes: "gstNotes",
  gstNoteNumber: "gstNoteNumbers",
  gstNoteNumbers: "gstNoteNumbers",
  account: "accounts",
  accounts: "accounts",
  journalEntry: "journalEntries",
  journalEntries: "journalEntries",
  reconciliation: "reconciliations",
  reconciliations: "reconciliations",
  bankStatementLine: "bankStatementLines",
  bankStatementLines: "bankStatementLines",
  reconciliationHistory: "reconciliationHistory",
};

/**
 * Collections that are strictly immutable in Firestore (`allow update, delete: if false`).
 * Sync engine enforces create-once idempotent replay and refuses updates/deletes.
 */
export const IMMUTABLE_COLLECTIONS = new Set<string>([
  "sales",
  "saleItems",
  "purchases",
  "purchaseItems",
  "salesReturns",
  "salesReturnItems",
  "purchaseReturns",
  "purchaseReturnItems",
  "paymentLedger",
  "paymentAllocations",
  "stockMovements",
  "auditLogs",
  "prescriptions",
  "restrictedRegister",
  "gstNotes",
  "gstNoteNumbers",
  "reconciliationHistory",
]);

export interface SyncRunOptions {
  adapter?: CloudSyncAdapter;
  now?: () => number;
  maxAttempts?: number;
  retryBaseMs?: number;
  retryCapMs?: number;
  batchSize?: number;
  /**
   * Role of the active user triggering sync. When omitted, resolved from
   * `assertTenantAccess` (or `getServiceAccess` if available). Operations
   * outside the role's Firestore permissions stay cleanly `pending`.
   */
  actorRole?: StoreRole;
  /**
   * Optional allowlist of entity or collection names (e.g. restricted-sale
   * prerequisites only). Non-matching queued ops are left untouched in `pending`.
   */
  allowedEntities?: string[];
  /**
   * Optional override for isolated unit tests. In production, leave unset so
   * `assertTenantAccess` verifies active user membership and tenant status.
   */
  skipSessionCheck?: boolean;
  /**
   * Set false only if caller already ran `recoverStuckSyncOperations`.
   */
  recoverStuck?: boolean;
  /**
   * Optional cancellation/auth check evaluated before each operation.
   * When it returns false, processing stops cleanly leaving remaining
   * operations safely in `pending` status.
   */
  shouldContinue?: () => boolean;
}

export interface SyncRunResult {
  tenantId: string;
  skippedConcurrent: boolean;
  stoppedEarly?: boolean;
  recovered: number;
  processed: number;
  synced: number;
  retried: number;
  failed: number;
  conflicts: number;
  skippedUnauthorized: number;
  errors: Array<{ id: string; operationId?: string; message: string }>;
}

/**
 * Mirrors Firestore security rules role authorization so a lower-privilege
 * user (e.g. pharmacist during prerequisite checks, or cashier syncing OTC
 * sales) never attempts and permanently fails an owner/manager/pharmacist-only
 * queued operation. Skipped operations remain cleanly `pending`.
 */
const VALID_STORE_SYNC_ROLES = new Set<StoreRole>([
  "owner",
  "manager",
  "pharmacist",
  "cashier",
  "accountant",
  "staff",
]);

export function canRoleSyncOperation(
  role: StoreRole | null | undefined,
  collection: string,
  op: SyncOperation,
): boolean {
  if (!role || role === "super_admin" || !VALID_STORE_SYNC_ROLES.has(role)) {
    return false;
  }
  if (role === "staff") {
    return false;
  }

  if (op.operation === "delete") {
    if (collection === "journalEntries") {
      return role === "owner" || role === "manager" || role === "accountant";
    }
    return role === "owner" || role === "manager";
  }

  switch (collection) {
    case "drugLicences":
      return role === "owner" || role === "manager";
    case "accounts":
    case "journalEntries":
    case "reconciliations":
    case "bankStatementLines":
    case "reconciliationHistory":
      return role === "owner" || role === "manager" || role === "accountant";
    case "batches":
      // Cashiers are blocked from updating batches in Firestore rules;
      // local OTC batch decrements stay pending for owner/manager/pharmacist sync.
      return role === "owner" || role === "manager" || role === "pharmacist";
    case "medicines":
    case "suppliers":
    case "purchases":
    case "purchaseItems":
    case "purchaseReturns":
    case "purchaseReturnItems":
    case "prescriptions":
    case "gstNotes":
      return role === "owner" || role === "manager" || role === "pharmacist";
    case "expenses":
      return role === "owner" || role === "manager" || role === "accountant";
    case "customers":
      return role === "owner" || role === "manager" || role === "cashier";
    case "sales":
    case "saleItems":
    case "salesReturns":
    case "salesReturnItems":
      return (
        role === "owner" ||
        role === "manager" ||
        role === "pharmacist" ||
        role === "cashier"
      );
    case "paymentLedger":
    case "paymentAllocations": {
      if (role === "owner" || role === "manager" || role === "accountant") {
        return true;
      }
      if (role === "cashier") {
        const rec =
          op.payload && typeof op.payload === "object"
            ? (op.payload as Record<string, unknown>)
            : null;
        return collection === "paymentLedger"
          ? rec?.partyType === "customer"
          : rec?.partyType === "customer" || rec?.partyType === undefined;
      }
      return false;
    }
    case "stockMovements": {
      if (role === "owner" || role === "manager" || role === "pharmacist") {
        return true;
      }
      if (role === "cashier") {
        const rec =
          op.payload && typeof op.payload === "object"
            ? (op.payload as Record<string, unknown>)
            : null;
        const qtyChange =
          typeof rec?.quantityChange === "number" ? rec.quantityChange : 0;
        return (
          (rec?.type === "sale" && qtyChange < 0) ||
          (rec?.type === "return" && qtyChange > 0)
        );
      }
      return false;
    }
    case "auditLogs":
      return (
        role === "owner" ||
        role === "manager" ||
        role === "pharmacist" ||
        role === "cashier" ||
        role === "accountant"
      );
    default:
      return role === "owner" || role === "manager";
  }
}

const activeSyncs = new Map<string, Promise<SyncRunResult>>();

function isNonRetryableError(err: unknown): boolean {
  const code =
    typeof err === "object" && err !== null && "code" in err
      ? String((err as { code?: unknown }).code)
      : "";
  return (
    code === "permission-denied" ||
    code === "invalid-argument" ||
    code === "failed-precondition" ||
    code === "unauthenticated"
  );
}

function isPermissionDeniedCode(code?: string): boolean {
  if (!code) return false;
  const normalized = code.trim().toLowerCase();
  return (
    normalized === "permission-denied" ||
    normalized === "firestore/permission-denied"
  );
}

/**
 * Safely requeues previously stranded `paymentLedger` / `paymentAllocations`
 * operations that failed with `permission-denied` (e.g. from earlier role
 * mismatches or mid-flight role changes) when an authorized role runs sync.
 *
 * Safeguards:
 * - Never deletes or discards queued records.
 * - Never touches conflict records (`conflictReason` present).
 * - Only requeues operations the active role is explicitly authorized to sync.
 * - Preserves `operationId`, `recordId`, `payload`, and `contentHash`.
 * - Runs at most once automatically per stranded operation to prevent retry loops.
 */
export async function requeueStrandedFinancialOperations(
  tenantId: string,
  role: StoreRole | null | undefined,
  now = Date.now(),
): Promise<number> {
  if (!tenantId?.trim() || !role || role === "super_admin") return 0;

  const failedOps = await localDb.syncQueue
    .where("[tenantId+status]")
    .equals([tenantId, "failed"])
    .toArray();

  const recoverable = failedOps.filter((op) => {
    if (op.conflictReason) return false;
    if (op.permissionRecoveryAttempted) return false;
    if (!isPermissionDeniedCode(op.lastErrorCode)) return false;
    const collection = ENTITY_COLLECTION_MAP[op.entity] ?? op.entity;
    if (collection !== "paymentLedger" && collection !== "paymentAllocations") {
      return false;
    }
    return canRoleSyncOperation(role, collection, op);
  });

  if (recoverable.length === 0) return 0;

  await localDb.transaction("rw", localDb.syncQueue, async () => {
    for (const op of recoverable) {
      await localDb.syncQueue.put({
        ...op,
        status: "pending",
        attempts: 0,
        nextRetryAt: now,
        updatedAt: now,
        lastError: undefined,
        lastErrorCode: undefined,
        permissionRecoveryAttempted: true,
      });
    }
  });

  return recoverable.length;
}

function getErrorInfo(err: unknown): { message: string; code?: string } {
  if (err instanceof Error) {
    const code =
      "code" in err && typeof (err as { code?: unknown }).code === "string"
        ? ((err as { code: string }).code)
        : undefined;
    return { message: err.message || "Unknown sync error.", code };
  }
  return { message: String(err || "Unknown sync error.") };
}

function resolveDocPath(tenantId: string, collection: string, recordId: string): string {
  if (!tenantId.trim() || !recordId.trim()) {
    throw new Error("Invalid sync target path.");
  }
  return `tenants/${tenantId}/${collection}/${recordId}`;
}

async function executeSingleOperation(
  op: SyncOperation,
  activeTenantId: string,
  adapter: CloudSyncAdapter,
  now: number,
): Promise<
  | { outcome: "synced" }
  | { outcome: "conflict"; reason: string }
> {
  if (op.tenantId !== activeTenantId) {
    return {
      outcome: "conflict",
      reason: `Tenant mismatch: queued op belongs to ${op.tenantId}, active store is ${activeTenantId}.`,
    };
  }

  const collection = ENTITY_COLLECTION_MAP[op.entity];
  if (!collection) {
    return {
      outcome: "conflict",
      reason: `Unsupported sync entity: "${op.entity}".`,
    };
  }

  const isImmutable = IMMUTABLE_COLLECTIONS.has(collection);
  const sanitized = sanitizeSyncPayload(op.payload);

  // Backward compatibility: legacy `salesService` enqueued `saleItems` as an array.
  if (collection === "saleItems" && Array.isArray(sanitized)) {
    for (const item of sanitized) {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        return { outcome: "conflict", reason: "Invalid saleItem array element." };
      }
      const record = item as Record<string, unknown>;
      if (
        record.schedule === "H" ||
        record.schedule === "H1" ||
        record.schedule === "X" ||
        Boolean(record.restrictedRegisterId)
      ) {
        return {
          outcome: "conflict",
          reason:
            "Restricted sale items cannot sync as separate documents; complete them via online atomic restricted-sale commit.",
        };
      }
      if (typeof record.tenantId === "string" && record.tenantId !== activeTenantId) {
        return {
          outcome: "conflict",
          reason: `Cross-tenant sync rejected: record tenantId (${record.tenantId}) !== op tenantId (${activeTenantId}).`,
        };
      }
      const itemId = typeof record.id === "string" ? record.id : "";
      if (!itemId) {
        return { outcome: "conflict", reason: "Sale item missing id." };
      }
      const path = resolveDocPath(activeTenantId, collection, itemId);
      const result = await adapter.createDocumentIfAbsent(
        path,
        record,
        computeContentHash(record),
      );
      if (result.status === "conflict") {
        return { outcome: "conflict", reason: result.reason };
      }
    }
    return { outcome: "synced" };
  }

  if (!sanitized || typeof sanitized !== "object" || Array.isArray(sanitized)) {
    return {
      outcome: "conflict",
      reason: "Sync payload must be an object.",
    };
  }

  const record = sanitized as Record<string, unknown>;
  if (typeof record.tenantId === "string" && record.tenantId !== activeTenantId) {
    return {
      outcome: "conflict",
      reason: `Cross-tenant sync rejected: record tenantId (${record.tenantId}) !== op tenantId (${activeTenantId}).`,
    };
  }

  // Pilot fail-closed guard: NEVER upload restricted H/H1/X register rows,
  // restricted sale items, or unverified restricted sales through separate-doc sync.
  if (collection === "restrictedRegister") {
    return {
      outcome: "conflict",
      reason:
        "Restricted register entries must be committed atomically with their sale online and cannot sync as separate documents.",
    };
  }
  if (
    collection === "saleItems" &&
    (record.schedule === "H" ||
      record.schedule === "H1" ||
      record.schedule === "X" ||
      Boolean(record.restrictedRegisterId))
  ) {
    return {
      outcome: "conflict",
      reason:
        "Restricted sale items must be committed atomically with their sale online and cannot sync as separate documents.",
    };
  }
  if (
    collection === "sales" &&
    record.cloudAuthStatus === "pending_cloud_verification"
  ) {
    return {
      outcome: "conflict",
      reason:
        "Unverified/offline restricted sale cannot sync separately; online atomic cloud authorization is required.",
    };
  }
  if (collection === "gstNoteNumbers") {
    return {
      outcome: "conflict",
      reason:
        "GST note number reservations must be committed atomically with their gstNote.",
    };
  }

  if (isImmutable && op.operation !== "create") {
    return {
      outcome: "conflict",
      reason: `Immutable collection "${collection}" does not allow "${op.operation}" operations. Use a reversal or adjustment record instead.`,
    };
  }

  const path = resolveDocPath(activeTenantId, collection, op.recordId);
  const hash = computeContentHash(record);

  if (collection === "gstNotes" && op.operation === "create") {
    const noteType =
      record.noteType === "credit_note" || record.noteType === "debit_note"
        ? record.noteType
        : null;
    const financialYear =
      typeof record.financialYear === "string" ? record.financialYear.trim() : "";
    const noteNumber =
      typeof record.noteNumber === "string" ? record.noteNumber.trim().toUpperCase() : "";
    const createdBy =
      typeof record.createdBy === "string" ? record.createdBy.trim() : "";
    const createdAt =
      typeof record.createdAt === "number" ? record.createdAt : now;
    if (!noteType || !financialYear || !noteNumber || !createdBy) {
      return {
        outcome: "conflict",
        reason:
          "GST note is missing required fields (noteType, financialYear, noteNumber, or createdBy) for atomic number reservation.",
      };
    }
    const numberKey = buildGstNoteNumberKey(noteType, financialYear, noteNumber);
    if (!adapter.commitGstNoteWithNumberReservation) {
      return {
        outcome: "conflict",
        reason:
          "Cloud sync adapter does not support atomic GST note number reservation.",
      };
    }
    const result = await adapter.commitGstNoteWithNumberReservation(
      path,
      record,
      hash,
      {
        tenantId: activeTenantId,
        noteId: op.recordId,
        noteNumber,
        financialYear,
        noteType,
        numberKey,
        createdAt,
        createdBy,
      },
    );
    if (result.status === "conflict") {
      return { outcome: "conflict", reason: result.reason };
    }
    return { outcome: "synced" };
  }

  if (op.operation === "create" || isImmutable) {
    const result = await adapter.createDocumentIfAbsent(path, record, hash);
    if (result.status === "conflict") {
      return { outcome: "conflict", reason: result.reason };
    }
    return { outcome: "synced" };
  }

  if (op.operation === "update") {
    const localUpdatedAt =
      typeof record.updatedAt === "number" ? record.updatedAt : now;
    const result = await adapter.updateDocumentSafe(
      path,
      record,
      hash,
      localUpdatedAt,
    );
    if (result.status === "conflict") {
      return { outcome: "conflict", reason: result.reason };
    }
    return { outcome: "synced" };
  }

  if (op.operation === "delete") {
    await adapter.deleteDocument(path);
    return { outcome: "synced" };
  }

  return {
    outcome: "conflict",
    reason: `Unknown sync operation type "${String(op.operation)}".`,
  };
}

/**
 * Processes pending sync operations for a single tenant with:
 * - Single-flight concurrency guard per tenant
 * - Stuck `syncing` recovery on startup
 * - Strict tenant isolation
 * - Transactional create-once idempotency for immutable financial/stock/audit records
 * - Timestamp conflict checks for mutable master records
 * - Bounded exponential backoff retries and partial failure isolation
 * - Never marks an operation `synced` before cloud confirmation
 */
export async function syncPendingOperations(
  tenantId: string,
  options: SyncRunOptions = {},
): Promise<SyncRunResult> {
  const cleanTenantId = tenantId?.trim();
  if (!cleanTenantId) {
    throw new Error("A valid tenantId is required to run sync.");
  }

  let effectiveRole: StoreRole | null = options.actorRole ?? null;
  if (!options.skipSessionCheck) {
    const access = assertTenantAccess(cleanTenantId, "Overview", "view");
    if (!effectiveRole) {
      effectiveRole = access.role;
    }
  } else if (!effectiveRole) {
    try {
      const access = getServiceAccess();
      if (access.tenantId === cleanTenantId) {
        effectiveRole = access.role;
      }
    } catch {
      // Isolated unit test without active session.
    }
  }

  const allowedCollectionSet = options.allowedEntities
    ? new Set(
        options.allowedEntities.map(
          (entry) => ENTITY_COLLECTION_MAP[entry] ?? entry,
        ),
      )
    : null;

  if (activeSyncs.has(cleanTenantId)) {
    return {
      tenantId: cleanTenantId,
      skippedConcurrent: true,
      recovered: 0,
      processed: 0,
      synced: 0,
      retried: 0,
      failed: 0,
      conflicts: 0,
      skippedUnauthorized: 0,
      errors: [],
    };
  }

  const adapter =
    options.adapter ??
    (firestore ? createFirestoreSyncAdapter(firestore) : null);

  if (!adapter) {
    throw new Error("Cloud sync is unavailable: Firestore is not initialized.");
  }

  const getNow = options.now ?? (() => Date.now());
  const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_SYNC_ATTEMPTS;
  const batchSize = Math.max(1, Math.min(200, options.batchSize ?? 50));

  const runPromise = (async (): Promise<SyncRunResult> => {
    const startNow = getNow();
    const recovered =
      options.recoverStuck === false
        ? 0
        : await recoverStuckSyncOperations(cleanTenantId, startNow);

    if (effectiveRole && options.recoverStuck !== false) {
      await requeueStrandedFinancialOperations(
        cleanTenantId,
        effectiveRole,
        startNow,
      );
    }

    const pendingAll = await localDb.syncQueue
      .where("[tenantId+status]")
      .equals([cleanTenantId, "pending"])
      .toArray();

    const dueOps = pendingAll
      .filter((op) => !op.nextRetryAt || op.nextRetryAt <= startNow)
      .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
      .slice(0, batchSize);

    // Deduplicate identical operationIds inside the same run batch so duplicate
    // local queue rows replay cleanly against cloud create-once semantics.
    const result: SyncRunResult = {
      tenantId: cleanTenantId,
      skippedConcurrent: false,
      recovered,
      processed: 0,
      synced: 0,
      retried: 0,
      failed: 0,
      conflicts: 0,
      skippedUnauthorized: 0,
      errors: [],
    };

    const handledOpIds = new Set<string>();
    const allPendingForPairing = pendingAll;

    const findJournalReversalPair = (
      op: SyncOperation,
    ): { createOp: SyncOperation; updateOp: SyncOperation } | null => {
      const opCollection = ENTITY_COLLECTION_MAP[op.entity] ?? op.entity;
      if (opCollection !== "journalEntries") return null;
      const sanitized = sanitizeSyncPayload(op.payload);
      if (!sanitized || typeof sanitized !== "object" || Array.isArray(sanitized)) {
        return null;
      }
      const rec = sanitized as Record<string, unknown>;

      if (
        op.operation === "create" &&
        rec.sourceType === "reversal" &&
        typeof rec.reversedEntryId === "string" &&
        rec.reversedEntryId.trim()
      ) {
        const targetId = rec.reversedEntryId.trim();
        const partner =
          dueOps.find(
            (c) =>
              !handledOpIds.has(c.id) &&
              c.id !== op.id &&
              (ENTITY_COLLECTION_MAP[c.entity] ?? c.entity) === "journalEntries" &&
              c.operation === "update" &&
              c.recordId === targetId &&
              typeof (sanitizeSyncPayload(c.payload) as Record<string, unknown> | null)
                ?.reversalEntryId === "string" &&
              (sanitizeSyncPayload(c.payload) as Record<string, unknown>).status ===
                "reversed" &&
              (sanitizeSyncPayload(c.payload) as Record<string, unknown>)
                .reversalEntryId === op.recordId,
          ) ??
          allPendingForPairing.find(
            (c) =>
              !handledOpIds.has(c.id) &&
              c.id !== op.id &&
              (ENTITY_COLLECTION_MAP[c.entity] ?? c.entity) === "journalEntries" &&
              c.operation === "update" &&
              c.recordId === targetId &&
              (sanitizeSyncPayload(c.payload) as Record<string, unknown> | null)?.status ===
                "reversed" &&
              (sanitizeSyncPayload(c.payload) as Record<string, unknown> | null)
                ?.reversalEntryId === op.recordId,
          );
        return partner ? { createOp: op, updateOp: partner } : null;
      }

      if (
        op.operation === "update" &&
        rec.status === "reversed" &&
        typeof rec.reversalEntryId === "string" &&
        rec.reversalEntryId.trim()
      ) {
        const reversalId = rec.reversalEntryId.trim();
        const partner =
          dueOps.find(
            (c) =>
              !handledOpIds.has(c.id) &&
              c.id !== op.id &&
              (ENTITY_COLLECTION_MAP[c.entity] ?? c.entity) === "journalEntries" &&
              c.operation === "create" &&
              c.recordId === reversalId &&
              (sanitizeSyncPayload(c.payload) as Record<string, unknown> | null)
                ?.sourceType === "reversal" &&
              (sanitizeSyncPayload(c.payload) as Record<string, unknown> | null)
                ?.reversedEntryId === op.recordId,
          ) ??
          allPendingForPairing.find(
            (c) =>
              !handledOpIds.has(c.id) &&
              c.id !== op.id &&
              (ENTITY_COLLECTION_MAP[c.entity] ?? c.entity) === "journalEntries" &&
              c.operation === "create" &&
              c.recordId === reversalId &&
              (sanitizeSyncPayload(c.payload) as Record<string, unknown> | null)
                ?.sourceType === "reversal" &&
              (sanitizeSyncPayload(c.payload) as Record<string, unknown> | null)
                ?.reversedEntryId === op.recordId,
          );
        return partner ? { createOp: partner, updateOp: op } : null;
      }

      return null;
    };

    for (const op of dueOps) {
      if (handledOpIds.has(op.id)) {
        continue;
      }
      if (options.shouldContinue && !options.shouldContinue()) {
        result.stoppedEarly = true;
        break;
      }
      if (!options.skipSessionCheck) {
        try {
          const access = assertTenantAccess(cleanTenantId, "Overview", "view");
          if (effectiveRole && access.role !== effectiveRole) {
            result.stoppedEarly = true;
            break;
          }
        } catch {
          result.stoppedEarly = true;
          break;
        }
      }

      const collection = ENTITY_COLLECTION_MAP[op.entity] ?? op.entity;
      if (allowedCollectionSet && !allowedCollectionSet.has(collection)) {
        result.skippedUnauthorized += 1;
        continue;
      }
      if (!canRoleSyncOperation(effectiveRole, collection, op)) {
        result.skippedUnauthorized += 1;
        continue;
      }

      const reversalPair =
        adapter.commitJournalReversalPair ? findJournalReversalPair(op) : null;

      if (reversalPair && adapter.commitJournalReversalPair) {
        const { createOp, updateOp } = reversalPair;
        handledOpIds.add(createOp.id);
        handledOpIds.add(updateOp.id);

        const attemptNow = getNow();
        const revRecord = sanitizeSyncPayload(createOp.payload) as Record<string, unknown>;
        const origRecord = sanitizeSyncPayload(updateOp.payload) as Record<string, unknown>;

        if (
          createOp.tenantId !== cleanTenantId ||
          updateOp.tenantId !== cleanTenantId ||
          (typeof revRecord.tenantId === "string" && revRecord.tenantId !== cleanTenantId) ||
          (typeof origRecord.tenantId === "string" && origRecord.tenantId !== cleanTenantId)
        ) {
          const reason = `Tenant mismatch on paired journal reversal (${createOp.id}, ${updateOp.id}).`;
          const failNow = getNow();
          for (const pairOp of [createOp, updateOp]) {
            const pairAttempt = (pairOp.attempts ?? 0) + 1;
            result.processed += 1;
            await localDb.syncQueue.put({
              ...pairOp,
              operationId: pairOp.operationId || `legacy:${pairOp.id}`,
              status: "failed",
              attempts: pairAttempt,
              updatedAt: failNow,
              nextRetryAt: undefined,
              lastError: reason,
              lastErrorCode: "conflict",
              conflictReason: reason,
            });
            result.failed += 1;
            result.conflicts += 1;
            result.errors.push({
              id: pairOp.id,
              operationId: pairOp.operationId || `legacy:${pairOp.id}`,
              message: reason,
            });
          }
          continue;
        }

        const revSyncing: SyncOperation = {
          ...createOp,
          operationId: createOp.operationId || `legacy:${createOp.id}`,
          status: "syncing",
          attempts: (createOp.attempts ?? 0) + 1,
          updatedAt: attemptNow,
        };
        const origSyncing: SyncOperation = {
          ...updateOp,
          operationId: updateOp.operationId || `legacy:${updateOp.id}`,
          status: "syncing",
          attempts: (updateOp.attempts ?? 0) + 1,
          updatedAt: attemptNow,
        };
        result.processed += 2;
        await localDb.syncQueue.put(revSyncing);
        await localDb.syncQueue.put(origSyncing);

        try {
          const revPath = resolveDocPath(cleanTenantId, "journalEntries", createOp.recordId);
          const origPath = resolveDocPath(cleanTenantId, "journalEntries", updateOp.recordId);
          const pairOutcome = await adapter.commitJournalReversalPair(
            revPath,
            revRecord,
            computeContentHash(revRecord),
            origPath,
            origRecord,
            computeContentHash(origRecord),
          );
          const doneNow = getNow();
          if (pairOutcome.status === "conflict") {
            for (const pairOp of [revSyncing, origSyncing]) {
              await localDb.syncQueue.put({
                ...pairOp,
                status: "failed",
                updatedAt: doneNow,
                nextRetryAt: undefined,
                lastError: pairOutcome.reason,
                lastErrorCode: "conflict",
                conflictReason: pairOutcome.reason,
              });
              result.failed += 1;
              result.conflicts += 1;
              result.errors.push({
                id: pairOp.id,
                operationId: pairOp.operationId,
                message: pairOutcome.reason,
              });
            }
          } else {
            for (const pairOp of [revSyncing, origSyncing]) {
              await localDb.syncQueue.put({
                ...pairOp,
                status: "synced",
                syncedAt: doneNow,
                updatedAt: doneNow,
                nextRetryAt: undefined,
                lastError: undefined,
                lastErrorCode: undefined,
                conflictReason: undefined,
              });
              result.synced += 1;
            }
          }
        } catch (err) {
          const failNow = getNow();
          const { message, code } = getErrorInfo(err);
          const nonRetryable = isNonRetryableError(err);
          for (const pairOp of [revSyncing, origSyncing]) {
            const permanent = nonRetryable || pairOp.attempts >= maxAttempts;
            if (permanent) {
              await localDb.syncQueue.put({
                ...pairOp,
                status: "failed",
                updatedAt: failNow,
                nextRetryAt: undefined,
                lastError: message,
                lastErrorCode: code,
              });
              result.failed += 1;
            } else {
              const delayMs = computeRetryDelayMs(pairOp.attempts, {
                baseMs: options.retryBaseMs,
                capMs: options.retryCapMs,
              });
              await localDb.syncQueue.put({
                ...pairOp,
                status: "pending",
                updatedAt: failNow,
                nextRetryAt: failNow + delayMs,
                lastError: message,
                lastErrorCode: code,
              });
              result.retried += 1;
            }
            result.errors.push({
              id: pairOp.id,
              operationId: pairOp.operationId,
              message,
            });
          }
        }
        continue;
      }

      handledOpIds.add(op.id);
      const attemptNow = getNow();
      const attemptNumber = (op.attempts ?? 0) + 1;
      result.processed += 1;

      const syncingOp: SyncOperation = {
        ...op,
        operationId: op.operationId || `legacy:${op.id}`,
        status: "syncing",
        attempts: attemptNumber,
        updatedAt: attemptNow,
      };

      await localDb.syncQueue.put(syncingOp);

      try {
        const execResult = await executeSingleOperation(
          syncingOp,
          cleanTenantId,
          adapter,
          attemptNow,
        );

        const doneNow = getNow();
        if (execResult.outcome === "synced") {
          await localDb.syncQueue.put({
            ...syncingOp,
            status: "synced",
            syncedAt: doneNow,
            updatedAt: doneNow,
            nextRetryAt: undefined,
            lastError: undefined,
            lastErrorCode: undefined,
            conflictReason: undefined,
          });
          result.synced += 1;
        } else {
          await localDb.syncQueue.put({
            ...syncingOp,
            status: "failed",
            updatedAt: doneNow,
            nextRetryAt: undefined,
            lastError: execResult.reason,
            lastErrorCode: "conflict",
            conflictReason: execResult.reason,
          });
          result.failed += 1;
          result.conflicts += 1;
          result.errors.push({
            id: op.id,
            operationId: syncingOp.operationId,
            message: execResult.reason,
          });
        }
      } catch (err) {
        const failNow = getNow();
        const { message, code } = getErrorInfo(err);
        const permanent = isNonRetryableError(err) || attemptNumber >= maxAttempts;

        if (permanent) {
          await localDb.syncQueue.put({
            ...syncingOp,
            status: "failed",
            updatedAt: failNow,
            nextRetryAt: undefined,
            lastError: message,
            lastErrorCode: code,
          });
          result.failed += 1;
        } else {
          const delayMs = computeRetryDelayMs(attemptNumber, {
            baseMs: options.retryBaseMs,
            capMs: options.retryCapMs,
          });
          await localDb.syncQueue.put({
            ...syncingOp,
            status: "pending",
            updatedAt: failNow,
            nextRetryAt: failNow + delayMs,
            lastError: message,
            lastErrorCode: code,
          });
          result.retried += 1;
        }

        result.errors.push({
          id: op.id,
          operationId: syncingOp.operationId,
          message,
        });
      }
    }

    return result;
  })();

  activeSyncs.set(cleanTenantId, runPromise);
  try {
    return await runPromise;
  } finally {
    if (activeSyncs.get(cleanTenantId) === runPromise) {
      activeSyncs.delete(cleanTenantId);
    }
  }
}

export function isSyncInProgress(tenantId: string): boolean {
  return activeSyncs.has(tenantId);
}

export function waitForActiveSync(tenantId: string): Promise<SyncRunResult | null> {
  return activeSyncs.get(tenantId.trim()) ?? Promise.resolve(null);
}
