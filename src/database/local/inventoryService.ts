import Dexie from "dexie";
import { localDb } from "./db";
import {
  assertActorMatchesSession,
  assertPermission,
  assertTenantAccess,
} from "./serviceAccess";
import { canDeleteStoreRecord } from "../../app/permissions";
import type {
  BatchRecord,
  StockMovementRecord,
  SyncOperation,
} from "../../types/domain";

export type CreateBatchInput = Omit<
  BatchRecord,
  "id" | "createdAt" | "updatedAt"
>;

export type UpdateBatchInput = Partial<
  Omit<
    BatchRecord,
    "id" | "tenantId" | "medicineId" | "createdAt" | "updatedAt"
  >
>;

function createId(): string {
  return crypto.randomUUID();
}

function validateId(value: string, label: string): string {
  const clean = value.trim();
  if (!clean) {
    throw new Error(`${label} is required.`);
  }
  return clean;
}

function validateBatch(input: {
  batchNumber: string;
  expiryMonth: number;
  expiryYear: number;
  mrpPaise: number;
  purchasePaise: number;
  quantity: number;
}) {
  if (!input.batchNumber.trim()) {
    throw new Error("Batch number is required.");
  }

  if (
    !Number.isInteger(input.expiryMonth) ||
    input.expiryMonth < 1 ||
    input.expiryMonth > 12
  ) {
    throw new Error("Expiry month must be between 1 and 12.");
  }

  if (
    !Number.isInteger(input.expiryYear) ||
    input.expiryYear < new Date().getFullYear()
  ) {
    throw new Error("Please enter a valid expiry year.");
  }

  if (
    !Number.isSafeInteger(input.mrpPaise) ||
    input.mrpPaise < 0 ||
    !Number.isSafeInteger(input.purchasePaise) ||
    input.purchasePaise < 0
  ) {
    throw new Error("Prices must be valid non-negative amounts in paise.");
  }

  if (input.purchasePaise > input.mrpPaise) {
    throw new Error("Purchase price cannot be greater than MRP.");
  }

  if (!Number.isSafeInteger(input.quantity) || input.quantity < 0) {
    throw new Error("Stock quantity must be a non-negative whole number.");
  }
}

async function enqueueSync(
  tenantId: string,
  entity: string,
  recordId: string,
  operation: SyncOperation["operation"],
  payload: unknown,
) {
  const syncOperation: SyncOperation = {
    id: createId(),
    tenantId,
    entity,
    recordId,
    operation,
    payload,
    createdAt: Date.now(),
    attempts: 0,
    status: "pending",
  };

  await localDb.syncQueue.add(syncOperation);
}

/**
 * Stock movements are strictly append-only (never updated or deleted).
 * Callers must already have verified tenant access and batch ownership.
 */
async function recordStockMovement(input: {
  tenantId: string;
  medicineId: string;
  batchId: string;
  type: StockMovementRecord["type"];
  quantityChange: number;
  note: string;
  createdBy: string;
}) {
  if (!Number.isSafeInteger(input.quantityChange) || input.quantityChange === 0) {
    throw new Error("Stock movement quantity change must be a non-zero integer.");
  }

  const movement: StockMovementRecord = {
    id: createId(),
    tenantId: input.tenantId,
    medicineId: input.medicineId,
    batchId: input.batchId,
    type: input.type,
    quantityChange: input.quantityChange,
    operationId: createId(),
    note: input.note.trim(),
    createdAt: Date.now(),
    createdBy: input.createdBy,
  };

  await localDb.stockMovements.add(movement);

  await enqueueSync(
    input.tenantId,
    "stockMovement",
    movement.id,
    "create",
    movement,
  );

  return movement;
}

export async function getBatches(tenantId: string) {
  assertTenantAccess(tenantId, "Inventory & Batches", "view");

  return localDb.batches
    .where("tenantId")
    .equals(tenantId)
    .toArray();
}

export async function getMedicineBatches(
  tenantId: string,
  medicineId: string,
) {
  assertTenantAccess(tenantId, "Inventory & Batches", "view");
  if (!medicineId.trim()) return [];

  return localDb.batches
    .where("[tenantId+medicineId]")
    .equals([tenantId, medicineId])
    .toArray();
}

export async function getStockMovements(
  tenantId: string,
  batchId?: string,
) {
  assertTenantAccess(tenantId, "Inventory & Batches", "view");

  const movements = batchId
    ? await localDb.stockMovements
        .where("[tenantId+batchId+createdAt]")
        .between(
          [tenantId, batchId, Dexie.minKey],
          [tenantId, batchId, Dexie.maxKey],
        )
        .toArray()
    : await localDb.stockMovements
        .where("[tenantId+createdAt]")
        .between(
          [tenantId, Dexie.minKey],
          [tenantId, Dexie.maxKey],
        )
        .toArray();

  return movements.sort((a, b) => b.createdAt - a.createdAt);
}

