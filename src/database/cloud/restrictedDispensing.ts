import {
  doc,
  getDocFromServer,
  runTransaction,
  type Firestore,
} from "firebase/firestore";
import type {
  PrescriptionRecord,
  RestrictedRegisterEntry,
} from "../../types/complianceTypes";
import type {
  BatchRecord,
  SaleItemRecord,
  SaleRecord,
  StockMovementRecord,
  StoreRole,
} from "../../types/domain";
import type { JournalEntryRecord } from "../../types/accountingTypes";
import { localDb } from "../local/db";
import { getServiceAccess } from "../local/serviceAccess";
import { sanitizeSyncPayload } from "../local/syncQueueService";
import { createFirestoreSyncAdapter } from "./syncAdapter";
import { syncPendingOperations, waitForActiveSync, type SyncRunResult } from "./syncEngine";
import { getActiveSyncScheduler } from "./syncScheduler";

export const RESTRICTED_PREREQUISITE_ENTITIES = [
  "medicine",
  "medicines",
  "batch",
  "batches",
  "prescription",
  "prescriptions",
  "drugLicence",
  "drugLicences",
] as const;

export interface AtomicPrescriptionReservationInput {
  tenantId: string;
  prescriptionId: string;
  medicineId: string;
  quantityToDispense: number;
  saleId: string;
  actorUserId: string;
  nowMs?: number;
}

export interface AtomicPrescriptionReservationResult {
  usageId: string;
  previousDispensedQty: number;
  newDispensedQty: number;
  maxAuthorizedQty: number;
}

export function buildPrescriptionUsageDocId(
  prescriptionId: string,
  medicineId: string,
): string {
  return `${prescriptionId}__${medicineId}`;
}

/**
 * Atomically reserves prescription dispensing quantity on Firestore so two
 * concurrent devices CANNOT independently exceed the prescribed quantity or
 * allowed refill cap. Never mutates the immutable `prescriptions` document.
 */
export async function reservePrescriptionUsageAtomically(
  db: Firestore,
  input: AtomicPrescriptionReservationInput,
): Promise<AtomicPrescriptionReservationResult> {
  const now = input.nowMs ?? Date.now();
  const usageId = buildPrescriptionUsageDocId(
    input.prescriptionId,
    input.medicineId,
  );
  const rxRef = doc(db, "tenants", input.tenantId, "prescriptions", input.prescriptionId);
  const usageRef = doc(db, "tenants", input.tenantId, "prescriptionUsage", usageId);

  return runTransaction(db, async (tx) => {
    const rxSnap = await tx.get(rxRef);
    if (!rxSnap.exists()) {
      throw new Error("Prescription not found in cloud database.");
    }
    const rx = rxSnap.data() as PrescriptionRecord;
    if (rx.tenantId !== input.tenantId) {
      throw new Error("Prescription does not belong to this store.");
    }

    const prescribedItem = (rx.items ?? []).find(
      (item) => item.medicineId === input.medicineId,
    );
    if (!prescribedItem) {
      throw new Error(
        `Medicine ${input.medicineId} is not listed on prescription ${rx.referenceNumber}.`,
      );
    }

    const allowedRefills = rx.allowRefill ? Math.max(0, rx.maxRefills ?? 0) : 0;
    const maxAuthorizedQty =
      prescribedItem.prescribedQuantity * (1 + allowedRefills);

    const usageSnap = await tx.get(usageRef);
    const previousDispensedQty = usageSnap.exists()
      ? Number(usageSnap.data().dispensedQty ?? 0)
      : 0;
    const effectiveCap = usageSnap.exists()
      ? Math.min(maxAuthorizedQty, Number(usageSnap.data().maxAuthorizedQty ?? maxAuthorizedQty))
      : maxAuthorizedQty;

    if (input.quantityToDispense <= 0 || !Number.isSafeInteger(input.quantityToDispense)) {
      throw new Error("Dispensed quantity must be a positive whole number.");
    }
    if (previousDispensedQty >= prescribedItem.prescribedQuantity && !rx.allowRefill) {
      throw new Error(
        `Prescription ${rx.referenceNumber} has already been dispensed and does not allow refills.`,
      );
    }

    const newDispensedQty = previousDispensedQty + input.quantityToDispense;
    if (newDispensedQty > effectiveCap) {
      const remaining = Math.max(0, effectiveCap - previousDispensedQty);
      throw new Error(
        `Cloud prescription limit exceeded: only ${remaining} unit(s) remain on ${rx.referenceNumber}.`,
      );
    }

    tx.set(usageRef, {
      id: usageId,
      tenantId: input.tenantId,
      prescriptionId: input.prescriptionId,
      medicineId: input.medicineId,
      maxAuthorizedQty: effectiveCap,
      dispensedQty: newDispensedQty,
      lastSaleId: input.saleId,
      updatedAt: now,
      updatedBy: input.actorUserId,
    });

    return {
      usageId,
      previousDispensedQty,
      newDispensedQty,
      maxAuthorizedQty: effectiveCap,
    };
  });
}

