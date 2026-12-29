import { localDb } from "./db";
import {
  assertActorMatchesSession,
  assertPermission,
  assertTenantAccess,
} from "./serviceAccess";
import { buildSyncOperation } from "./syncQueueService";
import { postGstNoteJournalInTx } from "./accountingEngine";
import {
  canRecallBatch,
  canViewRestrictedRegister,
  isMedicinePrescriptionRequired,
} from "../../app/permissions";
import {
  buildGstNoteNumberKey,
  buildRule46NoteNumber,
  calculateSection170RoundOff,
  getCreditNoteDeadlineIso,
  getIndianFinancialYear,
  isValidIsoDateKey,
  validateGstin,
} from "../../utils/gst";
import { escapeCsvCell } from "../../utils/csv";
import type {
  AuditLogRecord,
  BatchRecord,
  PurchaseRecord,
  SaleRecord,
} from "../../types/domain";
import type {
  BarcodeLookupResult,
  BatchComplianceStatus,
  DrugSchedule,
  ExpiryAlertItem,
  GstHsnBucket,
  GstNoteRecord,
  GstRateBucket,
  GstSummaryReport,
  GstSupplyType,
  RestrictedRegisterEntry,
} from "../../types/complianceTypes";

export interface ScheduleMetadata {
  schedule: DrugSchedule;
  label: string;
  requiresPrescription: boolean;
  requiresSeparateRegister: boolean;
  retentionYears: 0 | 2 | 3;
  pharmacistOrOwnerOnly: boolean;
  requiresDuplicateCopy: boolean;
  warning: string;
}

export const SCHEDULE_METADATA: Record<DrugSchedule, ScheduleMetadata> = {
  OTC: {
    schedule: "OTC",
    label: "OTC / Non-scheduled",
    requiresPrescription: false,
    requiresSeparateRegister: false,
    retentionYears: 0,
    pharmacistOrOwnerOnly: false,
    requiresDuplicateCopy: false,
    warning: "Standard sale allowed without prescription.",
  },
  G: {
    schedule: "G",
    label: "Schedule G",
    requiresPrescription: false,
    requiresSeparateRegister: false,
    retentionYears: 0,
    pharmacistOrOwnerOnly: false,
    requiresDuplicateCopy: false,
    warning: "Caution: dangerous to take except under medical supervision.",
  },
  C: {
    schedule: "C",
    label: "Schedule C (Biological / Special)",
    requiresPrescription: false,
    requiresSeparateRegister: false,
    retentionYears: 2,
    pharmacistOrOwnerOnly: false,
    requiresDuplicateCopy: false,
    warning: "Requires Form 21/21B licence and proper cold-chain/storage conditions.",
  },
  C1: {
    schedule: "C1",
    label: "Schedule C1 (Other Special Products)",
    requiresPrescription: false,
    requiresSeparateRegister: false,
    retentionYears: 2,
    pharmacistOrOwnerOnly: false,
    requiresDuplicateCopy: false,
    warning: "Requires Form 21/21B licence.",
  },
  H: {
    schedule: "H",
    label: "Schedule H (Rx Only)",
    requiresPrescription: true,
    requiresSeparateRegister: true,
    retentionYears: 2,
    pharmacistOrOwnerOnly: false,
    requiresDuplicateCopy: false,
    warning: "Rx: Retail sale only on prescription of a Registered Medical Practitioner (Rule 65).",
  },
  H1: {
    schedule: "H1",
    label: "Schedule H1 (Restricted Antibiotics / Habit-forming)",
    requiresPrescription: true,
    requiresSeparateRegister: true,
    retentionYears: 3,
    pharmacistOrOwnerOnly: true,
    requiresDuplicateCopy: false,
    warning:
      "Schedule H1: Separate register mandatory with prescriber, patient, drug & qty — retain 3 years (Rule 65(3)(h)).",
  },
  X: {
    schedule: "X",
    label: "Schedule X (Psychotropic / Controlled)",
    requiresPrescription: true,
    requiresSeparateRegister: true,
    retentionYears: 2,
    pharmacistOrOwnerOnly: true,
    requiresDuplicateCopy: true,
    warning:
      "Schedule X: Duplicate prescription mandatory (1 copy retained 2 years, Rule 65(9)(a)). Pharmacist/Owner only; Form 20F/20G required.",
  },
};

