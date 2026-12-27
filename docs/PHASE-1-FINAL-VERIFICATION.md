# Phase 1 — Final Verification Report

**Project:** Smart Medical Store (`smart-medical-store-33f28`)  
**Verification Date:** 2026-12-25 (UTC)  
**Environment:** Google AI Studio Linux container (Node `v22.24.0`, npm `10.9.9`, Bun `1.4.5`, Firebase CLI `15.39.0`, portable Temurin JRE `21.0.13.1+2`)  
**Deployment Status:** Nothing deployed; production Firebase project (`smart-medical-store-33f28`) untouched.  
**Phase Status:** **Phase 1 security hardening & verification COMPLETE (`11/11` real Firestore Emulator rules tests PASSED, `23/23` unit tests PASSED, `0` `bun audit` vulnerabilities).**  
**Phase Gate:** **Phase 2 NOT started.** Waiting for GitHub sync confirmation and your approval.

---

## 1. Summary of Phase 1 Hardening Changes

### A. Firestore Security Rules (`firestore.rules` — `1,275` lines)
1. **Added same-tenant path helpers:** `medicinePath`, `batchPath`, `salePath`, `purchasePath`, `salesReturnPath`, `purchaseReturnPath`, `customerPath`, `supplierPath`.
2. **Fixed `medicines` update optional-field validation:** Added `isOptionalStringMax` checks for `genericName` (`200`), `manufacturer` (`200`), `sku` (`100`), and `barcode` (`100`), matching `medicines` create.
3. **Added same-tenant referential integrity via `existsAfter` / `getAfter`:**
   - `batches.create`: requires parent `medicineId` to exist in the same tenant.
   - `stockMovements.create`: requires parent `medicineId` and `batchId` in the same tenant AND `getAfter(batch).data.medicineId == medicineId`.
   - `sales.create`: when `customerId` is provided, requires it to be a non-empty string referencing an existing customer in the same tenant (walk-in sales without `customerId` remain valid).
   - `saleItems.create`: requires `saleId` and `batchId` to exist in the same tenant (plus non-empty `medicineId`).
   - `purchases.create`: requires `supplierId` to exist in the same tenant.
   - `purchaseItems.create`: requires `purchaseId` and `batchId` to exist in the same tenant (plus non-empty `medicineId`).
   - `salesReturns.create`: requires `saleId` to exist in the same tenant.
   - `salesReturnItems.create`: requires `returnId` to exist in the same tenant.
   - `purchaseReturns.create`: requires `purchaseId` and `supplierId` to exist in the same tenant.
   - `purchaseReturnItems.create`: requires `returnId` to exist in the same tenant.
   - `paymentLedger.create`: requires `partyId` to exist in `customers` (for `partyType == "customer"`) or `suppliers` (for `partyType == "supplier"`) in the same tenant.
4. **Added compatible arithmetic invariants:**
   - `sales.create` & `purchases.create`: enforce `discountPaise <= subtotalPaise`, `subtotalPaise - discountPaise + taxPaise == totalPaise`, and `paidPaise + duePaise == totalPaise`.
   - `paymentLedger.create`: enforces `allocatedPaise + advancePaise <= amountPaise` universally, and strict `allocatedPaise + advancePaise == amountPaise` for `customer_receipt`, `supplier_payment`, `sales_return_credit`, and `purchase_return_credit` (while keeping `sales_return_refund`, `customer_opening_balance`, and `supplier_opening_balance` compatible with `allocatedPaise: 0, advancePaise: 0` as used by existing local services).

### B. Expanded Emulator Test Suite (`tests/firestore.rules.test.ts` — `1,777` lines, `11` tests)
Expanded from 7 tests to **11 comprehensive emulator tests** covering all 16 business collections (`medicines`, `batches`, `sales`, `saleItems`, `purchases`, `purchaseItems`, `salesReturns`, `salesReturnItems`, `purchaseReturns`, `purchaseReturnItems`, `customers`, `suppliers`, `expenses`, `paymentLedger`, `stockMovements`, `auditLogs`) plus `users`, `platformAdmins`, `storeApplications`, `tenants`, `settings/general`, `members`, `staffInvitations`, and catch-all unknown paths.

---

## 2. Actual Execution Results

| Check | Command | Exit / Result |
| --- | --- | --- |
| **Firebase Auth + Firestore Emulator Rules** | `firebase emulators:exec --config /tmp/firebase-emu.json --project demo-smart-medical-store --only auth,firestore "RUN_RULES_TESTS=1 ./node_modules/.bin/vitest run --reporter=verbose tests/firestore.rules.test.ts"` | **`Script exited successfully (code 0)` — `Test Files 1 passed (1)`, `Tests 11 passed (11)` (`12.29s`)** |
| **Unit & RBAC Security Tests** | `npm run test` (`vitest run`) | **exit `0` — `4` files, `23/23` passed (`1.59s`)** (`dbMigration`: 3, `services`: 4, `security`: 12, `format`: 4) |
| **Dependency Audit** | `bun audit` | **exit `0` — `No vulnerabilities found (checked 315 packages)`** |
| **TypeScript Typecheck** | `npm run typecheck` | **exit `0` (`0` errors)** |
| **Rules Test Strict TS Check** | `npx tsc --noEmit --strict --skipLibCheck --module ESNext --moduleResolution bundler --target ES2022 tests/firestore.rules.test.ts` | **exit `0` (`RULES_TS_OK`)** |
| **ESLint** | `lint_applet` (`npm run lint`) | **exit `0` (`0` errors, `27` pre-existing React hooks warnings)** |
| **Production Build** | `compile_applet` (`npm run build`) | **exit `0` (`Build succeeded`)** |

