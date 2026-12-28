# Smart Medical Store — Final Independent Release Readiness Audit & DEF-01..DEF-05 Remediation Report

**Audit & Remediation Date:** 2026-12-27  
**Executive Release Decision:** **NO-GO (HOLD FOR EXTERNAL JDK 21 EMULATOR CI & MANUAL QA)** — all 5 confirmed code/rules defects (`DEF-01`–`DEF-05`) are now remediated and covered by unit/SSR/rules regression tests (`16/16` test files, `131/131` unit tests PASS); **however**, `tests/firestore.rules.test.ts` (including new `DEF-01` and `DEF-04` rules tests) remains **`BLOCKED`** locally because Java/JDK 21 is not installed (`java: not found`), and real-device/browser manual QA remains unexecuted.  
**Production Firebase (`smart-medical-store-33f28`):** Untouched. `.firebaserc` default remains `demo-smart-medical-store`.  
**Package Manager:** Bun (`bun.lock`) exclusively; zero new dependencies or forced dependency overrides added; zero paid services introduced.  
**Git Push / Firebase Deploy / Index Deploy / Publish:** None performed.

---

## 1. Executive Release Decision

**NO-GO (HOLD FOR EXTERNAL CI & MANUAL QA).**

All five confirmed defects (`DEF-01`–`DEF-05`) from the independent end-to-end audit have been remediated cleanly with minimal, targeted changes and regression tests, without weakening Firestore security rules or bypassing RBAC permissions:
- Local unit/SSR/parity/localization/security suites pass (`16/16` files, `131/131` tests).
- `bun run audit:check`, `bun run typecheck`, `lint_applet` (`0` errors, `52` warnings), `bun run build`, and `compile_applet` all pass.
- **External release blockers still open:**
  1. **Firestore Emulator rules suite (`BLOCKED`):** Local container lacks Java/JDK 21 (`which java` returned empty). Run `.github/workflows/security-tests.yml` (`workflow_dispatch:`) in GitHub Actions under Temurin JDK 21 to verify `tests/firestore.rules.test.ts` (including the `DEF-01`, `DEF-03`, and `DEF-04` emulator test cases under unified `demo-smart-medical-store` single-project mode).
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

## 3. Classification of `OBS-01` through `OBS-10`

| ID | Description | Classification | Notes |
|---|---|---|---|
| **OBS-01** | `sessionLocked` is in-memory React state only; reloading (`F5`) bypasses the lock screen under Firebase Auth persistence. | **Accepted documented limitation** | Hardening requires server-verified lock cookies or `browserSessionPersistence`, changing session UX. |
| **OBS-02** | `SessionLockScreen` relies on Firebase network re-auth (`reauthenticateWithCredential` / `reauthenticateWithPopup`); offline terminals cannot unlock without signing out. | **Accepted documented limitation** | Avoids storing local passcode hashes/secrets in browser storage. |
| **OBS-03** | Standalone `syncEngine.ts` previously relied on caller `shouldContinue` for role-downgrade detection (unlike `inboundSync.ts:557`). | **Confirmed defect requiring correction — FIXED** | Closed directly inside `DEF-03`: `syncEngine.ts` now checks `if (effectiveRole && access.role !== effectiveRole)` on every loop iteration, verified by `tests/syncScheduler.test.ts`. |
| **OBS-04** | `auditLogs` allows `owner`/`manager` to sync offline member-created immutable audit logs. | **Accepted documented limitation** | Intentional for offline audit preservation; non-owner/manager spoofing is denied by rules and tested in `tests/firestore.rules.test.ts:4536-4561` (pending JDK 21 CI). |
| **OBS-05** | `BACKUP_DB_VERSION = 15` (`backupService.ts:29`) vs Dexie `version(16)` (`db.ts:349`). | **Separate future improvement** | Intentionally excludes device-local `syncCheckpoints`/`syncConflicts` from store backups; clarify constant/comment later. |
| **OBS-06** | `vite build` warns `vendor-firebase` (`587.59 kB`) and `index` (`957.75 kB`) exceed `500 kB`. | **Separate future improvement** | Performance/code-splitting optimization; non-blocking for functional security. |
| **OBS-07** | `isBatchSellable` evaluates expiry month in UTC (`firestore.rules:322-323`) vs local device time (`complianceService.ts:135-140`). | **Accepted documented limitation** | Up to 5h30m IST month-boundary skew; server-side rule remains authoritative. |
| **OBS-08** | `canRoleSyncOperation()` returns `true` when `!role` solely for isolated unit tests (`syncEngine.ts:157`). | **Separate future improvement** | Update isolated test callers to always pass explicit `actorRole`, then fail closed on missing role. |
| **OBS-09** | `lint_applet` exits `0` with `0` errors and `52` warnings (`react-hooks/*`, `exhaustive-deps`). | **Separate future improvement** | Code-hygiene cleanup across unrelated UI components; **0 new warnings** introduced by this remediation. |
| **OBS-10** | `.github/workflows/security-tests.yml:6` is manual-only (`workflow_dispatch:`). | **Separate future improvement** | Enable PR/push triggers once CI budget and JDK 21 run stability are confirmed. |

