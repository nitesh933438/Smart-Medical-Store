import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { localDb } from "../src/database/local/db";
import "../src/database/local/returnsDatabase";
import { setServiceAccess } from "../src/database/local/serviceAccess";
import {
  deriveBatchStockFromMovements,
  deriveOpeningBalance,
  derivePurchaseBalance,
  deriveSaleBalance,
  reconcileTenantStock,
} from "../src/database/local/accountingService";
import {
  buildSyncOperation,
  computeContentHash,
  computeRetryDelayMs,
  getSyncSummary,
  recoverStuckSyncOperations,
  retryAllFailedOperations,
  retryFailedOperation,
  sanitizeSyncPayload,
} from "../src/database/local/syncQueueService";
import {
  addMedicine,
  type CreateMedicineInput,
} from "../src/database/local/medicineService";
import { addBatch, reverseStockMovement, verifyBatchStock } from "../src/database/local/inventoryService";
import { addCustomer, updateCustomer } from "../src/database/local/customerService";
import { addSupplier, updateSupplier } from "../src/database/local/supplierService";
import { createSale } from "../src/database/local/salesService";
import { createPurchase } from "../src/database/local/purchaseService";
import { createSalesReturn } from "../src/database/local/salesReturnService";
import { createPurchaseReturn } from "../src/database/local/purchaseReturnService";
import {
  getPaymentLedgerSummary,
  receiveCustomerPayment,
  recordSupplierPayment,
  reversePaymentLedgerEntry,
} from "../src/database/local/paymentLedgerService";
import {
  syncPendingOperations,
} from "../src/database/cloud/syncEngine";
import type { CloudSyncAdapter } from "../src/database/cloud/syncAdapter";
import type {
  PaymentAllocationRecord,
  PaymentLedgerRecord,
} from "../src/types/paymentLedgerTypes";
import type { SalesReturnRecord } from "../src/types/returnsTypes";

const TENANT_A = "tenant-phase2-a";
const TENANT_B = "tenant-phase2-b";
const OWNER_A = "owner-phase2-a";

function createInMemoryCloudAdapter() {
  const docs = new Map<string, Record<string, unknown>>();
  const writeCounts = new Map<string, number>();
  let failPredicate: ((path: string, op: string) => Error | null) | null = null;
  let latencyMs = 0;

  const maybeDelay = async () => {
    if (latencyMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, latencyMs));
    }
  };

  const adapter: CloudSyncAdapter = {
    async getDocument(path) {
      await maybeDelay();
      return docs.get(path) ?? null;
    },
    async createDocumentIfAbsent(path, data, expectedHash) {
      await maybeDelay();
      const err = failPredicate?.(path, "create");
      if (err) throw err;

      const existing = docs.get(path);
      if (!existing) {
        docs.set(path, structuredClone(data));
        writeCounts.set(path, (writeCounts.get(path) ?? 0) + 1);
        return { status: "created" };
      }

      if (computeContentHash(existing) === expectedHash) {
        return { status: "already_exists_matching" };
      }

      return {
        status: "conflict",
        reason: "Immutable cloud document already exists with different payload.",
        remoteData: existing,
      };
    },
    async updateDocumentSafe(path, data, expectedHash, localUpdatedAt) {
      await maybeDelay();
      const err = failPredicate?.(path, "update");
      if (err) throw err;

      const existing = docs.get(path);
      if (!existing) {
        docs.set(path, structuredClone(data));
        writeCounts.set(path, (writeCounts.get(path) ?? 0) + 1);
        return { status: "created" };
      }

      if (computeContentHash(existing) === expectedHash) {
        return { status: "already_synced" };
      }

      const remoteUpdatedAt =
        typeof existing.updatedAt === "number" ? existing.updatedAt : 0;
      if (remoteUpdatedAt > (localUpdatedAt ?? 0)) {
        return {
          status: "conflict",
          reason: `Remote newer (${remoteUpdatedAt} > ${localUpdatedAt ?? 0})`,
          remoteData: existing,
        };
      }

      docs.set(path, structuredClone(data));
      writeCounts.set(path, (writeCounts.get(path) ?? 0) + 1);
      return { status: "updated" };
    },
    async deleteDocument(path) {
      await maybeDelay();
      const err = failPredicate?.(path, "delete");
      if (err) throw err;
      docs.delete(path);
      writeCounts.set(path, (writeCounts.get(path) ?? 0) + 1);
    },
  };

  return {
    adapter,
    docs,
    writeCounts,
    setFailPredicate(fn: ((path: string, op: string) => Error | null) | null) {
      failPredicate = fn;
    },
    setLatency(ms: number) {
      latencyMs = ms;
    },
  };
}

