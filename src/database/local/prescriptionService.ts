import { localDb } from "./db";
import {
  assertActorMatchesSession,
  assertPermission,
  assertTenantAccess,
} from "./serviceAccess";
import { buildSyncOperation } from "./syncQueueService";
import { canManagePrescriptions } from "../../app/permissions";
import type { AuditLogRecord } from "../../types/domain";
import type {
  PrescribedItem,
  PrescriptionRecord,
} from "../../types/complianceTypes";

export interface CreatePrescriptionInput {
  tenantId: string;
  referenceNumber: string;
  prescriptionDate: string; // YYYY-MM-DD
  validUntil?: string; // YYYY-MM-DD optional expiry date
  doctorName: string;
  doctorRegistrationNo?: string;
  doctorAddress?: string;
  customerId?: string;
  patientName: string;
  patientAddress?: string;
  items: PrescribedItem[];
  isDuplicateRetained?: boolean;
  allowRefill?: boolean;
  maxRefills?: number;
  documentRef?: string;
  notes?: string;
  createdBy: string;
}

function validateIsoDate(value: string, label: string): string {
  const clean = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    throw new Error(`${label} must be in YYYY-MM-DD format.`);
  }
  const [y, m, d] = clean.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) {
    throw new Error(`${label} is not a valid calendar date.`);
  }
  return clean;
}

export async function getPrescriptions(
  tenantId: string,
): Promise<PrescriptionRecord[]> {
  assertTenantAccess(tenantId, "Compliance", "view");
  const rows = await localDb.prescriptions
    .where("tenantId")
    .equals(tenantId)
    .toArray();
  return rows.sort(
    (a, b) =>
      b.prescriptionDate.localeCompare(a.prescriptionDate) ||
      b.createdAt - a.createdAt,
  );
}

export async function getPrescriptionById(
  tenantId: string,
  prescriptionId: string,
): Promise<PrescriptionRecord | undefined> {
  assertTenantAccess(tenantId, "Compliance", "view");
  const record = await localDb.prescriptions.get(prescriptionId);
  return record?.tenantId === tenantId ? record : undefined;
}

export async function searchPrescriptions(
  tenantId: string,
  query: string,
): Promise<PrescriptionRecord[]> {
  const rows = await getPrescriptions(tenantId);
  const q = query.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter(
    (rx) =>
      rx.referenceNumber.toLowerCase().includes(q) ||
      rx.doctorName.toLowerCase().includes(q) ||
      rx.patientName.toLowerCase().includes(q) ||
      rx.items.some((i) => i.medicineName.toLowerCase().includes(q)),
  );
}

/**
 * Records a prescription using minimum statutory fields under Rule 65.
 * Stored as an append-only immutable record for inspection integrity.
 */
export async function addPrescription(
  input: CreatePrescriptionInput,
): Promise<PrescriptionRecord> {
  const access = assertTenantAccess(input.tenantId, "Compliance", "manage");
  assertPermission(
    canManagePrescriptions(access.role),
    "Only owner, manager, or pharmacist can record prescriptions.",
  );
  assertActorMatchesSession(access, input.createdBy, "prescription creation");

  const referenceNumber = input.referenceNumber.trim();
  if (!referenceNumber) throw new Error("Prescription reference number is required.");
  const doctorName = input.doctorName.trim();
  if (!doctorName) throw new Error("Prescribing doctor name is required.");
  const patientName = input.patientName.trim();
  if (!patientName) throw new Error("Patient name is required.");
  const prescriptionDate = validateIsoDate(
    input.prescriptionDate,
    "Prescription date",
  );
  const validUntil = input.validUntil?.trim()
    ? validateIsoDate(input.validUntil, "Prescription valid until date")
    : undefined;
  if (validUntil && validUntil < prescriptionDate) {
    throw new Error(
      "Prescription valid until date cannot be earlier than prescription date.",
    );
  }

  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new Error("Add at least one prescribed medicine.");
  }

  const seenMedIds = new Set<string>();
  const sanitizedItems: PrescribedItem[] = input.items.map((item) => {
    if (!item.medicineId?.trim() || !item.medicineName?.trim()) {
      throw new Error("Each prescribed item requires a valid medicine.");
    }
    const medId = item.medicineId.trim();
    if (seenMedIds.has(medId)) {
      throw new Error(
        `Medicine "${item.medicineName.trim()}" is listed more than once on this prescription. Combine quantities into a single line.`,
      );
    }
    seenMedIds.add(medId);
    if (
      !Number.isSafeInteger(item.prescribedQuantity) ||
      item.prescribedQuantity <= 0
    ) {
      throw new Error("Prescribed quantity must be a positive whole number.");
    }
    return {
      medicineId: medId,
      medicineName: item.medicineName.trim(),
      prescribedQuantity: item.prescribedQuantity,
      dosageNote: item.dosageNote?.trim() || undefined,
    };
  });

  const now = Date.now();
  const record: PrescriptionRecord = {
    id: crypto.randomUUID(),
    tenantId: access.tenantId,
    referenceNumber,
    prescriptionDate,
    validUntil,
    doctorName,
    doctorRegistrationNo: input.doctorRegistrationNo?.trim() || undefined,
    doctorAddress: input.doctorAddress?.trim() || undefined,
    customerId: input.customerId?.trim() || undefined,
    patientName,
    patientAddress: input.patientAddress?.trim() || undefined,
    items: sanitizedItems,
    isDuplicateRetained: Boolean(input.isDuplicateRetained),
    allowRefill: Boolean(input.allowRefill),
    maxRefills: input.allowRefill
      ? Math.max(1, Math.floor(input.maxRefills ?? 1))
      : undefined,
    refillCount: 0,
    documentRef: input.documentRef?.trim() || undefined,
    notes: input.notes?.trim() || undefined,
    createdAt: now,
    createdBy: access.userId,
  };

  const audit: AuditLogRecord = {
    id: crypto.randomUUID(),
    tenantId: access.tenantId,
    entity: "prescription",
    entityId: record.id,
    action: "create",
    description: `Recorded prescription ${record.referenceNumber} (${record.doctorName} -> ${record.patientName}).`,
    performedBy: access.userId,
    performedByName: access.role,
    createdAt: now,
    metadata: {
      referenceNumber: record.referenceNumber,
      itemCount: record.items.length,
      isDuplicateRetained: record.isDuplicateRetained,
    },
  };

  await localDb.transaction(
    "rw",
    localDb.prescriptions,
    localDb.customers,
    localDb.auditLogs,
    localDb.syncQueue,
    async () => {
      const existing = await localDb.prescriptions
        .where("[tenantId+referenceNumber]")
        .equals([access.tenantId, referenceNumber])
        .first();
      if (existing) {
        throw new Error(`Prescription reference "${referenceNumber}" already exists.`);
      }

      if (record.customerId) {
        const customer = await localDb.customers.get(record.customerId);
        if (!customer || customer.tenantId !== access.tenantId) {
          throw new Error("Associated customer was not found in this store.");
        }
      }

      await localDb.prescriptions.add(record);
      await localDb.auditLogs.add(audit);
      await localDb.syncQueue.bulkAdd([
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "prescription",
          recordId: record.id,
          operation: "create",
          payload: record,
          actorId: access.userId,
          createdAt: now,
        }),
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "auditLog",
          recordId: audit.id,
          operation: "create",
          payload: audit,
          actorId: access.userId,
          createdAt: now,
        }),
      ]);
    },
  );

  return record;
}

