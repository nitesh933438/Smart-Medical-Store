# Smart Medical Store — Final Independent Release Readiness Audit, DEF-01..DEF-05 & OBS-01..OBS-10 Remediation Report

**Audit & Remediation Date:** 2026-12-27  
**Executive Release Decision:** **NO-GO (HOLD FOR EXTERNAL JDK 21 EMULATOR CI & MANUAL QA)** — all 5 confirmed defects (`DEF-01`–`DEF-05`) and all remaining hardening items (`OBS-01`–`OBS-10`, with `OBS-03` already fixed and verified) are now remediated in source and pass all local automated checks (`16/16` test files, `137/137` tests PASS; `0` TypeScript errors; `0` ESLint errors and `0` warnings; `0` >500 kB Vite chunk warnings; `bun run audit:check` PASS). **However**, `tests/firestore.rules.test.ts` remains **`BLOCKED`** locally because Java/JDK 21 is absent (`which java` returned empty), and real-device/browser manual QA remains unexecuted.  
**Production Firebase (`smart-medical-store-33f28`):** Untouched. `.firebaserc` default remains `demo-smart-medical-store`.  
**Package Manager:** Bun (`bun.lock`) exclusively; zero new dependencies or forced dependency overrides added; zero paid services introduced.  
**Git Push / Firebase Deploy / Index Deploy / Publish:** None performed.

---

## 1. Executive Release Decision

**NO-GO (HOLD FOR EXTERNAL CI & MANUAL QA).**

All five confirmed defects (`DEF-01`–`DEF-05`) and all ten hardening observations (`OBS-01`–`OBS-10`) have been verified against actual source code, remediated without weakening Firestore security rules or bypassing RBAC permissions, and verified by regression suites:
- Local unit/SSR/parity/localization/security suites pass (`16/16` files, `137/137` tests).
- `bun run audit:check`, `bun run typecheck`, `bun run lint` (`0` errors, `0` warnings), `lint_applet`, `bun run build` (`0` chunk-size warnings, `79` unique precache entries / `3005.83 KiB`), and `compile_applet` all pass.
- **External release blockers still open:**
  1. **Firestore Emulator rules suite (`BLOCKED`):** Local container lacks Java/JDK 21 (`which java` returned empty). Run `.github/workflows/security-tests.yml` (now triggered automatically on `push`/`pull_request` for `main`, `master`, `release/**`, plus `workflow_dispatch`) in GitHub Actions under Temurin JDK 21 to verify `tests/firestore.rules.test.ts` (including `DEF-01`, `DEF-03`, `DEF-04`, `OBS-04`, and `OBS-07` IST rules updates under `demo-smart-medical-store`).
  2. **Manual real-device/browser QA (`BLOCKED`):** Execute §7 manual QA checklist on staging before approving production.

---

## 2. Controlled Remediation Summary (`DEF-01` through `DEF-05`)

