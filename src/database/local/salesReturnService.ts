import "./returnsDatabase";

import { localDb } from "./db";
import { deriveSaleBalance } from "./accountingService";
import { postSalesReturnJournalInTx } from "./accountingEngine";
import { buildSyncOperation } from "./syncQueueService";
import { assertTenantAccess } from "./serviceAccess";
import { isBatchExpired, isBatchRecalled } from "./complianceService";
import { istDateKeyToNoonMs } from "../../utils/format";
import { calculateSection170RoundOff } from "../../utils/gst";

import type {
  AuditLogRecord,
  BatchRecord,
  SaleItemRecord,
  SaleRecord,
  StockMovementRecord,
  SyncOperation,
} from "../../types/domain";

import type {
  CreateSalesReturnInput,
  SalesReturnItemRecord,
  SalesReturnRecord,
} from "../../types/returnsTypes";

import type {
  PaymentAllocationRecord,
  PaymentLedgerRecord,
} from "../../types/paymentLedgerTypes";

function createId(): string {
  return crypto.randomUUID();
}

function validateDate(value: string, fieldName: string): void {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

  if (!match) {
    throw new Error(`${fieldName} must be in YYYY-MM-DD format.`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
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

export async function getSalesReturns(
  tenantId: string,
): Promise<SalesReturnRecord[]> {
  assertTenantAccess(tenantId, "Sales Returns", "view");

  const table = localDb.table<SalesReturnRecord>("salesReturns");
  const records = await table.where("tenantId").equals(tenantId).toArray();

  return records.sort((a, b) =>
    b.returnDate.localeCompare(a.returnDate),
  );
}

export async function getSalesReturnsBySale(
  tenantId: string,
  saleId: string,
): Promise<SalesReturnRecord[]> {
  assertTenantAccess(tenantId, "Sales Returns", "view");

  const table = localDb.table<SalesReturnRecord>("salesReturns");

  return table
    .where("[tenantId+saleId]")
    .equals([tenantId, saleId])
    .toArray();
}

export async function getSalesReturnById(
  tenantId: string,
  returnId: string,
): Promise<SalesReturnRecord | undefined> {
  assertTenantAccess(tenantId, "Sales Returns", "view");

  const table = localDb.table<SalesReturnRecord>("salesReturns");
  const record = await table.get(returnId);

  return record?.tenantId === tenantId ? record : undefined;
}

export async function createSalesReturn(
  input: CreateSalesReturnInput,
): Promise<SalesReturnRecord> {
  const access = assertTenantAccess(
    input.tenantId,
    "Sales Returns",
    "manage",
  );

  if (input.createdBy !== access.userId) {
    throw new Error("The active user does not match the return creator.");
  }

  if (!input.saleId.trim()) {
    throw new Error("Please select a sale.");
  }

  validateDate(input.returnDate, "Return date");

  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new Error("Add at least one item to the sales return.");
  }

  const salesTable = localDb.table<SaleRecord>("sales");
  const saleItemsTable = localDb.table<SaleItemRecord>("saleItems");
  const batchesTable = localDb.table<BatchRecord>("batches");
  const returnsTable = localDb.table<SalesReturnRecord>("salesReturns");
  const returnItemsTable =
    localDb.table<SalesReturnItemRecord>("salesReturnItems");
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
      salesTable,
      saleItemsTable,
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
      const sale = await salesTable.get(input.saleId);

      if (!sale || sale.tenantId !== input.tenantId) {
        throw new Error("The selected sale was not found in this store.");
      }

      if (sale.status !== "completed") {
        throw new Error("Only completed sales can be returned.");
      }

      const roundedTotalPaise = sale.totalPaise + (sale.roundOffPaise ?? 0);
      const { roundOffPaise: sec170RoundOff, roundedTotalPaise: sec170RoundedTotal } =
        calculateSection170RoundOff(sale.totalPaise);
      const validExact = sale.paidPaise + sale.duePaise === sale.totalPaise;
      const validRoundedCash =
        sale.paymentMethod === "cash" &&
        sale.roundOffPaise !== undefined &&
        sale.roundOffPaise === sec170RoundOff &&
        sec170RoundOff !== 0 &&
        sec170RoundedTotal > 0 &&
        sale.duePaise === 0 &&
        (
          (sec170RoundOff > 0 &&
            sale.paidPaise > sale.totalPaise &&
            sale.paidPaise <= roundedTotalPaise) ||
          (sec170RoundOff < 0 && sale.paidPaise === roundedTotalPaise)
        );
      if (
        !Number.isSafeInteger(sale.totalPaise) ||
        !Number.isSafeInteger(sale.paidPaise) ||
        !Number.isSafeInteger(sale.duePaise) ||
        sale.totalPaise < 0 ||
        sale.paidPaise < 0 ||
        sale.duePaise < 0 ||
        (!validExact && !validRoundedCash)
      ) {
        throw new Error("The original sale has invalid accounting values.");
      }

      const saleItems = await saleItemsTable
        .where("[tenantId+saleId]")
        .equals([input.tenantId, input.saleId])
        .toArray();

      const previousReturns = await returnsTable
        .where("[tenantId+saleId]")
        .equals([input.tenantId, input.saleId])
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
          item.saleItemId,
          (returnedQuantityByItem.get(item.saleItemId) ?? 0) +
            item.quantity,
        );

        returnedAmountByItem.set(
          item.saleItemId,
          (returnedAmountByItem.get(item.saleItemId) ?? 0) +
            item.returnAmountPaise,
        );
      }

      const requestedIds = new Set<string>();
      const newReturnItems: SalesReturnItemRecord[] = [];
      const movements: StockMovementRecord[] = [];
      const updatedBatches = new Map<string, BatchRecord>();

      let totalReturnPaise = 0;

      for (const requested of input.items) {
        validateQuantity(requested.quantity);

        if (!requested.saleItemId.trim()) {
          throw new Error("A return item is missing its sale item ID.");
        }

        if (requestedIds.has(requested.saleItemId)) {
          throw new Error("The same sale item cannot be added twice.");
        }

        requestedIds.add(requested.saleItemId);

        const saleItem = saleItems.find(
          (item) => item.id === requested.saleItemId,
        );

        if (!saleItem || saleItem.tenantId !== input.tenantId) {
          throw new Error("A selected sale item does not belong to this sale.");
        }

        if (
          !Number.isSafeInteger(saleItem.quantity) ||
          saleItem.quantity <= 0 ||
          !Number.isSafeInteger(saleItem.lineTotalPaise) ||
          saleItem.lineTotalPaise <= 0
        ) {
          throw new Error(
            `The original sale item ${saleItem.medicineName} has invalid values.`,
          );
        }

        const alreadyReturned =
          returnedQuantityByItem.get(saleItem.id) ?? 0;
        const alreadyReturnedAmount =
          returnedAmountByItem.get(saleItem.id) ?? 0;
        const remainingQuantity = saleItem.quantity - alreadyReturned;

        if (remainingQuantity < 0 || requested.quantity > remainingQuantity) {
          throw new Error(
            `Return quantity for ${saleItem.medicineName} exceeds the remaining sold quantity (${Math.max(0, remainingQuantity)}).`,
          );
        }

        // Calculate the difference between cumulative rounded values.
        const cumulativeAmount = Math.round(
          (saleItem.lineTotalPaise *
            (alreadyReturned + requested.quantity)) /
            saleItem.quantity,
        );

        const returnAmountPaise =
          cumulativeAmount - alreadyReturnedAmount;

        if (
          !Number.isSafeInteger(returnAmountPaise) ||
          returnAmountPaise <= 0
        ) {
          throw new Error(
            `Could not calculate a valid return amount for ${saleItem.medicineName}.`,
          );
        }

        const returnItem: SalesReturnItemRecord = {
          id: createId(),
          tenantId: input.tenantId,
          returnId,
          saleId: sale.id,
          saleItemId: saleItem.id,
          medicineId: saleItem.medicineId,
          batchId: saleItem.batchId,
          medicineName: saleItem.medicineName,
          batchNumber: saleItem.batchNumber,
          quantity: requested.quantity,
          unitPricePaise: saleItem.unitPricePaise,
          returnAmountPaise,
          restockable: requested.restockable,
          createdAt: now,
        };

        newReturnItems.push(returnItem);
        totalReturnPaise += returnAmountPaise;

        returnedQuantityByItem.set(
          saleItem.id,
          alreadyReturned + requested.quantity,
        );
        returnedAmountByItem.set(
          saleItem.id,
          cumulativeAmount,
        );

        if (requested.restockable) {
          const currentBatch =
            updatedBatches.get(saleItem.batchId) ??
            (await batchesTable.get(saleItem.batchId));

          if (!currentBatch || currentBatch.tenantId !== input.tenantId) {
            throw new Error(
              `The original stock batch for ${saleItem.medicineName} is missing.`,
            );
          }

          if (isBatchRecalled(currentBatch)) {
            throw new Error(
              `Batch ${currentBatch.batchNumber} (${saleItem.medicineName}) is ${currentBatch.status} and cannot be restocked. Uncheck "Restockable" to record a non-restockable return.`,
            );
          }

          const returnDateMs = istDateKeyToNoonMs(input.returnDate);
          if (isBatchExpired(currentBatch, returnDateMs)) {
            throw new Error(
              `Batch ${currentBatch.batchNumber} (${saleItem.medicineName}) is expired and cannot be restocked into sellable stock. Uncheck "Restockable" to record a non-restockable return.`,
            );
          }

          const newQuantity = currentBatch.quantity + requested.quantity;

          if (!Number.isSafeInteger(newQuantity) || newQuantity < 0) {
            throw new Error("The updated stock quantity is invalid.");
          }

          updatedBatches.set(saleItem.batchId, {
            ...currentBatch,
            quantity: newQuantity,
            updatedAt: now,
          });

          movements.push({
            id: createId(),
            tenantId: input.tenantId,
            medicineId: saleItem.medicineId,
            batchId: saleItem.batchId,
            type: "return",
            quantityChange: requested.quantity,
            referenceId: returnId,
            operationId: createId(),
            note: `Sales return against invoice ${sale.invoiceNumber}`,
            createdAt: now,
            createdBy: access.userId,
          });
        }
      }

      const existingAllocations = await allocationsTable
        .where("[tenantId+targetType+targetId]")
        .equals([input.tenantId, "sale", sale.id])
        .toArray();

      const currentBalance = deriveSaleBalance(
        sale,
        previousReturns,
        existingAllocations,
      );

      if (
        !Number.isSafeInteger(totalReturnPaise) ||
        totalReturnPaise <= 0 ||
        totalReturnPaise > currentBalance.netTotalPaise
      ) {
        throw new Error(
          "The return amount is invalid or exceeds the remaining sale value.",
        );
      }

      // Completed sales are strictly immutable: derive due reduction and
      // refund/credit without modifying the original sale document.
      const dueReduction = Math.min(currentBalance.duePaise, totalReturnPaise);
      const refundOrCreditPaise = totalReturnPaise - dueReduction;

      const returnRecord: SalesReturnRecord = {
        id: returnId,
        tenantId: input.tenantId,
        saleId: sale.id,
        invoiceNumber: sale.invoiceNumber,
        customerId: sale.customerId,
        customerName: sale.customerName,
        returnDate: input.returnDate,
        items: newReturnItems,
        totalReturnPaise,
        refundMethod: input.refundMethod ?? "cash",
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

      if (movements.length > 0) {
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
      }

      if (sale.customerId && refundOrCreditPaise > 0) {
        const selectedRefundMethod = input.refundMethod ?? "cash";
        const isCustomerCredit = selectedRefundMethod === "credit";

        const ledgerEntry: PaymentLedgerRecord = {
          id: createId(),
          tenantId: input.tenantId,
          partyType: "customer",
          partyId: sale.customerId,
          partyName: sale.customerName,
          entryType: isCustomerCredit
            ? "sales_return_credit"
            : "sales_return_refund",
          amountPaise: refundOrCreditPaise,
          allocatedPaise: 0,
          advancePaise: isCustomerCredit ? refundOrCreditPaise : 0,
          paymentMethod: selectedRefundMethod,
          referenceId: returnId,
          referenceNumber: sale.invoiceNumber,
          notes:
            input.notes?.trim() ||
            `Sales return against invoice ${sale.invoiceNumber}`,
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
      }

      const auditRecord: AuditLogRecord = {
        id: createId(),
        tenantId: input.tenantId,
        entity: "sales_return",
        entityId: returnId,
        action: "return",
        description: `Sales return ${returnId} created against invoice ${sale.invoiceNumber}. Return value: ${totalReturnPaise} paise.`,
        performedBy: access.userId,
        performedByName: access.userId,
        createdAt: now,
        metadata: {
          saleId: sale.id,
          invoiceNumber: sale.invoiceNumber,
          totalReturnPaise,
          dueReductionPaise: dueReduction,
          refundOrCreditPaise,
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
          "salesReturn",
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
            "salesReturnItem",
            item.id,
            "create",
            item,
            now,
            access.userId,
          ),
        );
      }

      const batchesById = new Map<string, BatchRecord>(updatedBatches);
      for (const item of newReturnItems) {
        if (item.restockable && !batchesById.has(item.batchId)) {
          const b = await batchesTable.get(item.batchId);
          if (b) batchesById.set(b.id, b);
        }
      }
      await postSalesReturnJournalInTx({
        salesReturn: returnRecord,
        returnItems: newReturnItems,
        sale,
        dueReductionPaise: dueReduction,
        refundOrCreditPaise,
        batchesById,
        actorId: access.userId,
        queueSync: true,
      });

      return returnRecord;
    },
  );
}