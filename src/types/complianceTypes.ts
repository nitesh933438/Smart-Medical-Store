export type DrugSchedule =
  | "OTC"
  | "G"
  | "H"
  | "H1"
  | "X"
  | "C"
  | "C1";

export type DrugLicenceCategory =
  | "form_20"
  | "form_21"
  | "form_20B"
  | "form_21B"
  | "form_20F"
  | "form_20G"
  | "other";

export type DrugLicenceType = "retail" | "wholesale" | "restricted";

export type DrugLicenceStatus =
  | "active"
  | "expiring_soon"
  | "expired"
  | "renewal_pending"
  | "suspended"
  | "surrendered";

export type PharmacistVerificationStatus =
  | "unverified"
  | "pending_review"
  | "manually_verified"
  | "rejected";

export type DrugLicencePermittedActivity =
  | "retail_general"
  | "retail_c_c1"
  | "wholesale_general"
  | "wholesale_c_c1"
  | "retail_schedule_x"
  | "wholesale_schedule_x";

export interface DrugLicenceRecord {
  id: string;
  tenantId: string;
  licenceNumber: string;
  category: DrugLicenceCategory;
  licenceType: DrugLicenceType;
  permittedActivities?: DrugLicencePermittedActivity[];
  issuingAuthority: string;
  state: string;
  issueDate: string; // YYYY-MM-DD
  validUntil?: string; // YYYY-MM-DD (legacy fixed expiry or renewal target)
  retentionFeeDueDate?: string; // YYYY-MM-DD (Rule 63 5-year retention fee due)
  documentRef?: string; // Reference path/filename/number only (no unsafe HTML)
  pharmacistName?: string;
  pharmacistRegNo?: string;
  pharmacistQualification?: string;
  pharmacistUserId?: string;
  authorizedDispenserIds?: string[];
  pharmacistVerificationStatus?: PharmacistVerificationStatus;
  pharmacistVerifiedAt?: number;
  pharmacistVerifiedBy?: string;
  pharmacistVerificationNote?: string;
  status: DrugLicenceStatus;
  notes?: string;
  createdAt: number;
  updatedAt: number;
  createdBy: string;
  updatedBy?: string;
}

export interface PrescribedItem {
  medicineId: string;
  medicineName: string;
  prescribedQuantity: number;
  dosageNote?: string;
}

/**
 * Intentionally collects only minimum statutory information under
 * Drugs and Cosmetics Rules, 1945 (Rule 65) — avoids unnecessary patient PII
 * such as Aadhaar numbers, religion, or full medical histories.
 */
export interface PrescriptionRecord {
  id: string;
  tenantId: string;
  referenceNumber: string;
  prescriptionDate: string; // YYYY-MM-DD
  validUntil?: string; // YYYY-MM-DD optional prescription validity expiry
  doctorName: string;
  doctorRegistrationNo?: string;
  doctorAddress?: string;
  customerId?: string;
  patientName: string;
  patientAddress?: string;
  items: PrescribedItem[];
  isDuplicateRetained?: boolean; // Statutory for Schedule X (Rule 65(9)(a))
  allowRefill?: boolean;
  maxRefills?: number;
  refillCount: number;
  documentRef?: string;
  notes?: string;
  createdAt: number;
  createdBy: string;
}

/**
 * Strictly append-only compliance register row created atomically when a
 * Schedule H, H1, or X medicine is dispensed. Retention periods:
 * - Schedule H1: 3 years (Rule 65(3)(h))
 * - Schedule H / X: 2 years (Rule 65(7) / Rule 65(9)(a))
 */
export interface RestrictedRegisterEntry {
  id: string;
  tenantId: string;
  operationId: string;
  schedule: "H" | "H1" | "X";
  serialNumber: string;
  saleId: string;
  invoiceNumber: string;
  saleDate: string; // YYYY-MM-DD
  medicineId: string;
  medicineName: string;
  batchId: string;
  batchNumber: string;
  expiryMonth: number;
  expiryYear: number;
  quantitySupplied: number;
  prescriptionId?: string;
  prescriptionReference?: string;
  doctorName: string;
  doctorAddress?: string;
  patientName: string;
  patientAddress?: string;
  dispensedBy: string;
  dispensedByName?: string;
  dispensedByPharmacistRegNo?: string;
  drugLicenceId?: string;
  retentionYears: 2 | 3;
  retentionUntilDate: string; // YYYY-MM-DD
  createdAt: number;
}

export type GstSupplyType = "intra_state" | "inter_state";

export interface GstNoteRecord {
  id: string;
  tenantId: string;
  operationId: string;
  noteType: "credit_note" | "debit_note";
  noteNumber: string; // <= 16 chars, Rule 46(b) compliant format
  noteDate: string; // YYYY-MM-DD
  financialYear: string; // e.g., "2025-26"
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
  totalTaxPaise: number;
  roundOffPaise: number;
  totalPaise: number;
  reason: string;
  createdAt: number;
  createdBy: string;
}

export interface GstRateBucket {
  gstRateBps: number;
  taxableValuePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalTaxPaise: number;
  totalPaise: number;
}

export interface GstHsnBucket extends GstRateBucket {
  hsnCode: string;
  quantity: number;
}

export interface GstSummaryReport {
  financialYear?: string;
  fromDate?: string;
  toDate?: string;
  salesCount: number;
  purchasesCount: number;
  creditNotesCount: number;
  debitNotesCount: number;
  outputTaxablePaise: number;
  outputCgstPaise: number;
  outputSgstPaise: number;
  outputIgstPaise: number;
  outputTaxPaise: number;
  inputTaxablePaise: number;
  inputCgstPaise: number;
  inputSgstPaise: number;
  inputIgstPaise: number;
  inputTaxPaise: number;
  creditNoteTaxPaise: number;
  debitNoteTaxPaise: number;
  netPayableCgstPaise: number;
  netPayableSgstPaise: number;
  netPayableIgstPaise: number;
  netPayableTaxPaise: number;
  bySalesRate: GstRateBucket[];
  byPurchaseRate: GstRateBucket[];
  bySalesHsn: GstHsnBucket[];
  byDate: Array<{
    date: string;
    salesTaxablePaise: number;
    salesTaxPaise: number;
    purchasesTaxablePaise: number;
    purchasesTaxPaise: number;
  }>;
}

export type BatchComplianceStatus = "active" | "recalled" | "quarantined";

export interface ExpiryAlertItem {
  batchId: string;
  medicineId: string;
  medicineName: string;
  batchNumber: string;
  expiryMonth: number;
  expiryYear: number;
  quantity: number;
  status: BatchComplianceStatus;
  severity: "expired" | "recalled" | "critical_30d" | "warning_90d";
  daysToExpiry: number;
}

export interface BarcodeLookupResult {
  matchedBy: "batch_barcode" | "medicine_barcode" | "sku";
  medicineId: string;
  medicineName: string;
  genericName?: string;
  hsnCode?: string;
  gstRateBps?: number;
  schedule?: DrugSchedule;
  prescriptionRequired: boolean;
  barcode?: string;
  matchedBatchId?: string;
  availableUnexpiredQty: number;
  eligibleBatches: Array<{
    id: string;
    batchNumber: string;
    expiryMonth: number;
    expiryYear: number;
    quantity: number;
    mrpPaise: number;
    status: BatchComplianceStatus;
  }>;
}
