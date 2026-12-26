# Smart Medical Store — Phase 4 Compliance & Control Report

**Date:** 2026-12-26  
**Status:** Phase 4 Final Remediation & Audit Fixes Implemented; Local Unit/Build/Lint Verified (`80/80`); Updated Firestore Emulator Suite (`16` tests) Typechecked Cleanly but Requires JRE 21+ CI Run (Not Deployed to Production; Phase 5 Not Started)  
**Production Firebase Project (`smart-medical-store-33f28`):** Untouched. No production deployment or paid services introduced.

---

## 1. Financial Integrity & Control Matrix

| Control Area | Enforcement Layer(s) | Verified Behavior |
|---|---|---|
| **Integer-Paise Arithmetic** | `accountingEngine.ts`, `financialReportsService.ts`, `reconciliationService.ts`, `src/utils/gst.ts` | All ledger lines, report totals, bank CSV imports, opening balances, and per-item GST slab return splits (`splitTaxForReturn`) require safe integers in paise (`Number.isSafeInteger`). Zero floating-point balances stored. |
| **Double-Entry Balance Invariant** | `accountingEngine.ts`, `firestore.rules` | Every journal requires `>= 2` lines and `totalDebitPaise === totalCreditPaise > 0`. Both Dexie services and `firestore.rules` reject unbalanced entries. |
| **Posted Journal Immutability & Atomic Reversals** | `accountingEngine.ts`, `syncAdapter.ts`, `syncEngine.ts`, `firestore.rules` | Draft entries can be edited/deleted; `posted` entries cannot be edited or deleted. Corrections require an atomic compensating reversal linking `reversalEntryId` <-> `reversedEntryId` with matching totals, paired locally via `commitJournalReversalPair` during sync and symmetrically enforced in `firestore.rules` via `get`/`getAfter` (with `isNonEmptyStringMax(..., 128)` guarding `memberPath` actor lookups). |
| **Restricted-Sale Atomic Cloud Journal Sync** | `restrictedDispensing.ts`, `salesService.ts`, `firestore.rules` | Online Schedule `H`/`H1`/`X`/Rx sales include the deterministic `journalEntry` (`je:sale:${sale.id}`) inside `commitRestrictedSaleAtomically`, verify/repair it during `verifyCommittedRestrictedSaleLocally` and `recoverPendingRestrictedSaleLocally`, and allow `pharmacist` atomic `sourceType == "sale"` creation in `firestore.rules` strictly linked via `getAfter(salePath(...))`. |
| **Chart of Accounts & Subledger Reconciliation** | `accountingEngine.ts`, `financialReportsService.ts`, `firestore.rules` | 29 system pharmacy accounts (`isSystem: true`) cannot be deactivated or have `code`, `group`, `normalBalance`, or `subType` altered. `verifyLedgerIntegrity` checks GL Balance Sheet/Trial Balance equality plus AR (`1100` vs Customer Subledger), AP (`2010` vs Supplier Subledger), and Inventory (`1200` vs Batch Stock Valuation) drift warnings. |
| **Stock Valuation Discipline** | `financialReportsService.ts`, `InventoryPage.tsx` | Separately quantifies **Active Sellable** inventory at purchase cost & MRP while explicitly excluding **Expired** and **Recalled/Quarantined** batches, flagged alongside `stockMovements` variance diagnostics. |
| **Cash & Bank Reconciliation Locks** | `reconciliationService.ts`, `ReconciliationPage.tsx`, `firestore.rules` | Unmatching requires a reason; closing (`closed`) locks period `bankStatementLines` against edits/deletes; reopening (`closed -> open`) is strictly limited to `owner` and `manager` with a required reason stored in append-only `reconciliationHistory`. |
| **Role-Based Access Control (RBAC) & Audit Sync** | `permissions.ts`, Dexie services, `syncEngine.ts`, `firestore.rules` | `owner`, `manager`, `accountant` manage Accounting & Bank Reconciliation (`accountant` cannot reopen closed reconciliations); `cashier`/`staff` cannot write to `journalEntries`; `pharmacist` may only create `journalEntries` atomically inside a linked `sale` transaction; `owner`/`manager` can sync offline `auditLogs` authored by existing store members (`isNonEmptyStringMax(..., 128) && exists(memberPath(...))`) while non-member/unauthorized spoofing remains denied; `super_admin` remains strictly isolated from tenant financial data. |
| **Backup v5 Tamper, Recovery & History Protection** | `backupService.ts`, `BackupRestorePage.tsx` | Covers all 27 stores (and 26 paginated cloud collections), unconditionally verifies SHA-256 checksums in both `restoreStoreBackup` and `restoreStoreBackupFromJson`, classifies missing `v5+` checksums as `"mismatch"`, requires explicit `allowUnverifiedLegacyRestore: true` for legacy `v1`–`v4`, blocks restores while pending restricted recoveries exist, validates duplicate `operationId` / unbalanced lines, strips secret keys & rejects `__proto__` pollution, drops stale `syncQueue` records, and blocks erasing existing immutable history without `allowReplaceHistory: true`. |
| **CSV Formula Injection Defense** | `ReportsPage.tsx`, `financialReportsService.ts`, `complianceService.ts` | Shared CSV sanitizer prefixes leading `=`, `+`, `-`, `@`, `\t`, and `\r` triggers (including after leading whitespace) with `'` across all operational and financial exports. |

