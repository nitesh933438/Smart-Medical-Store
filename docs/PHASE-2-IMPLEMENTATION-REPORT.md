# Phase 2 Implementation Report — Smart Medical Store

**Date:** 2026-12-25  
**Scope:** Phase 2 — Immutable Financial Records, Offline-First Dexie v13, Idempotent Sync Engine  
**Production Deployment:** **NONE** (production project `smart-medical-store-33f28` untouched; all emulator checks ran against `demo-smart-medical-store`)  
**Phase 3 Started:** **NO**

---

## 1. Summary of Changes

### New Files Created
- `src/database/local/syncQueueService.ts` — `buildSyncOperation`, `enqueueSyncOperation`, `sanitizeSyncPayload` (strips `undefined` and auth/secret keys), `canonicalStringify`, `computeContentHash` (64-bit FNV-1a), `computeRetryDelayMs`, `recoverStuckSyncOperations`, `getSyncSummary`, `listSyncOperations`, `retryFailedOperation`, `retryAllFailedOperations`.
- `src/database/local/accountingService.ts` — Pure integer-paise balance & stock derivation (`deriveSaleBalance`, `derivePurchaseBalance`, `deriveOpeningBalance`, `deriveBatchStockFromMovements`, `reconcileTenantStock`, `getDerivedSalesForTenant`, `getDerivedPurchasesForTenant`, `getDerivedSaleById`, `getDerivedPurchaseById`).
- `src/database/cloud/syncAdapter.ts` — `CloudSyncAdapter` interface and transactional `createFirestoreSyncAdapter`.
- `src/database/cloud/syncEngine.ts` — `syncPendingOperations` with single-flight concurrency guard, stuck-op recovery, cross-tenant quarantine, immutable create-once idempotent replay, mutable timestamp conflict checks, bounded exponential backoff, partial failure isolation, and legacy `saleItems` array fan-out.
- `tests/phase2.test.ts` — 9 comprehensive tests covering balance/stock derivations, immutable sales/purchases/opening balances, returns, reversals, double-reversal protection, idempotent replay, secret stripping, crash recovery, concurrency locking, partial failure backoff, manual retry, tenant isolation, and cloud conflict detection.
- `src/database/cloud/syncScheduler.ts` — Automatic background sync scheduler with startup stuck-op recovery, `online`/`offline`/`visibilitychange` listeners, periodic polling (`15000ms`), bounded retry wake-up timer, single-flight worker guard, singleton session manager, auth/tenant gating, and redacted error formatting (`formatSyncTimestamp`).
- `src/app/SyncStatusPanel.tsx` & `src/app/SyncStatusPanel.css` — Native classic-CSS topbar `SyncStatusButton` popover and Overview `SyncHealthRows` powered by `useSyncExternalStore`, showing pending/syncing/synced/failed counts, last confirmed timestamp, redacted error/conflict items, and **Sync now** / **Retry** controls.
- `tests/syncScheduler.test.ts` — 7 tests covering app-restart recovery, offline pause + reconnect drain, concurrent worker prevention, periodic interval ticks + bounded retry wake-ups, max-attempt stop + manual retry preserving `operationId` + token redaction, mid-batch auth revocation + tenant isolation, and immutable sale/derived-balance integrity across scheduled sync.
- `docs/PHASE-2-ARCHITECTURE.md` — Technical architecture reference.

