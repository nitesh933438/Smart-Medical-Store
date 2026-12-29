import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../src/database/local/returnsDatabase";
import "fake-indexeddb/auto";

import { localDb } from "../src/database/local/db";
import {
  clearServiceAccess,
  setServiceAccess,
} from "../src/database/local/serviceAccess";
import { clearAllVolatileRestrictedRecoveries, recoveryDb } from "../src/database/local/restrictedRecoveryStore";
import { addMedicine } from "../src/database/local/medicineService";
import { addBatch } from "../src/database/local/inventoryService";
import {
  addDrugLicence,
  computeEffectiveLicenceStatus,
  updateDrugLicence,
  verifyDrugLicencePharmacist,
} from "../src/database/local/drugLicenceService";
import { getReceivablesAgeingReport } from "../src/database/local/financialReportsService";
import { addCustomer } from "../src/database/local/customerService";
import { addPrescription } from "../src/database/local/prescriptionService";
import {
  createRestrictedSaleOnline,
  createSale,
  RestrictedSaleError,
} from "../src/database/local/salesService";
import { createSalesReturn } from "../src/database/local/salesReturnService";
import {
  formatIstDateKey,
  getIstDayBoundsMs,
  istDateKeyToNoonMs,
  tryIstDateKeyToNoonMs,
} from "../src/utils/format";
import { getIndianFinancialYear, isValidIsoDateKey } from "../src/utils/gst";
import { getIstDateParts, isBatchExpired, selectFefoBatches } from "../src/database/local/complianceService";
import {
  BACKUP_DB_VERSION,
  BACKUP_FORMAT,
  BACKUP_TABLES,
  computeBackupChecksum,
  createStoreBackup,
  restoreStoreBackup,
  restoreStoreBackupFromJson,
  validateAndPreviewStoreBackup,
  type BackupRecord,
  type BackupTableName,
  type StoreBackup,
} from "../src/database/local/backupService";
import { syncPendingOperations } from "../src/database/cloud/syncEngine";
import type { CloudSyncAdapter } from "../src/database/cloud/syncAdapter";

const TENANT_A = "tenant-d3-alpha";
const TENANT_B = "tenant-d3-beta";
const OWNER_A = "owner-d3-alpha";
const OWNER_B = "owner-d3-beta";
const PHARM_A = "pharm-d3-alpha";

function createInMemoryCloudAdapter(): {
  docs: Map<string, Record<string, unknown>>;
  adapter: CloudSyncAdapter;
} {
  const docs = new Map<string, Record<string, unknown>>();
  const adapter: CloudSyncAdapter = {
    async createDocumentIfAbsent(path, data) {
      if (!docs.has(path)) {
        docs.set(path, { ...data });
      }
      return { status: "created" };
    },
    async updateDocumentSafe(path, data, _hash, localUpdatedAt) {
      const existing = docs.get(path);
      const remoteUpdatedAt =
        existing && typeof existing.updatedAt === "number" ? existing.updatedAt : 0;
      if (remoteUpdatedAt > localUpdatedAt) {
        return { status: "conflict", reason: "Remote newer" };
      }
      docs.set(path, { ...existing, ...data });
      return { status: "updated" };
    },
    async deleteDocument(path) {
      docs.delete(path);
    },
  };
  return { docs, adapter };
}

function makeEmptyTablesData(
  overrides: Partial<Record<BackupTableName, BackupRecord[]>> = {},
): Record<BackupTableName, BackupRecord[]> {
  const out = {} as Record<BackupTableName, BackupRecord[]>;
  for (const table of BACKUP_TABLES) {
    out[table] = overrides[table] ?? [];
  }
  return out;
}

