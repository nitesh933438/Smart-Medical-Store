import { beforeEach, describe, expect, it, vi } from "vitest";
import "../src/database/local/returnsDatabase";
import { localDb } from "../src/database/local/db";
import {
  clearServiceAccess,
  setServiceAccess,
} from "../src/database/local/serviceAccess";
import {
  buildGstNoteNumberKey,
  buildRule46NoteNumber,
  calculateLineGst,
  calculateSection170RoundOff,
  computeGstinCheckChar,
  getCreditNoteDeadlineIso,
  getIndianFinancialYear,
  parseRupeesToPaise,
  resolveSupplyType,
  validateGstin,
  validateHsnCode,
  validateRule46InvoiceNumber,
  validateSupplierInvoiceNumber,
} from "../src/utils/gst";
import {
  buildExpensesReportCsv,
  buildPurchasesReportCsv,
  buildSalesReportCsv,
} from "../src/app/reportsCsv";
import {
  buildEan13BarRects,
  computeEan13CheckDigit,
  createUsbScannerTracker,
  generateInternalEan13,
  isValidEan13,
} from "../src/utils/barcode";
import {
  addDrugLicence,
  computeEffectiveLicenceStatus,
  getDrugLicenceAlerts,
  updateDrugLicence,
  verifyDrugLicencePharmacist,
} from "../src/database/local/drugLicenceService";
import {
  addPrescription,
  getPrescriptionDispensingUsage,
} from "../src/database/local/prescriptionService";
import {
  addMedicine,
  updateMedicine,
} from "../src/database/local/medicineService";
import {
  addBatch,
  getFefoBatches,
  getInventorySummary,
} from "../src/database/local/inventoryService";
import { addSupplier } from "../src/database/local/supplierService";
import { addCustomer } from "../src/database/local/customerService";
import { createPurchase } from "../src/database/local/purchaseService";
import { createPurchaseReturn } from "../src/database/local/purchaseReturnService";
import {
  createRestrictedSaleOnline,
  createSale,
  createStableSaleIds,
  listPendingRestrictedRecoveries,
  persistCommittedRestrictedSaleLocally,
  reconcileCommittedRestrictedSaleBundle,
  recoverPendingRestrictedSaleLocally,
  RestrictedSaleError,
  verifyCommittedRestrictedSaleLocally,
  type CreateSaleInput,
} from "../src/database/local/salesService";
import {
  clearAllVolatileRestrictedRecoveries,
  getPendingRecoveryTerminalState,
  getPendingRestrictedRecoveries,
  getPendingRestrictedRecoveryById,
  getVolatileRestrictedRecoveries,
  hasBlockingPendingRecoveryForSignOut,
  recoveryDb,
} from "../src/database/local/restrictedRecoveryStore";
import {
  ensureRestrictedSaleCloudPrerequisites,
  RESTRICTED_PREREQUISITE_ENTITIES,
} from "../src/database/cloud/restrictedDispensing";
import { syncPendingOperations } from "../src/database/cloud/syncEngine";
import type { CloudSyncAdapter } from "../src/database/cloud/syncAdapter";
import { createSalesReturn } from "../src/database/local/salesReturnService";
import {
  aggregateGstReport,
  buildRestrictedRegisterCsv,
  createGstNote,
  formatIstDateKey,
  getDaysToBatchExpiry,
  getExpiryAndRecallAlerts,
  getGstNotes,
  getGstSummaryReport,
  getIstDateParts,
  getRestrictedRegister,
  isBatchExpired,
  lookupByBarcode,
  selectFefoBatches,
  updateBatchComplianceStatus,
} from "../src/database/local/complianceService";
import {
  computeBackupChecksum,
  createStoreBackup,
  parseStoreBackup,
  restoreStoreBackup,
  type StoreBackup,
} from "../src/database/local/backupService";

const TENANT_A = "store-alpha";
const TENANT_B = "store-beta";
const OWNER_A = "uid-owner-a";
const MANAGER_A = "uid-manager-a";
const OWNER_B = "uid-owner-b";
const PHARMACIST_A = "uid-pharmacist-a";
const PHARMACIST_B = "uid-pharmacist-b";
const CASHIER_A = "uid-cashier-a";
const STAFF_A = "uid-staff-a";

async function clearAll() {
  await localDb.open();
  await recoveryDb.open();
  await Promise.all([
    ...localDb.tables.map((t) => t.clear()),
    recoveryDb.pendingRestrictedRecoveries.clear(),
  ]);
  clearAllVolatileRestrictedRecoveries();
}

function asRole(
  userId: string,
  tenantId: string,
  role: "owner" | "manager" | "pharmacist" | "cashier" | "accountant" | "staff",
) {
  setServiceAccess({ userId, tenantId, role });
}

beforeEach(async () => {
  vi.restoreAllMocks();
  await clearAll();
  clearServiceAccess();
});

function createSerializedCloudCommitDouble(maxQtyByRxMed?: Map<string, number>) {
  const committedSales = new Map<string, { invoiceNumber: string; totalPaise: number }>();
  const dispensedByRxMed = new Map<string, number>();

  return {
    committedSales,
    dispensedByRxMed,
    commitToCloud: async (payload: Parameters<NonNullable<Parameters<typeof createRestrictedSaleOnline>[1]>["commitToCloud"]>[0]) => {
      const existing = committedSales.get(payload.sale.id);
      if (existing) {
        return { status: "already_committed" as const, saleId: payload.sale.id };
      }
      for (const item of payload.saleItems) {
        const key = `${payload.prescriptionId}__${item.medicineId}`;
        const prev = dispensedByRxMed.get(key) ?? 0;
        const cap = maxQtyByRxMed?.get(key);
        if (cap !== undefined && prev + item.quantity > cap) {
          throw new Error(`Cloud prescription limit exceeded for ${item.medicineId}.`);
        }
      }
      for (const item of payload.saleItems) {
        const key = `${payload.prescriptionId}__${item.medicineId}`;
        dispensedByRxMed.set(key, (dispensedByRxMed.get(key) ?? 0) + item.quantity);
      }
      committedSales.set(payload.sale.id, {
        invoiceNumber: payload.sale.invoiceNumber,
        totalPaise: payload.sale.totalPaise,
      });
      return { status: "committed" as const, saleId: payload.sale.id };
    },
  };
}

async function createRestrictedSaleTest(
  input: CreateSaleInput,
  cloudDouble = createSerializedCloudCommitDouble(),
) {
  const result = await createRestrictedSaleOnline(input, {
    isOnline: true,
    commitToCloud: cloudDouble.commitToCloud,
  });
  return result.sale;
}

describe("GST validation, math, rounding, and FY helpers", () => {
  it("validates GSTIN mod-36 check digit and rejects invalid format/state/checksum", () => {
    const prefix14 = "27ABCDE1234F1Z";
    const valid = `${prefix14}${computeGstinCheckChar(prefix14)}`;
    const result = validateGstin(valid);
    expect(result.valid).toBe(true);
    expect(result.stateCode).toBe("27");
    expect(result.stateName).toBe("Maharashtra");
    expect(result.pan).toBe("ABCDE1234F");

    // Wrong checksum
    const badCheck = `${prefix14}${valid[14] === "0" ? "1" : "0"}`;
    expect(validateGstin(badCheck).valid).toBe(false);
    // Invalid state code 99
    expect(validateGstin(`99ABCDE1234F1Z${computeGstinCheckChar("99ABCDE1234F1Z")}`).valid).toBe(false);
    // Bad format
    expect(validateGstin("INVALID123").valid).toBe(false);
  });

  it("validates HSN codes (4/6/8 digits) and Rule 46(b) invoice numbers", () => {
    expect(validateHsnCode("3004").valid).toBe(true);
    expect(validateHsnCode("300490").valid).toBe(true);
    expect(validateHsnCode("30049099").valid).toBe(true);
    expect(validateHsnCode("300").valid).toBe(false);
    expect(validateHsnCode("3004AB").valid).toBe(false);
    expect(validateHsnCode("3004", { minDigits: 6 }).valid).toBe(false);

    expect(validateRule46InvoiceNumber("INV/2627/00001").valid).toBe(true);
    expect(validateRule46InvoiceNumber("TOO-LONG-INVOICE-NUMBER-123").valid).toBe(false);
    expect(validateRule46InvoiceNumber("INV#1").valid).toBe(false);
    expect(buildRule46NoteNumber("CN", "2026-27", 7)).toBe("CN/2627/00007");
    expect(buildRule46NoteNumber("DN", "2026-27", 12345).length).toBeLessThanOrEqual(16);
  });

  it("calculates exclusive, inclusive, intra-state odd-paisa split, inter-state IGST, and Section 170 rounding", () => {
    // 5% exclusive intra-state on ₹100.00 (10000 paise)
    const ex = calculateLineGst({
      quantity: 1,
      unitPricePaise: 10000,
      gstRateBps: 500,
      inclusive: false,
      supplyType: "intra_state",
    });
    expect(ex.taxableValuePaise).toBe(10000);
    expect(ex.totalTaxPaise).toBe(500);
    expect(ex.cgstPaise).toBe(250);
    expect(ex.sgstPaise).toBe(250);
    expect(ex.igstPaise).toBe(0);
    expect(ex.lineTotalPaise).toBe(10500);

    // 5% inclusive MRP ₹105.00 (10500 paise) -> taxable ₹100.00, tax ₹5.00
    const inc = calculateLineGst({
      quantity: 1,
      unitPricePaise: 10500,
      gstRateBps: 500,
      inclusive: true,
      supplyType: "intra_state",
    });
    expect(inc.taxableValuePaise).toBe(10000);
    expect(inc.totalTaxPaise).toBe(500);
    expect(inc.lineTotalPaise).toBe(10500);

    // Odd paisa split invariant: cgst + sgst === totalTaxPaise
    const odd = calculateLineGst({
      quantity: 1,
      unitPricePaise: 333,
      gstRateBps: 500,
      inclusive: false,
      supplyType: "intra_state",
    });
    expect(odd.cgstPaise + odd.sgstPaise).toBe(odd.totalTaxPaise);
    expect(odd.totalTaxPaise).toBe(17);
    expect(odd.cgstPaise).toBe(8);
    expect(odd.sgstPaise).toBe(9);

    // Inter-state 18%
    const inter = calculateLineGst({
      quantity: 2,
      unitPricePaise: 5000,
      gstRateBps: 1800,
      inclusive: false,
      supplyType: "inter_state",
    });
    expect(inter.cgstPaise).toBe(0);
    expect(inter.sgstPaise).toBe(0);
    expect(inter.igstPaise).toBe(1800);
    expect(inter.lineTotalPaise).toBe(11800);

    // 0% exempt life-saving drug
    const zero = calculateLineGst({
      quantity: 1,
      unitPricePaise: 10000,
      gstRateBps: 0,
      inclusive: true,
      supplyType: "intra_state",
    });
    expect(zero.totalTaxPaise).toBe(0);
    expect(zero.taxableValuePaise).toBe(10000);

    // Section 170 round-off at 50 paise boundary
    expect(calculateSection170RoundOff(1049)).toEqual({
      roundedTotalPaise: 1000,
      roundOffPaise: -49,
    });
    expect(calculateSection170RoundOff(1050)).toEqual({
      roundedTotalPaise: 1100,
      roundOffPaise: 50,
    });

    // Financial Year & supply type resolution
    expect(getIndianFinancialYear("2026-03-31")).toBe("2025-26");
    expect(getIndianFinancialYear("2026-04-01")).toBe("2026-27");
    expect(resolveSupplyType("Bihar", "Bihar")).toBe("intra_state");
    expect(resolveSupplyType("Bihar", "Maharashtra")).toBe("inter_state");
    expect(resolveSupplyType("Bihar", "Bihar", "10ABCDE1234F1Z5", "27ABCDE1234F1Z5")).toBe("inter_state");
  });
});

describe("Barcode generation, validation, SVG encoding & USB burst detection", () => {
  it("generates valid deterministic GS1-200 EAN-13 codes and encodes bar rects", () => {
    const code = generateInternalEan13("med-paracetamol-650");
    expect(code.startsWith("200")).toBe(true);
    expect(code.length).toBe(13);
    expect(isValidEan13(code)).toBe(true);
    expect(generateInternalEan13("med-paracetamol-650")).toBe(code);
    expect(computeEan13CheckDigit(code.slice(0, 12))).toBe(code[12]);
    expect(isValidEan13(`${code.slice(0, 12)}${code[12] === "0" ? "1" : "0"}`)).toBe(false);

    const rects = buildEan13BarRects(code);
    expect(rects.length).toBeGreaterThan(20);
  });

  it("detects rapid USB HID scanner bursts terminated by Enter", () => {
    const scanned: string[] = [];
    const tracker = createUsbScannerTracker((val) => scanned.push(val), {
      maxGapMs: 45,
      minLength: 4,
    });
    const code = "8901234567890";
    let t = 1000;
    for (const ch of code) {
      tracker.handleKeyDown(ch, t);
      t += 15;
    }
    expect(tracker.handleKeyDown("Enter", t + 10)).toBe(true);
    expect(scanned).toEqual([code]);
  });
});

