import Dexie from "dexie";
import { afterEach, describe, expect, it } from "vitest";
import {
  BATCHES_INDEXES_V12,
  SmartMedicalDB,
} from "../src/database/local/db";

const createdDbNames: string[] = [];

function uniqueDbName(prefix: string): string {
  const name = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  createdDbNames.push(name);
  return name;
}

const V10_STORES = {
  tenants: "id, name, status, createdAt",
  medicines:
    "id, tenantId, name, genericName, manufacturer, sku, category, barcode, status, createdAt, updatedAt, [tenantId+name], [tenantId+sku]",
  batches:
    "id, tenantId, medicineId, batchNumber, expiryYear, expiryMonth, quantity, [tenantId+medicineId], [tenantId+expiryYear+expiryMonth]",
  stockMovements:
    "id, tenantId, medicineId, batchId, type, operationId, createdAt, [tenantId+batchId+createdAt], [tenantId+createdAt]",
  purchases:
    "id, tenantId, supplierId, invoiceNumber, purchaseDate, status, createdAt, [tenantId+purchaseDate], [tenantId+supplierId]",
  purchaseItems:
    "id, tenantId, purchaseId, medicineId, batchId, createdAt, [tenantId+purchaseId]",
  suppliers:
    "id, tenantId, name, phone, email, gstin, status, createdAt, updatedAt, [tenantId+name], [tenantId+phone], [tenantId+status]",
  customers:
    "id, tenantId, name, phone, email, status, createdAt, updatedAt, [tenantId+name], [tenantId+phone], [tenantId+status]",
  sales:
    "id, tenantId, invoiceNumber, customerId, saleDate, status, paymentMethod, createdAt, [tenantId+saleDate], [tenantId+customerId], [tenantId+invoiceNumber]",
  saleItems:
    "id, tenantId, saleId, medicineId, batchId, createdAt, [tenantId+saleId], [tenantId+medicineId]",
  expenses:
    "id, tenantId, category, expenseDate, paymentMethod, createdAt, [tenantId+expenseDate], [tenantId+category], [tenantId+paymentMethod]",
  auditLogs:
    "id, tenantId, entity, entityId, action, performedBy, createdAt, [tenantId+createdAt], [tenantId+entity+createdAt]",
  syncQueue:
    "id, tenantId, entity, recordId, operation, status, createdAt",
};

const V11_RETURNS_STORES = {
  salesReturns:
    "id, tenantId, saleId, invoiceNumber, customerId, returnDate, status, createdAt, [tenantId+saleId], [tenantId+returnDate]",
  salesReturnItems:
    "id, tenantId, returnId, saleId, saleItemId, medicineId, batchId, createdAt, [tenantId+saleItemId], [tenantId+returnId]",
  purchaseReturns:
    "id, tenantId, purchaseId, invoiceNumber, supplierId, returnDate, status, createdAt, [tenantId+purchaseId], [tenantId+returnDate]",
  purchaseReturnItems:
    "id, tenantId, returnId, purchaseId, purchaseItemId, medicineId, batchId, createdAt, [tenantId+purchaseItemId], [tenantId+returnId]",
  paymentLedger:
    "id, tenantId, partyType, partyId, entryType, referenceId, transactionDate, createdAt, [tenantId+partyType+partyId], [tenantId+transactionDate], [tenantId+referenceId]",
};

function registerV11Returns(db: Dexie): void {
  db.version(11).stores(V11_RETURNS_STORES);
}

afterEach(async () => {
  while (createdDbNames.length > 0) {
    const name = createdDbNames.pop()!;
    await Dexie.delete(name);
  }
});

