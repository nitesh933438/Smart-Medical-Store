
import type {
  BatchComplianceStatus,
  DrugSchedule,
  GstSupplyType,
} from "./complianceTypes";

export type StoreRole =
  | "super_admin"
  | "owner"
  | "manager"
  | "pharmacist"
  | "cashier"
  | "accountant"
  | "staff";

export interface TenantRecord {
  id: string;
  name: string;
  status: "active" | "suspended";
  createdAt: number;
}

export interface MedicineRecord {
  id: string;
  tenantId: string;
  name: string;
  genericName?: string;
  manufacturer?: string;
  sku?: string;
  category?: string;
  dosageForm?: string;
  strength?: string;
  packSize?: string;
  barcode?: string;
  description?: string;
  prescriptionRequired?: boolean;
  classificationDecisionReason?: string;
  classificationReviewedBy?: string;
  classificationReviewedAt?: number;
  schedule?: DrugSchedule;
  hsnCode?: string;
  gstRateBps?: number; // Integer basis points: 0, 500 (5%), 1200 (12%), 1800 (18%), 2800 (28%)
  gstInclusive?: boolean;
  restrictedWarning?: string;
  barcodeType?: "EAN-13" | "CODE128" | "MANUAL";
  status?: "active" | "inactive";
  createdAt: number;
  updatedAt: number;
}

export interface BatchRecord {
  id: string;
  tenantId: string;
  medicineId: string;
  batchNumber: string;
  batchBarcode?: string;
  expiryMonth: number;
  expiryYear: number;
  mrpPaise: number;
  purchasePaise: number;
  quantity: number;
  status?: BatchComplianceStatus;
  recallReason?: string;
  recalledAt?: number;
  recalledBy?: string;
  createdAt: number;
  updatedAt: number;
}

export type PurchaseStatus = "draft" | "completed" | "cancelled";

export interface PurchaseItemRecord {
  id: string;
  tenantId: string;
  purchaseId: string;
  medicineId: string;
  batchId: string;
  medicineName: string;
  batchNumber: string;
  expiryMonth: number;
  expiryYear: number;
  quantity: number;
  purchasePricePaise: number;
  mrpPaise: number;
  discountPaise: number;
  taxPaise: number;
  lineTotalPaise: number;
  hsnCode?: string;
  gstRateBps?: number;
  gstInclusive?: boolean;
  taxableValuePaise?: number;
  cgstPaise?: number;
  sgstPaise?: number;
  igstPaise?: number;
  createdAt: number;
}

export interface PurchaseRecord {
  id: string;
  tenantId: string;
  invoiceNumber: string;
  supplierId: string;
  supplierName: string;
  supplierGstin?: string;
  purchaseDate: number;
  financialYear?: string;
  supplyType?: GstSupplyType;
  placeOfSupplyState?: string;
  items: PurchaseItemRecord[];
  subtotalPaise: number;
  discountPaise: number;
  taxPaise: number;
  taxableValuePaise?: number;
  cgstPaise?: number;
  sgstPaise?: number;
  igstPaise?: number;
  roundOffPaise?: number;
  totalPaise: number;
  paidPaise: number;
  duePaise: number;
  paymentMethod?: PaymentMethod;
  status: PurchaseStatus;
  notes?: string;
  createdAt: number;
  updatedAt: number;
  createdBy: string;
}

export interface StockMovementRecord {
  id: string;
  tenantId: string;
  medicineId: string;
  batchId: string;
  type: "purchase" | "sale" | "return" | "adjustment" | "damage";
  quantityChange: number;
  referenceId?: string;
  operationId: string;
  note?: string;
  createdAt: number;
  createdBy: string;
}

export type SyncOperationStatus =
  | "pending"
  | "syncing"
  | "synced"
  | "failed";

export interface SyncOperation {
  id: string;
  tenantId: string;
  entity: string;
  recordId: string;
  operation: "create" | "update" | "delete";
  payload: unknown;
  createdAt: number;
  attempts: number;
  status: SyncOperationStatus;
  operationId?: string;
  actorId?: string;
  updatedAt?: number;
  syncedAt?: number;
  nextRetryAt?: number;
  lastError?: string;
  lastErrorCode?: string;
  conflictReason?: string;
  permissionRecoveryAttempted?: boolean;
  schemaVersion?: number;
  contentHash?: string;
}

export interface SyncCheckpointRecord {
  /** Composite key: `${tenantId}::${collection}` */
  id: string;
  tenantId: string;
  collection: string;
  lastSyncedUpdatedAt: number;
  lastDocumentId?: string;
  lastPulledAt: number;
  totalPulled: number;
}

export type SyncConflictStatus = "open" | "resolved";

export type SyncConflictReason =
  | "pending_local_edit"
  | "immutable_mismatch"
  | "stock_or_balance_divergence"
  | "version_conflict"
  | "tenant_mismatch"
  | "invalid_remote_record";

export type SyncConflictResolution = "keep_local" | "accept_cloud" | "dismiss";