describe("Drug licences, Rule 65 prescriptions, Schedule H/H1/X controls & FEFO", () => {
  it("tracks drug licences, expiry & Rule 63 retention alerts, and enforces RBAC", async () => {
    asRole(OWNER_A, TENANT_A, "owner");
    const lic = await addDrugLicence({
      tenantId: TENANT_A,
      licenceNumber: "BR-PAT-20-991",
      category: "form_20",
      issuingAuthority: "State Drug Controller",
      state: "Bihar",
      issueDate: "2024-01-01",
      retentionFeeDueDate: "2026-12-30",
      createdBy: OWNER_A,
    });
    expect(computeEffectiveLicenceStatus(lic, Date.parse("2026-12-01"))).toBe("expiring_soon");
    expect(computeEffectiveLicenceStatus(lic, Date.parse("2027-01-10"))).toBe("expired");

    const alerts = await getDrugLicenceAlerts(TENANT_A, Date.parse("2026-12-01"));
    expect(alerts).toHaveLength(1);

    const updated = await updateDrugLicence(TENANT_A, lic.id, {
      status: "renewal_pending",
      updatedBy: OWNER_A,
    });
    expect(updated.status).toBe("renewal_pending");

    asRole(CASHIER_A, TENANT_A, "cashier");
    await expect(
      addDrugLicence({
        tenantId: TENANT_A,
        licenceNumber: "DENY-1",
        category: "form_20",
        issuingAuthority: "SDC",
        state: "Bihar",
        issueDate: "2026-01-01",
        createdBy: CASHIER_A,
      }),
    ).rejects.toThrow(/permission|owner or manager/i);
  });

  it("enforces FEFO ordering and blocks expired & recalled batches", async () => {
    asRole(OWNER_A, TENANT_A, "owner");
    const med = await addMedicine({
      tenantId: TENANT_A,
      name: "Cefixime 200",
      schedule: "H1",
      hsnCode: "300490",
      gstRateBps: 500,
      gstInclusive: true,
      barcode: generateInternalEan13("cefixime-200"),
      status: "active",
    });
    expect(med.prescriptionRequired).toBe(true);

    // Seed a historically expired batch directly (addBatch rightly blocks past expiry years).
    const expiredBatch = {
      id: "batch-expired-seed",
      tenantId: TENANT_A,
      medicineId: med.id,
      batchNumber: "EXP-1",
      expiryMonth: 1,
      expiryYear: 2025,
      mrpPaise: 10500,
      purchasePaise: 7000,
      quantity: 20,
      status: "active" as const,
      createdAt: Date.parse("2024-01-01"),
      updatedAt: Date.parse("2024-01-01"),
    };
    await localDb.batches.add(expiredBatch);
    const soonBatch = await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: med.id,
        batchNumber: "FEFO-EARLY",
        expiryMonth: 3,
        expiryYear: 2027,
        mrpPaise: 10500,
        purchasePaise: 7000,
        quantity: 3,
      },
      OWNER_A,
    );
    const laterBatch = await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: med.id,
        batchNumber: "FEFO-LATER",
        expiryMonth: 12,
        expiryYear: 2028,
        mrpPaise: 10500,
        purchasePaise: 7000,
        quantity: 10,
      },
      OWNER_A,
    );

    const refNow = Date.parse("2026-12-25");
    const selected = selectFefoBatches([expiredBatch, laterBatch, soonBatch], 5, refNow);
    expect(selected.totalAvailable).toBe(13);
    expect(selected.allocations.map((a) => [a.batch.batchNumber, a.quantity])).toEqual([
      ["FEFO-EARLY", 3],
      ["FEFO-LATER", 2],
    ]);

    // Recall soonBatch -> blocked from FEFO and lookup
    await updateBatchComplianceStatus(TENANT_A, soonBatch.id, "recalled", "Quality hold", OWNER_A);
    const alerts = await getExpiryAndRecallAlerts(TENANT_A, { nowMs: refNow });
    expect(alerts.some((a) => a.batchId === soonBatch.id && a.severity === "recalled")).toBe(true);
    expect(alerts.some((a) => a.batchId === expiredBatch.id && a.severity === "expired")).toBe(true);

    const looked = await lookupByBarcode(TENANT_A, med.barcode!, refNow);
    expect(looked?.availableUnexpiredQty).toBe(10);
    expect(looked?.eligibleBatches.map((b) => b.batchNumber)).toEqual(["FEFO-LATER"]);
  });

  it("enforces Schedule H1/X pharmacist RBAC, licence verification, prescription & duplicate-copy checks, and writes immutable register rows", async () => {
    asRole(OWNER_A, TENANT_A, "owner");
    const retailLic = await addDrugLicence({
      tenantId: TENANT_A,
      licenceNumber: "BR-PAT-20-500",
      category: "form_20",
      licenceType: "retail",
      issuingAuthority: "State Drug Controller",
      state: "Bihar",
      issueDate: "2024-01-01",
      retentionFeeDueDate: "2029-01-01",
      pharmacistName: "Dr. Anita Pharm",
      pharmacistRegNo: "BR-PC-12345",
      pharmacistQualification: "B.Pharm",
      pharmacistUserId: PHARMACIST_A,
      createdBy: OWNER_A,
    });
    expect(retailLic.pharmacistVerificationStatus).toBe("unverified");

    asRole(PHARMACIST_A, TENANT_A, "pharmacist");
    const h1Med = await addMedicine({
      tenantId: TENANT_A,
      name: "Azithromycin 500",
      schedule: "H1",
      hsnCode: "300420",
      gstRateBps: 500,
      gstInclusive: true,
      status: "active",
    });
    const xMed = await addMedicine({
      tenantId: TENANT_A,
      name: "Alprazolam Test",
      schedule: "X",
      hsnCode: "300490",
      gstRateBps: 500,
      gstInclusive: true,
      status: "active",
    });
    await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: h1Med.id,
        batchNumber: "AZ-1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 10500,
        purchasePaise: 7000,
        quantity: 20,
      },
      PHARMACIST_A,
    );
    await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: xMed.id,
        batchNumber: "AX-1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 5250,
        purchasePaise: 3000,
        quantity: 10,
      },
      PHARMACIST_A,
    );

    const hMed = await addMedicine({
      tenantId: TENANT_A,
      name: "Cefixime 200",
      schedule: "H",
      hsnCode: "300420",
      gstRateBps: 500,
      gstInclusive: true,
      status: "active",
    });
    await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: hMed.id,
        batchNumber: "CF-1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 10500,
        purchasePaise: 7000,
        quantity: 20,
      },
      PHARMACIST_A,
    );

    const rxSingle = await addPrescription({
      tenantId: TENANT_A,
      referenceNumber: "RX-H1-01",
      prescriptionDate: "2026-12-20",
      doctorName: "Dr. Mehta",
      patientName: "Ravi Kumar",
      items: [
        { medicineId: hMed.id, medicineName: hMed.name, prescribedQuantity: 2 },
        { medicineId: h1Med.id, medicineName: h1Med.name, prescribedQuantity: 2 },
        { medicineId: xMed.id, medicineName: xMed.name, prescribedQuantity: 2 },
      ],
      isDuplicateRetained: false,
      createdBy: PHARMACIST_A,
    });

    // Cashier blocked from dispensing Schedule H, H1, and X (aligned with firestore.rules)
    asRole(CASHIER_A, TENANT_A, "cashier");
    await expect(
      createSale({
        tenantId: TENANT_A,
        invoiceNumber: "INV-C-DENY-H",
        saleDate: Date.parse("2026-12-25"),
        prescriptionId: rxSingle.id,
        items: [{ medicineId: hMed.id, quantity: 1, unitPricePaise: 10500 }],
        paymentMethod: "cash",
        paidPaise: 10500,
        createdBy: CASHIER_A,
      }),
    ).rejects.toThrow(/restricted|pharmacist/i);
    await expect(
      createSale({
        tenantId: TENANT_A,
        invoiceNumber: "INV-C-DENY",
        saleDate: Date.parse("2026-12-25"),
        prescriptionId: rxSingle.id,
        items: [{ medicineId: h1Med.id, quantity: 1, unitPricePaise: 10500 }],
        paymentMethod: "cash",
        paidPaise: 10500,
        createdBy: CASHIER_A,
      }),
    ).rejects.toThrow(/restricted|pharmacist/i);
    await expect(
      createSale({
        tenantId: TENANT_A,
        invoiceNumber: "INV-C-DENY-X",
        saleDate: Date.parse("2026-12-25"),
        prescriptionId: rxSingle.id,
        items: [{ medicineId: xMed.id, quantity: 1, unitPricePaise: 5250 }],
        paymentMethod: "cash",
        paidPaise: 5250,
        createdBy: CASHIER_A,
      }),
    ).rejects.toThrow(/restricted|pharmacist/i);

    // Pharmacist blocked while licence pharmacist verification is still unverified
    asRole(PHARMACIST_A, TENANT_A, "pharmacist");
    await expect(
      createSale({
        tenantId: TENANT_A,
        invoiceNumber: "INV-UNVER",
        saleDate: Date.parse("2026-12-25"),
        prescriptionId: rxSingle.id,
        items: [{ medicineId: h1Med.id, quantity: 1, unitPricePaise: 10500 }],
        paymentMethod: "cash",
        paidPaise: 10500,
        createdBy: PHARMACIST_A,
      }),
    ).rejects.toThrow(/verif|licence/i);

    // Owner manually verifies pharmacist credentials
    asRole(OWNER_A, TENANT_A, "owner");
    const verifiedLic = await verifyDrugLicencePharmacist(
      TENANT_A,
      retailLic.id,
      "manually_verified",
      "Checked original B.Pharm and State Pharmacy Council certificate copy.",
      OWNER_A,
    );
    expect(verifiedLic.pharmacistVerificationStatus).toBe("manually_verified");
    expect(verifiedLic.pharmacistVerifiedBy).toBe(OWNER_A);

    // Pharmacist blocked if prescription omitted
    asRole(PHARMACIST_A, TENANT_A, "pharmacist");
    await expect(
      createSale({
        tenantId: TENANT_A,
        invoiceNumber: "INV-NORX",
        saleDate: Date.parse("2026-12-25"),
        items: [{ medicineId: h1Med.id, quantity: 1, unitPricePaise: 10500 }],
        paymentMethod: "cash",
        paidPaise: 10500,
        createdBy: PHARMACIST_A,
      }),
    ).rejects.toThrow(/prescription/i);

    // Schedule X blocked if Form 20F licence missing or duplicate copy flag false
    await expect(
      createSale({
        tenantId: TENANT_A,
        invoiceNumber: "INV-X-NODUP",
        saleDate: Date.parse("2026-12-25"),
        prescriptionId: rxSingle.id,
        items: [{ medicineId: xMed.id, quantity: 1, unitPricePaise: 5250 }],
        paymentMethod: "cash",
        paidPaise: 5250,
        createdBy: PHARMACIST_A,
      }),
    ).rejects.toThrow(/20F|duplicate|schedule x/i);

    // Valid Schedule H1 dispensing via online atomic commit creates exact inclusive GST breakdown + 3-year register entry
    const sale = await createRestrictedSaleTest({
      tenantId: TENANT_A,
      invoiceNumber: "INV/2627/0001",
      saleDate: Date.parse("2026-12-25"),
      prescriptionId: rxSingle.id,
      items: [
        {
          medicineId: h1Med.id,
          quantity: 1,
          unitPricePaise: 10500,
          gstRateBps: 500,
          gstInclusive: true,
          hsnCode: "300420",
        },
      ],
      paymentMethod: "cash",
      paidPaise: 10500,
      createdBy: PHARMACIST_A,
    });
    expect(sale.totalPaise).toBe(10500);
    expect(sale.cloudAuthStatus).toBe("cloud_verified");
    expect(sale.items[0].lineTotalPaise).toBe(10500);
    expect(sale.items[0].taxableValuePaise).toBe(10000);
    expect(sale.items[0].taxPaise).toBe(500);
    expect(sale.subtotalPaise - sale.discountPaise + sale.taxPaise).toBe(sale.totalPaise);
    expect(sale.taxPaise).toBe(500);
    expect(sale.cgstPaise).toBe(250);
    expect(sale.sgstPaise).toBe(250);
    expect(sale.roundOffPaise).toBe(0);

    const register = await getRestrictedRegister(TENANT_A, "H1");
    expect(register).toHaveLength(1);
    expect(register[0].retentionYears).toBe(3);
    expect(register[0].retentionUntilDate).toBe("2029-12-25");
    expect(register[0].dispensedByPharmacistRegNo).toBe("BR-PC-12345");
    const e2eCsv = buildRestrictedRegisterCsv(register);
    expect(e2eCsv).toContain("Azithromycin 500");
    expect(e2eCsv).toContain(",BR-PC-12345,2029-12-25");

    // Staff cannot view restricted register
    asRole(STAFF_A, TENANT_A, "staff");
    await expect(getRestrictedRegister(TENANT_A)).rejects.toThrow(/permission/i);
  });
});

describe("GST reports, credit/debit notes, tenant isolation & backup v4 compatibility", () => {
  it("aggregates sales, purchases, and CN/DN notes by FY and preserves backups across tenants", async () => {
    asRole(OWNER_A, TENANT_A, "owner");
    const supplier = await addSupplier({
      tenantId: TENANT_A,
      name: "Metro Dist",
      phone: "9999988888",
      openingBalancePaise: 0,
      createdBy: OWNER_A,
    });
    const med = await addMedicine({
      tenantId: TENANT_A,
      name: "Dolo 650",
      schedule: "OTC",
      hsnCode: "3004",
      gstRateBps: 500,
      gstInclusive: false,
      status: "active",
    });

    const purchase = await createPurchase({
      tenantId: TENANT_A,
      supplierId: supplier.id,
      invoiceNumber: "PUR/2627/0001",
      purchaseDate: Date.parse("2026-06-10"),
      supplyType: "intra_state",
      items: [
        {
          medicineId: med.id,
          batchNumber: "DL-1",
          expiryMonth: 12,
          expiryYear: 2029,
          quantity: 10,
          purchasePricePaise: 1000,
          mrpPaise: 2000,
          gstRateBps: 500,
          gstInclusive: false,
          hsnCode: "3004",
        },
      ],
      paidPaise: 10500,
      createdBy: OWNER_A,
    });
    expect(purchase.taxPaise).toBe(500);

    const sale = await createSale({
      tenantId: TENANT_A,
      invoiceNumber: "INV/2627/0001",
      saleDate: Date.parse("2026-06-15"),
      supplyType: "intra_state",
      items: [
        {
          medicineId: med.id,
          quantity: 5,
          unitPricePaise: 2000,
          gstRateBps: 500,
          gstInclusive: false,
          hsnCode: "3004",
        },
      ],
      paymentMethod: "upi",
      paidPaise: 10500,
      createdBy: OWNER_A,
    });
    expect(sale.taxPaise).toBe(500);

    const cn = await createGstNote({
      tenantId: TENANT_A,
      noteType: "credit_note",
      noteDate: "2026-06-20",
      referenceType: "sale",
      referenceId: sale.id,
      referenceInvoiceNumber: sale.invoiceNumber,
      partyType: "customer",
      partyName: "Walk-in",
      supplyType: "intra_state",
      taxableValuePaise: 2000,
      cgstPaise: 50,
      sgstPaise: 50,
      igstPaise: 0,
      reason: "Partial return",
      createdBy: OWNER_A,
    });
    expect(cn.noteNumber).toBe("CN/2627/00001");

    const report = await getGstSummaryReport(TENANT_A, { financialYear: "2026-27" });
    expect(report.outputTaxPaise).toBe(500);
    expect(report.inputTaxPaise).toBe(500);
    expect(report.creditNoteTaxPaise).toBe(100);
    expect(report.netPayableTaxPaise).toBe(-100);
    expect(report.bySalesHsn[0].hsnCode).toBe("3004");

    // Cross-tenant isolation on GST notes
    asRole("uid-owner-b", TENANT_B, "owner");
    await expect(getGstNotes(TENANT_A)).rejects.toThrow(/another store/i);

    // Pure aggregator empty FY check
    const emptyFy = aggregateGstReport([sale], [purchase], [cn], { financialYear: "2024-25" });
    expect(emptyFy.salesCount).toBe(0);

    // Backup v5 round-trip includes compliance tables & rejects cross-tenant restore
    asRole(OWNER_A, TENANT_A, "owner");
    const backup = await createStoreBackup(TENANT_A);
    expect(backup.schemaVersion).toBe(5);
    expect(backup.data.gstNotes).toHaveLength(1);
    expect(() => parseStoreBackup(JSON.stringify(backup), TENANT_B)).toThrow(/another store/i);
    await clearAll();
    const parsed = parseStoreBackup(JSON.stringify(backup), TENANT_A);
    await restoreStoreBackup(TENANT_A, parsed);
    const restoredNotes = await getGstNotes(TENANT_A);
    expect(restoredNotes).toHaveLength(1);
  });
});

