import "../local/returnsDatabase";

import {
  collection,
  documentId,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  where,
  type Firestore,
  type QueryConstraint,
} from "firebase/firestore";

import { localDb } from "../local/db";
import { assertTenantAccess } from "../local/serviceAccess";
import { computeContentHash, sanitizeSyncPayload } from "../local/syncQueueService";
import { firestore } from "./firebase";
import { ENTITY_COLLECTION_MAP, IMMUTABLE_COLLECTIONS } from "./syncEngine";
import type {
  StoreRole,
  SyncCheckpointRecord,
  SyncConflictReason,
  SyncConflictRecord,
  SyncConflictResolution,
} from "../../types/domain";

export const INBOUND_DEFAULT_PAGE_SIZE = 100;
export const INBOUND_MAX_PAGES_PER_RUN = 5;

export interface InboundCollectionSpec {
  collection: string;
  table: string;
  cursorField: "updatedAt" | "createdAt";
  immutable: boolean;
  /**
   * Collections whose quantities, balances, or workflow states must never be
   * silently overwritten by last-write-wins during inbound sync.
   */
  neverLastWriteWins: boolean;
  allowedRoles: ReadonlyArray<Exclude<StoreRole, "super_admin">>;
  /** For cashier queries where Firestore rules require partyType == "customer". */
  cashierCustomerScoped?: boolean;
}