export async function addBatch(
  input: CreateBatchInput,
  createdBy: string,
) {
  const access = assertTenantAccess(
    input.tenantId,
    "Inventory & Batches",
    "manage",
  );
  assertActorMatchesSession(access, createdBy, "batch creation");
  validateId(input.medicineId, "Medicine ID");
  validateBatch(input);

  return localDb.transaction(
    "rw",
    localDb.batches,
    localDb.medicines,
    localDb.stockMovements,
    localDb.syncQueue,
    async () => {
      const medicine = await localDb.medicines.get(input.medicineId);

      if (!medicine || medicine.tenantId !== access.tenantId) {
        throw new Error("Medicine not found in this store.");
      }

      const existing = await localDb.batches
        .where("[tenantId+medicineId]")
        .equals([access.tenantId, input.medicineId])
        .toArray();

      const duplicate = existing.some(
        (batch) =>
          batch.batchNumber.trim().toLowerCase() ===
          input.batchNumber.trim().toLowerCase(),
      );

      if (duplicate) {
        throw new Error("This batch number already exists for this medicine.");
      }

      const now = Date.now();

      const batch: BatchRecord = {
        ...input,
        tenantId: access.tenantId,
        batchNumber: input.batchNumber.trim(),
        id: createId(),
        createdAt: now,
        updatedAt: now,
      };

      await localDb.batches.add(batch);
      await enqueueSync(
        access.tenantId,
        "batch",
        batch.id,
        "create",
        batch,
      );

      if (batch.quantity > 0) {
        await recordStockMovement({
          tenantId: batch.tenantId,
          medicineId: batch.medicineId,
          batchId: batch.id,
          type: "adjustment",
          quantityChange: batch.quantity,
          note: "Opening stock",
          createdBy: access.userId,
        });
      }

      return batch;
    },
  );
}

export async function updateBatch(
  tenantId: string,
  batchId: string,
  changes: UpdateBatchInput,
  createdBy: string,
) {
  const access = assertTenantAccess(tenantId, "Inventory & Batches", "manage");
  assertActorMatchesSession(access, createdBy, "batch update");
  validateId(batchId, "Batch ID");

  return localDb.transaction(
    "rw",
    localDb.batches,
    localDb.stockMovements,
    localDb.syncQueue,
    async () => {
      const existing = await localDb.batches.get(batchId);

      if (!existing || existing.tenantId !== access.tenantId) {
        throw new Error("Batch not found.");
      }

      const updated: BatchRecord = {
        ...existing,
        ...changes,
        id: existing.id,
        tenantId: existing.tenantId,
        medicineId: existing.medicineId,
        createdAt: existing.createdAt,
        batchNumber: (changes.batchNumber ?? existing.batchNumber).trim(),
        updatedAt: Date.now(),
      };

      validateBatch(updated);

      const otherBatches = await localDb.batches
        .where("[tenantId+medicineId]")
        .equals([access.tenantId, existing.medicineId])
        .toArray();

      const duplicate = otherBatches.some(
        (batch) =>
          batch.id !== batchId &&
          batch.batchNumber.trim().toLowerCase() ===
            updated.batchNumber.toLowerCase(),
      );

      if (duplicate) {
        throw new Error("This batch number already exists.");
      }

      const quantityChange = updated.quantity - existing.quantity;

      await localDb.batches.put(updated);

      await enqueueSync(
        access.tenantId,
        "batch",
        batchId,
        "update",
        updated,
      );

      if (quantityChange !== 0) {
        await recordStockMovement({
          tenantId: access.tenantId,
          medicineId: existing.medicineId,
          batchId,
          type: "adjustment",
          quantityChange,
          note: "Quantity changed while editing batch",
          createdBy: access.userId,
        });
      }

      return updated;
    },
  );
}

