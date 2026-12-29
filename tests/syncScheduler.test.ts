import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { localDb } from "../src/database/local/db";
import "../src/database/local/returnsDatabase";
import {
  clearServiceAccess,
  setServiceAccess,
} from "../src/database/local/serviceAccess";
import {
  enqueueSyncOperation,
  getSyncSummary,
  listSyncOperations,
} from "../src/database/local/syncQueueService";
import {
  createSyncScheduler,
  formatSyncTimestamp,
  type SyncSchedulerSnapshot,
} from "../src/database/cloud/syncScheduler";
import {
  canRoleSyncOperation,
  requeueStrandedFinancialOperations,
  syncPendingOperations,
} from "../src/database/cloud/syncEngine";
import type { CloudSyncAdapter } from "../src/database/cloud/syncAdapter";
import { addMedicine } from "../src/database/local/medicineService";
import { addBatch } from "../src/database/local/inventoryService";
import { addCustomer } from "../src/database/local/customerService";
import { createSale, getSaleById } from "../src/database/local/salesService";
import { receiveCustomerPayment } from "../src/database/local/paymentLedgerService";
import { getDerivedSaleById } from "../src/database/local/accountingService";
import type { SyncOperation } from "../src/types/domain";

const TENANT_A = "tenant-sched-a";
const TENANT_B = "tenant-sched-b";
const OWNER_A = "owner-sched-a";

function createTestEventBus() {
  const listeners = new Set<() => void>();
  return {
    subscribe: (cb: () => void) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    emit: () => {
      for (const cb of [...listeners]) cb();
    },
    count: () => listeners.size,
  };
}

function createMockCloudAdapter() {
  const docs = new Map<string, Record<string, unknown>>();
  const writeCounts = new Map<string, number>();
  let totalCalls = 0;
  let concurrentCalls = 0;
  let maxConcurrentCalls = 0;
  let interceptor:
    | ((path: string, op: string, data?: Record<string, unknown>) => Promise<void> | void)
    | null = null;

  const adapter: CloudSyncAdapter = {
    async getDocument(path) {
      totalCalls += 1;
      return docs.get(path) ?? null;
    },
    async createDocumentIfAbsent(path, data) {
      totalCalls += 1;
      concurrentCalls += 1;
      maxConcurrentCalls = Math.max(maxConcurrentCalls, concurrentCalls);
      try {
        if (interceptor) {
          await interceptor(path, "create", data);
        }
        if (docs.has(path)) {
          return { status: "already_exists" };
        }
        docs.set(path, structuredClone(data));
        writeCounts.set(path, (writeCounts.get(path) ?? 0) + 1);
        return { status: "created" };
      } finally {
        concurrentCalls -= 1;
      }
    },
    async updateDocumentSafe(path, data) {
      totalCalls += 1;
      if (interceptor) {
        await interceptor(path, "update", data);
      }
      docs.set(path, structuredClone(data));
      writeCounts.set(path, (writeCounts.get(path) ?? 0) + 1);
      return { status: "updated" };
    },
    async deleteDocument(path) {
      totalCalls += 1;
      if (interceptor) {
        await interceptor(path, "delete");
      }
      docs.delete(path);
    },
  };

  return {
    adapter,
    docs,
    writeCounts,
    getTotalCalls: () => totalCalls,
    getMaxConcurrentCalls: () => maxConcurrentCalls,
    setInterceptor: (fn: typeof interceptor) => {
      interceptor = fn;
    },
  };
}

async function seedRawOp(overrides: Partial<SyncOperation> & Pick<SyncOperation, "id" | "tenantId" | "entity" | "recordId">) {
  const now = overrides.createdAt ?? Date.now();
  const op: SyncOperation = {
    operationId: overrides.operationId ?? `op-${overrides.id}`,
    operation: overrides.operation ?? "create",
    payload: overrides.payload ?? { id: overrides.recordId, tenantId: overrides.tenantId, name: "Item" },
    createdAt: now,
    updatedAt: overrides.updatedAt ?? now,
    attempts: overrides.attempts ?? 0,
    status: overrides.status ?? "pending",
    schemaVersion: 1,
    ...overrides,
  };
  await localDb.syncQueue.put(op);
  return op;
}

