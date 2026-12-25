# Phase 1 — Security, Firestore Rules & Unified RBAC Report

**Project:** Smart Medical Store (`smart-medical-store-33f28`)  
**Phase Status:** Implemented & locally verified (Firestore Emulator execution blocked by missing Java runtime in this container)  
**Deployment Status:** Nothing deployed; production Firebase project untouched.

---

## 1. Files Changed

### Security & RBAC Core
- `src/app/permissions.ts` — Single authoritative RBAC matrix across all 16 store pages and 6 store roles + `super_admin` (empty map / denied on store pages). Added fine-grained helpers:
  - `canViewCustomerLedger`, `canRecordCustomerPayment`
  - `canViewSupplierLedger`, `canRecordSupplierPayment`
  - `canDeleteStoreRecord`
  - `canRecordStockMovementType`
- `src/database/local/serviceAccess.ts` — Enforced `canAccessPage` for both `"view"` and `"manage"` modes (default-deny). Added `assertActorMatchesSession` (hardened against non-string inputs) and `assertPermission`.

### Local Services
- `src/database/local/inventoryService.ts` — Tenant/role guards on all 9 exported functions; actor session verification on writes; immutable `id`/`tenantId`/`createdAt`/`medicineId` on `updateBatch`; safe-integer validation; opening stock aligned to `"adjustment"` movement type; append-only `stockMovements`; `deleteBatch` restricted to `owner | manager` and blocked when referenced by movements, sale items, or purchase items.
- `src/database/local/salesService.ts` — `createSale` enforces `createdBy === access.userId`; `getSaleItems` runs `assertTenantAccess` before returning.
- `src/database/local/purchaseService.ts` — `createPurchase` enforces `createdBy === access.userId`.
- `src/database/local/expenseService.ts` — `addExpense` enforces `createdBy === access.userId`; `deleteExpense` restricted to `owner | manager`.
- `src/database/local/medicineService.ts` — `deleteMedicine` restricted to `owner | manager` and scoped batch checks by `[tenantId+medicineId]` (fixed cross-tenant batch lookup bug).
- `src/database/local/customerService.ts` — `deleteCustomer` restricted to `owner | manager`.
- `src/database/local/supplierService.ts` — `deleteSupplier` restricted to `owner | manager`.
- `src/database/local/paymentLedgerService.ts` — Supplier ledger reads, summaries, and supplier payment writes blocked for `cashier`.

### Cloud Auth, Registration & Staff Management
- `src/database/cloud/staffInvitations.ts` — Blocks duplicate pending invitations for the same lowercase email; requires `user.emailVerified` to accept invitations.
- `src/database/cloud/staffManagement.ts` — Requires active auth session and blocks self-modification of staff role/status.
- `src/database/cloud/storeRegistration.ts` — Requires `currentUser.emailVerified` before store registration.
- `src/app/AuthGate.tsx` — Normalizes emails to lowercase on signup, login, and password reset; sends verification email on email/password signup; preserves Google Sign-In.
- `src/app/AccessGate.tsx` — Added `verify_email` gate for unverified accounts without a profile (reload check, resend verification email, sign out) while keeping suspended tenant/member screens working cleanly.

### UI RBAC Alignment
- `src/app/App.tsx` — Quick Actions gated with `canManagePage`.
- `src/app/DashboardOverview.tsx` — Fetches gated by `canAccessPage`; replaced direct `localDb.medicines` query with `getMedicines(tenantId)`.
- `src/app/ReportsPage.tsx` — Fetches gated by `canAccessPage` so restricted roles do not fail on unauthorized reads.
- `src/app/InventoryPage.tsx` — Replaced hardcoded role check and direct `localDb.medicines` query; delete button and `handleDelete` gated by `canDeleteStoreRecord`.
- `src/app/MedicinesPage.tsx` — Replaced hardcoded role check; delete button and `handleDelete` gated by `canDeleteStoreRecord`.
- `src/app/ExpensesPage.tsx` — Replaced hardcoded role check; delete button and `handleDelete` gated by `canDeleteStoreRecord`.
- `src/app/AuditLogsPage.tsx` — Aligned view check with `canAccessPage(access.role, "Audit Logs")`.
- `src/app/StaffPage.tsx` — Allowed `manager` read-only viewing (`canAccessPage`); gated invite/cancel/role/status controls by `canManagePage` and blocked self-modification in UI.
- `src/app/SettingsPage.tsx` — Replaced hardcoded owner check with `canManagePage`.
- `src/app/BackupRestorePage.tsx` — Replaced hardcoded owner check with `canManagePage`.
- `src/app/PaymentLedgerPage.tsx` — Hid supplier stats, supplier fetch, supplier toggle, and unauthorized payment forms from roles lacking supplier/write permissions.
- `src/app/SalesPage.tsx`, `src/app/PurchasesPage.tsx`, `src/app/SalesReturnsPage.tsx`, `src/app/PurchaseReturnsPage.tsx`, `src/app/CustomersPage.tsx`, `src/app/SuppliersPage.tsx` — Gated create/edit/status/delete controls with `canManagePage` and `canDeleteStoreRecord`.