### Existing Files Modified
- `src/types/domain.ts` — Added `SyncOperationStatus` (`"pending" | "syncing" | "synced" | "failed"`), optional idempotency/retry/conflict fields on `SyncOperation`, and `"reversal" | "adjustment"` on `AuditAction`.
- `src/types/paymentLedgerTypes.ts` — Added reversal/opening-adjustment `LedgerEntryType` values, `PaymentAllocationRecord`, `DerivedInvoiceBalance`, `DerivedOpeningBalance`, and `ReversePaymentLedgerInput`.
- `src/database/local/db.ts` — Registered **Dexie v13** (preserving v1–v12 untouched) with upgraded `syncQueue` indexes, immutable `paymentAllocations` table, and v12→v13 backfill migration for legacy queued operations.
- `src/database/local/backupService.ts` — Bumped backup format to `schemaVersion: 3` including `paymentAllocations` (retaining `v1` and `v2` restore compatibility).
- `src/database/local/paymentLedgerService.ts` — Removed all mutations of `sales`, `purchases`, and existing `paymentLedger` opening-balance rows; switched to append-only `paymentAllocations`, derived balances, and added `reversePaymentLedgerEntry`.
- `src/database/local/salesReturnService.ts` — Removed `salesTable.put` and `"sale"` sync `update`; validates against `deriveSaleBalance`.
- `src/database/local/purchaseReturnService.ts` — Removed `purchasesTable.put` and `"purchase"` sync `update`; validates against `derivePurchaseBalance`.
- `src/database/local/customerService.ts` & `src/database/local/supplierService.ts` — Replaced in-place `paymentLedger.put` opening-balance mutations with immutable `*_opening_adjustment` entries; adopted `buildSyncOperation`.
- `src/database/local/salesService.ts` — Adopted `buildSyncOperation` with `actorId`/`operationId`, enqueues individual `saleItem` operations instead of arrays, and returns derived balances from `getSales`/`getSaleById`.
- `src/database/local/purchaseService.ts` — Adopted `buildSyncOperation`, added missing per-item `purchaseItem` sync enqueueing, and returns derived balances from `getPurchases`/`getPurchase`.
- `src/database/local/inventoryService.ts` — Adopted `buildSyncOperation` with `operationId`, added `verifyBatchStock` and `reverseStockMovement` (immutable compensating adjustment with double-reversal protection).
- `src/database/local/auditService.ts`, `src/database/local/medicineService.ts`, `src/database/local/expenseService.ts` — Adopted `buildSyncOperation` (eliminating remaining legacy `syncQueue` literals).
- `src/database/cloud/syncEngine.ts` — Added `shouldContinue` cancellation hook and per-operation `assertTenantAccess` re-check so sign-out or tenant switch stops syncing mid-batch without losing pending records.
- `src/app/App.tsx` — Bound `startTenantSyncScheduler` / `stopTenantSyncScheduler` to the verified store member session inside `Dashboard` and rendered `SyncStatusButton` and `SyncHealthRows`.
- `firestore.rules` — Added strictly additive immutable `paymentAllocations` rules, reversal/opening-adjustment `paymentLedger` entry types (owner/manager/accountant only), and `reversal`/`adjustment` audit actions.
- `tests/dbMigration.test.ts` — Updated assertions to v13 and added v12→v13 upgrade backfill test.
- `tests/firestore.rules.test.ts` — Added emulator test verifying `paymentAllocations` immutability, opening adjustments, and reversal RBAC.

---

## 2. Bugs Found & Fixed During Phase 2

1. **In-place mutations of historical financial records** in `paymentLedgerService.ts`, `salesReturnService.ts`, `purchaseReturnService.ts`, `customerService.ts`, and `supplierService.ts` — eliminated in favor of append-only `paymentAllocations` and `*_opening_adjustment` records.
2. **Missing `purchaseItem` sync enqueueing** in `purchaseService.ts` — added individual `purchaseItem` sync ops.
3. **Array-shaped `saleItems` sync payload** in `salesService.ts` — switched to per-item `saleItem` sync ops and kept array fan-out in `syncEngine.ts` for legacy queued ops.
4. **Cross-tenant sync error classification** — initial `syncEngine.ts` draft threw inside `executeSingleOperation`, causing cross-tenant records to be retried instead of quarantined immediately. Fixed to return `{ outcome: "conflict", reason }` directly so bad records transition immediately to `status: "failed"` (`lastErrorCode: "conflict"`).
5. **Mid-batch auth/tenant revocation gap** — `syncEngine.ts` originally checked `assertTenantAccess` only once before iterating `dueOps`. Fixed during the completion audit by adding `shouldContinue` + per-op `assertTenantAccess` verification inside the loop.

---

## 3. Final Completion Audit Checklist