export const INBOUND_COLLECTION_SPECS: ReadonlyArray<InboundCollectionSpec> = [
  {
    collection: "medicines",
    table: "medicines",
    cursorField: "updatedAt",
    immutable: false,
    neverLastWriteWins: false,
    allowedRoles: ["owner", "manager", "pharmacist", "cashier", "accountant", "staff"],
  },
  {
    collection: "batches",
    table: "batches",
    cursorField: "updatedAt",
    immutable: false,
    neverLastWriteWins: true,
    allowedRoles: ["owner", "manager", "pharmacist", "cashier", "accountant", "staff"],
  },
  {
    collection: "customers",
    table: "customers",
    cursorField: "updatedAt",
    immutable: false,
    neverLastWriteWins: false,
    allowedRoles: ["owner", "manager", "pharmacist", "cashier", "accountant"],
  },
  {
    collection: "suppliers",
    table: "suppliers",
    cursorField: "updatedAt",
    immutable: false,
    neverLastWriteWins: false,
    allowedRoles: ["owner", "manager", "pharmacist", "accountant"],
  },
  {
    collection: "expenses",
    table: "expenses",
    cursorField: "updatedAt",
    immutable: false,
    neverLastWriteWins: false,
    allowedRoles: ["owner", "manager", "accountant"],
  },
  {
    collection: "drugLicences",
    table: "drugLicences",
    cursorField: "updatedAt",
    immutable: false,
    neverLastWriteWins: false,
    allowedRoles: ["owner", "manager", "pharmacist", "accountant"],
  },
  {
    collection: "accounts",
    table: "accounts",
    cursorField: "updatedAt",
    immutable: false,
    neverLastWriteWins: false,
    allowedRoles: ["owner", "manager", "pharmacist", "accountant"],
  },
  {
    collection: "journalEntries",
    table: "journalEntries",
    cursorField: "updatedAt",
    immutable: false,
    neverLastWriteWins: true,
    allowedRoles: ["owner", "manager", "pharmacist", "accountant"],
  },
  {
    collection: "reconciliations",
    table: "reconciliations",
    cursorField: "updatedAt",
    immutable: false,
    neverLastWriteWins: true,
    allowedRoles: ["owner", "manager", "accountant"],
  },
  {
    collection: "bankStatementLines",
    table: "bankStatementLines",
    cursorField: "updatedAt",
    immutable: false,
    neverLastWriteWins: false,
    allowedRoles: ["owner", "manager", "accountant"],
  },
  {
    collection: "stockMovements",
    table: "stockMovements",
    cursorField: "createdAt",
    immutable: true,
    neverLastWriteWins: true,
    allowedRoles: ["owner", "manager", "pharmacist", "accountant"],
  },
  {
    collection: "sales",
    table: "sales",
    cursorField: "createdAt",
    immutable: true,
    neverLastWriteWins: true,
    allowedRoles: ["owner", "manager", "pharmacist", "cashier", "accountant"],
  },
  {
    collection: "saleItems",
    table: "saleItems",
    cursorField: "createdAt",
    immutable: true,
    neverLastWriteWins: true,
    allowedRoles: ["owner", "manager", "pharmacist", "cashier", "accountant"],
  },
  {
    collection: "purchases",
    table: "purchases",
    cursorField: "createdAt",
    immutable: true,
    neverLastWriteWins: true,
    allowedRoles: ["owner", "manager", "pharmacist", "accountant"],
  },
  {
    collection: "purchaseItems",
    table: "purchaseItems",
    cursorField: "createdAt",
    immutable: true,
    neverLastWriteWins: true,
    allowedRoles: ["owner", "manager", "pharmacist", "accountant"],
  },
  {
    collection: "salesReturns",
    table: "salesReturns",
    cursorField: "createdAt",
    immutable: true,
    neverLastWriteWins: true,
    allowedRoles: ["owner", "manager", "pharmacist", "cashier", "accountant"],
  },
  {
    collection: "salesReturnItems",
    table: "salesReturnItems",
    cursorField: "createdAt",
    immutable: true,
    neverLastWriteWins: true,
    allowedRoles: ["owner", "manager", "pharmacist", "cashier", "accountant"],
  },
  {
    collection: "purchaseReturns",
    table: "purchaseReturns",
    cursorField: "createdAt",
    immutable: true,
    neverLastWriteWins: true,
    allowedRoles: ["owner", "manager", "pharmacist", "accountant"],
  },
  {
    collection: "purchaseReturnItems",
    table: "purchaseReturnItems",
    cursorField: "createdAt",
    immutable: true,
    neverLastWriteWins: true,
    allowedRoles: ["owner", "manager", "pharmacist", "accountant"],
  },
  {
    collection: "paymentLedger",
    table: "paymentLedger",
    cursorField: "createdAt",
    immutable: true,
    neverLastWriteWins: true,
    allowedRoles: ["owner", "manager", "cashier", "accountant"],
    cashierCustomerScoped: true,
  },
  {
    collection: "paymentAllocations",
    table: "paymentAllocations",
    cursorField: "createdAt",
    immutable: true,
    neverLastWriteWins: true,
    allowedRoles: ["owner", "manager", "cashier", "accountant"],
    cashierCustomerScoped: true,
  },
  {
    collection: "prescriptions",
    table: "prescriptions",
    cursorField: "createdAt",
    immutable: true,
    neverLastWriteWins: true,
    allowedRoles: ["owner", "manager", "pharmacist", "cashier", "accountant"],
  },
  {
    collection: "restrictedRegister",
    table: "restrictedRegister",
    cursorField: "createdAt",
    immutable: true,
    neverLastWriteWins: true,
    allowedRoles: ["owner", "manager", "pharmacist", "accountant"],
  },
  {
    collection: "gstNotes",
    table: "gstNotes",
    cursorField: "createdAt",
    immutable: true,
    neverLastWriteWins: true,
    allowedRoles: ["owner", "manager", "pharmacist", "cashier", "accountant"],
  },
  {
    collection: "reconciliationHistory",
    table: "reconciliationHistory",
    cursorField: "createdAt",
    immutable: true,
    neverLastWriteWins: true,
    allowedRoles: ["owner", "manager", "accountant"],
  },
  {
    collection: "auditLogs",
    table: "auditLogs",
    cursorField: "createdAt",
    immutable: true,
    neverLastWriteWins: true,
    allowedRoles: ["owner", "manager"],
  },
];

const SPEC_BY_COLLECTION = new Map(
  INBOUND_COLLECTION_SPECS.map((spec) => [spec.collection, spec]),
);

/**
 * Returns the exact tenant subcollections a given role is permitted to read
 * under `firestore.rules`. Super Admin and unknown roles receive an empty list.
 */
export function getReadableCollectionsForRole(
  role: StoreRole | null | undefined,
): InboundCollectionSpec[] {
  if (!role || role === "super_admin") return [];
  return INBOUND_COLLECTION_SPECS.filter((spec) =>
    spec.allowedRoles.includes(role),
  );
}

export interface InboundFetchPageParams {
  tenantId: string;
  collectionName: string;
  cursorField: "updatedAt" | "createdAt";
  afterCursor: number;
  afterDocId?: string;
  pageSize: number;
  /** When true, applies `where("partyType", "==", "customer")` to satisfy cashier rules. */
  customerOnly?: boolean;
}

export interface InboundFetchPageResult {
  docs: Array<{ id: string; data: Record<string, unknown> }>;
  hasMore: boolean;
}

