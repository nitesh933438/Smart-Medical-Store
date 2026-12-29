
import { assertTenantAccess } from "./serviceAccess";
import { localDb } from "./db";
import {
  getDerivedSaleById,
  getDerivedSalesForTenant,
} from "./accountingService";
import { buildSaleJournalEntry, postSaleJournalInTx } from "./accountingEngine";
import { buildSyncOperation } from "./syncQueueService";
import {
  addYearsToIsoDate,
  SCHEDULE_METADATA,
  selectFefoBatches,
} from "./complianceService";
import { evaluateLicenceForScheduleDispensing } from "./drugLicenceService";
import {
  canDispenseMedicine,
  isMedicinePrescriptionRequired,
} from "../../app/permissions";
import {
  calculateLineGst,
  calculateSection170RoundOff,
  getIndianFinancialYear,
  validateGstin,
  validateRule46InvoiceNumber,
} from "../../utils/gst";
import { formatIstDateKey, getIstDayBoundsMs } from "../../utils/format";
import { firestore } from "../cloud/firebase";
import {
  commitRestrictedSaleAtomically,
  ensureRestrictedSaleCloudPrerequisites,
  type AtomicRestrictedSaleCommitInput,
  type AtomicRestrictedSaleCommitResult,
  type EnsureRestrictedPrerequisitesInput,
} from "../cloud/restrictedDispensing";
import {
  canActorRecoverRecord,
  clearVolatileRestrictedRecovery,
  deletePendingRestrictedRecovery,
  getPendingRestrictedRecoveries,
  getPendingRestrictedRecoveryById,
  getVolatileRestrictedRecoveryById,
  markRestrictedRecoveryAttemptFailed,
  markVolatileRestrictedRecoveryAttemptFailed,
  registerVolatileRestrictedRecovery,
  savePendingRestrictedRecovery,
  type PendingRestrictedRecoveryRecord,
} from "./restrictedRecoveryStore";

import type {
  AuditLogRecord,
  BatchRecord,
  PaymentMethod,
  SaleItemRecord,
  SaleRecord,
  StockMovementRecord,
  SyncOperation,
} from "../../types/domain";
import type {
  GstSupplyType,
  RestrictedRegisterEntry,
} from "../../types/complianceTypes";
import type { JournalEntryRecord } from "../../types/accountingTypes";

export interface CreateSaleItemInput {
  medicineId: string;
  quantity: number;
  unitPricePaise: number;
  discountPaise?: number;
  taxPaise?: number;
  manualTaxOverride?: boolean;
  gstRateBps?: number;
  gstInclusive?: boolean;
  hsnCode?: string;
}

export interface CreateSaleInput {
  tenantId: string;
  invoiceNumber: string;
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  customerGstin?: string;
  supplyType?: GstSupplyType;
  placeOfSupplyState?: string;
  prescriptionId?: string;
  saleDate: number;
  items: CreateSaleItemInput[];
  paymentMethod: PaymentMethod;
  paidPaise: number;
  notes?: string;
  createdBy: string;
  /**
   * Deprecated bypass flag — ignored by createSale() for H/H1/X and prescription-required
   * medicines in this pilot. Kept optional solely for source compatibility with callers
   * that expect fail-closed rejection when called directly.
   */
  requireCloudAuthorization?: boolean;
  /**
   * Deprecated bypass flag — createSale() rejects any direct restricted/Rx sale regardless
   * of the value passed here. Use createRestrictedSaleOnline() instead.
   */
  cloudAuthStatus?: "cloud_verified" | "pending_cloud_verification" | "local_unrestricted";
}

export interface StableSaleIds {
  saleId: string;
  batchCounter?: number;
  byKey: Record<string, string>;
}

export interface PreparedSaleBundle {
  sale: SaleRecord;
  saleItems: SaleItemRecord[];
  updatedBatches: BatchRecord[];
  stockMovements: StockMovementRecord[];
  registerEntries: RestrictedRegisterEntry[];
  complianceAudits: AuditLogRecord[];
  journalEntry?: JournalEntryRecord | null;
  hasRestrictedOrRxItems: boolean;
  prescriptionId?: string;
  prerequisites?: EnsureRestrictedPrerequisitesInput;
}

export class RestrictedSaleError extends Error {
  readonly stage: "offline" | "validation" | "cloud_commit" | "local_persist";
  readonly cloudCommitted: boolean;
  readonly recoveryPersisted?: boolean;
  readonly recoveryError?: string;
  readonly saleId?: string;
  readonly stableIds?: StableSaleIds;
  readonly bundle?: PreparedSaleBundle;

  constructor(
    message: string,
    opts: {
      stage: "offline" | "validation" | "cloud_commit" | "local_persist";
      cloudCommitted: boolean;
      recoveryPersisted?: boolean;
      recoveryError?: string;
      saleId?: string;
      stableIds?: StableSaleIds;
      bundle?: PreparedSaleBundle;
      cause?: unknown;
    },
  ) {
    super(message);
    this.name = "RestrictedSaleError";
    this.stage = opts.stage;
    this.cloudCommitted = opts.cloudCommitted;
    this.recoveryPersisted = opts.recoveryPersisted;
    this.recoveryError = opts.recoveryError;
    this.saleId = opts.saleId;
    this.stableIds = opts.stableIds;
    this.bundle = opts.bundle;
    if (opts.cause !== undefined) {
      (this as { cause?: unknown }).cause = opts.cause;
    }
  }
}

export interface CreateRestrictedSaleOnlineOptions {
  /**
   * Optional override for testing/diagnostics; defaults to navigator.onLine !== false.
   */
  isOnline?: boolean;
  /**
   * Pre-generated deterministic IDs so retrying a failed attempt reuses the exact
   * same sale, item, register, movement, and audit IDs (idempotent retry).
   */
  stableIds?: StableSaleIds;
  /**
   * Optional override used in isolated unit tests without Firestore emulator.
   * Production UI MUST omit this so the real Firestore `commitRestrictedSaleAtomically` executes.
   */
  commitToCloud?: (
    payload: AtomicRestrictedSaleCommitInput,
  ) => Promise<AtomicRestrictedSaleCommitResult>;
  /**
   * Optional override used in isolated unit tests without Firestore emulator.
   * Production UI omits this so real `ensureRestrictedSaleCloudPrerequisites` runs.
   */
  ensurePrerequisites?: (
    prerequisites: EnsureRestrictedPrerequisitesInput,
  ) => Promise<void>;
  /**
   * Optional override used in tests to inject deterministic local-persistence failure
   * after cloud commit succeeds.
   */
  persistLocally?: (bundle: PreparedSaleBundle) => Promise<SaleRecord>;
  /**
   * Optional override used in tests to inject durable recovery-store failure
   * (e.g. IndexedDB quota exceeded / blocked) after cloud commit succeeds.
   */
  saveRecovery?: (input: {
    tenantId: string;
    userId: string;
    bundle: PreparedSaleBundle;
    stableIds: StableSaleIds;
    lastError?: string;
  }) => Promise<PendingRestrictedRecoveryRecord>;
}

