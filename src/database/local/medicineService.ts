
import {
  canReviewScheduleClassification,
  isMandatoryPrescriptionSchedule,
  isMedicinePrescriptionRequired,
  requiresExplicitScheduleClassification,
} from "../../app/permissions";
import { assertTenantAccess } from "./serviceAccess";
import { localDb } from "./db";
import { buildSyncOperation } from "./syncQueueService";
import { validateHsnCode } from "../../utils/gst";
import type { AuditLogRecord, MedicineRecord, SyncOperation } from "../../types/domain";

export type CreateMedicineInput = Omit<
  MedicineRecord,
  "id" | "createdAt" | "updatedAt"
>;

export type UpdateMedicineInput = Partial<
  Omit<MedicineRecord, "id" | "tenantId" | "createdAt" | "updatedAt">
> & {
  scheduleChangeReason?: string;
};

export function getDrugScheduleRank(schedule?: string): number {
  switch (schedule) {
    case "X":
      return 5;
    case "H1":
      return 4;
    case "H":
      return 3;
    case "C":
    case "C1":
      return 2;
    case "G":
      return 1;
    default:
      return 0;
  }
}

function createId(): string {
  return crypto.randomUUID();
}

function validateText(value: string, field: string): string {
  const cleaned = value.trim();

  if (!cleaned) {
    throw new Error(`${field} is required.`);
  }

  return cleaned;
}

function createSyncOperation(
  tenantId: string,
  recordId: string,
  operation: SyncOperation["operation"],
  payload: unknown,
): SyncOperation {
  return buildSyncOperation({
    tenantId,
    entity: "medicine",
    recordId,
    operation,
    payload,
  });
}

export async function getMedicines(
  tenantId: string,
): Promise<MedicineRecord[]> {
  assertTenantAccess(tenantId, "Medicines", "view");

  if (!tenantId.trim()) {
    throw new Error("Valid store access is required.");
  }

  return localDb.medicines
    .where("tenantId")
    .equals(tenantId)
    .toArray();
}