describe("Phase 3 remediation regression tests", () => {
  it("never double-counts GST-inclusive MRP across invoice, HSN report, multi-batch splits, and partial/full returns", async () => {
    asRole(OWNER_A, TENANT_A, "owner");
    const med = await addMedicine({
      tenantId: TENANT_A,
      name: "Pantoprazole 40",
      schedule: "OTC",
      hsnCode: "300490",
      gstRateBps: 500,
      gstInclusive: true,
      status: "active",
    });

    await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: med.id,
        batchNumber: "PT-1",
        expiryMonth: 6,
        expiryYear: 2027,
        mrpPaise: 10500,
        purchasePaise: 7000,
        quantity: 2,
      },
      OWNER_A,
    );
    await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: med.id,
        batchNumber: "PT-2",
        expiryMonth: 12,
        expiryYear: 2028,
        mrpPaise: 10500,
        purchasePaise: 7000,
        quantity: 5,
      },
      OWNER_A,
    );

    // 1) ₹105 inclusive @ 5% with taxPaise: 0 (auto-GST must still run!)
    const single = await createSale({
      tenantId: TENANT_A,
      invoiceNumber: "INV/2627/101",
      saleDate: Date.parse("2026-07-01"),
      supplyType: "intra_state",
      items: [
        {
          medicineId: med.id,
          quantity: 1,
          unitPricePaise: 10500,
          taxPaise: 0,
          gstRateBps: 500,
          gstInclusive: true,
          hsnCode: "300490",
        },
      ],
      paymentMethod: "cash",
      paidPaise: 10500,
      createdBy: OWNER_A,
    });
    expect(single.totalPaise).toBe(10500);
    expect(single.items[0].lineTotalPaise).toBe(10500);
    expect(single.items[0].taxableValuePaise).toBe(10000);
    expect(single.items[0].taxPaise).toBe(500);
    expect(single.items[0].taxableValuePaise! + single.items[0].taxPaise!).toBe(10500);

    // HSN gross value must equal ₹105 (not ₹110!)
    const report = await getGstSummaryReport(TENANT_A, { financialYear: "2026-27" });
    expect(report.bySalesHsn[0].totalPaise).toBe(10500);
    expect(report.bySalesHsn[0].taxableValuePaise).toBe(10000);
    expect(report.bySalesHsn[0].totalTaxPaise).toBe(500);

    // Full return refund must equal ₹105 (not ₹110!)
    const ret = await createSalesReturn({
      tenantId: TENANT_A,
      saleId: single.id,
      returnDate: "2026-07-02",
      items: [{ saleItemId: single.items[0].id, quantity: 1, restockable: true }],
      refundMethod: "cash",
      reason: "Customer returned unopened pack",
      createdBy: OWNER_A,
    });
    expect(ret.totalReturnPaise).toBe(10500);

    // 2) Multi-qty + odd discount + multi-batch FEFO split invariant
    const splitSale = await createSale({
      tenantId: TENANT_A,
      invoiceNumber: "INV/2627/102",
      saleDate: Date.parse("2026-07-03"),
      supplyType: "intra_state",
      items: [
        {
          medicineId: med.id,
          quantity: 3,
          unitPricePaise: 333,
          discountPaise: 10,
          gstRateBps: 500,
          gstInclusive: true,
          hsnCode: "300490",
        },
      ],
      paymentMethod: "upi",
      paidPaise: 989,
      createdBy: OWNER_A,
    });
    expect(splitSale.items.length).toBe(2);
    const sumField = (fn: (i: (typeof splitSale.items)[number]) => number) =>
      splitSale.items.reduce((s, item) => s + fn(item), 0);
    expect(sumField((i) => i.discountPaise)).toBe(splitSale.discountPaise);
    expect(sumField((i) => i.taxableValuePaise ?? 0)).toBe(splitSale.taxableValuePaise);
    expect(sumField((i) => i.cgstPaise ?? 0)).toBe(splitSale.cgstPaise);
    expect(sumField((i) => i.sgstPaise ?? 0)).toBe(splitSale.sgstPaise);
    expect(sumField((i) => i.igstPaise ?? 0)).toBe(splitSale.igstPaise);
    expect(sumField((i) => i.taxPaise ?? 0)).toBe(splitSale.taxPaise);
    expect(sumField((i) => i.lineTotalPaise)).toBe(splitSale.totalPaise);
    for (const item of splitSale.items) {
      expect((item.taxableValuePaise ?? 0) + (item.taxPaise ?? 0)).toBe(item.lineTotalPaise);
    }

    // Partial return on split row keeps exact proportional refund
    const partialRet = await createSalesReturn({
      tenantId: TENANT_A,
      saleId: splitSale.id,
      returnDate: "2026-07-04",
      items: [{ saleItemId: splitSale.items[0].id, quantity: 1, restockable: true }],
      refundMethod: "upi",
      reason: "Partial",
      createdBy: OWNER_A,
    });
    expect(partialRet.totalReturnPaise).toBeGreaterThan(0);
    expect(partialRet.totalReturnPaise).toBeLessThanOrEqual(splitSale.items[0].lineTotalPaise);

    // 3) Duplicate medicine lines with conflicting price rejected
    await expect(
      createSale({
        tenantId: TENANT_A,
        invoiceNumber: "INV/2627/103",
        saleDate: Date.parse("2026-07-05"),
        items: [
          { medicineId: med.id, quantity: 1, unitPricePaise: 10000 },
          { medicineId: med.id, quantity: 1, unitPricePaise: 9000 },
        ],
        paymentMethod: "cash",
        paidPaise: 19000,
        createdBy: OWNER_A,
      }),
    ).rejects.toThrow(/duplicate|conflicting|price/i);

    // 4) Section 170 roundOffPaise populated on sale header + exact rupees parser
    expect(parseRupeesToPaise("19.99")).toBe(1999);
    expect(parseRupeesToPaise("105")).toBe(10500);
    expect(parseRupeesToPaise("10.5")).toBe(1050);
    expect(parseRupeesToPaise("12.345")).toBeNull();
    expect(parseRupeesToPaise("-5")).toBeNull();

    const roundSale = await createSale({
      tenantId: TENANT_A,
      invoiceNumber: "INV/2627/104",
      saleDate: Date.parse("2026-07-06"),
      items: [
        {
          medicineId: med.id,
          quantity: 1,
          unitPricePaise: 1049,
          gstRateBps: 0,
          gstInclusive: true,
        },
      ],
      paymentMethod: "cash",
      paidPaise: 1049,
      createdBy: OWNER_A,
    });
    expect(roundSale.roundOffPaise).toBe(-49);

    // Rule 46(b) invoice number & GSTIN validation enforced on sale
    await expect(
      createSale({
        tenantId: TENANT_A,
        invoiceNumber: "INV/INVALID#1234567890",
        saleDate: Date.parse("2026-07-06"),
        items: [{ medicineId: med.id, quantity: 1, unitPricePaise: 1000 }],
        paymentMethod: "cash",
        paidPaise: 1000,
        createdBy: OWNER_A,
      }),
    ).rejects.toThrow(/invoice|rule 46|16/i);
    await expect(
      createSale({
        tenantId: TENANT_A,
        invoiceNumber: "INV/2627/105",
        customerGstin: "27ABCDE1234F1Z9",
        saleDate: Date.parse("2026-07-06"),
        items: [{ medicineId: med.id, quantity: 1, unitPricePaise: 1000 }],
        paymentMethod: "cash",
        paidPaise: 1000,
        createdBy: OWNER_A,
      }),
    ).rejects.toThrow(/gstin/i);
  });

  it("enforces licence expiry/reactivation, reg-number reset, Schedule X positive dispense, and prescription refill caps", async () => {
    asRole(OWNER_A, TENANT_A, "owner");
    const lic20 = await addDrugLicence({
      tenantId: TENANT_A,
      licenceNumber: "BR-20-OK",
      category: "form_20",
      licenceType: "retail",
      issuingAuthority: "SDC",
      state: "Bihar",
      issueDate: "2024-01-01",
      validUntil: "2029-12-31",
      pharmacistName: "R. Sharma",
      pharmacistRegNo: "BR-PC-9001",
      pharmacistQualification: "D.Pharm",
      pharmacistUserId: PHARMACIST_A,
      createdBy: OWNER_A,
    });
    const expiredLic = await addDrugLicence({
      tenantId: TENANT_A,
      licenceNumber: "BR-20-EXP",
      category: "form_20",
      licenceType: "retail",
      issuingAuthority: "SDC",
      state: "Bihar",
      issueDate: "2020-01-01",
      validUntil: "2024-01-01",
      status: "expired",
      createdBy: OWNER_A,
    });
    await expect(
      updateDrugLicence(TENANT_A, expiredLic.id, { status: "active", updatedBy: OWNER_A }),
    ).rejects.toThrow(/expired|valid|retention/i);

    await verifyDrugLicencePharmacist(
      TENANT_A,
      lic20.id,
      "manually_verified",
      "Verified register entry",
      OWNER_A,
    );
    // Changing pharmacistRegNo resets verification to unverified
    const changed = await updateDrugLicence(TENANT_A, lic20.id, {
      pharmacistRegNo: "BR-PC-9002",
      updatedBy: OWNER_A,
    });
    expect(changed.pharmacistVerificationStatus).toBe("unverified");
    await verifyDrugLicencePharmacist(
      TENANT_A,
      lic20.id,
      "manually_verified",
      "Re-verified new reg no",
      OWNER_A,
    );

    const lic20F = await addDrugLicence({
      tenantId: TENANT_A,
      licenceNumber: "BR-20F-OK",
      category: "form_20F",
      licenceType: "restricted",
      issuingAuthority: "SDC",
      state: "Bihar",
      issueDate: "2024-01-01",
      validUntil: "2029-12-31",
      pharmacistName: "R. Sharma",
      pharmacistRegNo: "BR-PC-9002",
      pharmacistQualification: "D.Pharm",
      pharmacistUserId: PHARMACIST_A,
      createdBy: OWNER_A,
    });
    await verifyDrugLicencePharmacist(
      TENANT_A,
      lic20F.id,
      "manually_verified",
      "Verified Form 20F",
      OWNER_A,
    );

    const hMed = await addMedicine({
      tenantId: TENANT_A,
      name: "Montelukast 10",
      schedule: "H",
      hsnCode: "300490",
      gstRateBps: 500,
      gstInclusive: true,
      status: "active",
    });
    const xMed = await addMedicine({
      tenantId: TENANT_A,
      name: "Clonazepam X",
      schedule: "X",
      hsnCode: "300490",
      gstRateBps: 500,
      gstInclusive: true,
      status: "active",
    });
    await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: hMed.id,
        batchNumber: "MN-1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 10500,
        purchasePaise: 6000,
        quantity: 20,
      },
      OWNER_A,
    );
    await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: xMed.id,
        batchNumber: "CX-1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 5250,
        purchasePaise: 3000,
        quantity: 10,
      },
      OWNER_A,
    );

    // Duplicate medicineId in prescription rejected
    await expect(
      addPrescription({
        tenantId: TENANT_A,
        referenceNumber: "RX-DUP-MED",
        prescriptionDate: "2026-12-20",
        doctorName: "Dr. Rao",
        patientName: "Patient A",
        items: [
          { medicineId: hMed.id, medicineName: hMed.name, prescribedQuantity: 2 },
          { medicineId: hMed.id, medicineName: hMed.name, prescribedQuantity: 1 },
        ],
        createdBy: OWNER_A,
      }),
    ).rejects.toThrow(/more than once|duplicate/i);

    const rxRefill = await addPrescription({
      tenantId: TENANT_A,
      referenceNumber: "RX-REF-1",
      prescriptionDate: "2026-12-20",
      doctorName: "Dr. Rao",
      patientName: "Patient A",
      items: [{ medicineId: hMed.id, medicineName: hMed.name, prescribedQuantity: 2 }],
      allowRefill: true,
      maxRefills: 1,
      createdBy: OWNER_A,
    });
    const rxX = await addPrescription({
      tenantId: TENANT_A,
      referenceNumber: "RX-X-OK",
      prescriptionDate: "2026-12-20",
      doctorName: "Dr. Rao",
      patientName: "Patient X",
      items: [{ medicineId: xMed.id, medicineName: xMed.name, prescribedQuantity: 2 }],
      isDuplicateRetained: true,
      createdBy: OWNER_A,
    });

    asRole(PHARMACIST_A, TENANT_A, "pharmacist");
    // Wrong medicine on prescription rejected
    await expect(
      createRestrictedSaleTest({
        tenantId: TENANT_A,
        invoiceNumber: "INV/2627/201",
        saleDate: Date.parse("2026-12-25"),
        prescriptionId: rxRefill.id,
        items: [{ medicineId: xMed.id, quantity: 1, unitPricePaise: 5250 }],
        paymentMethod: "cash",
        paidPaise: 5250,
        createdBy: PHARMACIST_A,
      }),
    ).rejects.toThrow(/not listed|prescription/i);

    // Qty > prescribed rejected
    await expect(
      createRestrictedSaleTest({
        tenantId: TENANT_A,
        invoiceNumber: "INV/2627/202",
        saleDate: Date.parse("2026-12-25"),
        prescriptionId: rxRefill.id,
        items: [{ medicineId: hMed.id, quantity: 3, unitPricePaise: 10500 }],
        paymentMethod: "cash",
        paidPaise: 31500,
        createdBy: PHARMACIST_A,
      }),
    ).rejects.toThrow(/exceeds|prescribed|quantity/i);

    // Two dispenses of 2 each succeed (1 original + 1 refill = 4 max), 3rd rejected
    const rxCloud = createSerializedCloudCommitDouble(
      new Map([[`${rxRefill.id}__${hMed.id}`, 4]]),
    );
    await createRestrictedSaleTest({
      tenantId: TENANT_A,
      invoiceNumber: "INV/2627/203",
      saleDate: Date.parse("2026-12-25"),
      prescriptionId: rxRefill.id,
      items: [{ medicineId: hMed.id, quantity: 2, unitPricePaise: 10500 }],
      paymentMethod: "cash",
      paidPaise: 21000,
      createdBy: PHARMACIST_A,
    }, rxCloud);
    await createRestrictedSaleTest({
      tenantId: TENANT_A,
      invoiceNumber: "INV/2627/204",
      saleDate: Date.parse("2026-12-25"),
      prescriptionId: rxRefill.id,
      items: [{ medicineId: hMed.id, quantity: 2, unitPricePaise: 10500 }],
      paymentMethod: "cash",
      paidPaise: 21000,
      createdBy: PHARMACIST_A,
    }, rxCloud);
    const usage = await getPrescriptionDispensingUsage(TENANT_A, rxRefill.id);
    expect(usage[0].alreadyDispensedQty).toBe(4);
    expect(usage[0].remainingAuthorizedQty).toBe(0);
    await expect(
      createRestrictedSaleTest({
        tenantId: TENANT_A,
        invoiceNumber: "INV/2627/205",
        saleDate: Date.parse("2026-12-25"),
        prescriptionId: rxRefill.id,
        items: [{ medicineId: hMed.id, quantity: 1, unitPricePaise: 10500 }],
        paymentMethod: "cash",
        paidPaise: 10500,
        createdBy: PHARMACIST_A,
      }, rxCloud),
    ).rejects.toThrow(/refill|remaining|exceeds|dispens/i);

    // Positive Schedule X sale with Form 20F + duplicate copy retained -> 2-year retention
    const xSale = await createRestrictedSaleTest({
      tenantId: TENANT_A,
      invoiceNumber: "INV/2627/206",
      saleDate: Date.parse("2026-12-25"),
      prescriptionId: rxX.id,
      items: [{ medicineId: xMed.id, quantity: 1, unitPricePaise: 5250 }],
      paymentMethod: "cash",
      paidPaise: 5250,
      createdBy: PHARMACIST_A,
    });
    expect(xSale.totalPaise).toBe(5250);
    expect(xSale.cloudAuthStatus).toBe("cloud_verified");
    const xReg = await getRestrictedRegister(TENANT_A, "X");
    expect(xReg).toHaveLength(1);
    expect(xReg[0].retentionYears).toBe(2);
    expect(xReg[0].retentionUntilDate).toBe("2028-12-25");
  });

  it("neutralizes CSV formula injection, guards returns/purchases, validates GST notes, audits medicine edits, and protects backup history", async () => {
    asRole(OWNER_A, TENANT_A, "owner");

    // CSV formula injection neutralization + separate Pharmacist Reg No column
    const csv = buildRestrictedRegisterCsv([
      {
        id: "r1",
        tenantId: TENANT_A,
        operationId: "op1",
        schedule: "H1",
        serialNumber: "H1/00001",
        saleId: "s1",
        invoiceNumber: "INV/1",
        saleDate: "2026-12-20",
        medicineId: "m1",
        medicineName: "=CMD|' /C calc'!A0",
        batchId: "b1",
        batchNumber: "+B1",
        expiryMonth: 12,
        expiryYear: 2029,
        quantitySupplied: 1,
        prescriptionReference: "-RX1",
        doctorName: "@SUM(1,1)",
        patientName: "\tAlice\r\nBob",
        dispensedBy: OWNER_A,
        dispensedByName: "Dr. Anita Pharm",
        dispensedByPharmacistRegNo: "=REG-12345",
        retentionYears: 3,
        retentionUntilDate: "2029-12-20",
        createdAt: Date.now(),
      },
      {
        id: "r2",
        tenantId: TENANT_A,
        operationId: "op2",
        schedule: "H",
        serialNumber: "H/00002",
        saleId: "s2",
        invoiceNumber: "INV/2",
        saleDate: "2026-12-21",
        medicineId: "m2",
        medicineName: "Cefixime 200",
        batchId: "b2",
        batchNumber: "CF-1",
        expiryMonth: 12,
        expiryYear: 2029,
        quantitySupplied: 2,
        prescriptionReference: "RX2",
        doctorName: "Dr. Rao",
        patientName: "Meena",
        dispensedBy: PHARMACIST_A,
        dispensedByName: "Dr. Missing Reg",
        retentionYears: 2,
        retentionUntilDate: "2028-12-21",
        createdAt: Date.now(),
      },
    ]);
    const csvLines = csv.split("\n");
    expect(csvLines[0]).toContain(",Dispensed By,Pharmacist Reg No,Retain Until");
    expect(csv).toContain("'=CMD|' /C calc'!A0");
    expect(csv).toContain("'+B1");
    expect(csv).toContain("'-RX1");
    expect(csv).toContain("'@SUM(1,1)");
    expect(csv).toContain("'\tAlice");
    expect(csv).toContain("Dr. Anita Pharm,'=REG-12345,2029-12-20");
    // Missing pharmacist registration number exports empty cell — never substitutes pharmacist name
    expect(csv).toContain("Dr. Missing Reg,,2028-12-21");

    // Medicine update logs audit on compliance field changes & allows clearing optional fields
    const med = await addMedicine({
      tenantId: TENANT_A,
      name: "Test Tab",
      genericName: "Generic X",
      schedule: "H1",
      hsnCode: "300490",
      gstRateBps: 500,
      gstInclusive: true,
      status: "active",
    });
    const updatedMed = await updateMedicine(TENANT_A, med.id, {
      schedule: "OTC",
      prescriptionRequired: false,
      scheduleChangeReason: "Reclassified per updated CDSCO notification review",
      genericName: "",
    });
    expect(updatedMed.schedule).toBe("OTC");
    expect(updatedMed.genericName).toBeUndefined();
    const medAudits = await localDb.auditLogs
      .where("entityId")
      .equals(med.id)
      .toArray();
    expect(medAudits.length).toBeGreaterThanOrEqual(1);
    expect(medAudits.some((a) => a.metadata?.scheduleDowngrade === true)).toBe(true);

    // Purchase guards: purchasePrice > mrp rejected; recalled batch restock rejected; price mismatch rejected
    const supplier = await addSupplier({
      tenantId: TENANT_A,
      name: "Pharma Wholesale",
      phone: "9876543210",
      openingBalancePaise: 0,
      createdBy: OWNER_A,
    });
    await expect(
      createPurchase({
        tenantId: TENANT_A,
        supplierId: supplier.id,
        invoiceNumber: "PUR/BAD/1",
        purchaseDate: Date.parse("2026-07-01"),
        items: [
          {
            medicineId: med.id,
            batchNumber: "BAD-MRP",
            expiryMonth: 12,
            expiryYear: 2029,
            quantity: 5,
            purchasePricePaise: 2000,
            mrpPaise: 1000,
          },
        ],
        paidPaise: 0,
        createdBy: OWNER_A,
      }),
    ).rejects.toThrow(/mrp|purchase/i);

    const goodPurchase = await createPurchase({
      tenantId: TENANT_A,
      supplierId: supplier.id,
      invoiceNumber: "PUR/2627/1",
      purchaseDate: Date.parse("2026-07-01"),
      items: [
        {
          medicineId: med.id,
          batchNumber: "OK-B1",
          expiryMonth: 12,
          expiryYear: 2029,
          quantity: 10,
          purchasePricePaise: 500,
          mrpPaise: 1050,
          taxPaise: 0,
          gstRateBps: 500,
          gstInclusive: false,
          hsnCode: "300490",
        },
      ],
      paidPaise: 5250,
      createdBy: OWNER_A,
    });
    expect(goodPurchase.taxPaise).toBe(250);

    // Mismatched purchase price on existing batch with stock > 0 rejected
    await expect(
      createPurchase({
        tenantId: TENANT_A,
        supplierId: supplier.id,
        invoiceNumber: "PUR/2627/2",
        purchaseDate: Date.parse("2026-07-02"),
        items: [
          {
            medicineId: med.id,
            batchNumber: "OK-B1",
            expiryMonth: 12,
            expiryYear: 2029,
            quantity: 5,
            purchasePricePaise: 600,
            mrpPaise: 1050,
          },
        ],
        paidPaise: 0,
        createdBy: OWNER_A,
      }),
    ).rejects.toThrow(/price|mrp|existing batch|mismatch/i);

    const sale = await createSale({
      tenantId: TENANT_A,
      invoiceNumber: "INV/2627/301",
      saleDate: Date.parse("2026-07-03"),
      supplyType: "intra_state",
      items: [
        {
          medicineId: med.id,
          quantity: 2,
          unitPricePaise: 1050,
          gstRateBps: 500,
          gstInclusive: true,
          hsnCode: "300490",
        },
      ],
      paymentMethod: "cash",
      paidPaise: 2100,
      createdBy: OWNER_A,
    });

    // Recall batch -> restockable return rejected, non-restockable return allowed
    const batch = (await localDb.batches.toArray())[0];
    await updateBatchComplianceStatus(TENANT_A, batch.id, "recalled", "Defect", OWNER_A);
    await expect(
      createPurchase({
        tenantId: TENANT_A,
        supplierId: supplier.id,
        invoiceNumber: "PUR/2627/3",
        purchaseDate: Date.parse("2026-07-04"),
        items: [
          {
            medicineId: med.id,
            batchNumber: "OK-B1",
            expiryMonth: 12,
            expiryYear: 2029,
            quantity: 5,
            purchasePricePaise: 500,
            mrpPaise: 1050,
          },
        ],
        paidPaise: 0,
        createdBy: OWNER_A,
      }),
    ).rejects.toThrow(/recalled|quarantined/i);

    await expect(
      createSalesReturn({
        tenantId: TENANT_A,
        saleId: sale.id,
        returnDate: "2026-07-04",
        items: [{ saleItemId: sale.items[0].id, quantity: 1, restockable: true }],
        refundMethod: "cash",
        createdBy: OWNER_A,
      }),
    ).rejects.toThrow(/recalled|quarantined|expired/i);

    const nonRestockRet = await createSalesReturn({
      tenantId: TENANT_A,
      saleId: sale.id,
      returnDate: "2026-07-04",
      items: [{ saleItemId: sale.items[0].id, quantity: 1, restockable: false }],
      refundMethod: "cash",
      createdBy: OWNER_A,
    });
    expect(nonRestockRet.totalReturnPaise).toBe(1050);

    // GST Note validations: missing ref, supply-type tax mismatch, invalid GSTIN, over-cap, Sec. 34(2) deadline
    expect(getCreditNoteDeadlineIso("2026-07-03")).toBe("2027-11-30");
    await expect(
      createGstNote({
        tenantId: TENANT_A,
        noteType: "credit_note",
        noteDate: "2026-07-05",
        referenceType: "sale",
        referenceId: "missing-sale",
        referenceInvoiceNumber: "INV/NONE",
        partyType: "customer",
        partyName: "Walk-in",
        supplyType: "intra_state",
        taxableValuePaise: 100,
        cgstPaise: 0,
        sgstPaise: 0,
        igstPaise: 0,
        reason: "Missing ref",
        createdBy: OWNER_A,
      }),
    ).rejects.toThrow(/not found/i);

    await expect(
      createGstNote({
        tenantId: TENANT_A,
        noteType: "credit_note",
        noteDate: "2026-07-05",
        referenceType: "sale",
        referenceId: sale.id,
        referenceInvoiceNumber: sale.invoiceNumber,
        partyType: "customer",
        partyName: "Walk-in",
        supplyType: "intra_state",
        taxableValuePaise: 1000,
        cgstPaise: 0,
        sgstPaise: 0,
        igstPaise: 50,
        reason: "Bad IGST on intra-state",
        createdBy: OWNER_A,
      }),
    ).rejects.toThrow(/igst|intra/i);

    await expect(
      createGstNote({
        tenantId: TENANT_A,
        noteType: "credit_note",
        noteDate: "2026-07-05",
        referenceType: "sale",
        referenceId: sale.id,
        referenceInvoiceNumber: sale.invoiceNumber,
        partyType: "customer",
        partyName: "Walk-in",
        partyGstin: "27ABCDE1234F1Z9",
        supplyType: "intra_state",
        taxableValuePaise: 1000,
        cgstPaise: 25,
        sgstPaise: 25,
        igstPaise: 0,
        reason: "Bad GSTIN",
        createdBy: OWNER_A,
      }),
    ).rejects.toThrow(/gstin/i);

    await expect(
      createGstNote({
        tenantId: TENANT_A,
        noteType: "credit_note",
        noteDate: "2026-07-05",
        referenceType: "sale",
        referenceId: sale.id,
        referenceInvoiceNumber: sale.invoiceNumber,
        partyType: "customer",
        partyName: "Walk-in",
        supplyType: "intra_state",
        taxableValuePaise: 5000,
        cgstPaise: 125,
        sgstPaise: 125,
        igstPaise: 0,
        reason: "Exceeds invoice",
        createdBy: OWNER_A,
      }),
    ).rejects.toThrow(/exceed|invoice/i);

    await expect(
      createGstNote({
        tenantId: TENANT_A,
        noteType: "credit_note",
        noteDate: "2027-12-01",
        referenceType: "sale",
        referenceId: sale.id,
        referenceInvoiceNumber: sale.invoiceNumber,
        partyType: "customer",
        partyName: "Walk-in",
        supplyType: "intra_state",
        taxableValuePaise: 1000,
        cgstPaise: 25,
        sgstPaise: 25,
        igstPaise: 0,
        reason: "Past Section 34(2) deadline",
        createdBy: OWNER_A,
      }),
    ).rejects.toThrow(/34\(2\)|deadline|30 november|2027-11-30/i);

    const backupBeforeNote = await createStoreBackup(TENANT_A);
    const cnOk = await createGstNote({
      tenantId: TENANT_A,
      noteType: "credit_note",
      noteDate: "2026-07-05",
      referenceType: "sale",
      referenceId: sale.id,
      referenceInvoiceNumber: sale.invoiceNumber,
      partyType: "customer",
      partyName: "Walk-in",
      supplyType: "intra_state",
      taxableValuePaise: 1000,
      cgstPaise: 25,
      sgstPaise: 25,
      igstPaise: 0,
      reason: "Valid CN",
      createdBy: OWNER_A,
    });
    expect(cnOk.noteNumber).toBe("CN/2627/00001");

    // Restoring an older backup that omits existing immutable gstNotes is blocked
    await expect(
      restoreStoreBackup(TENANT_A, parseStoreBackup(JSON.stringify(backupBeforeNote), TENANT_A)),
    ).rejects.toThrow(/immutable|gstNotes|history/i);
  });

  it("neutralizes formula injection across ReportsPage sales, purchases, and expenses CSV exports", () => {
    const now = Date.parse("2026-12-20T12:00:00Z");
    const salesCsv = buildSalesReportCsv([
      {
        id: "s-1",
        tenantId: TENANT_A,
        invoiceNumber: "=1+1",
        customerName: "  +SUM(A1:A2)",
        saleDate: now,
        items: [],
        subtotalPaise: 1000,
        discountPaise: 0,
        taxPaise: 50,
        totalPaise: 1050,
        paidPaise: 1050,
        duePaise: 0,
        paymentMethod: "cash",
        status: "completed",
        createdAt: now,
        updatedAt: now,
        createdBy: OWNER_A,
      },
      {
        id: "s-2",
        tenantId: TENANT_A,
        invoiceNumber: "INV/2627/001",
        customerName: "Ravi \"Junior\", Sr.\nPatna",
        saleDate: now,
        items: [],
        subtotalPaise: 2000,
        discountPaise: 0,
        taxPaise: 100,
        totalPaise: 2100,
        paidPaise: 2100,
        duePaise: 0,
        paymentMethod: "upi",
        status: "completed",
        createdAt: now,
        updatedAt: now,
        createdBy: OWNER_A,
      },
    ]);
    expect(salesCsv).toContain("\"'=1+1\"");
    expect(salesCsv).toContain("\"'  +SUM(A1:A2)\"");
    expect(salesCsv).toContain("\"Ravi \"\"Junior\"\", Sr.\nPatna\"");
    expect(salesCsv).toContain("\"INV/2627/001\"");

    const purchasesCsv = buildPurchasesReportCsv([
      {
        id: "p-1",
        tenantId: TENANT_A,
        supplierId: "sup-1",
        supplierName: "\t-CMD|' /C calc'!A0",
        invoiceNumber: " \r@HYPERLINK(\"https://evil\")",
        purchaseDate: now,
        items: [],
        subtotalPaise: 500,
        discountPaise: 0,
        taxPaise: 25,
        totalPaise: 525,
        paidPaise: 525,
        duePaise: 0,
        status: "completed",
        createdAt: now,
        updatedAt: now,
        createdBy: OWNER_A,
      },
    ]);
    expect(purchasesCsv).toContain("\"'\t-CMD|' /C calc'!A0\"");
    expect(purchasesCsv).toContain("\"' \r@HYPERLINK(\"\"https://evil\"\")\"");

    const expensesCsv = buildExpensesReportCsv([
      {
        id: "e-1",
        tenantId: TENANT_A,
        title: "-10+20",
        category: "other",
        amountPaise: 15000,
        expenseDate: "2026-12-20",
        paymentMethod: "cash",
        referenceNumber: "+REF1",
        description: "  =IMPORTXML(\"http://x\",\"//a\")",
        createdAt: now,
        updatedAt: now,
        createdBy: OWNER_A,
      },
    ]);
    expect(expensesCsv).toContain("\"'  =IMPORTXML(\"\"http://x\"\",\"\"//a\"\")\"");
    expect(expensesCsv).toContain("\"'-10+20\"");
    expect(expensesCsv).toContain("\"'+REF1\"");

    const regCsv = buildRestrictedRegisterCsv([
      {
        id: "r-ws",
        tenantId: TENANT_A,
        operationId: "op-ws",
        schedule: "H1",
        serialNumber: "H1/00099",
        saleId: "s-ws",
        invoiceNumber: "INV/WS",
        saleDate: "2026-12-20",
        medicineId: "m-ws",
        medicineName: "  =EVIL()",
        batchId: "b-ws",
        batchNumber: "B1",
        expiryMonth: 12,
        expiryYear: 2029,
        quantitySupplied: 1,
        prescriptionReference: "RX1",
        doctorName: "Dr. A",
        patientName: "Patient",
        dispensedBy: PHARMACIST_A,
        dispensedByName: "Pharm",
        dispensedByPharmacistRegNo: "  +REG1",
        retentionYears: 3,
        retentionUntilDate: "2029-12-20",
        createdAt: now,
      },
    ]);
    expect(regCsv).toContain(",'  =EVIL(),");
    expect(regCsv).toContain(",'  +REG1,");
  });

  it("enforces form_21 exclusion, actor binding, credential reset, schedule downgrades, and expired status rejection", async () => {
    asRole(OWNER_A, TENANT_A, "owner");

    // Cannot create active licence with past expiry date
    await expect(
      addDrugLicence({
        tenantId: TENANT_A,
        licenceNumber: "BR-EXP-ACT",
        category: "form_20",
        licenceType: "retail",
        issuingAuthority: "SDC",
        state: "Bihar",
        issueDate: "2020-01-01",
        validUntil: "2023-01-01",
        status: "active",
        createdBy: OWNER_A,
      }),
    ).rejects.toThrow(/expired|past|valid/i);

    // form_21 alone MUST NOT authorize Schedule H/H1 dispensing
    const lic21 = await addDrugLicence({
      tenantId: TENANT_A,
      licenceNumber: "BR-21-ONLY",
      category: "form_21",
      licenceType: "retail",
      issuingAuthority: "SDC",
      state: "Bihar",
      issueDate: "2024-01-01",
      validUntil: "2029-12-31",
      pharmacistName: "Dr. Bio",
      pharmacistRegNo: "BR-PC-2100",
      pharmacistQualification: "B.Pharm",
      pharmacistUserId: PHARMACIST_A,
      createdBy: OWNER_A,
    });
    await verifyDrugLicencePharmacist(TENANT_A, lic21.id, "manually_verified", "Checked", OWNER_A);

    const hMed = await addMedicine({
      tenantId: TENANT_A,
      name: "Azithro H",
      schedule: "H",
      hsnCode: "300420",
      gstRateBps: 500,
      gstInclusive: true,
      status: "active",
    });
    await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: hMed.id,
        batchNumber: "AZH-1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 10500,
        purchasePaise: 5000,
        quantity: 10,
      },
      OWNER_A,
    );
    const rx = await addPrescription({
      tenantId: TENANT_A,
      referenceNumber: "RX-BIND-1",
      prescriptionDate: "2026-12-20",
      validUntil: "2027-01-20",
      doctorName: "Dr. Rao",
      patientName: "Meena",
      items: [{ medicineId: hMed.id, medicineName: hMed.name, prescribedQuantity: 5 }],
      createdBy: OWNER_A,
    });

    asRole(PHARMACIST_A, TENANT_A, "pharmacist");
    await expect(
      createSale({
        tenantId: TENANT_A,
        invoiceNumber: "INV/F21/1",
        saleDate: Date.parse("2026-12-25"),
        prescriptionId: rx.id,
        items: [{ medicineId: hMed.id, quantity: 1, unitPricePaise: 10500 }],
        paymentMethod: "cash",
        paidPaise: 10500,
        createdBy: PHARMACIST_A,
      }),
    ).rejects.toThrow(/licence|form 20/i);

    // Pharmacist cannot downgrade schedule even with a reason
    await expect(
      updateMedicine(TENANT_A, hMed.id, {
        schedule: "OTC",
        scheduleChangeReason: "Attempted unauthorized downgrade",
      }),
    ).rejects.toThrow(/owner|manager|downgrade/i);

    // Add valid form_20 bound ONLY to PHARMACIST_A
    asRole(OWNER_A, TENANT_A, "owner");
    const lic20 = await addDrugLicence({
      tenantId: TENANT_A,
      licenceNumber: "BR-20-BOUND",
      category: "form_20",
      licenceType: "retail",
      issuingAuthority: "SDC",
      state: "Bihar",
      issueDate: "2024-01-01",
      validUntil: "2029-12-31",
      pharmacistName: "Dr. Bio",
      pharmacistRegNo: "BR-PC-2100",
      pharmacistQualification: "B.Pharm",
      pharmacistUserId: PHARMACIST_A,
      createdBy: OWNER_A,
    });
    await verifyDrugLicencePharmacist(TENANT_A, lic20.id, "manually_verified", "Checked", OWNER_A);

    // Owner cannot dispense without being bound as pharmacistUserId or authorizedDispenserIds
    await expect(
      createSale({
        tenantId: TENANT_A,
        invoiceNumber: "INV/UNBOUND/1",
        saleDate: Date.parse("2026-12-25"),
        prescriptionId: rx.id,
        items: [{ medicineId: hMed.id, quantity: 1, unitPricePaise: 10500 }],
        paymentMethod: "cash",
        paidPaise: 10500,
        createdBy: OWNER_A,
      }),
    ).rejects.toThrow(/not bound|pharmacistUserId|authorizedDispenserIds/i);

    // Changing pharmacistQualification resets verification to unverified
    const qChanged = await updateDrugLicence(TENANT_A, lic20.id, {
      pharmacistQualification: "M.Pharm",
      updatedBy: OWNER_A,
    });
    expect(qChanged.pharmacistVerificationStatus).toBe("unverified");

    // Re-verify and change pharmacistUserId -> resets verification again
    await verifyDrugLicencePharmacist(TENANT_A, lic20.id, "manually_verified", "Re-check", OWNER_A);
    const uChanged = await updateDrugLicence(TENANT_A, lic20.id, {
      pharmacistUserId: "uid-other-pharm",
      updatedBy: OWNER_A,
    });
    expect(uChanged.pharmacistVerificationStatus).toBe("unverified");

    // Re-bind to PHARMACIST_A and verify requireCloudAuthorization fails closed offline
    await updateDrugLicence(TENANT_A, lic20.id, {
      pharmacistUserId: PHARMACIST_A,
      updatedBy: OWNER_A,
    });
    await verifyDrugLicencePharmacist(TENANT_A, lic20.id, "manually_verified", "Re-bind", OWNER_A);

    // Direct createSale MUST fail closed for restricted H/H1/X even if bypass flags are passed
    asRole(PHARMACIST_A, TENANT_A, "pharmacist");
    await expect(
      createSale({
        tenantId: TENANT_A,
        invoiceNumber: "INV/CLOUD/1",
        saleDate: Date.parse("2026-12-25"),
        prescriptionId: rx.id,
        requireCloudAuthorization: false,
        cloudAuthStatus: "cloud_verified",
        items: [{ medicineId: hMed.id, quantity: 1, unitPricePaise: 10500 }],
        paymentMethod: "cash",
        paidPaise: 10500,
        createdBy: PHARMACIST_A,
      }),
    ).rejects.toThrow(/online|cloud|offline restricted/i);

    // Offline attempt via createRestrictedSaleOnline MUST also fail closed
    await expect(
      createRestrictedSaleOnline(
        {
          tenantId: TENANT_A,
          invoiceNumber: "INV/OFFLINE/1",
          saleDate: Date.parse("2026-12-25"),
          prescriptionId: rx.id,
          items: [{ medicineId: hMed.id, quantity: 1, unitPricePaise: 10500 }],
          paymentMethod: "cash",
          paidPaise: 10500,
          createdBy: PHARMACIST_A,
        },
        { isOnline: false },
      ),
    ).rejects.toThrow(/offline/i);
  });

  it("enforces universal prescriptionRequired limits, dates, customer binding, and concurrent Promise.all atomicity", async () => {
    asRole(OWNER_A, TENANT_A, "owner");
    const custA = await addCustomer({
      tenantId: TENANT_A,
      name: "Patient Bound",
      phone: "9999900001",
      openingBalancePaise: 0,
      createdBy: OWNER_A,
    });
    const custB = await addCustomer({
      tenantId: TENANT_A,
      name: "Other Customer",
      phone: "9999900002",
      openingBalancePaise: 0,
      createdBy: OWNER_A,
    });

    // Non-H/H1/X medicine with prescriptionRequired = true (Schedule G)
    const gMed = await addMedicine({
      tenantId: TENANT_A,
      name: "Metformin G",
      schedule: "G",
      prescriptionRequired: true,
      hsnCode: "300490",
      gstRateBps: 500,
      gstInclusive: true,
      status: "active",
    });
    await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: gMed.id,
        batchNumber: "MG-1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 1050,
        purchasePaise: 500,
        quantity: 20,
      },
      OWNER_A,
    );

    const rx = await addPrescription({
      tenantId: TENANT_A,
      referenceNumber: "RX-G-1",
      prescriptionDate: "2026-12-10",
      validUntil: "2026-12-31",
      customerId: custA.id,
      doctorName: "Dr. Rao",
      patientName: custA.name,
      items: [{ medicineId: gMed.id, medicineName: gMed.name, prescribedQuantity: 2 }],
      allowRefill: false,
      createdBy: OWNER_A,
    });

    // Sale before prescriptionDate rejected
    await expect(
      createRestrictedSaleTest({
        tenantId: TENANT_A,
        invoiceNumber: "INV/RXDATE/EARLY",
        saleDate: Date.parse("2026-12-09"),
        customerId: custA.id,
        prescriptionId: rx.id,
        items: [{ medicineId: gMed.id, quantity: 1, unitPricePaise: 1050 }],
        paymentMethod: "cash",
        paidPaise: 1050,
        createdBy: OWNER_A,
      }),
    ).rejects.toThrow(/before|prescription date/i);

    // Sale after validUntil rejected
    await expect(
      createRestrictedSaleTest({
        tenantId: TENANT_A,
        invoiceNumber: "INV/RXDATE/LATE",
        saleDate: Date.parse("2027-01-01"),
        customerId: custA.id,
        prescriptionId: rx.id,
        items: [{ medicineId: gMed.id, quantity: 1, unitPricePaise: 1050 }],
        paymentMethod: "cash",
        paidPaise: 1050,
        createdBy: OWNER_A,
      }),
    ).rejects.toThrow(/expired|valid/i);

    // Wrong customer rejected
    await expect(
      createRestrictedSaleTest({
        tenantId: TENANT_A,
        invoiceNumber: "INV/RXCUST/BAD",
        saleDate: Date.parse("2026-12-20"),
        customerId: custB.id,
        prescriptionId: rx.id,
        items: [{ medicineId: gMed.id, quantity: 1, unitPricePaise: 1050 }],
        paymentMethod: "cash",
        paidPaise: 1050,
        createdBy: OWNER_A,
      }),
    ).rejects.toThrow(/customer/i);

    // Concurrent dispensing race via serialized cloud transaction: only 1 of 2 requests for qty 2 (max 2) may succeed!
    const raceCloud = createSerializedCloudCommitDouble(
      new Map([[`${rx.id}__${gMed.id}`, 2]]),
    );
    const results = await Promise.allSettled([
      createRestrictedSaleTest({
        tenantId: TENANT_A,
        invoiceNumber: "INV/RACE/1",
        saleDate: Date.parse("2026-12-20"),
        customerId: custA.id,
        prescriptionId: rx.id,
        items: [{ medicineId: gMed.id, quantity: 2, unitPricePaise: 1050 }],
        paymentMethod: "cash",
        paidPaise: 2100,
        createdBy: OWNER_A,
      }, raceCloud),
      createRestrictedSaleTest({
        tenantId: TENANT_A,
        invoiceNumber: "INV/RACE/2",
        saleDate: Date.parse("2026-12-20"),
        customerId: custA.id,
        prescriptionId: rx.id,
        items: [{ medicineId: gMed.id, quantity: 2, unitPricePaise: 1050 }],
        paymentMethod: "cash",
        paidPaise: 2100,
        createdBy: OWNER_A,
      }, raceCloud),
    ]);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const usage = await getPrescriptionDispensingUsage(TENANT_A, rx.id);
    expect(usage[0].alreadyDispensedQty).toBe(2);
    expect(usage[0].remainingAuthorizedQty).toBe(0);
  });

  it("validates GST notes thoroughly, Sec. 170 cash settlement, supplier invoice numbers, and purchase return actorId", async () => {
    asRole(OWNER_A, TENANT_A, "owner");

    expect(validateSupplierInvoiceNumber("SUP/26-27/001").valid).toBe(true);
    expect(validateSupplierInvoiceNumber("SUP$BAD").valid).toBe(false);
    expect(validateSupplierInvoiceNumber("A".repeat(41)).valid).toBe(false);

    const supplier = await addSupplier({
      tenantId: TENANT_A,
      name: "Apex Pharma",
      phone: "9876500000",
      openingBalancePaise: 0,
      createdBy: OWNER_A,
    });
    const med = await addMedicine({
      tenantId: TENANT_A,
      name: "Paracetamol OTC",
      schedule: "OTC",
      hsnCode: "300490",
      gstRateBps: 500,
      gstInclusive: true,
      status: "active",
    });
    const purchase = await createPurchase({
      tenantId: TENANT_A,
      supplierId: supplier.id,
      invoiceNumber: "SUP/2627/100",
      purchaseDate: Date.parse("2026-07-01"),
      supplyType: "intra_state",
      items: [
        {
          medicineId: med.id,
          batchNumber: "PM-1",
          expiryMonth: 12,
          expiryYear: 2029,
          quantity: 10,
          purchasePricePaise: 1000,
          mrpPaise: 1500,
          gstRateBps: 500,
          gstInclusive: false,
          hsnCode: "300490",
        },
      ],
      paidPaise: 10500,
      createdBy: OWNER_A,
    });

    // Purchase return writes actorId on every syncQueue entry it creates
    const preSyncIds = new Set((await localDb.syncQueue.toArray()).map((row) => row.id));
    await createPurchaseReturn({
      tenantId: TENANT_A,
      purchaseId: purchase.id,
      returnDate: "2026-07-05",
      items: [{ purchaseItemId: purchase.items[0].id, quantity: 1 }],
      reason: "Damaged pack",
      createdBy: OWNER_A,
    });
    const newSyncEntries = (await localDb.syncQueue.toArray()).filter((row) => !preSyncIds.has(row.id));
    expect(newSyncEntries.length).toBeGreaterThanOrEqual(6);
    for (const entry of newSyncEntries) {
      expect(entry.actorId).toBe(OWNER_A);
    }

    // Sec. 170 rounded cash settlement: exact total 1050 -> roundedTotal 1100 (or 1050 -> 1100 for 1050p? Use 1050 -> 1100! Wait: Math.round(10.50)=11 -> 1100p)
    const zeroTaxMed = await addMedicine({
      tenantId: TENANT_A,
      name: "Exempt Item",
      schedule: "OTC",
      hsnCode: "300490",
      gstRateBps: 0,
      gstInclusive: false,
      status: "active",
    });
    await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: zeroTaxMed.id,
        batchNumber: "EX-1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 1050,
        purchasePaise: 500,
        quantity: 5,
      },
      OWNER_A,
    );
    const roundedSale = await createSale({
      tenantId: TENANT_A,
      invoiceNumber: "INV/RND/1",
      saleDate: Date.parse("2026-07-05"),
      supplyType: "intra_state",
      items: [{ medicineId: zeroTaxMed.id, quantity: 1, unitPricePaise: 1050, gstRateBps: 0 }],
      paymentMethod: "cash",
      paidPaise: 1100, // Sec. 170 rounded cash settlement for ₹10.50
      createdBy: OWNER_A,
    });
    expect(roundedSale.totalPaise).toBe(1050);
    expect(roundedSale.roundOffPaise).toBe(50);
    expect(roundedSale.duePaise).toBe(0);

    // Malformed noteDate, noteDate < refDate, ₹0 note, wrong pairing, zero-tax GST charge, invalid returnId
    const baseCn = {
      tenantId: TENANT_A,
      noteType: "credit_note" as const,
      noteDate: "2026-07-06",
      referenceType: "sale" as const,
      referenceId: roundedSale.id,
      referenceInvoiceNumber: roundedSale.invoiceNumber,
      partyType: "customer" as const,
      partyName: "Walk-in Customer",
      supplyType: "intra_state" as const,
      taxableValuePaise: 500,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      reason: "Adjustment",
      createdBy: OWNER_A,
    };
    await expect(createGstNote({ ...baseCn, noteDate: "2026-02-30" })).rejects.toThrow(/valid calendar date|YYYY-MM-DD/i);
    await expect(createGstNote({ ...baseCn, noteDate: "2026-07-01" })).rejects.toThrow(/earlier|precede|before/i);
    await expect(createGstNote({ ...baseCn, taxableValuePaise: 0 })).rejects.toThrow(/zero|greater than zero|positive/i);
    await expect(
      createGstNote({
        ...baseCn,
        noteType: "debit_note",
        referenceType: "sale",
        partyType: "customer",
      }),
    ).rejects.toThrow(/purchase|supplier/i);
    await expect(createGstNote({ ...baseCn, supplyType: "inter_state" })).rejects.toThrow(/supply type|match/i);
    await expect(createGstNote({ ...baseCn, returnId: "missing-ret" })).rejects.toThrow(/return/i);
    await expect(
      createGstNote({ ...baseCn, cgstPaise: 12, sgstPaise: 13 }),
    ).rejects.toThrow(/zero|no gst|tax/i);

    // Quarantine batch blocks restockable return and restock purchase
    const qtBatch = (await localDb.batches.where("batchNumber").equals("EX-1").first())!;
    await updateBatchComplianceStatus(TENANT_A, qtBatch.id, "quarantined", "Moisture", OWNER_A);
    await expect(
      createSalesReturn({
        tenantId: TENANT_A,
        saleId: roundedSale.id,
        returnDate: "2026-07-06",
        items: [{ saleItemId: roundedSale.items[0].id, quantity: 1, restockable: true }],
        refundMethod: "cash",
        createdBy: OWNER_A,
      }),
    ).rejects.toThrow(/quarantined|recalled|expired/i);
  });

  it("enforces controlled pilot online atomic flow, retry idempotency, syncEngine quarantine, and atomic gstNoteNumbers reservation", async () => {
    asRole(OWNER_A, TENANT_A, "owner");
    const otcMed = await addMedicine({
      tenantId: TENANT_A,
      name: "Paracetamol OTC Pilot",
      schedule: "OTC",
      prescriptionRequired: false,
      gstRateBps: 500,
      gstInclusive: true,
      createdBy: OWNER_A,
    });
    await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: otcMed.id,
        batchNumber: "OTC-P1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 1050,
        purchasePaise: 500,
        quantity: 20,
      },
      OWNER_A,
    );

    // 1. Ordinary OTC offline sale continues to work & enqueues sync normally
    const otcSale = await createSale({
      tenantId: TENANT_A,
      invoiceNumber: "INV/OTC/P1",
      saleDate: Date.parse("2026-12-25"),
      items: [{ medicineId: otcMed.id, quantity: 1, unitPricePaise: 1050 }],
      paymentMethod: "cash",
      paidPaise: 1050,
      createdBy: OWNER_A,
    });
    expect(otcSale.cloudAuthStatus).toBe("local_unrestricted");

    // 2. Setup restricted H1 med, verified licence, Rx
    const h1Med = await addMedicine({
      tenantId: TENANT_A,
      name: "Azithromycin H1 Pilot",
      schedule: "H1",
      prescriptionRequired: true,
      gstRateBps: 500,
      gstInclusive: true,
      createdBy: OWNER_A,
    });
    const h1Batch = await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: h1Med.id,
        batchNumber: "H1-P1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 10500,
        purchasePaise: 6000,
        quantity: 10,
      },
      OWNER_A,
    );
    const lic = await addDrugLicence({
      tenantId: TENANT_A,
      licenceNumber: "BR-20-PILOT",
      category: "form_20",
      licenceType: "retail",
      issuingAuthority: "SDC",
      state: "Bihar",
      issueDate: "2024-01-01",
      validUntil: "2029-12-31",
      pharmacistName: "Dr. Pilot",
      pharmacistRegNo: "BR-PC-PILOT",
      pharmacistQualification: "B.Pharm",
      pharmacistUserId: PHARMACIST_A,
      createdBy: OWNER_A,
    });
    await verifyDrugLicencePharmacist(TENANT_A, lic.id, "manually_verified", "Verified", OWNER_A);
    const rx = await addPrescription({
      tenantId: TENANT_A,
      referenceNumber: "RX-PILOT-1",
      prescriptionDate: "2026-12-20",
      validUntil: "2027-01-31",
      doctorName: "Dr. Rao",
      patientName: "Pilot Patient",
      items: [{ medicineId: h1Med.id, medicineName: h1Med.name, prescribedQuantity: 3 }],
      allowRefill: false,
      createdBy: OWNER_A,
    });

    asRole(PHARMACIST_A, TENANT_A, "pharmacist");
    const stableIds = createStableSaleIds();
    const restrictedInput: CreateSaleInput = {
      tenantId: TENANT_A,
      invoiceNumber: "INV/H1/PILOT1",
      saleDate: Date.parse("2026-12-25"),
      prescriptionId: rx.id,
      items: [{ medicineId: h1Med.id, quantity: 1, unitPricePaise: 10500 }],
      paymentMethod: "cash",
      paidPaise: 10500,
      createdBy: PHARMACIST_A,
    };

    // 3. Cloud failure MUST leave zero local sale/register rows & NOT deduct local stock
    let attempts = 0;
    const preQueueCount = await localDb.syncQueue.count();
    await expect(
      createRestrictedSaleOnline(restrictedInput, {
        isOnline: true,
        stableIds,
        commitToCloud: async () => {
          attempts += 1;
          throw new Error("Simulated Firestore network timeout");
        },
      }),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof RestrictedSaleError &&
        err.stage === "cloud_commit" &&
        err.cloudCommitted === false &&
        err.stableIds?.saleId === stableIds.saleId,
    );
    expect(await localDb.sales.get(stableIds.saleId)).toBeUndefined();
    expect((await localDb.batches.get(h1Batch.id))?.quantity).toBe(10);
    expect(await localDb.restrictedRegister.where("saleId").equals(stableIds.saleId).count()).toBe(0);

    // 4. Retry with SAME stableIds succeeds, persists locally as cloud_verified,
    //    and adds ZERO separate-doc syncQueue entries!
    const cloudDouble = createSerializedCloudCommitDouble();
    const retryRes = await createRestrictedSaleOnline(restrictedInput, {
      isOnline: true,
      stableIds,
      commitToCloud: cloudDouble.commitToCloud,
    });
    expect(attempts).toBe(1);
    expect(retryRes.sale.id).toBe(stableIds.saleId);
    expect(retryRes.sale.cloudAuthStatus).toBe("cloud_verified");
    expect(retryRes.commitStatus).toBe("committed");
    expect((await localDb.batches.get(h1Batch.id))?.quantity).toBe(9);
    expect(await localDb.syncQueue.count()).toBe(preQueueCount);
    expect(await localDb.restrictedRegister.where("saleId").equals(stableIds.saleId).count()).toBe(1);

    // Re-running persistCommittedRestrictedSaleLocally is safely idempotent
    const fakeBundle = {
      sale: retryRes.sale,
      saleItems: retryRes.sale.items,
      updatedBatches: [(await localDb.batches.get(h1Batch.id))!],
      stockMovements: [],
      registerEntries: [],
      complianceAudits: [],
      hasRestrictedOrRxItems: true,
      prescriptionId: rx.id,
    };
    await expect(persistCommittedRestrictedSaleLocally(fakeBundle)).resolves.toMatchObject({
      id: stableIds.saleId,
    });

    // 5. syncEngine quarantines stray restrictedRegister, pending restricted sale, and restricted saleItem
    asRole(OWNER_A, TENANT_A, "owner");
    const now = Date.now();
    await localDb.syncQueue.bulkAdd([
      {
        id: "stray-reg",
        operationId: "op-stray-reg",
        tenantId: TENANT_A,
        entity: "restrictedRegister",
        recordId: "reg-stray",
        operation: "create",
        payload: { id: "reg-stray", tenantId: TENANT_A },
        status: "pending",
        attempts: 0,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "stray-sale",
        operationId: "op-stray-sale",
        tenantId: TENANT_A,
        entity: "sale",
        recordId: "sale-stray",
        operation: "create",
        payload: { id: "sale-stray", tenantId: TENANT_A, cloudAuthStatus: "pending_cloud_verification" },
        status: "pending",
        attempts: 0,
        createdAt: now + 1,
        updatedAt: now + 1,
      },
      {
        id: "stray-item",
        operationId: "op-stray-item",
        tenantId: TENANT_A,
        entity: "saleItem",
        recordId: "si-stray",
        operation: "create",
        payload: { id: "si-stray", tenantId: TENANT_A, schedule: "H1" },
        status: "pending",
        attempts: 0,
        createdAt: now + 2,
        updatedAt: now + 2,
      },
    ]);

    // 6. Create GST credit note and verify syncEngine reserves gstNoteNumbers atomically & blocks duplicates
    const note = await createGstNote({
      tenantId: TENANT_A,
      noteType: "credit_note",
      noteDate: "2026-12-26",
      referenceType: "sale",
      referenceId: otcSale.id,
      referenceInvoiceNumber: otcSale.invoiceNumber,
      partyType: "customer",
      partyName: otcSale.customerName,
      supplyType: "intra_state",
      taxableValuePaise: 500,
      cgstPaise: 12,
      sgstPaise: 13,
      igstPaise: 0,
      reason: "Pilot partial credit",
      createdBy: OWNER_A,
    });
    const reservedKeys = new Map<string, string>();
    const fakeAdapter: CloudSyncAdapter = {
      async getDocument() { return null; },
      async createDocumentIfAbsent() { return { status: "created" }; },
      async commitGstNoteWithNumberReservation(_path, _data, _hash, reservation) {
        if (reservedKeys.has(reservation.numberKey)) {
          return {
            status: "conflict",
            reason: `Duplicate GST note number ${reservation.noteNumber}`,
            remoteData: {},
          };
        }
        reservedKeys.set(reservation.numberKey, reservation.noteId);
        return { status: "created" };
      },
      async updateDocumentSafe() { return { status: "updated" }; },
      async deleteDocument() {},
    };

    const syncRes = await syncPendingOperations(TENANT_A, {
      adapter: fakeAdapter,
      skipSessionCheck: true,
    });
    expect(syncRes.conflicts).toBeGreaterThanOrEqual(3);
    const expectedKey = buildGstNoteNumberKey(note.noteType, note.financialYear, note.noteNumber);
    expect(reservedKeys.get(expectedKey)).toBe(note.id);
    expect((await localDb.syncQueue.get("stray-reg"))?.status).toBe("failed");
    expect((await localDb.syncQueue.get("stray-sale"))?.status).toBe("failed");
    expect((await localDb.syncQueue.get("stray-item"))?.status).toBe("failed");

    // Second device attempting same noteNumber (even lowercase) hits conflict!
    await localDb.syncQueue.add({
      id: "dup-note-op",
      operationId: "op-dup-note",
      tenantId: TENANT_A,
      entity: "gstNote",
      recordId: "note-other-device",
      operation: "create",
      payload: {
        ...note,
        id: "note-other-device",
        noteNumber: note.noteNumber.toLowerCase(),
      },
      status: "pending",
      attempts: 0,
      createdAt: now + 10,
      updatedAt: now + 10,
    });
    const dupRes = await syncPendingOperations(TENANT_A, {
      adapter: fakeAdapter,
      skipSessionCheck: true,
    });
    expect(dupRes.conflicts).toBe(1);
    expect((await localDb.syncQueue.get("dup-note-op"))?.lastError).toMatch(/duplicate/i);
  });
});