export async function adjustBatchStock(
  tenantId: string,
  batchId: string,
  quantityChange: number,
  note: string,
  createdBy: string,
) {
  const access = assertTenantAccess(tenantId, "Inventory & Batches", "manage");
  assertActorMatchesSession(access, createdBy, "stock adjustment");
  validateId(batchId, "Batch ID");

  if (!Number.isSafeInteger(quantityChange) || quantityChange === 0) {
    throw new Error("Enter a valid non-zero stock adjustment.");
  }

  if (!note.trim()) {
    throw new Error("Please provide a reason for stock adjustment.");
  }

  return localDb.transaction(
    "rw",
    localDb.batches,
    localDb.stockMovements,
    localDb.syncQueue,
    async () => {
      const batch = await localDb.batches.get(batchId);

      if (!batch || batch.tenantId !== access.tenantId) {
        throw new Error("Batch not found.");
      }

      const newQuantity = batch.quantity + quantityChange;

      if (!Number.isSafeInteger(newQuantity) || newQuantity < 0) {
        throw new Error("Stock cannot become negative.");
      }

      const updated: BatchRecord = {
        ...batch,
        quantity: newQuantity,
        updatedAt: Date.now(),
      };

      await localDb.batches.put(updated);

      await enqueueSync(
        access.tenantId,
        "batch",
        batchId,
        "update",
        updated,
      );

      await recordStockMovement({
        tenantId: access.tenantId,
        medicineId: batch.medicineId,
        batchId,
        type: "adjustment",
        quantityChange,
        note,
        createdBy: access.userId,
      });

      return updated;
    },
  );
}

export async function deleteBatch(
  tenantId: string,
  batchId: string,
) {
  const access = assertTenantAccess(tenantId, "Inventory & Batches", "manage");
  assertPermission(
    canDeleteStoreRecord(access.role),
    "Only the store owner or manager can delete inventory batches.",
  );
  validateId(batchId, "Batch ID");

  return localDb.transaction(
    "rw",
    localDb.batches,
    localDb.stockMovements,
    localDb.saleItems,
    localDb.purchaseItems,
    localDb.syncQueue,
    async () => {
      const batch = await localDb.batches.get(batchId);

      if (!batch || batch.tenantId !== access.tenantId) {
        throw new Error("Batch not found.");
      }

      if (batch.quantity > 0) {
        throw new Error("Cannot delete a batch with available stock.");
      }

      const [movementCount, saleItemCount, purchaseItemCount] =
        await Promise.all([
          localDb.stockMovements
            .where("[tenantId+batchId+createdAt]")
            .between(
              [access.tenantId, batchId, Dexie.minKey],
              [access.tenantId, batchId, Dexie.maxKey],
            )
            .count(),
          localDb.saleItems
            .where("tenantId")
            .equals(access.tenantId)
            .filter((item) => item.batchId === batchId)
            .count(),
          localDb.purchaseItems
            .where("tenantId")
            .equals(access.tenantId)
            .filter((item) => item.batchId === batchId)
            .count(),
        ]);

      if (movementCount > 0 || saleItemCount > 0 || purchaseItemCount > 0) {
        throw new Error(
          "Cannot delete a batch with stock movement, sale, or purchase history.",
        );
      }

      await localDb.batches.delete(batchId);

      await enqueueSync(
        access.tenantId,
        "batch",
        batchId,
        "delete",
        { id: batchId, tenantId: access.tenantId },
      );

      return true;
    },
  );
}

export async function getInventorySummary(tenantId: string) {
  const batches = await getBatches(tenantId);
  const now = new Date();

  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();

  const activeBatches = batches.filter((batch) => batch.quantity > 0);

  const expiredBatches = activeBatches.filter(
    (batch) =>
      batch.expiryYear < currentYear ||
      (batch.expiryYear === currentYear &&
        batch.expiryMonth < currentMonth),
  );

  const expiringSoon = activeBatches.filter((batch) => {
    const expiry = batch.expiryYear * 12 + batch.expiryMonth;
    const current = currentYear * 12 + currentMonth;

    return expiry >= current && expiry <= current + 3;
  });

  const totalUnits = activeBatches.reduce(
    (total, batch) => total + batch.quantity,
    0,
  );

  const stockValuePaise = activeBatches.reduce(
    (total, batch) => total + batch.quantity * batch.purchasePaise,
    0,
  );

  return {
    totalBatches: batches.length,
    totalUnits,
    expiredBatches: expiredBatches.length,
    expiringSoon: expiringSoon.length,
    stockValuePaise,
  };
}

export async function getFefoBatches(
  tenantId: string,
  medicineId: string,
) {
  const batches = await getMedicineBatches(tenantId, medicineId);
  const now = new Date();
  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();

  return batches
    .filter(
      (batch) =>
        batch.quantity > 0 &&
        (batch.expiryYear > currentYear ||
          (batch.expiryYear === currentYear &&
            batch.expiryMonth >= currentMonth)),
    )
    .sort(
      (a, b) =>
        a.expiryYear - b.expiryYear ||
        a.expiryMonth - b.expiryMonth,
    );
}