export function addYearsToIsoDate(isoDate: string, years: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return `${y + years}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export const IST_OFFSET_MS = 330 * 60 * 1000;

export function getIstDateParts(atDateMs = Date.now()): {
  year: number;
  month: number;
  day: number;
} {
  const shifted = new Date(atDateMs + IST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

export function formatIstDateKey(atDateMs = Date.now()): string {
  const { year, month, day } = getIstDateParts(atDateMs);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function getIstEndOfMonthMs(
  expiryYear: number,
  expiryMonth: number,
): number {
  // Last calendar day 23:59:59.999 IST of the printed expiry month.
  return Date.UTC(expiryYear, expiryMonth, 0, 23, 59, 59, 999) - IST_OFFSET_MS;
}

export function isBatchExpired(batch: Pick<BatchRecord, "expiryYear" | "expiryMonth">, atDateMs = Date.now()): boolean {
  const { year, month } = getIstDateParts(atDateMs);
  return batch.expiryYear < year || (batch.expiryYear === year && batch.expiryMonth < month);
}

export function isBatchRecalled(batch: Pick<BatchRecord, "status">): boolean {
  return batch.status === "recalled" || batch.status === "quarantined";
}

export function getDaysToBatchExpiry(
  batch: Pick<BatchRecord, "expiryYear" | "expiryMonth">,
  atDateMs = Date.now(),
): number {
  // Last calendar day of the printed expiry month in IST (standard Indian pharma convention).
  const expiryEnd = getIstEndOfMonthMs(batch.expiryYear, batch.expiryMonth);
  return Math.floor((expiryEnd - atDateMs) / 86_400_000);
}

/**
 * Pure FEFO (First Expiry First Out) selector.
 * Excludes zero-quantity, expired, recalled, and quarantined batches.
 */
export function selectFefoBatches<T extends BatchRecord>(
  batches: T[],
  requiredQty: number,
  atDateMs = Date.now(),
): {
  eligible: T[];
  allocations: Array<{ batch: T; quantity: number }>;
  totalAvailable: number;
  shortfall: number;
} {
  const eligible = batches
    .filter(
      (b) =>
        b.quantity > 0 &&
        !isBatchExpired(b, atDateMs) &&
        !isBatchRecalled(b),
    )
    .sort(
      (a, b) =>
        a.expiryYear - b.expiryYear ||
        a.expiryMonth - b.expiryMonth ||
        a.createdAt - b.createdAt,
    );

  const totalAvailable = eligible.reduce((sum, b) => sum + b.quantity, 0);
  const allocations: Array<{ batch: T; quantity: number }> = [];
  let remaining = Math.max(0, Math.floor(requiredQty));

  for (const batch of eligible) {
    if (remaining <= 0) break;
    const take = Math.min(batch.quantity, remaining);
    allocations.push({ batch, quantity: take });
    remaining -= take;
  }

  return {
    eligible,
    allocations,
    totalAvailable,
    shortfall: remaining,
  };
}

export async function getExpiryAndRecallAlerts(
  tenantId: string,
  options?: { nearExpiryDays?: number; nowMs?: number },
): Promise<ExpiryAlertItem[]> {
  assertTenantAccess(tenantId, "Inventory & Batches", "view");
  const nearExpiryDays = options?.nearExpiryDays ?? 90;
  const nowMs = options?.nowMs ?? Date.now();

  const [batches, medicines] = await Promise.all([
    localDb.batches.where("tenantId").equals(tenantId).toArray(),
    localDb.medicines.where("tenantId").equals(tenantId).toArray(),
  ]);
  const medMap = new Map(medicines.map((m) => [m.id, m.name]));

  const alerts: ExpiryAlertItem[] = [];
  for (const batch of batches) {
    if (batch.quantity <= 0) continue;
    const status: BatchComplianceStatus = batch.status ?? "active";
    const daysToExpiry = getDaysToBatchExpiry(batch, nowMs);
    const expired = isBatchExpired(batch, nowMs);

    let severity: ExpiryAlertItem["severity"] | null = null;
    if (status === "recalled" || status === "quarantined") severity = "recalled";
    else if (expired) severity = "expired";
    else if (daysToExpiry <= 30) severity = "critical_30d";
    else if (daysToExpiry <= nearExpiryDays) severity = "warning_90d";

    if (severity) {
      alerts.push({
        batchId: batch.id,
        medicineId: batch.medicineId,
        medicineName: medMap.get(batch.medicineId) ?? "Unknown Medicine",
        batchNumber: batch.batchNumber,
        expiryMonth: batch.expiryMonth,
        expiryYear: batch.expiryYear,
        quantity: batch.quantity,
        status,
        severity,
        daysToExpiry,
      });
    }
  }

  const priority = { recalled: 0, expired: 1, critical_30d: 2, warning_90d: 3 };
  return alerts.sort(
    (a, b) =>
      priority[a.severity] - priority[b.severity] ||
      a.daysToExpiry - b.daysToExpiry,
  );
}

export async function updateBatchComplianceStatus(
  tenantId: string,
  batchId: string,
  status: BatchComplianceStatus,
  reason: string,
  actorId: string,
): Promise<BatchRecord> {
  const access = assertTenantAccess(tenantId, "Inventory & Batches", "manage");
  assertPermission(
    canRecallBatch(access.role),
    "Only owner, manager, or pharmacist can recall or quarantine batches.",
  );
  assertActorMatchesSession(access, actorId, "batch recall/status update");

  const cleanReason = reason.trim();
  if (!cleanReason) {
    throw new Error("A reason is required when changing batch compliance status.");
  }

  const now = Date.now();
  let updated!: BatchRecord;

  await localDb.transaction(
    "rw",
    localDb.batches,
    localDb.auditLogs,
    localDb.syncQueue,
    async () => {
      const existing = await localDb.batches.get(batchId);
      if (!existing || existing.tenantId !== access.tenantId) {
        throw new Error("Batch not found in this store.");
      }

      updated = {
        ...existing,
        status,
        recallReason: status === "active" ? undefined : cleanReason,
        recalledAt: status === "active" ? undefined : now,
        recalledBy: status === "active" ? undefined : access.userId,
        updatedAt: now,
      };

      const audit: AuditLogRecord = {
        id: crypto.randomUUID(),
        tenantId: access.tenantId,
        entity: "batch",
        entityId: batchId,
        action: status === "active" ? "activate" : "recall",
        description: `Batch ${existing.batchNumber} marked as ${status}: ${cleanReason}`,
        performedBy: access.userId,
        performedByName: access.role,
        createdAt: now,
        metadata: {
          batchNumber: existing.batchNumber,
          previousStatus: existing.status ?? "active",
          newStatus: status,
          reason: cleanReason,
        },
      };

      await localDb.batches.put(updated);
      await localDb.auditLogs.add(audit);
      await localDb.syncQueue.bulkAdd([
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "batch",
          recordId: updated.id,
          operation: "update",
          payload: updated,
          actorId: access.userId,
          createdAt: now,
        }),
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "auditLog",
          recordId: audit.id,
          operation: "create",
          payload: audit,
          actorId: access.userId,
          createdAt: now,
        }),
      ]);
    },
  );

  return updated;
}

/**
 * Fully offline barcode lookup: matches batch barcode first, then medicine
 * barcode, then SKU, returning FEFO-eligible unexpired, non-recalled batches.
 */
export async function lookupByBarcode(
  tenantId: string,
  rawCode: string,
  atDateMs = Date.now(),
): Promise<BarcodeLookupResult | null> {
  assertTenantAccess(tenantId, "Medicines", "view");
  const code = rawCode.trim();
  if (!code) return null;

  const [batches, medicines] = await Promise.all([
    localDb.batches.where("tenantId").equals(tenantId).toArray(),
    localDb.medicines.where("tenantId").equals(tenantId).toArray(),
  ]);

  const lower = code.toLowerCase();
  const medById = new Map(medicines.map((m) => [m.id, m]));

  // 1. Exact batch barcode match
  const matchedBatch = batches.find(
    (b) => b.batchBarcode && b.batchBarcode.trim().toLowerCase() === lower,
  );
  if (matchedBatch) {
    const med = medById.get(matchedBatch.medicineId);
    if (med) {
      const medBatches = batches.filter((b) => b.medicineId === med.id);
      const fefo = selectFefoBatches(medBatches, 0, atDateMs);
      return {
        matchedBy: "batch_barcode",
        medicineId: med.id,
        medicineName: med.name,
        genericName: med.genericName,
        hsnCode: med.hsnCode,
        gstRateBps: med.gstRateBps,
        schedule: med.schedule,
        prescriptionRequired: isMedicinePrescriptionRequired(med),
        barcode: matchedBatch.batchBarcode,
        matchedBatchId: matchedBatch.id,
        availableUnexpiredQty: fefo.totalAvailable,
        eligibleBatches: fefo.eligible.map((b) => ({
          id: b.id,
          batchNumber: b.batchNumber,
          expiryMonth: b.expiryMonth,
          expiryYear: b.expiryYear,
          quantity: b.quantity,
          mrpPaise: b.mrpPaise,
          status: b.status ?? "active",
        })),
      };
    }
  }

  // 2. Medicine barcode match
  let matchedMed = medicines.find(
    (m) => m.barcode && m.barcode.trim().toLowerCase() === lower,
  );
  let matchedBy: BarcodeLookupResult["matchedBy"] = "medicine_barcode";

  // 3. SKU fallback
  if (!matchedMed) {
    matchedMed = medicines.find(
      (m) => m.sku && m.sku.trim().toLowerCase() === lower,
    );
    matchedBy = "sku";
  }

  if (!matchedMed) return null;

  const medBatches = batches.filter((b) => b.medicineId === matchedMed!.id);
  const fefo = selectFefoBatches(medBatches, 0, atDateMs);

  return {
    matchedBy,
    medicineId: matchedMed.id,
    medicineName: matchedMed.name,
    genericName: matchedMed.genericName,
    hsnCode: matchedMed.hsnCode,
    gstRateBps: matchedMed.gstRateBps,
    schedule: matchedMed.schedule,
    prescriptionRequired: isMedicinePrescriptionRequired(matchedMed),
    barcode: matchedMed.barcode ?? matchedMed.sku,
    availableUnexpiredQty: fefo.totalAvailable,
    eligibleBatches: fefo.eligible.map((b) => ({
      id: b.id,
      batchNumber: b.batchNumber,
      expiryMonth: b.expiryMonth,
      expiryYear: b.expiryYear,
      quantity: b.quantity,
      mrpPaise: b.mrpPaise,
      status: b.status ?? "active",
    })),
  };
}

export async function getRestrictedRegister(
  tenantId: string,
  schedule?: "H" | "H1" | "X",
): Promise<RestrictedRegisterEntry[]> {
  const access = assertTenantAccess(tenantId, "Compliance", "view");
  assertPermission(
    canViewRestrictedRegister(access.role),
    "You do not have permission to view the restricted medicines register.",
  );

  const rows = await localDb.restrictedRegister
    .where("tenantId")
    .equals(access.tenantId)
    .toArray();
  const filtered = schedule ? rows.filter((r) => r.schedule === schedule) : rows;
  return filtered.sort(
    (a, b) => b.saleDate.localeCompare(a.saleDate) || b.createdAt - a.createdAt,
  );
}

export function buildRestrictedRegisterCsv(
  entries: RestrictedRegisterEntry[],
): string {
  const escape = (v: unknown) => escapeCsvCell(v, false);
  const header = [
    "Serial No",
    "Schedule",
    "Sale Date",
    "Invoice No",
    "Doctor Name",
    "Doctor Address",
    "Patient Name",
    "Medicine Name",
    "Batch No",
    "Expiry",
    "Qty Supplied",
    "Rx Ref",
    "Dispensed By",
    "Pharmacist Reg No",
    "Retain Until",
  ];
  const lines = entries.map((e) =>
    [
      e.serialNumber,
      e.schedule,
      e.saleDate,
      e.invoiceNumber,
      e.doctorName,
      e.doctorAddress ?? "",
      e.patientName,
      e.medicineName,
      e.batchNumber,
      `${String(e.expiryMonth).padStart(2, "0")}/${e.expiryYear}`,
      e.quantitySupplied,
      e.prescriptionReference ?? "",
      e.dispensedByName ?? e.dispensedBy,
      e.dispensedByPharmacistRegNo ?? "",
      e.retentionUntilDate,
    ]
      .map(escape)
      .join(","),
  );
  return [header.join(","), ...lines].join("\n");
}

export async function getGstNotes(
  tenantId: string,
  noteType?: "credit_note" | "debit_note",
): Promise<GstNoteRecord[]> {
  assertTenantAccess(tenantId, "Compliance", "view");
  const rows = await localDb.gstNotes
    .where("tenantId")
    .equals(tenantId)
    .toArray();
  const filtered = noteType ? rows.filter((n) => n.noteType === noteType) : rows;
  return filtered.sort(
    (a, b) => b.noteDate.localeCompare(a.noteDate) || b.createdAt - a.createdAt,
  );
}

export interface CreateGstNoteInput {
  tenantId: string;
  noteType: "credit_note" | "debit_note";
  noteDate: string; // YYYY-MM-DD
  referenceType: "sale" | "purchase";
  referenceId: string;
  referenceInvoiceNumber: string;
  returnId?: string;
  partyType: "customer" | "supplier";
  partyId?: string;
  partyName: string;
  partyGstin?: string;
  supplyType: GstSupplyType;
  taxableValuePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  reason: string;
  createdBy: string;
}

export async function createGstNote(
  input: CreateGstNoteInput,
): Promise<GstNoteRecord> {
  const access = assertTenantAccess(input.tenantId, "Compliance", "manage");
  assertActorMatchesSession(access, input.createdBy, "GST note creation");

  if (!isValidIsoDateKey(input.noteDate)) {
    throw new Error("GST note date must be a valid calendar date in YYYY-MM-DD format.");
  }

  if (
    !Number.isSafeInteger(input.cgstPaise) ||
    input.cgstPaise < 0 ||
    !Number.isSafeInteger(input.sgstPaise) ||
    input.sgstPaise < 0 ||
    !Number.isSafeInteger(input.igstPaise) ||
    input.igstPaise < 0
  ) {
    throw new Error("GST tax components must be non-negative integers in paise.");
  }

  if (input.supplyType === "intra_state" && input.igstPaise !== 0) {
    throw new Error("Intra-state GST notes cannot contain IGST.");
  }
  if (
    input.supplyType === "inter_state" &&
    (input.cgstPaise !== 0 || input.sgstPaise !== 0)
  ) {
    throw new Error("Inter-state GST notes cannot contain CGST or SGST.");
  }

  if (input.noteType === "credit_note") {
    if (input.referenceType !== "sale" || input.partyType !== "customer") {
      throw new Error("Credit notes must reference a sale invoice and customer.");
    }
  } else if (input.noteType === "debit_note") {
    if (input.referenceType !== "purchase" || input.partyType !== "supplier") {
      throw new Error("Debit notes must reference a purchase invoice and supplier.");
    }
  }

  if (input.partyGstin?.trim()) {
    const gstinCheck = validateGstin(input.partyGstin);
    if (!gstinCheck.valid) {
      throw new Error(gstinCheck.error || "Invalid party GSTIN.");
    }
  }

  const totalTaxPaise = input.cgstPaise + input.sgstPaise + input.igstPaise;
  if (
    !Number.isSafeInteger(input.taxableValuePaise) ||
    input.taxableValuePaise < 0 ||
    !Number.isSafeInteger(totalTaxPaise) ||
    totalTaxPaise < 0
  ) {
    throw new Error("Invalid GST note amounts.");
  }

  if (input.taxableValuePaise === 0 && totalTaxPaise === 0) {
    throw new Error("GST note value cannot be zero. Enter a positive taxable value or tax amount.");
  }

  const rawTotal = input.taxableValuePaise + totalTaxPaise;
  const { roundedTotalPaise, roundOffPaise } = calculateSection170RoundOff(rawTotal);
  if (roundedTotalPaise !== input.taxableValuePaise + totalTaxPaise + roundOffPaise) {
    throw new Error("GST note total accounting invariant failed.");
  }
  const normalizedNoteDate = input.noteDate.trim();
  const financialYear = getIndianFinancialYear(normalizedNoteDate);
  const now = Date.now();
  const reason = input.reason.trim() || "Return adjustment";

  let record!: GstNoteRecord;

  const extraTables = [
    ...(localDb.tables.some((t) => t.name === "salesReturns")
      ? [localDb.table("salesReturns")]
      : []),
    ...(localDb.tables.some((t) => t.name === "purchaseReturns")
      ? [localDb.table("purchaseReturns")]
      : []),
  ];

  await localDb.transaction(
    "rw",
    [
      localDb.gstNotes,
      localDb.sales,
      localDb.purchases,
      localDb.auditLogs,
      localDb.syncQueue,
      localDb.accounts,
      localDb.journalEntries,
      ...extraTables,
    ],
    async () => {
      const refDoc =
        input.referenceType === "sale"
          ? await localDb.sales.get(input.referenceId)
          : await localDb.purchases.get(input.referenceId);

      if (!refDoc || refDoc.tenantId !== access.tenantId) {
        throw new Error(
          `Referenced ${input.referenceType} invoice was not found in this store.`,
        );
      }

      const refDateMs =
        input.referenceType === "sale"
          ? (refDoc as SaleRecord).saleDate
          : (refDoc as PurchaseRecord).purchaseDate;
      const refDateKey = formatIstDateKey(refDateMs);
      if (normalizedNoteDate < refDateKey) {
        throw new Error(
          `GST note date (${normalizedNoteDate}) cannot precede the referenced invoice date (${refDateKey}).`,
        );
      }

      if (
        refDoc.invoiceNumber.trim().toLowerCase() !==
        input.referenceInvoiceNumber.trim().toLowerCase()
      ) {
        throw new Error(
          "GST note reference invoice number does not match the referenced invoice.",
        );
      }

      const refSupplyType: GstSupplyType = refDoc.supplyType ?? "intra_state";
      if (refSupplyType !== input.supplyType) {
        throw new Error(
          `GST note supply type (${input.supplyType}) must match the original invoice (${refSupplyType}).`,
        );
      }

      // Party identity and GSTIN consistency against original invoice
      const refPartyId =
        input.referenceType === "sale"
          ? (refDoc as SaleRecord).customerId
          : (refDoc as PurchaseRecord).supplierId;
      if (input.partyId && refPartyId && input.partyId !== refPartyId) {
        throw new Error(
          "GST note party ID does not match the party on the referenced invoice.",
        );
      }

      const refPartyGstin =
        input.referenceType === "sale"
          ? (refDoc as SaleRecord).customerGstin
          : (refDoc as PurchaseRecord).supplierGstin;
      if (
        refPartyGstin?.trim() &&
        input.partyGstin?.trim() &&
        refPartyGstin.trim().toUpperCase() !== input.partyGstin.trim().toUpperCase()
      ) {
        throw new Error(
          "GST note party GSTIN does not match the GSTIN recorded on the referenced invoice.",
        );
      }

      // Validate returnId when supplied
      if (input.returnId?.trim()) {
        const returnTableName =
          input.referenceType === "sale" ? "salesReturns" : "purchaseReturns";
        if (localDb.tables.some((t) => t.name === returnTableName)) {
          const retDoc = (await localDb
            .table(returnTableName)
            .get(input.returnId.trim())) as
            | { tenantId?: string; saleId?: string; purchaseId?: string }
            | undefined;
          const expectedRefKey =
            input.referenceType === "sale" ? retDoc?.saleId : retDoc?.purchaseId;
          if (!retDoc || retDoc.tenantId !== access.tenantId) {
            throw new Error(
              `Referenced return record (${input.returnId.trim()}) was not found in this store.`,
            );
          }
          if (expectedRefKey && expectedRefKey !== input.referenceId) {
            throw new Error(
              "Referenced return record does not belong to the specified invoice.",
            );
          }
        }
      }

      // Tax rate / ratio consistency check against the referenced invoice
      const refTaxable =
        refDoc.taxableValuePaise ??
        Math.max(0, refDoc.subtotalPaise - refDoc.discountPaise);
      if (refDoc.taxPaise === 0 && totalTaxPaise > 0) {
        throw new Error(
          "Cannot charge GST on a credit/debit note against a zero-tax (exempt) invoice.",
        );
      }
      if (refTaxable > 0 && input.taxableValuePaise > 0 && refDoc.taxPaise > 0) {
        const expectedNoteTax = Math.round(
          (input.taxableValuePaise * refDoc.taxPaise) / refTaxable,
        );
        // Allow partial multi-slab tolerance up to max(200 paise, 2% of taxable) unless clearly mismatched
        // (Note: multi-slab invoices can legitimately return a single item at a different slab rate than the invoice average).
        const maxRefTaxAllowed = Math.ceil((refDoc.taxPaise * 1.05) + 100);
        if (totalTaxPaise > maxRefTaxAllowed) {
          throw new Error(
            `GST note tax (${totalTaxPaise} paise) exceeds original invoice total tax (${refDoc.taxPaise} paise).`,
          );
        }
        // Only reject extreme single-slab deviation when invoice has uniform tax ratio > 0
        if (
          input.taxableValuePaise === refTaxable &&
          Math.abs(totalTaxPaise - expectedNoteTax) > 100
        ) {
          throw new Error(
            `Full-value GST note tax (${totalTaxPaise} paise) must match the original invoice tax (${expectedNoteTax} paise).`,
          );
        }
      }

      // Check CGST Act Sec. 34(2) statutory time limit for credit notes.
      if (input.noteType === "credit_note" && input.referenceType === "sale") {
        const refSale = refDoc as SaleRecord;
        const deadlineIso = getCreditNoteDeadlineIso(refSale.saleDate);
        if (normalizedNoteDate > deadlineIso) {
          throw new Error(
            `Credit note date (${normalizedNoteDate}) exceeds the CGST Section 34(2) statutory limit (${deadlineIso} — 30 Nov following end of supply FY).`,
          );
        }
      }

      const existingForRef = await localDb.gstNotes
        .where("tenantId")
        .equals(access.tenantId)
        .filter(
          (n) =>
            n.referenceType === input.referenceType &&
            n.referenceId === input.referenceId &&
            n.noteType === input.noteType,
        )
        .toArray();
      const priorNoteValue = existingForRef.reduce(
        (sum, n) => sum + n.taxableValuePaise + n.totalTaxPaise,
        0,
      );
      if (priorNoteValue + rawTotal > refDoc.totalPaise) {
        throw new Error(
          `Total ${input.noteType === "credit_note" ? "credit" : "debit"} notes (${priorNoteValue + rawTotal} paise) cannot exceed the original invoice total (${refDoc.totalPaise} paise).`,
        );
      }

      const existingSameFy = await localDb.gstNotes
        .where("[tenantId+financialYear]")
        .equals([access.tenantId, financialYear])
        .toArray();
      const sameTypeNumbers = new Set(
        existingSameFy
          .filter((n) => n.noteType === input.noteType)
          .map((n) => n.noteNumber.toUpperCase()),
      );
      const existingSeqs = existingSameFy
        .filter((n) => n.noteType === input.noteType)
        .map((n) => {
          const m = /\/(\d+)$/.exec(n.noteNumber);
          return m ? Number(m[1]) : 0;
        });
      let seq = (existingSeqs.length ? Math.max(...existingSeqs) : 0) + 1;
      const prefix = input.noteType === "credit_note" ? "CN" : "DN";
      let noteNumber = buildRule46NoteNumber(prefix, financialYear, seq);
      while (sameTypeNumbers.has(noteNumber.toUpperCase())) {
        seq += 1;
        noteNumber = buildRule46NoteNumber(prefix, financialYear, seq);
      }

      record = {
        id: crypto.randomUUID(),
        tenantId: access.tenantId,
        operationId: crypto.randomUUID(),
        noteType: input.noteType,
        noteNumber,
        noteDate: normalizedNoteDate,
        financialYear,
        referenceType: input.referenceType,
        referenceId: input.referenceId,
        referenceInvoiceNumber: refDoc.invoiceNumber,
        returnId: input.returnId?.trim() || undefined,
        partyType: input.partyType,
        partyId: input.partyId ?? refPartyId,
        partyName: input.partyName.trim(),
        partyGstin: input.partyGstin?.trim().toUpperCase() || undefined,
        supplyType: input.supplyType,
        taxableValuePaise: input.taxableValuePaise,
        cgstPaise: input.cgstPaise,
        sgstPaise: input.sgstPaise,
        igstPaise: input.igstPaise,
        totalTaxPaise,
        roundOffPaise,
        totalPaise: roundedTotalPaise,
        reason,
        createdAt: now,
        createdBy: access.userId,
      };

      const audit: AuditLogRecord = {
        id: crypto.randomUUID(),
        tenantId: access.tenantId,
        entity: "gst_note",
        entityId: record.id,
        action: "create",
        description: `Issued ${input.noteType === "credit_note" ? "Credit Note" : "Debit Note"} ${record.noteNumber} against ${record.referenceInvoiceNumber}.`,
        performedBy: access.userId,
        performedByName: access.role,
        createdAt: now,
        metadata: {
          noteNumber: record.noteNumber,
          numberKey: buildGstNoteNumberKey(
            record.noteType,
            record.financialYear,
            record.noteNumber,
          ),
          noteType: record.noteType,
          totalPaise: record.totalPaise,
          taxPaise: record.totalTaxPaise,
        },
      };

      await localDb.gstNotes.add(record);
      await localDb.auditLogs.add(audit);
      await localDb.syncQueue.bulkAdd([
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "gstNote",
          recordId: record.id,
          operation: "create",
          operationId: record.operationId,
          payload: record,
          actorId: access.userId,
          createdAt: now,
        }),
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "auditLog",
          recordId: audit.id,
          operation: "create",
          payload: audit,
          actorId: access.userId,
          createdAt: now,
        }),
      ]);
      await postGstNoteJournalInTx({
        note: record,
        actorId: access.userId,
        queueSync: true,
      });
    },
  );

  return record;
}

function getLineTaxBreakdown(
  item: {
    quantity: number;
    discountPaise: number;
    taxPaise: number;
    lineTotalPaise: number;
    hsnCode?: string;
    gstRateBps?: number;
    taxableValuePaise?: number;
    cgstPaise?: number;
    sgstPaise?: number;
    igstPaise?: number;
  },
  unitPricePaise: number,
  supplyType: GstSupplyType,
) {
  const taxableValuePaise =
    item.taxableValuePaise ??
    Math.max(0, item.quantity * unitPricePaise - item.discountPaise);
  const totalTax = item.taxPaise;
  const cgstPaise =
    item.cgstPaise ??
    (supplyType === "inter_state" ? 0 : Math.floor(totalTax / 2));
  const sgstPaise =
    item.sgstPaise ??
    (supplyType === "inter_state" ? 0 : totalTax - cgstPaise);
  const igstPaise =
    item.igstPaise ?? (supplyType === "inter_state" ? totalTax : 0);
  return {
    hsnCode: item.hsnCode || "UNSPECIFIED",
    gstRateBps: item.gstRateBps ?? 0,
    taxableValuePaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    totalTaxPaise: totalTax,
    lineTotalPaise: item.lineTotalPaise,
    quantity: item.quantity,
  };
}

function upsertRateBucket(
  map: Map<number, GstRateBucket>,
  row: {
    gstRateBps: number;
    taxableValuePaise: number;
    cgstPaise: number;
    sgstPaise: number;
    igstPaise: number;
    totalTaxPaise: number;
    lineTotalPaise: number;
  },
) {
  const existing = map.get(row.gstRateBps) ?? {
    gstRateBps: row.gstRateBps,
    taxableValuePaise: 0,
    cgstPaise: 0,
    sgstPaise: 0,
    igstPaise: 0,
    totalTaxPaise: 0,
    totalPaise: 0,
  };
  existing.taxableValuePaise += row.taxableValuePaise;
  existing.cgstPaise += row.cgstPaise;
  existing.sgstPaise += row.sgstPaise;
  existing.igstPaise += row.igstPaise;
  existing.totalTaxPaise += row.totalTaxPaise;
  existing.totalPaise += row.lineTotalPaise;
  map.set(row.gstRateBps, existing);
}

/**
 * Pure GST sales/purchase/credit/debit note aggregator supporting filtering
 * by Indian Financial Year ("2025-26") and/or inclusive YYYY-MM-DD date range.
 */
export function aggregateGstReport(
  sales: SaleRecord[],
  purchases: PurchaseRecord[],
  gstNotes: GstNoteRecord[],
  filters?: { financialYear?: string; fromDate?: string; toDate?: string },
): GstSummaryReport {
  const fy = filters?.financialYear?.trim() || undefined;
  const fromDate = filters?.fromDate?.trim() || undefined;
  const toDate = filters?.toDate?.trim() || undefined;

  const matches = (dateKey: string, recordFy: string) => {
    if (fy && recordFy !== fy) return false;
    if (fromDate && dateKey < fromDate) return false;
    if (toDate && dateKey > toDate) return false;
    return true;
  };

  const report: GstSummaryReport = {
    financialYear: fy,
    fromDate,
    toDate,
    salesCount: 0,
    purchasesCount: 0,
    creditNotesCount: 0,
    debitNotesCount: 0,
    outputTaxablePaise: 0,
    outputCgstPaise: 0,
    outputSgstPaise: 0,
    outputIgstPaise: 0,
    outputTaxPaise: 0,
    inputTaxablePaise: 0,
    inputCgstPaise: 0,
    inputSgstPaise: 0,
    inputIgstPaise: 0,
    inputTaxPaise: 0,
    creditNoteTaxPaise: 0,
    debitNoteTaxPaise: 0,
    netPayableCgstPaise: 0,
    netPayableSgstPaise: 0,
    netPayableIgstPaise: 0,
    netPayableTaxPaise: 0,
    bySalesRate: [],
    byPurchaseRate: [],
    bySalesHsn: [],
    byDate: [],
  };

  const salesRateMap = new Map<number, GstRateBucket>();
  const purchaseRateMap = new Map<number, GstRateBucket>();
  const salesHsnMap = new Map<string, GstHsnBucket>();
  const byDateMap = new Map<
    string,
    {
      date: string;
      salesTaxablePaise: number;
      salesTaxPaise: number;
      purchasesTaxablePaise: number;
      purchasesTaxPaise: number;
    }
  >();

  for (const sale of sales) {
    if (sale.status === "cancelled") continue;
    const dateKey = formatIstDateKey(sale.saleDate);
    const saleFy = sale.financialYear || getIndianFinancialYear(sale.saleDate);
    if (!matches(dateKey, saleFy)) continue;

    report.salesCount += 1;
    const supplyType: GstSupplyType = sale.supplyType ?? "intra_state";
    const dEntry = byDateMap.get(dateKey) ?? {
      date: dateKey,
      salesTaxablePaise: 0,
      salesTaxPaise: 0,
      purchasesTaxablePaise: 0,
      purchasesTaxPaise: 0,
    };

    for (const item of sale.items) {
      const b = getLineTaxBreakdown(item, item.unitPricePaise, supplyType);
      report.outputTaxablePaise += b.taxableValuePaise;
      report.outputCgstPaise += b.cgstPaise;
      report.outputSgstPaise += b.sgstPaise;
      report.outputIgstPaise += b.igstPaise;
      report.outputTaxPaise += b.totalTaxPaise;
      dEntry.salesTaxablePaise += b.taxableValuePaise;
      dEntry.salesTaxPaise += b.totalTaxPaise;

      upsertRateBucket(salesRateMap, b);

      const hsnKey = `${b.hsnCode}__${b.gstRateBps}`;
      const existingHsn = salesHsnMap.get(hsnKey) ?? {
        hsnCode: b.hsnCode,
        gstRateBps: b.gstRateBps,
        quantity: 0,
        taxableValuePaise: 0,
        cgstPaise: 0,
        sgstPaise: 0,
        igstPaise: 0,
        totalTaxPaise: 0,
        totalPaise: 0,
      };
      existingHsn.quantity += b.quantity;
      existingHsn.taxableValuePaise += b.taxableValuePaise;
      existingHsn.cgstPaise += b.cgstPaise;
      existingHsn.sgstPaise += b.sgstPaise;
      existingHsn.igstPaise += b.igstPaise;
      existingHsn.totalTaxPaise += b.totalTaxPaise;
      existingHsn.totalPaise += b.lineTotalPaise;
      salesHsnMap.set(hsnKey, existingHsn);
    }

    byDateMap.set(dateKey, dEntry);
  }

  for (const purchase of purchases) {
    if (purchase.status === "cancelled") continue;
    const dateKey = formatIstDateKey(purchase.purchaseDate);
    const purFy =
      purchase.financialYear || getIndianFinancialYear(purchase.purchaseDate);
    if (!matches(dateKey, purFy)) continue;

    report.purchasesCount += 1;
    const supplyType: GstSupplyType = purchase.supplyType ?? "intra_state";
    const dEntry = byDateMap.get(dateKey) ?? {
      date: dateKey,
      salesTaxablePaise: 0,
      salesTaxPaise: 0,
      purchasesTaxablePaise: 0,
      purchasesTaxPaise: 0,
    };

    for (const item of purchase.items) {
      const b = getLineTaxBreakdown(item, item.purchasePricePaise, supplyType);
      report.inputTaxablePaise += b.taxableValuePaise;
      report.inputCgstPaise += b.cgstPaise;
      report.inputSgstPaise += b.sgstPaise;
      report.inputIgstPaise += b.igstPaise;
      report.inputTaxPaise += b.totalTaxPaise;
      dEntry.purchasesTaxablePaise += b.taxableValuePaise;
      dEntry.purchasesTaxPaise += b.totalTaxPaise;

      upsertRateBucket(purchaseRateMap, b);
    }

    byDateMap.set(dateKey, dEntry);
  }

  let cnCgst = 0;
  let cnSgst = 0;
  let cnIgst = 0;
  let dnCgst = 0;
  let dnSgst = 0;
  let dnIgst = 0;

  for (const note of gstNotes) {
    if (!matches(note.noteDate, note.financialYear)) continue;
    if (note.noteType === "credit_note") {
      report.creditNotesCount += 1;
      report.creditNoteTaxPaise += note.totalTaxPaise;
      cnCgst += note.cgstPaise;
      cnSgst += note.sgstPaise;
      cnIgst += note.igstPaise;
    } else {
      report.debitNotesCount += 1;
      report.debitNoteTaxPaise += note.totalTaxPaise;
      dnCgst += note.cgstPaise;
      dnSgst += note.sgstPaise;
      dnIgst += note.igstPaise;
    }
  }

  report.netPayableCgstPaise =
    report.outputCgstPaise - cnCgst - (report.inputCgstPaise - dnCgst);
  report.netPayableSgstPaise =
    report.outputSgstPaise - cnSgst - (report.inputSgstPaise - dnSgst);
  report.netPayableIgstPaise =
    report.outputIgstPaise - cnIgst - (report.inputIgstPaise - dnIgst);
  report.netPayableTaxPaise =
    report.netPayableCgstPaise +
    report.netPayableSgstPaise +
    report.netPayableIgstPaise;

  report.bySalesRate = [...salesRateMap.values()].sort(
    (a, b) => a.gstRateBps - b.gstRateBps,
  );
  report.byPurchaseRate = [...purchaseRateMap.values()].sort(
    (a, b) => a.gstRateBps - b.gstRateBps,
  );
  report.bySalesHsn = [...salesHsnMap.values()].sort((a, b) =>
    a.hsnCode.localeCompare(b.hsnCode),
  );
  report.byDate = [...byDateMap.values()].sort((a, b) =>
    b.date.localeCompare(a.date),
  );

  return report;
}

export async function getGstSummaryReport(
  tenantId: string,
  filters?: { financialYear?: string; fromDate?: string; toDate?: string },
): Promise<GstSummaryReport> {
  assertTenantAccess(tenantId, "Reports", "view");
  const [sales, purchases, notes] = await Promise.all([
    localDb.sales.where("tenantId").equals(tenantId).toArray(),
    localDb.purchases.where("tenantId").equals(tenantId).toArray(),
    localDb.gstNotes.where("tenantId").equals(tenantId).toArray(),
  ]);
  return aggregateGstReport(sales, purchases, notes, filters);
}