describe("Phase 3 — Final Pilot Blocker Controls (Durable Recovery, Cashier Rx, Sch. G Audit, Cloud Prerequisites)", () => {
  it("persists durable IndexedDB recovery immediately after cloud commit, recovers across reload idempotently, and blocks cashiers on all prescriptionRequired sales", async () => {
    asRole(OWNER_A, TENANT_A, "owner");

    const otcMed = await addMedicine({
      tenantId: TENANT_A,
      name: "Electral Sachet",
      schedule: "OTC",
      prescriptionRequired: false,
      gstRateBps: 500,
      gstInclusive: true,
      createdBy: OWNER_A,
    });
    await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: otcMed.id,
        batchNumber: "OTC-R1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 2100,
        purchasePaise: 1200,
        quantity: 10,
      },
      OWNER_A,
    );

    const schGMed = await addMedicine({
      tenantId: TENANT_A,
      name: "Metformin 500 SR",
      schedule: "G",
      prescriptionRequired: true,
      gstRateBps: 500,
      gstInclusive: true,
      createdBy: OWNER_A,
    });
    const schGBatch = await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: schGMed.id,
        batchNumber: "G-R1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 10500,
        purchasePaise: 6000,
        quantity: 10,
      },
      OWNER_A,
    );

    const schC1RxMed = await addMedicine({
      tenantId: TENANT_A,
      name: "Insulin Pen C1",
      schedule: "C1",
      prescriptionRequired: true,
      gstRateBps: 500,
      gstInclusive: true,
      createdBy: OWNER_A,
    });
    await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: schC1RxMed.id,
        batchNumber: "C1-R1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 21000,
        purchasePaise: 15000,
        quantity: 5,
      },
      OWNER_A,
    );

    const otcRxMed = await addMedicine({
      tenantId: TENANT_A,
      name: "Prescription OTC Drop",
      schedule: "OTC",
      prescriptionRequired: true,
      gstRateBps: 500,
      gstInclusive: true,
      createdBy: OWNER_A,
    });
    await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: otcRxMed.id,
        batchNumber: "OTCRX-1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 5250,
        purchasePaise: 3000,
        quantity: 5,
      },
      OWNER_A,
    );

    const h1Med = await addMedicine({
      tenantId: TENANT_A,
      name: "Cefixime H1",
      schedule: "H1",
      prescriptionRequired: true,
      gstRateBps: 500,
      gstInclusive: true,
      createdBy: OWNER_A,
    });
    const h1Batch = await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: h1Med.id,
        batchNumber: "H1-REC-1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 10500,
        purchasePaise: 6000,
        quantity: 10,
      },
      OWNER_A,
    );

    const lic = await addDrugLicence({
      tenantId: TENANT_A,
      licenceNumber: "BR-20-REC",
      category: "form_20",
      licenceType: "retail",
      issuingAuthority: "SDC",
      state: "Bihar",
      issueDate: "2024-01-01",
      validUntil: "2029-12-31",
      pharmacistName: "Dr. Rec",
      pharmacistRegNo: "BR-PC-REC1",
      pharmacistQualification: "B.Pharm",
      pharmacistUserId: PHARMACIST_A,
      createdBy: OWNER_A,
    });
    await verifyDrugLicencePharmacist(TENANT_A, lic.id, "manually_verified", "Verified", OWNER_A);

    const rx = await addPrescription({
      tenantId: TENANT_A,
      referenceNumber: "RX-REC-1",
      prescriptionDate: "2026-12-20",
      validUntil: "2027-02-28",
      doctorName: "Dr. Clinical",
      patientName: "Confidential Patient",
      items: [
        { medicineId: schGMed.id, medicineName: schGMed.name, prescribedQuantity: 4 },
        { medicineId: schC1RxMed.id, medicineName: schC1RxMed.name, prescribedQuantity: 2 },
        { medicineId: otcRxMed.id, medicineName: otcRxMed.name, prescribedQuantity: 2 },
        { medicineId: h1Med.id, medicineName: h1Med.name, prescribedQuantity: 4 },
      ],
      allowRefill: false,
      createdBy: OWNER_A,
    });

    // 1. Cashier CAN sell non-prescription OTC, but is BLOCKED on ALL prescriptionRequired medicines (G, C1, OTC+Rx, H1)
    asRole(CASHIER_A, TENANT_A, "cashier");
    const cashierOtc = await createSale({
      tenantId: TENANT_A,
      invoiceNumber: "INV/CASH/OTC1",
      saleDate: Date.parse("2026-12-25"),
      items: [{ medicineId: otcMed.id, quantity: 1, unitPricePaise: 2100 }],
      paymentMethod: "cash",
      paidPaise: 2100,
      createdBy: CASHIER_A,
    });
    expect(cashierOtc.cloudAuthStatus).toBe("local_unrestricted");

    for (const [idx, rxMed] of [schGMed, schC1RxMed, otcRxMed].entries()) {
      await expect(
        createSale({
          tenantId: TENANT_A,
          invoiceNumber: `INV/CF/${idx + 1}`,
          saleDate: Date.parse("2026-12-25"),
          prescriptionId: rx.id,
          items: [{ medicineId: rxMed.id, quantity: 1, unitPricePaise: 5250 }],
          paymentMethod: "cash",
          paidPaise: 5250,
          createdBy: CASHIER_A,
        }),
      ).rejects.toThrow(/role|cashier|pharmacist/i);

      await expect(
        createRestrictedSaleOnline(
          {
            tenantId: TENANT_A,
            invoiceNumber: `INV/CO/${idx + 1}`,
            saleDate: Date.parse("2026-12-25"),
            prescriptionId: rx.id,
            items: [{ medicineId: rxMed.id, quantity: 1, unitPricePaise: 5250 }],
            paymentMethod: "cash",
            paidPaise: 5250,
            createdBy: CASHIER_A,
          },
          {
            isOnline: true,
            commitToCloud: async () => ({ status: "committed", saleId: "should-not-run" }),
          },
        ),
      ).rejects.toThrow(/role|cashier|pharmacist/i);
    }

    // 2. Schedule G (prescriptionRequired) sale produces immutable non-sensitive sale/create audit log
    asRole(PHARMACIST_A, TENANT_A, "pharmacist");
    const cloudDouble = createSerializedCloudCommitDouble();
    let capturedAuditPayload: Record<string, unknown>[] = [];
    const schGSale = await createRestrictedSaleOnline(
      {
        tenantId: TENANT_A,
        invoiceNumber: "INV/G/AUDIT1",
        saleDate: Date.parse("2026-12-25"),
        prescriptionId: rx.id,
        items: [{ medicineId: schGMed.id, quantity: 2, unitPricePaise: 10500 }],
        paymentMethod: "cash",
        paidPaise: 21000,
        createdBy: PHARMACIST_A,
      },
      {
        isOnline: true,
        commitToCloud: async (payload) => {
          capturedAuditPayload = (payload.auditLogs ?? []) as unknown as Record<string, unknown>[];
          return cloudDouble.commitToCloud(payload);
        },
      },
    );
    expect(schGSale.sale.cloudAuthStatus).toBe("cloud_verified");
    expect((await localDb.batches.get(schGBatch.id))?.quantity).toBe(8);
    expect(capturedAuditPayload.some((a) => a.entity === "sale" && a.action === "create")).toBe(true);

    const localSaleAudits = await localDb.auditLogs
      .where("tenantId")
      .equals(TENANT_A)
      .filter((a) => a.entity === "sale" && a.entityId === schGSale.sale.id)
      .toArray();
    expect(localSaleAudits).toHaveLength(1);
    expect(localSaleAudits[0].action).toBe("create");
    expect(localSaleAudits[0].performedBy).toBe(PHARMACIST_A);
    expect(localSaleAudits[0].metadata).toMatchObject({
      invoiceNumber: "INV/G/AUDIT1",
      saleId: schGSale.sale.id,
      itemCount: 1,
      prescriptionRequired: true,
      hasRestrictedRegister: false,
      schedulesPresent: ["G"],
      totalPaise: 21000,
    });
    const auditJson = JSON.stringify(localSaleAudits[0]);
    expect(auditJson).not.toContain("Confidential Patient");
    expect(auditJson).not.toContain("Dr. Clinical");
    expect(auditJson).not.toContain("RX-REC-1");
    expect(localSaleAudits[0].metadata).not.toHaveProperty("prescriptionId");

    // 3. Durable IndexedDB recovery: cloud commit succeeds + local save fails -> persisted in recoveryDb -> reload recovery -> idempotent & clears only after verified persistence
    const stableIds = createStableSaleIds();
    await expect(
      createRestrictedSaleOnline(
        {
          tenantId: TENANT_A,
          invoiceNumber: "INV/H1/REC1",
          saleDate: Date.parse("2026-12-25"),
          prescriptionId: rx.id,
          items: [{ medicineId: h1Med.id, quantity: 2, unitPricePaise: 10500 }],
          paymentMethod: "cash",
          paidPaise: 21000,
          createdBy: PHARMACIST_A,
        },
        {
          isOnline: true,
          stableIds,
          commitToCloud: cloudDouble.commitToCloud,
          persistLocally: async () => {
            throw new Error("Simulated IndexedDB quota error");
          },
        },
      ),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof RestrictedSaleError &&
        err.stage === "local_persist" &&
        err.cloudCommitted === true &&
        err.saleId === stableIds.saleId,
    );

    expect(await localDb.sales.get(stableIds.saleId)).toBeUndefined();
    const pendingList = await listPendingRestrictedRecoveries(TENANT_A, PHARMACIST_A);
    expect(pendingList).toHaveLength(1);
    expect(pendingList[0].id).toBe(stableIds.saleId);
    expect(pendingList[0].invoiceNumber).toBe("INV/H1/REC1");
    expect(pendingList[0].recoveryAttempts).toBe(1);
    expect(pendingList[0].lastError).toContain("Simulated IndexedDB quota error");

    // Simulated verification failure (persistLocally returns without actually saving sale/items) MUST NOT delete recovery record
    await expect(
      recoverPendingRestrictedSaleLocally(TENANT_A, PHARMACIST_A, stableIds.saleId, {
        persistLocally: async () => pendingList[0].bundle.sale,
      }),
    ).rejects.toThrow(/verification failed/i);
    const afterBadVerify = await getPendingRestrictedRecoveryById(stableIds.saleId);
    expect(afterBadVerify?.recoveryAttempts).toBe(2);

    // Real recovery after reload succeeds, verifies local sale + items + register + audit, and clears recoveryDb
    const recovered = await recoverPendingRestrictedSaleLocally(
      TENANT_A,
      PHARMACIST_A,
      stableIds.saleId,
    );
    expect(recovered.alreadySavedLocally).toBe(false);
    expect(recovered.sale.cloudAuthStatus).toBe("cloud_verified");
    expect(await getPendingRestrictedRecoveries(TENANT_A, PHARMACIST_A)).toHaveLength(0);
    expect((await localDb.sales.get(stableIds.saleId))?.cloudAuthStatus).toBe("cloud_verified");
    expect(await localDb.saleItems.where("[tenantId+saleId]").equals([TENANT_A, stableIds.saleId]).count()).toBe(1);
    expect(await localDb.restrictedRegister.where("saleId").equals(stableIds.saleId).count()).toBe(1);
    expect((await localDb.batches.get(h1Batch.id))?.quantity).toBe(8);

    // Duplicate retry of persistCommittedRestrictedSaleLocally is strictly idempotent (zero duplicate items/stock decrement)
    await expect(
      persistCommittedRestrictedSaleLocally(pendingList[0].bundle),
    ).resolves.toMatchObject({ id: stableIds.saleId });
    expect((await localDb.batches.get(h1Batch.id))?.quantity).toBe(8);
    expect(await localDb.saleItems.where("[tenantId+saleId]").equals([TENANT_A, stableIds.saleId]).count()).toBe(1);
    await expect(
      recoverPendingRestrictedSaleLocally(TENANT_A, PHARMACIST_A, stableIds.saleId),
    ).rejects.toThrow(/not found/i);

    // 4. ensureRestrictedSaleCloudPrerequisites triggers immediate sync when missing/stale & fails closed if unready
    const serverDocs = new Map<string, Record<string, unknown>>([
      [`tenants/${TENANT_A}/prescriptions/${rx.id}`, { id: rx.id, tenantId: TENANT_A }],
      [
        `tenants/${TENANT_A}/drugLicences/${lic.id}`,
        {
          id: lic.id,
          tenantId: TENANT_A,
          pharmacistVerificationStatus: "unverified",
          updatedAt: lic.updatedAt - 1000,
        },
      ],
      [
        `tenants/${TENANT_A}/medicines/${h1Med.id}`,
        { id: h1Med.id, tenantId: TENANT_A, updatedAt: h1Med.updatedAt },
      ],
    ]);
    let syncedImmediately = 0;
    const readyRes = await ensureRestrictedSaleCloudPrerequisites(
      null,
      {
        tenantId: TENANT_A,
        prescriptionId: rx.id,
        prescriptionReference: rx.referenceNumber,
        medicines: [{ id: h1Med.id, label: h1Med.name, updatedAt: h1Med.updatedAt }],
        batches: [{ id: h1Batch.id, label: h1Batch.batchNumber, updatedAt: h1Batch.updatedAt }],
        drugLicences: [{ id: lic.id, label: lic.licenceNumber, updatedAt: lic.updatedAt }],
      },
      {
        readServerDoc: async (path) => serverDocs.get(path) ?? null,
        triggerSync: async () => {
          syncedImmediately += 1;
          serverDocs.set(`tenants/${TENANT_A}/drugLicences/${lic.id}`, {
            id: lic.id,
            tenantId: TENANT_A,
            pharmacistVerificationStatus: "manually_verified",
            updatedAt: lic.updatedAt,
          });
          serverDocs.set(`tenants/${TENANT_A}/batches/${h1Batch.id}`, {
            id: h1Batch.id,
            tenantId: TENANT_A,
            updatedAt: h1Batch.updatedAt,
          });
          return {
            processed: 2,
            synced: 2,
            conflicts: 0,
            failed: 0,
            skippedUnauthorized: 0,
            skippedOffline: false,
            skippedConcurrent: false,
            errors: [],
          };
        },
      },
    );
    expect(syncedImmediately).toBe(1);
    expect(readyRes.status).toBe("ready");
    expect(readyRes.syncedNow).toBe(true);

    // Fails closed if server still shows unverified/missing after sync flush
    await expect(
      ensureRestrictedSaleCloudPrerequisites(
        null,
        {
          tenantId: TENANT_A,
          prescriptionId: rx.id,
          medicines: [{ id: h1Med.id, label: h1Med.name, updatedAt: h1Med.updatedAt }],
          batches: [{ id: h1Batch.id, label: h1Batch.batchNumber, updatedAt: h1Batch.updatedAt }],
          drugLicences: [{ id: lic.id, label: lic.licenceNumber, updatedAt: lic.updatedAt }],
        },
        {
          readServerDoc: async (path) =>
            path.includes("drugLicences")
              ? {
                  id: lic.id,
                  tenantId: TENANT_A,
                  pharmacistVerificationStatus: "unverified",
                  updatedAt: lic.updatedAt,
                }
              : serverDocs.get(path) ?? null,
          triggerSync: async () => ({
            processed: 0,
            synced: 0,
            conflicts: 0,
            failed: 0,
            skippedUnauthorized: 0,
            skippedOffline: false,
            skippedConcurrent: false,
            errors: [],
          }),
        },
      ),
    ).rejects.toThrow(/Cloud prerequisites are not ready.*verification is not active/i);
  });
});