export interface InboundSyncAdapter {
  fetchPage(params: InboundFetchPageParams): Promise<InboundFetchPageResult>;
}

/**
 * Real Firestore adapter for bounded, checkpoint-resumable inbound reads.
 * Never attaches unbounded listeners or fetches full tenant history at once.
 */
export function createFirestoreInboundAdapter(db: Firestore): InboundSyncAdapter {
  return {
    async fetchPage(params) {
      const colRef = collection(db, "tenants", params.tenantId, params.collectionName);
      const constraints: QueryConstraint[] = [];

      if (params.customerOnly) {
        constraints.push(where("partyType", "==", "customer"));
      }

      constraints.push(orderBy(params.cursorField, "asc"));
      constraints.push(orderBy(documentId(), "asc"));

      if (params.afterCursor > 0 && params.afterDocId) {
        constraints.push(startAfter(params.afterCursor, params.afterDocId));
      } else if (params.afterCursor > 0) {
        constraints.push(where(params.cursorField, ">=", params.afterCursor));
      }

      constraints.push(limit(params.pageSize + 1));

      const snapshot = await getDocs(query(colRef, ...constraints));
      const allDocs = snapshot.docs.map((snap) => ({
        id: snap.id,
        data: snap.data() as Record<string, unknown>,
      }));

      const hasMore = allDocs.length > params.pageSize;
      return {
        docs: hasMore ? allDocs.slice(0, params.pageSize) : allDocs,
        hasMore,
      };
    },
  };
}

export interface InboundSyncOptions {
  adapter?: InboundSyncAdapter;
  actorRole?: StoreRole;
  collections?: string[];
  pageSize?: number;
  maxPagesPerCollection?: number;
  now?: () => number;
  skipSessionCheck?: boolean;
  shouldContinue?: () => boolean;
}

export interface InboundSyncResult {
  tenantId: string;
  skippedConcurrent: boolean;
  stoppedEarly: boolean;
  collectionsChecked: number;
  fetched: number;
  inserted: number;
  updated: number;
  unchanged: number;
  conflictsCreated: number;
  rejected: number;
  errors: Array<{ collection: string; message: string; code?: string }>;
}

const activeInboundSyncs = new Map<string, Promise<InboundSyncResult>>();

function checkpointKey(tenantId: string, collectionName: string): string {
  return `${tenantId}::${collectionName}`;
}

function conflictKey(tenantId: string, collectionName: string, recordId: string): string {
  return `${tenantId}::${collectionName}::${recordId}`;
}

function readTimestamp(data: Record<string, unknown>, field: "updatedAt" | "createdAt"): number {
  const val = data[field];
  if (typeof val === "number" && Number.isFinite(val) && val > 0) {
    return val;
  }
  const fallback = data.createdAt ?? data.updatedAt;
  if (typeof fallback === "number" && Number.isFinite(fallback) && fallback > 0) {
    return fallback;
  }
  return 0;
}

async function recordConflict(input: {
  tenantId: string;
  collection: string;
  recordId: string;
  reason: SyncConflictReason;
  message: string;
  localSnapshot?: Record<string, unknown>;
  remoteSnapshot?: Record<string, unknown>;
  localHash?: string;
  remoteHash?: string;
  localUpdatedAt?: number;
  remoteUpdatedAt?: number;
  now: number;
}): Promise<boolean> {
  const id = conflictKey(input.tenantId, input.collection, input.recordId);
  const existing = await localDb.syncConflicts.get(id);

  // Deduplicate identical open conflicts so repeated snapshots don't spam the UI.
  if (
    existing &&
    existing.status === "open" &&
    existing.reason === input.reason &&
    existing.remoteHash === input.remoteHash &&
    existing.localHash === input.localHash
  ) {
    return false;
  }

  const record: SyncConflictRecord = {
    id,
    tenantId: input.tenantId,
    collection: input.collection,
    recordId: input.recordId,
    reason: input.reason,
    message: input.message,
    localSnapshot: input.localSnapshot
      ? (sanitizeSyncPayload(input.localSnapshot) as Record<string, unknown>)
      : undefined,
    remoteSnapshot: input.remoteSnapshot
      ? (sanitizeSyncPayload(input.remoteSnapshot) as Record<string, unknown>)
      : undefined,
    localHash: input.localHash,
    remoteHash: input.remoteHash,
    localUpdatedAt: input.localUpdatedAt,
    remoteUpdatedAt: input.remoteUpdatedAt,
    status: "open",
    createdAt: existing?.createdAt ?? input.now,
    updatedAt: input.now,
  };

  await localDb.syncConflicts.put(record);
  return true;
}

