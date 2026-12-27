import type { StoreRole } from "../types/domain";

export type StorePage =
  | "Overview"
  | "Medicines"
  | "Inventory & Batches"
  | "New Sale"
  | "Purchases"
  | "Sales Returns"
  | "Purchase Returns"
  | "Payment Ledger"
  | "Expenses"
  | "Customers"
  | "Suppliers"
  | "Reports"
  | "Accounting"
  | "Bank Reconciliation"
  | "Staff & Permissions"
  | "Audit Logs"
  | "Backup & Restore"
  | "Compliance"
  | "Settings";

export type PermissionLevel = "view" | "manage";

type RolePermissionMap = Record<
  StoreRole,
  Partial<Record<StorePage, PermissionLevel>>
>;

/**
 * Single authoritative RBAC matrix mirrored in:
 * - src/database/local/serviceAccess.ts
 * - src/app/* page components
 * - firestore.rules
 *
 * Unlisted role/page pairs are denied by default.
 * Note: "cashier" has Payment Ledger "manage" scoped exclusively to customer
 * receipts/returns (enforced by canViewSupplierLedger / canRecordSupplierPayment
 * and Firestore rules checking partyType == "customer").
 */
const ROLE_PERMISSIONS: RolePermissionMap = {
  owner: {
    Overview: "manage",
    Medicines: "manage",
    "Inventory & Batches": "manage",
    "New Sale": "manage",
    Purchases: "manage",
    "Sales Returns": "manage",
    "Purchase Returns": "manage",
    "Payment Ledger": "manage",
    Expenses: "manage",
    Customers: "manage",
    Suppliers: "manage",
    Reports: "manage",
    Accounting: "manage",
    "Bank Reconciliation": "manage",
    "Staff & Permissions": "manage",
    "Audit Logs": "manage",
    "Backup & Restore": "manage",
    Compliance: "manage",
    Settings: "manage",
  },
  manager: {
    Overview: "view",
    Medicines: "manage",
    "Inventory & Batches": "manage",
    "New Sale": "manage",
    Purchases: "manage",
    "Sales Returns": "manage",
    "Purchase Returns": "manage",
    "Payment Ledger": "manage",
    Expenses: "manage",
    Customers: "manage",
    Suppliers: "manage",
    Reports: "manage",
    Accounting: "manage",
    "Bank Reconciliation": "manage",
    "Staff & Permissions": "view",
    "Audit Logs": "view",
    Compliance: "manage",
    Settings: "view",
  },
  pharmacist: {
    Overview: "view",
    Medicines: "manage",
    "Inventory & Batches": "manage",
    "New Sale": "manage",
    Purchases: "manage",
    "Purchase Returns": "manage",
    "Sales Returns": "manage",
    Customers: "view",
    Suppliers: "manage",
    Reports: "view",
    Accounting: "view",
    Compliance: "manage",
  },
  cashier: {
    Overview: "view",
    Medicines: "view",
    "Inventory & Batches": "view",
    "New Sale": "manage",
    "Sales Returns": "manage",
    "Payment Ledger": "manage",
    Customers: "manage",
    Reports: "view",
    Compliance: "view",
  },
  accountant: {
    Overview: "view",
    Medicines: "view",
    "Inventory & Batches": "view",
    "New Sale": "view",
    Purchases: "view",
    "Sales Returns": "view",
    "Purchase Returns": "view",
    "Payment Ledger": "manage",
    Expenses: "manage",
    Customers: "view",
    Suppliers: "view",
    Reports: "manage",
    Accounting: "manage",
    "Bank Reconciliation": "manage",
    Compliance: "view",
  },
  staff: {
    Overview: "view",
    Medicines: "view",
    "Inventory & Batches": "view",
  },
  super_admin: {},
};

export function getPagePermission(
  role: StoreRole | null,
  page: StorePage,
): PermissionLevel | null {
  if (!role) return null;
  return ROLE_PERMISSIONS[role]?.[page] ?? null;
}

export function canAccessPage(
  role: StoreRole | null,
  page: StorePage,
): boolean {
  return getPagePermission(role, page) !== null;
}

export function canManagePage(
  role: StoreRole | null,
  page: StorePage,
): boolean {
  return getPagePermission(role, page) === "manage";
}

export function canViewCustomerLedger(role: StoreRole | null): boolean {
  return (
    role === "owner" ||
    role === "manager" ||
    role === "cashier" ||
    role === "accountant"
  );
}

export function canRecordCustomerPayment(role: StoreRole | null): boolean {
  return (
    role === "owner" ||
    role === "manager" ||
    role === "cashier" ||
    role === "accountant"
  );
}

export function canViewSupplierLedger(role: StoreRole | null): boolean {
  return role === "owner" || role === "manager" || role === "accountant";
}