---

## 4. Verification Matrix Status (Post-Remediation)

| # | Inspection Area | Status | Notes |
|---|---|---|---|
| 1 | Modules, routes, navigation, buttons, forms, dialogs & workflows | **PARTIAL** | `DEF-01` and `DEF-02` fixed + unit/SSR tested; real-browser manual walkthrough remains `BLOCKED`. |
| 2 | Six store roles + `super_admin` permissions & negative authz | **PARTIAL** | `DEF-03` fixed + unit/RBAC/sync tested; JDK 21 emulator rules suite remains `BLOCKED`. |
| 3 | Auth, store registration, approval, suspension & recovery flows | **PARTIAL** | `DEF-01` and `DEF-02` fixed + unit/SSR tested; staging smoke test remains `BLOCKED`. |
| 4 | Offline IndexedDB, outbound/inbound sync, cancellation, retries & conflicts | **PARTIAL** | `DEF-03` + `OBS-03` fixed + unit tested; live 2-device emulator drill remains `BLOCKED`. |
| 5 | Financial integrity, immutable records, payment allocations & accounting | **PARTIAL** | `DEF-04` fixed + unit tested; JDK 21 emulator rules verification of `DEF-04` remains `BLOCKED`. |
| 6 | Pharmacy compliance, GST, FEFO, batch/expiry & audit trails | **PASS** *(with `OBS-07`)* | `retentionYears` (`H:2, H1:3, X:2`) match rules; `tests/phase3.test.ts` `22/22` PASS. |
| 7 | Backup/restore, shared-device lock, sign-out & tenant isolation | **PASS** *(with `OBS-01`, `OBS-02`)* | `DEF-02` fixed + SSR/recovery tests PASS; `OBS-01` & `OBS-02` accepted documented limitations. |
| 8 | Hindi/English translation coverage & localized error boundaries | **PASS** | `DEF-05` fixed; `tests/i18nParity.test.ts` (`5/5` PASS) + `tests/errorLocalization.test.ts` (`6/6` PASS) + `tests/remediation.test.tsx` (`3/3` PASS). |
| 9 | Responsive layouts, accessibility, themes & PWA caching | **PARTIAL** | `useAccessibleDialog`, themes, and PWA precache verified (`58 entries (2977.94 KiB)`); real-device/screen-reader QA remains `BLOCKED`. |
| 10 | Firestore rules, indexes, emulator tests & GitHub Actions CI | **BLOCKED** | `DEF-01` & `DEF-04` rule updates and regression tests written; JDK 21 absent locally (`java: not found`). |

---

## 5. Fresh Automated Verification Results (Post-CI-Hardening Run, 2026-12-27)

All checks below were executed freshly against the exact current source after hardening `tests/firestore.rules.test.ts` (unifying `PROJECT_ID` to `demo-smart-medical-store`, fixing `ownerId` in `DEF-01` fixtures, and adding the `DEF-03` pharmacist negative authorization suite):

| Check | Command / Tool | Exit Code | Result |
|---|---|---:|---|
| Dependency Audit Policy Gate | `bun run audit:check` | `0` | **PASS** — `0` production vulnerabilities; 3 approved dev/build-only moderate exceptions (`glob:1250742`/`GHSA-3g3m-2fjr-6pw4`, `minimatch:1244623`/`GHSA-g3hv-75wg-m249`, `minimatch:1251034`/`GHSA-c859-jr93-m5j4`), all expiring `2027-03-27` |
| Unit & Regression Tests | `bun run test` | `0` | **PASS** — **16/16 test files, 131/131 tests** (`14.86s`; includes `tests/remediation.test.tsx` `3/3`, `tests/syncScheduler.test.ts` `9/9`, `tests/rbacMatrix.test.ts` `5/5`, `tests/i18nParity.test.ts` `5/5`, `tests/errorLocalization.test.ts` `6/6`) |
| TypeScript Typecheck | `bun run typecheck` | `0` | **PASS** — `0` errors |
| ESLint Check | `lint_applet` | `0` | **PASS** — **`0` errors, `52` warnings** (0 new warnings introduced) |
| Production Build + PWA | `bun run build` | `0` | **PASS** — `vite v6.4.6` built in `9.13s`; `precache 58 entries (2977.94 KiB)`; chunk warnings on `vendor-firebase` (`587.59 kB` / `140.33 kB` gzip) and `index` (`957.75 kB` / `244.99 kB` gzip) |
| Applet Compile Check | `compile_applet` | — | **PASS** — build succeeded |
| Firestore Emulator Rules Tests | `bun run test:rules:ci` | — | **BLOCKED** — local container lacks Java/JDK 21 (`which java` returned empty) |

### 5.1 Lockfile & Dependencies Integrity Verification

- **`package.json` & `bun.lock` integrity:** Unchanged (`package-lock.json` absent):
  - `package.json`: SHA-256 `5a976ca5933503fdb2155ecdae86d2f85f41372665e0358c42dd8af0ce059aaf`
  - `bun.lock`: SHA-256 `27ec9f4ccaca9db50623b12c356e1fda839a160a56d5dbb2fd1f97e7ceb16721`