async function loadActiveOutboundRecordIds(
  tenantId: string,
  collectionName: string,
): Promise<Set<string>> {
  const ids = new Set<string>();
  const rows = await localDb.syncQueue
    .where("tenantId")
    .equals(tenantId)
    .filter((op) => op.status !== "synced")
    .toArray();

  for (const op of rows) {
    const mapped = ENTITY_COLLECTION_MAP[op.entity] ?? op.entity;
    if (mapped === collectionName) {
      ids.add(op.recordId);
    }
  }
  return ids;
}

/**
 * Pulls role-authorized, tenant-scoped changes from Firestore into local Dexie
 * without ever writing inbound records back to `syncQueue` and without silent
 * last-write-wins overwrites on stock, balances, immutable logs, or locally
 * edited records.
 */
export async function pullInboundChanges(
  tenantId: string,
  options: InboundSyncOptions = {},
): Promise<InboundSyncResult> {
  const cleanTenantId = tenantId?.trim();
  if (!cleanTenantId) {
    throw new Error("A valid tenantId is required for inbound sync.");
  }

  let effectiveRole: StoreRole | null = options.actorRole ?? null;
  if (!options.skipSessionCheck) {
    const access = assertTenantAccess(cleanTenantId, "Overview", "view");
    if (!effectiveRole) {
      effectiveRole = access.role;
    }
  }

  if (!effectiveRole || effectiveRole === "super_admin") {
    return {
      tenantId: cleanTenantId,
      skippedConcurrent: false,
      stoppedEarly: false,
      collectionsChecked: 0,
      fetched: 0,
      inserted: 0,
      updated: 0,
      unchanged: 0,
      conflictsCreated: 0,
      rejected: 0,
      errors: [],
    };
  }

  if (activeInboundSyncs.has(cleanTenantId)) {
    return {
      tenantId: cleanTenantId,
      skippedConcurrent: true,
      stoppedEarly: false,
      collectionsChecked: 0,
      fetched: 0,
      inserted: 0,
      updated: 0,
      unchanged: 0,
      conflictsCreated: 0,
      rejected: 0,
      errors: [],
    };
  }

  const adapter =
    options.adapter ??
    (firestore ? createFirestoreInboundAdapter(firestore) : null);

  if (!adapter) {
    throw new Error("Inbound cloud sync is unavailable: Firestore is not initialized.");
  }

  const readableSpecs = getReadableCollectionsForRole(effectiveRole);
  const requestedSet = options.collections?.length
    ? new Set(options.collections)
    : null;
  const specsToRun = requestedSet
    ? readableSpecs.filter((s) => requestedSet.has(s.collection))
    : readableSpecs;

  const pageSize = Math.max(1, Math.min(200, options.pageSize ?? INBOUND_DEFAULT_PAGE_SIZE));
  const maxPages = Math.max(1, Math.min(20, options.maxPagesPerCollection ?? INBOUND_MAX_PAGES_PER_RUN));
  const getNow = options.now ?? (() => Date.now());

  const runPromise = (async (): Promise<InboundSyncResult> => {
    const result: InboundSyncResult = {
      tenantId: cleanTenantId,
      skippedConcurrent: false,
      stoppedEarly: false,
      collectionsChecked: 0,
      fetched: 0,
      inserted: 0,
      updated: 0,
      unchanged: 0,
      conflictsCreated: 0,
      rejected: 0,
      errors: [],
    };

    for (const spec of specsToRun) {
      if (options.shouldContinue && !options.shouldContinue()) {
        result.stoppedEarly = true;
        break;
      }

      if (!options.skipSessionCheck) {
        try {
          const access = assertTenantAccess(cleanTenantId, "Overview", "view");
          if (access.role !== effectiveRole) {
            result.stoppedEarly = true;
            break;
          }
        } catch {
          result.stoppedEarly = true;
          break;
        }
      }

      result.collectionsChecked += 1;

      try {
        const cpId = checkpointKey(cleanTenantId, spec.collection);
        const existingCp = await localDb.syncCheckpoints.get(cpId);
        let cursor = existingCp?.lastSyncedUpdatedAt ?? 0;
        let lastDocId = existingCp?.lastDocumentId;
        let totalPulled = existingCp?.totalPulled ?? 0;
        const pendingLocalIds = await loadActiveOutboundRecordIds(
          cleanTenantId,
          spec.collection,
        );
        const table = localDb.table(spec.table);

        for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
          if (options.shouldContinue && !options.shouldContinue()) {
            result.stoppedEarly = true;
            break;
          }

          const page = await adapter.fetchPage({
            tenantId: cleanTenantId,
            collectionName: spec.collection,
            cursorField: spec.cursorField,
            afterCursor: cursor,
            afterDocId: lastDocId,
            pageSize,
            customerOnly: Boolean(
              effectiveRole === "cashier" && spec.cashierCustomerScoped,
            ),
          });

          if (page.docs.length === 0) {
            break;
          }

          let maxCursorInPage = cursor;
          let maxDocIdInPage = lastDocId;
          let processedAnyInPage = false;
          let brokeMidPage = false;
          const now = getNow();

          for (const entry of page.docs) {
            if (options.shouldContinue && !options.shouldContinue()) {
              result.stoppedEarly = true;
              brokeMidPage = true;
              break;
            }

            result.fetched += 1;
            const rawDoc = sanitizeSyncPayload(entry.data);

            if (!rawDoc || typeof rawDoc !== "object" || Array.isArray(rawDoc)) {
              result.rejected += 1;
              continue;
            }

            const remote = rawDoc as Record<string, unknown>;
            const recordId =
              typeof remote.id === "string" && remote.id.trim()
                ? remote.id.trim()
                : entry.id;

            // Strict tenant boundary check on every inbound document.
            if (remote.tenantId !== cleanTenantId) {
              result.rejected += 1;
              const created = await recordConflict({
                tenantId: cleanTenantId,
                collection: spec.collection,
                recordId: entry.id,
                reason: "tenant_mismatch",
                message: `Rejected inbound ${spec.collection}/${entry.id}: tenantId mismatch.`,
                remoteHash: computeContentHash(remote),
                now,
              });
              if (created) result.conflictsCreated += 1;
              processedAnyInPage = true;
              continue;
            }

            if (
              effectiveRole === "cashier" &&
              spec.cashierCustomerScoped &&
              remote.partyType !== "customer"
            ) {
              result.rejected += 1;
              processedAnyInPage = true;
              continue;
            }

            const remoteRecord: Record<string, unknown> = {
              ...remote,
              id: recordId,
              tenantId: cleanTenantId,
            };
            const remoteHash = computeContentHash(remoteRecord);
            const remoteTs = readTimestamp(remoteRecord, spec.cursorField);

            const applyOutcome = await localDb.transaction(
              "rw",
              [table, localDb.syncQueue, localDb.syncConflicts],
              async () => {
                // Re-check outbound syncQueue inside the transaction so edits made
                // while fetchPage() was in flight can never be overwritten.
                const hasLivePendingEdit =
                  pendingLocalIds.has(recordId) ||
                  (await localDb.syncQueue
                    .where("tenantId")
                    .equals(cleanTenantId)
                    .filter((op) => {
                      if (op.status === "synced" || op.recordId !== recordId) {
                        return false;
                      }
                      const mapped = ENTITY_COLLECTION_MAP[op.entity] ?? op.entity;
                      return mapped === spec.collection;
                    })
                    .count()) > 0;

                if (hasLivePendingEdit) {
                  pendingLocalIds.add(recordId);
                }

                const existingLocal = (await table.get(recordId)) as
                  | Record<string, unknown>
                  | undefined;

                if (!existingLocal) {
                  if (hasLivePendingEdit) {
                    const created = await recordConflict({
                      tenantId: cleanTenantId,
                      collection: spec.collection,
                      recordId,
                      reason: "pending_local_edit",
                      message: `Cloud update for ${spec.collection}/${recordId} conflicts with unsynced local changes.`,
                      remoteSnapshot: remoteRecord,
                      remoteHash,
                      remoteUpdatedAt: remoteTs,
                      now,
                    });
                    return created ? "conflict" : "unchanged";
                  }
                  // First time receiving this record from another device — write directly
                  // to local Dexie WITHOUT enqueuing into outbound syncQueue.
                  await table.put(remoteRecord);
                  return "inserted";
                }

                // Guard against corrupt/cross-tenant local collision.
                if (
                  typeof existingLocal.tenantId === "string" &&
                  existingLocal.tenantId !== cleanTenantId
                ) {
                  const created = await recordConflict({
                    tenantId: cleanTenantId,
                    collection: spec.collection,
                    recordId,
                    reason: "tenant_mismatch",
                    message: `Local/remote tenantId collision on ${spec.collection}/${recordId}.`,
                    remoteHash,
                    now,
                  });
                  return created ? "rejected_conflict" : "rejected";
                }

                const localHash = computeContentHash(existingLocal);
                if (localHash === remoteHash) {
                  return "unchanged";
                }

                const localTs = readTimestamp(existingLocal, spec.cursorField);

                // Never overwrite a locally edited record that still has unsynced outbound work.
                if (hasLivePendingEdit) {
                  const created = await recordConflict({
                    tenantId: cleanTenantId,
                    collection: spec.collection,
                    recordId,
                    reason: "pending_local_edit",
                    message: `Cloud update for ${spec.collection}/${recordId} conflicts with unsynced local changes.`,
                    localSnapshot: existingLocal,
                    remoteSnapshot: remoteRecord,
                    localHash,
                    remoteHash,
                    localUpdatedAt: localTs,
                    remoteUpdatedAt: remoteTs,
                    now,
                  });
                  return created ? "conflict" : "unchanged";
                }

                // Immutable financial/audit/compliance records are create-once.
                if (spec.immutable || IMMUTABLE_COLLECTIONS.has(spec.collection)) {
                  const created = await recordConflict({
                    tenantId: cleanTenantId,
                    collection: spec.collection,
                    recordId,
                    reason: "immutable_mismatch",
                    message: `Immutable record ${spec.collection}/${recordId} differs between local storage and cloud.`,
                    localSnapshot: existingLocal,
                    remoteSnapshot: remoteRecord,
                    localHash,
                    remoteHash,
                    localUpdatedAt: localTs,
                    remoteUpdatedAt: remoteTs,
                    now,
                  });
                  return created ? "conflict" : "unchanged";
                }

                // Never apply silent last-write-wins to stock quantities, journals, or reconciliations.
                if (spec.neverLastWriteWins) {
                  const created = await recordConflict({
                    tenantId: cleanTenantId,
                    collection: spec.collection,
                    recordId,
                    reason: "stock_or_balance_divergence",
                    message: `Divergent ${spec.collection}/${recordId} requires review (automatic overwrite disabled for stock/accounting safety).`,
                    localSnapshot: existingLocal,
                    remoteSnapshot: remoteRecord,
                    localHash,
                    remoteHash,
                    localUpdatedAt: localTs,
                    remoteUpdatedAt: remoteTs,
                    now,
                  });
                  return created ? "conflict" : "unchanged";
                }

                // Mutable master data: accept strictly newer cloud versions when no local edit is queued.
                if (remoteTs > localTs) {
                  await table.put(remoteRecord);
                  return "updated";
                }

                const created = await recordConflict({
                  tenantId: cleanTenantId,
                  collection: spec.collection,
                  recordId,
                  reason: "version_conflict",
                  message: `Local ${spec.collection}/${recordId} is newer or tied with cloud version and differs in content.`,
                  localSnapshot: existingLocal,
                  remoteSnapshot: remoteRecord,
                  localHash,
                  remoteHash,
                  localUpdatedAt: localTs,
                  remoteUpdatedAt: remoteTs,
                  now,
                });
                return created ? "conflict" : "unchanged";
              },
            );

            if (applyOutcome === "inserted") {
              result.inserted += 1;
              totalPulled += 1;
            } else if (applyOutcome === "updated") {
              result.updated += 1;
              totalPulled += 1;
            } else if (applyOutcome === "unchanged") {
              result.unchanged += 1;
            } else if (applyOutcome === "conflict") {
              result.conflictsCreated += 1;
            } else if (applyOutcome === "rejected") {
              result.rejected += 1;
            } else if (applyOutcome === "rejected_conflict") {
              result.rejected += 1;
              result.conflictsCreated += 1;
            }

            // Advance cursor ONLY after this entry finishes processing.
            if (
              remoteTs > maxCursorInPage ||
              (remoteTs === maxCursorInPage &&
                (!maxDocIdInPage || entry.id > maxDocIdInPage))
            ) {
              maxCursorInPage = remoteTs;
              maxDocIdInPage = entry.id;
            }
            processedAnyInPage = true;
          }

          if (processedAnyInPage) {
            cursor = maxCursorInPage;
            lastDocId = maxDocIdInPage;

            const checkpoint: SyncCheckpointRecord = {
              id: cpId,
              tenantId: cleanTenantId,
              collection: spec.collection,
              lastSyncedUpdatedAt: cursor,
              lastDocumentId: lastDocId,
              lastPulledAt: now,
              totalPulled,
            };
            await localDb.syncCheckpoints.put(checkpoint);
          }

          if (brokeMidPage || !page.hasMore) {
            break;
          }
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : String(err || "Inbound pull error");
        const code =
          typeof err === "object" && err !== null && "code" in err
            ? String((err as { code?: unknown }).code)
            : undefined;
        result.errors.push({ collection: spec.collection, message, code });
      }
    }

    return result;
  })();

  activeInboundSyncs.set(cleanTenantId, runPromise);
  try {
    return await runPromise;
  } finally {
    if (activeInboundSyncs.get(cleanTenantId) === runPromise) {
      activeInboundSyncs.delete(cleanTenantId);
    }
  }
}

