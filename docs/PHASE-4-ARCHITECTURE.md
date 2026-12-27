# Smart Medical Store — Phase 4 Architecture
## Accounting, Financial Reports, Reconciliation & Backup/Restore Hardening

**Date:** 2026-12-26  
**Scope:** Phase 4 complete with independent audit remediations (Phases 0, 1, 2, and 3 preserved; Phase 5 not started).  
**Environment:** Zero production Firebase modifications, zero production deployments (`smart-medical-store-33f28` untouched), no paid services or backend Cloud Functions added.

---

## 1. Architectural Overview

Phase 4 extends Smart Medical Store's offline-first Dexie + Firebase Firestore architecture with full double-entry accounting, 20 financial/operational reports, cash & bank reconciliation, and cryptographically verified Backup v5 across all 27 stores — while preserving Dexie migrations `v1`–`v14`, Phase 1 RBAC and tenant isolation, Phase 2 immutable ledger & sync guarantees, and Phase 3 Indian pharmacy compliance & online-authorized restricted dispensing.

### Major Additions & Remediations
1. **Dexie Schema v15 (`src/database/local/db.ts`)**: Adds 5 Phase 4 object stores (`accounts`, `journalEntries`, `reconciliations`, `bankStatementLines`, `reconciliationHistory`) with compound tenant/date/status/operationId indexes while preserving all `v1`–`v14` tables unchanged.
2. **Double-Entry Accounting Engine (`src/database/local/accountingEngine.ts`)**:
   - Seeds 29 standard Indian pharmacy accounts (`DEFAULT_PHARMACY_COA`) with deterministic tenant-scoped IDs (`coa:{tenantId}:{code}`).
   - Validates integer-paise lines (`debitPaise`, `creditPaise`), enforces `totalDebitPaise === totalCreditPaise`, blocks modifying/deleting posted journals, and supports compensating reversals + idempotent `operationId`-keyed operational posting.
   - Exposes `buildSaleJournalEntry` and `postPrebuiltJournalEntryInTx` for atomic restricted-sale cloud/local commits, uses per-item GST slab matching (`splitTaxForReturn`) for partial mixed-GST `salesReturn` and `purchaseReturn` journals, preserves `originalExpenseDate` on expense reversals (`reverseExpenseJournalInTx`), and enforces audited chronological `backfillAccountingLedger` execution.
   - Wired directly into `salesService.ts`, `purchaseService.ts` (including explicit `paymentMethod`), `salesReturnService.ts`, `purchaseReturnService.ts`, `expenseService.ts`, `paymentLedgerService.ts`, `customerService.ts`, `supplierService.ts`, `complianceService.ts` (`gstNotes`), `inventoryService.ts` (`addBatch` opening stock & `adjustBatchStock`), and `restrictedDispensing.ts`.
3. **20 Financial & Operational Reports + Integrity Verifier (`src/database/local/financialReportsService.ts`)**:
   - Computes integer-paise Profit & Loss, Balance Sheet, Trial Balance, Account Ledger, Cash Book, Bank Book, Cash Flow Statement, General Ledger, Customer/Supplier Outstanding, Receivables/Payables Ageing (with `asOfDate`/`endDate`, opening balances, and `unallocatedAdvancePaise`), Daily Sales & Purchase Summary, Gross Profit Margin (exact `splitTaxForReturn` tax-exclusive returns parity with P&L), Expense Summary (`getSettlementAccountCode`-aligned `paymentMethod` filter including `"other"` -> `1010`), Stock Valuation (Active Sellable vs Expired vs Recalled/Quarantined), Stock Movement, GST & HSN Report, Credit/Debit Note Summary, Payment & Collection Report (including `purchase.paymentMethod` and walk-in cash return outflows), strict `YYYY-YY` FY bounds, plus `verifyLedgerIntegrity` (including AR `1100`, AP `2010`, and Inventory `1200` subledger drift checks).
   - Formula-injection-safe CSV exporters (`buildTrialBalanceCsv`, `buildProfitAndLossCsv`, `buildBalanceSheetCsv`, `buildStockValuationCsv`, etc.).
4. **Bank & Cash Reconciliation (`src/database/local/reconciliationService.ts`)**:
   - Supports bank statement CSV parsing (exact-header-first column detection, deduplication via unique statement keys), manual/assisted matching against posted ledger lines (partial and full allocation), auditable unmatching with required reason, period closing (`closed` lock), and owner/manager-only reopening with mandatory reason recorded in append-only `reconciliationHistory`.
