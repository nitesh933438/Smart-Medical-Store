import "./returnsDatabase";

import { localDb } from "./db";
import { derivePurchaseBalance } from "./accountingService";
import { postPurchaseReturnJournalInTx } from "./accountingEngine";
import { buildSyncOperation } from "./syncQueueService";
import { assertTenantAccess } from "./serviceAccess";
import { tryIstDateKeyToNoonMs } from "../../utils/format";
import { calculateSection170RoundOff } from "../../utils/gst";

import type {
  AuditLogRecord,
  BatchRecord,
  PurchaseItemRecord,
  PurchaseRecord,
  StockMovementRecord,
  SyncOperation,
} from "../../types/domain";

import type {
  CreatePurchaseReturnInput,
  PurchaseReturnItemRecord,
  PurchaseReturnRecord,
} from "../../types/returnsTypes";

import type {
  PaymentAllocationRecord,
  PaymentLedgerRecord,
} from "../../types/paymentLedgerTypes";

function createId(): string {
  return crypto.randomUUID();
}

function validateDate(value: string, fieldName: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(`${fieldName} must be in YYYY-MM-DD format.`);
  }

  if (tryIstDateKeyToNoonMs(value) === null) {
    throw new Error(`${fieldName} is not a valid calendar date.`);
  }
}

function validateQuantity(quantity: number): void {
  if (!Number.isSafeInteger(quantity) || quantity <= 0) {
    throw new Error("Return quantity must be a positive whole number.");
  }
}

function createSyncEntry(
  tenantId: string,
  entity: string,
  recordId: string,
  operation: "create" | "update",
  payload: unknown,
  now: number,
  actorId?: string,
): SyncOperation {
  return buildSyncOperation({
    tenantId,
    entity,
    recordId,
    operation,
    payload,
    createdAt: now,
    actorId,
  });
}

export async function getPurchaseReturns(
  tenantId: string,
): Promise<PurchaseReturnRecord[]> {
  assertTenantAccess(tenantId, "Purchase Returns", "view");

  const table = localDb.table<PurchaseReturnRecord>("purchaseReturns");
  const records = await table.where("tenantId").equals(tenantId).toArray();

  return records.sort((a, b) =>
    b.returnDate.localeCompare(a.returnDate),
  );
}

export async function getPurchaseReturnsByPurchase(
  tenantId: string,
  purchaseId: string,
): Promise<PurchaseReturnRecord[]> {
  assertTenantAccess(tenantId, "Purchase Returns", "view");

  const table = localDb.table<PurchaseReturnRecord>("purchaseReturns");

  return table
    .where("[tenantId+purchaseId]")
    .equals([tenantId, purchaseId])
    .toArray();
}

export async function getPurchaseReturnById(
  tenantId: string,
  returnId: string,
): Promise<PurchaseReturnRecord | undefined> {
  assertTenantAccess(tenantId, "Purchase Returns", "view");

  const table = localDb.table<PurchaseReturnRecord>("purchaseReturns");
  const record = await table.get(returnId);

  return record?.tenantId === tenantId ? record : undefined;
}