export async function listOpenSyncConflicts(
  tenantId: string,
): Promise<SyncConflictRecord[]> {
  if (!tenantId?.trim()) return [];
  const rows = await localDb.syncConflicts
    .where("[tenantId+status]")
    .equals([tenantId, "open"])
    .toArray();
  return rows.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getSyncCheckpoints(
  tenantId: string,
): Promise<SyncCheckpointRecord[]> {
  if (!tenantId?.trim()) return [];
  return localDb.syncCheckpoints.where("tenantId").equals(tenantId).toArray();
}

/**
 * Resolves an explicit inbound sync conflict.
 * - `accept_cloud` requires owner/manager role for immutable or stock/accounting conflicts.
 * - Never writes inbound cloud data back to the outbound syncQueue.
 */
export async function resolveSyncConflict(
  tenantId: string,
  conflictId: string,
  resolution: SyncConflictResolution,
  options?: { actorUserId?: string; actorRole?: StoreRole; now?: number; skipSessionCheck?: boolean },
): Promise<SyncConflictRecord> {
  const cleanTenantId = tenantId?.trim();
  if (!cleanTenantId) {
    throw new Error("A valid tenantId is required.");
  }

  let effectiveRole: StoreRole | null = options?.actorRole ?? null;
  let effectiveUserId = options?.actorUserId ?? "";

  if (!options?.skipSessionCheck) {
    const access = assertTenantAccess(cleanTenantId, "Overview", "view");
    effectiveRole = access.role;
    effectiveUserId = access.userId;
  }

  const conflict = await localDb.syncConflicts.get(conflictId);
  if (!conflict || conflict.tenantId !== cleanTenantId) {
    throw new Error("Sync conflict not found for this store.");
  }

  if (conflict.status === "resolved") {
    return conflict;
  }

  const now = options?.now ?? Date.now();

  if (resolution === "accept_cloud") {
    if (
      conflict.reason === "tenant_mismatch" ||
      conflict.reason === "invalid_remote_record" ||
      !conflict.remoteSnapshot
    ) {
      throw new Error("This conflict cannot accept cloud data safely.");
    }

    const spec = SPEC_BY_COLLECTION.get(conflict.collection);
    if (!spec) {
      throw new Error(`Unsupported collection "${conflict.collection}".`);
    }

    if (
      (conflict.reason === "immutable_mismatch" ||
        conflict.reason === "stock_or_balance_divergence") &&
      effectiveRole !== "owner" &&
      effectiveRole !== "manager"
    ) {
      throw new Error(
        "Only the store owner or manager can accept cloud data for stock, accounting, or immutable conflicts.",
      );
    }

    if (conflict.remoteSnapshot.tenantId !== cleanTenantId) {
      throw new Error("Cross-tenant conflict resolution rejected.");
    }

    await localDb.table(spec.table).put(sanitizeSyncPayload(conflict.remoteSnapshot));
  }

  const resolved: SyncConflictRecord = {
    ...conflict,
    status: "resolved",
    resolution,
    resolvedBy: effectiveUserId || "system",
    resolvedAt: now,
    updatedAt: now,
  };
  await localDb.syncConflicts.put(resolved);
  return resolved;
}

export function isInboundSyncInProgress(tenantId: string): boolean {
  return activeInboundSyncs.has(tenantId.trim());
}