| ID | Severity | Status (Code + Unit Test) | Rules Emulator Status | Changed Files | Summary of Fix | Regression Tests Added |
|---|---|---|---|---|---|---|
| **DEF-01** | **CRITICAL / HIGH** | **PASS (fixed + unit tested)** | **BLOCKED (awaiting JDK 21 CI)** | `src/database/cloud/storeSettings.ts`, `firestore.rules`, `tests/firestore.rules.test.ts`, `tests/remediation.test.tsx` | Added GSTIN validation in `storeSettings.ts` and exported `buildStoreSettingsWriteData()`, which sets valid trimmed uppercase GSTIN and uses `deleteField()` when empty (never persists `""`). Narrowly added optional `"gstin"` (in `hasOnly`, **not** `hasAll`) on `settings/general` `create` and `update` in `firestore.rules` with `isOptionalValidGstin()` (`""` or exact 15-char Indian GSTIN regex) while keeping owner-only, `updatedBy`, and field restrictions unchanged. | `tests/remediation.test.tsx` (`DEF-01: buildStoreSettingsWriteData clears empty GSTIN without storing '' and preserves valid GSTIN`); `tests/firestore.rules.test.ts` (`DEF-01: enforces optional validated GSTIN on settings/general create and update`). |
| **DEF-02** | **HIGH** | **PASS (fixed + SSR tested)** | N/A | `src/app/AuthGate.tsx`, `src/app/SessionLockScreen.tsx`, `src/app/signOutRecovery.ts`, `src/database/local/restrictedRecoveryStore.ts`, `tests/remediation.test.tsx` | Rendered the pending-recovery sign-out confirmation prompt **inside** `SessionLockScreen`'s accessible dialog (`dialogRef`) so `useAccessibleDialog` background `inert` isolation never hides or disables it. Kept explicit confirmation for `warningOnly` (`Stay Signed In` + `Sign Out Anyway`), blocked sign-out for volatile/recoverable local records, preserved all pending recovery work on cancel/sign-out, and added `console.error` + localized fallback on unexpected sign-out/recovery-store errors. | `tests/remediation.test.tsx` (`DEF-02 & DEF-05: SessionLockScreen renders localized sign-out recovery prompts inside dialog and localized Account fallback`). |
| **DEF-03** | **MEDIUM-HIGH** | **PASS (fixed + unit/sync tested)** | **BLOCKED (awaiting JDK 21 CI; explicit negative/positive tests added)** | `src/database/cloud/syncEngine.ts`, `src/types/domain.ts`, `tests/rbacMatrix.test.ts`, `tests/syncScheduler.test.ts`, `tests/firestore.rules.test.ts` | Removed `pharmacist` from `canRoleSyncOperation()` for `paymentLedger` and `paymentAllocations` to match `rbacMatrix.ts`, `inboundSync.ts`, and `firestore.rules` (kept Firestore rules untouched/strict). Added direct mid-run role-downgrade check in `syncPendingOperations` (also closing `OBS-03`). Added `requeueStrandedFinancialOperations()` + optional `permissionRecoveryAttempted?: boolean` on `SyncOperation` so previously stranded `permission-denied` financial ops never auto-delete or loop, and added explicit Firestore Emulator tests denying `pharmacist` read/create on `paymentLedger` and `paymentAllocations` while preserving `owner`/`manager`/`accountant` access. | `tests/rbacMatrix.test.ts`; `tests/syncScheduler.test.ts` (`DEF-03: ...`); `tests/firestore.rules.test.ts` (`DEF-03: denies pharmacist read and create on paymentLedger and paymentAllocations while preserving owner, manager, and accountant access`). |
| **DEF-04** | **MEDIUM** | **PASS (fixed + unit tested)** | **BLOCKED (awaiting JDK 21 CI)** | `src/database/local/salesService.ts`, `firestore.rules`, `tests/firestore.rules.test.ts`, `tests/remediation.test.tsx` | Scoped CGST Sec. 170 rounded-up settlement allowance strictly to `paymentMethod === "cash"` in `salesService.ts` (non-cash stays exact-to-the-paise). Added strict `isValidSaleRoundOffCashSettlement()` helper in `firestore.rules` requiring `paymentMethod == "cash"`, `(totalPaise % 100) >= 50`, `roundOffPaise == 100 - (totalPaise % 100)`, `duePaise == 0`, and `totalPaise < paidPaise <= totalPaise + roundOffPaise`. Ordinary and non-cash sales continue enforcing `paidPaise + duePaise == totalPaise`. | `tests/remediation.test.tsx` (`DEF-04: allows exact and CGST Sec. 170 rounded-up cash settlement, rejects excessive cash and non-cash overpayment`); `tests/firestore.rules.test.ts` (`DEF-04: validates bounded CGST Sec. 170 rounded cash sale settlement and rejects manipulation or non-cash overpayment`). |
| **DEF-05** | **LOW-MEDIUM** | **PASS (fixed + SSR/i18n tested)** | N/A | `src/database/local/restrictedRecoveryStore.ts`, `src/utils/i18nShellAdmin.ts`, `src/app/signOutRecovery.ts`, `src/app/AuthGate.tsx`, `src/app/SessionLockScreen.tsx`, `tests/remediation.test.tsx` | Added structured `SignOutRecoveryReasonCode` + `reasonParams` to `hasBlockingPendingRecoveryForSignOut()`, preserving backward-compatible `reason` for logs only. Added 7 bilingual `AUTH_GATE_DICT` entries (`signOutRecovery*` + `signOutFailed`) and extracted `formatSignOutRecoveryMessage()` into pure module `src/app/signOutRecovery.ts` for live EN/HI switching and unknown-code fallback. Replaced hardcoded `"Account"` fallback in `SessionLockScreen.tsx` with `AUTH_GATE_DICT.fallbackAccountName`. Added `console.error` diagnostics for lock-screen password/Google unlock failures and recovery-store errors without exposing internal messages in UI. | `tests/remediation.test.tsx` (EN/HI Account fallback, all 5 `reasonCode`s, unknown fallback, `signOutFailed`); `tests/i18nParity.test.ts` (full EN/HI parity & placeholders). |

