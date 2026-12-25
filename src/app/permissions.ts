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
  | "Staff & Permissions"
  | "Audit Logs"
  | "Backup & Restore"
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
    "Staff & Permissions": "manage",
    "Audit Logs": "manage",
    "Backup & Restore": "manage",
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
    "Staff & Permissions": "view",
    "Audit Logs": "view",
    Settings: "view",
  },
  pharmacist: {
    Overview: "view",
    Medicines: "manage",
    "Inventory & Batches": "manage",
    "New Sale": "view",
    Purchases: "manage",
    "Purchase Returns": "manage",
    "Sales Returns": "view",
    Customers: "view",
    Suppliers: "manage",
    Reports: "view",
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