export async function searchMedicines(
  tenantId: string,
  searchTerm: string,
): Promise<MedicineRecord[]> {
  const medicines = await getMedicines(tenantId);
  const term = searchTerm.trim().toLowerCase();

  if (!term) {
    return medicines.sort((a, b) => a.name.localeCompare(b.name));
  }

  return medicines
    .filter((medicine) =>
      [
        medicine.name,
        medicine.genericName,
        medicine.manufacturer,
        medicine.sku,
        medicine.barcode,
        medicine.category,
      ].some((value) => value?.toLowerCase().includes(term)),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function addMedicine(
  input: CreateMedicineInput,
): Promise<MedicineRecord> {
  const access = assertTenantAccess(input.tenantId, "Medicines", "manage");

  const tenantId = validateText(input.tenantId, "Store");
  const name = validateText(input.name, "Medicine name");

  if (input.hsnCode?.trim()) {
    const hsnCheck = validateHsnCode(input.hsnCode);
    if (!hsnCheck.valid) throw new Error(hsnCheck.error);
  }
  if (
    input.gstRateBps !== undefined &&
    (!Number.isSafeInteger(input.gstRateBps) ||
      input.gstRateBps < 0 ||
      input.gstRateBps > 5000)
  ) {
    throw new Error("GST rate must be an integer between 0 and 5000 bps (0%–50%).");
  }

  const now = Date.now();
  const schedule = input.schedule;
  const cleanDecisionReason = input.classificationDecisionReason?.trim() || undefined;
  let rxRequired = false;
  let reviewedBy = input.classificationReviewedBy?.trim() || undefined;
  let reviewedAt = input.classificationReviewedAt;

  if (isMandatoryPrescriptionSchedule(schedule)) {
    if (input.prescriptionRequired === false) {
      throw new Error(
        `Schedule ${schedule} medicines cannot be marked non-prescription.`,
      );
    }
    rxRequired = true;
  } else if (requiresExplicitScheduleClassification(schedule)) {
    if (typeof input.prescriptionRequired !== "boolean") {
      throw new Error(
        `Schedule ${schedule} medicines require an explicit prescription policy classification (prescriptionRequired: true, or owner/manager-approved false with documented reason).`,
      );
    }
    if (input.prescriptionRequired === false) {
      if (!canReviewScheduleClassification(access.role)) {
        throw new Error(
          `Only a store owner or manager may classify a Schedule ${schedule} medicine as non-prescription (OTC).`,
        );
      }
      if (!cleanDecisionReason) {
        throw new Error(
          `Provide a documented classificationDecisionReason to approve Schedule ${schedule} as non-prescription.`,
        );
      }
      rxRequired = false;
      reviewedBy = access.userId;
      reviewedAt = now;
    } else {
      rxRequired = true;
      if (cleanDecisionReason) {
        reviewedBy = access.userId;
        reviewedAt = now;
      }
    }
  } else {
    rxRequired = Boolean(input.prescriptionRequired);
  }

  const medicine: MedicineRecord = {
    ...input,
    id: createId(),
    tenantId,
    name,
    genericName: input.genericName?.trim() || undefined,
    manufacturer: input.manufacturer?.trim() || undefined,
    sku: input.sku?.trim() || undefined,
    barcode: input.barcode?.trim() || undefined,
    hsnCode: input.hsnCode?.replace(/\s+/g, "").trim() || undefined,
    prescriptionRequired: rxRequired,
    classificationDecisionReason: cleanDecisionReason,
    classificationReviewedBy: reviewedBy,
    classificationReviewedAt: reviewedAt,
    createdAt: now,
    updatedAt: now,
  };

  await localDb.transaction(
    "rw",
    localDb.medicines,
    localDb.auditLogs,
    localDb.syncQueue,
    async () => {
      const existing = await localDb.medicines
        .where("tenantId")
        .equals(tenantId)
        .toArray();

      const duplicate = existing.some((item) => {
        const sameName =
          item.name.toLowerCase() === medicine.name.toLowerCase();

        const sameSku =
          Boolean(medicine.sku) &&
          item.sku?.toLowerCase() === medicine.sku?.toLowerCase();

        const sameBarcode =
          Boolean(medicine.barcode) &&
          item.barcode === medicine.barcode;

        return sameName || sameSku || sameBarcode;
      });

      if (duplicate) {
        throw new Error(
          "A medicine with the same name, SKU or barcode already exists.",
        );
      }

      await localDb.medicines.add(medicine);

      await localDb.syncQueue.add(
        createSyncOperation(
          tenantId,
          medicine.id,
          "create",
          medicine,
        ),
      );

      if (
        (schedule && schedule !== "OTC") ||
        rxRequired ||
        Boolean(cleanDecisionReason)
      ) {
        const audit: AuditLogRecord = {
          id: createId(),
          tenantId,
          entity: "medicine",
          entityId: medicine.id,
          action: "create",
          description: `Classified ${medicine.name} (Schedule: ${schedule ?? "OTC"}, Rx: ${rxRequired}).`,
          performedBy: access.userId,
          performedByName: access.role,
          createdAt: now,
          metadata: {
            schedule: schedule ?? "OTC",
            prescriptionRequired: rxRequired,
            classificationDecisionReason: cleanDecisionReason,
            classificationReviewedBy: reviewedBy,
          },
        };
        await localDb.auditLogs.add(audit);
        await localDb.syncQueue.add(
          buildSyncOperation({
            tenantId,
            entity: "auditLog",
            recordId: audit.id,
            operation: "create",
            payload: audit,
            actorId: access.userId,
            createdAt: now,
          }),
        );
      }
    },
  );

  return medicine;
}

export async function updateMedicine(
  tenantId: string,
  medicineId: string,
  changes: UpdateMedicineInput,
): Promise<MedicineRecord> {
  const access = assertTenantAccess(tenantId, "Medicines", "manage");

  validateText(tenantId, "Store");
  validateText(medicineId, "Medicine ID");

  let updatedMedicine: MedicineRecord | undefined;

  await localDb.transaction(
    "rw",
    localDb.medicines,
    localDb.auditLogs,
    localDb.syncQueue,
    async () => {
      const existing = await localDb.medicines.get(medicineId);

      if (!existing || existing.tenantId !== tenantId) {
        throw new Error("Medicine not found in this store.");
      }

      const name = changes.name?.trim();

      if (changes.name !== undefined && !name) {
        throw new Error("Medicine name is required.");
      }

      if (changes.hsnCode !== undefined && changes.hsnCode.trim()) {
        const hsnCheck = validateHsnCode(changes.hsnCode);
        if (!hsnCheck.valid) throw new Error(hsnCheck.error);
      }
      if (
        changes.gstRateBps !== undefined &&
        (!Number.isSafeInteger(changes.gstRateBps) ||
          changes.gstRateBps < 0 ||
          changes.gstRateBps > 5000)
      ) {
        throw new Error("GST rate must be an integer between 0 and 5000 bps (0%–50%).");
      }

      const nextSchedule =
        changes.schedule !== undefined ? changes.schedule : existing.schedule;
      const prevRank = getDrugScheduleRank(existing.schedule);
      const nextRank = getDrugScheduleRank(nextSchedule);
      const existingRx = isMedicinePrescriptionRequired(existing);
      const isScheduleDowngrade = nextRank < prevRank;
      const reasonInput =
        changes.classificationDecisionReason?.trim() ||
        changes.scheduleChangeReason?.trim() ||
        undefined;

      if (
        isMandatoryPrescriptionSchedule(nextSchedule) &&
        changes.prescriptionRequired === false
      ) {
        throw new Error(
          `Schedule ${nextSchedule} medicines must remain marked as prescription-required.`,
        );
      }

      if (
        requiresExplicitScheduleClassification(nextSchedule) &&
        changes.schedule !== undefined &&
        changes.schedule !== existing.schedule &&
        typeof changes.prescriptionRequired !== "boolean"
      ) {
        throw new Error(
          `Changing a medicine to Schedule ${nextSchedule} requires an explicit prescriptionRequired classification.`,
        );
      }

      const resolvedRxRequired = isMandatoryPrescriptionSchedule(nextSchedule)
        ? true
        : requiresExplicitScheduleClassification(nextSchedule)
          ? typeof changes.prescriptionRequired === "boolean"
            ? changes.prescriptionRequired
            : existingRx
          : typeof changes.prescriptionRequired === "boolean"
            ? changes.prescriptionRequired
            : existingRx;

      const isRxDowngrade = existingRx && !resolvedRxRequired;
      const isNewScheduleNonRxApproval =
        requiresExplicitScheduleClassification(nextSchedule) &&
        resolvedRxRequired === false &&
        (existing.schedule !== nextSchedule ||
          existing.prescriptionRequired !== false ||
          changes.classificationDecisionReason !== undefined);

      if (isScheduleDowngrade || isRxDowngrade || isNewScheduleNonRxApproval) {
        if (!canReviewScheduleClassification(access.role)) {
          throw new Error(
            "Only a store owner or manager may downgrade a medicine's legal schedule or approve a Schedule G/C/C1 non-prescription exemption.",
          );
        }
        if (!reasonInput) {
          throw new Error(
            "Provide a documented reason (classificationDecisionReason / scheduleChangeReason) to downgrade a legal schedule or exempt prescription requirement.",
          );
        }
      }

      const now = Date.now();
      const { scheduleChangeReason, ...persistedChanges } = changes;
      const cleanReviewUpdate =
        isScheduleDowngrade ||
        isRxDowngrade ||
        isNewScheduleNonRxApproval ||
        Boolean(reasonInput);

      const updated: MedicineRecord = {
        ...existing,
        ...persistedChanges,
        id: existing.id,
        tenantId: existing.tenantId,
        createdAt: existing.createdAt,
        name: name ?? existing.name,
        genericName:
          changes.genericName !== undefined
            ? changes.genericName.trim() || undefined
            : existing.genericName,
        manufacturer:
          changes.manufacturer !== undefined
            ? changes.manufacturer.trim() || undefined
            : existing.manufacturer,
        sku:
          changes.sku !== undefined
            ? changes.sku.trim() || undefined
            : existing.sku,
        barcode:
          changes.barcode !== undefined
            ? changes.barcode.trim() || undefined
            : existing.barcode,
        hsnCode:
          changes.hsnCode !== undefined
            ? changes.hsnCode.replace(/\s+/g, "").trim() || undefined
            : existing.hsnCode,
        schedule: nextSchedule,
        prescriptionRequired: resolvedRxRequired,
        classificationDecisionReason: cleanReviewUpdate
          ? reasonInput ?? existing.classificationDecisionReason
          : existing.classificationDecisionReason,
        classificationReviewedBy: cleanReviewUpdate
          ? access.userId
          : existing.classificationReviewedBy,
        classificationReviewedAt: cleanReviewUpdate
          ? now
          : existing.classificationReviewedAt,
        updatedAt: now,
      };

      const allMedicines = await localDb.medicines
        .where("tenantId")
        .equals(tenantId)
        .toArray();

      const duplicate = allMedicines.some((item) => {
        if (item.id === medicineId) return false;

        const sameName =
          item.name.toLowerCase() === updated.name.toLowerCase();

        const sameSku =
          Boolean(updated.sku) &&
          item.sku?.toLowerCase() === updated.sku?.toLowerCase();

        const sameBarcode =
          Boolean(updated.barcode) &&
          item.barcode === updated.barcode;

        return sameName || sameSku || sameBarcode;
      });

      if (duplicate) {
        throw new Error(
          "Another medicine with the same name, SKU or barcode already exists.",
        );
      }

      await localDb.medicines.put(updated);

      const complianceChanged =
        updated.schedule !== existing.schedule ||
        updated.prescriptionRequired !== existing.prescriptionRequired ||
        updated.classificationDecisionReason !== existing.classificationDecisionReason ||
        updated.gstRateBps !== existing.gstRateBps ||
        updated.gstInclusive !== existing.gstInclusive ||
        updated.hsnCode !== existing.hsnCode;

      if (complianceChanged) {
        const audit: AuditLogRecord = {
          id: createId(),
          tenantId,
          entity: "medicine",
          entityId: medicineId,
          action: "update",
          description: `Updated compliance classification for ${updated.name} (Schedule: ${existing.schedule ?? "none"} -> ${updated.schedule ?? "none"}, Rx: ${existing.prescriptionRequired} -> ${updated.prescriptionRequired}, GST: ${existing.gstRateBps ?? "none"} -> ${updated.gstRateBps ?? "none"} bps).`,
          performedBy: access.userId,
          performedByName: access.role,
          createdAt: now,
          metadata: {
            previousSchedule: existing.schedule,
            newSchedule: updated.schedule,
            previousPrescriptionRequired: existing.prescriptionRequired,
            newPrescriptionRequired: updated.prescriptionRequired,
            previousHsnCode: existing.hsnCode,
            newHsnCode: updated.hsnCode,
            previousGstRateBps: existing.gstRateBps,
            newGstRateBps: updated.gstRateBps,
            scheduleDowngrade: isScheduleDowngrade,
            reason:
              reasonInput || scheduleChangeReason?.trim() || undefined,
          },
        };
        await localDb.auditLogs.add(audit);
        await localDb.syncQueue.add(
          buildSyncOperation({
            tenantId,
            entity: "auditLog",
            recordId: audit.id,
            operation: "create",
            payload: audit,
            actorId: access.userId,
            createdAt: now,
          }),
        );
      }

      await localDb.syncQueue.add(
        createSyncOperation(
          tenantId,
          medicineId,
          "update",
          updated,
        ),
      );

      updatedMedicine = updated;
    },
  );

  if (!updatedMedicine) {
    throw new Error("Medicine update failed.");
  }

  return updatedMedicine;
}

export async function deleteMedicine(
  tenantId: string,
  medicineId: string,
): Promise<void> {
  const access = assertTenantAccess(tenantId, "Medicines", "manage");
  if (access.role !== "owner" && access.role !== "manager") {
    throw new Error("Only the store owner or manager can delete medicines.");
  }

  validateText(tenantId, "Store");
  validateText(medicineId, "Medicine ID");

  await localDb.transaction(
    "rw",
    localDb.medicines,
    localDb.batches,
    localDb.syncQueue,
    async () => {
      const medicine = await localDb.medicines.get(medicineId);

      if (!medicine || medicine.tenantId !== tenantId) {
        throw new Error("Medicine not found in this store.");
      }

      const batches = await localDb.batches
        .where("[tenantId+medicineId]")
        .equals([tenantId, medicineId])
        .toArray();

      if (batches.some((batch) => batch.quantity > 0)) {
        throw new Error(
          "This medicine has available stock. Remove or adjust its stock before deleting it.",
        );
      }

      await localDb.medicines.delete(medicineId);

      await localDb.syncQueue.add(
        createSyncOperation(
          tenantId,
          medicineId,
          "delete",
          { id: medicineId, tenantId },
        ),
      );
    },
  );
}
