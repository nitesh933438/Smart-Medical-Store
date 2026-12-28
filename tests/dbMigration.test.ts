import Dexie from "dexie";
import { afterEach, describe, expect, it } from "vitest";
import {
  ACCOUNTS_INDEXES_V15,
  BANK_STATEMENT_LINES_INDEXES_V15,
  BATCHES_INDEXES_V12,
  BATCHES_INDEXES_V14,
  DRUG_LICENCES_INDEXES_V14,
  GST_NOTES_INDEXES_V14,
  JOURNAL_ENTRIES_INDEXES_V15,
  PAYMENT_ALLOCATIONS_INDEXES_V13,
  PRESCRIPTIONS_INDEXES_V14,
  RECONCILIATIONS_INDEXES_V15,
  RECONCILIATION_HISTORY_INDEXES_V15,
  RESTRICTED_REGISTER_INDEXES_V14,
  SYNC_CHECKPOINTS_INDEXES_V16,
  SYNC_CONFLICTS_INDEXES_V16,
  SYNC_QUEUE_INDEXES_V13,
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

describe("Dexie schema migrations (v10 / v11 / v12 / v13 / v14 / v15 -> v16; direct v1 -> v16 not covered)", () => {
  it("opens a fresh v16 DB with v11 returns tables, v12/v14 batch indexes, paymentAllocations, v13 syncQueue indexes, Phase 3 compliance stores, Phase 4 accounting stores, and v16 inbound sync stores", async () => {
    const name = uniqueDbName("sms-fresh");
    const db = new SmartMedicalDB(name);
    registerV11Returns(db);
    await db.open();

    expect(db.verno).toBe(16);
    expect(db.tables.map((t) => t.name)).toEqual(
      expect.arrayContaining([
        "batches",
        "salesReturns",
        "salesReturnItems",
        "purchaseReturns",
        "purchaseReturnItems",
        "paymentLedger",
        "paymentAllocations",
        "syncQueue",
        "drugLicences",
        "prescriptions",
        "restrictedRegister",
        "gstNotes",
        "accounts",
        "journalEntries",
        "reconciliations",
        "bankStatementLines",
        "reconciliationHistory",
        "syncCheckpoints",
        "syncConflicts",
      ]),
    );

    expect(
      db.batches.schema.indexes.map((idx) => idx.name),
    ).toContain("[tenantId+medicineId+expiryYear+expiryMonth]");
    expect(BATCHES_INDEXES_V12).toContain(
      "[tenantId+medicineId+expiryYear+expiryMonth]",
    );
    expect(BATCHES_INDEXES_V14).toContain("batchBarcode");
    expect(BATCHES_INDEXES_V14).toContain("status");
    expect(
      db.syncQueue.schema.indexes.map((idx) => idx.name),
    ).toContain("operationId");
    expect(SYNC_QUEUE_INDEXES_V13).toContain("[tenantId+status+nextRetryAt]");
    expect(PAYMENT_ALLOCATIONS_INDEXES_V13).toContain(
      "[tenantId+targetType+targetId]",
    );

    db.close();
  });

  it("upgrades an existing v10 database to v14 preserving batches and enabling the compound index", async () => {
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

    expect(upgraded.verno).toBe(16);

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

  it("upgrades an existing v11 database to v14 preserving both v10 and v11 records", async () => {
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

    expect(upgraded.verno).toBe(16);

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

  it("upgrades an existing v12 database to v14 preserving legacy syncQueue ops and backfilling operationId", async () => {
    const name = uniqueDbName("sms-v12-upgrade");

    const v12 = new Dexie(name);
    v12.version(10).stores(V10_STORES);
    v12.version(11).stores(V11_RETURNS_STORES);
    v12.version(12).stores({ batches: BATCHES_INDEXES_V12 });
    await v12.open();

    await v12.table("syncQueue").add({
      id: "legacy-op-1",
      tenantId: "tenant-c",
      entity: "sale",
      recordId: "sale-legacy-1",
      operation: "create",
      payload: { id: "sale-legacy-1", tenantId: "tenant-c" },
      createdAt: 1700000123000,
      attempts: 1,
      status: "pending",
    });
    v12.close();

    const upgraded = new SmartMedicalDB(name);
    registerV11Returns(upgraded);
    await upgraded.open();

    expect(upgraded.verno).toBe(16);
    const migratedOp = await upgraded.syncQueue.get("legacy-op-1");
    expect(migratedOp?.operationId).toBe("legacy:legacy-op-1");
    expect(migratedOp?.updatedAt).toBe(1700000123000);
    expect(migratedOp?.schemaVersion).toBe(1);
    expect(migratedOp?.attempts).toBe(1);
    expect(migratedOp?.status).toBe("pending");

    upgraded.close();
  });

  it("upgrades an existing v13 database to v14 preserving existing records and adding compliance stores", async () => {
    const name = uniqueDbName("sms-v13-upgrade");

    const v13 = new Dexie(name);
    v13.version(10).stores(V10_STORES);
    v13.version(11).stores(V11_RETURNS_STORES);
    v13.version(12).stores({ batches: BATCHES_INDEXES_V12 });
    v13.version(13).stores({
      paymentAllocations: PAYMENT_ALLOCATIONS_INDEXES_V13,
      syncQueue: SYNC_QUEUE_INDEXES_V13,
    });
    await v13.open();

    await v13.table("batches").add({
      id: "batch-v13-keep",
      tenantId: "tenant-v13",
      medicineId: "med-v13",
      batchNumber: "V13-B1",
      expiryMonth: 10,
      expiryYear: 2029,
      mrpPaise: 5000,
      purchasePaise: 3000,
      quantity: 12,
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
    });
    v13.close();

    const upgraded = new SmartMedicalDB(name);
    registerV11Returns(upgraded);
    await upgraded.open();

    expect(upgraded.verno).toBe(16);
    const kept = await upgraded.batches.get("batch-v13-keep");
    expect(kept?.batchNumber).toBe("V13-B1");
    expect(kept?.quantity).toBe(12);
    expect(upgraded.tables.map((t) => t.name)).toEqual(
      expect.arrayContaining([
        "drugLicences",
        "prescriptions",
        "restrictedRegister",
        "gstNotes",
        "accounts",
        "journalEntries",
        "reconciliations",
        "bankStatementLines",
        "reconciliationHistory",
      ]),
    );

    upgraded.close();
  });

  it("upgrades an existing v14 database to v15 preserving Phase 3 compliance stores and adding Phase 4 accounting indexes", async () => {
    const name = uniqueDbName("sms-v14-upgrade");

    const v14 = new Dexie(name);
    v14.version(10).stores(V10_STORES);
    v14.version(11).stores(V11_RETURNS_STORES);
    v14.version(12).stores({ batches: BATCHES_INDEXES_V12 });
    v14.version(13).stores({
      paymentAllocations: PAYMENT_ALLOCATIONS_INDEXES_V13,
      syncQueue: SYNC_QUEUE_INDEXES_V13,
    });
    v14.version(14).stores({
      batches: BATCHES_INDEXES_V14,
      drugLicences: DRUG_LICENCES_INDEXES_V14,
      prescriptions: PRESCRIPTIONS_INDEXES_V14,
      restrictedRegister: RESTRICTED_REGISTER_INDEXES_V14,
      gstNotes: GST_NOTES_INDEXES_V14,
    });
    await v14.open();

    await v14.table("gstNotes").add({
      id: "gst-v14-keep",
      tenantId: "tenant-v14",
      operationId: "op-gst-v14",
      noteType: "credit_note",
      noteNumber: "CN/2627/00001",
      financialYear: "2026-27",
      noteDate: "2026-06-15",
      referenceType: "sale",
      referenceId: "sale-v14",
      referenceInvoiceNumber: "INV-1",
      partyType: "customer",
      partyName: "Test Customer",
      supplyType: "intra_state",
      taxableValuePaise: 1000,
      cgstPaise: 25,
      sgstPaise: 25,
      igstPaise: 0,
      totalNotePaise: 1050,
      reason: "Return",
      createdAt: 1700000000000,
      createdBy: "owner-1",
    });

    await v14.table("restrictedRegister").add({
      id: "rr-v14-keep",
      tenantId: "tenant-v14",
      operationId: "op-rr-v14",
      schedule: "H1",
      saleId: "sale-v14",
      invoiceNumber: "INV-1",
      saleDate: 1700000000000,
      medicineId: "med-1",
      medicineName: "Med H1",
      batchId: "batch-1",
      batchNumber: "B-H1",
      quantity: 2,
      prescriptionId: "rx-1",
      prescriptionReference: "RX-1",
      doctorName: "Dr. Rao",
      patientName: "Patient",
      dispensedBy: "pharm-1",
      dispensedByName: "Pharmacist",
      createdAt: 1700000000000,
    });
    v14.close();

    const upgraded = new SmartMedicalDB(name);
    registerV11Returns(upgraded);
    await upgraded.open();

    expect(upgraded.verno).toBe(16);
    expect((await upgraded.gstNotes.get("gst-v14-keep"))?.noteNumber).toBe(
      "CN/2627/00001",
    );
    expect((await upgraded.restrictedRegister.get("rr-v14-keep"))?.schedule).toBe(
      "H1",
    );

    expect(upgraded.accounts.schema.indexes.map((i) => i.name)).toContain(
      "[tenantId+code]",
    );
    expect(upgraded.journalEntries.schema.indexes.map((i) => i.name)).toContain(
      "[tenantId+operationId]",
    );
    expect(upgraded.reconciliations.schema.indexes.map((i) => i.name)).toContain(
      "[tenantId+accountId]",
    );
    expect(
      upgraded.bankStatementLines.schema.indexes.map((i) => i.name),
    ).toContain("[tenantId+fingerprint]");
    expect(
      upgraded.reconciliationHistory.schema.indexes.map((i) => i.name),
    ).toContain("[tenantId+reconciliationId]");

    expect(ACCOUNTS_INDEXES_V15).toContain("[tenantId+subType]");
    expect(JOURNAL_ENTRIES_INDEXES_V15).toContain("[tenantId+financialYear]");
    expect(RECONCILIATIONS_INDEXES_V15).toContain("[tenantId+status]");
    expect(BANK_STATEMENT_LINES_INDEXES_V15).toContain("[tenantId+reconciliationId]");
    expect(RECONCILIATION_HISTORY_INDEXES_V15).toContain("[tenantId+createdAt]");

    upgraded.close();
  });

  it("upgrades an existing v15 database to v16 preserving accounting records and adding inbound sync stores", async () => {
    const name = uniqueDbName("sms-v15-upgrade");

    const v15 = new Dexie(name);
    v15.version(10).stores(V10_STORES);
    v15.version(11).stores(V11_RETURNS_STORES);
    v15.version(12).stores({ batches: BATCHES_INDEXES_V12 });
    v15.version(13).stores({
      paymentAllocations: PAYMENT_ALLOCATIONS_INDEXES_V13,
      syncQueue: SYNC_QUEUE_INDEXES_V13,
    });
    v15.version(14).stores({
      batches: BATCHES_INDEXES_V14,
      drugLicences: DRUG_LICENCES_INDEXES_V14,
      prescriptions: PRESCRIPTIONS_INDEXES_V14,
      restrictedRegister: RESTRICTED_REGISTER_INDEXES_V14,
      gstNotes: GST_NOTES_INDEXES_V14,
    });
    v15.version(15).stores({
      accounts: ACCOUNTS_INDEXES_V15,
      journalEntries: JOURNAL_ENTRIES_INDEXES_V15,
      reconciliations: RECONCILIATIONS_INDEXES_V15,
      bankStatementLines: BANK_STATEMENT_LINES_INDEXES_V15,
      reconciliationHistory: RECONCILIATION_HISTORY_INDEXES_V15,
    });
    await v15.open();

    await v15.table("accounts").add({
      id: "acc-v15-keep",
      tenantId: "tenant-v15",
      code: "1000",
      name: "Cash in Hand",
      type: "asset",
      subType: "cash",
      status: "active",
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
    });
    v15.close();

    const upgraded = new SmartMedicalDB(name);
    registerV11Returns(upgraded);
    await upgraded.open();

    expect(upgraded.verno).toBe(16);
    expect((await upgraded.accounts.get("acc-v15-keep"))?.name).toBe("Cash in Hand");
    expect(upgraded.syncCheckpoints.schema.indexes.map((i) => i.name)).toContain(
      "[tenantId+collection]",
    );
    expect(upgraded.syncConflicts.schema.indexes.map((i) => i.name)).toContain(
      "[tenantId+status]",
    );
    expect(SYNC_CHECKPOINTS_INDEXES_V16).toContain("lastPulledAt");
    expect(SYNC_CONFLICTS_INDEXES_V16).toContain("[tenantId+collection+recordId]");

    upgraded.close();
  });
});