export interface AtomicRestrictedSaleCommitInput {
  tenantId: string;
  actorUserId: string;
  sale: SaleRecord;
  saleItems: SaleItemRecord[];
  restrictedRegisterEntries: RestrictedRegisterEntry[];
  stockMovements: StockMovementRecord[];
  updatedBatches: BatchRecord[];
  auditLogs?: import("../../types/domain").AuditLogRecord[];
  journalEntry?: JournalEntryRecord | null;
  prescriptionId: string;
  nowMs?: number;
}

export interface AtomicRestrictedSaleCommitResult {
  status: "committed" | "already_committed";
  saleId: string;
}

export interface RestrictedSalePrerequisiteItem {
  id: string;
  label: string;
  updatedAt?: number;
}

export interface EnsureRestrictedPrerequisitesInput {
  tenantId: string;
  prescriptionId: string;
  prescriptionReference?: string;
  medicines: RestrictedSalePrerequisiteItem[];
  batches: RestrictedSalePrerequisiteItem[];
  drugLicences: RestrictedSalePrerequisiteItem[];
}

export interface EnsureRestrictedPrerequisitesOptions {
  readServerDoc?: (path: string) => Promise<Record<string, unknown> | null>;
  triggerSync?: (tenantId: string) => Promise<SyncRunResult | null>;
  skipSessionCheckInSync?: boolean;
  actorRole?: StoreRole;
}

export interface EnsureRestrictedPrerequisitesResult {
  status: "ready";
  syncedNow: boolean;
  checkedAt: number;
}

async function readCloudServerDoc(
  db: Firestore,
  path: string,
): Promise<Record<string, unknown> | null> {
  const snap = await getDocFromServer(doc(db, path));
  return snap.exists() ? (snap.data() as Record<string, unknown>) : null;
}

function collectPrerequisiteIssues(
  input: EnsureRestrictedPrerequisitesInput,
  docs: {
    prescription: Record<string, unknown> | null;
    medicines: Array<{ item: RestrictedSalePrerequisiteItem; data: Record<string, unknown> | null }>;
    batches: Array<{ item: RestrictedSalePrerequisiteItem; data: Record<string, unknown> | null }>;
    drugLicences: Array<{ item: RestrictedSalePrerequisiteItem; data: Record<string, unknown> | null }>;
  },
): string[] {
  const issues: string[] = [];
  const rxLabel = input.prescriptionReference || input.prescriptionId;

  if (!docs.prescription || docs.prescription.tenantId !== input.tenantId) {
    issues.push(`Prescription ${rxLabel} is missing in cloud`);
  }

  for (const { item, data } of docs.drugLicences) {
    if (!data || data.tenantId !== input.tenantId) {
      issues.push(`Drug licence ${item.label} is missing in cloud`);
      continue;
    }
    if (
      typeof item.updatedAt === "number" &&
      typeof data.updatedAt === "number" &&
      data.updatedAt < item.updatedAt
    ) {
      issues.push(`Drug licence ${item.label} has unsynced local updates in cloud`);
      continue;
    }
    if (data.pharmacistVerificationStatus !== "manually_verified") {
      issues.push(`Drug licence ${item.label} pharmacist verification is not active in cloud`);
    }
  }

  for (const { item, data } of docs.medicines) {
    if (!data || data.tenantId !== input.tenantId) {
      issues.push(`Medicine ${item.label} is missing in cloud`);
      continue;
    }
    if (
      typeof item.updatedAt === "number" &&
      typeof data.updatedAt === "number" &&
      data.updatedAt < item.updatedAt
    ) {
      issues.push(`Medicine ${item.label} has unsynced local updates in cloud`);
    }
  }

  for (const { item, data } of docs.batches) {
    if (!data || data.tenantId !== input.tenantId) {
      issues.push(`Batch ${item.label} is missing in cloud`);
      continue;
    }
    if (
      typeof item.updatedAt === "number" &&
      typeof data.updatedAt === "number" &&
      data.updatedAt < item.updatedAt
    ) {
      issues.push(`Batch ${item.label} has unsynced local stock/compliance updates in cloud`);
    }
  }

  return issues;
}