describe("Phase 2 Background Sync Scheduler & Recovery", () => {
  beforeEach(async () => {
    await localDb.delete();
    await localDb.open();
    setServiceAccess({
      userId: OWNER_A,
      tenantId: TENANT_A,
      role: "owner",
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    clearServiceAccess();
  });

  it("recovers stuck syncing operations on app restart and confirms synced only after cloud resolves", async () => {
    const cloud = createMockCloudAdapter();
    let releaseCloudWrite!: () => void;
    const cloudWriteStarted = new Promise<void>((resolve) => {
      cloud.setInterceptor(async () => {
        resolve();
        await new Promise<void>((res) => {
          releaseCloudWrite = res;
        });
      });
    });

    await seedRawOp({
      id: "stuck-1",
      tenantId: TENANT_A,
      entity: "expense",
      recordId: "exp-1",
      status: "syncing",
      attempts: 1,
    });
    await seedRawOp({
      id: "pend-1",
      tenantId: TENANT_A,
      entity: "expense",
      recordId: "exp-2",
      status: "pending",
      attempts: 0,
    });

    const snapshots: SyncSchedulerSnapshot[] = [];
    const scheduler = createSyncScheduler({
      tenantId: TENANT_A,
      userId: OWNER_A,
      intervalMs: 60_000,
      isOnlineFn: () => true,
      isConfiguredFn: () => true,
      isAuthorizedFn: () => true,
      syncOptions: { adapter: cloud.adapter, skipSessionCheck: true },
    });
    scheduler.subscribe((s) => snapshots.push(s));

    const startPromise = scheduler.start();
    await cloudWriteStarted;

    // While cloud write is still in flight, NEVER report synced prematurely.
    const midSummary = await getSyncSummary(TENANT_A);
    expect(midSummary.synced).toBe(0);
    expect(midSummary.syncing).toBe(1);
    expect(midSummary.pending).toBe(1);
    expect(scheduler.getSnapshot().activeWorker).toBe(true);
    expect(scheduler.getSnapshot().state).toBe("syncing");

    // Release first write, then allow second write to proceed immediately.
    cloud.setInterceptor(null);
    releaseCloudWrite();
    await startPromise;

    const finalSummary = await getSyncSummary(TENANT_A);
    expect(finalSummary.synced).toBe(2);
    expect(finalSummary.pending).toBe(0);
    expect(finalSummary.syncing).toBe(0);
    expect(finalSummary.lastSyncedAt).toBeTypeOf("number");
    expect(scheduler.getSnapshot().state).toBe("idle");
    expect(scheduler.getSnapshot().synced).toBe(2);
    expect(snapshots.some((s) => s.state === "syncing")).toBe(true);
    expect(formatSyncTimestamp(finalSummary.lastSyncedAt)).not.toBe("Not yet confirmed");

    scheduler.stop();
  });

  it("pauses safely while offline and automatically drains queued ops on reconnect", async () => {
    const cloud = createMockCloudAdapter();
    const onlineBus = createTestEventBus();
    const offlineBus = createTestEventBus();
    let online = false;

    await enqueueSyncOperation({
      tenantId: TENANT_A,
      entity: "expense",
      recordId: "exp-offline-1",
      operation: "create",
      payload: { id: "exp-offline-1", tenantId: TENANT_A, amountPaise: 15000 },
    });

    const scheduler = createSyncScheduler({
      tenantId: TENANT_A,
      userId: OWNER_A,
      intervalMs: 60_000,
      isOnlineFn: () => online,
      isConfiguredFn: () => true,
      isAuthorizedFn: () => true,
      subscribeOnline: onlineBus.subscribe,
      subscribeOffline: offlineBus.subscribe,
      syncOptions: { adapter: cloud.adapter, skipSessionCheck: true },
    });

    await scheduler.start();

    // Must not attempt cloud sync or increment attempts while offline.
    expect(cloud.getTotalCalls()).toBe(0);
    expect(scheduler.getSnapshot().state).toBe("offline");
    expect(scheduler.getSnapshot().pending).toBe(1);
    const offlineOps = await listSyncOperations(TENANT_A);
    expect(offlineOps[0].attempts).toBe(0);

    // Trigger reconnect.
    online = true;
    onlineBus.emit();

    await vi.waitFor(async () => {
      const summary = await getSyncSummary(TENANT_A);
      expect(summary.synced).toBe(1);
    });

    expect(scheduler.getSnapshot().state).toBe("idle");
    expect(scheduler.getSnapshot().pending).toBe(0);
    expect(scheduler.getSnapshot().synced).toBe(1);
    expect(cloud.writeCounts.get(`tenants/${TENANT_A}/expenses/exp-offline-1`)).toBe(1);

    scheduler.stop();
    expect(onlineBus.count()).toBe(0);
    expect(offlineBus.count()).toBe(0);
  });

  it("prevents duplicate concurrent workers across overlapping triggers", async () => {
    const cloud = createMockCloudAdapter();
    const onlineBus = createTestEventBus();

    await enqueueSyncOperation({
      tenantId: TENANT_A,
      entity: "sale",
      recordId: "sale-lock-1",
      operation: "create",
      payload: { id: "sale-lock-1", tenantId: TENANT_A, totalPaise: 50000 },
    });

    let release!: () => void;
    const entered = new Promise<void>((resolve) => {
      cloud.setInterceptor(async () => {
        resolve();
        await new Promise<void>((res) => {
          release = res;
        });
      });
    });

    const scheduler = createSyncScheduler({
      tenantId: TENANT_A,
      userId: OWNER_A,
      intervalMs: 60_000,
      isOnlineFn: () => true,
      isConfiguredFn: () => true,
      isAuthorizedFn: () => true,
      subscribeOnline: onlineBus.subscribe,
      syncOptions: { adapter: cloud.adapter, skipSessionCheck: true },
    });

    const p1 = scheduler.triggerNow("manual");
    await entered;

    // Fire overlapping triggers while first worker is still running.
    onlineBus.emit();
    const p2 = scheduler.triggerNow("interval");
    const p3 = scheduler.triggerNow("online");

    expect(await p2).toBeNull();
    expect(await p3).toBeNull();

    release();
    const result = await p1;
    expect(result?.synced).toBe(1);
    expect(cloud.getMaxConcurrentCalls()).toBe(1);
    expect(cloud.writeCounts.get(`tenants/${TENANT_A}/sales/sale-lock-1`)).toBe(1);

    scheduler.stop();
  });

  it("runs periodic background ticks and bounded retries without losing failed records", async () => {
    let now = 1_700_000_000_000;
    let nextTimerId = 1;
    const timeouts = new Map<number, { due: number; cb: () => void }>();
    const intervals = new Map<number, { every: number; next: number; cb: () => void }>();

    const advanceBy = async (ms: number) => {
      const target = now + ms;
      while (true) {
        let earliestDue = Infinity;
        let kind: "timeout" | "interval" | null = null;
        let id = -1;
        for (const [k, v] of timeouts) {
          if (v.due <= target && v.due < earliestDue) {
            earliestDue = v.due;
            kind = "timeout";
            id = k;
          }
        }
        for (const [k, v] of intervals) {
          if (v.next <= target && v.next < earliestDue) {
            earliestDue = v.next;
            kind = "interval";
            id = k;
          }
        }
        if (!kind) break;
        now = earliestDue;
        if (kind === "timeout") {
          const entry = timeouts.get(id)!;
          timeouts.delete(id);
          entry.cb();
        } else {
          const entry = intervals.get(id)!;
          entry.next = now + entry.every;
          entry.cb();
        }
        await new Promise((res) => setTimeout(res, 25));
      }
      now = target;
    };

    const cloud = createMockCloudAdapter();
    let remainingFailures = 2;
    cloud.setInterceptor(() => {
      if (remainingFailures > 0) {
        remainingFailures -= 1;
        throw Object.assign(new Error("Transient network timeout"), {
          code: "unavailable",
        });
      }
    });

    const op = await enqueueSyncOperation({
      tenantId: TENANT_A,
      entity: "expense",
      recordId: "exp-retry-1",
      operation: "create",
      payload: { id: "exp-retry-1", tenantId: TENANT_A, amountPaise: 9000 },
      createdAt: now,
    });

    const scheduler = createSyncScheduler({
      tenantId: TENANT_A,
      userId: OWNER_A,
      intervalMs: 30_000,
      minRetryDelayMs: 500,
      maxRetryDelayMs: 10_000,
      isOnlineFn: () => true,
      isConfiguredFn: () => true,
      isAuthorizedFn: () => true,
      nowFn: () => now,
      setTimeoutFn: (cb, ms) => {
        const id = nextTimerId++;
        timeouts.set(id, { due: now + ms, cb });
        return id;
      },
      clearTimeoutFn: (id) => {
        timeouts.delete(Number(id));
      },
      setIntervalFn: (cb, ms) => {
        const id = nextTimerId++;
        intervals.set(id, { every: ms, next: now + ms, cb });
        return id;
      },
      clearIntervalFn: (id) => {
        intervals.delete(Number(id));
      },
      syncOptions: {
        adapter: cloud.adapter,
        skipSessionCheck: true,
        now: () => now,
        retryBaseMs: 1_000,
        retryCapMs: 5_000,
        maxAttempts: 3,
      },
    });

    await scheduler.start();
    // Attempt 1 failed -> scheduled retry at +1000ms, NOT lost and NOT synced.
    let ops = await listSyncOperations(TENANT_A);
    expect(ops[0].status).toBe("pending");
    expect(ops[0].attempts).toBe(1);
    expect(ops[0].operationId).toBe(op.operationId);

    // Advance past first retry backoff.
    await advanceBy(1_100);
    await vi.waitFor(async () => {
      ops = await listSyncOperations(TENANT_A);
      expect(ops[0].attempts).toBe(2);
    });
    expect(ops[0].status).toBe("pending");

    // Advance past second retry backoff (2000ms) -> succeeds on attempt 3.
    await advanceBy(2_100);
    await vi.waitFor(async () => {
      ops = await listSyncOperations(TENANT_A);
      expect(ops[0].status).toBe("synced");
    });
    expect(ops[0].attempts).toBe(3);

    // Verify periodic interval picks up a newly queued operation.
    await enqueueSyncOperation({
      tenantId: TENANT_A,
      entity: "expense",
      recordId: "exp-interval-2",
      operation: "create",
      payload: { id: "exp-interval-2", tenantId: TENANT_A, amountPaise: 1200 },
      createdAt: now,
    });
    await advanceBy(30_000);
    await vi.waitFor(async () => {
      const summary = await getSyncSummary(TENANT_A);
      expect(summary.synced).toBe(2);
    });

    const summary = await getSyncSummary(TENANT_A);
    expect(summary.pending).toBe(0);

    scheduler.stop();
    expect(intervals.size).toBe(0);
    expect(timeouts.size).toBe(0);
  });

  it("stops retrying permanently once max attempts are hit and preserves operationId on manual retry", async () => {
    const cloud = createMockCloudAdapter();
    cloud.setInterceptor(() => {
      throw Object.assign(new Error("Service unavailable bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.secretSignatureToken12345"), {
        code: "unavailable",
      });
    });

    const op = await enqueueSyncOperation({
      tenantId: TENANT_A,
      entity: "expense",
      recordId: "exp-max-1",
      operation: "create",
      payload: { id: "exp-max-1", tenantId: TENANT_A, token: "should-not-exist" },
    });

    const scheduler = createSyncScheduler({
      tenantId: TENANT_A,
      userId: OWNER_A,
      intervalMs: 60_000,
      isOnlineFn: () => true,
      isConfiguredFn: () => true,
      isAuthorizedFn: () => true,
      syncOptions: {
        adapter: cloud.adapter,
        skipSessionCheck: true,
        maxAttempts: 1,
      },
    });

    await scheduler.start();
    const snap = scheduler.getSnapshot();
    expect(snap.state).toBe("error");
    expect(snap.failed).toBe(1);
    expect(snap.failedItems[0].operationId).toBe(op.operationId);
    // Token-like strings in error messages must be redacted in UI snapshot.
    expect(snap.failedItems[0].error).toContain("[redacted]");
    expect(snap.failedItems[0].error).not.toContain("secretSignatureToken12345");

    // Manual retry succeeds with the exact same operationId.
    cloud.setInterceptor(null);
    const resetCount = await scheduler.retryFailed();
    expect(resetCount).toBe(1);

    await vi.waitFor(async () => {
      const summary = await getSyncSummary(TENANT_A);
      expect(summary.synced).toBe(1);
    });

    const syncedOps = await listSyncOperations(TENANT_A);
    expect(syncedOps[0].operationId).toBe(op.operationId);
    expect(syncedOps[0].payload).not.toHaveProperty("token");

    scheduler.stop();
  });

  it("enforces tenant isolation, stops immediately on mid-batch auth revocation, and ignores stale completions", async () => {
    const cloud = createMockCloudAdapter();
    let authorized = true;

    await enqueueSyncOperation({
      tenantId: TENANT_A,
      entity: "expense",
      recordId: "exp-a-1",
      operation: "create",
      payload: { id: "exp-a-1", tenantId: TENANT_A },
      createdAt: 100,
    });
    await enqueueSyncOperation({
      tenantId: TENANT_A,
      entity: "expense",
      recordId: "exp-a-2",
      operation: "create",
      payload: { id: "exp-a-2", tenantId: TENANT_A },
      createdAt: 200,
    });
    await enqueueSyncOperation({
      tenantId: TENANT_B,
      entity: "expense",
      recordId: "exp-b-1",
      operation: "create",
      payload: { id: "exp-b-1", tenantId: TENANT_B },
      createdAt: 150,
    });

    // Revoke authorization right after first op finishes.
    cloud.setInterceptor(async (path) => {
      if (path.endsWith("exp-a-1")) {
        authorized = false;
      }
    });

    const scheduler = createSyncScheduler({
      tenantId: TENANT_A,
      userId: OWNER_A,
      intervalMs: 60_000,
      isOnlineFn: () => true,
      isConfiguredFn: () => true,
      isAuthorizedFn: () => authorized,
      syncOptions: { adapter: cloud.adapter, skipSessionCheck: true },
    });

    const result = await scheduler.triggerNow("manual");
    expect(result?.synced).toBe(1);
    expect(result?.stoppedEarly).toBe(true);

    // Second Tenant A op MUST stay pending; Tenant B op MUST remain untouched.
    const opsA = await listSyncOperations(TENANT_A);
    expect(opsA.find((o) => o.recordId === "exp-a-1")?.status).toBe("synced");
    expect(opsA.find((o) => o.recordId === "exp-a-2")?.status).toBe("pending");

    const opsB = await listSyncOperations(TENANT_B);
    expect(opsB).toHaveLength(1);
    expect(opsB[0].status).toBe("pending");
    expect(opsB[0].attempts).toBe(0);

    // Further triggers while unauthorized make zero cloud calls.
    const callsBefore = cloud.getTotalCalls();
    expect(await scheduler.triggerNow("manual")).toBeNull();
    expect(cloud.getTotalCalls()).toBe(callsBefore);
    expect(scheduler.getSnapshot().state).toBe("paused");

    scheduler.stop();
  });

  it("keeps sales immutable and payment-derived balances accurate after scheduled cloud sync", async () => {
    const cloud = createMockCloudAdapter();
    const med = await addMedicine({
      tenantId: TENANT_A,
      name: "Paracetamol 500mg",
      genericName: "Acetaminophen",
      manufacturer: "Acme Pharma",
      category: "Analgesic",
      sku: "PARA-500",
      status: "active",
    });
    await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: med.id,
        batchNumber: "B-SCHED-1",
        expiryMonth: 12,
        expiryYear: new Date().getFullYear() + 2,
        quantity: 20,
        mrpPaise: 5000,
        purchasePaise: 3000,
      },
      OWNER_A,
    );
    const customer = await addCustomer({
      tenantId: TENANT_A,
      name: "Rohan Sharma",
      phone: "9876543210",
      openingBalancePaise: 0,
      createdBy: OWNER_A,
    });

    const sale = await createSale({
      tenantId: TENANT_A,
      invoiceNumber: "INV-SCHED-1",
      customerId: customer.id,
      saleDate: Date.now(),
      paymentMethod: "cash",
      paidPaise: 2000,
      createdBy: OWNER_A,
      items: [
        {
          medicineId: med.id,
          quantity: 2,
          unitPricePaise: 4000,
        },
      ],
    });

    const rawBeforePayment = await localDb.sales.get(sale.id);
    expect(rawBeforePayment?.paidPaise).toBe(2000);
    expect(rawBeforePayment?.duePaise).toBe(6000);

    await receiveCustomerPayment({
      tenantId: TENANT_A,
      customerId: customer.id,
      amountPaise: 3500,
      paymentMethod: "upi",
      transactionDate: "2026-12-20",
      notes: "Partial payment",
      createdBy: OWNER_A,
    });

    const scheduler = createSyncScheduler({
      tenantId: TENANT_A,
      userId: OWNER_A,
      intervalMs: 60_000,
      isOnlineFn: () => true,
      isConfiguredFn: () => true,
      isAuthorizedFn: () => true,
      syncOptions: { adapter: cloud.adapter, skipSessionCheck: true },
    });
    await scheduler.start();

    const rawAfterSync = await localDb.sales.get(sale.id);
    // Raw sale row must stay completely immutable.
    expect(rawAfterSync?.paidPaise).toBe(2000);
    expect(rawAfterSync?.duePaise).toBe(6000);

    // Derived balance and getSaleById reflect immutable paymentAllocations.
    const derived = await getDerivedSaleById(TENANT_A, sale.id);
    expect(derived?.paidPaise).toBe(5500);
    expect(derived?.duePaise).toBe(2500);

    const view = await getSaleById(TENANT_A, sale.id);
    expect(view?.paidPaise).toBe(5500);
    expect(view?.duePaise).toBe(2500);

    const summary = await getSyncSummary(TENANT_A);
    expect(summary.pending).toBe(0);
    expect(summary.failed).toBe(0);
    expect(summary.synced).toBeGreaterThanOrEqual(7);
    expect(cloud.docs.has(`tenants/${TENANT_A}/sales/${sale.id}`)).toBe(true);
    expect(cloud.writeCounts.get(`tenants/${TENANT_A}/sales/${sale.id}`)).toBe(1);

    scheduler.stop();
  });

  it("halts sync work and preserves pending queue when authorization is revoked", async () => {
    const cloud = createMockCloudAdapter();
    let authorized = true;

    await enqueueSyncOperation({
      tenantId: TENANT_A,
      entity: "expense",
      recordId: "exp-revoked-1",
      operation: "create",
      payload: { id: "exp-revoked-1", tenantId: TENANT_A, amountPaise: 4200 },
    });

    const scheduler = createSyncScheduler({
      tenantId: TENANT_A,
      userId: OWNER_A,
      intervalMs: 60_000,
      isOnlineFn: () => true,
      isConfiguredFn: () => true,
      isAuthorizedFn: () => authorized,
      syncOptions: { adapter: cloud.adapter, skipSessionCheck: true },
    });

    // Simulate suspension/role downgrade/session lock before sync executes.
    authorized = false;
    const runResult = await scheduler.triggerNow("manual");
    expect(runResult).toBeNull();

    const snap = scheduler.getSnapshot();
    expect(snap.isAuthorized).toBe(false);
    expect(snap.state).toBe("paused");
    expect(cloud.docs.size).toBe(0);

    const summary = await getSyncSummary(TENANT_A);
    expect(summary.pending).toBe(1);

    scheduler.stop();
  });

  it("DEF-03: keeps financial ops pending for pharmacist, safely recovers stranded permission-denied ops once for authorized roles, and halts on role downgrade", async () => {
    const cloud = createMockCloudAdapter();
    setServiceAccess({ userId: "pharm-1", tenantId: TENANT_A, role: "pharmacist" });

    const ledOp = await enqueueSyncOperation({
      tenantId: TENANT_A,
      entity: "paymentLedger",
      recordId: "led-pharm-1",
      operation: "create",
      payload: {
        id: "led-pharm-1",
        tenantId: TENANT_A,
        partyType: "customer",
        amountPaise: 5000,
      },
    });
    const allocOp = await enqueueSyncOperation({
      tenantId: TENANT_A,
      entity: "paymentAllocations",
      recordId: "alloc-pharm-1",
      operation: "create",
      payload: {
        id: "alloc-pharm-1",
        tenantId: TENANT_A,
        partyType: "customer",
        amountPaise: 5000,
      },
    });

    // 1. Pharmacist sync leaves financial ops safely pending without cloud writes or failure.
    const pharmResult = await syncPendingOperations(TENANT_A, {
      adapter: cloud.adapter,
      actorRole: "pharmacist",
    });
    expect(pharmResult.skippedUnauthorized).toBe(2);
    expect(pharmResult.failed).toBe(0);
    expect(cloud.docs.size).toBe(0);
    expect((await localDb.syncQueue.get(ledOp.id))?.status).toBe("pending");
    expect((await localDb.syncQueue.get(allocOp.id))?.status).toBe("pending");

    // 2. Simulate previously stranded failed ops with permission-denied from old bug.
    const strandedOp = await enqueueSyncOperation({
      tenantId: TENANT_A,
      entity: "paymentLedger",
      recordId: "led-stranded-1",
      operation: "create",
      payload: {
        id: "led-stranded-1",
        tenantId: TENANT_A,
        partyType: "supplier",
        amountPaise: 9000,
      },
    });
    const originalOperationId = strandedOp.operationId;
    await localDb.syncQueue.put({
      ...strandedOp,
      status: "failed",
      attempts: 1,
      lastError: "Missing or insufficient permissions.",
      lastErrorCode: "permission-denied",
    });

    // Pharmacist and cashier (for supplier op) must NOT requeue it.
    expect(await requeueStrandedFinancialOperations(TENANT_A, "pharmacist")).toBe(0);
    expect(await requeueStrandedFinancialOperations(TENANT_A, "cashier")).toBe(0);
    expect((await localDb.syncQueue.get(strandedOp.id))?.status).toBe("failed");

    // Accountant sync safely requeues once (preserving operationId) and syncs all 3.
    setServiceAccess({ userId: "acct-1", tenantId: TENANT_A, role: "accountant" });
    const acctResult = await syncPendingOperations(TENANT_A, {
      adapter: cloud.adapter,
      actorRole: "accountant",
    });
    expect(acctResult.synced).toBe(3);
    expect(acctResult.failed).toBe(0);
    const recoveredAfter = await localDb.syncQueue.get(strandedOp.id);
    expect(recoveredAfter?.status).toBe("synced");
    expect(recoveredAfter?.operationId).toBe(originalOperationId);
    expect(recoveredAfter?.permissionRecoveryAttempted).toBe(true);

    // 3. Stranded op that fails permission-denied again for an authorized role does NOT auto-loop.
    const loopGuardOp = await enqueueSyncOperation({
      tenantId: TENANT_A,
      entity: "paymentLedger",
      recordId: "led-loop-1",
      operation: "create",
      payload: {
        id: "led-loop-1",
        tenantId: TENANT_A,
        partyType: "supplier",
        amountPaise: 1200,
      },
    });
    await localDb.syncQueue.put({
      ...loopGuardOp,
      status: "failed",
      attempts: 1,
      lastError: "Permission denied",
      lastErrorCode: "permission-denied",
      permissionRecoveryAttempted: true,
    });
    expect(await requeueStrandedFinancialOperations(TENANT_A, "owner")).toBe(0);

    // 4. Mid-run role downgrade stops sync cleanly leaving remaining ops pending.
    setServiceAccess({ userId: OWNER_A, tenantId: TENANT_A, role: "owner" });
    await enqueueSyncOperation({
      tenantId: TENANT_A,
      entity: "paymentLedger",
      recordId: "led-dg-1",
      operation: "create",
      payload: { id: "led-dg-1", tenantId: TENANT_A, partyType: "supplier", amountPaise: 100 },
    });
    await enqueueSyncOperation({
      tenantId: TENANT_A,
      entity: "paymentLedger",
      recordId: "led-dg-2",
      operation: "create",
      payload: { id: "led-dg-2", tenantId: TENANT_A, partyType: "supplier", amountPaise: 200 },
    });

    const baseAdapter = cloud.adapter;
    let writes = 0;
    const downgradingAdapter: CloudSyncAdapter = {
      ...baseAdapter,
      createDocumentIfAbsent: async (...args) => {
        const res = await baseAdapter.createDocumentIfAbsent(...args);
        writes += 1;
        if (writes === 1) {
          setServiceAccess({ userId: OWNER_A, tenantId: TENANT_A, role: "staff" });
        }
        return res;
      },
    };
    const dgResult = await syncPendingOperations(TENANT_A, {
      adapter: downgradingAdapter,
    });
    expect(dgResult.stoppedEarly).toBe(true);
    expect(dgResult.synced).toBe(1);
    const remaining = await listSyncOperations(TENANT_A, "pending");
    expect(remaining).toHaveLength(1);
  });

  it("OBS-08: canRoleSyncOperation and syncPendingOperations fail closed on missing, unknown, staff, and super_admin roles", async () => {
    const sampleOp = {
      id: "op-failclosed-1",
      operationId: "op-failclosed-1",
      tenantId: TENANT_A,
      entity: "medicine" as const,
      recordId: "med-fc-1",
      operation: "create" as const,
      payload: { id: "med-fc-1", tenantId: TENANT_A },
      status: "pending" as const,
      attempts: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    expect(canRoleSyncOperation(null, "medicines", sampleOp)).toBe(false);
    expect(canRoleSyncOperation(undefined, "medicines", sampleOp)).toBe(false);
    expect(canRoleSyncOperation("super_admin", "medicines", sampleOp)).toBe(false);
    expect(canRoleSyncOperation("staff", "medicines", sampleOp)).toBe(false);
    expect(
      canRoleSyncOperation(
        "unknown_role" as unknown as Parameters<typeof canRoleSyncOperation>[0],
        "medicines",
        sampleOp,
      ),
    ).toBe(false);
    expect(canRoleSyncOperation("owner", "medicines", sampleOp)).toBe(true);

    // Even with skipSessionCheck: true and no serviceAccess / no actorRole, zero cloud writes occur.
    await clearServiceAccess();
    await enqueueSyncOperation({
      tenantId: TENANT_A,
      entity: "medicine",
      recordId: "med-fc-2",
      operation: "create",
      payload: { id: "med-fc-2", tenantId: TENANT_A, name: "NoRole" },
    });

    const cloud = createMockCloudAdapter();
    const res = await syncPendingOperations(TENANT_A, {
      adapter: cloud.adapter,
      skipSessionCheck: true,
    });
    expect(res.synced).toBe(0);
    expect(res.skippedUnauthorized).toBeGreaterThanOrEqual(1);
    expect(cloud.docs.size).toBe(0);
    expect(cloud.getTotalCalls()).toBe(0);
  });
});

