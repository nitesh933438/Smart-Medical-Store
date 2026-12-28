import type { StoreRole } from "../types/domain";
import {
  canAccessPage,
  canCloseReconciliation,
  canDeleteStoreRecord,
  canDispenseMedicine,
  canManageChartOfAccounts,
  canManageDrugLicences,
  canManagePage,
  canManagePrescriptions,
  canPostJournalEntry,
  canRecallBatch,
  canReconcileBooks,
  canRecordCustomerPayment,
  canRecordSupplierPayment,
  canReopenReconciliation,
  canReverseJournalEntry,
  canReviewScheduleClassification,
  canViewCustomerLedger,
  canViewRestrictedRegister,
  canViewSupplierLedger,
  type StorePage,
} from "./permissions";

export type RbacActionId =
  | "manage_settings"
  | "manage_staff"
  | "view_audit_logs"
  | "manage_backup"
  | "delete_store_record"
  | "dispense_otc"
  | "dispense_schedule_h"
  | "dispense_schedule_g_unclassified"
  | "review_schedule_classification"
  | "recall_batch"
  | "manage_prescriptions"
  | "manage_drug_licences"
  | "view_restricted_register"
  | "view_customer_ledger"
  | "record_customer_payment"
  | "view_supplier_ledger"
  | "record_supplier_payment"
  | "manage_chart_of_accounts"
  | "post_journal_entry"
  | "reverse_journal_entry"
  | "reconcile_books"
  | "close_reconciliation"
  | "reopen_reconciliation"
  | "accept_cloud_stock_conflict";

export interface RbacMatrixEntry {
  action: RbacActionId;
  module: StorePage | "Sync Engine";
  firestoreCollection: string;
  guardName: string;
  allowedRoles: ReadonlyArray<StoreRole>;
  check: (role: StoreRole | null) => boolean;
}

export const ALL_STORE_ROLES: ReadonlyArray<StoreRole> = [
  "owner",
  "manager",
  "pharmacist",
  "cashier",
  "accountant",
  "staff",
  "super_admin",
];

/**
 * Machine-readable RBAC matrix mapping every sensitive store action to its
 * UI module, service guard, Firestore collection, and permitted roles.
 * Verified by tests/rbacMatrix.test.ts.
 */