### 5.2 GitHub Actions Emulator CI Hardening (`.github/workflows/security-tests.yml`, `firebase.json`, `tests/firestore.rules.test.ts`)

- **Project ID unification (`singleProjectMode: true`):** `tests/firestore.rules.test.ts:36-39` now resolves `PROJECT_ID` as `process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || "demo-smart-medical-store"`, matching `.firebaserc` (`default: "demo-smart-medical-store"`), `.github/workflows/security-tests.yml:85` (`--project demo-smart-medical-store`), and `firebase.json:34` (`"singleProjectMode": true`).
- **Workflow config preserved:** `.github/workflows/security-tests.yml` keeps manual `workflow_dispatch:`, Temurin **JDK 21** (`actions/setup-java@v4`), Node `22`, Bun `1.4.5`, global `firebase-tools@15.39.0`, and `firebase emulators:exec --project demo-smart-medical-store --only auth,firestore "bun run test:rules:ci"` (auto start/shutdown of Auth port `9099` and Firestore port `8080`).
- **DEF-01, DEF-03, DEF-04 emulator test coverage in `tests/firestore.rules.test.ts`:**
  - **DEF-01:** `DEF-01: enforces optional validated GSTIN on settings/general create and update` (lines `4582-4722`; seeded tenant docs now use canonical `ownerId` field).
  - **DEF-03:** `DEF-03: denies pharmacist read and create on paymentLedger and paymentAllocations while preserving owner, manager, and accountant access` (lines `4873-5064`; explicitly asserts `pharmacist` `getDoc`/`getDocs` and `setDoc` failures on both customer and supplier records in `paymentLedger` and `paymentAllocations`, while asserting `owner`, `manager`, and `accountant` reads and creates succeed).
  - **DEF-04:** `DEF-04: validates bounded CGST Sec. 170 rounded cash sale settlement and rejects manipulation or non-cash overpayment` (lines `4724-4871`).
- **Readiness assessment:** Static CI + emulator configuration is consistent end-to-end with zero project ID mismatch; live execution in GitHub Actions under JDK 21 (`workflow_dispatch:`) remains required before release sign-off.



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

- [ ] **GitHub Actions JDK 21 Emulator Run (`BLOCKED`):** Dispatch `.github/workflows/security-tests.yml` (`workflow_dispatch:`) on the remediated commit and confirm all steps exit `0`, including full `tests/firestore.rules.test.ts` (specifically verifying the new `DEF-01` and `DEF-04` rule tests under Auth + Firestore Emulators).
- [ ] **Store settings save (staging):** Create & update `settings/general` with omitted, blank, and valid GSTIN against staging Firebase; verify zero `permission-denied` errors and invalid GSTIN rejection.
- [ ] **Session lock & switch account (staging):** Trigger idle lock with (a) no pending recovery, (b) durable pending recovery, and (c) volatile pending recovery; verify prompt appears **inside** the lock dialog, is clickable, switches live between `EN` and `हिं`, cancels cleanly without losing pending work, and permits explicit `Sign Out Anyway` only for `warningOnly`.
- [ ] **Two-device sync drill (staging):** Sync normal and CGST Sec. 170 rounded-up cash sales on Device A -> pull into Device B -> verify zero duplicates, no echo loop, and conflict resolution UI.
- [ ] **Pharmacist queued ledger drill (staging):** Queue a `paymentLedger`/`paymentAllocations` op locally, run sync as `pharmacist` (stays `pending`), then sync as `accountant`/`owner`/`manager` (recovers cleanly).
- [ ] **Cashier composite index check (staging):** Deploy both `firestore.rules` and `firestore.indexes.json` to staging; confirm cashier inbound pull succeeds without `failed-precondition`.
- [ ] **Responsive, theme, keyboard/screen-reader & PWA QA:** 360px–1920px viewports in Light/Dark/System themes, NVDA/VoiceOver + keyboard focus traps, and Android/Desktop/iOS offline PWA reload.
- [ ] **7-role staging walkthrough:** Verify all buttons, forms, approvals, and sensitive actions for `owner`, `manager`, `pharmacist`, `cashier`, `accountant`, `staff`, and `super_admin`.

---

## 8. Staging Prerequisites & Production Go / No-Go Criteria

Production launch becomes **GO** only when **ALL** are satisfied:
1. Green GitHub Actions Temurin JDK 21 run of `.github/workflows/security-tests.yml` on the exact release commit (including `tests/firestore.rules.test.ts` covering `DEF-01`, `DEF-03`, and `DEF-04`).
2. Both `firestore.rules` and `firestore.indexes.json` deployed together to staging and verified with zero `failed-precondition` errors.
3. Manual QA checklist (§7) signed off across real desktop, Android, and iOS browsers.
4. Explicit stakeholder sign-off acknowledging `DL-1`–`DL-6` and accepted limitations `OBS-01`, `OBS-02`, `OBS-04`, and `OBS-07`.
5. Fresh `bun run audit:check` clean on release day (with remediation planned prior to `2027-03-27` advisory exception expiry).