---

## 3. Verification & Remediation of `OBS-01` through `OBS-10`

| ID | Verification Status | Fix / Action Implemented | Key Files | Regression Coverage |
|---|---|---|---|---|
| **OBS-01** | **Confirmed** — Fixed | Persisted non-secret session lock metadata (`{ locked: true, userId, tenantId, role, lockedAt }`) in `localStorage` (`src/utils/sessionLock.ts`), restored synchronously on `onAuthStateChanged` before clearing `checking`, synced cross-tab via `storage` events, and cleared cleanly on unlock, sign-out, or user/tenant/role mismatch without storing passwords or tokens. | `src/utils/sessionLock.ts`, `src/app/AuthGate.tsx`, `src/app/AccessGate.tsx`, `src/app/authActionsContext.ts`, `src/app/storeAccessContext.ts` | `tests/sessionLock.test.ts` (`OBS-01` reload persistence, zero secrets, user/tenant/role binding, unlock/sign-out clear, malformed JSON). |
| **OBS-02** | **Confirmed** — Fixed | Added live offline status detection (`navigator.onLine` + `online`/`offline` events) and `auth/network-request-failed` handling to `SessionLockScreen.tsx` with localized EN/HI guidance while keeping Firebase re-authentication strictly fail-closed. | `src/app/SessionLockScreen.tsx`, `src/utils/i18n.ts` | `tests/remediation.test.tsx` (`OBS-02: SessionLockScreen renders localized offline notice in EN and HI without bypassing Firebase re-auth`). |
| **OBS-03** | **Already Fixed** — Verified | Already resolved in `src/database/cloud/syncEngine.ts` (`effectiveRole` mid-run downgrade guard inside loop) and covered in `tests/syncScheduler.test.ts`. | `src/database/cloud/syncEngine.ts`, `tests/syncScheduler.test.ts` | `tests/syncScheduler.test.ts` (role-downgrade loop stop). |
| **OBS-04** | **Confirmed** — Fixed | Tightened `match /auditLogs/{documentId}` `allow create:` in `firestore.rules` from `isMember(tenantId)` to `hasRole(tenantId, ["owner", "manager", "pharmacist", "cashier", "accountant"])` (blocking `staff` while preserving `performedBy == uid` and existing member checks for offline operational audit sync). | `firestore.rules` | `tests/firestore.rules.test.ts` (`OBS-04` blocks `staff` auditLog create/read and `performedBy` spoofing — **BLOCKED** locally awaiting JDK 21 CI). |
| **OBS-05** | **Confirmed** — Fixed | Aligned `BACKUP_DB_VERSION = 16` in `src/database/local/backupService.ts` with Dexie `v16` (`db.ts`), added strict validation rejecting invalid/negative/future (`> 16`) `dbVersion` and header/manifest mismatches, preserved legacy `schemaVersion` `1..5` (`dbVersion <= 16`) restores, and registered EN/HI error entries in `src/utils/i18nErrorsExactA.ts`. | `src/database/local/backupService.ts`, `src/utils/i18nErrorsExactA.ts`, `docs/PHASE-4-BACKUP-RESTORE.md` | `tests/phase4.test.ts` (`OBS-05: exports dbVersion 16 aligned with Dexie v16, preserves legacy <=16 restores, and rejects future/invalid dbVersions`). |
| **OBS-06** | **Confirmed** — Fixed | Extracted `AuthenticatedWorkspace` (`src/app/AuthenticatedWorkspace.tsx`) behind `React.lazy` in `src/app/App.tsx`, dynamically imported `reconcileCommittedRestrictedSaleBundle`, removed redundant CSS imports, and split `vendor-firebase` into `vendor-firebase-app`, `vendor-firebase-auth`, and `vendor-firebase-firestore` in `vite.config.ts`. Eliminated all `>500 kB` chunk warnings (`index`: `957.75 kB` -> `298.66 kB`). | `src/app/AuthenticatedWorkspace.tsx`, `src/app/App.tsx`, `src/app/StaffPage.tsx`, `vite.config.ts` | `bun run build` (`0` chunk warnings); `tests/phase5.test.tsx`. |
| **OBS-07** | **Confirmed** — Fixed | Standardized batch expiry comparisons on IST (`UTC+05:30`) in both client services (`getIstDateParts`, `formatIstDateKey`, `getIstEndOfMonthMs` in `complianceService.ts`, `inventoryService.ts`, `financialReportsService.ts`) and `firestore.rules` (`nowIst()`, `todayInt()`, `isBatchSellable()`). | `src/database/local/complianceService.ts`, `src/database/local/inventoryService.ts`, `src/database/local/financialReportsService.ts`, `firestore.rules` | `tests/phase3.test.ts` (`OBS-07` IST Dec 31 boundary + leap-year checks + `getInventorySummary` + `getFefoBatches`); `firestore.rules` pending JDK 21 CI. |
| **OBS-08** | **Confirmed** — Fixed | Made `canRoleSyncOperation()` in `src/database/cloud/syncEngine.ts` fail closed (`false`) for `null`, `undefined`, `"staff"`, `"super_admin"`, or unknown roles, and ensured zero cloud writes occur when actor role/session is absent. | `src/database/cloud/syncEngine.ts` | `tests/syncScheduler.test.ts` (`OBS-08: canRoleSyncOperation and syncPendingOperations fail closed on missing, unknown, staff, and super_admin roles`). |
| **OBS-09** | **Confirmed** — Fixed | Extracted CSV helpers to `src/app/reportsCsv.ts` and resolved all 52 baseline ESLint warnings (`react-hooks/*`, `exhaustive-deps`) across 22 workspace components cleanly without any `eslint-disable` comments. | `src/app/reportsCsv.ts`, `src/app/*.tsx` (22 components) | `bun run lint` (`0` errors, `0` warnings). |
| **OBS-10** | **Confirmed** — Fixed | Added automatic `push` and `pull_request` triggers for `main`, `master`, and `release/**` alongside `workflow_dispatch` in `.github/workflows/security-tests.yml` while keeping JDK 21, `bun.lock` check, `audit:check`, build, and Firestore Emulator execution intact. | `.github/workflows/security-tests.yml`, `README.md` | Verified workflow YAML structure (`permissions: contents: read`, JDK 21, `demo-smart-medical-store`). |