export const RBAC_MATRIX: ReadonlyArray<RbacMatrixEntry> = [
  {
    action: "manage_settings",
    module: "Settings",
    firestoreCollection: "settings",
    guardName: "canManagePage(role, 'Settings')",
    allowedRoles: ["owner"],
    check: (role) => canManagePage(role, "Settings"),
  },
  {
    action: "manage_staff",
    module: "Staff & Permissions",
    firestoreCollection: "members / staffInvitations",
    guardName: "canManagePage(role, 'Staff & Permissions')",
    allowedRoles: ["owner"],
    check: (role) => canManagePage(role, "Staff & Permissions"),
  },
  {
    action: "view_audit_logs",
    module: "Audit Logs",
    firestoreCollection: "auditLogs",
    guardName: "canAccessPage(role, 'Audit Logs')",
    allowedRoles: ["owner", "manager"],
    check: (role) => canAccessPage(role, "Audit Logs"),
  },
  {
    action: "manage_backup",
    module: "Backup & Restore",
    firestoreCollection: "local IndexedDB",
    guardName: "canManagePage(role, 'Backup & Restore')",
    allowedRoles: ["owner"],
    check: (role) => canManagePage(role, "Backup & Restore"),
  },
  {
    action: "delete_store_record",
    module: "Medicines",
    firestoreCollection: "medicines / customers / suppliers",
    guardName: "canDeleteStoreRecord",
    allowedRoles: ["owner", "manager"],
    check: (role) => canDeleteStoreRecord(role),
  },
  {
    action: "dispense_otc",
    module: "New Sale",
    firestoreCollection: "sales",
    guardName: "canDispenseMedicine(role, { schedule: 'OTC', prescriptionRequired: false })",
    allowedRoles: ["owner", "manager", "pharmacist", "cashier"],
    check: (role) =>
      canDispenseMedicine(role, { schedule: "OTC", prescriptionRequired: false }),
  },
  {
    action: "dispense_schedule_h",
    module: "New Sale",
    firestoreCollection: "sales / restrictedRegister",
    guardName: "canDispenseMedicine(role, { schedule: 'H' })",
    allowedRoles: ["owner", "manager", "pharmacist"],
    check: (role) => canDispenseMedicine(role, { schedule: "H" }),
  },
  {
    action: "dispense_schedule_g_unclassified",
    module: "New Sale",
    firestoreCollection: "sales / restrictedRegister",
    guardName: "canDispenseMedicine(role, { schedule: 'G' })",
    allowedRoles: ["owner", "manager", "pharmacist"],
    check: (role) => canDispenseMedicine(role, { schedule: "G" }),
  },
  {
    action: "review_schedule_classification",
    module: "Medicines",
    firestoreCollection: "medicines",
    guardName: "canReviewScheduleClassification",
    allowedRoles: ["owner", "manager"],
    check: (role) => canReviewScheduleClassification(role),
  },
  {
    action: "recall_batch",
    module: "Inventory & Batches",
    firestoreCollection: "batches",
    guardName: "canRecallBatch",
    allowedRoles: ["owner", "manager", "pharmacist"],
    check: (role) => canRecallBatch(role),
  },
  {
    action: "manage_prescriptions",
    module: "Compliance",
    firestoreCollection: "prescriptions",
    guardName: "canManagePrescriptions",
    allowedRoles: ["owner", "manager", "pharmacist"],
    check: (role) => canManagePrescriptions(role),
  },
  {
    action: "manage_drug_licences",
    module: "Compliance",
    firestoreCollection: "drugLicences",
    guardName: "canManageDrugLicences",
    allowedRoles: ["owner", "manager"],
    check: (role) => canManageDrugLicences(role),
  },
  {
    action: "view_restricted_register",
    module: "Compliance",
    firestoreCollection: "restrictedRegister",
    guardName: "canViewRestrictedRegister",
    allowedRoles: ["owner", "manager", "pharmacist", "accountant"],
    check: (role) => canViewRestrictedRegister(role),
  },
  {
    action: "view_customer_ledger",
    module: "Payment Ledger",
    firestoreCollection: "paymentLedger (partyType=customer)",
    guardName: "canViewCustomerLedger",
    allowedRoles: ["owner", "manager", "cashier", "accountant"],
    check: (role) => canViewCustomerLedger(role),
  },
  {
    action: "record_customer_payment",
    module: "Payment Ledger",
    firestoreCollection: "paymentLedger (partyType=customer)",
    guardName: "canRecordCustomerPayment",
    allowedRoles: ["owner", "manager", "cashier", "accountant"],
    check: (role) => canRecordCustomerPayment(role),
  },
  {
    action: "view_supplier_ledger",
    module: "Payment Ledger",
    firestoreCollection: "paymentLedger (partyType=supplier)",
    guardName: "canViewSupplierLedger",
    allowedRoles: ["owner", "manager", "accountant"],
    check: (role) => canViewSupplierLedger(role),
  },
  {
    action: "record_supplier_payment",
    module: "Payment Ledger",
    firestoreCollection: "paymentLedger (partyType=supplier)",
    guardName: "canRecordSupplierPayment",
    allowedRoles: ["owner", "manager", "accountant"],
    check: (role) => canRecordSupplierPayment(role),
  },
  {
    action: "manage_chart_of_accounts",
    module: "Accounting",
    firestoreCollection: "accounts",
    guardName: "canManageChartOfAccounts",
    allowedRoles: ["owner", "manager", "accountant"],
    check: (role) => canManageChartOfAccounts(role),
  },
  {
    action: "post_journal_entry",
    module: "Accounting",
    firestoreCollection: "journalEntries",
    guardName: "canPostJournalEntry",
    allowedRoles: ["owner", "manager", "accountant"],
    check: (role) => canPostJournalEntry(role),
  },
  {
    action: "reverse_journal_entry",
    module: "Accounting",
    firestoreCollection: "journalEntries",
    guardName: "canReverseJournalEntry",
    allowedRoles: ["owner", "manager", "accountant"],
    check: (role) => canReverseJournalEntry(role),
  },
  {
    action: "reconcile_books",
    module: "Bank Reconciliation",
    firestoreCollection: "reconciliations",
    guardName: "canReconcileBooks",
    allowedRoles: ["owner", "manager", "accountant"],
    check: (role) => canReconcileBooks(role),
  },
  {
    action: "close_reconciliation",
    module: "Bank Reconciliation",
    firestoreCollection: "reconciliations",
    guardName: "canCloseReconciliation",
    allowedRoles: ["owner", "manager", "accountant"],
    check: (role) => canCloseReconciliation(role),
  },
  {
    action: "reopen_reconciliation",
    module: "Bank Reconciliation",
    firestoreCollection: "reconciliations",
    guardName: "canReopenReconciliation",
    allowedRoles: ["owner", "manager"],
    check: (role) => canReopenReconciliation(role),
  },
  {
    action: "accept_cloud_stock_conflict",
    module: "Sync Engine",
    firestoreCollection: "batches / journalEntries / immutable",
    guardName: "resolveSyncConflict accept_cloud role guard",
    allowedRoles: ["owner", "manager"],
    check: (role) => role === "owner" || role === "manager",
  },
];