export interface SyncConflictRecord {
  id: string;
  tenantId: string;
  collection: string;
  recordId: string;
  reason: SyncConflictReason;
  message: string;
  localSnapshot?: Record<string, unknown>;
  remoteSnapshot?: Record<string, unknown>;
  localHash?: string;
  remoteHash?: string;
  localUpdatedAt?: number;
  remoteUpdatedAt?: number;
  status: SyncConflictStatus;
  resolution?: SyncConflictResolution;
  resolvedBy?: string;
  resolvedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export type StoreApplicationStatus =
  | "pending"
  | "approved"
  | "rejected";

export interface StoreApplication {
  id: string;
  storeName: string;
  ownerName: string;
  ownerEmail: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  postalCode: string;
  userId: string;
  tenantId?: string;
  submittedAt?: unknown;
  status: StoreApplicationStatus;
  createdAt: number;
  updatedAt: number;
}

export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  phone?: string;
  tenantId?: string;
  applicationId?: string;
  role?: StoreRole;
  status: "pending" | "active" | "suspended" | "rejected";
  createdAt: number;
  updatedAt: number;
}

export interface SupplierRecord {
  id: string;
  tenantId: string;
  name: string;
  companyName?: string;
  phone: string;
  alternatePhone?: string;
  email?: string;
  gstin?: string;
  address?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  openingBalancePaise: number;
  status: "active" | "inactive";
  notes?: string;
  createdAt: number;
  updatedAt: number;
  createdBy: string;
}

export interface CustomerRecord {
  id: string;
  tenantId: string;
  name: string;
  phone: string;
  alternatePhone?: string;
  email?: string;
  address?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  openingBalancePaise: number;
  status: "active" | "inactive";
  notes?: string;
  createdAt: number;
  updatedAt: number;
  createdBy: string;
}

export type SaleStatus = "completed" | "cancelled";

export type PaymentMethod =
  | "cash"
  | "upi"
  | "card"
  | "bank_transfer"
  | "credit"
  | "other";

export interface SaleItemRecord {
  id: string;
  tenantId: string;
  saleId: string;
  medicineId: string;
  batchId: string;
  medicineName: string;
  batchNumber: string;
  expiryMonth: number;
  expiryYear: number;
  quantity: number;
  unitPricePaise: number;
  discountPaise: number;
  taxPaise: number;
  lineTotalPaise: number;
  hsnCode?: string;
  gstRateBps?: number;
  gstInclusive?: boolean;
  taxableValuePaise?: number;
  cgstPaise?: number;
  sgstPaise?: number;
  igstPaise?: number;
  schedule?: DrugSchedule;
  drugLicenceId?: string;
  restrictedRegisterId?: string;
  createdAt: number;
}

export interface SaleRecord {
  id: string;
  tenantId: string;
  invoiceNumber: string;
  financialYear?: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  customerGstin?: string;
  supplyType?: GstSupplyType;
  placeOfSupplyState?: string;
  prescriptionId?: string;
  prescriptionReference?: string;
  saleDate: number;
  items: SaleItemRecord[];
  subtotalPaise: number;
  discountPaise: number;
  taxPaise: number;
  taxableValuePaise?: number;
  cgstPaise?: number;
  sgstPaise?: number;
  igstPaise?: number;
  roundOffPaise?: number;
  totalPaise: number;
  paidPaise: number;
  duePaise: number;
  paymentMethod: PaymentMethod;
  status: SaleStatus;
  cloudAuthStatus?: "cloud_verified" | "pending_cloud_verification" | "local_unrestricted";
  notes?: string;
  createdAt: number;
  updatedAt: number;
  createdBy: string;
}

export type ExpenseCategory =
  | "rent"
  | "salary"
  | "electricity"
  | "transport"
  | "maintenance"
  | "office_supplies"
  | "other";

export interface ExpenseRecord {
  id: string;
  tenantId: string;
  category: ExpenseCategory;
  title: string;
  amountPaise: number;
  paymentMethod: PaymentMethod;
  expenseDate: number;
  description?: string;
  referenceNumber?: string;
  createdAt: number;
  updatedAt: number;
  createdBy: string;
}

export type AuditAction =
  | "create"
  | "update"
  | "delete"
  | "approve"
  | "reject"
  | "suspend"
  | "activate"
  | "login"
  | "logout"
  | "role_change"
  | "status_change"
  | "return"
  | "payment"
  | "opening_balance"
  | "reversal"
  | "adjustment"
  | "recall"
  | "dispense"
  | "licence_status"
  | "print"
  | "export"
  | "post"
  | "reconcile"
  | "close"
  | "reopen"
  | "restore"
  | "validate";

export type AuditEntity =
  | "medicine"
  | "batch"
  | "sale"
  | "purchase"
  | "expense"
  | "customer"
  | "supplier"
  | "staff"
  | "store"
  | "user"
  | "system"
  | "sales_return"
  | "purchase_return"
  | "payment_ledger"
  | "drug_licence"
  | "prescription"
  | "restricted_register"
  | "gst_note"
  | "barcode"
  | "account"
  | "journal_entry"
  | "reconciliation"
  | "backup";

export interface AuditLogRecord {
  id: string;
  tenantId: string;
  entity: AuditEntity;
  entityId: string;
  action: AuditAction;
  description: string;
  performedBy: string;
  performedByName: string;
  createdAt: number;
  metadata?: Record<string, unknown>;
}