| Requirement | Status | Evidence |
|---|---|---|
| Immutable financial records & derived integer-paise balances | **PASS** | `accountingService.ts`, `paymentLedgerService.ts`, `salesReturnService.ts`, `purchaseReturnService.ts`, `tests/phase2.test.ts` (9/9), `tests/syncScheduler.test.ts` |
| Dexie v13 migrations preserving v1–v12 data | **PASS** | `db.ts`, `backupService.ts`, `tests/dbMigration.test.ts` (4/4) |
| Idempotent sync engine + Firestore create-once transactions | **PASS** | `syncQueueService.ts`, `syncAdapter.ts`, `syncEngine.ts`, `tests/phase2.test.ts` |
| Automatic background sync scheduling & status UI | **PASS** | `syncScheduler.ts`, `SyncStatusPanel.tsx`, `SyncStatusPanel.css`, `App.tsx` |
| App-restart recovery of stuck `syncing` & `pending` ops | **PASS** | `syncScheduler.ts`, `tests/syncScheduler.test.ts` |
| Offline pause & automatic `online` reconnect drain | **PASS** | `syncScheduler.ts`, `tests/syncScheduler.test.ts` |
| Duplicate concurrent worker prevention | **PASS** | `inFlightToken`/`activeSyncs`/`activeScheduler`, `tests/syncScheduler.test.ts` |
| Bounded exponential backoff & manual retry | **PASS** | `syncQueueService.ts`, `syncScheduler.ts`, `tests/syncScheduler.test.ts` |
| Never reports `synced` before cloud confirmation | **PASS** | Verified mid-flight in `tests/syncScheduler.test.ts` |
| Tenant isolation & auth state gating (incl. mid-batch revocation) | **PASS** | `syncScheduler.ts`, `syncEngine.ts`, `tests/syncScheduler.test.ts`, `tests/firestore.rules.test.ts` |
| Security rules strictly additive & unweakened | **PASS** | `firestore.rules`, `tests/firestore.rules.test.ts` (12/12) |

---

## 4. Verification Results (Actual Commands Executed — Final Audit)

| Check | Command | Result |
|---|---|---|
| TypeScript check | `npm run typecheck` | **PASS** — exit code `0`, 0 errors |
| Unit + Phase 2 + Scheduler tests | `npm test` (`vitest run`) | **PASS** — 6/6 files, **40/40 tests passed** (`dbMigration`: 4, `security`: 12, `format`: 4, `phase2`: 9, `syncScheduler`: 7, `services`: 4) in `2.91s` |
| Dependency audit | `bun audit` | **PASS** — `No vulnerabilities found (checked 315 packages)` |
| Firestore Rules Emulator | `firebase emulators:exec --only firestore,auth` (`--project demo-smart-medical-store`, Temurin JRE 21 at `/tmp/jre21`, ports `18080`/`19099`, running `RUN_RULES_TESTS=1 vitest run tests/firestore.rules.test.ts`) | **PASS** — exit code `0`, **12/12 tests passed** in `12.61s` |
| Lint (`npm run lint`) | Executed via `lint_applet` | **PASS** — `0 errors`, 27 pre-existing React hooks warnings (0 new errors/warnings in Phase 2 audit files) |
| Production build (`npm run build`) | Executed via `compile_applet` | **PASS** — build succeeded |

---

## 5. Known Blockers / Limitations

- **GitHub synchronization:** No `.git` directory is present in this container, so commit/push status to GitHub cannot be verified directly from inside this environment.
- **Lockfile:** Only `bun.lock` is present; no `package-lock.json` exists.
- **Client-side IndexedDB boundary:** Local storage is not a security boundary against a compromised local device; Firestore rules enforce authoritative access control and immutability.
- **Cross-device pull reconciliation:** Phase 2 provides durable offline-to-cloud push sync with automatic scheduling and retry UI; live cloud-to-local delta pull across multiple devices is outside Phase 2 scope.
- **Emulator Java version note:** Firebase CLI warned that `firebase-tools@16` will require JDK 25+; current emulator runs cleanly on Temurin JRE 21.
- **Production deployment:** Intentionally not performed (`smart-medical-store-33f28` untouched). Phase 3 not started.