---

## 4. Verification Matrix Status (Post-OBS-01..OBS-10 Remediation)

| # | Inspection Area | Status | Notes |
|---|---|---|---|
| 1 | Modules, routes, navigation, buttons, forms, dialogs & workflows | **PARTIAL** | `DEF-01`–`DEF-02`, `OBS-01`–`OBS-02`, `OBS-06`, `OBS-09` fixed + tested; real-browser manual walkthrough remains `BLOCKED`. |
| 2 | Six store roles + `super_admin` permissions & negative authz | **PARTIAL** | `DEF-03`, `OBS-04`, `OBS-08` fixed + unit/RBAC/sync tested; JDK 21 emulator rules suite remains `BLOCKED`. |
| 3 | Auth, store registration, approval, suspension & recovery flows | **PARTIAL** | `DEF-01`, `DEF-02`, `OBS-01`, `OBS-02` fixed + unit/SSR tested; staging smoke test remains `BLOCKED`. |
| 4 | Offline IndexedDB, outbound/inbound sync, cancellation, retries & conflicts | **PARTIAL** | `DEF-03`, `OBS-03`, `OBS-08` fixed + unit tested; live 2-device emulator drill remains `BLOCKED`. |
| 5 | Financial integrity, immutable records, payment allocations & accounting | **PARTIAL** | `DEF-04` fixed + unit tested; JDK 21 emulator rules verification of `DEF-04` remains `BLOCKED`. |
| 6 | Pharmacy compliance, GST, FEFO, batch/expiry & audit trails | **PARTIAL** | `OBS-07` IST alignment fixed + `tests/phase3.test.ts` PASS; server-side IST `isBatchSellable` pending JDK 21 CI. |
| 7 | Backup/restore, shared-device lock, sign-out & tenant isolation | **PASS** *(unit/SSR)* | `DEF-02`, `OBS-01`, `OBS-02`, `OBS-05` fixed + tested; multi-tab/offline physical QA remains `BLOCKED`. |
| 8 | Hindi/English translation coverage & localized error boundaries | **PASS** | `tests/i18nParity.test.ts`, `tests/errorLocalization.test.ts`, `tests/remediation.test.tsx` all PASS. |
| 9 | Responsive layouts, accessibility, themes & PWA caching | **PARTIAL** | `0` chunk warnings; `79` unique precache entries; `NetworkOnly` preserved; real-device/screen-reader QA remains `BLOCKED`. |
| 10 | Firestore rules, indexes, emulator tests & GitHub Actions CI | **BLOCKED** | `OBS-04`, `OBS-07`, `OBS-10` updated; JDK 21 absent locally (`which java` empty); automatic CI configured in `.github/workflows/security-tests.yml`. |