async function clearDatabase() {
  await localDb.open();
  await Promise.all(localDb.tables.map((table) => table.clear()));
}

async function seedTenantMedicineAndBatch(
  tenantId: string,
  userId: string,
  quantity = 100,
) {
  const medInput: CreateMedicineInput = {
    tenantId,
    name: "Paracetamol 500mg",
    genericName: "Acetaminophen",
    manufacturer: "Acme Pharma",
    sku: `SKU-${Math.random().toString(36).slice(2, 7)}`,
    category: "Analgesic",
    status: "active",
  };
  const medicine = await addMedicine(medInput);
  const batch = await addBatch(
    {
      tenantId,
      medicineId: medicine.id,
      batchNumber: "BATCH-01",
      expiryMonth: 12,
      expiryYear: new Date().getFullYear() + 2,
      mrpPaise: 10000,
      purchasePaise: 6000,
      quantity,
    },
    userId,
  );
  return { medicine, batch };
}

beforeEach(async () => {
  await clearDatabase();
  setServiceAccess({
    userId: OWNER_A,
    tenantId: TENANT_A,
    role: "owner",
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Phase 2 — Pure Financial Derivation & Stock Consistency", () => {
  it("derives sale balance across payments, returns, and reversals using integer paise", () => {
    const sale = { id: "s1", totalPaise: 100000, paidPaise: 20000, duePaise: 80000 };
    const allocations: PaymentAllocationRecord[] = [
      {
        id: "a1",
        tenantId: TENANT_A,
        operationId: "op1",
        ledgerEntryId: "l1",
        partyType: "customer",
        partyId: "c1",
        targetType: "sale",
        targetId: "s1",
        amountPaise: 30000,
        direction: "apply",
        createdAt: 1000,
        createdBy: OWNER_A,
      },
    ];
    const returns: SalesReturnRecord[] = [
      {
        id: "r1",
        tenantId: TENANT_A,
        saleId: "s1",
        invoiceNumber: "INV-1",
        customerId: "c1",
        customerName: "Test",
        returnDate: "2026-12-01",
        items: [],
        totalReturnPaise: 60000,
        refundMethod: "cash",
        status: "completed",
        reason: "Damaged",
        notes: "",
        createdAt: 2000,
        createdBy: OWNER_A,
      },
    ];

    const derivedAfterReturn = deriveSaleBalance(sale, returns, allocations);
    expect(derivedAfterReturn.netTotalPaise).toBe(40000);
    expect(derivedAfterReturn.duePaise).toBe(0);
    expect(derivedAfterReturn.paidPaise).toBe(40000);
    expect(derivedAfterReturn.refundedReturnPaise).toBe(10000);
    expect(derivedAfterReturn.paidPaise + derivedAfterReturn.duePaise).toBe(
      derivedAfterReturn.netTotalPaise,
    );

    const withReversal: PaymentAllocationRecord[] = [
      ...allocations,
      {
        ...allocations[0],
        id: "a2",
        operationId: "op2",
        ledgerEntryId: "l2",
        direction: "reverse",
        createdAt: 1500,
      },
    ];
    const derivedAfterReversal = deriveSaleBalance(sale, [], withReversal);
    expect(derivedAfterReversal.paidPaise).toBe(20000);
    expect(derivedAfterReversal.duePaise).toBe(80000);
  });

  it("derives purchase balance symmetrically and handles opening balance adjustments without mutation", () => {
    const purchase = { id: "p1", totalPaise: 50000, paidPaise: 10000, duePaise: 40000 };
    const alloc: PaymentAllocationRecord = {
      id: "pa1",
      tenantId: TENANT_A,
      operationId: "op-pa1",
      ledgerEntryId: "pl1",
      partyType: "supplier",
      partyId: "sup1",
      targetType: "purchase",
      targetId: "p1",
      amountPaise: 15000,
      direction: "apply",
      createdAt: 500,
      createdBy: OWNER_A,
    };
    const pBal = derivePurchaseBalance(purchase, [], [alloc]);
    expect(pBal.paidPaise).toBe(25000);
    expect(pBal.duePaise).toBe(25000);

    const ledgerEntries: PaymentLedgerRecord[] = [
      {
        id: "ob-1",
        tenantId: TENANT_A,
        partyType: "customer",
        partyId: "c1",
        partyName: "C1",
        entryType: "customer_opening_balance",
        amountPaise: 50000,
        allocatedPaise: 0,
        advancePaise: 0,
        paymentMethod: "credit",
        referenceId: "opening:customer:c1",
        notes: "",
        transactionDate: "2026-12-01",
        createdAt: 100,
        createdBy: OWNER_A,
      },
      {
        id: "ob-adj-inc",
        tenantId: TENANT_A,
        partyType: "customer",
        partyId: "c1",
        partyName: "C1",
        entryType: "customer_opening_adjustment",
        amountPaise: 10000,
        allocatedPaise: 0,
        advancePaise: 0,
        paymentMethod: "credit",
        referenceId: "opening_adj:inc:c1:200",
        notes: "",
        transactionDate: "2026-12-02",
        createdAt: 200,
        createdBy: OWNER_A,
      },
      {
        id: "ob-adj-dec",
        tenantId: TENANT_A,
        partyType: "customer",
        partyId: "c1",
        partyName: "C1",
        entryType: "customer_opening_adjustment",
        amountPaise: 5000,
        allocatedPaise: 0,
        advancePaise: 0,
        paymentMethod: "credit",
        referenceId: "opening_adj:dec:c1:300",
        notes: "",
        transactionDate: "2026-12-03",
        createdAt: 300,
        createdBy: OWNER_A,
      },
    ];
    const obAlloc: PaymentAllocationRecord = {
      id: "oba-1",
      tenantId: TENANT_A,
      operationId: "op-oba-1",
      ledgerEntryId: "l-pay",
      partyType: "customer",
      partyId: "c1",
      targetType: "opening_balance",
      targetId: "opening:customer:c1",
      amountPaise: 20000,
      direction: "apply",
      createdAt: 400,
      createdBy: OWNER_A,
    };

    const opening = deriveOpeningBalance("customer", "c1", ledgerEntries, [obAlloc]);
    expect(opening.netOpeningPaise).toBe(55000);
    expect(opening.allocatedPaise).toBe(20000);
    expect(opening.outstandingPaise).toBe(35000);
  });

  it("deduplicates stock movements by operationId so duplicate replays never double-deduct", () => {
    const { derivedQuantity, uniqueMovementCount, duplicateCount } =
      deriveBatchStockFromMovements([
        { id: "m1", operationId: "op-open", quantityChange: 100 },
        { id: "m2", operationId: "op-sale-1", quantityChange: -15 },
        { id: "m2-dup", operationId: "op-sale-1", quantityChange: -15 },
      ]);
    expect(derivedQuantity).toBe(85);
    expect(uniqueMovementCount).toBe(2);
    expect(duplicateCount).toBe(1);
  });
});

describe("Phase 2 — Immutable Transactions, Returns & Reversal Flows", () => {
  it("never mutates completed sales or opening balance ledger entries during payments, returns, or reversals", async () => {
    const { medicine, batch } = await seedTenantMedicineAndBatch(TENANT_A, OWNER_A, 50);

    const customer = await addCustomer({
      tenantId: TENANT_A,
      name: "Ravi Medical",
      phone: "9876543210",
      openingBalancePaise: 10000,
      createdBy: OWNER_A,
    });

    // Updating opening balance appends an adjustment instead of mutating original entry
    await updateCustomer(TENANT_A, customer.id, { openingBalancePaise: 15000 });
    const openingEntries = await localDb
      .table<PaymentLedgerRecord>("paymentLedger")
      .where("[tenantId+partyType+partyId]")
      .equals([TENANT_A, "customer", customer.id])
      .toArray();
    expect(openingEntries.find((e) => e.entryType === "customer_opening_balance")?.amountPaise).toBe(10000);
    expect(openingEntries.find((e) => e.entryType === "customer_opening_adjustment")?.amountPaise).toBe(5000);

    // Create credit sale of 5 units @ 10000 paise = 50000 paise, paid 10000, due 40000
    const sale = await createSale({
      tenantId: TENANT_A,
      invoiceNumber: "INV-IMM-1",
      customerId: customer.id,
      saleDate: Date.now(),
      items: [{ medicineId: medicine.id, quantity: 5, unitPricePaise: 10000 }],
      paymentMethod: "cash",
      paidPaise: 10000,
      createdBy: OWNER_A,
    });

    // Pay 25000 -> 15000 clears opening balance, 10000 allocates to sale
    const receipt = await receiveCustomerPayment({
      tenantId: TENANT_A,
      customerId: customer.id,
      amountPaise: 25000,
      paymentMethod: "upi",
      transactionDate: "2026-12-20",
      createdBy: OWNER_A,
    });
    expect(receipt.allocatedPaise).toBe(25000);
    expect(receipt.advancePaise).toBe(0);

    // Raw stored sale MUST remain completely unchanged!
    const rawSaleAfterPayment = await localDb.sales.get(sale.id);
    expect(rawSaleAfterPayment?.totalPaise).toBe(50000);
    expect(rawSaleAfterPayment?.paidPaise).toBe(10000);
    expect(rawSaleAfterPayment?.duePaise).toBe(40000);

    // Summary reflects derived balances: opening 0, invoice due 30000
    const summaryAfterPay = await getPaymentLedgerSummary(TENANT_A);
    expect(summaryAfterPay.customerOpeningBalancePaise).toBe(0);
    expect(summaryAfterPay.customerInvoiceDuePaise).toBe(30000);

    // Return 1 unit (10000 paise) restockable -> reduces derived due from 30000 to 20000
    await createSalesReturn({
      tenantId: TENANT_A,
      saleId: sale.id,
      returnDate: "2026-12-21",
      items: [{ saleItemId: sale.items[0].id, quantity: 1, restockable: true }],
      refundMethod: "cash",
      reason: "Extra",
      createdBy: OWNER_A,
    });

    const rawSaleAfterReturn = await localDb.sales.get(sale.id);
    expect(rawSaleAfterReturn?.totalPaise).toBe(50000);
    expect(rawSaleAfterReturn?.paidPaise).toBe(10000);
    expect(rawSaleAfterReturn?.duePaise).toBe(40000);

    const summaryAfterReturn = await getPaymentLedgerSummary(TENANT_A);
    expect(summaryAfterReturn.customerInvoiceDuePaise).toBe(20000);

    // Reverse receipt -> restores opening balance 15000 and invoice due 30000
    await reversePaymentLedgerEntry({
      tenantId: TENANT_A,
      ledgerEntryId: receipt.id,
      reason: "Cheque bounced",
      transactionDate: "2026-12-22",
      createdBy: OWNER_A,
    });
    // Double reversal must be rejected
    await expect(
      reversePaymentLedgerEntry({
        tenantId: TENANT_A,
        ledgerEntryId: receipt.id,
        reason: "Duplicate attempt",
        transactionDate: "2026-12-22",
        createdBy: OWNER_A,
      }),
    ).rejects.toThrow(/already been reversed/i);

    const summaryAfterReversal = await getPaymentLedgerSummary(TENANT_A);
    expect(summaryAfterReversal.customerOpeningBalancePaise).toBe(15000);
    expect(summaryAfterReversal.customerInvoiceDuePaise).toBe(30000);

    // Stock projection matches append-only movement history (50 - 5 + 1 = 46)
    const stockCheck = await verifyBatchStock(TENANT_A, batch.id);
    expect(stockCheck.projectedQuantity).toBe(46);
    expect(stockCheck.derivedQuantity).toBe(46);
    expect(stockCheck.consistent).toBe(true);
  });

  it("keeps purchases immutable across supplier payments and purchase returns and supports stock movement reversal", async () => {
    const { medicine, batch } = await seedTenantMedicineAndBatch(TENANT_A, OWNER_A, 10);

    const supplier = await addSupplier({
      tenantId: TENANT_A,
      name: "Metro Distributors",
      phone: "9123456789",
      openingBalancePaise: 5000,
      createdBy: OWNER_A,
    });
    await updateSupplier(TENANT_A, supplier.id, { openingBalancePaise: 8000 });

    const purchase = await createPurchase({
      tenantId: TENANT_A,
      supplierId: supplier.id,
      invoiceNumber: "PINV-IMM-1",
      purchaseDate: Date.now(),
      items: [
        {
          medicineId: medicine.id,
          batchNumber: batch.batchNumber,
          expiryMonth: batch.expiryMonth,
          expiryYear: batch.expiryYear,
          quantity: 10,
          purchasePricePaise: 6000,
          mrpPaise: 10000,
        },
      ],
      paidPaise: 10000,
      createdBy: OWNER_A,
    });

    await recordSupplierPayment({
      tenantId: TENANT_A,
      supplierId: supplier.id,
      amountPaise: 20000,
      paymentMethod: "bank_transfer",
      transactionDate: "2026-12-20",
      createdBy: OWNER_A,
    });

    // Purchase remains strictly immutable
    const rawPurchase = await localDb.purchases.get(purchase.id);
    expect(rawPurchase?.paidPaise).toBe(10000);
    expect(rawPurchase?.duePaise).toBe(50000);

    await createPurchaseReturn({
      tenantId: TENANT_A,
      purchaseId: purchase.id,
      returnDate: "2026-12-21",
      items: [{ purchaseItemId: purchase.items[0].id, quantity: 2 }],
      reason: "Short expiry",
      createdBy: OWNER_A,
    });

    const rawPurchaseAfterReturn = await localDb.purchases.get(purchase.id);
    expect(rawPurchaseAfterReturn?.totalPaise).toBe(60000);
    expect(rawPurchaseAfterReturn?.duePaise).toBe(50000);

    // Stock movement reversal appends compensating adjustment without deleting original
    const purchaseMovement = (await localDb.stockMovements.where("tenantId").equals(TENANT_A).toArray()).find(
      (m) => m.type === "purchase" && m.referenceId === purchase.id,
    )!;
    const reversal = await reverseStockMovement(
      TENANT_A,
      purchaseMovement.id,
      "Duplicate entry correction",
      OWNER_A,
    );
    expect(reversal.quantityChange).toBe(-10);
    expect(reversal.referenceId).toBe(`reversal:${purchaseMovement.id}`);

    // Double reversal denied
    await expect(
      reverseStockMovement(TENANT_A, purchaseMovement.id, "Again", OWNER_A),
    ).rejects.toThrow(/already been reversed/i);

    const recon = await reconcileTenantStock(TENANT_A);
    expect(recon.mismatchedBatches).toBe(0);
    // 10 opening + 10 purchase - 2 return - 10 reversal = 8
    const finalBatch = await localDb.batches.get(batch.id);
    expect(finalBatch?.quantity).toBe(8);
  });
});

describe("Phase 2 — Idempotent Offline-to-Cloud Sync Engine", () => {
  it("syncs offline-created sale, prevents duplicate writes on replay, and strips secrets from syncQueue", async () => {
    const { medicine } = await seedTenantMedicineAndBatch(TENANT_A, OWNER_A, 30);
    await createSale({
      tenantId: TENANT_A,
      invoiceNumber: "INV-SYNC-1",
      saleDate: Date.now(),
      items: [{ medicineId: medicine.id, quantity: 3, unitPricePaise: 10000 }],
      paymentMethod: "cash",
      paidPaise: 30000,
      createdBy: OWNER_A,
    });

    // Verify no secret keys survive payload sanitization
    const dirty = sanitizeSyncPayload({
      id: "x",
      tenantId: TENANT_A,
      idToken: "secret-jwt",
      accessToken: "secret-access",
      password: "pw",
      amountPaise: 100,
      optional: undefined,
    }) as Record<string, unknown>;
    expect(dirty.idToken).toBeUndefined();
    expect(dirty.accessToken).toBeUndefined();
    expect(dirty.password).toBeUndefined();
    expect("optional" in dirty).toBe(false);
    expect(dirty.amountPaise).toBe(100);

    const cloud = createInMemoryCloudAdapter();
    const firstRun = await syncPendingOperations(TENANT_A, {
      adapter: cloud.adapter,
      skipSessionCheck: true,
    });
    expect(firstRun.failed).toBe(0);
    expect(firstRun.synced).toBeGreaterThanOrEqual(4);

    // Clone a sale sync op to simulate duplicate replay of the same operation
    const saleOp = (await localDb.syncQueue.where("tenantId").equals(TENANT_A).toArray()).find(
      (op) => op.entity === "sale",
    )!;
    const salePath = `tenants/${TENANT_A}/sales/${saleOp.recordId}`;
    expect(cloud.writeCounts.get(salePath)).toBe(1);

    await localDb.syncQueue.add({
      ...saleOp,
      id: "replay-sale-op-dup",
      status: "pending",
      attempts: 0,
      syncedAt: undefined,
    });

    const replayRun = await syncPendingOperations(TENANT_A, {
      adapter: cloud.adapter,
      skipSessionCheck: true,
    });
    expect(replayRun.synced).toBe(1);
    expect(replayRun.conflicts).toBe(0);
    // Cloud document was NOT written a second time!
    expect(cloud.writeCounts.get(salePath)).toBe(1);

    // Divergent payload for same immutable sale ID MUST be rejected as conflict
    await localDb.syncQueue.add({
      ...saleOp,
      id: "replay-sale-op-tampered",
      status: "pending",
      attempts: 0,
      syncedAt: undefined,
      payload: { ...(saleOp.payload as Record<string, unknown>), totalPaise: 999999 },
    });
    const conflictRun = await syncPendingOperations(TENANT_A, {
      adapter: cloud.adapter,
      skipSessionCheck: true,
    });
    expect(conflictRun.conflicts).toBe(1);
    expect(conflictRun.failed).toBe(1);
    expect((cloud.docs.get(salePath) as Record<string, unknown>).totalPaise).toBe(30000);
  });

  it("recovers stuck syncing operations after restart and respects single-flight concurrency", async () => {
    const cloud = createInMemoryCloudAdapter();
    cloud.setLatency(40);

    await localDb.syncQueue.add(
      buildSyncOperation({
        tenantId: TENANT_A,
        entity: "medicine",
        recordId: "med-stuck-1",
        operation: "create",
        payload: { id: "med-stuck-1", tenantId: TENANT_A, name: "Recovered Med", updatedAt: 100 },
      }),
    );
    const stuckOp = (await localDb.syncQueue.toArray())[0];
    await localDb.syncQueue.put({ ...stuckOp, status: "syncing" });

    const recoveredCount = await recoverStuckSyncOperations(TENANT_A, 1000);
    expect(recoveredCount).toBe(1);

    // Trigger two concurrent sync calls; the second must be skipped cleanly
    const [r1, r2] = await Promise.all([
      syncPendingOperations(TENANT_A, { adapter: cloud.adapter, skipSessionCheck: true, recoverStuck: false }),
      syncPendingOperations(TENANT_A, { adapter: cloud.adapter, skipSessionCheck: true, recoverStuck: false }),
    ]);
    expect(r1.skippedConcurrent || r2.skippedConcurrent).toBe(true);
    const completed = r1.skippedConcurrent ? r2 : r1;
    expect(completed.synced).toBe(1);
    expect(cloud.writeCounts.get(`tenants/${TENANT_A}/medicines/med-stuck-1`)).toBe(1);
  });

  it("isolates partial batch failures, applies bounded backoff retries, and supports manual retry", async () => {
    const cloud = createInMemoryCloudAdapter();
    const okOp = buildSyncOperation({
      tenantId: TENANT_A,
      entity: "medicine",
      recordId: "med-ok",
      operation: "create",
      payload: { id: "med-ok", tenantId: TENANT_A, name: "OK Med", updatedAt: 10 },
      createdAt: 10,
    });
    const flakyOp = buildSyncOperation({
      tenantId: TENANT_A,
      entity: "medicine",
      recordId: "med-flaky",
      operation: "create",
      payload: { id: "med-flaky", tenantId: TENANT_A, name: "Flaky Med", updatedAt: 11 },
      createdAt: 11,
    });
    await localDb.syncQueue.bulkAdd([okOp, flakyOp]);

    // Bounded exponential backoff sanity
    expect(computeRetryDelayMs(1, { baseMs: 2000, capMs: 60000 })).toBe(2000);
    expect(computeRetryDelayMs(2, { baseMs: 2000, capMs: 60000 })).toBe(4000);
    expect(computeRetryDelayMs(10, { baseMs: 2000, capMs: 60000 })).toBe(60000);

    cloud.setFailPredicate((path) =>
      path.endsWith("med-flaky") ? new Error("Network offline") : null,
    );

    let clock = 1000;
    const run1 = await syncPendingOperations(TENANT_A, {
      adapter: cloud.adapter,
      skipSessionCheck: true,
      now: () => clock,
      maxAttempts: 2,
      retryBaseMs: 2000,
    });
    expect(run1.synced).toBe(1);
    expect(run1.retried).toBe(1);
    expect(run1.failed).toBe(0);

    // Before backoff elapses, flaky op is not retried
    clock = 2000;
    const runEarly = await syncPendingOperations(TENANT_A, {
      adapter: cloud.adapter,
      skipSessionCheck: true,
      now: () => clock,
      maxAttempts: 2,
    });
    expect(runEarly.processed).toBe(0);

    // After backoff elapses, second failure exhausts maxAttempts -> failed
    clock = 4000;
    const run2 = await syncPendingOperations(TENANT_A, {
      adapter: cloud.adapter,
      skipSessionCheck: true,
      now: () => clock,
      maxAttempts: 2,
    });
    expect(run2.failed).toBe(1);
    const summaryFailed = await getSyncSummary(TENANT_A);
    expect(summaryFailed.synced).toBe(1);
    expect(summaryFailed.failed).toBe(1);

    // Manual retry succeeds when network recovers
    cloud.setFailPredicate(null);
    await retryFailedOperation(TENANT_A, flakyOp.id, 5000);
    const run3 = await syncPendingOperations(TENANT_A, {
      adapter: cloud.adapter,
      skipSessionCheck: true,
      now: () => 5000,
    });
    expect(run3.synced).toBe(1);
    expect((await retryAllFailedOperations(TENANT_A)) === 0).toBe(true);
  });

  it("rejects cross-tenant sync payloads and enforces mutable cloud conflict detection", async () => {
    expect(() =>
      buildSyncOperation({
        tenantId: TENANT_A,
        entity: "medicine",
        recordId: "med-cross",
        operation: "create",
        payload: { id: "med-cross", tenantId: TENANT_B, name: "Wrong Store" },
      }),
    ).toThrow(/cross-tenant/i);

    // Simulate an injected cross-tenant record already in Tenant A's queue
    await localDb.syncQueue.add({
      id: "cross-injected",
      operationId: "op-cross-injected",
      tenantId: TENANT_A,
      entity: "medicine",
      recordId: "med-cross-2",
      operation: "create",
      payload: { id: "med-cross-2", tenantId: TENANT_B, name: "Sneaky" },
      createdAt: 1,
      attempts: 0,
      status: "pending",
    });

    const cloud = createInMemoryCloudAdapter();
    // Seed a newer remote medicine in Tenant A
    cloud.docs.set(`tenants/${TENANT_A}/medicines/med-conflict`, {
      id: "med-conflict",
      tenantId: TENANT_A,
      name: "Cloud Newer",
      updatedAt: 5000,
    });
    await localDb.syncQueue.add(
      buildSyncOperation({
        tenantId: TENANT_A,
        entity: "medicine",
        recordId: "med-conflict",
        operation: "update",
        payload: {
          id: "med-conflict",
          tenantId: TENANT_A,
          name: "Stale Local",
          updatedAt: 1000,
        },
      }),
    );

    const run = await syncPendingOperations(TENANT_A, {
      adapter: cloud.adapter,
      skipSessionCheck: true,
    });
    expect(run.conflicts).toBe(2);
    expect(run.failed).toBe(2);
    expect(
      (cloud.docs.get(`tenants/${TENANT_A}/medicines/med-conflict`) as Record<string, unknown>).name,
    ).toBe("Cloud Newer");
  });
});