/**
 * Verifies against Firestore server state (`getDocFromServer`) that the
 * prescription, drug licence(s), medicines, and batches needed for an online
 * restricted sale already exist in cloud and are not stale.
 *
 * If any prerequisite is missing or stale locally, triggers an immediate
 * targeted sync (`syncPendingOperations`) without waiting for the 15s polling
 * interval and re-verifies from the server. Fails closed if prerequisites
 * remain missing or stale.
 */
export async function ensureRestrictedSaleCloudPrerequisites(
  db: Firestore | null,
  input: EnsureRestrictedPrerequisitesInput,
  options: EnsureRestrictedPrerequisitesOptions = {},
): Promise<EnsureRestrictedPrerequisitesResult> {
  const readDoc =
    options.readServerDoc ??
    ((path: string) => {
      if (!db) {
        throw new Error(
          "Cloud database (Firestore) is not initialized. Restricted dispensing requires online cloud verification.",
        );
      }
      return readCloudServerDoc(db, path);
    });

  const inspect = async (): Promise<string[]> => {
    const [prescription, medicines, batches, drugLicences] = await Promise.all([
      readDoc(`tenants/${input.tenantId}/prescriptions/${input.prescriptionId}`),
      Promise.all(
        input.medicines.map(async (item) => ({
          item,
          data: await readDoc(`tenants/${input.tenantId}/medicines/${item.id}`),
        })),
      ),
      Promise.all(
        input.batches.map(async (item) => ({
          item,
          data: await readDoc(`tenants/${input.tenantId}/batches/${item.id}`),
        })),
      ),
      Promise.all(
        input.drugLicences.map(async (item) => ({
          item,
          data: await readDoc(`tenants/${input.tenantId}/drugLicences/${item.id}`),
        })),
      ),
    ]);
    return collectPrerequisiteIssues(input, {
      prescription,
      medicines,
      batches,
      drugLicences,
    });
  };

  let issues: string[];
  try {
    issues = await inspect();
  } catch (err) {
    throw new Error(
      err instanceof Error
        ? `Unable to verify cloud prerequisites before restricted dispensing: ${err.message}`
        : "Unable to verify cloud prerequisites before restricted dispensing.",
      { cause: err },
    );
  }

  if (issues.length === 0) {
    return { status: "ready", syncedNow: false, checkedAt: Date.now() };
  }

  let effectiveRole: StoreRole | undefined = options.actorRole;
  if (!effectiveRole) {
    try {
      const access = getServiceAccess();
      if (access.tenantId === input.tenantId) {
        effectiveRole = access.role;
      }
    } catch {
      // Optional in isolated unit tests.
    }
  }

  let syncError: string | undefined;
  try {
    if (options.triggerSync) {
      await options.triggerSync(input.tenantId);
    } else {
      if (!db) {
        throw new Error("Firestore is not initialized.");
      }
      await waitForActiveSync(input.tenantId);
      const adapter = createFirestoreSyncAdapter(db);
      for (let round = 0; round < 3; round += 1) {
        const res = await syncPendingOperations(input.tenantId, {
          adapter,
          batchSize: 200,
          skipSessionCheck: options.skipSessionCheckInSync,
          actorRole: effectiveRole,
          allowedEntities: [...RESTRICTED_PREREQUISITE_ENTITIES],
        });
        if (res.skippedConcurrent) {
          await waitForActiveSync(input.tenantId);
          continue;
        }
        if (res.errors.length > 0 && !syncError) {
          syncError = res.errors[0].message;
        }
        if (res.processed === 0 || res.synced === 0) {
          break;
        }
      }
      await getActiveSyncScheduler()?.refreshStatus();
    }
  } catch (err) {
    syncError = err instanceof Error ? err.message : "Immediate cloud sync failed.";
  }

  let remainingIssues: string[];
  try {
    remainingIssues = await inspect();
  } catch (err) {
    throw new Error(
      err instanceof Error
        ? `Cloud prerequisite check failed after sync: ${err.message}`
        : "Cloud prerequisite check failed after sync.",
      { cause: err },
    );
  }

  if (remainingIssues.length > 0) {
    let hasPendingLicenceOp = false;
    if (input.drugLicences.length > 0) {
      try {
        const pendingOps = await localDb.syncQueue
          .where("[tenantId+status]")
          .equals([input.tenantId, "pending"])
          .toArray();
        const licenceIds = new Set(input.drugLicences.map((l) => l.id));
        hasPendingLicenceOp = pendingOps.some(
          (op) =>
            (op.entity === "drugLicence" || op.entity === "drugLicences") &&
            licenceIds.has(op.recordId),
        );
      } catch {
        // Ignore if syncQueue is unavailable in unit-test stub environments.
      }
    }

    const ownerActionHint =
      hasPendingLicenceOp ||
      (effectiveRole === "pharmacist" &&
        remainingIssues.some((msg) => msg.toLowerCase().includes("drug licence")))
        ? " Owner or manager online sync is required to publish drug licence updates (pending queue items were preserved without failing)."
        : "";
    const syncHint = syncError ? ` (Sync error: ${syncError})` : "";
    throw new Error(
      `Cloud prerequisites are not ready for restricted dispensing: ${remainingIssues.join("; ")}${syncHint}.${ownerActionHint || " Sync pending records and retry."}`,
    );
  }

  return { status: "ready", syncedNow: true, checkedAt: Date.now() };
}