### Security Rules & Tests
- `firestore.rules` — Complete strict rewrite covering every collection, role, ownership field, immutability rule, email verification, lowercase matching, and default deny-all.
- `tests/security.test.ts` — 12 Vitest unit tests covering RBAC matrix, tenant isolation, inventory security, actor spoofing, delete restrictions, cashier ledger scoping, and cross-tenant backup rejection.
- `tests/firestore.rules.test.ts` — 7 comprehensive `@firebase/rules-unit-testing` test cases ready for emulator execution.
- `vitest.config.ts` — Excludes `tests/firestore.rules.test.ts` from default `npm run test` unless `RUN_RULES_TESTS=1`.
- `package.json` — Added `@firebase/rules-unit-testing` (devDependency) and `test:rules` script.
- `docs/PHASE-1-SECURITY-REPORT.md` — This report.

---

## 2. Security Issues Fixed

1. **Cross-tenant medicine deletion check:** `medicineService.deleteMedicine` previously queried `batches.where("medicineId")` without `tenantId`. Now strictly scoped via `[tenantId+medicineId]` and restricted to `owner | manager`.
2. **Unprotected inventory service:** `inventoryService.ts` previously lacked tenant, role, and actor authorization. All 9 functions now enforce `assertTenantAccess`, actor verification, safe-integer validation, immutable fields, and safe `deleteBatch`.
3. **Missing `"view"` RBAC enforcement:** `serviceAccess.ts` previously checked only write permissions on mutations. Now both `"view"` and `"manage"` enforce `permissions.ts` with default-deny.
4. **Actor spoofing in local transactions:** `salesService.createSale`, `purchaseService.createPurchase`, `expenseService.addExpense`, and inventory writes now verify `createdBy === access.userId`.
5. **Early return bypassing tenant guard:** `salesService.getSaleItems` previously returned early on empty IDs before running `assertTenantAccess`. Now always authorizes first.
6. **Cashier supplier ledger exposure:** `paymentLedgerService.ts` and `PaymentLedgerPage.tsx` now isolate supplier ledger reads, summaries, and supplier payment creation from `cashier`.
7. **Unverified email & mixed-case invitation vulnerability:** Registration and invitation acceptance now enforce `email_verified == true` and lowercase email comparisons in both client code and `firestore.rules`; duplicate pending invites are rejected.
8. **Self-modification & privilege escalation:** `staffManagement.ts` and `firestore.rules` block self-role/status changes and owner modification.
9. **Suspended tenant/member data exposure:** `tenants/{tenantId}` allows minimal status metadata read for members (`hasMemberDoc`) and `members/{userId}` allows reading one's own membership doc; every business subcollection strictly requires `isMember(tenantId)` (both member AND tenant active).
10. **Forged audit logs & mutable financial records:** `firestore.rules` enforces `performedBy == request.auth.uid`, strict field allowlists, enum checks, and `allow update, delete: if false;` on all financial, return, ledger, stock movement, and audit log collections.
11. **Direct IndexedDB reads bypassing service guards:** Removed direct `localDb.medicines` reads from `DashboardOverview.tsx` and `InventoryPage.tsx`.
12. **Destructive delete permissions:** Aligned `deleteMedicine`, `deleteBatch`, `deleteCustomer`, `deleteSupplier`, and `deleteExpense` to `owner | manager` across UI, local services, and Firestore rules.

---

## 3. Final Role-Permission Matrix

Legend: `M` = Manage (view + create/update), `V` = View only, `—` = Denied.

| Module / Page | Owner | Manager | Pharmacist | Cashier | Accountant | Staff | Super Admin |
|---|---|---|---|---|---|---|---|
| Overview | M | V | V | V | V | V | — |
| Medicines | M (del) | M (del) | M (no del) | V | V | V | — |
| Inventory & Batches | M (del*) | M (del*) | M (no del) | V | V | V | — |
| New Sale | M | M | V | M | V | — | — |
| Purchases | M | M | M | — | V | — | — |
| Sales Returns | M | M | V | M | V | — | — |
| Purchase Returns | M | M | M | — | V | — | — |
| Payment Ledger | M (all) | M (all) | — | M (customer only) | M (all) | — | — |
| Expenses | M (del) | M (del) | — | — | M (no del; cloud update owner/manager only) | — | — |
| Customers | M (del) | M (del) | V | M (no del) | V | — | — |
| Suppliers | M (del) | M (del) | M (no del) | — | V | — | — |
| Reports | M | M | V | V | M | — | — |
| Staff & Permissions | M | V | — | — | — | — | — |
| Audit Logs | M | V | — | — | — | — | — |
| Backup & Restore | M | — | — | — | — | — | — |
| Settings | M | V | — | — | — | — | — |