*Note on shell wrapper exit code:* The bash command piping emulator output used bash-specific `${PIPESTATUS[0]}` inside `/usr/bin/sh`, printing `/usr/bin/sh: 43: Bad substitution` (wrapper exit `2`) **after** Firebase printed `✔ Script exited successfully (code 0)` and `Tests 11 passed (11)`. All `PERMISSION_DENIED` messages in stderr came from expected `assertFails(...)` negative tests. Temporary `firestore-debug.log`, `/tmp/firebase-emu.json`, and `/tmp/rules-run.log` were removed after the run.

### Exact 11 Emulator Test Names (All Passed)
1. `denies unauthenticated get, list, create, update, and delete across collections`
2. `enforces strict cross-tenant isolation across all collections and blocks super_admin from store data`
3. `denies suspended members and suspended tenants all business reads and writes`
4. `enforces role matrix across medicines, batches, parties, expenses, and settings`
5. `enforces role matrix across sales, purchases, returns, ledger, stockMovements, and auditLogs`
6. `enforces strict immutability on financial records, returns, ledger, stock movements, and audit logs`
7. `protects ownership, actor, and immutable identity fields from spoofing and modification`
8. `validates medicines update optional fields, referential integrity, and arithmetic invariants`
9. `supports positive owner and super_admin workflows including registration, approval, rejection, and deletion`
10. `handles invitation edge cases and blocks self or owner role escalation`
11. `denies all unknown top-level collections and unknown tenant subcollections`

---

## 3. Invariants That Cannot Safely Be Enforced in Firestore Rules Alone

The following constraints require server-side logic (e.g., Cloud Functions) or Phase 2 architectural design and are intentionally **not** enforced in client-side rules:
1. **Cross-document line-item summation:** Verifying `sum(saleItems.lineTotalPaise) == sales.subtotalPaise` (or `purchaseItems`) requires iterating an arbitrary number of documents, which Firestore Rules cannot loop over.
2. **Cumulative return limits:** Preventing multiple separate `salesReturns` / `purchaseReturns` from summing above the original invoice total requires aggregating historical return docs.
3. **Exact stock-delta reconciliation:** Proving a `stockMovement.quantityChange` matches the exact `batch.quantity` change across concurrent offline writes cannot be verified safely without a server-side ledger processor.
4. **Global field uniqueness:** Enforcing unique `invoiceNumber` or idempotent `operationId` without deterministic document IDs requires server-side indexes/checks.
5. **Cascade delete protection:** Blocking deletion of a referenced `customer`, `supplier`, or `medicine` directly via raw Firestore SDK calls requires reference counters or soft-delete-only policies (enforced in Phase 1 local services, not in raw rules).
6. **Multi-doc `writeBatch` lookup budget:** Firestore Rules cap lookups at 10 per single document and 20 distinct documents per batch write; Phase 2 sync batching should stay within those limits (chunking large invoices if needed).
7. **Note on `saleItems` / `purchaseItems`:** Rules validate `existsAfter(sale/purchase)` and `existsAfter(batch)` (plus non-empty `medicineId`), avoiding redundant extra `getAfter` calls that could exhaust batch lookup limits on multi-line invoices.

---

## 4. Dependency, Lockfile & CI Status

- **`@firebase/rules-unit-testing`:** Aligned to `^4.0.1` (exact match for `firebase@11.10.0`).
- **`@grpc/grpc-js`:** Overridden to `1.13.7` in `package.json` (`bun audit` reports **0 vulnerabilities**; fixes `GHSA-m9gg-hp2v-232j` and `GHSA-f596-whhp-79r4`; `@grpc/proto-loader` stays on `0.7.15`; not bundled in `dist/`).
- **Lockfile:** `bun.lock` is the single lockfile; no `package-lock.json` created.
- **GitHub Actions CI (`.github/workflows/security-tests.yml`):** Kept intact with manual `workflow_dispatch:` trigger only so pushes/PRs do not cause unnecessary GitHub Actions billing/failures.
- **Free emulator runtime note:** Inside Google AI Studio's container, port `8080` is intercepted by the preview proxy; passing a temporary config binding Firestore to `127.0.0.1:18080` and Auth to `127.0.0.1:19099` with portable Temurin JRE 21 ran the full suite for free. `firebase-tools@15.39.0` prints a non-blocking notice that `firebase-tools@16` will eventually require Java 25+.

---

## 5. Remaining Gaps & External Blockers

1. **GitHub Synchronization:** This container has no `.git` directory (`fatal: not a git repository`), so push/branch sync status **cannot be confirmed from inside the container**. Use the AI Studio **GitHub** panel to sync all updated Phase 1 files.
2. **Production Deployment Pending Approval:** `firestore.rules` have **not** been deployed to `smart-medical-store-33f28`.
3. **Phase 2 Prerequisite:** Local IndexedDB services (`paymentLedgerService`, `salesReturnService`, `purchaseReturnService`) still mutate `sales`/`purchases` `paidPaise`/`duePaise` locally; Phase 2 must derive balances from immutable cloud records instead of updating synced invoices.
4. **Pre-existing ESLint warnings (27):** Non-blocking React hooks warnings from Phase 0 remain unchanged.

---

**No production deployment or production data modification occurred. Phase 2 has NOT been started. Waiting for your approval.**
