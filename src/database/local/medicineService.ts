
import { assertTenantAccess } from "./serviceAccess";
import { localDb } from "./db";
import type { MedicineRecord, SyncOperation } from "../../types/domain";

export type CreateMedicineInput = Omit<
  MedicineRecord,
  "id" | "createdAt" | "updatedAt"
>;

export type UpdateMedicineInput = Partial<
  Omit<MedicineRecord, "id" | "tenantId" | "createdAt" | "updatedAt">
>;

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
  return {
    id: createId(),
    tenantId,
    entity: "medicines",
    recordId,
    operation,
    payload,
    createdAt: Date.now(),
    attempts: 0,
    status: "pending",
  };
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
  assertTenantAccess(input.tenantId, "Medicines", "manage");

  const tenantId = validateText(input.tenantId, "Store");
  const name = validateText(input.name, "Medicine name");

  const medicine: MedicineRecord = {
    ...input,
    id: createId(),
    tenantId,
    name,
    genericName: input.genericName?.trim() || undefined,
    manufacturer: input.manufacturer?.trim() || undefined,
    sku: input.sku?.trim() || undefined,
    barcode: input.barcode?.trim() || undefined,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  await localDb.transaction(
    "rw",
    localDb.medicines,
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
    },
  );

  return medicine;
}

export async function updateMedicine(
  tenantId: string,
  medicineId: string,
  changes: UpdateMedicineInput,
): Promise<MedicineRecord> {
  assertTenantAccess(tenantId, "Medicines", "manage");

  validateText(tenantId, "Store");
  validateText(medicineId, "Medicine ID");

  let updatedMedicine: MedicineRecord | undefined;

  await localDb.transaction(
    "rw",
    localDb.medicines,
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

      const updated: MedicineRecord = {
        ...existing,
        ...changes,
        id: existing.id,
        tenantId: existing.tenantId,
        createdAt: existing.createdAt,
        name: name ?? existing.name,
        genericName: changes.genericName?.trim() || existing.genericName,
        manufacturer: changes.manufacturer?.trim() || existing.manufacturer,
        sku: changes.sku?.trim() || existing.sku,
        barcode: changes.barcode?.trim() || existing.barcode,
        updatedAt: Date.now(),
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