*\*`deleteBatch` only allows deleting empty batches (`quantity == 0`) with no stock movement, sale item, or purchase item history.*

---

## 4. Firestore Collection Authorization Matrix

All business subcollections live under `/tenants/{tenantId}/...` and strictly require active member + active tenant (`isMember(tenantId)`). Default deny-all applies to unmatched paths.

| Collection | Read | Create | Update | Delete | Key Protections |
|---|---|---|---|---|---|
| `users/{userId}` | Self, platform admin, or active store owner/manager | Verified self (atomic owner app or invite accept) | Platform admin (pending → active/rejected only) | Denied | Lowercase email match + `getAfter` cross-doc check |
| `platformAdmins/{userId}` | Self only | Denied | Denied | Denied | Read-only client view |
| `storeApplications/{userId}` | Self or platform admin | Verified self (`pending`) | Platform admin (`pending` → `approved`/`rejected`) | Denied | Lowercase email match + `getAfter` consistency |
| `tenants/{tenantId}` | `get`: member (active/suspended) or platform admin; `list`: platform admin | Platform admin (atomic approval) | Platform admin (`status`/`updatedAt` only) | Denied | Minimal status metadata for suspended flow |
| `settings/general` | Active member | Active `owner` | Active `owner` | Denied | `updatedBy == uid`, valid theme |
| `members/{userId}` | Self (active/suspended) or active `owner`/`manager` | Platform admin (owner) or verified invitee (staff) | Active `owner` (not self, not owner) | Denied | Prevents self-escalation |
| `staffInvitations/{id}` | Active `owner`/`manager`, or verified invited email (`pending`) | Active `owner` (lowercase email) | Active `owner` cancel, or verified invitee accept | Denied | Atomic acceptance cross-checks |
| `medicines/{id}` | Active member | `owner`, `manager`, `pharmacist` | `owner`, `manager`, `pharmacist` | `owner`, `manager` | Immutable `id`, `tenantId`, `createdAt` |
| `batches/{id}` | Active member | `owner`, `manager`, `pharmacist` | `owner`, `manager`, `pharmacist` | `owner`, `manager` (`quantity == 0`) | `purchasePaise <= mrpPaise`, non-neg qty, immutable keys |
| `stockMovements/{id}` | `owner`, `manager`, `pharmacist`, `accountant` | `owner`/`manager`/`pharmacist` (all types); `cashier` (`sale < 0` or `return > 0`) | Denied | Denied | Strictly append-only, `createdBy == uid` |
| `sales/{id}` | `owner`, `manager`, `pharmacist`, `cashier`, `accountant` | `owner`, `manager`, `cashier` | Denied | Denied | `paidPaise + duePaise == totalPaise`, immutable |
| `saleItems/{id}` | `owner`, `manager`, `pharmacist`, `cashier`, `accountant` | `owner`, `manager`, `cashier` | Denied | Denied | Positive qty, immutable |
| `purchases/{id}` | `owner`, `manager`, `pharmacist`, `accountant` | `owner`, `manager`, `pharmacist` | Denied | Denied | `paidPaise + duePaise == totalPaise`, immutable |
| `purchaseItems/{id}` | `owner`, `manager`, `pharmacist`, `accountant` | `owner`, `manager`, `pharmacist` | Denied | Denied | `purchasePricePaise <= mrpPaise`, immutable |
| `salesReturns/{id}` | `owner`, `manager`, `pharmacist`, `cashier`, `accountant` | `owner`, `manager`, `cashier` | Denied | Denied | Valid date key, positive return paise, immutable |
| `salesReturnItems/{id}` | `owner`, `manager`, `pharmacist`, `cashier`, `accountant` | `owner`, `manager`, `cashier` | Denied | Denied | Positive qty, boolean `restockable`, immutable |
| `purchaseReturns/{id}` | `owner`, `manager`, `pharmacist`, `accountant` | `owner`, `manager`, `pharmacist` | Denied | Denied | Valid date key, positive return paise, immutable |
| `purchaseReturnItems/{id}` | `owner`, `manager`, `pharmacist`, `accountant` | `owner`, `manager`, `pharmacist` | Denied | Denied | Positive qty, immutable |
| `paymentLedger/{id}` | `owner`, `manager`, `accountant`; `cashier` (`partyType == "customer"`) | `owner`/`manager`/`accountant` (all); `cashier` (customer receipts/returns only) | Denied | Denied | Strictly immutable, `createdBy == uid` |
| `customers/{id}` | `owner`, `manager`, `pharmacist`, `cashier`, `accountant` | `owner`, `manager`, `cashier` | `owner`, `manager`, `cashier` | `owner`, `manager` | Immutable `id`, `tenantId`, `createdAt`, `createdBy` |
| `suppliers/{id}` | `owner`, `manager`, `pharmacist`, `accountant` | `owner`, `manager`, `pharmacist` | `owner`, `manager`, `pharmacist` | `owner`, `manager` | Immutable `id`, `tenantId`, `createdAt`, `createdBy` |
| `expenses/{id}` | `owner`, `manager`, `accountant` | `owner`, `manager`, `accountant` | `owner`, `manager` | `owner`, `manager` | Positive amount, immutable ownership fields |
| `auditLogs/{id}` | `owner`, `manager` | Any active member (`performedBy == uid`) | Denied | Denied | Strictly append-only, bounded enums & strings |