export function canRecordSupplierPayment(role: StoreRole | null): boolean {
  return role === "owner" || role === "manager" || role === "accountant";
}

export function canDeleteStoreRecord(role: StoreRole | null): boolean {
  return role === "owner" || role === "manager";
}

export function canRecordStockMovementType(
  role: StoreRole | null,
  type: "purchase" | "sale" | "return" | "adjustment" | "damage",
): boolean {
  if (role === "owner" || role === "manager" || role === "pharmacist") {
    return true;
  }
  if (role === "cashier") {
    return type === "sale" || type === "return";
  }
  return false;
}

export function canManageDrugLicences(role: StoreRole | null): boolean {
  return role === "owner" || role === "manager";
}

export function canManagePrescriptions(role: StoreRole | null): boolean {
  return role === "owner" || role === "manager" || role === "pharmacist";
}

export function canViewRestrictedRegister(role: StoreRole | null): boolean {
  return (
    role === "owner" ||
    role === "manager" ||
    role === "pharmacist" ||
    role === "accountant"
  );
}

export function isMandatoryPrescriptionSchedule(schedule?: string): boolean {
  return schedule === "H" || schedule === "H1" || schedule === "X";
}

export function requiresExplicitScheduleClassification(schedule?: string): boolean {
  return schedule === "G" || schedule === "C" || schedule === "C1";
}

/**
 * Fail-closed medicine Rx policy:
 * - Schedule H, H1, X: always prescription-required.
 * - Schedule G, C, C1: fail closed (`true`) unless explicitly saved with
 *   `prescriptionRequired === false` after owner/manager formulation review.
 * - OTC / unscheduled: prescription-required only when `prescriptionRequired === true`.
 */
export function isMedicinePrescriptionRequired(
  medicine: { schedule?: string; prescriptionRequired?: boolean },
): boolean {
  if (isMandatoryPrescriptionSchedule(medicine.schedule)) {
    return true;
  }
  if (requiresExplicitScheduleClassification(medicine.schedule)) {
    return medicine.prescriptionRequired !== false;
  }
  return Boolean(medicine.prescriptionRequired);
}

export function canReviewScheduleClassification(role: StoreRole | null): boolean {
  return role === "owner" || role === "manager";
}

/**
 * Restricted schedule dispensing control (aligned with firestore.rules):
 * - Schedule H, H1, and X: strictly owner, manager, or pharmacist.
 * - OTC / C / C1 / G (ONLY when explicitly approved as non-Rx `prescriptionRequired: false`):
 *   owner, manager, pharmacist, or cashier.
 *   Whenever `isMedicinePrescriptionRequired(medicine)` is true (including
 *   unclassified/default Schedule G, C, C1 or flagged OTC), cashiers are blocked
 *   under the Drugs & Cosmetics Rules 1945 Rule 65(2) pilot supervision policy.
 */
export function canDispenseSchedule(
  role: StoreRole | null,
  schedule?: string,
): boolean {
  if (!role) return false;
  if (isMandatoryPrescriptionSchedule(schedule)) {
    return role === "owner" || role === "manager" || role === "pharmacist";
  }
  return (
    role === "owner" ||
    role === "manager" ||
    role === "pharmacist" ||
    role === "cashier"
  );
}

export function canDispensePrescriptionRequired(role: StoreRole | null): boolean {
  return role === "owner" || role === "manager" || role === "pharmacist";
}

export function canDispenseMedicine(
  role: StoreRole | null,
  medicine: { schedule?: string; prescriptionRequired?: boolean },
): boolean {
  if (!role) return false;
  if (isMedicinePrescriptionRequired(medicine)) {
    return canDispensePrescriptionRequired(role);
  }
  return canDispenseSchedule(role, medicine.schedule);
}

export function canRecallBatch(role: StoreRole | null): boolean {
  return role === "owner" || role === "manager" || role === "pharmacist";
}

export function canManageChartOfAccounts(role: StoreRole | null): boolean {
  return role === "owner" || role === "manager" || role === "accountant";
}

export function canPostJournalEntry(role: StoreRole | null): boolean {
  return role === "owner" || role === "manager" || role === "accountant";
}

export function canReverseJournalEntry(role: StoreRole | null): boolean {
  return role === "owner" || role === "manager" || role === "accountant";
}

export function canReconcileBooks(role: StoreRole | null): boolean {
  return role === "owner" || role === "manager" || role === "accountant";
}

export function canCloseReconciliation(role: StoreRole | null): boolean {
  return role === "owner" || role === "manager" || role === "accountant";
}

export function canReopenReconciliation(role: StoreRole | null): boolean {
  return role === "owner" || role === "manager";
}