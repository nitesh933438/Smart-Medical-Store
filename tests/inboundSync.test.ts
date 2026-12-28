import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  getReadableCollectionsForRole,
  getSyncCheckpoints,
  listOpenSyncConflicts,
  pullInboundChanges,
  resolveSyncConflict,
  type InboundCloudAdapter,
} from "../src/database/cloud/inboundSync";
import { localDb } from "../src/database/local/db";
import {
  clearServiceAccess,
  setServiceAccess,
} from "../src/database/local/serviceAccess";

const TENANT_A = "tenant-inbound-a";
const TENANT_B = "tenant-inbound-b";

function createMemoryAdapter(
  dataByCollection: Record<string, Array<{ id: string; data: Record<string, unknown> }>>,
): InboundCloudAdapter & { calls: Array<{ collectionName: string; customerOnly?: boolean }> } {
  const calls: Array<{ collectionName: string; customerOnly?: boolean }> = [];
  return {
    calls,
    async fetchPage(params) {
      calls.push({
        collectionName: params.collectionName,
        customerOnly: params.customerOnly,
      });
      const rows = dataByCollection[params.collectionName] ?? [];
      const filtered = rows
        .filter((doc) => {
          if (params.customerOnly && doc.data.partyType !== "customer") return false;
          const ts = Number(doc.data[params.cursorField] ?? 0);
          if (ts > params.afterCursor) return true;
          if (ts === params.afterCursor && params.afterDocId && doc.id > params.afterDocId) {
            return true;
          }
          if (params.afterCursor === 0 && !params.afterDocId) return true;
          return false;
        })
        .sort((a, b) => {
          const ta = Number(a.data[params.cursorField] ?? 0);
          const tb = Number(b.data[params.cursorField] ?? 0);
          if (ta !== tb) return ta - tb;
          return a.id.localeCompare(b.id);
        });

      const slice = filtered.slice(0, params.pageSize);
      return {
        docs: slice,
        hasMore: filtered.length > params.pageSize,
      };
    },
  };
}

async function clearTenantData(tenantId: string) {
  await Promise.all([
    localDb.medicines.where("tenantId").equals(tenantId).delete(),
    localDb.batches.where("tenantId").equals(tenantId).delete(),
    localDb.customers.where("tenantId").equals(tenantId).delete(),
    localDb.sales.where("tenantId").equals(tenantId).delete(),
    localDb.table("paymentLedger").where("tenantId").equals(tenantId).delete(),
    localDb.syncQueue.where("tenantId").equals(tenantId).delete(),
    localDb.syncCheckpoints.where("tenantId").equals(tenantId).delete(),
    localDb.syncConflicts.where("tenantId").equals(tenantId).delete(),
  ]);
}

beforeEach(async () => {
  await clearTenantData(TENANT_A);
  await clearTenantData(TENANT_B);
  setServiceAccess({ userId: "owner-1", tenantId: TENANT_A, role: "owner" });
});

afterEach(async () => {
  clearServiceAccess();
  await clearTenantData(TENANT_A);
  await clearTenantData(TENANT_B);
});

