
import { assertTenantAccess } from "./serviceAccess";
import Dexie from "dexie";

import { localDb } from "./db";
import {
  getDerivedPurchaseById,
  getDerivedPurchasesForTenant,
} from "./accountingService";
import { postPurchaseJournalInTx } from "./accountingEngine";
import { buildSyncOperation } from "./syncQueueService";
import {
  calculateLineGst,
  calculateSection170RoundOff,
  getIndianFinancialYear,
  validateGstin,
  validateSupplierInvoiceNumber,
} from "../../utils/gst";
import { isBatchExpired, isBatchRecalled } from "./complianceService";
import { getIstDayBoundsMs } from "../../utils/format";
import type {
  BatchRecord,
  PaymentMethod,
  PurchaseItemRecord,
  PurchaseRecord,
  StockMovementRecord,
  SupplierRecord,
  SyncOperation,
} from "../../types/domain";
import type { GstSupplyType } from "../../types/complianceTypes";

export interface CreatePurchaseItemInput {
  medicineId: string;
  batchNumber: string;
  batchBarcode?: string;
  expiryMonth: number;
  expiryYear: number;
  quantity: number;
  purchasePricePaise: number;
  mrpPaise: number;
  discountPaise?: number;
  taxPaise?: number;
  manualTaxOverride?: boolean;
  gstRateBps?: number;
  gstInclusive?: boolean;
  hsnCode?: string;
}

export interface CreatePurchaseInput {
  tenantId: string;
  supplierId: string;
  invoiceNumber: string;
  purchaseDate: number;
  supplyType?: GstSupplyType;
  placeOfSupplyState?: string;
  items: CreatePurchaseItemInput[];
  paidPaise?: number;
  paymentMethod?: PaymentMethod;
  notes?: string;
  createdBy: string;
}

function createId(): string {
  return crypto.randomUUID();
}

function validateText(value: string, field: string): void {
  if (!value.trim()) {
    throw new Error(`${field} is required.`);
  }
}

function validatePurchase(input: CreatePurchaseInput): void {
  validateText(input.tenantId, "Tenant");
  validateText(input.supplierId, "Supplier");
  validateText(input.invoiceNumber, "Invoice number");
  const supplierInvCheck = validateSupplierInvoiceNumber(input.invoiceNumber);
  if (!supplierInvCheck.valid) {
    throw new Error(supplierInvCheck.error || "Invalid supplier invoice number.");
  }
  validateText(input.createdBy, "User");

  if (!Number.isFinite(input.purchaseDate) || input.purchaseDate <= 0) {
    throw new Error("Invalid purchase date.");
  }

  if (!input.items.length) {
    throw new Error("Add at least one medicine to the purchase.");
  }

  for (const item of input.items) {
    validateText(item.medicineId, "Medicine");
    validateText(item.batchNumber, "Batch number");

    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new Error("Quantity must be a positive whole number.");
    }

    if (
      !Number.isInteger(item.expiryMonth) ||
      item.expiryMonth < 1 ||
      item.expiryMonth > 12 ||
      !Number.isInteger(item.expiryYear) ||
      item.expiryYear < 2000
    ) {
      throw new Error("Invalid batch expiry date.");
    }

    if (
      !Number.isSafeInteger(item.purchasePricePaise) ||
      item.purchasePricePaise < 0 ||
      !Number.isSafeInteger(item.mrpPaise) ||
      item.mrpPaise < 0
    ) {
      throw new Error("Invalid purchase price or MRP.");
    }

    if (item.purchasePricePaise > item.mrpPaise) {
      throw new Error(
        `Purchase price cannot exceed MRP for batch ${item.batchNumber.trim()}.`,
      );
    }

    const discount = item.discountPaise ?? 0;
    const tax = item.taxPaise ?? 0;

    if (
      !Number.isSafeInteger(discount) ||
      discount < 0 ||
      !Number.isSafeInteger(tax) ||
      tax < 0
    ) {
      throw new Error("Invalid discount or tax.");
    }

    if (discount > item.quantity * item.purchasePricePaise) {
      throw new Error("Item discount cannot exceed its purchase value.");
    }
  }

  const paid = input.paidPaise ?? 0;

  if (!Number.isSafeInteger(paid) || paid < 0) {
    throw new Error("Invalid paid amount.");
  }

  if (
    input.paymentMethod !== undefined &&
    !["cash", "upi", "card", "bank_transfer", "credit", "other"].includes(
      input.paymentMethod,
    )
  ) {
    throw new Error("Invalid purchase payment method.");
  }
}