describe("DEFECT 3, IST multi-timezone boundaries, and Backup/Restore regression suite", () => {
  beforeEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await localDb.open();
    await recoveryDb.open();
    await Promise.all([
      ...localDb.tables.map((t) => t.clear()),
      recoveryDb.pendingRestrictedRecoveries.clear(),
    ]);
    clearAllVolatileRestrictedRecoveries();
    clearServiceAccess();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    clearAllVolatileRestrictedRecoveries();
    clearServiceAccess();
  });

  it("DEFECT 3: rejects backdated offline OTC and online restricted sales against expired batches while preserving historical dates for valid batches", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // Stock batches in Nov 2026 before their 12/2026 and 01/2027 expiries
    vi.setSystemTime(new Date("2026-11-15T10:00:00.000Z"));

    setServiceAccess({ userId: PHARM_A, tenantId: TENANT_A, role: "pharmacist" });

    // OTC medicine + batch (12/2026 -> will be expired by Feb 2027)
    const otcMed = await addMedicine({
      tenantId: TENANT_A,
      name: "Paracetamol 500 OTC",
      schedule: "OTC",
      prescriptionRequired: false,
      gstRateBps: 500,
    });
    await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: otcMed.id,
        batchNumber: "EXP-2026-12",
        expiryMonth: 12,
        expiryYear: 2026,
        mrpPaise: 5000,
        purchasePaise: 3000,
        quantity: 25,
      },
      PHARM_A,
    );

    // Schedule H medicine + active licence + prescription + batch (01/2027 -> expired by Feb 2027)
    setServiceAccess({ userId: OWNER_A, tenantId: TENANT_A, role: "owner" });
    const lic = await addDrugLicence({
      tenantId: TENANT_A,
      licenceNumber: "DL-DEF3-001",
      category: "form_20",
      issuingAuthority: "State Drug Controller",
      state: "Bihar",
      issueDate: "2025-01-01",
      validUntil: "2030-12-31",
      pharmacistName: "Test Pharmacist",
      pharmacistRegNo: "REG-DEF3-1",
      authorizedDispenserIds: [PHARM_A],
      createdBy: OWNER_A,
    });
    await verifyDrugLicencePharmacist(
      TENANT_A,
      lic.id,
      "manually_verified",
      "Verified for test",
      OWNER_A,
      { pharmacistUserId: PHARM_A, authorizedDispenserIds: [PHARM_A] },
    );
    setServiceAccess({ userId: PHARM_A, tenantId: TENANT_A, role: "pharmacist" });

    const rxMed = await addMedicine({
      tenantId: TENANT_A,
      name: "Amoxicillin 500 H",
      schedule: "H",
      prescriptionRequired: true,
      gstRateBps: 500,
    });
    await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: rxMed.id,
        batchNumber: "RX-EXP-2027-01",
        expiryMonth: 1,
        expiryYear: 2027,
        mrpPaise: 10000,
        purchasePaise: 6000,
        quantity: 10,
      },
      PHARM_A,
    );
    const rx = await addPrescription({
      tenantId: TENANT_A,
      referenceNumber: "RX-DEF3-1",
      patientName: "Patient A",
      doctorName: "Dr. Rao",
      prescriptionDate: "2027-01-10",
      validUntil: "2027-03-31",
      items: [{ medicineId: rxMed.id, medicineName: rxMed.name, prescribedQuantity: 5 }],
      createdBy: PHARM_A,
    });

    // Advance system clock to 2027-02-10 IST so both batches are now EXPIRED
    vi.setSystemTime(new Date("2027-02-10T10:00:00.000Z"));

    // Backdated offline sale dated 2026-12-15 (when batch wasn't expired yet) must STILL be rejected!
    await expect(
      createSale({
        tenantId: TENANT_A,
        invoiceNumber: "INV-BACK-EXP",
        saleDate: istDateKeyToNoonMs("2026-12-15"),
        items: [{ medicineId: otcMed.id, quantity: 2, unitPricePaise: 5000 }],
        paymentMethod: "cash",
        paidPaise: 10000,
        createdBy: PHARM_A,
      }),
    ).rejects.toThrow(/Insufficient unexpired/i);

    const cloudCommitSpy = vi.fn(async () => ({ status: "committed" as const, saleId: "s" }));
    await expect(
      createRestrictedSaleOnline(
        {
          tenantId: TENANT_A,
          invoiceNumber: "INV-BACK-RX-EXP",
          saleDate: istDateKeyToNoonMs("2027-01-15"),
          prescriptionId: rx.id,
          items: [{ medicineId: rxMed.id, quantity: 1, unitPricePaise: 10000 }],
          paymentMethod: "cash",
          paidPaise: 10000,
          createdBy: PHARM_A,
        },
        {
          isOnline: true,
          ensurePrerequisites: async () => ({
            status: "ready",
            syncedNow: false,
            checkedAt: Date.now(),
          }),
          commitToCloud: cloudCommitSpy,
        },
      ),
    ).rejects.toThrow(/Insufficient unexpired/i);
    expect(cloudCommitSpy).not.toHaveBeenCalled();

    // Now add a VALID unexpired batch (12/2029) and perform a legitimate backdated OTC sale (FY 2025-26)
    await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: otcMed.id,
        batchNumber: "VALID-2029-12",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 5000,
        purchasePaise: 3000,
        quantity: 10,
      },
      PHARM_A,
    );

    const historicalMs = istDateKeyToNoonMs("2026-03-20"); // FY 2025-26
    const backdatedValid = await createSale({
      tenantId: TENANT_A,
      invoiceNumber: "INV-BACK-VALID",
      saleDate: historicalMs,
      items: [{ medicineId: otcMed.id, quantity: 2, unitPricePaise: 5000 }],
      paymentMethod: "cash",
      paidPaise: 10000,
      createdBy: PHARM_A,
    });
    expect(backdatedValid.saleDate).toBe(historicalMs);
    expect(backdatedValid.financialYear).toBe("2025-26");

    // Future IST saleDate (tomorrow in IST) must be rejected
    await expect(
      createSale({
        tenantId: TENANT_A,
        invoiceNumber: "INV-FUTURE-DATE",
        saleDate: istDateKeyToNoonMs("2027-02-11"),
        items: [{ medicineId: otcMed.id, quantity: 1, unitPricePaise: 5000 }],
        paymentMethod: "cash",
        paidPaise: 5000,
        createdBy: PHARM_A,
      }),
    ).rejects.toThrow(/future|valid/i);
  });

  it("DEFECT 3: enforces IST expiry-month cutoff (23:59:59 IST sellable vs 00:00:01 IST expired) and offline-to-online sync", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    setServiceAccess({ userId: OWNER_A, tenantId: TENANT_A, role: "owner" });

    const med = await addMedicine({
      tenantId: TENANT_A,
      name: "Cough Syrup OTC",
      schedule: "OTC",
      prescriptionRequired: false,
      gstRateBps: 500,
    });
    const batch = await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: med.id,
        batchNumber: "DEC26-EDGE",
        expiryMonth: 12,
        expiryYear: 2026,
        mrpPaise: 10000,
        purchasePaise: 6000,
        quantity: 10,
      },
      OWNER_A,
    );

    // 2026-12-31 23:59:59.000 IST === 2026-12-31T18:29:59.000Z
    vi.setSystemTime(new Date("2026-12-31T18:29:59.000Z"));
    expect(isBatchExpired(batch, Date.now())).toBe(false);
    expect(selectFefoBatches([batch], 1, Date.now()).totalAvailable).toBe(10);

    // Complete an offline OTC sale right before midnight IST
    const offlineSale = await createSale({
      tenantId: TENANT_A,
      invoiceNumber: "INV-DEC31-OFF",
      saleDate: Date.now(),
      items: [{ medicineId: med.id, quantity: 2, unitPricePaise: 10000 }],
      paymentMethod: "cash",
      paidPaise: 20000,
      createdBy: OWNER_A,
    });
    expect(offlineSale.cloudAuthStatus).toBe("local_unrestricted");

    // 2 seconds later: 2027-01-01 00:00:01.000 IST === 2026-12-31T18:30:01.000Z -> EXPIRED!
    vi.setSystemTime(new Date("2026-12-31T18:30:01.000Z"));
    expect(isBatchExpired(batch, Date.now())).toBe(true);
    expect(selectFefoBatches([batch], 1, Date.now()).totalAvailable).toBe(0);

    await expect(
      createSale({
        tenantId: TENANT_A,
        invoiceNumber: "INV-JAN01-EXP",
        saleDate: istDateKeyToNoonMs("2026-12-30"), // Even backdated to Dec 30
        items: [{ medicineId: med.id, quantity: 1, unitPricePaise: 10000 }],
        paymentMethod: "cash",
        paidPaise: 10000,
        createdBy: OWNER_A,
      }),
    ).rejects.toThrow(/Insufficient unexpired/i);

    // Offline restricted dispensing stays blocked
    const rxMed = await addMedicine({
      tenantId: TENANT_A,
      name: "Schedule H Tablet",
      schedule: "H",
      prescriptionRequired: true,
    });
    await expect(
      createRestrictedSaleOnline(
        {
          tenantId: TENANT_A,
          invoiceNumber: "INV-RX-OFFLINE",
          saleDate: Date.now(),
          items: [{ medicineId: rxMed.id, quantity: 1, unitPricePaise: 5000 }],
          paymentMethod: "cash",
          paidPaise: 5000,
          createdBy: OWNER_A,
        },
        { isOnline: false },
      ),
    ).rejects.toThrowError(RestrictedSaleError);

    // Reconnect: syncPendingOperations uploads queued OTC sale, items, batch decrement, stock movement, & journal cleanly
    const { docs, adapter } = createInMemoryCloudAdapter();
    const syncRes = await syncPendingOperations(TENANT_A, { adapter });
    expect(syncRes.conflicts).toBe(0);
    expect(syncRes.failed).toBe(0);
    expect(syncRes.synced).toBeGreaterThanOrEqual(4);
    expect(docs.has(`tenants/${TENANT_A}/sales/${offlineSale.id}`)).toBe(true);
  });

  it("IST date helpers handle Dec 31/Jan 1, Mar 31/Apr 1 FY cutoff, and leap years consistently across runtime TZ", async () => {
    // 2026-12-31T20:00:00.000Z is 2027-01-01 01:30:00 IST
    const dec31UtcLate = Date.parse("2026-12-31T20:00:00.000Z");
    expect(formatIstDateKey(dec31UtcLate)).toBe("2027-01-01");
    expect(getIstDateParts(dec31UtcLate)).toEqual({ year: 2027, month: 1, day: 1 });
    expect(getIndianFinancialYear(dec31UtcLate)).toBe("2026-27");

    // 2026-03-31T20:00:00.000Z is 2026-04-01 01:30:00 IST (New Financial Year 2026-27)
    const mar31UtcLate = Date.parse("2026-03-31T20:00:00.000Z");
    expect(formatIstDateKey(mar31UtcLate)).toBe("2026-04-01");
    expect(getIndianFinancialYear(mar31UtcLate)).toBe("2026-27");
    expect(getIndianFinancialYear("2026-03-31")).toBe("2025-26");
    expect(getIndianFinancialYear("2026-04-01")).toBe("2026-27");

    // Leap year Feb 29 handling
    const leapLate = Date.parse("2024-02-28T20:00:00.000Z"); // 2024-02-29 01:30 IST
    expect(formatIstDateKey(leapLate)).toBe("2024-02-29");
    expect(isValidIsoDateKey("2024-02-29")).toBe(true);
    expect(isValidIsoDateKey("2028-02-29")).toBe(true);
    expect(isValidIsoDateKey("2025-02-29")).toBe(false);
    expect(tryIstDateKeyToNoonMs("2024-02-29")).not.toBeNull();
    expect(tryIstDateKeyToNoonMs("2025-02-29")).toBeNull();

    // IST day bounds exact 24h width centered on +05:30
    const bounds = getIstDayBoundsMs(leapLate);
    expect(bounds.dateKey).toBe("2024-02-29");
    expect(bounds.endMs - bounds.startMs).toBe(86_400_000);
    expect(new Date(bounds.startMs).toISOString()).toBe("2024-02-28T18:30:00.000Z");

    // Verify salesReturnService validates leap-year returnDate & rejects invalid non-leap returnDate
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2024-03-01T08:00:00.000Z"));
    setServiceAccess({ userId: OWNER_A, tenantId: TENANT_A, role: "owner" });
    const med = await addMedicine({
      tenantId: TENANT_A,
      name: "Return Test Tablet",
      schedule: "OTC",
      prescriptionRequired: false,
      gstRateBps: 500,
    });
    await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: med.id,
        batchNumber: "RET-24",
        expiryMonth: 12,
        expiryYear: 2026,
        mrpPaise: 5000,
        purchasePaise: 3000,
        quantity: 10,
      },
      OWNER_A,
    );
    const sale = await createSale({
      tenantId: TENANT_A,
      invoiceNumber: "INV-LEAP-SALE",
      saleDate: istDateKeyToNoonMs("2024-02-29"),
      items: [{ medicineId: med.id, quantity: 3, unitPricePaise: 5000 }],
      paymentMethod: "cash",
      paidPaise: 15000,
      createdBy: OWNER_A,
    });
    await expect(
      createSalesReturn({
        tenantId: TENANT_A,
        returnNumber: "CN-BAD-LEAP",
        saleId: sale.id,
        returnDate: "2025-02-29",
        reason: "Invalid date",
        refundMethod: "cash",
        refundedPaise: 5000,
        items: [{ saleItemId: sale.items[0].id, quantity: 1 }],
        createdBy: OWNER_A,
      }),
    ).rejects.toThrow(/valid calendar date/i);

    const validReturn = await createSalesReturn({
      tenantId: TENANT_A,
      returnNumber: "CN-LEAP-29",
      saleId: sale.id,
      returnDate: "2024-02-29",
      reason: "Customer return",
      refundMethod: "cash",
      refundedPaise: 5000,
      items: [{ saleItemId: sale.items[0].id, quantity: 1 }],
      createdBy: OWNER_A,
    });
    expect(sale.financialYear).toBe("2023-24");
    expect(validReturn.returnDate).toBe("2024-02-29");
    expect(validReturn.totalReturnPaise).toBe(5250);
  });

  it("Backup regression: transaction failure mid-restore rolls back cleanly and preserves pre-restore data", async () => {
    setServiceAccess({ userId: OWNER_A, tenantId: TENANT_A, role: "owner" });

    const originalMed = await addMedicine({
      tenantId: TENANT_A,
      name: "Original Medicine Keep",
      schedule: "OTC",
      prescriptionRequired: false,
    });
    await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: originalMed.id,
        batchNumber: "ORIG-B1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 1000,
        purchasePaise: 600,
        quantity: 12,
      },
      OWNER_A,
    );

    const targetBackup = await createStoreBackup(TENANT_A);
    const medCountBefore = await localDb.medicines.where("tenantId").equals(TENANT_A).count();
    const auditCountBefore = await localDb.auditLogs.where("tenantId").equals(TENANT_A).count();

    // Inject a mid-restore failure via Dexie's creating hook on batches (after delete + medicines write inside the tx)
    const failOnBatchCreate = () => {
      throw new Error("Simulated IndexedDB QuotaExceededError mid-restore");
    };
    localDb.batches.hook("creating", failOnBatchCreate);
    try {
      await expect(
        restoreStoreBackup(TENANT_A, targetBackup, { allowReplaceHistory: true }),
      ).rejects.toThrow(/QuotaExceededError mid-restore/);
    } finally {
      localDb.batches.hook("creating").unsubscribe(failOnBatchCreate);
    }

    // Complete rollback: all pre-restore records for Tenant A remain intact
    const medsAfter = await localDb.medicines.where("tenantId").equals(TENANT_A).toArray();
    const batchesAfter = await localDb.batches.where("tenantId").equals(TENANT_A).toArray();
    const auditsAfter = await localDb.auditLogs.where("tenantId").equals(TENANT_A).count();

    expect(medsAfter).toHaveLength(medCountBefore);
    expect(medsAfter[0].id).toBe(originalMed.id);
    expect(batchesAfter).toHaveLength(1);
    expect(batchesAfter[0].quantity).toBe(12);
    expect(auditsAfter).toBe(auditCountBefore);
  });

  it("Backup regression: Tenant A restore leaves Tenant B completely untouched across tables", async () => {
    // Seed Tenant B data
    setServiceAccess({ userId: OWNER_B, tenantId: TENANT_B, role: "owner" });
    const medB = await addMedicine({
      tenantId: TENANT_B,
      name: "Tenant B Only Medicine",
      schedule: "OTC",
      prescriptionRequired: false,
    });
    const batchB = await addBatch(
      {
        tenantId: TENANT_B,
        medicineId: medB.id,
        batchNumber: "TB-1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 2000,
        purchasePaise: 1200,
        quantity: 30,
      },
      OWNER_B,
    );

    // Seed Tenant A backup, then modify Tenant A and restore Tenant A
    setServiceAccess({ userId: OWNER_A, tenantId: TENANT_A, role: "owner" });
    await addMedicine({
      tenantId: TENANT_A,
      name: "Tenant A Snapshotted",
      schedule: "OTC",
      prescriptionRequired: false,
    });
    const backupA = await createStoreBackup(TENANT_A);

    await addMedicine({
      tenantId: TENANT_A,
      name: "Tenant A Later Addition",
      schedule: "OTC",
      prescriptionRequired: false,
    });

    await restoreStoreBackup(TENANT_A, backupA, { allowReplaceHistory: true });

    // Tenant A was restored to backupA's medicines (1 medicine), while Tenant B was untouched
    const medsA = await localDb.medicines.where("tenantId").equals(TENANT_A).toArray();
    const medsB = await localDb.medicines.where("tenantId").equals(TENANT_B).toArray();
    const batchesB = await localDb.batches.where("tenantId").equals(TENANT_B).toArray();
    expect(medsA).toHaveLength(1);
    expect(medsA[0].name).toBe("Tenant A Snapshotted");
    expect(medsB).toHaveLength(1);
    expect(medsB[0].id).toBe(medB.id);
    expect(batchesB).toHaveLength(1);
    expect(batchesB[0].id).toBe(batchB.id);
    expect(batchesB[0].quantity).toBe(30);
  });

  it("Backup regression: enforces allowUnverifiedLegacyRestore for genuine v1-v4 backups and validates v16/schema-v5 integrity", async () => {
    setServiceAccess({ userId: OWNER_A, tenantId: TENANT_A, role: "owner" });
    expect(BACKUP_DB_VERSION).toBe(16);

    // Genuine legacy v1, v2, v3, v4 backups without SHA-256 checksum
    for (const legacyVer of [1, 2, 3, 4] as const) {
      const legacyJson = JSON.stringify({
        format: BACKUP_FORMAT,
        schemaVersion: legacyVer,
        tenantId: TENANT_A,
        exportedAt: "2025-05-01T10:00:00.000Z",
        data: {
          medicines: [
            {
              id: `med-leg-v${legacyVer}`,
              tenantId: TENANT_A,
              name: `Legacy v${legacyVer} Med`,
              schedule: "OTC",
              prescriptionRequired: false,
              status: "active",
              createdAt: 1700000000000,
              updatedAt: 1700000000000,
            },
          ],
          batches: [],
          stockMovements: [],
          purchases: [],
          purchaseItems: [],
          suppliers: [],
          customers: [],
          sales: [],
          saleItems: [],
          expenses: [],
          auditLogs: [],
          syncQueue: [],
          ...(legacyVer >= 2
            ? {
                salesReturns: [],
                salesReturnItems: [],
                purchaseReturns: [],
                purchaseReturnItems: [],
                paymentLedger: [],
              }
            : {}),
          ...(legacyVer >= 3 ? { paymentAllocations: [] } : {}),
          ...(legacyVer >= 4
            ? {
                drugLicences: [],
                prescriptions: [],
                restrictedRegister: [],
                gstNotes: [],
              }
            : {}),
        },
      });

      const preview = await validateAndPreviewStoreBackup(legacyJson, TENANT_A);
      expect(preview.checksumStatus).toBe("missing_legacy");

      // Blocked when allowUnverifiedLegacyRestore is omitted or false
      await expect(
        restoreStoreBackupFromJson(TENANT_A, legacyJson, {
          allowReplaceHistory: true,
          allowUnverifiedLegacyRestore: false,
        }),
      ).rejects.toThrow(/allowUnverifiedLegacyRestore|unverified legacy restore/i);

      // Succeeds when explicitly confirmed
      await restoreStoreBackupFromJson(TENANT_A, legacyJson, {
        allowReplaceHistory: true,
        allowUnverifiedLegacyRestore: true,
      });
      const restoredMed = await localDb.medicines.get(`med-leg-v${legacyVer}`);
      expect(restoredMed?.name).toBe(`Legacy v${legacyVer} Med`);
    }

    // Current v16 / schema v5 signed backup: preserves integrity counts, drops stale syncQueue, rejects tampering
    const dataV16 = makeEmptyTablesData({
      medicines: [
        {
          id: "med-v16-1",
          tenantId: TENANT_A,
          name: "Current V16 Medicine",
          schedule: "OTC",
          prescriptionRequired: false,
          status: "active",
          createdAt: 1700000000000,
          updatedAt: 1700000000000,
        },
      ],
      syncQueue: [
        {
          id: "stale-sync-1",
          tenantId: TENANT_A,
          operationId: "op-stale-1",
          entity: "medicine",
          recordId: "med-v16-1",
          operation: "create",
          status: "pending",
          createdAt: 1700000000000,
        },
      ],
    });
    const counts = Object.fromEntries(
      BACKUP_TABLES.map((t) => [t, dataV16[t].length]),
    ) as Record<BackupTableName, number>;
    const totalRecords = Object.values(counts).reduce((a, b) => a + b, 0);
    const exportedAt = new Date().toISOString();
    const sha256Checksum = await computeBackupChecksum({
      format: BACKUP_FORMAT,
      schemaVersion: 5,
      dbVersion: BACKUP_DB_VERSION,
      tenantId: TENANT_A,
      exportedAt,
      recordCounts: counts,
      data: dataV16,
    });
    const v16Backup: StoreBackup = {
      format: BACKUP_FORMAT,
      schemaVersion: 5,
      dbVersion: BACKUP_DB_VERSION,
      tenantId: TENANT_A,
      exportedAt,
      source: "local_indexeddb",
      manifest: {
        format: BACKUP_FORMAT,
        schemaVersion: 5,
        dbVersion: BACKUP_DB_VERSION,
        tenantId: TENANT_A,
        exportedAt,
        source: "local_indexeddb",
        recordCounts: counts,
        totalRecords,
        sha256Checksum,
      },
      data: dataV16,
    };

    const previewV16 = await validateAndPreviewStoreBackup(
      JSON.stringify(v16Backup),
      TENANT_A,
    );
    expect(previewV16.checksumStatus).toBe("verified");
    expect(previewV16.incomingCounts.medicines).toBe(1);
    expect(previewV16.incomingCounts.syncQueue).toBe(1);

    await restoreStoreBackup(TENANT_A, v16Backup, { allowReplaceHistory: true });
    expect((await localDb.medicines.get("med-v16-1"))?.name).toBe("Current V16 Medicine");
    expect(await localDb.syncQueue.where("tenantId").equals(TENANT_A).count()).toBe(0);

    // Tampered checksum rejected
    const tampered: StoreBackup = {
      ...v16Backup,
      data: {
        ...dataV16,
        medicines: [{ ...dataV16.medicines[0], name: "Tampered Name" }],
      },
    };
    await expect(
      restoreStoreBackup(TENANT_A, tampered, { allowReplaceHistory: true }),
    ).rejects.toThrow(/checksum mismatch/i);
  });

  it("HIGH-03 & MED-03: evaluates licence expiry in IST, ages opening balances in IST, and blocks duplicate licence numbers on update", async () => {
    // Valid until 2026-12-31 stays valid at 23:59:59 IST (18:29:59Z) and expires at 00:00:00 IST on 2027-01-01 (18:30:00Z)
    expect(
      computeEffectiveLicenceStatus(
        { status: "active", validUntil: "2026-12-31" },
        Date.UTC(2026, 11, 31, 18, 29, 59, 999),
      ),
    ).toBe("expiring_soon");
    expect(
      computeEffectiveLicenceStatus(
        { status: "active", validUntil: "2026-12-31" },
        Date.UTC(2026, 11, 31, 18, 30, 0, 0),
      ),
    ).toBe("expired");

    setServiceAccess({ userId: OWNER_A, tenantId: TENANT_A, role: "owner" });

    // Customer with opening balance on 2026-03-01 IST -> aged 30 days as of 2026-03-31 IST regardless of host TZ
    const openingCustomer = await addCustomer({
      tenantId: TENANT_A,
      name: "IST Opening Patient",
      phone: "9999900099",
      openingBalancePaise: 5000,
      createdBy: OWNER_A,
    });
    const openingLedgerRow = await localDb
      .table("paymentLedger")
      .where("tenantId")
      .equals(TENANT_A)
      .filter(
        (row: { partyId: string; entryType: string }) =>
          row.partyId === openingCustomer.id &&
          row.entryType === "customer_opening_balance",
      )
      .first();
    expect(openingLedgerRow).toBeDefined();
    await localDb.table("paymentLedger").update(openingLedgerRow.id, {
      transactionDate: "2026-03-01",
    });
    const ageing = await getReceivablesAgeingReport({
      tenantId: TENANT_A,
      asOfDate: "2026-03-31",
    });
    expect(ageing.rows).toHaveLength(1);
    expect(ageing.rows[0].ageDays).toBe(30);
    expect(ageing.rows[0].bucket).toBe("0_30");

    // MED-03: duplicate licence number within tenant blocked on update
    const lic1 = await addDrugLicence({
      tenantId: TENANT_A,
      licenceNumber: "DL-UNIQ-001",
      category: "form_20",
      issuingAuthority: "State Drug Controller",
      state: "Bihar",
      issueDate: "2025-01-01",
      validUntil: "2030-12-31",
      createdBy: OWNER_A,
    });
    const lic2 = await addDrugLicence({
      tenantId: TENANT_A,
      licenceNumber: "DL-UNIQ-002",
      category: "form_21",
      issuingAuthority: "State Drug Controller",
      state: "Bihar",
      issueDate: "2025-01-01",
      validUntil: "2030-12-31",
      createdBy: OWNER_A,
    });

    await expect(
      updateDrugLicence(TENANT_A, lic2.id, {
        licenceNumber: " dl-uniq-001 ",
        updatedBy: OWNER_A,
      }),
    ).rejects.toThrow(/already exists/i);

    // Updating self with same licence number succeeds
    const selfUpdated = await updateDrugLicence(TENANT_A, lic1.id, {
      licenceNumber: "DL-UNIQ-001",
      notes: "Confirmed unchanged licence",
      updatedBy: OWNER_A,
    });
    expect(selfUpdated.licenceNumber).toBe("DL-UNIQ-001");
  });
});