describe("Inbound multi-device cloud synchronization", () => {
  it("replicates cloud records into local Dexie without writing back to outbound syncQueue", async () => {
    const adapter = createMemoryAdapter({
      medicines: [
        {
          id: "med-cloud-1",
          data: {
            id: "med-cloud-1",
            tenantId: TENANT_A,
            name: "Paracetamol 500mg",
            status: "active",
            createdAt: 1000,
            updatedAt: 2000,
          },
        },
      ],
    });

    const result = await pullInboundChanges(TENANT_A, {
      adapter,
      collections: ["medicines"],
      now: () => 5000,
    });

    expect(result.inserted).toBe(1);
    expect(result.updated).toBe(0);
    expect(result.conflictsCreated).toBe(0);

    const localMed = await localDb.medicines.get("med-cloud-1");
    expect(localMed?.name).toBe("Paracetamol 500mg");

    // Critical echo-prevention invariant: inbound docs must NEVER enqueue outbound sync work.
    const outboundCount = await localDb.syncQueue
      .where("tenantId")
      .equals(TENANT_A)
      .count();
    expect(outboundCount).toBe(0);

    const checkpoints = await getSyncCheckpoints(TENANT_A);
    expect(checkpoints).toHaveLength(1);
    expect(checkpoints[0].lastSyncedUpdatedAt).toBe(2000);
  });

  it("handles duplicate/replayed cloud pages idempotently without duplicating records", async () => {
    const adapter = createMemoryAdapter({
      medicines: [
        {
          id: "med-dup-1",
          data: {
            id: "med-dup-1",
            tenantId: TENANT_A,
            name: "Cetirizine 10mg",
            status: "active",
            createdAt: 1000,
            updatedAt: 2000,
          },
        },
      ],
    });

    await pullInboundChanges(TENANT_A, { adapter, collections: ["medicines"] });
    const replay = await pullInboundChanges(TENANT_A, {
      adapter,
      collections: ["medicines"],
    });

    expect(replay.inserted).toBe(0);
    expect(replay.conflictsCreated).toBe(0);
    const total = await localDb.medicines.where("tenantId").equals(TENANT_A).count();
    expect(total).toBe(1);
  });

  it("rejects cross-tenant inbound documents and records a tenant_mismatch conflict", async () => {
    const adapter = createMemoryAdapter({
      medicines: [
        {
          id: "med-wrong-tenant",
          data: {
            id: "med-wrong-tenant",
            tenantId: TENANT_B,
            name: "Leaked Drug",
            status: "active",
            createdAt: 1000,
            updatedAt: 2000,
          },
        },
      ],
    });

    const result = await pullInboundChanges(TENANT_A, {
      adapter,
      collections: ["medicines"],
    });

    expect(result.inserted).toBe(0);
    expect(result.rejected).toBe(1);
    expect(result.conflictsCreated).toBe(1);
    expect(await localDb.medicines.get("med-wrong-tenant")).toBeUndefined();

    const conflicts = await listOpenSyncConflicts(TENANT_A);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].reason).toBe("tenant_mismatch");

    // Cross-tenant conflicts can never accept cloud data.
    await expect(
      resolveSyncConflict(TENANT_A, conflicts[0].id, "accept_cloud"),
    ).rejects.toThrow();
  });

  it("never overwrites a locally modified record that has a pending outbound syncQueue entry", async () => {
    await localDb.medicines.put({
      id: "med-pending-1",
      tenantId: TENANT_A,
      name: "Local Unsynced Name",
      schedule: "OTC",
      gstRate: 5,
      status: "active",
      createdAt: 1000,
      updatedAt: 1500,
    });
    await localDb.syncQueue.put({
      id: "q-pending-1",
      operationId: "op-pending-1",
      tenantId: TENANT_A,
      entity: "medicine",
      recordId: "med-pending-1",
      operation: "update",
      payload: { id: "med-pending-1", tenantId: TENANT_A, name: "Local Unsynced Name" },
      attempts: 0,
      status: "pending",
      createdAt: 1500,
      updatedAt: 1500,
      schemaVersion: 1,
    });

    const adapter = createMemoryAdapter({
      medicines: [
        {
          id: "med-pending-1",
          data: {
            id: "med-pending-1",
            tenantId: TENANT_A,
            name: "Remote Cloud Name",
            schedule: "OTC",
            gstRate: 5,
            status: "active",
            createdAt: 1000,
            updatedAt: 9000,
          },
        },
      ],
    });

    const result = await pullInboundChanges(TENANT_A, {
      adapter,
      collections: ["medicines"],
    });

    expect(result.updated).toBe(0);
    expect(result.conflictsCreated).toBe(1);
    expect((await localDb.medicines.get("med-pending-1"))?.name).toBe(
      "Local Unsynced Name",
    );

    const conflicts = await listOpenSyncConflicts(TENANT_A);
    expect(conflicts[0].reason).toBe("pending_local_edit");
  });

  it("never silently applies last-write-wins to divergent batch stock quantities", async () => {
    await localDb.batches.put({
      id: "batch-div-1",
      tenantId: TENANT_A,
      medicineId: "med-1",
      batchNumber: "B-1",
      expiryMonth: 12,
      expiryYear: 2028,
      mrpPaise: 10000,
      purchasePaise: 6000,
      quantity: 10,
      createdAt: 1000,
      updatedAt: 1000,
    });

    const adapter = createMemoryAdapter({
      batches: [
        {
          id: "batch-div-1",
          data: {
            id: "batch-div-1",
            tenantId: TENANT_A,
            medicineId: "med-1",
            batchNumber: "B-1",
            expiryMonth: 12,
            expiryYear: 2028,
            mrpPaise: 10000,
            purchasePaise: 6000,
            quantity: 7,
            createdAt: 1000,
            updatedAt: 9000,
          },
        },
      ],
    });

    const result = await pullInboundChanges(TENANT_A, {
      adapter,
      collections: ["batches"],
    });

    expect(result.updated).toBe(0);
    expect(result.conflictsCreated).toBe(1);
    expect((await localDb.batches.get("batch-div-1"))?.quantity).toBe(10);

    const conflicts = await listOpenSyncConflicts(TENANT_A);
    expect(conflicts[0].reason).toBe("stock_or_balance_divergence");

    // Pharmacist/cashier cannot accept_cloud on stock divergence; owner/manager can.
    setServiceAccess({ userId: "pharm-1", tenantId: TENANT_A, role: "pharmacist" });
    await expect(
      resolveSyncConflict(TENANT_A, conflicts[0].id, "accept_cloud"),
    ).rejects.toThrow(/owner or manager/i);

    setServiceAccess({ userId: "owner-1", tenantId: TENANT_A, role: "owner" });
    const resolved = await resolveSyncConflict(TENANT_A, conflicts[0].id, "accept_cloud");
    expect(resolved.status).toBe("resolved");
    expect((await localDb.batches.get("batch-div-1"))?.quantity).toBe(7);
  });

  it("flags immutable sales mismatches as conflicts instead of overwriting", async () => {
    await localDb.sales.put({
      id: "sale-imm-1",
      tenantId: TENANT_A,
      invoiceNumber: "INV-100",
      saleDate: 1000,
      subtotalPaise: 5000,
      discountPaise: 0,
      taxablePaise: 5000,
      gstPaise: 250,
      totalPaise: 5250,
      paymentMethod: "cash",
      status: "completed",
      createdAt: 1000,
      createdBy: "owner-1",
    });

    const adapter = createMemoryAdapter({
      sales: [
        {
          id: "sale-imm-1",
          data: {
            id: "sale-imm-1",
            tenantId: TENANT_A,
            invoiceNumber: "INV-100",
            saleDate: 1000,
            subtotalPaise: 5000,
            discountPaise: 0,
            taxablePaise: 5000,
            gstPaise: 250,
            totalPaise: 9999,
            paymentMethod: "cash",
            status: "completed",
            createdAt: 2000,
            createdBy: "owner-1",
          },
        },
      ],
    });

    const result = await pullInboundChanges(TENANT_A, {
      adapter,
      collections: ["sales"],
    });
    expect(result.conflictsCreated).toBe(1);
    expect((await localDb.sales.get("sale-imm-1"))?.totalPaise).toBe(5250);
    const conflicts = await listOpenSyncConflicts(TENANT_A);
    expect(conflicts[0].reason).toBe("immutable_mismatch");
  });

  it("updates mutable master data when remote is strictly newer and no local edit is queued", async () => {
    await localDb.medicines.put({
      id: "med-upd-1",
      tenantId: TENANT_A,
      name: "Old Name",
      schedule: "OTC",
      gstRate: 5,
      status: "active",
      createdAt: 1000,
      updatedAt: 2000,
    });

    const adapter = createMemoryAdapter({
      medicines: [
        {
          id: "med-upd-1",
          data: {
            id: "med-upd-1",
            tenantId: TENANT_A,
            name: "Updated Name",
            schedule: "OTC",
            gstRate: 5,
            status: "active",
            createdAt: 1000,
            updatedAt: 3000,
          },
        },
      ],
    });

    const result = await pullInboundChanges(TENANT_A, {
      adapter,
      collections: ["medicines"],
    });
    expect(result.updated).toBe(1);
    expect((await localDb.medicines.get("med-upd-1"))?.name).toBe("Updated Name");
  });

  it("enforces role-based collection filtering and cashier customer-only ledger scoping", async () => {
    expect(getReadableCollectionsForRole("super_admin")).toHaveLength(0);
    expect(getReadableCollectionsForRole("staff").map((s) => s.collection)).toEqual([
      "medicines",
      "batches",
    ]);

    setServiceAccess({ userId: "cashier-1", tenantId: TENANT_A, role: "cashier" });
    const adapter = createMemoryAdapter({
      paymentLedger: [
        {
          id: "led-cust-1",
          data: {
            id: "led-cust-1",
            tenantId: TENANT_A,
            partyType: "customer",
            amountPaise: 5000,
            createdAt: 2000,
          },
        },
        {
          id: "led-supp-1",
          data: {
            id: "led-supp-1",
            tenantId: TENANT_A,
            partyType: "supplier",
            amountPaise: 9000,
            createdAt: 2100,
          },
        },
      ],
    });

    const result = await pullInboundChanges(TENANT_A, {
      adapter,
      collections: ["paymentLedger"],
    });

    expect(adapter.calls[0]).toEqual({
      collectionName: "paymentLedger",
      customerOnly: true,
    });
    expect(result.inserted).toBe(1);
    expect(await localDb.table("paymentLedger").get("led-cust-1")).toBeDefined();
    expect(await localDb.table("paymentLedger").get("led-supp-1")).toBeUndefined();
  });

  it("stops cleanly when shouldContinue returns false", async () => {
    const adapter = createMemoryAdapter({
      medicines: [
        {
          id: "med-stop-1",
          data: {
            id: "med-stop-1",
            tenantId: TENANT_A,
            name: "Should Not Pull",
            createdAt: 1000,
            updatedAt: 2000,
          },
        },
      ],
    });

    const result = await pullInboundChanges(TENANT_A, {
      adapter,
      collections: ["medicines"],
      shouldContinue: () => false,
    });

    expect(result.stoppedEarly).toBe(true);
    expect(result.fetched).toBe(0);
  });

  it("stops mid-page without advancing checkpoint past unprocessed records", async () => {
    const adapter = createMemoryAdapter({
      medicines: [
        {
          id: "med-mid-1",
          data: {
            id: "med-mid-1",
            tenantId: TENANT_A,
            name: "First Doc",
            status: "active",
            createdAt: 1000,
            updatedAt: 2000,
          },
        },
        {
          id: "med-mid-2",
          data: {
            id: "med-mid-2",
            tenantId: TENANT_A,
            name: "Second Doc Unprocessed",
            status: "active",
            createdAt: 1000,
            updatedAt: 5000,
          },
        },
      ],
    });

    // Allow collection check (1), page check (2), doc 1 (3), then abort before doc 2 (4).
    let checks = 0;
    const result = await pullInboundChanges(TENANT_A, {
      adapter,
      collections: ["medicines"],
      shouldContinue: () => {
        checks += 1;
        return checks <= 3;
      },
    });

    expect(result.stoppedEarly).toBe(true);
    expect(result.fetched).toBe(1);
    expect(result.inserted).toBe(1);
    expect(await localDb.medicines.get("med-mid-1")).toBeDefined();
    expect(await localDb.medicines.get("med-mid-2")).toBeUndefined();

    const checkpoints = await getSyncCheckpoints(TENANT_A);
    expect(checkpoints).toHaveLength(1);
    expect(checkpoints[0].lastSyncedUpdatedAt).toBe(2000);
    expect(checkpoints[0].lastDocumentId).toBe("med-mid-1");
  });

  it("protects a local edit queued while fetchPage() is in flight from being overwritten", async () => {
    await localDb.medicines.put({
      id: "med-race-1",
      tenantId: TENANT_A,
      name: "Initial Local",
      schedule: "OTC",
      gstRate: 5,
      status: "active",
      createdAt: 1000,
      updatedAt: 1500,
    });

    const adapter: InboundCloudAdapter = {
      async fetchPage() {
        // Simulate a user saving a local edit while the cloud page fetch is in flight.
        await localDb.medicines.put({
          id: "med-race-1",
          tenantId: TENANT_A,
          name: "Concurrent Local Edit",
          schedule: "OTC",
          gstRate: 5,
          status: "active",
          createdAt: 1000,
          updatedAt: 1800,
        });
        await localDb.syncQueue.put({
          id: "q-race-1",
          operationId: "op-race-1",
          tenantId: TENANT_A,
          entity: "medicine",
          recordId: "med-race-1",
          operation: "update",
          payload: {
            id: "med-race-1",
            tenantId: TENANT_A,
            name: "Concurrent Local Edit",
          },
          attempts: 0,
          status: "pending",
          createdAt: 1800,
          updatedAt: 1800,
          schemaVersion: 1,
        });

        return {
          docs: [
            {
              id: "med-race-1",
              data: {
                id: "med-race-1",
                tenantId: TENANT_A,
                name: "Stale Remote Overwrite Attempt",
                schedule: "OTC",
                gstRate: 5,
                status: "active",
                createdAt: 1000,
                updatedAt: 9999,
              },
            },
          ],
          hasMore: false,
        };
      },
    };

    const result = await pullInboundChanges(TENANT_A, {
      adapter,
      collections: ["medicines"],
    });

    expect(result.updated).toBe(0);
    expect(result.conflictsCreated).toBe(1);
    expect((await localDb.medicines.get("med-race-1"))?.name).toBe(
      "Concurrent Local Edit",
    );
    const conflicts = await listOpenSyncConflicts(TENANT_A);
    expect(conflicts[0]?.reason).toBe("pending_local_edit");
  });
});