describe("Phase 3 — Final Security & Recovery Gap Remediation", () => {
  it("enforces fail-closed Schedule G/C/C1 Rx policy across medicine CRUD, lookupByBarcode, backup restore, and sales", async () => {
    asRole(PHARMACIST_A, TENANT_A, "pharmacist");

    // 1. Omitting prescriptionRequired on G / C / C1 must fail closed
    for (const sched of ["G", "C", "C1"] as const) {
      await expect(
        addMedicine({
          tenantId: TENANT_A,
          name: `Unclassified ${sched}`,
          schedule: sched,
          status: "active",
        }),
      ).rejects.toThrow(/explicit prescription policy/i);
    }

    // 2. Pharmacist CANNOT mark G/C/C1 as non-prescription
    await expect(
      addMedicine({
        tenantId: TENANT_A,
        name: "Pharmacist G OTC Attempt",
        schedule: "G",
        prescriptionRequired: false,
        classificationDecisionReason: "Trying to bypass",
        status: "active",
      }),
    ).rejects.toThrow(/owner or manager/i);

    // Pharmacist CAN add G/C/C1 with prescriptionRequired: true
    const gRxMed = await addMedicine({
      tenantId: TENANT_A,
      name: "Glimepiride G Rx",
      schedule: "G",
      prescriptionRequired: true,
      barcode: "8901234500011",
      gstRateBps: 500,
      gstInclusive: true,
      status: "active",
    });

    // Pharmacist CANNOT downgrade G -> OTC (Schedule G rank > OTC rank) or G Rx -> false
    await expect(
      updateMedicine(TENANT_A, gRxMed.id, {
        schedule: "OTC",
        prescriptionRequired: false,
        classificationDecisionReason: "Pharmacist downgrade",
      }),
    ).rejects.toThrow(/owner or manager/i);

    // 3. Owner/manager MUST provide classificationDecisionReason to approve non-Rx G/C/C1
    asRole(OWNER_A, TENANT_A, "owner");
    await expect(
      addMedicine({
        tenantId: TENANT_A,
        name: "Schedule C Without Reason",
        schedule: "C",
        prescriptionRequired: false,
        status: "active",
      }),
    ).rejects.toThrow(/classificationDecisionReason/i);

    const gNonRxMed = await addMedicine({
      tenantId: TENANT_A,
      name: "Approved G Non-Rx Supplement",
      schedule: "G",
      prescriptionRequired: false,
      classificationDecisionReason: "Labelled non-Rx OTC digestive aid per formulation check",
      gstRateBps: 500,
      gstInclusive: true,
      status: "active",
    });
    expect(gNonRxMed.prescriptionRequired).toBe(false);
    expect(gNonRxMed.classificationReviewedBy).toBe(OWNER_A);
    expect(typeof gNonRxMed.classificationReviewedAt).toBe("number");

    const createAudits = await localDb.auditLogs
      .where("tenantId")
      .equals(TENANT_A)
      .filter((a) => a.entity === "medicine" && a.entityId === gNonRxMed.id)
      .toArray();
    expect(createAudits).toHaveLength(1);
    expect(createAudits[0].metadata).toMatchObject({
      schedule: "G",
      prescriptionRequired: false,
      classificationReviewedBy: OWNER_A,
    });

    // Owner CAN downgrade G -> OTC with explicit reason
    const gDowngradeMed = await addMedicine({
      tenantId: TENANT_A,
      name: "Downgrade Candidate G",
      schedule: "G",
      prescriptionRequired: true,
      status: "active",
    });
    const downgraded = await updateMedicine(TENANT_A, gDowngradeMed.id, {
      schedule: "OTC",
      prescriptionRequired: false,
      classificationDecisionReason: "Updated formulation exempt per CDSCO review",
    });
    expect(downgraded.schedule).toBe("OTC");
    expect(downgraded.prescriptionRequired).toBe(false);
    expect(downgraded.classificationReviewedBy).toBe(OWNER_A);

    const gBatch = await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: gRxMed.id,
        batchNumber: "BG-FC-1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 5250,
        purchasePaise: 3000,
        quantity: 10,
      },
      OWNER_A,
    );
    expect(gBatch.quantity).toBe(10);

    // 4. Legacy/omitted prescriptionRequired on Schedule G in DB fails closed in lookupByBarcode and sales
    await localDb.medicines.put({
      ...gRxMed,
      prescriptionRequired: undefined,
    });
    const lookupRes = await lookupByBarcode(TENANT_A, "8901234500011");
    expect(lookupRes).not.toBeNull();
    expect(lookupRes!.matchedBy).toBe("medicine_barcode");
    expect(lookupRes!.prescriptionRequired).toBe(true);

    // Cashier blocked from selling unclassified Schedule G (even via createSale)
    asRole(CASHIER_A, TENANT_A, "cashier");
    await expect(
      createSale({
        tenantId: TENANT_A,
        invoiceNumber: "INV/G/LEGACY",
        saleDate: Date.parse("2026-12-25"),
        items: [{ medicineId: gRxMed.id, quantity: 1, unitPricePaise: 5250 }],
        paymentMethod: "cash",
        paidPaise: 5250,
        createdBy: CASHIER_A,
      }),
    ).rejects.toThrow(/role|cashier|pharmacist/i);

    // Even pharmacist cannot sell unclassified Schedule G via offline OTC createSale
    asRole(PHARMACIST_A, TENANT_A, "pharmacist");
    await expect(
      createSale({
        tenantId: TENANT_A,
        invoiceNumber: "INV/G/OFFLINE",
        saleDate: Date.parse("2026-12-25"),
        items: [{ medicineId: gRxMed.id, quantity: 1, unitPricePaise: 5250 }],
        paymentMethod: "cash",
        paidPaise: 5250,
        createdBy: PHARMACIST_A,
      }),
    ).rejects.toThrow(/prescription|online/i);

    // Cashier CAN sell owner-approved non-Rx Schedule G with explicit classificationDecisionReason
    await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: gNonRxMed.id,
        batchNumber: "BG-NONRX-1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 2100,
        purchasePaise: 1000,
        quantity: 5,
      },
      PHARMACIST_A,
    );
    asRole(CASHIER_A, TENANT_A, "cashier");
    const nonRxSale = await createSale({
      tenantId: TENANT_A,
      invoiceNumber: "INV/G/NONRX",
      saleDate: Date.parse("2026-12-25"),
      items: [{ medicineId: gNonRxMed.id, quantity: 1, unitPricePaise: 2100 }],
      paymentMethod: "cash",
      paidPaise: 2100,
      createdBy: CASHIER_A,
    });
    expect(nonRxSale.cloudAuthStatus).toBe("local_unrestricted");

    // 5. Backup restore normalizes unreviewed G/C/C1 to prescriptionRequired: true and rejects H/H1/X=false
    asRole(OWNER_A, TENANT_A, "owner");
    const resignTestBackup = async (backup: StoreBackup): Promise<StoreBackup> => {
      const counts = Object.fromEntries(
        Object.entries(backup.data).map(([k, v]) => [k, v.length]),
      ) as NonNullable<StoreBackup["manifest"]>["recordCounts"];
      const sha256Checksum = await computeBackupChecksum({
        format: backup.format,
        schemaVersion: backup.schemaVersion,
        dbVersion: backup.dbVersion,
        tenantId: backup.tenantId,
        exportedAt: backup.exportedAt,
        recordCounts: counts,
        data: backup.data,
      });
      return {
        ...backup,
        manifest: backup.manifest
          ? {
              ...backup.manifest,
              recordCounts: counts,
              totalRecords: Object.values(counts).reduce((s, n) => s + n, 0),
              sha256Checksum,
            }
          : undefined,
      };
    };

    const snapshot = await createStoreBackup(TENANT_A);
    const parsedForUnreviewedG = parseStoreBackup(JSON.stringify(snapshot), TENANT_A);
    parsedForUnreviewedG.data.medicines = parsedForUnreviewedG.data.medicines.map((m) =>
      m.id === gNonRxMed.id
        ? {
            ...m,
            prescriptionRequired: false,
            classificationReviewedBy: undefined,
            classificationDecisionReason: undefined,
          }
        : m,
    );
    await restoreStoreBackup(TENANT_A, await resignTestBackup(parsedForUnreviewedG), {
      allowReplaceHistory: true,
    });
    const restoredMed = await localDb.medicines.get(gNonRxMed.id);
    expect(restoredMed?.prescriptionRequired).toBe(true);

    const parsedWithBadH = parseStoreBackup(JSON.stringify(snapshot), TENANT_A);
    parsedWithBadH.data.medicines = [
      ...parsedWithBadH.data.medicines,
      {
        id: "med-bad-h-restore",
        tenantId: TENANT_A,
        name: "Tampered Schedule H",
        schedule: "H",
        prescriptionRequired: false,
        status: "active",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    ];
    await expect(
      restoreStoreBackup(TENANT_A, await resignTestBackup(parsedWithBadH), {
        allowReplaceHistory: true,
      }),
    ).rejects.toThrow(/Schedule H.*cannot be marked non-prescription/i);
  });

  it("survives recovery-DB write failures via volatile in-memory recovery and repairs partial local persistence idempotently", async () => {
    asRole(OWNER_A, TENANT_A, "owner");
    const h1Med = await addMedicine({
      tenantId: TENANT_A,
      name: "Azithromycin Fault H1",
      schedule: "H1",
      prescriptionRequired: true,
      gstRateBps: 500,
      gstInclusive: true,
    });
    const h1Batch = await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: h1Med.id,
        batchNumber: "H1-FLT-1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 10500,
        purchasePaise: 6000,
        quantity: 10,
      },
      OWNER_A,
    );
    const lic = await addDrugLicence({
      tenantId: TENANT_A,
      licenceNumber: "BR-20-FLT",
      category: "form_20",
      licenceType: "retail",
      issuingAuthority: "SDC",
      state: "Bihar",
      issueDate: "2024-01-01",
      validUntil: "2029-12-31",
      pharmacistName: "Dr. Fault",
      pharmacistRegNo: "BR-PC-FLT1",
      pharmacistQualification: "B.Pharm",
      pharmacistUserId: PHARMACIST_A,
      createdBy: OWNER_A,
    });
    await verifyDrugLicencePharmacist(TENANT_A, lic.id, "manually_verified", "Verified", OWNER_A);
    const rx = await addPrescription({
      tenantId: TENANT_A,
      referenceNumber: "RX-FLT-1",
      prescriptionDate: "2026-12-20",
      validUntil: "2027-02-28",
      doctorName: "Dr. Sensitive",
      patientName: "Sensitive Patient",
      items: [{ medicineId: h1Med.id, medicineName: h1Med.name, prescribedQuantity: 6 }],
      allowRefill: false,
      createdBy: OWNER_A,
    });

    asRole(PHARMACIST_A, TENANT_A, "pharmacist");
    const cloudDouble = createSerializedCloudCommitDouble();

    // A. Fault injection: BOTH savePendingRestrictedRecovery (QuotaExceededError) AND persistLocally fail after cloud commit
    const putSpy = vi
      .spyOn(recoveryDb.pendingRestrictedRecoveries, "put")
      .mockRejectedValue(new DOMException("Simulated storage quota exceeded", "QuotaExceededError"));

    const volIds = createStableSaleIds();
    await expect(
      createRestrictedSaleOnline(
        {
          tenantId: TENANT_A,
          invoiceNumber: "INV/FLT/VOL1",
          saleDate: Date.parse("2026-12-25"),
          prescriptionId: rx.id,
          items: [{ medicineId: h1Med.id, quantity: 2, unitPricePaise: 10500 }],
          paymentMethod: "cash",
          paidPaise: 21000,
          createdBy: PHARMACIST_A,
        },
        {
          isOnline: true,
          stableIds: volIds,
          commitToCloud: cloudDouble.commitToCloud,
          persistLocally: async () => {
            throw new Error("Simulated localDb disk full");
          },
        },
      ),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof RestrictedSaleError &&
        err.cloudCommitted === true &&
        err.recoveryPersisted === false &&
        err.stage === "local_persist" &&
        /CLOUD COMMITTED — LOCAL RECOVERY REQUIRED/i.test(err.message) &&
        !/rejected/i.test(err.message) &&
        Boolean(err.bundle),
    );

    putSpy.mockRestore();

    // Cloud DID commit; volatile recovery is active and blocks sign-out
    expect(cloudDouble.committedSales.has(volIds.saleId)).toBe(true);
    const volList = getVolatileRestrictedRecoveries(TENANT_A);
    expect(volList).toHaveLength(1);
    expect(volList[0].id).toBe(volIds.saleId);
    const signOutVolCheck = await hasBlockingPendingRecoveryForSignOut({
      tenantId: TENANT_A,
      userId: PHARMACIST_A,
      role: "pharmacist",
    });
    expect(signOutVolCheck.blocked).toBe(true);
    expect(signOutVolCheck.volatileCount).toBe(1);

    // Reconcile volatile bundle locally WITHOUT a second cloud commit
    const volReconciled = await reconcileCommittedRestrictedSaleBundle(
      TENANT_A,
      volList[0].bundle,
    );
    expect(volReconciled.sale.id).toBe(volIds.saleId);
    expect(cloudDouble.committedSales.size).toBe(1);
    expect(getVolatileRestrictedRecoveries(TENANT_A)).toHaveLength(0);
    expect((await localDb.batches.get(h1Batch.id))?.quantity).toBe(8);

    // B. Partial local write repair: only sale row + 1 movement exists before crash -> verify returns false -> repair completes missing rows WITHOUT double decrementing stock
    const partialIds = createStableSaleIds();
    await createRestrictedSaleOnline(
      {
        tenantId: TENANT_A,
        invoiceNumber: "INV/FLT/PART1",
        saleDate: Date.parse("2026-12-25"),
        prescriptionId: rx.id,
        items: [{ medicineId: h1Med.id, quantity: 2, unitPricePaise: 10500 }],
        paymentMethod: "cash",
        paidPaise: 21000,
        createdBy: PHARMACIST_A,
      },
      {
        isOnline: true,
        stableIds: partialIds,
        commitToCloud: cloudDouble.commitToCloud,
      },
    );
    expect((await localDb.batches.get(h1Batch.id))?.quantity).toBe(6);

    const savedSale = (await localDb.sales.get(partialIds.saleId))!;
    const savedItems = await localDb.saleItems.where("[tenantId+saleId]").equals([TENANT_A, partialIds.saleId]).toArray();
    const savedMoves = await localDb.stockMovements
      .where("tenantId")
      .equals(TENANT_A)
      .filter((m) => m.referenceId === partialIds.saleId)
      .toArray();
    const savedRegs = await localDb.restrictedRegister.where("saleId").equals(partialIds.saleId).toArray();
    const savedAudits = await localDb.auditLogs
      .where("tenantId")
      .equals(TENANT_A)
      .filter((a) => a.entityId === partialIds.saleId || a.entityId === savedRegs[0].id)
      .toArray();
    const partialBundle = {
      sale: savedSale,
      saleItems: savedItems,
      updatedBatches: [(await localDb.batches.get(h1Batch.id))!],
      stockMovements: savedMoves,
      registerEntries: savedRegs,
      complianceAudits: savedAudits,
      hasRestrictedOrRxItems: true,
      prescriptionId: rx.id,
    };

    // Simulate crash after writing sales + stockMovements + batch decrement, but BEFORE writing saleItems, restrictedRegister, auditLogs
    await localDb.saleItems.bulkDelete(savedItems.map((i) => i.id));
    await localDb.restrictedRegister.bulkDelete(savedRegs.map((r) => r.id));
    await localDb.auditLogs.bulkDelete(savedAudits.map((a) => a.id));

    expect(await verifyCommittedRestrictedSaleLocally(partialBundle)).toBe(false);
    await persistCommittedRestrictedSaleLocally(partialBundle);
    expect(await verifyCommittedRestrictedSaleLocally(partialBundle)).toBe(true);
    // Batch quantity MUST still be 6 (NOT decremented a second time to 4 because stockMovement already existed!)
    expect((await localDb.batches.get(h1Batch.id))?.quantity).toBe(6);
    expect(await localDb.restrictedRegister.where("saleId").equals(partialIds.saleId).count()).toBe(1);
    expect(await localDb.saleItems.where("[tenantId+saleId]").equals([TENANT_A, partialIds.saleId]).count()).toBe(1);
  });

  it("enforces shared-terminal PII sanitization, owner/manager supervisor recovery attribution, non-deadlocking sign-out, and cross-tenant isolation", async () => {
    asRole(OWNER_A, TENANT_A, "owner");
    const hMed = await addMedicine({
      tenantId: TENANT_A,
      name: "Shared Terminal H Med",
      schedule: "H",
      prescriptionRequired: true,
      gstRateBps: 500,
      gstInclusive: true,
    });
    await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: hMed.id,
        batchNumber: "SH-1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 5250,
        purchasePaise: 3000,
        quantity: 10,
      },
      OWNER_A,
    );
    const lic = await addDrugLicence({
      tenantId: TENANT_A,
      licenceNumber: "BR-20-SH",
      category: "form_20",
      licenceType: "retail",
      issuingAuthority: "SDC",
      state: "Bihar",
      issueDate: "2024-01-01",
      validUntil: "2029-12-31",
      pharmacistName: "Dr. Shared",
      pharmacistRegNo: "BR-PC-SH1",
      pharmacistQualification: "B.Pharm",
      pharmacistUserId: PHARMACIST_A,
      createdBy: OWNER_A,
    });
    await verifyDrugLicencePharmacist(TENANT_A, lic.id, "manually_verified", "Verified", OWNER_A);
    const rx = await addPrescription({
      tenantId: TENANT_A,
      referenceNumber: "RX-SECRET-99",
      prescriptionDate: "2026-12-20",
      validUntil: "2027-02-28",
      doctorName: "Dr. Private Prescriber",
      patientName: "Confidential Patient Zero",
      items: [{ medicineId: hMed.id, medicineName: hMed.name, prescribedQuantity: 4 }],
      allowRefill: false,
      createdBy: OWNER_A,
    });

    asRole(PHARMACIST_A, TENANT_A, "pharmacist");
    const cloudDouble = createSerializedCloudCommitDouble();
    const saleIds = createStableSaleIds();

    await expect(
      createRestrictedSaleOnline(
        {
          tenantId: TENANT_A,
          invoiceNumber: "INV/SH/001",
          saleDate: Date.parse("2026-12-25"),
          prescriptionId: rx.id,
          items: [{ medicineId: hMed.id, quantity: 1, unitPricePaise: 5250 }],
          paymentMethod: "cash",
          paidPaise: 5250,
          createdBy: PHARMACIST_A,
        },
        {
          isOnline: true,
          stableIds: saleIds,
          commitToCloud: cloudDouble.commitToCloud,
          persistLocally: async () => {
            throw new Error("Simulated transient IDB failure");
          },
        },
      ),
    ).rejects.toThrow(/Retry Local Save/i);

    // 1. Original pharmacist cannot sign out cleanly while owning recoverable durable record
    const pharmSignOut = await hasBlockingPendingRecoveryForSignOut({
      tenantId: TENANT_A,
      userId: PHARMACIST_A,
      role: "pharmacist",
    });
    expect(pharmSignOut.blocked).toBe(true);

    // 2. Different pharmacist / cashier on shared terminal gets sanitized lock summary with ZERO PII and non-deadlocking warningOnly sign-out
    for (const [otherUid, otherRole] of [
      [CASHIER_A, "cashier"],
      [PHARMACIST_B, "pharmacist"],
    ] as const) {
      asRole(otherUid, TENANT_A, otherRole);
      const termState = await getPendingRecoveryTerminalState(TENANT_A, otherUid, otherRole);
      expect(termState.recoverableDurable).toHaveLength(0);
      expect(termState.blockedByOtherUserCount).toBe(1);
      expect(termState.summaries).toHaveLength(1);
      const summaryJson = JSON.stringify(termState.summaries);
      expect(summaryJson).not.toContain("Confidential Patient Zero");
      expect(summaryJson).not.toContain("Dr. Private Prescriber");
      expect(summaryJson).not.toContain("RX-SECRET-99");
      expect(termState.summaries[0]).toMatchObject({
        id: saleIds.saleId,
        invoiceNumber: "INV/SH/001",
        canCurrentUserRecover: false,
      });
      await expect(
        recoverPendingRestrictedSaleLocally(TENANT_A, otherUid, saleIds.saleId),
      ).rejects.toThrow(/not authorized/i);

      const otherSignOut = await hasBlockingPendingRecoveryForSignOut({
        tenantId: TENANT_A,
        userId: otherUid,
        role: otherRole,
      });
      expect(otherSignOut.blocked).toBe(false);
      expect(otherSignOut.warningOnly).toBe(true);
    }

    // 3. Cross-tenant owner CANNOT view or recover Tenant A's pending sale
    asRole(OWNER_B, TENANT_B, "owner");
    const tenantBState = await getPendingRecoveryTerminalState(TENANT_B, OWNER_B, "owner");
    expect(tenantBState.summaries).toHaveLength(0);
    await expect(
      recoverPendingRestrictedSaleLocally(TENANT_A, OWNER_B, saleIds.saleId),
    ).rejects.toThrow(/another store/i);

    // 4. Same-tenant manager supervisor recovery succeeds, preserves original actor attribution, and logs companion audit
    asRole(MANAGER_A, TENANT_A, "manager");
    const mgrState = await getPendingRecoveryTerminalState(TENANT_A, MANAGER_A, "manager");
    expect(mgrState.recoverableDurable).toHaveLength(1);
    expect(mgrState.summaries[0].isSupervisorRecovery).toBe(true);

    const mgrRecovered = await recoverPendingRestrictedSaleLocally(
      TENANT_A,
      MANAGER_A,
      saleIds.saleId,
    );
    expect(mgrRecovered.sale.createdBy).toBe(PHARMACIST_A);

    const reg = (await localDb.restrictedRegister.where("saleId").equals(saleIds.saleId).toArray())[0];
    expect(reg.dispensedBy).toBe(PHARMACIST_A);
    const mov = (
      await localDb.stockMovements
        .where("tenantId")
        .equals(TENANT_A)
        .filter((m) => m.referenceId === saleIds.saleId)
        .toArray()
    )[0];
    expect(mov.createdBy).toBe(PHARMACIST_A);

    const audits = await localDb.auditLogs
      .where("tenantId")
      .equals(TENANT_A)
      .filter((a) => a.entity === "sale" && a.entityId === saleIds.saleId)
      .toArray();
    const createAudit = audits.find((a) => a.action === "create");
    const supervisorAudit = audits.find((a) => a.action === "update");
    expect(createAudit?.performedBy).toBe(PHARMACIST_A);
    expect(supervisorAudit?.performedBy).toBe(MANAGER_A);
    expect(supervisorAudit?.metadata).toMatchObject({
      recoveryType: "supervisor_local_reconciliation",
      originalActorId: PHARMACIST_A,
    });
    expect(JSON.stringify(supervisorAudit)).not.toContain("Confidential Patient Zero");
    expect(JSON.stringify(supervisorAudit)).not.toContain("Dr. Private Prescriber");
    expect(JSON.stringify(supervisorAudit)).not.toContain("RX-SECRET-99");
  });

  it("scopes pharmacist prerequisite sync without failing drugLicence/expense ops and leaves cashier OTC batch ops pending for supervisor sync", async () => {
    asRole(OWNER_A, TENANT_A, "owner");
    const otcMed = await addMedicine({
      tenantId: TENANT_A,
      name: "Zinc OTC Tablet",
      schedule: "OTC",
      prescriptionRequired: false,
      gstRateBps: 500,
      gstInclusive: true,
    });
    const otcBatch = await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: otcMed.id,
        batchNumber: "ZN-OTC-1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 2100,
        purchasePaise: 1000,
        quantity: 20,
      },
      OWNER_A,
    );
    const lic = await addDrugLicence({
      tenantId: TENANT_A,
      licenceNumber: "BR-20-SCOPED",
      category: "form_20",
      licenceType: "retail",
      issuingAuthority: "SDC",
      state: "Bihar",
      issueDate: "2024-01-01",
      validUntil: "2029-12-31",
      pharmacistName: "Dr. Scope",
      pharmacistRegNo: "BR-PC-SC1",
      pharmacistQualification: "B.Pharm",
      pharmacistUserId: PHARMACIST_A,
      createdBy: OWNER_A,
    });
    await verifyDrugLicencePharmacist(TENANT_A, lic.id, "manually_verified", "Verified", OWNER_A);

    // Enqueue an unrelated expense op (cannot be synced by pharmacist/cashier)
    await localDb.syncQueue.add({
      id: "op-exp-1",
      operationId: "op-exp-1",
      tenantId: TENANT_A,
      entity: "expense",
      recordId: "exp-1",
      operation: "create",
      payload: { id: "exp-1", tenantId: TENANT_A, amountPaise: 1000 },
      status: "pending",
      attempts: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    const cloudDocs = new Map<string, Record<string, unknown>>();
    const recordingAdapter: CloudSyncAdapter = {
      async getDocument(path) {
        return cloudDocs.get(path) ?? null;
      },
      async createDocumentIfAbsent(path, data) {
        if (path.includes("drugLicences")) {
          throw Object.assign(new Error("Missing or insufficient permissions"), {
            code: "permission-denied",
          });
        }
        cloudDocs.set(path, data);
        return { status: "created" };
      },
      async updateDocumentSafe(path, data) {
        cloudDocs.set(path, data);
        return { status: "updated" };
      },
      async deleteDocument() {},
    };

    // 1. Pharmacist runs scoped prerequisite sync: drugLicence & expense remain cleanly pending (attempts: 0, NOT failed)
    asRole(PHARMACIST_A, TENANT_A, "pharmacist");
    const hMed = await addMedicine({
      tenantId: TENANT_A,
      name: "Azithromycin Scoped H",
      schedule: "H",
      prescriptionRequired: true,
      gstRateBps: 500,
      gstInclusive: true,
    });
    const hBatch = await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: hMed.id,
        batchNumber: "AZ-SC-1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 5250,
        purchasePaise: 3000,
        quantity: 10,
      },
      PHARMACIST_A,
    );
    const rx = await addPrescription({
      tenantId: TENANT_A,
      referenceNumber: "RX-SC-1",
      prescriptionDate: "2026-12-20",
      validUntil: "2027-02-28",
      doctorName: "Dr. Scope",
      patientName: "Patient Scope",
      items: [{ medicineId: hMed.id, medicineName: hMed.name, prescribedQuantity: 2 }],
      allowRefill: false,
      createdBy: PHARMACIST_A,
    });

    const prereqSync = await syncPendingOperations(TENANT_A, {
      adapter: recordingAdapter,
      actorRole: "pharmacist",
      allowedEntities: [...RESTRICTED_PREREQUISITE_ENTITIES],
      skipSessionCheck: true,
    });
    expect(prereqSync.failed).toBe(0);
    expect(prereqSync.skippedUnauthorized).toBeGreaterThanOrEqual(2);

    const pendingLicOps = await localDb.syncQueue
      .where("tenantId")
      .equals(TENANT_A)
      .filter((op) => op.entity === "drugLicence" || op.entity === "drugLicences")
      .toArray();
    expect(pendingLicOps.length).toBeGreaterThanOrEqual(1);
    expect(pendingLicOps.every((op) => op.status === "pending" && op.attempts === 0)).toBe(true);
    expect((await localDb.syncQueue.get("op-exp-1"))?.status).toBe("pending");
    expect((await localDb.syncQueue.get("op-exp-1"))?.attempts).toBe(0);

    // ensureRestrictedSaleCloudPrerequisites fails closed with actionable owner/manager prompt
    await expect(
      ensureRestrictedSaleCloudPrerequisites(
        null,
        {
          tenantId: TENANT_A,
          prescriptionId: rx.id,
          prescriptionReference: rx.referenceNumber,
          medicines: [{ id: hMed.id, label: hMed.name, updatedAt: hMed.updatedAt }],
          batches: [{ id: hBatch.id, label: hBatch.batchNumber, updatedAt: hBatch.updatedAt }],
          drugLicences: [{ id: lic.id, label: lic.licenceNumber, updatedAt: lic.updatedAt }],
        },
        {
          actorRole: "pharmacist",
          readServerDoc: async (path) => cloudDocs.get(path) ?? null,
          triggerSync: (tid) =>
            syncPendingOperations(tid, {
              adapter: recordingAdapter,
              actorRole: "pharmacist",
              allowedEntities: [...RESTRICTED_PREREQUISITE_ENTITIES],
              skipSessionCheck: true,
            }),
        },
      ),
    ).rejects.toThrow(/Owner or manager online sync is required to publish drug licence updates/i);

    // 2. Cashier creates offline OTC sale, then cashier syncs sale/items/movements while skipping batch op cleanly
    asRole(CASHIER_A, TENANT_A, "cashier");
    const cashierSale = await createSale({
      tenantId: TENANT_A,
      invoiceNumber: "INV/CASH/SC1",
      saleDate: Date.parse("2026-12-25"),
      items: [{ medicineId: otcMed.id, quantity: 2, unitPricePaise: 2100 }],
      paymentMethod: "cash",
      paidPaise: 4200,
      createdBy: CASHIER_A,
    });
    expect(cashierSale.cloudAuthStatus).toBe("local_unrestricted");
    expect((await localDb.batches.get(otcBatch.id))?.quantity).toBe(18);

    const cashierSync = await syncPendingOperations(TENANT_A, {
      adapter: recordingAdapter,
      actorRole: "cashier",
      skipSessionCheck: true,
    });
    expect(cashierSync.failed).toBe(0);
    expect(cashierSync.skippedUnauthorized).toBeGreaterThanOrEqual(1);
    expect(cloudDocs.has(`tenants/${TENANT_A}/sales/${cashierSale.id}`)).toBe(true);

    const pendingBatchOps = await localDb.syncQueue
      .where("tenantId")
      .equals(TENANT_A)
      .filter((op) => (op.entity === "batch" || op.entity === "batches") && op.recordId === otcBatch.id && op.status === "pending")
      .toArray();
    expect(pendingBatchOps.length).toBeGreaterThanOrEqual(1);
    expect(pendingBatchOps.every((op) => op.attempts === 0)).toBe(true);

    // 3. Owner online sync completes drugLicence, batches, and expense cleanly
    asRole(OWNER_A, TENANT_A, "owner");
    const ownerAdapter: CloudSyncAdapter = {
      ...recordingAdapter,
      async createDocumentIfAbsent(path, data) {
        cloudDocs.set(path, data);
        return { status: "created" };
      },
    };
    const ownerSync = await syncPendingOperations(TENANT_A, {
      adapter: ownerAdapter,
      actorRole: "owner",
      skipSessionCheck: true,
    });
    expect(ownerSync.failed).toBe(0);
    expect(ownerSync.skippedUnauthorized).toBe(0);
    expect(cloudDocs.has(`tenants/${TENANT_A}/drugLicences/${lic.id}`)).toBe(true);
    expect(cloudDocs.has(`tenants/${TENANT_A}/batches/${otcBatch.id}`)).toBe(true);
  });

  it("OBS-07: evaluates batch expiry, FEFO eligibility, and inventory summary strictly in IST across month-end, year-boundary, and leap years", async () => {
    asRole(OWNER_A, TENANT_A, "owner");

    // 1. Month-end / year-boundary in IST (Dec 31 23:59:59.999 IST == Dec 31 18:29:59.999 UTC)
    const dec2026 = { expiryYear: 2026, expiryMonth: 12 };
    const beforeIstYearEnd = Date.parse("2026-12-31T18:29:59.999Z"); // 2026-12-31 23:59:59.999 IST
    const afterIstYearEnd = Date.parse("2026-12-31T18:30:00.000Z");  // 2027-01-01 00:00:00.000 IST

    expect(getIstDateParts(beforeIstYearEnd)).toEqual({ year: 2026, month: 12, day: 31 });
    expect(formatIstDateKey(beforeIstYearEnd)).toBe("2026-12-31");
    expect(getIstDateParts(afterIstYearEnd)).toEqual({ year: 2027, month: 1, day: 1 });
    expect(formatIstDateKey(afterIstYearEnd)).toBe("2027-01-01");

    expect(isBatchExpired(dec2026, beforeIstYearEnd)).toBe(false);
    expect(getDaysToBatchExpiry(dec2026, beforeIstYearEnd)).toBe(0);
    expect(isBatchExpired(dec2026, afterIstYearEnd)).toBe(true);
    expect(getDaysToBatchExpiry(dec2026, afterIstYearEnd)).toBeLessThan(0);

    // 2. Leap year Feb 2024 vs non-leap Feb 2026 boundaries in IST
    const feb2024 = { expiryYear: 2024, expiryMonth: 2 };
    const beforeLeapEnd = Date.parse("2024-02-29T18:29:59.999Z"); // 2024-02-29 23:59:59.999 IST
    const afterLeapEnd = Date.parse("2024-02-29T18:30:00.000Z");  // 2024-03-01 00:00:00.000 IST
    expect(isBatchExpired(feb2024, beforeLeapEnd)).toBe(false);
    expect(getDaysToBatchExpiry(feb2024, beforeLeapEnd)).toBe(0);
    expect(isBatchExpired(feb2024, afterLeapEnd)).toBe(true);

    const feb2026 = { expiryYear: 2026, expiryMonth: 2 };
    const beforeNonLeapEnd = Date.parse("2026-02-28T18:29:59.999Z"); // 2026-02-28 23:59:59.999 IST
    const afterNonLeapEnd = Date.parse("2026-02-28T18:30:00.000Z");  // 2026-03-01 00:00:00.000 IST
    expect(isBatchExpired(feb2026, beforeNonLeapEnd)).toBe(false);
    expect(isBatchExpired(feb2026, afterNonLeapEnd)).toBe(true);

    // 3. Inventory summary & FEFO follow identical IST rollover
    const med = await addMedicine({
      tenantId: TENANT_A,
      name: "IST Boundary Tab",
      schedule: "OTC",
      prescriptionRequired: false,
      gstRateBps: 500,
      gstInclusive: true,
      createdBy: OWNER_A,
    });
    await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: med.id,
        batchNumber: "IST-DEC26",
        expiryMonth: 12,
        expiryYear: 2026,
        mrpPaise: 1000,
        purchasePaise: 700,
        quantity: 5,
      },
      OWNER_A,
    );

    const summaryBefore = await getInventorySummary(TENANT_A, beforeIstYearEnd);
    expect(summaryBefore.expiredBatches).toBe(0);
    expect((await getFefoBatches(TENANT_A, med.id, beforeIstYearEnd))).toHaveLength(1);

    const summaryAfter = await getInventorySummary(TENANT_A, afterIstYearEnd);
    expect(summaryAfter.expiredBatches).toBe(1);
    expect((await getFefoBatches(TENANT_A, med.id, afterIstYearEnd))).toHaveLength(0);
  });
});