export async function createPurchaseReturn(
  input: CreatePurchaseReturnInput,
): Promise<PurchaseReturnRecord> {
  const access = assertTenantAccess(
    input.tenantId,
    "Purchase Returns",
    "manage",
  );

  if (input.createdBy !== access.userId) {
    throw new Error("The active user does not match the return creator.");
  }

  if (!input.purchaseId.trim()) {
    throw new Error("Please select a purchase.");
  }

  validateDate(input.returnDate, "Return date");

  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new Error("Add at least one item to the purchase return.");
  }

  const purchasesTable = localDb.table<PurchaseRecord>("purchases");
  const purchaseItemsTable =
    localDb.table<PurchaseItemRecord>("purchaseItems");
  const batchesTable = localDb.table<BatchRecord>("batches");
  const returnsTable =
    localDb.table<PurchaseReturnRecord>("purchaseReturns");
  const returnItemsTable =
    localDb.table<PurchaseReturnItemRecord>("purchaseReturnItems");
  const movementsTable =
    localDb.table<StockMovementRecord>("stockMovements");
  const ledgerTable = localDb.table<PaymentLedgerRecord>("paymentLedger");
  const allocationsTable = localDb.table<PaymentAllocationRecord>("paymentAllocations");
  const auditTable = localDb.table<AuditLogRecord>("auditLogs");
  const syncTable = localDb.table<SyncOperation>("syncQueue");

  const returnId = createId();
  const now = Date.now();

  return localDb.transaction(
    "rw",
    [
      purchasesTable,
      purchaseItemsTable,
      batchesTable,
      returnsTable,
      returnItemsTable,
      movementsTable,
      ledgerTable,
      allocationsTable,
      auditTable,
      syncTable,
      localDb.accounts,
      localDb.journalEntries,
    ],
    async () => {
      const purchase = await purchasesTable.get(input.purchaseId);

      if (!purchase || purchase.tenantId !== input.tenantId) {
        throw new Error("The selected purchase was not found in this store.");
      }

      if (purchase.status !== "completed") {
        throw new Error("Only completed purchases can be returned.");
      }

      const roundedTotalPaise = purchase.totalPaise + (purchase.roundOffPaise ?? 0);
      const { roundOffPaise: sec170RoundOff, roundedTotalPaise: sec170RoundedTotal } =
        calculateSection170RoundOff(purchase.totalPaise);
      const validExact = purchase.paidPaise + purchase.duePaise === purchase.totalPaise;
      const validRoundedCash =
        purchase.paymentMethod === "cash" &&
        purchase.roundOffPaise !== undefined &&
        purchase.roundOffPaise === sec170RoundOff &&
        sec170RoundOff !== 0 &&
        sec170RoundedTotal > 0 &&
        purchase.duePaise === 0 &&
        (
          (sec170RoundOff > 0 &&
            purchase.paidPaise > purchase.totalPaise &&
            purchase.paidPaise <= roundedTotalPaise) ||
          (sec170RoundOff < 0 && purchase.paidPaise === roundedTotalPaise)
        );
      if (
        !Number.isSafeInteger(purchase.totalPaise) ||
        !Number.isSafeInteger(purchase.paidPaise) ||
        !Number.isSafeInteger(purchase.duePaise) ||
        purchase.totalPaise < 0 ||
        purchase.paidPaise < 0 ||
        purchase.duePaise < 0 ||
        (!validExact && !validRoundedCash)
      ) {
        throw new Error("The original purchase has invalid accounting values.");
      }

      const purchaseItems = await purchaseItemsTable
        .where("[tenantId+purchaseId]")
        .equals([input.tenantId, input.purchaseId])
        .toArray();

      const previousReturns = await returnsTable
        .where("[tenantId+purchaseId]")
        .equals([input.tenantId, input.purchaseId])
        .toArray();

      const previousReturnItems = (
        await Promise.all(
          previousReturns
            .filter((record) => record.status === "completed")
            .map((record) =>
              returnItemsTable
                .where("[tenantId+returnId]")
                .equals([input.tenantId, record.id])
                .toArray(),
            ),
        )
      ).flat();

      const returnedQuantityByItem = new Map<string, number>();
      const returnedAmountByItem = new Map<string, number>();

      for (const item of previousReturnItems) {
        returnedQuantityByItem.set(
          item.purchaseItemId,
          (returnedQuantityByItem.get(item.purchaseItemId) ?? 0) +
            item.quantity,
        );

        returnedAmountByItem.set(
          item.purchaseItemId,
          (returnedAmountByItem.get(item.purchaseItemId) ?? 0) +
            item.returnAmountPaise,
        );
      }

      const requestedIds = new Set<string>();
      const newReturnItems: PurchaseReturnItemRecord[] = [];
      const movements: StockMovementRecord[] = [];
      const updatedBatches = new Map<string, BatchRecord>();

      let totalReturnPaise = 0;

      for (const requested of input.items) {
        validateQuantity(requested.quantity);

        if (!requested.purchaseItemId.trim()) {
          throw new Error("A return item is missing its purchase item ID.");
        }

        if (requestedIds.has(requested.purchaseItemId)) {
          throw new Error("The same purchase item cannot be added twice.");
        }

        requestedIds.add(requested.purchaseItemId);

        const purchaseItem = purchaseItems.find(
          (item) => item.id === requested.purchaseItemId,
        );

        if (!purchaseItem || purchaseItem.tenantId !== input.tenantId) {
          throw new Error("A selected item does not belong to this purchase.");
        }

        if (
          !Number.isSafeInteger(purchaseItem.quantity) ||
          purchaseItem.quantity <= 0 ||
          !Number.isSafeInteger(purchaseItem.lineTotalPaise) ||
          purchaseItem.lineTotalPaise <= 0
        ) {
          throw new Error(
            `The original purchase item ${purchaseItem.medicineName} has invalid values.`,
          );
        }

        const alreadyReturned =
          returnedQuantityByItem.get(purchaseItem.id) ?? 0;
        const alreadyReturnedAmount =
          returnedAmountByItem.get(purchaseItem.id) ?? 0;
        const remainingQuantity =
          purchaseItem.quantity - alreadyReturned;

        if (remainingQuantity < 0 || requested.quantity > remainingQuantity) {
          throw new Error(
            `Return quantity for ${purchaseItem.medicineName} exceeds the remaining purchased quantity (${Math.max(0, remainingQuantity)}).`,
          );
        }

        const currentBatch =
          updatedBatches.get(purchaseItem.batchId) ??
          (await batchesTable.get(purchaseItem.batchId));

        if (!currentBatch || currentBatch.tenantId !== input.tenantId) {
          throw new Error(
            `The stock batch for ${purchaseItem.medicineName} was not found.`,
          );
        }

        if (
          !Number.isSafeInteger(currentBatch.quantity) ||
          currentBatch.quantity < requested.quantity
        ) {
          throw new Error(
            `Not enough stock of ${purchaseItem.medicineName} is available to return. Current batch stock: ${currentBatch.quantity}.`,
          );
        }

        const cumulativeAmount = Math.round(
          (purchaseItem.lineTotalPaise *
            (alreadyReturned + requested.quantity)) /
            purchaseItem.quantity,
        );

        const returnAmountPaise =
          cumulativeAmount - alreadyReturnedAmount;

        if (
          !Number.isSafeInteger(returnAmountPaise) ||
          returnAmountPaise <= 0
        ) {
          throw new Error(
            `Could not calculate a valid purchase return amount for ${purchaseItem.medicineName}.`,
          );
        }

        const returnItem: PurchaseReturnItemRecord = {
          id: createId(),
          tenantId: input.tenantId,
          returnId,
          purchaseId: purchase.id,
          purchaseItemId: purchaseItem.id,
          medicineId: purchaseItem.medicineId,
          batchId: purchaseItem.batchId,
          medicineName: purchaseItem.medicineName,
          batchNumber: purchaseItem.batchNumber,
          quantity: requested.quantity,
          purchasePricePaise: purchaseItem.purchasePricePaise,
          returnAmountPaise,
          createdAt: now,
        };

        newReturnItems.push(returnItem);
        totalReturnPaise += returnAmountPaise;

        returnedQuantityByItem.set(
          purchaseItem.id,
          alreadyReturned + requested.quantity,
        );
        returnedAmountByItem.set(
          purchaseItem.id,
          cumulativeAmount,
        );

        updatedBatches.set(purchaseItem.batchId, {
          ...currentBatch,
          quantity: currentBatch.quantity - requested.quantity,
          updatedAt: now,
        });

        movements.push({
          id: createId(),
          tenantId: input.tenantId,
          medicineId: purchaseItem.medicineId,
          batchId: purchaseItem.batchId,
          type: "return",
          quantityChange: -requested.quantity,
          referenceId: returnId,
          operationId: createId(),
          note: `Purchase return against invoice ${purchase.invoiceNumber}`,
          createdAt: now,
          createdBy: access.userId,
        });
      }

      const existingAllocations = await allocationsTable
        .where("[tenantId+targetType+targetId]")
        .equals([input.tenantId, "purchase", purchase.id])
        .toArray();

      const currentBalance = derivePurchaseBalance(
        purchase,
        previousReturns,
        existingAllocations,
      );

      if (
        !Number.isSafeInteger(totalReturnPaise) ||
        totalReturnPaise <= 0 ||
        totalReturnPaise > currentBalance.netTotalPaise
      ) {
        throw new Error(
          "The purchase return amount is invalid or exceeds the remaining purchase value.",
        );
      }

      // Completed purchases are strictly immutable: derive due reduction and
      // supplier credit without modifying the original purchase document.
      const dueReduction = Math.min(currentBalance.duePaise, totalReturnPaise);
      const supplierCreditPaise = totalReturnPaise - dueReduction;

      const returnRecord: PurchaseReturnRecord = {
        id: returnId,
        tenantId: input.tenantId,
        purchaseId: purchase.id,
        invoiceNumber: purchase.invoiceNumber,
        supplierId: purchase.supplierId,
        supplierName: purchase.supplierName,
        returnDate: input.returnDate,
        items: newReturnItems,
        totalReturnPaise,
        status: "completed",
        reason: input.reason?.trim() ?? "",
        notes: input.notes?.trim() ?? "",
        createdAt: now,
        createdBy: access.userId,
      };

      for (const batch of updatedBatches.values()) {
        await batchesTable.put(batch);
        await syncTable.add(
          createSyncEntry(
            input.tenantId,
            "batch",
            batch.id,
            "update",
            batch,
            now,
            access.userId,
          ),
        );
      }

      await returnsTable.add(returnRecord);
      await returnItemsTable.bulkAdd(newReturnItems);
      await movementsTable.bulkAdd(movements);

      for (const movement of movements) {
        await syncTable.add(
          createSyncEntry(
            input.tenantId,
            "stockMovement",
            movement.id,
            "create",
            movement,
            now,
            access.userId,
          ),
        );
      }

      // Record the complete return, including the portion applied to invoice due.
      const ledgerEntry: PaymentLedgerRecord = {
        id: createId(),
        tenantId: input.tenantId,
        partyType: "supplier",
        partyId: purchase.supplierId,
        partyName: purchase.supplierName,
        entryType: "purchase_return_credit",
        amountPaise: totalReturnPaise,
        allocatedPaise: dueReduction,
        advancePaise: supplierCreditPaise,
        paymentMethod: "credit",
        referenceId: returnId,
        referenceNumber: purchase.invoiceNumber,
        notes:
          input.notes?.trim() ||
          `Purchase return against invoice ${purchase.invoiceNumber}`,
        transactionDate: input.returnDate,
        createdAt: now,
        createdBy: access.userId,
      };

      await ledgerTable.add(ledgerEntry);
      await syncTable.add(
        createSyncEntry(
          input.tenantId,
          "paymentLedger",
          ledgerEntry.id,
          "create",
          ledgerEntry,
          now,
          access.userId,
        ),
      );

      const auditRecord: AuditLogRecord = {
        id: createId(),
        tenantId: input.tenantId,
        entity: "purchase_return",
        entityId: returnId,
        action: "return",
        description: `Purchase return ${returnId} created against invoice ${purchase.invoiceNumber}. Return value: ${totalReturnPaise} paise.`,
        performedBy: access.userId,
        performedByName: access.userId,
        createdAt: now,
        metadata: {
          purchaseId: purchase.id,
          invoiceNumber: purchase.invoiceNumber,
          totalReturnPaise,
          dueReductionPaise: dueReduction,
          supplierCreditPaise,
          itemCount: newReturnItems.length,
        },
      };

      await auditTable.add(auditRecord);
      await syncTable.add(
        createSyncEntry(
          input.tenantId,
          "auditLog",
          auditRecord.id,
          "create",
          auditRecord,
          now,
          access.userId,
        ),
      );

      await syncTable.add(
        createSyncEntry(
          input.tenantId,
          "purchaseReturn",
          returnRecord.id,
          "create",
          returnRecord,
          now,
          access.userId,
        ),
      );

      for (const item of newReturnItems) {
        await syncTable.add(
          createSyncEntry(
            input.tenantId,
            "purchaseReturnItem",
            item.id,
            "create",
            item,
            now,
            access.userId,
          ),
        );
      }

      await postPurchaseReturnJournalInTx({
        purchaseReturn: returnRecord,
        purchase,
        purchaseItems: purchase.items,
        returnItems: newReturnItems,
        dueReductionPaise: dueReduction,
        supplierCreditPaise,
        actorId: access.userId,
        queueSync: true,
      });

      return returnRecord;
    },
  );
}