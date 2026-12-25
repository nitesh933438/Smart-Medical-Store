
import { assertTenantAccess } from "./serviceAccess";
import { localDb } from "./db";
import { formatLocalDateKey } from "../../utils/format";

import type {
  BatchRecord,
  PaymentMethod,
  SaleItemRecord,
  SaleRecord,
  StockMovementRecord,
  SyncOperation,
} from "../../types/domain";

export interface CreateSaleItemInput {
  medicineId: string;
  quantity: number;
  unitPricePaise: number;
  discountPaise?: number;
  taxPaise?: number;
}

export interface CreateSaleInput {
  tenantId: string;
  invoiceNumber: string;
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  saleDate: number;
  items: CreateSaleItemInput[];
  paymentMethod: PaymentMethod;
  paidPaise: number;
  notes?: string;
  createdBy: string;
}

function createId(): string {
  return crypto.randomUUID();
}

function validateActor(createdBy: string) {
  if (!createdBy?.trim()) {
    throw new Error("Authenticated user ID is required.");
  }
}

function validateMoney(value: number, field: string) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${field} must be a valid non-negative amount.`);
  }
}

function validateInput(input: CreateSaleInput) {
  if (!input.tenantId?.trim()) {
    throw new Error("Store information is missing.");
  }

  if (!input.invoiceNumber?.trim()) {
    throw new Error("Invoice number is required.");
  }

  if (!Number.isFinite(input.saleDate) || input.saleDate <= 0) {
    throw new Error("Please enter a valid sale date.");
  }

  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new Error("Add at least one medicine to the sale.");
  }

  validateMoney(input.paidPaise, "Paid amount");

  for (const item of input.items) {
    if (!item.medicineId?.trim()) {
      throw new Error("Invalid medicine selected.");
    }

    if (!Number.isSafeInteger(item.quantity) || item.quantity <= 0) {
      throw new Error("Medicine quantity must be a positive whole number.");
    }

    validateMoney(item.unitPricePaise, "Selling price");
    validateMoney(item.discountPaise ?? 0, "Discount");
    validateMoney(item.taxPaise ?? 0, "Tax");
  }
}

function isExpiryValid(batch: BatchRecord, saleDate: number) {
  const sale = new Date(saleDate);
  const saleMonth = sale.getMonth() + 1;
  const saleYear = sale.getFullYear();

  return (
    batch.expiryYear > saleYear ||
    (batch.expiryYear === saleYear && batch.expiryMonth >= saleMonth)
  );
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

export async function getSales(tenantId: string) {
  assertTenantAccess(tenantId, "New Sale", "view");

  if (!tenantId) return [];

  const sales = await localDb.sales
    .where("[tenantId+saleDate]")
    .between(
      [tenantId, 0],
      [tenantId, Number.MAX_SAFE_INTEGER],
    )
    .toArray();

  return sales.sort((a, b) => b.saleDate - a.saleDate);
}

export async function getSaleById(
  tenantId: string,
  saleId: string,
) {
  assertTenantAccess(tenantId, "New Sale", "view");

  if (!tenantId || !saleId) return null;

  const sale = await localDb.sales.get(saleId);

  if (!sale || sale.tenantId !== tenantId) {
    return null;
  }

  return sale;
}

export async function searchSales(
  tenantId: string,
  searchTerm: string,
) {
  const sales = await getSales(tenantId);
  const query = searchTerm.trim().toLowerCase();

  if (!query) return sales;

  return sales.filter(
    (sale) =>
      sale.invoiceNumber.toLowerCase().includes(query) ||
      sale.customerName.toLowerCase().includes(query) ||
      (sale.customerPhone ?? "").includes(query),
  );
}

export async function createSale(input: CreateSaleInput) {
  const access = assertTenantAccess(input.tenantId, "New Sale", "manage");

  validateActor(input.createdBy);
  if (input.createdBy !== access.userId) {
    throw new Error("The active user does not match the sale creator.");
  }
  validateInput(input);

  return localDb.transaction(
    "rw",
    [
      localDb.sales,
      localDb.saleItems,
      localDb.medicines,
      localDb.batches,
      localDb.customers,
      localDb.stockMovements,
      localDb.syncQueue,
    ],
    async () => {
      const existingInvoice = await localDb.sales
        .where("[tenantId+invoiceNumber]")
        .equals([input.tenantId, input.invoiceNumber.trim()])
        .first();

      if (existingInvoice) {
        throw new Error("This invoice number already exists.");
      }

      let customerName = input.customerName?.trim() || "Walk-in Customer";
      let customerPhone = input.customerPhone?.trim() || undefined;

      if (input.customerId) {
        const customer = await localDb.customers.get(input.customerId);

        if (
          !customer ||
          customer.tenantId !== input.tenantId ||
          customer.status !== "active"
        ) {
          throw new Error("Selected customer is not available.");
        }

        customerName = customer.name;
        customerPhone = customer.phone;
      }

      const saleId = createId();
      const now = Date.now();

      const saleItems: SaleItemRecord[] = [];
      const stockMovements: StockMovementRecord[] = [];

      let subtotalPaise = 0;
      let discountPaise = 0;
      let taxPaise = 0;

      // Combine repeated medicine lines so stock is allocated correctly.
      const requested = new Map<string, CreateSaleItemInput>();

      for (const item of input.items) {
        const previous = requested.get(item.medicineId);

        if (previous) {
          previous.quantity += item.quantity;
          previous.unitPricePaise = item.unitPricePaise;
          previous.discountPaise =
            (previous.discountPaise ?? 0) + (item.discountPaise ?? 0);
          previous.taxPaise =
            (previous.taxPaise ?? 0) + (item.taxPaise ?? 0);
        } else {
          requested.set(item.medicineId, { ...item });
        }
      }

      for (const item of requested.values()) {
        const medicine = await localDb.medicines.get(item.medicineId);

        if (
          !medicine ||
          medicine.tenantId !== input.tenantId ||
          medicine.status === "inactive"
        ) {
          throw new Error("A selected medicine is unavailable.");
        }

        const batches = await localDb.batches
          .where("[tenantId+medicineId]")
          .equals([input.tenantId, item.medicineId])
          .toArray();

        const eligibleBatches = batches
          .filter(
            (batch) =>
              batch.quantity > 0 &&
              isExpiryValid(batch, input.saleDate),
          )
          .sort(
            (a, b) =>
              a.expiryYear - b.expiryYear ||
              a.expiryMonth - b.expiryMonth,
          );

        const availableStock = eligibleBatches.reduce(
          (total, batch) => total + batch.quantity,
          0,
        );

        if (availableStock < item.quantity) {
          throw new Error(
            `Insufficient unexpired stock for ${medicine.name}. Available: ${availableStock}. Required: ${item.quantity}.`,
          );
        }

        let remainingQuantity = item.quantity;

        const itemDiscount = item.discountPaise ?? 0;
        const itemTax = item.taxPaise ?? 0;

        const grossPaise = item.quantity * item.unitPricePaise;

        if (!Number.isSafeInteger(grossPaise)) {
          throw new Error("Sale amount is too large.");
        }

        if (itemDiscount > grossPaise) {
          throw new Error(
            `Discount cannot exceed selling amount for ${medicine.name}.`,
          );
        }

        const lineTotalPaise =
          grossPaise - itemDiscount + itemTax;

        if (!Number.isSafeInteger(lineTotalPaise)) {
          throw new Error("Invalid line total.");
        }

        for (const batch of eligibleBatches) {
          if (remainingQuantity <= 0) break;

          const allocatedQuantity = Math.min(
            batch.quantity,
            remainingQuantity,
          );

          const updatedBatch: BatchRecord = {
            ...batch,
            quantity: batch.quantity - allocatedQuantity,
            updatedAt: now,
          };

          await localDb.batches.put(updatedBatch);

          const saleItem: SaleItemRecord = {
            id: createId(),
            tenantId: input.tenantId,
            saleId,
            medicineId: medicine.id,
            batchId: batch.id,
            medicineName: medicine.name,
            batchNumber: batch.batchNumber,
            expiryMonth: batch.expiryMonth,
            expiryYear: batch.expiryYear,
            quantity: allocatedQuantity,
            unitPricePaise: item.unitPricePaise,
            discountPaise: Math.round(
              itemDiscount * allocatedQuantity / item.quantity,
            ),
            taxPaise: Math.round(
              itemTax * allocatedQuantity / item.quantity,
            ),
            lineTotalPaise: 0,
            createdAt: now,
          };

          saleItems.push(saleItem);

          const movement: StockMovementRecord = {
            id: createId(),
            tenantId: input.tenantId,
            medicineId: medicine.id,
            batchId: batch.id,
            type: "sale",
            quantityChange: -allocatedQuantity,
            referenceId: saleId,
            operationId: createId(),
            note: `Sale invoice ${input.invoiceNumber.trim()}`,
            createdAt: now,
            createdBy: input.createdBy,
          };

          stockMovements.push(movement);

          await enqueueSync(
            input.tenantId,
            "batch",
            updatedBatch.id,
            "update",
            updatedBatch,
          );

          remainingQuantity -= allocatedQuantity;
        }

        const allocatedDiscount = saleItems
          .filter((saleItem) => saleItem.medicineId === medicine.id)
          .reduce((total, saleItem) => total + saleItem.discountPaise, 0);

        const allocatedTax = saleItems
          .filter((saleItem) => saleItem.medicineId === medicine.id)
          .reduce((total, saleItem) => total + saleItem.taxPaise, 0);

        const medicineItems = saleItems.filter(
          (saleItem) => saleItem.medicineId === medicine.id,
        );

        const allocatedGross = medicineItems.reduce(
          (total, saleItem) =>
            total + saleItem.quantity * saleItem.unitPricePaise,
          0,
        );

        const allocatedTotal =
          allocatedGross - allocatedDiscount + allocatedTax;

        // Distribute the calculated medicine total across its batch rows.
        let distributedTotal = 0;

        medicineItems.forEach((saleItem, index) => {
          const rowGross =
            saleItem.quantity * saleItem.unitPricePaise;

          const rowTotal =
            index === medicineItems.length - 1
              ? allocatedTotal - distributedTotal
              : Math.round(
                  (rowGross - saleItem.discountPaise + saleItem.taxPaise) *
                    item.quantity /
                    item.quantity,
                );

          saleItem.lineTotalPaise = rowTotal;
          distributedTotal += rowTotal;
        });

        subtotalPaise += grossPaise;
        discountPaise += itemDiscount;
        taxPaise += itemTax;
      }

      const totalPaise =
        subtotalPaise - discountPaise + taxPaise;

      if (!Number.isSafeInteger(totalPaise) || totalPaise < 0) {
        throw new Error("Invalid sale total.");
      }

      if (input.paidPaise > totalPaise) {
        throw new Error("Paid amount cannot exceed the sale total.");
      }

      const sale: SaleRecord = {
        id: saleId,
        tenantId: input.tenantId,
        invoiceNumber: input.invoiceNumber.trim(),
        customerId: input.customerId,
        customerName,
        customerPhone,
        saleDate: input.saleDate,
        items: saleItems,
        subtotalPaise,
        discountPaise,
        taxPaise,
        totalPaise,
        paidPaise: input.paidPaise,
        duePaise: totalPaise - input.paidPaise,
        paymentMethod: input.paymentMethod,
        status: "completed",
        notes: input.notes?.trim() || undefined,
        createdAt: now,
        updatedAt: now,
        createdBy: input.createdBy,
      };

      // Persist sale, items and stock movements atomically.
      await localDb.sales.add(sale);
      await localDb.saleItems.bulkAdd(saleItems);
      await localDb.stockMovements.bulkAdd(stockMovements);

      await enqueueSync(
        input.tenantId,
        "sale",
        sale.id,
        "create",
        sale,
      );

      await enqueueSync(
        input.tenantId,
        "saleItems",
        sale.id,
        "create",
        saleItems,
      );

      for (const movement of stockMovements) {
        await enqueueSync(
          input.tenantId,
          "stockMovement",
          movement.id,
          "create",
          movement,
        );
      }

      return sale;
    },
  );
}

export async function getSaleItems(
  tenantId: string,
  saleId: string,
) {
  assertTenantAccess(tenantId, "New Sale", "view");
  if (!saleId.trim()) return [];

  const sale = await getSaleById(tenantId, saleId);

  if (!sale) return [];

  return localDb.saleItems
    .where("[tenantId+saleId]")
    .equals([tenantId, saleId])
    .toArray();
}

export async function getSalesSummary(tenantId: string) {
  const sales = await getSales(tenantId);

  const completedSales = sales.filter(
    (sale) => sale.status === "completed",
  );

  return {
    totalSales: completedSales.length,
    revenuePaise: completedSales.reduce(
      (total, sale) => total + sale.totalPaise,
      0,
    ),
    collectedPaise: completedSales.reduce(
      (total, sale) => total + sale.paidPaise,
      0,
    ),
    duePaise: completedSales.reduce(
      (total, sale) => total + sale.duePaise,
      0,
    ),
  };
}

export async function getDailySalesSummary(
  tenantId: string,
  days = 7,
) {
  assertTenantAccess(tenantId, "New Sale", "view");

  if (!tenantId) return [];

  const safeDays = Math.max(1, Math.min(31, Math.floor(days)));
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const startDate = new Date(today);
  startDate.setDate(today.getDate() - safeDays + 1);

  const sales = await getSales(tenantId);

  return Array.from({ length: safeDays }, (_, index) => {
    const date = new Date(startDate);
    date.setDate(startDate.getDate() + index);

    const dayStart = date.getTime();
    const nextDay = new Date(date);
    nextDay.setDate(date.getDate() + 1);
    const dayEnd = nextDay.getTime();

    const daySales = sales.filter(
      (sale) =>
        sale.status === "completed" &&
        sale.saleDate >= dayStart &&
        sale.saleDate < dayEnd,
    );

    return {
      date: formatLocalDateKey(date),
      label: date.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
      }),
      salesCount: daySales.length,
      revenuePaise: daySales.reduce(
        (total, sale) => total + sale.totalPaise,
        0,
      ),
      collectedPaise: daySales.reduce(
        (total, sale) => total + sale.paidPaise,
        0,
      ),
    };
  });
}