5. **Hardened Backup & Restore v5 (`src/database/local/backupService.ts`)**:
   - Exports all 27 Dexie stores (`BACKUP_VERSION = 5`, `BACKUP_DB_VERSION = 15`) with canonical JSON SHA-256 manifest checksum (`crypto.subtle.digest`), unconditionally verifies checksums in `restoreStoreBackup` and `restoreStoreBackupFromJson`, classifies missing `v5+` checksums as `"mismatch"`, enforces explicit `allowUnverifiedLegacyRestore: true` for legacy `v1`–`v4`, blocks restores while pending restricted recoveries exist, validates duplicate `journalEntries.operationId` and line debit/credit sums, drops stale `syncQueue` rows, strips secret keys, rejects prototype pollution, caps payloads at 50 MB, checks cross-tenant isolation, guards immutable history replacement (`allowReplaceHistory`), and wraps restore in an atomic pre-restore rollback transaction.
   - `exportCloudStoreBackup` paginates all 26 cloud collections using `CLOUD_EXPORT_PAGE_SIZE = 500` (`orderBy(documentId())`, `startAfter`, `limit`) and exports `cloudComplianceData` (`prescriptionUsage`, `gstNoteNumbers`).
6. **UI Modules (`src/app/`)**:
   - `AccountingPage.tsx` + `AccountingPage.css`: COA tree, opening balance adjustments, manual journal composer (draft/post), journal explorer, compensating reversal modal, Ledger Integrity health check, and idempotent backfill control.
   - `ReconciliationPage.tsx` + `ReconciliationPage.css`: Reconciliation session wizard, CSV import preview, statement-to-ledger matcher (full/partial), unmatch modal, close/lock workflow, owner/manager reopen flow, and append-only reconciliation audit trail.
   - `ReportsPage.tsx` (upgraded): Financial Reports hub exposing all 20 reports, Unallocated Advances summary card in Ageing views, ledger integrity drift warnings, print view, and formula-safe CSV downloads.
   - `BackupRestorePage.tsx` + `BackupRestorePage.css` (upgraded): Backup v5 JSON preview, SHA-256 badge, legacy unverified opt-in checkbox (`allowUnverifiedLegacyRestore`), pending restricted-recovery block alert, history-replacement consent checkbox, rollback-protected restore, and paginated Cloud Snapshot export.
   - `PurchasesPage.tsx` (upgraded): Explicit `Payment Mode` selector (`cash`, `upi`, `card`, `bank_transfer`) persisted on `PurchaseRecord` and used by purchase accounting & payment reports.
   - `InventoryPage.tsx` + `InventoryPage.css` (upgraded): RBAC-gated (`canAccessPage(role, "Reports")`) Stock Valuation breakdown banner separating Active Sellable cost/MRP from Expired and Recalled/Quarantined stock, plus inline batch delete confirmation.

---

## 2. Dexie v15 Database Layer (`src/database/local/db.ts`)

All `v1`–`v14` definitions remain intact; `version(15)` introduces:

| Table | Indexes | Purpose |
|---|---|---|
| `accounts` | `id, tenantId, code, group, subType, isSystem, isActive, [tenantId+code], [tenantId+group], [tenantId+isActive]` | Chart of Accounts (29 seeded + custom store accounts) |
| `journalEntries` | `id, tenantId, operationId, entryNumber, entryDate, financialYear, status, sourceType, sourceId, createdAt, [tenantId+entryDate], [tenantId+status+entryDate], [tenantId+sourceType+sourceId], [tenantId+financialYear]` | Balanced double-entry headers + embedded `lines[]` + `accountIds[]` |
| `reconciliations` | `id, tenantId, operationId, accountId, periodStart, periodEnd, status, createdAt, [tenantId+accountId+periodEnd], [tenantId+status]` | Cash/bank reconciliation period sessions & closing locks |
| `bankStatementLines` | `id, tenantId, reconciliationId, accountId, lineDate, dedupKey, status, [tenantId+reconciliationId], [tenantId+reconciliationId+status], [tenantId+dedupKey]` | Imported bank CSV rows & match status |
| `reconciliationHistory` | `id, tenantId, reconciliationId, action, performedBy, createdAt, [tenantId+reconciliationId+createdAt]` | Append-only audit log for match/unmatch/close/reopen events |

---

## 3. Cloud Sync, Restricted Dispensing & Firestore Security (`syncAdapter.ts`, `syncEngine.ts`, `restrictedDispensing.ts`, `firestore.rules`)

- **Atomic Restricted-Sale Cloud Commit (`restrictedDispensing.ts` -> `commitRestrictedSaleAtomically`)**:
  - Commits `prescriptionUsage`, `batches`, `sales`, `saleItems`, `restrictedRegister`, `stockMovements`, `auditLogs`, and the deterministic `journalEntries` record (`je:sale:${sale.id}`) inside one Firestore transaction, then verifies/repairs local Dexie persistence without redundant upload queueing.
