# Smart Medical Store — Phase 4 Test & Verification Report

**Date:** 2026-12-26  
**Scope:** Verification of Phase 4 implementation and post-audit remediation across Phases 0–4 TypeScript, lint, Vite bundle, Dexie unit/integration tests, and Firestore rules test status.  
**Production Environment:** Untouched (`smart-medical-store-33f28` not deployed or modified).

---

## 1. Verification Matrix Summary (Post-Remediation)

| Check | Command | Exit Code | Exact Outcome |
|---|---|---|---|
| TypeScript Build Check | `npm run typecheck` (`tsc -b --pretty`) | `0` | **PASS — 0 errors** |
| ESLint Check | `npm run lint` (`eslint .`) | `0` | **PASS — 0 errors** *(37 pre-existing React hook warnings)* |
| Unit & Integration Suite | `npm test` (`vitest run`) | `0` | **PASS — 9/9 test files, 79/79 tests** |
| Production Bundle | `npm run build` (`tsc -b && vite build`) | `0` | **PASS — built `dist/` cleanly in 8.60s** |
| Real Firestore Emulator Rules Suite | `npm run test:rules` (`firebase emulators:exec --only firestore "RUN_RULES_TESTS=1 vitest run tests/firestore.rules.test.ts"`) | `1` | **NOT RUN LOCALLY — BLOCKED BY MISSING JAVA** (`Error: Could not spawn 'java -version'`) |

---

## 2. Vitest Suite Breakdown (`npm test` — 9 files, 79 tests)

1. `tests/phase4.test.ts` (**13/13 passed**):
   - Covers the 6 core Phase 4 feature tests (COA seeding & constraints, double-entry balance & reversal immutability, end-to-end accounting postings + all 20 financial/operational reports + CSV formula-injection checks, Bank Reconciliation CSV parsing/matching/closing/reopen, Backup v5 integrity & immutable-history/legacy-opt-in guards, and RBAC / `canRoleSyncOperation`).
   - Covers **7 Phase 4 remediation regression tests**:
     1. Restricted sale atomic journal build (`je:sale:${sale.id}`), recovery verification/repair (`recoverPendingRestrictedSaleLocally`), and non-requeueing local commit.
     2. Exact per-item GST slab tax splitting (`splitTaxForReturn`) for partial mixed-GST `salesReturn` and `purchaseReturn` journals + exact return debit/credit & paise conservation.
     3. Backdated `updateExpense` & `deleteExpense` reversing on `originalExpenseDate`, deterministic legacy edit IDs, and `backfillAccountingLedger` audit log & edited-legacy-skip idempotency.
     4. Purchase `paymentMethod` (`upi` -> `1020 Bank Account`), walk-in cash sales return outflows (`walkin-sr-...`) in `getPaymentAndCollectionReport`, tax-exclusive Gross Profit Margin parity with P&L, `paymentMethod` filtering parity in `getExpenseSummaryReport`, strict `YYYY-YY` validation, opening balances & unallocated advances in ageing reports, and GL/subledger drift checks (`1100`, `2010`, `1200`) in `verifyLedgerIntegrity`.
     5. Unconditional SHA-256 checksum enforcement on `restoreStoreBackup` & `restoreStoreBackupFromJson`, `"mismatch"` classification on missing `v5+` checksums, explicit `allowUnverifiedLegacyRestore` enforcement for `v1`–`v4`, pending `SmartMedicalRecoveryDB` restore block, duplicate `operationId` / unbalanced JE rejection, and stale `syncQueue` exclusion/drop on restore.
     6. `exportCloudStoreBackup` cursor pagination across `> 500` documents (`CLOUD_EXPORT_PAGE_SIZE = 500`) and inclusion of `cloudComplianceData` (`prescriptionUsage`, `gstNoteNumbers`).
     7. `syncEngine` atomic pairing of reversal `create` + original `update` via `commitJournalReversalPair`.
2. `tests/dbMigration.test.ts` (**6/6 passed**): Verifies fresh Dexie `v15` open and `v10/v11/v12/v13/v14 -> v15` non-destructive upgrades preserving existing Phase 1–3 records and creating all 5 Phase 4 stores.
3. `tests/phase3.test.ts` (**22/22 passed**): Preserves all Phase 3 drug licence, prescription, restricted dispensing, GST, barcode, FEFO, CSV sanitization, and Schedule G/C/C1 tests.
4. `tests/phase2.test.ts` (**9/9 passed**): Preserves sales/purchase returns, payment ledger/allocations, integer-paise balance derivation, and immutable invoice protections.
5. `tests/syncScheduler.test.ts` (**7/7 passed**): Preserves idempotent sync queueing, backoff, and reconciliation scheduling.
6. `tests/security.test.ts` (**12/12 passed**): Preserves tenant isolation, RBAC matrices, and actor validation.
7. `tests/services.test.ts` (**4/4 passed**): Preserves inventory, purchase batch valuation conflict checks, and search behaviors.
8. `tests/format.test.ts` (**4/4 passed**): Preserves paise/INR formatting and date helpers.
9. `tests/ui.test.tsx` (**2/2 passed**): SSR `renderToStaticMarkup` smoke tests covering `GstInvoiceModal`, `AccountingPage`, `ReconciliationPage`, `ReportsPage`, and `BackupRestorePage`.

---

## 3. Firestore Emulator Rules Status (`tests/firestore.rules.test.ts` — 16 tests)

- **Updated Rule Coverage (Test Block `16` added in `tests/firestore.rules.test.ts`):**
  - `pharmacist` atomic `sourceType == "sale"` `journalEntries` create coupled with `sale` commit vs standalone `journalEntries` create denial.
  - Symmetric reversal `get`/`getAfter` batch verification (linked balanced reversal passes vs orphan reversal without matching `reversedByEntryId`/`totalDebitPaise` fails).
  - `owner`/`manager` offline `auditLogs` sync for active store members passes while non-member or `cashier` actor spoofing fails.
  - `purchases.paymentMethod` valid enum vs invalid enum denial.
- **Current Environment Limitation:** Local execution of `npm run test:rules` failed with exit code `1` (`Error: Could not spawn 'java -version'`) because this container has no JRE installed. All 16 emulator rules tests must be executed against the Firebase Firestore Emulator on a Java 21+ / GitHub Actions runner (`.github/workflows/security-tests.yml` using `firebase emulators:exec --only auth,firestore "npm run test:rules:ci"`) prior to Phase 4 sign-off.