describe("Dexie schema migrations (v10 / v11 -> v12)", () => {
  it("opens a fresh v12 DB with v11 returns tables and the new batches compound index", async () => {
    const name = uniqueDbName("sms-fresh");
    const db = new SmartMedicalDB(name);
    registerV11Returns(db);
    await db.open();

    expect(db.verno).toBe(12);
    expect(db.tables.map((t) => t.name)).toEqual(
      expect.arrayContaining([
        "batches",
        "salesReturns",
        "salesReturnItems",
        "purchaseReturns",
        "purchaseReturnItems",
        "paymentLedger",
      ]),
    );

    expect(
      db.batches.schema.indexes.map((idx) => idx.name),
    ).toContain("[tenantId+medicineId+expiryYear+expiryMonth]");
    expect(BATCHES_INDEXES_V12).toContain(
      "[tenantId+medicineId+expiryYear+expiryMonth]",
    );

    db.close();
  });

  it("upgrades an existing v10 database to v12 preserving batches and enabling the compound index", async () => {
    const name = uniqueDbName("sms-v10-upgrade");

    // Seed a legacy v10 DB (no returns tables, no compound batch index).
    const legacy = new Dexie(name);
    legacy.version(10).stores(V10_STORES);
    await legacy.open();
    await legacy.table("batches").add({
      id: "batch-v10-1",
      tenantId: "tenant-a",
      medicineId: "med-1",
      batchNumber: "B100",
      expiryMonth: 12,
      expiryYear: 2028,
      mrpPaise: 10000,
      purchasePaise: 6000,
      quantity: 25,
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
    });
    legacy.close();

    // Open with v12 + v11 returns registration (matching app startup).
    const upgraded = new SmartMedicalDB(name);
    registerV11Returns(upgraded);
    await upgraded.open();

    expect(upgraded.verno).toBe(12);

    const found = await upgraded.batches
      .where("[tenantId+medicineId+expiryYear+expiryMonth]")
      .equals(["tenant-a", "med-1", 2028, 12])
      .first();

    expect(found?.id).toBe("batch-v10-1");
    expect(found?.quantity).toBe(25);

    // Ensure v11 returns tables were also created cleanly.
    expect(upgraded.tables.map((t) => t.name)).toContain("paymentLedger");
    expect(upgraded.tables.map((t) => t.name)).toContain("salesReturns");

    upgraded.close();
  });

  it("upgrades an existing v11 database to v12 preserving both v10 and v11 records", async () => {
    const name = uniqueDbName("sms-v11-upgrade");

    // Seed a v11 DB matching returnsDatabase.ts state.
    const v11 = new Dexie(name);
    v11.version(10).stores(V10_STORES);
    v11.version(11).stores(V11_RETURNS_STORES);
    await v11.open();

    await v11.table("batches").add({
      id: "batch-v11-1",
      tenantId: "tenant-b",
      medicineId: "med-2",
      batchNumber: "B200",
      expiryMonth: 8,
      expiryYear: 2029,
      mrpPaise: 15000,
      purchasePaise: 9000,
      quantity: 40,
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
    });

    await v11.table("paymentLedger").add({
      id: "ledger-v11-1",
      tenantId: "tenant-b",
      partyType: "customer",
      partyId: "cust-1",
      partyName: "Asha Pharma",
      entryType: "customer_opening_balance",
      amountPaise: 50000,
      allocatedPaise: 0,
      advancePaise: 0,
      paymentMethod: "cash",
      notes: "Opening balance",
      transactionDate: "2026-06-01",
      createdAt: 1700000000000,
      createdBy: "owner-1",
    });

    await v11.table("salesReturns").add({
      id: "sr-v11-1",
      tenantId: "tenant-b",
      saleId: "sale-1",
      invoiceNumber: "INV-1",
      customerId: "cust-1",
      returnDate: 1700000000000,
      status: "completed",
      createdAt: 1700000000000,
    });

    v11.close();

    // Upgrade via SmartMedicalDB (v12 declared before v11 attaches).
    const upgraded = new SmartMedicalDB(name);
    registerV11Returns(upgraded);
    await upgraded.open();

    expect(upgraded.verno).toBe(12);

    const foundBatch = await upgraded.batches
      .where("[tenantId+medicineId+expiryYear+expiryMonth]")
      .equals(["tenant-b", "med-2", 2029, 8])
      .first();
    expect(foundBatch?.id).toBe("batch-v11-1");
    expect(foundBatch?.quantity).toBe(40);

    const foundLedger = await upgraded.table("paymentLedger").get("ledger-v11-1");
    expect(foundLedger?.amountPaise).toBe(50000);

    const foundReturn = await upgraded.table("salesReturns").get("sr-v11-1");
    expect(foundReturn?.invoiceNumber).toBe("INV-1");

    upgraded.close();
  });
});