- **Atomic Reversal Sync Pairing (`syncAdapter.ts` -> `commitJournalReversalPair`, `syncEngine.ts`)**:
  - Pairs pending `journalEntries` reversal `create` + original `update` (`status: "reversed"`) queue items and executes them in a single Firestore batch so `firestore.rules` `getAfter` mutual-link validation succeeds reliably.
- **Collections mapped in `syncEngine.ts` & Role-Scoped Operational Sync Filter (`canRoleSyncOperation`)**:
  - Syncs `account`, `journalEntry`, `reconciliation`, `bankStatementLine`, and `reconciliationHistory` for `owner`, `manager`, and `accountant`; blocks `cashier`/`pharmacist` background queue writes to accounting-only collections while preserving local double-entry records until an authorized role syncs or backfills.
- **Firestore Rules (`firestore.rules`)**:
  - **`accounts`**: Read by `owner`/`manager`/`accountant`/`pharmacist`; create/update by `owner`/`manager`/`accountant`; `isSystem == true` protected against deactivation or core field mutation; delete denied.
  - **`journalEntries`**: Read by `owner`/`manager`/`accountant`/`pharmacist`; `owner`/`manager`/`accountant` manage drafts, balanced postings, and symmetric atomic reversals (`get(original).status == "posted"`, `getAfter(original).status == "reversed"`, `getAfter(original).reversalEntryId == documentId`, matching `totalDebitPaise`, `reversedEntryId`, plus `isNonEmptyStringMax(..., 128)` before `exists(memberPath(...))` on `reversedBy`); `pharmacist` allowed strictly to create `sourceType == "sale"` entries with `operationId == ("je:sale:" + sourceId)` when `getAfter(salePath(...))` commits the matching sale in the same transaction; `cashier`/`staff` denied.
  - **`purchases`**: Validates optional `paymentMethod` (`isValidPaymentMethod`).
  - **`auditLogs`**: Preserves actor ownership check while allowing `owner`/`manager` offline sync of existing store members' audit logs (`isNonEmptyStringMax(request.resource.data.performedBy, 128) && exists(memberPath(tenantId, request.resource.data.performedBy))`) and continuing to deny non-member or unauthorized actor spoofing.
  - **`reconciliations` & `bankStatementLines`**: Read/write by `owner`/`manager`/`accountant`; closed periods lock `bankStatementLines`, and reopening (`closed -> open`) is restricted to `owner`/`manager` with reason and increment checks.
  - **`reconciliationHistory`**: Strictly append-only (`allow update, delete: if false`).

---

## 4. Key Files Added & Modified in Phase 4

- **Added:** `src/types/accountingTypes.ts`, `src/database/local/accountingEngine.ts`, `src/database/local/financialReportsService.ts`, `src/database/local/reconciliationService.ts`, `src/app/AccountingPage.tsx`, `src/app/AccountingPage.css`, `src/app/ReconciliationPage.tsx`, `src/app/ReconciliationPage.css`, `tests/phase4.test.ts`, `docs/PHASE-4-ARCHITECTURE.md`, `docs/PHASE-4-ACCOUNTING-MODEL.md`, `docs/PHASE-4-BACKUP-RESTORE.md`, `docs/PHASE-4-TEST-REPORT.md`, `docs/PHASE-4-COMPLIANCE-REPORT.md`.
- **Modified:** `src/types/domain.ts`, `src/database/local/db.ts` (v15), `src/database/local/backupService.ts` (v5), `src/app/permissions.ts`, `src/database/local/salesService.ts`, `src/database/local/purchaseService.ts`, `src/database/local/salesReturnService.ts`, `src/database/local/purchaseReturnService.ts`, `src/database/local/expenseService.ts`, `src/database/local/paymentLedgerService.ts`, `src/database/local/customerService.ts`, `src/database/local/supplierService.ts`, `src/database/local/complianceService.ts`, `src/database/local/inventoryService.ts`, `src/database/cloud/restrictedDispensing.ts`, `src/database/cloud/syncAdapter.ts`, `src/database/cloud/syncEngine.ts`, `src/app/App.tsx`, `src/app/PurchasesPage.tsx`, `src/app/ReportsPage.tsx`, `src/app/ReportsPage.css`, `src/app/BackupRestorePage.tsx`, `src/app/BackupRestorePage.css`, `src/app/InventoryPage.tsx`, `src/app/InventoryPage.css`, `firestore.rules`, `firebase-blueprint.json`, `tests/dbMigration.test.ts`, `tests/phase3.test.ts`, `tests/ui.test.tsx`, `tests/firestore.rules.test.ts`.