---

## 5. Fresh Automated Verification Results (Final Post-Remediation Run, 2026-12-27)

All checks below were executed freshly against the exact final source after completing `OBS-01`–`OBS-10`:

| Check | Command / Tool | Exit Code | Result |
|---|---|---:|---|
| Dependency Audit Policy Gate | `bun run audit:check` | `0` | **PASS** — `0` production vulnerabilities; 3 approved dev/build-only moderate exceptions (`glob:1250742`/`GHSA-3g3m-2fjr-6pw4`, `minimatch:1244623`/`GHSA-g3hv-75wg-m249`, `minimatch:1251034`/`GHSA-c859-jr93-m5j4`), all expiring `2027-03-27` |
| Unit & Regression Tests | `bun run test` | `0` | **PASS** — **16/16 test files, 137/137 tests** (`tests/sessionLock.test.ts`, `tests/remediation.test.tsx`, `tests/syncScheduler.test.ts`, `tests/rbacMatrix.test.ts`, `tests/phase3.test.ts`, `tests/phase4.test.ts`, `tests/phase5.test.tsx`, `tests/i18nParity.test.ts`, `tests/errorLocalization.test.ts`, etc.) |
| TypeScript Typecheck | `bun run typecheck` | `0` | **PASS** — `0` errors |
| ESLint Check | `bun run lint` & `lint_applet` | `0` | **PASS** — **`0` errors, `0` warnings** (down from `52` warnings) |
| Production Build + PWA | `bun run build` | `0` | **PASS** — `vite v6.4.6` built in `9.54s`; **`0` >500 kB chunk warnings**; `precache 79 entries (3005.83 KiB)` with `79` unique URLs (`0` duplicates) and `NetworkOnly` preserved (`2` routes) |
| Applet Compile Check | `compile_applet` | — | **PASS** — build succeeded |
| Firestore Emulator Rules Tests | `bun run test:rules:ci` | — | **BLOCKED** — local container lacks Java/JDK 21 (`which java` returned empty) |

### 5.1 Bundle Size Comparison (`vite build`)

| Chunk | Before | After | Delta |
|---|---|---|---|
| `index` (main entry JS) | `957.75 kB` (gzip `244.99 kB`) | **`298.66 kB`** (gzip `66.54 kB`) | **`-68.8%`** (warning eliminated) |
| `vendor-firebase` | `587.59 kB` (gzip `140.33 kB`) | Split: `app` `0.70 kB`, `auth` `175.13 kB` (gzip `36.90 kB`), `firestore` `411.88 kB` (gzip `103.55 kB`) | All sub-chunks `< 500 kB` (warning eliminated) |
| `vendor-react` | `9.93 kB` | `402.43 kB` (gzip `121.21 kB`) | Properly isolates React 19 + ReactDOM from `index` |
| `AuthenticatedWorkspace` | Bundled in `index` | Lazy chunk `71.52 kB` (gzip `12.93 kB`) | Loaded after auth gate |
| `SuperAdminDashboard` | Lazy chunk | `99.22 kB` (gzip `12.48 kB`) | Isolated from store session |

### 5.2 Lockfile & Dependencies Integrity Verification

- **`package.json` & `bun.lock` integrity:** Unchanged (`package-lock.json` absent):
  - `package.json`: SHA-256 `5a976ca5933503fdb2155ecdae86d2f85f41372665e0358c42dd8af0ce059aaf`
  - `bun.lock`: SHA-256 `27ec9f4ccaca9db50623b12c356e1fda839a160a56d5dbb2fd1f97e7ceb16721`

### 5.3 GitHub Actions Emulator CI Hardening (`.github/workflows/security-tests.yml`, `firebase.json`, `tests/firestore.rules.test.ts`)