function createSyncOperation(
  tenantId: string,
  entity: string,
  recordId: string,
  payload: unknown,
  actorId?: string,
  operationId?: string,
): SyncOperation {
  return buildSyncOperation({
    tenantId,
    entity,
    recordId,
    operation: "create",
    payload,
    actorId,
    operationId,
  });
}

export async function getPurchases(
  tenantId: string,
): Promise<PurchaseRecord[]> {
  assertTenantAccess(tenantId, "Purchases", "view");

  if (!tenantId) return [];

  return getDerivedPurchasesForTenant(tenantId);
}

export async function getPurchase(
  tenantId: string,
  purchaseId: string,
): Promise<PurchaseRecord | undefined> {
  assertTenantAccess(tenantId, "Purchases", "view");

  if (!tenantId || !purchaseId) return undefined;

  const purchase = await getDerivedPurchaseById(tenantId, purchaseId);
  return purchase ?? undefined;
}

export async function createPurchase(
  input: CreatePurchaseInput,
): Promise<PurchaseRecord> {
  const access = assertTenantAccess(input.tenantId, "Purchases", "manage");
  if (input.createdBy !== access.userId) {
    throw new Error("The active user does not match the purchase creator.");
  }

  validatePurchase(input);

  const now = Date.now();
  const purchaseId = createId();

  return Dexie.waitFor(
    localDb.transaction(
      "rw",
      [
        localDb.medicines,
        localDb.batches,
        localDb.purchases,
        localDb.purchaseItems,
        localDb.stockMovements,
        localDb.syncQueue,
        localDb.suppliers,
        localDb.accounts,
        localDb.journalEntries,
      ],
      async () => {
        const supplier: SupplierRecord | undefined =
          await localDb.suppliers.get(input.supplierId);

        if (
          !supplier ||
          supplier.tenantId !== input.tenantId
        ) {
          throw new Error("Selected supplier was not found in this store.");
        }

        if (supplier.status !== "active") {
          throw new Error("This supplier is inactive. Select an active supplier.");
        }

        if (supplier.gstin?.trim()) {
          const gstinCheck = validateGstin(supplier.gstin);
          if (!gstinCheck.valid) {
            throw new Error(
              `Supplier GSTIN is invalid: ${gstinCheck.error}`,
            );
          }
        }

        const existingInvoice = await localDb.purchases
          .where("tenantId")
          .equals(input.tenantId)
          .filter(
            (purchase) =>
              purchase.invoiceNumber.trim().toLowerCase() ===
              input.invoiceNumber.trim().toLowerCase(),
          )
          .first();

        if (existingInvoice) {
          throw new Error("This invoice number already exists.");
        }

        const supplyType: GstSupplyType = input.supplyType ?? "intra_state";
        const financialYear = getIndianFinancialYear(input.purchaseDate);

        let subtotalPaise = 0;
        let discountPaise = 0;
        let taxPaise = 0;
        let taxableValuePaise = 0;
        let cgstPaise = 0;
        let sgstPaise = 0;
        let igstPaise = 0;

        const purchaseItems: PurchaseItemRecord[] = [];

        for (const item of input.items) {
          const medicine = await localDb.medicines.get(item.medicineId);

          if (!medicine || medicine.tenantId !== input.tenantId) {
            throw new Error("A selected medicine was not found.");
          }

          const itemDiscount = item.discountPaise ?? 0;
          const gross = item.quantity * item.purchasePricePaise;
          const effectiveRateBps = item.gstRateBps ?? medicine.gstRateBps;
          const effectiveInclusive =
            item.gstInclusive ?? medicine.gstInclusive ?? false;
          const effectiveHsn = item.hsnCode?.trim() || medicine.hsnCode;

          let itemTax = item.taxPaise ?? 0;
          let itemTaxable = gross - itemDiscount;
          let itemCgst = supplyType === "inter_state" ? 0 : Math.floor(itemTax / 2);
          let itemSgst = supplyType === "inter_state" ? 0 : itemTax - itemCgst;
          let itemIgst = supplyType === "inter_state" ? itemTax : 0;
          let itemSubtotalContribution = gross;
          let lineTotal = gross - itemDiscount + itemTax;

          const shouldAutoCalculateGst =
            effectiveRateBps !== undefined &&
            !item.manualTaxOverride &&
            (item.taxPaise === undefined || item.taxPaise === 0);

          if (shouldAutoCalculateGst && effectiveRateBps !== undefined) {
            const gstCalc = calculateLineGst({
              quantity: item.quantity,
              unitPricePaise: item.purchasePricePaise,
              discountPaise: itemDiscount,
              gstRateBps: effectiveRateBps,
              inclusive: effectiveInclusive,
              supplyType,
            });
            itemTax = gstCalc.totalTaxPaise;
            itemTaxable = gstCalc.taxableValuePaise;
            itemCgst = gstCalc.cgstPaise;
            itemSgst = gstCalc.sgstPaise;
            itemIgst = gstCalc.igstPaise;
            lineTotal = gstCalc.lineTotalPaise;
            itemSubtotalContribution = gstCalc.taxableValuePaise + itemDiscount;
          }

          if (
            !Number.isSafeInteger(gross) ||
            !Number.isSafeInteger(lineTotal) ||
            lineTotal < 0
          ) {
            throw new Error("Invalid purchase item total.");
          }

          const existingBatch = await localDb.batches
            .where("[tenantId+medicineId+expiryYear+expiryMonth]")
            .equals([
              input.tenantId,
              item.medicineId,
              item.expiryYear,
              item.expiryMonth,
            ])
            .filter(
              (batch) =>
                batch.batchNumber.trim().toLowerCase() ===
                item.batchNumber.trim().toLowerCase(),
            )
            .first();

          let batch: BatchRecord;

          if (existingBatch) {
            if (isBatchRecalled(existingBatch)) {
              throw new Error(
                `Batch ${existingBatch.batchNumber} for ${medicine.name} is ${existingBatch.status}. Record incoming stock under a new batch number.`,
              );
            }
            if (isBatchExpired(existingBatch, input.purchaseDate)) {
              throw new Error(
                `Batch ${existingBatch.batchNumber} for ${medicine.name} is already expired and cannot receive purchase stock.`,
              );
            }
            if (
              existingBatch.quantity > 0 &&
              (existingBatch.purchasePaise !== item.purchasePricePaise ||
                existingBatch.mrpPaise !== item.mrpPaise)
            ) {
              throw new Error(
                `Batch ${existingBatch.batchNumber} already has ${existingBatch.quantity} unit(s) at a different purchase price or MRP. Use a distinct batch number to preserve inventory valuation.`,
              );
            }
            batch = {
              ...existingBatch,
              quantity: existingBatch.quantity + item.quantity,
              purchasePaise: item.purchasePricePaise,
              mrpPaise: item.mrpPaise,
              batchBarcode: item.batchBarcode?.trim() || existingBatch.batchBarcode,
              updatedAt: now,
            };

            await localDb.batches.put(batch);
          } else {
            if (
              isBatchExpired(
                { expiryMonth: item.expiryMonth, expiryYear: item.expiryYear },
                input.purchaseDate,
              )
            ) {
              throw new Error(
                `Cannot receive already-expired batch ${item.batchNumber.trim()} for ${medicine.name}.`,
              );
            }
            batch = {
              id: createId(),
              tenantId: input.tenantId,
              medicineId: item.medicineId,
              batchNumber: item.batchNumber.trim(),
              batchBarcode: item.batchBarcode?.trim() || undefined,
              expiryMonth: item.expiryMonth,
              expiryYear: item.expiryYear,
              mrpPaise: item.mrpPaise,
              purchasePaise: item.purchasePricePaise,
              quantity: item.quantity,
              status: "active",
              createdAt: now,
              updatedAt: now,
            };

            await localDb.batches.add(batch);
          }

          await localDb.syncQueue.add(
            createSyncOperation(
              input.tenantId,
              "batch",
              batch.id,
              batch,
              access.userId,
            ),
          );

          const purchaseItem: PurchaseItemRecord = {
            id: createId(),
            tenantId: input.tenantId,
            purchaseId,
            medicineId: item.medicineId,
            batchId: batch.id,
            medicineName: medicine.name,
            batchNumber: item.batchNumber.trim(),
            expiryMonth: item.expiryMonth,
            expiryYear: item.expiryYear,
            quantity: item.quantity,
            purchasePricePaise: item.purchasePricePaise,
            mrpPaise: item.mrpPaise,
            discountPaise: itemDiscount,
            taxPaise: itemTax,
            taxableValuePaise: itemTaxable,
            cgstPaise: itemCgst,
            sgstPaise: itemSgst,
            igstPaise: itemIgst,
            hsnCode: effectiveHsn,
            gstRateBps: effectiveRateBps,
            gstInclusive: effectiveInclusive,
            lineTotalPaise: lineTotal,
            createdAt: now,
          };

          purchaseItems.push(purchaseItem);
          await localDb.purchaseItems.add(purchaseItem);

          const movement: StockMovementRecord = {
            id: createId(),
            tenantId: input.tenantId,
            medicineId: item.medicineId,
            batchId: batch.id,
            type: "purchase",
            quantityChange: item.quantity,
            referenceId: purchaseId,
            operationId: createId(),
            note: `Purchase invoice ${input.invoiceNumber}`,
            createdAt: now,
            createdBy: input.createdBy,
          };

          await localDb.stockMovements.add(movement);

          await localDb.syncQueue.add(
            createSyncOperation(
              input.tenantId,
              "stockMovement",
              movement.id,
              movement,
              access.userId,
              movement.operationId,
            ),
          );

          subtotalPaise += itemSubtotalContribution;
          discountPaise += itemDiscount;
          taxPaise += itemTax;
          taxableValuePaise += itemTaxable;
          cgstPaise += itemCgst;
          sgstPaise += itemSgst;
          igstPaise += itemIgst;
        }

        const totalPaise =
          subtotalPaise - discountPaise + taxPaise;
        const paidPaise = input.paidPaise ?? 0;
        const { roundOffPaise, roundedTotalPaise } = calculateSection170RoundOff(totalPaise);

        const resolvedPaymentMethod: PaymentMethod | undefined =
          paidPaise > 0
            ? input.paymentMethod && input.paymentMethod !== "credit"
              ? input.paymentMethod
              : "cash"
            : input.paymentMethod ?? "credit";

        const maxSettleablePaise =
          resolvedPaymentMethod === "cash"
            ? Math.max(totalPaise, roundedTotalPaise)
            : totalPaise;

        if (
          !Number.isSafeInteger(totalPaise) ||
          !Number.isSafeInteger(paidPaise) ||
          paidPaise < 0 ||
          paidPaise > maxSettleablePaise
        ) {
          throw new Error("Invalid purchase total or paid amount.");
        }

        const isSection170CashSettlement =
          resolvedPaymentMethod === "cash" &&
          roundOffPaise !== 0 &&
          roundedTotalPaise > 0 &&
          paidPaise === roundedTotalPaise;
        const duePaise = isSection170CashSettlement
          ? 0
          : Math.max(0, totalPaise - paidPaise);

        const purchase: PurchaseRecord = {
          id: purchaseId,
          tenantId: input.tenantId,
          invoiceNumber: input.invoiceNumber.trim(),
          supplierId: supplier.id,
          supplierName: supplier.name,
          supplierGstin: supplier.gstin,
          purchaseDate: input.purchaseDate,
          financialYear,
          supplyType,
          placeOfSupplyState: input.placeOfSupplyState?.trim() || undefined,
          items: purchaseItems,
          subtotalPaise,
          discountPaise,
          taxPaise,
          taxableValuePaise,
          cgstPaise,
          sgstPaise,
          igstPaise,
          roundOffPaise,
          totalPaise,
          paidPaise,
          duePaise,
          paymentMethod: resolvedPaymentMethod,
          status: "completed",
          notes: input.notes?.trim() || undefined,
          createdAt: now,
          updatedAt: now,
          createdBy: input.createdBy,
        };

        await localDb.purchases.add(purchase);

        await localDb.syncQueue.add(
          createSyncOperation(
            input.tenantId,
            "purchase",
            purchase.id,
            purchase,
            access.userId,
          ),
        );

        for (const purchaseItem of purchaseItems) {
          await localDb.syncQueue.add(
            createSyncOperation(
              input.tenantId,
              "purchaseItem",
              purchaseItem.id,
              purchaseItem,
              access.userId,
            ),
          );
        }

        await postPurchaseJournalInTx({
          purchase,
          paymentMethod: resolvedPaymentMethod,
          actorId: access.userId,
          queueSync: true,
        });

        return purchase;
      },
    ),
  );
}