/**
 * Commits a restricted / prescription-required sale atomically to Firestore:
 * reserves `prescriptionUsage`, decrements cloud `batches` safely, and creates
 * `sale` (`cloudAuthStatus: "cloud_verified"`), `saleItems`, `restrictedRegister`,
 * `stockMovements`, and mandatory `auditLogs` inside a single Firestore transaction.
 *
 * Idempotent on retry: if `sales/{sale.id}` already exists with matching
 * tenantId/invoiceNumber/totalPaise/createdBy and `cloud_verified`, returns
 * `{ status: "already_committed" }` without mutating immutable cloud documents.
 *
 * Fails closed if the device is offline or any Firestore rule/validation rejects.
 */
export async function commitRestrictedSaleAtomically(
  db: Firestore,
  input: AtomicRestrictedSaleCommitInput,
): Promise<AtomicRestrictedSaleCommitResult> {
  const hasSaleAudit = (input.auditLogs ?? []).some(
    (audit) =>
      audit.tenantId === input.tenantId &&
      audit.entity === "sale" &&
      audit.action === "create" &&
      audit.entityId === input.sale.id &&
      audit.performedBy === input.actorUserId,
  );
  if (!hasSaleAudit) {
    throw new Error(
      "Restricted and prescription-required sales require an immutable sale audit log entry committed atomically.",
    );
  }

  if (input.journalEntry) {
    const je = input.journalEntry;
    if (
      je.tenantId !== input.tenantId ||
      je.sourceType !== "sale" ||
      je.sourceId !== input.sale.id ||
      je.operationId !== `je:sale:${input.sale.id}` ||
      je.status !== "posted" ||
      !Array.isArray(je.lines) ||
      je.lines.length < 2 ||
      je.totalDebitPaise <= 0 ||
      je.totalDebitPaise !== je.totalCreditPaise
    ) {
      throw new Error(
        "Restricted sale journal entry is invalid, unbalanced, or mismatched with the sale.",
      );
    }
  }

  const now = input.nowMs ?? Date.now();
  const rxRef = doc(db, "tenants", input.tenantId, "prescriptions", input.prescriptionId);
  const saleRef = doc(db, "tenants", input.tenantId, "sales", input.sale.id);
  const journalRef = input.journalEntry
    ? doc(db, "tenants", input.tenantId, "journalEntries", input.journalEntry.id)
    : null;

  const qtyByMedicine = new Map<string, number>();
  for (const item of input.saleItems) {
    qtyByMedicine.set(
      item.medicineId,
      (qtyByMedicine.get(item.medicineId) ?? 0) + item.quantity,
    );
  }

  // Derive exact deduction per batch from stock movements (negative quantityChange)
  // so concurrent sales never overwrite another device's stock decrement.
  const deductedByBatch = new Map<string, number>();
  for (const movement of input.stockMovements) {
    if (movement.type === "sale" && movement.quantityChange < 0) {
      deductedByBatch.set(
        movement.batchId,
        (deductedByBatch.get(movement.batchId) ?? 0) + Math.abs(movement.quantityChange),
      );
    }
  }

  return runTransaction(db, async (tx) => {
    // 1. ALL reads must execute before any writes in Firestore transactions.
    const existingSaleSnap = await tx.get(saleRef);
    const existingJournalSnap = journalRef ? await tx.get(journalRef) : null;
    if (existingSaleSnap.exists()) {
      const existing = existingSaleSnap.data() as Record<string, unknown>;
      const matches =
        existing.tenantId === input.tenantId &&
        existing.invoiceNumber === input.sale.invoiceNumber &&
        existing.totalPaise === input.sale.totalPaise &&
        existing.createdBy === input.sale.createdBy &&
        existing.cloudAuthStatus === "cloud_verified";
      if (matches) {
        if (input.journalEntry && journalRef && existingJournalSnap && !existingJournalSnap.exists()) {
          tx.set(journalRef, sanitizeSyncPayload(input.journalEntry));
          return { status: "committed" as const, saleId: input.sale.id };
        }
        return { status: "already_committed" as const, saleId: input.sale.id };
      }
      throw new Error(
        `Sale ID ${input.sale.id} already exists in cloud with conflicting details.`,
      );
    }

    const rxSnap = await tx.get(rxRef);
    if (!rxSnap.exists()) {
      throw new Error("Prescription not found in cloud database. Sync the prescription before dispensing.");
    }
    const rx = rxSnap.data() as PrescriptionRecord;
    if (rx.tenantId !== input.tenantId) {
      throw new Error("Prescription does not belong to this store.");
    }

    const saleDateObj = new Date(input.sale.saleDate);
    const saleDateKey = `${saleDateObj.getFullYear()}-${String(saleDateObj.getMonth() + 1).padStart(2, "0")}-${String(saleDateObj.getDate()).padStart(2, "0")}`;
    if (rx.prescriptionDate && saleDateKey < rx.prescriptionDate) {
      throw new Error(
        `Sale date (${saleDateKey}) cannot precede prescription date (${rx.prescriptionDate}) for ${rx.referenceNumber}.`,
      );
    }
    if (rx.validUntil && saleDateKey > rx.validUntil) {
      throw new Error(
        `Prescription ${rx.referenceNumber} expired on ${rx.validUntil}.`,
      );
    }
    if (rx.customerId && input.sale.customerId !== rx.customerId) {
      throw new Error(
        `Prescription ${rx.referenceNumber} is bound to a specific customer and cannot be dispensed to another customer.`,
      );
    }

    const hasScheduleX = input.saleItems.some((i) => i.schedule === "X");
    if (hasScheduleX && !rx.isDuplicateRetained) {
      throw new Error(
        `Schedule X dispensing requires a duplicate prescription copy marked as retained (Rule 65(9)(a)).`,
      );
    }

    const usageSnaps = new Map<string, number>();
    const usageCaps = new Map<string, number>();
    for (const [medicineId] of qtyByMedicine.entries()) {
      const prescribedItem = (rx.items ?? []).find((i) => i.medicineId === medicineId);
      if (!prescribedItem) {
        throw new Error(`Medicine ${medicineId} is not authorized on prescription ${rx.referenceNumber}.`);
      }
      const allowedRefills = rx.allowRefill ? Math.max(0, rx.maxRefills ?? 0) : 0;
      const cap = prescribedItem.prescribedQuantity * (1 + allowedRefills);
      const usageId = buildPrescriptionUsageDocId(input.prescriptionId, medicineId);
      const usageRef = doc(db, "tenants", input.tenantId, "prescriptionUsage", usageId);
      const snap = await tx.get(usageRef);
      const prev = snap.exists() ? Number(snap.data().dispensedQty ?? 0) : 0;
      const effectiveCap = snap.exists()
        ? Math.min(cap, Number(snap.data().maxAuthorizedQty ?? cap))
        : cap;
      if (prev >= prescribedItem.prescribedQuantity && !rx.allowRefill) {
        throw new Error(
          `Prescription ${rx.referenceNumber} has already been dispensed and does not allow refills.`,
        );
      }
      usageSnaps.set(medicineId, prev);
      usageCaps.set(medicineId, effectiveCap);
    }

    // Read cloud batch docs before updating to prevent overwriting concurrent stock changes.
    const nextBatchesToWrite: Array<{ id: string; payload: Record<string, unknown> }> = [];
    for (const batch of input.updatedBatches) {
      const batchRef = doc(db, "tenants", input.tenantId, "batches", batch.id);
      const batchSnap = await tx.get(batchRef);
      if (!batchSnap.exists()) {
        throw new Error(
          `Batch ${batch.batchNumber} has not synced to cloud yet. Wait for inventory sync before dispensing restricted medicines.`,
        );
      }
      const remoteBatch = batchSnap.data() as BatchRecord;
      const deductQty = deductedByBatch.get(batch.id) ?? 0;
      if (deductQty <= 0) {
        throw new Error(`Missing stock deduction amount for batch ${batch.batchNumber}.`);
      }
      if ((remoteBatch.status ?? "active") !== "active") {
        throw new Error(`Batch ${batch.batchNumber} is ${remoteBatch.status} in cloud and cannot be dispensed.`);
      }
      if (remoteBatch.quantity < deductQty) {
        throw new Error(
          `Insufficient cloud stock for batch ${batch.batchNumber}. Available: ${remoteBatch.quantity}, required: ${deductQty}.`,
        );
      }
      nextBatchesToWrite.push({
        id: batch.id,
        payload: sanitizeSyncPayload({
          ...remoteBatch,
          quantity: remoteBatch.quantity - deductQty,
          updatedAt: now,
        }) as Record<string, unknown>,
      });
    }

    // 2. Validate cumulative prescription usage before executing any writes.
    const usageWrites: Array<{ usageId: string; data: Record<string, unknown> }> = [];
    for (const [medicineId, qty] of qtyByMedicine.entries()) {
      const prev = usageSnaps.get(medicineId) ?? 0;
      const cap = usageCaps.get(medicineId) ?? 0;
      const next = prev + qty;
      if (next > cap) {
        throw new Error(
          `Prescription refill/quantity limit exceeded for ${medicineId} (remaining: ${Math.max(0, cap - prev)}).`,
        );
      }
      const usageId = buildPrescriptionUsageDocId(input.prescriptionId, medicineId);
      usageWrites.push({
        usageId,
        data: {
          id: usageId,
          tenantId: input.tenantId,
          prescriptionId: input.prescriptionId,
          medicineId,
          maxAuthorizedQty: cap,
          dispensedQty: next,
          lastSaleId: input.sale.id,
          updatedAt: now,
          updatedBy: input.actorUserId,
        },
      });
    }

    // 3. Execute all writes atomically.
    for (const usageWrite of usageWrites) {
      tx.set(
        doc(db, "tenants", input.tenantId, "prescriptionUsage", usageWrite.usageId),
        usageWrite.data,
      );
    }

    for (const batchWrite of nextBatchesToWrite) {
      tx.set(
        doc(db, "tenants", input.tenantId, "batches", batchWrite.id),
        batchWrite.payload,
      );
    }

    const { items: _omitItems, ...saleHeader } = input.sale;
    void _omitItems;
    tx.set(
      saleRef,
      sanitizeSyncPayload({ ...saleHeader, cloudAuthStatus: "cloud_verified" }),
    );

    for (const item of input.saleItems) {
      tx.set(
        doc(db, "tenants", input.tenantId, "saleItems", item.id),
        sanitizeSyncPayload(item),
      );
    }

    for (const entry of input.restrictedRegisterEntries) {
      tx.set(
        doc(db, "tenants", input.tenantId, "restrictedRegister", entry.id),
        sanitizeSyncPayload(entry),
      );
    }

    for (const movement of input.stockMovements) {
      tx.set(
        doc(db, "tenants", input.tenantId, "stockMovements", movement.id),
        sanitizeSyncPayload(movement),
      );
    }

    for (const audit of input.auditLogs ?? []) {
      tx.set(
        doc(db, "tenants", input.tenantId, "auditLogs", audit.id),
        sanitizeSyncPayload(audit),
      );
    }

    if (input.journalEntry && journalRef && (!existingJournalSnap || !existingJournalSnap.exists())) {
      tx.set(journalRef, sanitizeSyncPayload(input.journalEntry));
    }

    return { status: "committed" as const, saleId: input.sale.id };
  });
}