---

## 2. Preserved Phase 0–3 Controls

- **Dexie `v1`–`v14` Migrations:** Preserved intact; `v15` is additive and non-destructive.
- **Phase 1 Tenant Isolation & RBAC:** Preserved (`super_admin` blocked from tenant data, suspended members/tenants blocked, actor IDs enforced).
- **Phase 2 Immutable Invoices, Returns & Allocations:** Preserved; no completed `sales`, `purchases`, `salesReturns`, `purchaseReturns`, or `paymentLedger` records are mutated.
- **Phase 3 Pharmacy Statutory Compliance:** Preserved (online-authorized Schedule H/H1/X dispensing, Schedule G/C/C1 explicit fail-closed classification, Rule 65 prescription & register limits, FEFO, GST note serial reservation, and `SmartMedicalRecoveryDB` durable recovery).

---

## 3. Honest Scope Boundaries & Remaining Verification

1. **Firestore Emulator Rules Re-Verification Pending JRE 21+ Runner:** Prior to remediation Test `16`, `15/15` emulator tests passed (`15/16` after Test `16` was added due to test setup/schema defects and missing `expect` import in Test `16`). Those Test `16` defects and defensive `isNonEmptyStringMax(..., 128)` `memberPath` guards in `firestore.rules` have now been fixed and TypeScript-verified, **but in this container `npm run test:rules` cannot launch (`Error: Could not spawn 'java -version'`) because Java is not installed.** Consequently, full 16/16 pass confirmation against the live Firestore Emulator on a Java 21+ runner (such as `.github/workflows/security-tests.yml`) remains unverified locally and is required before Phase 4 approval.
2. **Offline Cashier Accounting Sync:** When a `cashier` completes offline OTC transactions, local operational JEs are held locally (`canRoleSyncOperation` prevents unauthorized upload) until an `owner`, `manager`, or `accountant` signs in to sync or runs `backfillAccountingLedger`.
3. **Inventory Batch Cost Basis Assumption:** `SYSTEM_ACCOUNT_CODES.INVENTORY` (`1200`) reconciles directly with Batch Stock Valuation when purchase batch costs represent tax-exclusive value (`gstInclusive: false`); when an inventory item is entered with tax-inclusive purchase price on the batch, batch `purchasePaise` includes GST while Inventory GL debits taxable value (surfacing a drift warning in `verifyLedgerIntegrity`).
4. **Client-Side Architecture & Statutory Audit:** No paid backend/Cloud Functions were added. Trial Balance, Financial Statements, and GST summaries support store reconciliation and do not replace external Chartered Accountant audits or statutory GSTN filings.
5. **No Production Deployment Performed:** No changes were deployed to production Firebase (`smart-medical-store-33f28`).