export async function getDailyPurchaseSummary(
  tenantId: string,
  days = 7,
) {
  assertTenantAccess(tenantId, "Purchases", "view");

  if (!tenantId) return [];

  const safeDays = Math.max(1, Math.min(31, Math.floor(days)));

  const todayBounds = getIstDayBoundsMs();

  const purchases = await getPurchases(tenantId);

  return Array.from({ length: safeDays }, (_, index) => {
    const offsetDays = index - (safeDays - 1);
    const dayStart = todayBounds.startMs + offsetDays * 86_400_000;
    const dayEnd = dayStart + 86_400_000;
    const dayBounds = getIstDayBoundsMs(dayStart + 12 * 3600_000);

    const dayPurchases = purchases.filter(
      (purchase) =>
        purchase.status === "completed" &&
        purchase.purchaseDate >= dayStart &&
        purchase.purchaseDate < dayEnd,
    );

    return {
      date: dayBounds.dateKey,
      label: new Date(dayStart + 12 * 3600_000).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        timeZone: "Asia/Kolkata",
      }),
      purchaseCount: dayPurchases.length,
      purchasePaise: dayPurchases.reduce(
        (total, purchase) => total + purchase.totalPaise,
        0,
      ),
      paidPaise: dayPurchases.reduce(
        (total, purchase) => total + purchase.paidPaise,
        0,
      ),
    };
  });
}