---

## 5. Test Cases & Actual Execution Results

### Executed Checks
- **`npm run typecheck`** — **PASSED** (0 errors).
- **`npm run build` (`compile_applet`)** — **PASSED** (production bundle compiled cleanly).
- **`npm run lint` (`lint_applet`)** — **PASSED** (0 errors, 27 pre-existing React hooks warnings).
- **`npm run test` (Vitest)** — **PASSED** (4 test files, **23/23 passed** in 996ms):
  - `tests/dbMigration.test.ts`: 3 passed.
  - `tests/format.test.ts`: 4 passed.
  - `tests/services.test.ts`: 4 passed.
  - `tests/security.test.ts`: 12 passed (unified RBAC matrix, tenant isolation, `getSaleItems` empty-tenant guard, `inventoryService` role/actor/quantity/immutability/stock-and-history-delete guards, actor spoofing in sales/purchases/expenses, owner/manager-only delete restrictions, cross-tenant medicine deletion isolation, cashier supplier ledger isolation, and cross-tenant backup rejection).

### Blocked / Not Executed in This Environment
- **`npm run test:rules` (`tests/firestore.rules.test.ts`)** — **NOT EXECUTED (Environment Blocker):** Java JRE is not installed in this container (`/usr` and `/opt` contain no `java` binary), and the Firebase Firestore Emulator requires Java. The 7-test suite covers unauthenticated denial, cross-tenant isolation, `super_admin` restriction, suspended member/tenant isolation, role & immutability checks on medicines/batches, cashier `paymentLedger` and `stockMovements` scoping, forged `auditLogs` rejection, role self-escalation prevention, unverified email denial, and mixed-case invitation acceptance. Run locally with Java installed via `npm run test:rules`.
- **`npm audit`** — **NOT EXECUTED (Environment Blocker):** No `package-lock.json` exists in this workspace (`ENOLOCK`). Run locally after generating/restoring the lockfile.

---

## 6. Remaining Risks, Architecture Notes & Blockers

1. **Git branch (`development`) not created here:** This workspace has no `.git` directory (`fatal: not a git repository`), so `development` could not be created in-container. Create `development` locally from `main` before committing Phase 1 changes.
2. **Local transaction mutation vs. immutable cloud rules (Phase 2 prerequisite):** Local `paymentLedgerService`, `salesReturnService`, and `purchaseReturnService` still update `sales`/`purchases` `paidPaise`/`duePaise` in IndexedDB for offline display. `firestore.rules` deliberately keeps `sales`, `purchases`, `salesReturns`, `purchaseReturns`, and `paymentLedger` strictly immutable (`allow update, delete: if false;`). **Phase 2** must derive invoice balances from immutable invoice + return + payment ledger records instead of mutating synced invoice documents.
3. **Expense update alignment:** `firestore.rules` intentionally limits `expenses` updates to `owner | manager` (stricter than `permissions.ts` which allows `accountant` to manage expenses). Accountants can create expenses; retroactively altering existing expenses is restricted to `owner | manager`.
4. **Local IndexedDB is not a security boundary:** Client-side guards prevent accidental cross-tenant mixing and enforce UI/service discipline; `firestore.rules` remains the authoritative enforcement layer for cloud data.
5. **Pre-existing ESLint warnings (27):** React compiler/hooks warnings (`set-state-in-effect`, `exhaustive-deps`, `purity`) from Phase 0 remain non-blocking and out of scope for Phase 1.
6. **Firestore Rules Emulator verification pending locally:** Because Java is unavailable here, `tests/firestore.rules.test.ts` has NOT been executed yet and **must** be executed locally with `npm run test:rules` before deploying rules to Firebase.