function createId(): string {
  return crypto.randomUUID();
}

export function createStableSaleIds(): StableSaleIds {
  return {
    saleId: createId(),
    byKey: {},
  };
}

function getStableId(ids: StableSaleIds | undefined, key: string): string {
  if (!ids) return createId();
  if (!ids.byKey[key]) {
    ids.byKey[key] = createId();
  }
  return ids.byKey[key];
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

  const rule46Check = validateRule46InvoiceNumber(input.invoiceNumber);
  if (!rule46Check.valid) {
    throw new Error(rule46Check.error || "Invalid invoice number format.");
  }

  if (input.customerGstin?.trim()) {
    const gstinCheck = validateGstin(input.customerGstin);
    if (!gstinCheck.valid) {
      throw new Error(gstinCheck.error || "Invalid customer GSTIN.");
    }
  }

  if (!Number.isFinite(input.saleDate) || input.saleDate <= 0) {
    throw new Error("Please enter a valid sale date.");
  }

  if (formatIstDateKey(input.saleDate) > formatIstDateKey(Date.now())) {
    throw new Error(
      "Sale date cannot be in the future; please enter a valid sale date.",
    );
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


async function enqueueSync(
  tenantId: string,
  entity: string,
  recordId: string,
  operation: SyncOperation["operation"],
  payload: unknown,
  actorId?: string,
  operationId?: string,
) {
  const syncOperation = buildSyncOperation({
    tenantId,
    entity,
    recordId,
    operation,
    payload,
    actorId,
    operationId,
  });

  await localDb.syncQueue.add(syncOperation);
}

export async function getSales(tenantId: string) {
  assertTenantAccess(tenantId, "New Sale", "view");

  if (!tenantId) return [];

  return getDerivedSalesForTenant(tenantId);
}

export async function getSaleById(
  tenantId: string,
  saleId: string,
) {
  assertTenantAccess(tenantId, "New Sale", "view");

  if (!tenantId || !saleId) return null;

  return getDerivedSaleById(tenantId, saleId);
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

async function buildValidatedSaleBundle(
  input: CreateSaleInput,
  access: ReturnType<typeof assertTenantAccess>,
  options: {
    mode: "otc_only" | "online_atomic";
    stableIds?: StableSaleIds;
  },
): Promise<PreparedSaleBundle> {
  return localDb.transaction(
    "r",
    [
      localDb.sales,
      localDb.saleItems,
      localDb.medicines,
      localDb.batches,
      localDb.customers,
      localDb.drugLicences,
      localDb.prescriptions,
      localDb.restrictedRegister,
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

      const saleId = options.stableIds?.saleId ?? createId();
      const now = Date.now();
      const saleDateKey = formatIstDateKey(input.saleDate);
      const financialYear = getIndianFinancialYear(input.saleDate);
      const supplyType: GstSupplyType = input.supplyType ?? "intra_state";

      const prescription = input.prescriptionId
        ? await localDb.prescriptions.get(input.prescriptionId.trim())
        : undefined;
      if (
        input.prescriptionId &&
        (!prescription || prescription.tenantId !== input.tenantId)
      ) {
        throw new Error("Referenced prescription was not found in this store.");
      }

      const saleItems: SaleItemRecord[] = [];
      const updatedBatches: BatchRecord[] = [];
      const stockMovements: StockMovementRecord[] = [];
      const registerEntries: RestrictedRegisterEntry[] = [];
      const complianceAudits: AuditLogRecord[] = [];
      const prerequisiteMedicines = new Map<string, { id: string; label: string; updatedAt?: number }>();
      const prerequisiteBatches = new Map<string, { id: string; label: string; updatedAt?: number }>();
      const prerequisiteLicences = new Map<string, { id: string; label: string; updatedAt?: number }>();

      let subtotalPaise = 0;
      let discountPaise = 0;
      let taxPaise = 0;
      let taxableValuePaise = 0;
      let cgstPaise = 0;
      let sgstPaise = 0;
      let igstPaise = 0;

      const storeLicences = await localDb.drugLicences
        .where("tenantId")
        .equals(input.tenantId)
        .toArray();

      // Pre-load linked sales & saleItems for the prescription inside the atomic rw transaction
      // so ALL prescription-required medicines (not just H/H1/X) respect refill/qty limits.
      const priorRxSaleIds = prescription
        ? new Set(
            (
              await localDb.sales
                .where("tenantId")
                .equals(input.tenantId)
                .filter(
                  (s) =>
                    s.prescriptionId === prescription.id &&
                    s.status === "completed",
                )
                .toArray()
            ).map((s) => s.id),
          )
        : new Set<string>();
      const priorRxSaleItems =
        priorRxSaleIds.size > 0
          ? await localDb.saleItems
              .where("tenantId")
              .equals(input.tenantId)
              .filter((si) => priorRxSaleIds.has(si.saleId))
              .toArray()
          : [];
      const priorRxRegisterRows = prescription
        ? await localDb.restrictedRegister
            .where("prescriptionId")
            .equals(prescription.id)
            .filter((r) => r.tenantId === input.tenantId)
            .toArray()
        : [];
      let hasRestrictedOrRxItems = false;

      // Combine repeated medicine lines safely; reject conflicting price/GST settings.
      const requested = new Map<string, CreateSaleItemInput>();

      for (const item of input.items) {
        const previous = requested.get(item.medicineId);

        if (previous) {
          if (
            previous.unitPricePaise !== item.unitPricePaise ||
            previous.gstRateBps !== item.gstRateBps ||
            previous.gstInclusive !== item.gstInclusive ||
            (previous.hsnCode?.trim() || "") !== (item.hsnCode?.trim() || "") ||
            Boolean(previous.manualTaxOverride) !== Boolean(item.manualTaxOverride)
          ) {
            throw new Error(
              "Duplicate medicine lines have conflicting unit price or GST settings. Combine them into a single line.",
            );
          }
          previous.quantity += item.quantity;
          previous.discountPaise =
            (previous.discountPaise ?? 0) + (item.discountPaise ?? 0);
          previous.taxPaise =
            previous.taxPaise === undefined && item.taxPaise === undefined
              ? undefined
              : (previous.taxPaise ?? 0) + (item.taxPaise ?? 0);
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

        const schedule = medicine.schedule;
        if (!canDispenseMedicine(access.role, medicine)) {
          throw new Error(
            `Restricted or prescription-required medicine (${medicine.name}${schedule ? `, Schedule ${schedule}` : ""}) can only be dispensed by an owner, manager, or pharmacist.`,
          );
        }

        let activeLicenceId: string | undefined;
        let activeLicencePharmacistRegNo: string | undefined;
        if (schedule === "H" || schedule === "H1" || schedule === "X") {
          const licenceCheck = evaluateLicenceForScheduleDispensing(
            storeLicences,
            schedule,
            input.saleDate,
            { userId: access.userId, role: access.role },
          );
          if (!licenceCheck.authorized) {
            throw new Error(
              licenceCheck.reason ||
                `Store drug licence/pharmacist verification is not valid for Schedule ${schedule}.`,
            );
          }
          activeLicenceId = licenceCheck.licence?.id;
          activeLicencePharmacistRegNo = licenceCheck.licence?.pharmacistRegNo;
          if (licenceCheck.licence) {
            prerequisiteLicences.set(licenceCheck.licence.id, {
              id: licenceCheck.licence.id,
              label: licenceCheck.licence.licenceNumber,
              updatedAt: licenceCheck.licence.updatedAt,
            });
          }
        }

        const needsRx = isMedicinePrescriptionRequired(medicine);

        if (needsRx) {
          hasRestrictedOrRxItems = true;
          if (options.mode === "otc_only") {
            throw new Error(
              `Online cloud authorization is required to dispense ${medicine.name}${schedule ? ` (Schedule ${schedule})` : ""}. Offline restricted and prescription-required dispensing is disabled in this pilot; use createRestrictedSaleOnline() while connected online.`,
            );
          }
        }

        if (needsRx && !prescription) {
          throw new Error(
            `A valid prescription reference is required to dispense ${medicine.name}${schedule ? ` (Schedule ${schedule})` : ""}.`,
          );
        }

        if (needsRx && prescription) {
          // Enforce prescription date validity
          if (saleDateKey < prescription.prescriptionDate) {
            throw new Error(
              `Sale date (${saleDateKey}) cannot precede prescription date (${prescription.prescriptionDate}) for ${prescription.referenceNumber}.`,
            );
          }
          if (prescription.validUntil && saleDateKey > prescription.validUntil) {
            throw new Error(
              `Prescription ${prescription.referenceNumber} expired on ${prescription.validUntil} and cannot be dispensed on ${saleDateKey}.`,
            );
          }
          // Enforce customer binding whenever prescription identifies a customer
          if (
            prescription.customerId &&
            input.customerId !== prescription.customerId
          ) {
            throw new Error(
              `Prescription ${prescription.referenceNumber} is bound to a specific customer and cannot be dispensed to a different or walk-in customer.`,
            );
          }

          const prescribedItem = prescription.items.find(
            (p) => p.medicineId === medicine.id,
          );
          if (!prescribedItem) {
            throw new Error(
              `Prescription ${prescription.referenceNumber} does not authorize dispensing ${medicine.name}.`,
            );
          }

          if (item.quantity > prescribedItem.prescribedQuantity) {
            throw new Error(
              `Quantity (${item.quantity}) for ${medicine.name} exceeds prescribed quantity (${prescribedItem.prescribedQuantity}) on ${prescription.referenceNumber}.`,
            );
          }

          // Check cumulative dispensed qty across ALL needsRx medicines (not only H/H1/X)
          // deduplicating by saleId:medicineId:batchId inside this rw transaction.
          const qtyByKey = new Map<string, number>();
          for (const r of priorRxRegisterRows) {
            if (r.medicineId !== medicine.id) continue;
            const key = `${r.saleId}:${r.medicineId}:${r.batchId}`;
            qtyByKey.set(key, Math.max(qtyByKey.get(key) ?? 0, r.quantitySupplied));
          }
          for (const si of priorRxSaleItems) {
            if (si.medicineId !== medicine.id) continue;
            const key = `${si.saleId}:${si.medicineId}:${si.batchId}`;
            qtyByKey.set(key, Math.max(qtyByKey.get(key) ?? 0, si.quantity));
          }
          let alreadyDispensedQty = 0;
          for (const qty of qtyByKey.values()) {
            alreadyDispensedQty += qty;
          }

          const allowedRefills = prescription.allowRefill
            ? Math.max(0, prescription.maxRefills ?? 0)
            : 0;
          const totalAuthorizedQty =
            prescribedItem.prescribedQuantity * (1 + allowedRefills);

          if (
            alreadyDispensedQty >= prescribedItem.prescribedQuantity &&
            !prescription.allowRefill
          ) {
            throw new Error(
              `Prescription ${prescription.referenceNumber} for ${medicine.name} has already been dispensed and does not allow refills.`,
            );
          }

          if (alreadyDispensedQty + item.quantity > totalAuthorizedQty) {
            const remaining = Math.max(
              0,
              totalAuthorizedQty - alreadyDispensedQty,
            );
            throw new Error(
              `Dispensing ${item.quantity} of ${medicine.name} exceeds remaining authorized quantity (${remaining} left including refills) on ${prescription.referenceNumber}.`,
            );
          }
        }

        if (schedule === "X" && prescription && !prescription.isDuplicateRetained) {
          throw new Error(
            `Schedule X medicine (${medicine.name}) requires a duplicate prescription copy marked as retained (Rule 65(9)(a)).`,
          );
        }

        const batches = await localDb.batches
          .where("[tenantId+medicineId]")
          .equals([input.tenantId, item.medicineId])
          .toArray();

        const fefo = selectFefoBatches(batches, item.quantity, now);
        const eligibleBatches = fefo.eligible;
        const availableStock = fefo.totalAvailable;

        if (availableStock < item.quantity) {
          throw new Error(
            `Insufficient unexpired, non-recalled stock for ${medicine.name}. Available: ${availableStock}. Required: ${item.quantity}.`,
          );
        }

        let remainingQuantity = item.quantity;

        const itemDiscount = item.discountPaise ?? 0;
        const grossPaise = item.quantity * item.unitPricePaise;

        if (!Number.isSafeInteger(grossPaise)) {
          throw new Error("Sale amount is too large.");
        }

        if (itemDiscount > grossPaise) {
          throw new Error(
            `Discount cannot exceed selling amount for ${medicine.name}.`,
          );
        }

        const effectiveRateBps = item.gstRateBps ?? medicine.gstRateBps;
        const effectiveInclusive =
          item.gstInclusive ?? medicine.gstInclusive ?? false;
        const effectiveHsn = item.hsnCode?.trim() || medicine.hsnCode;

        let itemTax = item.taxPaise ?? 0;
        let itemTaxable = grossPaise - itemDiscount;
        let itemCgst = supplyType === "inter_state" ? 0 : Math.floor(itemTax / 2);
        let itemSgst = supplyType === "inter_state" ? 0 : itemTax - itemCgst;
        let itemIgst = supplyType === "inter_state" ? itemTax : 0;
        let itemSubtotalContribution = grossPaise;
        let lineTotalPaise = grossPaise - itemDiscount + itemTax;

        const shouldAutoCalculateGst =
          effectiveRateBps !== undefined &&
          !item.manualTaxOverride &&
          (item.taxPaise === undefined || item.taxPaise === 0);

        if (shouldAutoCalculateGst && effectiveRateBps !== undefined) {
          const gstCalc = calculateLineGst({
            quantity: item.quantity,
            unitPricePaise: item.unitPricePaise,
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
          lineTotalPaise = gstCalc.lineTotalPaise;
          // For inclusive MRP billing, keep subtotal - discount + tax === total invariant exact.
          itemSubtotalContribution = gstCalc.taxableValuePaise + itemDiscount;
        }

        if (!Number.isSafeInteger(lineTotalPaise) || lineTotalPaise < 0) {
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

          updatedBatches.push(updatedBatch);
          if (needsRx) {
            prerequisiteMedicines.set(medicine.id, {
              id: medicine.id,
              label: medicine.name,
              updatedAt: medicine.updatedAt,
            });
            prerequisiteBatches.set(batch.id, {
              id: batch.id,
              label: batch.batchNumber,
              updatedAt: batch.updatedAt,
            });
          }

          const idScope = `${medicine.id}:${batch.id}`;
          const shouldCreateRegister =
            (schedule === "H" || schedule === "H1" || schedule === "X") &&
            Boolean(prescription);
          const registerEntryId = shouldCreateRegister
            ? getStableId(options.stableIds, `reg:${idScope}`)
            : undefined;

          const saleItem: SaleItemRecord = {
            id: getStableId(options.stableIds, `item:${idScope}`),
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
            taxableValuePaise: Math.round(
              itemTaxable * allocatedQuantity / item.quantity,
            ),
            cgstPaise: Math.round(
              itemCgst * allocatedQuantity / item.quantity,
            ),
            sgstPaise: Math.round(
              itemSgst * allocatedQuantity / item.quantity,
            ),
            igstPaise: Math.round(
              itemIgst * allocatedQuantity / item.quantity,
            ),
            hsnCode: effectiveHsn,
            gstRateBps: effectiveRateBps,
            gstInclusive: effectiveInclusive,
            schedule,
            drugLicenceId: activeLicenceId,
            restrictedRegisterId: registerEntryId,
            lineTotalPaise: 0,
            createdAt: now,
          };

          saleItems.push(saleItem);

          if (
            (schedule === "H" || schedule === "H1" || schedule === "X") &&
            prescription &&
            registerEntryId
          ) {
            const meta = SCHEDULE_METADATA[schedule];
            const retentionYears = (meta.retentionYears === 3 ? 3 : 2) as 2 | 3;
            const entry: RestrictedRegisterEntry = {
              id: registerEntryId,
              tenantId: input.tenantId,
              operationId: getStableId(options.stableIds, `regOp:${idScope}`),
              schedule,
              serialNumber: `${schedule}-${saleDateKey.replace(/-/g, "")}-${registerEntryId.slice(0, 6).toUpperCase()}`,
              saleId,
              invoiceNumber: input.invoiceNumber.trim(),
              saleDate: saleDateKey,
              medicineId: medicine.id,
              medicineName: medicine.name,
              batchId: batch.id,
              batchNumber: batch.batchNumber,
              expiryMonth: batch.expiryMonth,
              expiryYear: batch.expiryYear,
              quantitySupplied: allocatedQuantity,
              prescriptionId: prescription.id,
              prescriptionReference: prescription.referenceNumber,
              doctorName: prescription.doctorName,
              doctorAddress: prescription.doctorAddress,
              patientName: prescription.patientName,
              patientAddress: prescription.patientAddress,
              dispensedBy: access.userId,
              dispensedByName: access.role,
              dispensedByPharmacistRegNo: activeLicencePharmacistRegNo,
              drugLicenceId: activeLicenceId,
              retentionYears,
              retentionUntilDate: addYearsToIsoDate(saleDateKey, retentionYears),
              createdAt: now,
            };
            registerEntries.push(entry);
            complianceAudits.push({
              id: getStableId(options.stableIds, `audit:${idScope}`),
              tenantId: input.tenantId,
              entity: "restricted_register",
              entityId: entry.id,
              action: "dispense",
              description: `Dispensed Schedule ${schedule} medicine ${medicine.name} (Batch ${batch.batchNumber}, Qty ${allocatedQuantity}) under Rx ${prescription.referenceNumber}.`,
              performedBy: access.userId,
              performedByName: access.role,
              createdAt: now,
              metadata: {
                schedule,
                invoiceNumber: input.invoiceNumber.trim(),
                prescriptionReference: prescription.referenceNumber,
                batchNumber: batch.batchNumber,
                quantitySupplied: allocatedQuantity,
                drugLicenceId: activeLicenceId,
              },
            });
          }

          const movement: StockMovementRecord = {
            id: getStableId(options.stableIds, `mov:${idScope}`),
            tenantId: input.tenantId,
            medicineId: medicine.id,
            batchId: batch.id,
            type: "sale",
            quantityChange: -allocatedQuantity,
            referenceId: saleId,
            operationId: getStableId(options.stableIds, `movOp:${idScope}`),
            note: `Sale invoice ${input.invoiceNumber.trim()}`,
            createdAt: now,
            createdBy: input.createdBy,
          };

          stockMovements.push(movement);

          remainingQuantity -= allocatedQuantity;
        }

        // Reconcile multi-batch integer splits so sums match authoritative line totals exactly
        // and GST-inclusive MRP lines are NEVER double-taxed (lineTotalPaise === taxable + tax).
        const medicineItems = saleItems.filter(
          (saleItem) => saleItem.medicineId === medicine.id,
        );

        let distDiscount = 0;
        let distTaxable = 0;
        let distCgst = 0;
        let distSgst = 0;
        let distIgst = 0;

        medicineItems.forEach((saleItem, index) => {
          const isLast = index === medicineItems.length - 1;
          const share = (total: number, distributed: number) =>
            isLast
              ? total - distributed
              : Math.round((total * saleItem.quantity) / item.quantity);

          const rowDiscount = share(itemDiscount, distDiscount);
          const rowTaxable = share(itemTaxable, distTaxable);
          const rowCgst = share(itemCgst, distCgst);
          const rowSgst = share(itemSgst, distSgst);
          const rowIgst = share(itemIgst, distIgst);
          const rowTax = rowCgst + rowSgst + rowIgst;
          const rowTotal = rowTaxable + rowTax;

          saleItem.discountPaise = rowDiscount;
          saleItem.taxableValuePaise = rowTaxable;
          saleItem.cgstPaise = rowCgst;
          saleItem.sgstPaise = rowSgst;
          saleItem.igstPaise = rowIgst;
          saleItem.taxPaise = rowTax;
          saleItem.lineTotalPaise = rowTotal;

          distDiscount += rowDiscount;
          distTaxable += rowTaxable;
          distCgst += rowCgst;
          distSgst += rowSgst;
          distIgst += rowIgst;
        });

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

      if (!Number.isSafeInteger(totalPaise) || totalPaise < 0) {
        throw new Error("Invalid sale total.");
      }

      const { roundOffPaise, roundedTotalPaise } = calculateSection170RoundOff(totalPaise);

      // Permit legitimate CGST Sec. 170 rounded cash settlement (up or down) only.
      const maxSettleablePaise =
        input.paymentMethod === "cash"
          ? Math.max(totalPaise, roundedTotalPaise)
          : totalPaise;
      if (input.paidPaise > maxSettleablePaise) {
        throw new Error("Paid amount cannot exceed the payable sale total.");
      }

      const isSection170CashSettlement =
        input.paymentMethod === "cash" &&
        roundOffPaise !== 0 &&
        roundedTotalPaise > 0 &&
        input.paidPaise === roundedTotalPaise;
      const duePaise = isSection170CashSettlement
        ? 0
        : Math.max(0, totalPaise - input.paidPaise);

      const resolvedCloudAuthStatus: NonNullable<SaleRecord["cloudAuthStatus"]> =
        options.mode === "online_atomic" && hasRestrictedOrRxItems
          ? "cloud_verified"
          : "local_unrestricted";

      const sale: SaleRecord = {
        id: saleId,
        tenantId: input.tenantId,
        invoiceNumber: input.invoiceNumber.trim(),
        financialYear,
        customerId: input.customerId,
        customerName,
        customerPhone,
        customerGstin: input.customerGstin?.trim().toUpperCase() || undefined,
        supplyType,
        placeOfSupplyState: input.placeOfSupplyState?.trim() || undefined,
        prescriptionId: prescription?.id,
        prescriptionReference: prescription?.referenceNumber,
        saleDate: input.saleDate,
        items: saleItems,
        subtotalPaise,
        discountPaise,
        taxPaise,
        taxableValuePaise,
        cgstPaise,
        sgstPaise,
        igstPaise,
        roundOffPaise,
        totalPaise,
        paidPaise: input.paidPaise,
        duePaise,
        paymentMethod: input.paymentMethod,
        status: "completed",
        cloudAuthStatus: resolvedCloudAuthStatus,
        notes: input.notes?.trim() || undefined,
        createdAt: now,
        updatedAt: now,
        createdBy: input.createdBy,
      };

      if (hasRestrictedOrRxItems) {
        const schedulesPresent = Array.from(
          new Set(
            saleItems
              .map((si) => si.schedule)
              .filter((s): s is NonNullable<typeof s> => Boolean(s)),
          ),
        );
        complianceAudits.push({
          id: getStableId(options.stableIds, "saleAudit"),
          tenantId: input.tenantId,
          entity: "sale",
          entityId: saleId,
          action: "create",
          description: `Authorized prescription sale invoice ${sale.invoiceNumber}`,
          performedBy: access.userId,
          performedByName: access.role,
          createdAt: now,
          metadata: {
            invoiceNumber: sale.invoiceNumber,
            saleId,
            itemCount: saleItems.length,
            prescriptionRequired: true,
            hasRestrictedRegister: registerEntries.length > 0,
            schedulesPresent,
            totalPaise,
          },
        });
      }

      const prerequisites: EnsureRestrictedPrerequisitesInput | undefined =
        hasRestrictedOrRxItems && prescription
          ? {
              tenantId: input.tenantId,
              prescriptionId: prescription.id,
              prescriptionReference: prescription.referenceNumber,
              medicines: Array.from(prerequisiteMedicines.values()),
              batches: Array.from(prerequisiteBatches.values()),
              drugLicences: Array.from(prerequisiteLicences.values()),
            }
          : undefined;

      const batchesById = new Map(
        updatedBatches.map((b) => [b.id, b]),
      );
      const journalEntry = buildSaleJournalEntry({
        sale,
        saleItems,
        batchesById,
        actorId: access.userId,
        entryId: getStableId(options.stableIds, "saleJournal"),
        getLineId: (idx) =>
          getStableId(options.stableIds, `saleJournalLine:${idx}`),
      });

      return {
        sale,
        saleItems,
        updatedBatches,
        stockMovements,
        registerEntries,
        complianceAudits,
        journalEntry,
        hasRestrictedOrRxItems,
        prescriptionId: prescription?.id,
        prerequisites,
      };
    },
  );
}

export async function verifyCommittedRestrictedSaleLocally(
  bundle: PreparedSaleBundle,
): Promise<boolean> {
  const savedSale = await localDb.sales.get(bundle.sale.id);
  if (
    !savedSale ||
    savedSale.tenantId !== bundle.sale.tenantId ||
    savedSale.cloudAuthStatus !== "cloud_verified"
  ) {
    return false;
  }

  const savedItems = await localDb.saleItems
    .where("[tenantId+saleId]")
    .equals([bundle.sale.tenantId, bundle.sale.id])
    .toArray();
  const savedItemIds = new Set(savedItems.map((i) => i.id));
  if (bundle.saleItems.some((item) => !savedItemIds.has(item.id))) {
    return false;
  }

  const savedMovementIds = new Set(
    (
      await Promise.all(
        bundle.stockMovements.map((m) => localDb.stockMovements.get(m.id)),
      )
    )
      .filter((m): m is StockMovementRecord => Boolean(m && m.tenantId === bundle.sale.tenantId))
      .map((m) => m.id),
  );
  if (bundle.stockMovements.some((m) => !savedMovementIds.has(m.id))) {
    return false;
  }

  if (bundle.registerEntries.length > 0) {
    const savedRegisters = await Promise.all(
      bundle.registerEntries.map((r) => localDb.restrictedRegister.get(r.id)),
    );
    const savedRegIds = new Set(
      savedRegisters
        .filter((r): r is RestrictedRegisterEntry => Boolean(r && r.tenantId === bundle.sale.tenantId))
        .map((r) => r.id),
    );
    if (bundle.registerEntries.some((r) => !savedRegIds.has(r.id))) {
      return false;
    }
  }

  if (bundle.complianceAudits.length > 0) {
    const savedAudits = await Promise.all(
      bundle.complianceAudits.map((a) => localDb.auditLogs.get(a.id)),
    );
    const savedAuditIds = new Set(
      savedAudits
        .filter((a): a is AuditLogRecord => Boolean(a && a.tenantId === bundle.sale.tenantId))
        .map((a) => a.id),
    );
    if (bundle.complianceAudits.some((a) => !savedAuditIds.has(a.id))) {
      return false;
    }
  }

  if (bundle.journalEntry) {
    const savedJournal = await localDb.journalEntries
      .where("[tenantId+operationId]")
      .equals([bundle.sale.tenantId, bundle.journalEntry.operationId])
      .first();
    if (
      !savedJournal ||
      savedJournal.tenantId !== bundle.sale.tenantId ||
      savedJournal.status !== "posted"
    ) {
      return false;
    }
  }

  return true;
}

/**
 * Persists or safely repairs a sale that has ALREADY been atomically committed
 * to Firestore via `commitRestrictedSaleAtomically`.
 * Idempotent across partial local failures and NEVER enqueues separate-document
 * `syncQueue` operations for sale/items/register/batches/stockMovements.
 */
export async function persistCommittedRestrictedSaleLocally(
  bundle: PreparedSaleBundle,
): Promise<SaleRecord> {
  if (!bundle.hasRestrictedOrRxItems || bundle.sale.cloudAuthStatus !== "cloud_verified") {
    throw new Error("Only cloud-verified restricted sales can be persisted through this path.");
  }

  await localDb.transaction(
    "rw",
    [
      localDb.sales,
      localDb.saleItems,
      localDb.batches,
      localDb.stockMovements,
      localDb.restrictedRegister,
      localDb.auditLogs,
      localDb.accounts,
      localDb.journalEntries,
    ],
    async () => {
      const existingSale = await localDb.sales.get(bundle.sale.id);
      if (!existingSale) {
        await localDb.sales.add(bundle.sale);
      }

      const existingItems = await localDb.saleItems
        .where("[tenantId+saleId]")
        .equals([bundle.sale.tenantId, bundle.sale.id])
        .toArray();
      const existingItemIds = new Set(existingItems.map((i) => i.id));
      const missingItems = bundle.saleItems.filter(
        (i) => !existingItemIds.has(i.id),
      );
      if (missingItems.length > 0) {
        await localDb.saleItems.bulkAdd(missingItems);
      }

      const existingMovements = (
        await Promise.all(
          bundle.stockMovements.map((m) => localDb.stockMovements.get(m.id)),
        )
      ).filter((m): m is StockMovementRecord => Boolean(m));
      const existingMovementIds = new Set(existingMovements.map((m) => m.id));
      const missingMovements = bundle.stockMovements.filter(
        (m) => !existingMovementIds.has(m.id),
      );

      // Apply batch stock decrements ONLY for batches whose corresponding sale
      // movement was not yet persisted, preventing double decrement across retries.
      if (missingMovements.length > 0) {
        const missingMovementBatchIds = new Set(
          missingMovements.map((m) => m.batchId),
        );
        for (const batch of bundle.updatedBatches) {
          if (!missingMovementBatchIds.has(batch.id)) continue;
          const deductedForThisSale = bundle.stockMovements
            .filter(
              (m) =>
                m.batchId === batch.id &&
                !existingMovementIds.has(m.id) &&
                m.quantityChange < 0,
            )
            .reduce((sum, m) => sum + Math.abs(m.quantityChange), 0);
          const currentBatch = await localDb.batches.get(batch.id);
          if (currentBatch) {
            await localDb.batches.put({
              ...currentBatch,
              quantity: Math.max(0, currentBatch.quantity - deductedForThisSale),
              updatedAt: Math.max(currentBatch.updatedAt, batch.updatedAt),
            });
          } else {
            await localDb.batches.put(batch);
          }
        }
        await localDb.stockMovements.bulkAdd(missingMovements);
      }

      if (bundle.registerEntries.length > 0) {
        const existingRegisters = (
          await Promise.all(
            bundle.registerEntries.map((r) => localDb.restrictedRegister.get(r.id)),
          )
        ).filter((r): r is RestrictedRegisterEntry => Boolean(r));
        const existingRegisterIds = new Set(existingRegisters.map((r) => r.id));
        const missingRegisters = bundle.registerEntries.filter(
          (r) => !existingRegisterIds.has(r.id),
        );
        if (missingRegisters.length > 0) {
          await localDb.restrictedRegister.bulkAdd(missingRegisters);
        }
      }

      if (bundle.complianceAudits.length > 0) {
        const existingAudits = (
          await Promise.all(
            bundle.complianceAudits.map((a) => localDb.auditLogs.get(a.id)),
          )
        ).filter((a): a is AuditLogRecord => Boolean(a));
        const existingAuditIds = new Set(existingAudits.map((a) => a.id));
        const missingAudits = bundle.complianceAudits.filter(
          (a) => !existingAuditIds.has(a.id),
        );
        if (missingAudits.length > 0) {
          await localDb.auditLogs.bulkAdd(missingAudits);
        }
      }

      const batchesById = new Map(
        bundle.updatedBatches.map((b) => [b.id, b]),
      );
      await postSaleJournalInTx({
        sale: bundle.sale,
        saleItems: bundle.saleItems,
        batchesById,
        actorId: bundle.sale.createdBy,
        queueSync: false,
        prebuiltEntry: bundle.journalEntry,
      });
    },
  );

  const verified = await verifyCommittedRestrictedSaleLocally(bundle);
  if (!verified) {
    throw new Error("Local verification failed: committed restricted sale was not persisted.");
  }

  return bundle.sale;
}

/**
 * Ordinary OTC-only sale creation (supports offline operation + syncQueue).
 * Strictly fails closed for ANY Schedule H, H1, X, or prescription-required medicine,
 * even if called directly without the UI.
 */
export async function createSale(input: CreateSaleInput) {
  const access = assertTenantAccess(input.tenantId, "New Sale", "manage");

  validateActor(input.createdBy);
  if (input.createdBy !== access.userId) {
    throw new Error("The active user does not match the sale creator.");
  }
  validateInput(input);

  // Re-validate and persist inside a single atomic rw Dexie transaction so
  // concurrent local calls cannot double-sell stock or duplicate invoices.
  return localDb.transaction(
    "rw",
    [
      localDb.sales,
      localDb.saleItems,
      localDb.medicines,
      localDb.batches,
      localDb.customers,
      localDb.stockMovements,
      localDb.drugLicences,
      localDb.prescriptions,
      localDb.restrictedRegister,
      localDb.auditLogs,
      localDb.syncQueue,
      localDb.accounts,
      localDb.journalEntries,
    ],
    async () => {
      const bundle = await buildValidatedSaleBundle(input, access, {
        mode: "otc_only",
      });

      for (const batch of bundle.updatedBatches) {
        await localDb.batches.put(batch);
        await enqueueSync(
          input.tenantId,
          "batch",
          batch.id,
          "update",
          batch,
          access.userId,
        );
      }

      await localDb.sales.add(bundle.sale);
      await localDb.saleItems.bulkAdd(bundle.saleItems);
      await localDb.stockMovements.bulkAdd(bundle.stockMovements);

      await enqueueSync(
        input.tenantId,
        "sale",
        bundle.sale.id,
        "create",
        bundle.sale,
        access.userId,
      );

      for (const saleItem of bundle.saleItems) {
        await enqueueSync(
          input.tenantId,
          "saleItem",
          saleItem.id,
          "create",
          saleItem,
          access.userId,
        );
      }

      for (const movement of bundle.stockMovements) {
        await enqueueSync(
          input.tenantId,
          "stockMovement",
          movement.id,
          "create",
          movement,
          access.userId,
          movement.operationId,
        );
      }

      const batchesById = new Map(
        bundle.updatedBatches.map((b) => [b.id, b]),
      );
      await postSaleJournalInTx({
        sale: bundle.sale,
        saleItems: bundle.saleItems,
        batchesById,
        actorId: access.userId,
        queueSync: true,
        prebuiltEntry: bundle.journalEntry,
      });

      return bundle.sale;
    },
  );
}

/**
 * Authoritative pilot entry point for Schedule H/H1/X and prescription-required sales.
 * Requires active online connectivity, commits atomically to Firestore BEFORE marking
 * the sale completed locally, and bypasses the separate-document syncQueue entirely.
 */
export async function createRestrictedSaleOnline(
  input: CreateSaleInput,
  options: CreateRestrictedSaleOnlineOptions = {},
): Promise<{ sale: SaleRecord; commitStatus: "committed" | "already_committed" }> {
  const access = assertTenantAccess(input.tenantId, "New Sale", "manage");

  validateActor(input.createdBy);
  if (input.createdBy !== access.userId) {
    throw new Error("The active user does not match the sale creator.");
  }
  validateInput(input);

  const stableIds = options.stableIds ?? createStableSaleIds();
  const isOnline =
    options.isOnline ??
    (typeof navigator === "undefined" ? true : navigator.onLine);

  if (!isOnline) {
    throw new RestrictedSaleError(
      "You are offline. Restricted (Schedule H/H1/X) and prescription-required sales cannot be completed offline in this pilot. Reconnect to the internet and retry.",
      { stage: "offline", cloudCommitted: false, stableIds },
    );
  }

  let bundle: PreparedSaleBundle;
  try {
    bundle = await buildValidatedSaleBundle(input, access, {
      mode: "online_atomic",
      stableIds,
    });
  } catch (err) {
    throw new RestrictedSaleError(
      err instanceof Error ? err.message : "Restricted sale validation failed.",
      { stage: "validation", cloudCommitted: false, stableIds, cause: err },
    );
  }

  if (!bundle.hasRestrictedOrRxItems) {
    const sale = await createSale(input);
    return { sale, commitStatus: "committed" };
  }

  if (!bundle.prescriptionId || !bundle.prerequisites) {
    throw new RestrictedSaleError(
      "A valid prescription is required for atomic cloud authorization.",
      { stage: "validation", cloudCommitted: false, stableIds },
    );
  }

  try {
    if (options.ensurePrerequisites) {
      await options.ensurePrerequisites(bundle.prerequisites);
    } else if (!options.commitToCloud) {
      if (!firestore) {
        throw new Error(
          "Cloud database (Firestore) is not initialized. Restricted dispensing requires online cloud authorization.",
        );
      }
      await ensureRestrictedSaleCloudPrerequisites(firestore, bundle.prerequisites);
    }
  } catch (err) {
    throw new RestrictedSaleError(
      err instanceof Error ? err.message : "Cloud prerequisite check failed.",
      {
        stage: "validation",
        cloudCommitted: false,
        saleId: bundle.sale.id,
        stableIds,
        cause: err,
      },
    );
  }

  const commitPayload: AtomicRestrictedSaleCommitInput = {
    tenantId: input.tenantId,
    actorUserId: access.userId,
    sale: bundle.sale,
    saleItems: bundle.saleItems,
    restrictedRegisterEntries: bundle.registerEntries,
    stockMovements: bundle.stockMovements,
    updatedBatches: bundle.updatedBatches,
    auditLogs: bundle.complianceAudits,
    journalEntry: bundle.journalEntry ?? undefined,
    prescriptionId: bundle.prescriptionId,
    nowMs: bundle.sale.createdAt,
  };

  let commitResult: AtomicRestrictedSaleCommitResult;
  try {
    if (options.commitToCloud) {
      commitResult = await options.commitToCloud(commitPayload);
    } else {
      if (!firestore) {
        throw new Error(
          "Cloud database (Firestore) is not initialized. Restricted dispensing requires online cloud authorization.",
        );
      }
      commitResult = await commitRestrictedSaleAtomically(firestore, commitPayload);
    }
  } catch (err) {
    throw new RestrictedSaleError(
      err instanceof Error
        ? `Cloud authorization failed — sale was NOT completed: ${err.message}`
        : "Cloud authorization failed — sale was NOT completed. Check your connection and retry.",
      {
        stage: "cloud_commit",
        cloudCommitted: false,
        saleId: bundle.sale.id,
        stableIds,
        cause: err,
      },
    );
  }

  // Persist durable recovery record in IndexedDB IMMEDIATELY after cloud commit
  // and BEFORE attempting local Dexie persistence so browser refresh/closure
  // can never orphan a cloud-committed restricted sale.
  // If recovery DB persistence ITSELF fails (quota, blocked IDB, unavailable DB),
  // retain the bundle in volatile memory and NEVER downgrade commitStatus to rejected.
  let recoveryPersisted: boolean;
  let recoveryErrorMessage: string | undefined;
  try {
    if (options.saveRecovery) {
      await options.saveRecovery({
        tenantId: input.tenantId,
        userId: access.userId,
        bundle,
        stableIds,
      });
    } else {
      await savePendingRestrictedRecovery({
        tenantId: input.tenantId,
        userId: access.userId,
        bundle,
        stableIds,
      });
    }
    recoveryPersisted = true;
  } catch (recoveryErr) {
    recoveryPersisted = false;
    recoveryErrorMessage =
      recoveryErr instanceof Error
        ? recoveryErr.message
        : "IndexedDB recovery persistence failed.";
    registerVolatileRestrictedRecovery({
      tenantId: input.tenantId,
      userId: access.userId,
      bundle,
      stableIds,
      recoveryError: recoveryErrorMessage,
    });
  }

  try {
    const savedSale = options.persistLocally
      ? await options.persistLocally(bundle)
      : await persistCommittedRestrictedSaleLocally(bundle);
    const verified = await verifyCommittedRestrictedSaleLocally(bundle);
    if (!verified) {
      throw new Error("Local verification failed: committed restricted sale was not persisted.");
    }
    if (recoveryPersisted) {
      try {
        await deletePendingRestrictedRecovery(bundle.sale.id);
      } catch {
        // Local sale is already verified in localDb; ignore cleanup error.
      }
    }
    clearVolatileRestrictedRecovery(bundle.sale.id);
    return { sale: savedSale, commitStatus: commitResult.status };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Local save failed.";
    if (recoveryPersisted) {
      try {
        await markRestrictedRecoveryAttemptFailed(bundle.sale.id, message);
      } catch (markErr) {
        const markMsg =
          markErr instanceof Error ? markErr.message : "Recovery update failed.";
        recoveryPersisted = false;
        recoveryErrorMessage = recoveryErrorMessage ?? markMsg;
        registerVolatileRestrictedRecovery({
          tenantId: input.tenantId,
          userId: access.userId,
          bundle,
          stableIds,
          recoveryError: recoveryErrorMessage,
          localError: message,
        });
      }
    } else {
      markVolatileRestrictedRecoveryAttemptFailed(bundle.sale.id, message);
    }

    if (!recoveryPersisted) {
      throw new RestrictedSaleError(
        `CLOUD COMMITTED — LOCAL RECOVERY REQUIRED (invoice ${bundle.sale.invoiceNumber}): Cloud transaction succeeded, local save failed (${message}), and recovery storage failed (${recoveryErrorMessage}). Keep this tab open and click Retry Local Save without creating a new invoice.`,
        {
          stage: "local_persist",
          cloudCommitted: true,
          recoveryPersisted: false,
          recoveryError: recoveryErrorMessage,
          saleId: bundle.sale.id,
          stableIds,
          bundle,
          cause: err,
        },
      );
    }

    throw new RestrictedSaleError(
      `Cloud commit succeeded (invoice ${bundle.sale.invoiceNumber}), but saving locally failed. Do not re-bill; click Retry Local Save to finish.`,
      {
        stage: "local_persist",
        cloudCommitted: true,
        recoveryPersisted: true,
        saleId: bundle.sale.id,
        stableIds,
        bundle,
        cause: err,
      },
    );
  }
}

async function recordSupervisorRecoveryAuditIfNeeded(
  tenantId: string,
  bundle: PreparedSaleBundle,
  access: ReturnType<typeof assertTenantAccess>,
): Promise<void> {
  if (access.userId === bundle.sale.createdBy) {
    return;
  }
  const now = Date.now();
  const audit: AuditLogRecord = {
    id: createId(),
    tenantId,
    entity: "sale",
    entityId: bundle.sale.id,
    action: "update",
    description: `Supervisor (${access.role}) reconciled local persistence for cloud-committed invoice ${bundle.sale.invoiceNumber} originally committed by ${bundle.sale.createdBy}.`,
    performedBy: access.userId,
    performedByName: access.role,
    createdAt: now,
    metadata: {
      recoveryType: "supervisor_local_reconciliation",
      originalActorId: bundle.sale.createdBy,
      invoiceNumber: bundle.sale.invoiceNumber,
      saleId: bundle.sale.id,
    },
  };
  await localDb.transaction(
    "rw",
    [localDb.auditLogs, localDb.syncQueue],
    async () => {
      await localDb.auditLogs.add(audit);
      await enqueueSync(
        tenantId,
        "auditLog",
        audit.id,
        "create",
        audit,
        access.userId,
      );
    },
  );
}

/**
 * Reconciles an already cloud-committed bundle (either volatile in-memory or durable)
 * cleanly into localDb without creating a second cloud sale and preserving the original
 * creator/dispenser attribution on all sale/register/stock/audit records.
 */
export async function reconcileCommittedRestrictedSaleBundle(
  tenantId: string,
  bundle: PreparedSaleBundle,
  options?: {
    persistLocally?: (bundle: PreparedSaleBundle) => Promise<SaleRecord>;
  },
): Promise<{ sale: SaleRecord; alreadySavedLocally: boolean }> {
  const access = assertTenantAccess(tenantId, "New Sale", "manage");
  if (
    bundle.sale.tenantId !== tenantId ||
    !canActorRecoverRecord(
      bundle.sale.tenantId,
      bundle.sale.createdBy,
      tenantId,
      access.userId,
      access.role,
    )
  ) {
    throw new Error(
      "You are not authorized to recover this pending restricted sale for this store.",
    );
  }

  try {
    const alreadySavedLocally = await verifyCommittedRestrictedSaleLocally(bundle);
    const savedSale = alreadySavedLocally
      ? bundle.sale
      : options?.persistLocally
        ? await options.persistLocally(bundle)
        : await persistCommittedRestrictedSaleLocally(bundle);
    const verified = await verifyCommittedRestrictedSaleLocally(bundle);
    if (!verified) {
      throw new Error(
        "Local verification failed: committed restricted sale was not persisted.",
      );
    }

    await recordSupervisorRecoveryAuditIfNeeded(tenantId, bundle, access);

    try {
      await deletePendingRestrictedRecovery(bundle.sale.id);
    } catch {
      // If durable recovery DB is currently unavailable, localDb is already verified;
      // clearing volatile state ensures user isn't trapped after verified local save.
    }
    clearVolatileRestrictedRecovery(bundle.sale.id);
    return { sale: savedSale, alreadySavedLocally };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Local save failed.";
    try {
      await markRestrictedRecoveryAttemptFailed(bundle.sale.id, message);
    } catch {
      // Ignore secondary recovery DB write error while volatile fallback exists.
    }
    markVolatileRestrictedRecoveryAttemptFailed(bundle.sale.id, message);
    throw err;
  }
}

export async function listPendingRestrictedRecoveries(
  tenantId: string,
  userId?: string,
): Promise<PendingRestrictedRecoveryRecord[]> {
  const access = assertTenantAccess(tenantId, "New Sale", "view");
  const targetUserId = userId?.trim() || access.userId;
  if (targetUserId !== access.userId) {
    throw new Error("The active user does not match the recovery owner.");
  }
  const allForTenant = await getPendingRestrictedRecoveries(tenantId);
  return allForTenant.filter((record) =>
    canActorRecoverRecord(
      record.tenantId,
      record.userId,
      tenantId,
      access.userId,
      access.role,
    ),
  );
}

export async function recoverPendingRestrictedSaleLocally(
  tenantId: string,
  userId: string,
  saleId: string,
  options?: {
    persistLocally?: (bundle: PreparedSaleBundle) => Promise<SaleRecord>;
  },
): Promise<{ sale: SaleRecord; alreadySavedLocally: boolean }> {
  const access = assertTenantAccess(tenantId, "New Sale", "manage");
  validateActor(userId);
  if (userId !== access.userId) {
    throw new Error("The active user does not match the recovery owner.");
  }

  let durableRecord: PendingRestrictedRecoveryRecord | undefined;
  try {
    durableRecord = await getPendingRestrictedRecoveryById(saleId);
  } catch {
    // Fall through to check volatile recovery if durable DB read is unavailable.
  }
  const volatileRecord = getVolatileRestrictedRecoveryById(saleId);
  const record = durableRecord ?? volatileRecord;

  if (
    !record ||
    record.tenantId !== tenantId ||
    !canActorRecoverRecord(
      record.tenantId,
      record.userId,
      tenantId,
      access.userId,
      access.role,
    )
  ) {
    throw new Error(
      "Pending recovery record not found or you are not authorized to recover it for this store.",
    );
  }

  return reconcileCommittedRestrictedSaleBundle(tenantId, record.bundle, options);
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
  const todayBounds = getIstDayBoundsMs();
  const sales = await getSales(tenantId);

  return Array.from({ length: safeDays }, (_, index) => {
    const offsetDays = index - (safeDays - 1);
    const dayStart = todayBounds.startMs + offsetDays * 86_400_000;
    const dayEnd = dayStart + 86_400_000;
    const dayBounds = getIstDayBoundsMs(dayStart + 12 * 3600_000);

    const daySales = sales.filter(
      (sale) =>
        sale.status === "completed" &&
        sale.saleDate >= dayStart &&
        sale.saleDate < dayEnd,
    );

    return {
      date: dayBounds.dateKey,
      label: new Date(dayStart + 12 * 3600_000).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        timeZone: "Asia/Kolkata",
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