- **Project ID unification (`singleProjectMode: true`):** `tests/firestore.rules.test.ts` resolves `PROJECT_ID` as `process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || "demo-smart-medical-store"`, matching `.firebaserc` (`default: "demo-smart-medical-store"`), `.github/workflows/security-tests.yml` (`--project demo-smart-medical-store`), and `firebase.json` (`"singleProjectMode": true`).
- **Automatic & manual CI triggers (`OBS-10`):** `.github/workflows/security-tests.yml` now triggers on `push` and `pull_request` for `main`, `master`, and `release/**`, plus `workflow_dispatch`, using Temurin **JDK 21**, Node `22`, Bun `1.4.5`, global `firebase-tools@15.39.0`, and `firebase emulators:exec --project demo-smart-medical-store --only auth,firestore "bun run test:rules:ci"`.

---

## 6. Remaining Limitations (`DL-1`–`DL-6` Preserved Verbatim)

- **`DL-1`** — Offline `cashier` accounting JE sync deferral until an `owner`, `manager`, or `accountant` signs in to sync or runs `backfillAccountingLedger`.
- **`DL-2`** — Inventory `1200` GL reconciles directly with tax-exclusive batch cost; tax-inclusive `purchasePaise` raises a drift warning in `verifyLedgerIntegrity`.
- **`DL-3`** — Client-side architecture; financial reports and GST summaries support internal reconciliation and do not replace external CA audit or statutory GSTN filings.
- **`DL-4`** — No production deployment performed (`smart-medical-store-33f28` untouched).
- **`DL-5`** — Historical `FINAL-REVIEW.md` preserves the original Phase 0/1 review snapshot (superseded by Phase 2–6+).
- **`DL-6`** — Local container lacks Java/JDK 21; Firestore Emulator rules tests run in GitHub Actions CI.

---

## 7. Remaining Manual QA Checklist & External Blockers

- [ ] **GitHub Actions JDK 21 Emulator Run (`BLOCKED`):** Verify green CI run of `.github/workflows/security-tests.yml` on the remediated commit and confirm full `tests/firestore.rules.test.ts` pass (including `DEF-01`, `DEF-03`, `DEF-04`, `OBS-04`, and `OBS-07` rules tests under Auth + Firestore Emulators).
- [ ] **Store settings save (staging):** Create & update `settings/general` with omitted, blank, and valid GSTIN against staging Firebase; verify zero `permission-denied` errors and invalid GSTIN rejection.
- [ ] **Session lock, reload persistence & offline behavior (staging):** Trigger idle lock, reload browser (`F5`) and verify lock remains enforced across tabs, toggle offline mode and verify localized offline banner + fail-closed re-auth, verify pending-recovery sign-out prompt renders **inside** the lock dialog, and verify unlock/switch-account clears persisted lock metadata cleanly.
- [ ] **Two-device sync drill (staging):** Sync normal and CGST Sec. 170 rounded-up cash sales on Device A -> pull into Device B -> verify zero duplicates, no echo loop, and conflict resolution UI.
- [ ] **Pharmacist queued ledger drill (staging):** Queue a `paymentLedger`/`paymentAllocations` op locally, run sync as `pharmacist` (stays `pending`), then sync as `accountant`/`owner`/`manager` (recovers cleanly).
- [ ] **Cashier composite index check (staging):** Deploy both `firestore.rules` and `firestore.indexes.json` to staging; confirm cashier inbound pull succeeds without `failed-precondition`.
- [ ] **Responsive, theme, keyboard/screen-reader & PWA QA:** 360px–1920px viewports in Light/Dark/System themes, NVDA/VoiceOver + keyboard focus traps, and Android/Desktop/iOS offline PWA reload.
- [ ] **7-role staging walkthrough:** Verify all buttons, forms, approvals, and sensitive actions for `owner`, `manager`, `pharmacist`, `cashier`, `accountant`, `staff`, and `super_admin`.

---

## 8. Staging Prerequisites & Production Go / No-Go Criteria

Production launch becomes **GO** only when **ALL** are satisfied:
1. Green GitHub Actions Temurin JDK 21 run of `.github/workflows/security-tests.yml` on the exact release commit (including `tests/firestore.rules.test.ts`).
2. Both `firestore.rules` and `firestore.indexes.json` deployed together to staging and verified with zero `failed-precondition` errors.
3. Manual QA checklist (§7) signed off across real desktop, Android, and iOS browsers.
4. Explicit stakeholder sign-off acknowledging `DL-1`–`DL-6`.
5. Fresh `bun run audit:check` clean on release day (with remediation planned prior to `2027-03-27` advisory exception expiry).
