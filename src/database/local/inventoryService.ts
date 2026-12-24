import Dexie from "dexie";
import { localDb } from "./db";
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

function validateActor(createdBy: string) {
  if (!createdBy?.trim()) {
    throw new Error("Authenticated user ID is required.");
  }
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
    !Number.isInteger(input.mrpPaise) ||
    input.mrpPaise < 0 ||
    !Number.isInteger(input.purchasePaise) ||
    input.purchasePaise < 0
  ) {
    throw new Error("Prices must be valid non-negative amounts in paise.");
  }

  if (input.purchasePaise > input.mrpPaise) {
    throw new Error("Purchase price cannot be greater than MRP.");
  }

  if (!Number.isInteger(input.quantity) || input.quantity < 0) {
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

async function recordStockMovement(
  input: {
    tenantId: string;
    medicineId: string;
    batchId: string;
    quantityChange: number;
    note: string;
    createdBy: string;
  },
) {
  if (input.quantityChange === 0) return null;

  const movement: StockMovementRecord = {
    id: createId(),
    tenantId: input.tenantId,
    medicineId: input.medicineId,
    batchId: input.batchId,
    type: "adjustment",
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
  if (!tenantId) return [];

  return localDb.batches
    .where("tenantId")
    .equals(tenantId)
    .toArray();
}

export async function getMedicineBatches(
  tenantId: string,
  medicineId: string,
) {
  if (!tenantId || !medicineId) return [];

  return localDb.batches
    .where("[tenantId+medicineId]")
    .equals([tenantId, medicineId])
    .toArray();
}

export async function getStockMovements(
  tenantId: string,
  batchId?: string,
) {
  if (!tenantId) return [];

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
  validateActor(createdBy);
  validateBatch(input);

  return localDb.transaction(
    "rw",
    localDb.batches,
    localDb.medicines,
    localDb.stockMovements,
    localDb.syncQueue,
    async () => {
      const medicine = await localDb.medicines.get(input.medicineId);

      if (!medicine || medicine.tenantId !== input.tenantId) {
        throw new Error("Medicine not found in this store.");
      }

      const existing = await getMedicineBatches(
        input.tenantId,
        input.medicineId,
      );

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
        batchNumber: input.batchNumber.trim(),
        id: createId(),
        createdAt: now,
        updatedAt: now,
      };

      await localDb.batches.add(batch);
      await enqueueSync(
        input.tenantId,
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
          quantityChange: batch.quantity,
          note: "Opening stock",
          createdBy,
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
  validateActor(createdBy);

  return localDb.transaction(
    "rw",
    localDb.batches,
    localDb.stockMovements,
    localDb.syncQueue,
    async () => {
      const existing = await localDb.batches.get(batchId);

      if (!existing || existing.tenantId !== tenantId) {
        throw new Error("Batch not found.");
      }

      const updated: BatchRecord = {
        ...existing,
        ...changes,
        batchNumber: (changes.batchNumber ?? existing.batchNumber).trim(),
        updatedAt: Date.now(),
      };

      validateBatch(updated);

      const otherBatches = await getMedicineBatches(
        tenantId,
        existing.medicineId,
      );

      const duplicate = otherBatches.some(
        (batch) =>
          batch.id !== batchId &&
          batch.batchNumber.toLowerCase() ===
            updated.batchNumber.toLowerCase(),
      );

      if (duplicate) {
        throw new Error("This batch number already exists.");
      }

      const quantityChange = updated.quantity - existing.quantity;

      await localDb.batches.put(updated);

      await enqueueSync(
        tenantId,
        "batch",
        batchId,
        "update",
        updated,
      );

      if (quantityChange !== 0) {
        await recordStockMovement({
          tenantId,
          medicineId: existing.medicineId,
          batchId,
          quantityChange,
          note: "Quantity changed while editing batch",
          createdBy,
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
  validateActor(createdBy);

  if (!Number.isInteger(quantityChange) || quantityChange === 0) {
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

      if (!batch || batch.tenantId !== tenantId) {
        throw new Error("Batch not found.");
      }

      const newQuantity = batch.quantity + quantityChange;

      if (newQuantity < 0) {
        throw new Error("Stock cannot become negative.");
      }

      const updated: BatchRecord = {
        ...batch,
        quantity: newQuantity,
        updatedAt: Date.now(),
      };

      await localDb.batches.put(updated);

      await enqueueSync(
        tenantId,
        "batch",
        batchId,
        "update",
        updated,
      );

      await recordStockMovement({
        tenantId,
        medicineId: batch.medicineId,
        batchId,
        quantityChange,
        note,
        createdBy,
      });

      return updated;
    },
  );
}

export async function deleteBatch(
  tenantId: string,
  batchId: string,
) {
  return localDb.transaction(
    "rw",
    localDb.batches,
    localDb.syncQueue,
    async () => {
      const batch = await localDb.batches.get(batchId);

      if (!batch || batch.tenantId !== tenantId) {
        throw new Error("Batch not found.");
      }

      if (batch.quantity > 0) {
        throw new Error("Cannot delete a batch with available stock.");
      }

      await localDb.batches.delete(batchId);

      await enqueueSync(
        tenantId,
        "batch",
        batchId,
        "delete",
        { id: batchId, tenantId },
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