export interface PrescriptionMedicineUsage {
  medicineId: string;
  prescribedQuantity: number;
  maxAuthorizedTotalQty: number;
  alreadyDispensedQty: number;
  remainingAuthorizedQty: number;
  dispenseEvents: number;
}

/**
 * Derives dispensing and refill usage strictly from immutable append-only records
 * (`sales` + `saleItems` and `restrictedRegister`), covering EVERY medicine with
 * `prescriptionRequired: true` — not only Schedule H/H1/X — without mutating
 * immutable `prescriptions` records. Deduplicates by `saleId:medicineId:batchId`
 * so Schedule H/H1/X entries appearing in both tables are never double-counted.
 */
export async function getPrescriptionDispensingUsage(
  tenantId: string,
  prescriptionId: string,
): Promise<PrescriptionMedicineUsage[]> {
  assertTenantAccess(tenantId, "Compliance", "view");
  const rx = await localDb.prescriptions.get(prescriptionId);
  if (!rx || rx.tenantId !== tenantId) return [];

  const registerRows = await localDb.restrictedRegister
    .where("prescriptionId")
    .equals(prescriptionId)
    .filter((row) => row.tenantId === tenantId)
    .toArray();

  const linkedSales = await localDb.sales
    .where("tenantId")
    .equals(tenantId)
    .filter((sale) => sale.prescriptionId === prescriptionId && sale.status === "completed")
    .toArray();

  const saleIds = new Set(linkedSales.map((s) => s.id));
  const saleItems =
    saleIds.size > 0
      ? await localDb.saleItems
          .where("tenantId")
          .equals(tenantId)
          .filter((si) => saleIds.has(si.saleId))
          .toArray()
      : [];

  const multiplier = rx.allowRefill ? 1 + (rx.maxRefills ?? 0) : 1;

  return rx.items.map((item) => {
    const qtyByKey = new Map<string, number>();
    const saleIdSet = new Set<string>();

    for (const r of registerRows) {
      if (r.medicineId !== item.medicineId) continue;
      const key = `${r.saleId}:${r.medicineId}:${r.batchId}`;
      qtyByKey.set(key, Math.max(qtyByKey.get(key) ?? 0, r.quantitySupplied));
      saleIdSet.add(r.saleId);
    }

    for (const si of saleItems) {
      if (si.medicineId !== item.medicineId) continue;
      const key = `${si.saleId}:${si.medicineId}:${si.batchId}`;
      qtyByKey.set(key, Math.max(qtyByKey.get(key) ?? 0, si.quantity));
      saleIdSet.add(si.saleId);
    }

    let alreadyDispensedQty = 0;
    for (const qty of qtyByKey.values()) {
      alreadyDispensedQty += qty;
    }

    const maxAuthorizedTotalQty = item.prescribedQuantity * multiplier;
    return {
      medicineId: item.medicineId,
      prescribedQuantity: item.prescribedQuantity,
      maxAuthorizedTotalQty,
      alreadyDispensedQty,
      remainingAuthorizedQty: Math.max(
        0,
        maxAuthorizedTotalQty - alreadyDispensedQty,
      ),
      dispenseEvents: saleIdSet.size,
    };
  });
}

