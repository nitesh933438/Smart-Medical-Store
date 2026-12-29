# Smart Medical Store — Phase 5: Design, Accessibility, PWA & Performance Architecture

**Date:** 2026-12-26  
**Scope:** Phase 5 implementation (Phases 0–4 business logic, Dexie `v1`–`v15` migrations, integer-paise accounting, immutable records, Firestore rules, RBAC, and restricted-dispensing safeguards preserved unchanged).  
**Production Firebase (`smart-medical-store-33f28`):** Untouched. Zero production deployments, zero paid services.

---

## 1. Unified Design System & 3-Way Theme Architecture

- **Theme Engine (`src/utils/theme.ts`):** Centralizes `ThemePreference` (`"light" | "dark" | "system"`), persists to `localStorage("sms-auth-theme")`, reacts to `prefers-color-scheme: dark`, synchronizes `data-theme`, `data-auth-theme`, `.dark`, `colorScheme`, and `<meta name="theme-color">`, and stays synchronized with Firestore `storeSettings.theme` in `SettingsPage.tsx`.
- **Token Layer (`src/styles/global.css`):** Full semantic light and dark CSS custom properties (`--bg`, `--surface`, `--surface-elevated`, `--surface-muted`, `--soft`, `--hover`, `--text`, `--muted`, `--line`, `--accent`, `--success`, `--warning`, `--danger`, `--info`, `--purple` + soft/border tints) plus backward-compatible aliases (`--border`, `--border-color`, `--surface-soft`, `--surface-secondary`, `--surface-hover`, `--card-bg`, `--text-primary`, `--muted-text`).
- **No-Flash Startup (`src/main.tsx`):** Applies resolved theme and language synchronously before `ReactDOM.createRoot(...).render(...)`.
- **All Surfaces Covered (Remediation Pass):** Converted `SuperAdminDashboard.css`, `DashboardOverview.css`, `AuditLogsPage.css`, `CustomersPage.css`, `ExpensesPage.css`, `InventoryPage.css`, `MedicinesPage.css`, `PurchasesPage.css`, `ReportsPage.css`, `ReturnsLedgerPage.css`, `SettingsPage.css`, `StaffPage.css`, `SuppliersPage.css`, and `SyncStatusPanel.css` from hardcoded light-only surfaces/tints to semantic CSS variables. **Intentionally preserved white surfaces:** `GstInvoiceModal.css` (invoice print parity) and `.cp-barcode-box` in `CompliancePage.css` (optical barcode scanning).

## 2. Responsive Shell, Navigation & Account UX

- **Sign-Out Moved Out of Fixed Overlay:** Replaced the overlapping bottom-right fixed `.auth-logout` button with a clean sidebar footer Sign Out action powered by `AuthActionsContext` (`AuthGate.tsx`), preserving `hasBlockingPendingRecoveryForSignOut` and shared-terminal warnings verbatim.
- **Eliminated Dead Affordances:** Footer Settings icon navigates to `Settings`; `.help-card-btn` opens an accessible Help & Shortcuts dialog with keyboard/offline/backup guidance + PWA install button; removed inert `<ChevronDown />` on `.store-switch`; replaced decorative static status dot with real online/offline badge.
- **Header Controls:** Live `Online`/`Offline` badge, `SyncStatusButton` (non-modal popover; restores trigger focus on Escape/close without trapping background), compact `EN`/`हिं` language switcher, 3-way `Light`/`Dark`/`System` theme menu (`role="menu"` / `menuitemradio`), and mobile drawer toggle (`aria-expanded`, `matchMedia("(max-width: 760px)")`, closed mobile `<aside>` marked `inert` + `aria-hidden="true"`, open mobile drawer traps focus via `useAccessibleDialog`, Escape closes, focus returns to toggle; desktop sidebar untouched).
- **Responsive Breakpoints:** Desktop (`1440px`), Tablet (`<=1050px`), Mobile (`<=760px` & `<=430px`) with `>= 44px` mobile menu/nav tap targets, scrollable table containers, and non-colliding banners.

## 3. Accessibility (WCAG AA & Keyboard Semantics)

- High-contrast global `:focus-visible` outline (`--focus-ring`) and `@media (prefers-reduced-motion: reduce)` handling across the entire app.
- Skip-to-main-content link (`<a href="#main-content" class="skip-link">`) targeting `<main id="main-content" tabIndex={-1}>`.
- Landmarks & nav semantics: labeled `<aside>` (including `SuperAdminDashboard.tsx`), `<nav>`, breadcrumbs, `aria-current="page"`, live status regions (`role="status"` / `role="alert"`).
- Reusable `useAccessibleDialog` hook (`src/app/useAccessibleDialog.ts`) providing:
  - Escape dismissal (respecting `disabled`, e.g., `saving`/`busy` and `SalesPage` `activeRecovery` lock),
  - Live `Tab`/`Shift+Tab` focus trap over dynamically rendered focusable descendants,
  - Refcounted ancestor-chain `inert` + `aria-hidden="true"` background isolation and modal stack coordination (no nested trap collisions),
  - Ref-stabilized callbacks so re-renders while typing never steal focus,
  - Initial focus entry and focus restoration.
- All **24 modal dialogs** across `AccountingPage.tsx` (6), `ReconciliationPage.tsx` (4), `InventoryPage.tsx` (4), `SalesPage.tsx` (2 — `activeRecovery` lock preserved), `PurchasesPage.tsx` (2), `MedicinesPage.tsx` (1), `ExpensesPage.tsx` (1), `CustomersPage.tsx` (1), `SuppliersPage.tsx` (1), `GstInvoiceModal.tsx` (1), `PWAInstallButton.tsx` (1), and `AuthenticatedWorkspace.tsx` (Help dialog + mobile drawer) declare `role="dialog"`, `aria-modal="true"`, accessible names (`aria-labelledby` or `aria-label`), and wire `useAccessibleDialog`. `SyncStatusPanel.tsx` remains intentionally non-modal and restores trigger focus on Escape/close.
- Remaining low-priority enhancement (not blocking QA): systematic `aria-invalid`/`aria-describedby` and `<th scope="col">` annotations across legacy module forms/tables, and replacing `window.confirm` in legacy delete/approve prompts.
- Shared accessible state primitives (`src/app/StateFeedback.tsx`): `LoadingState`, `EmptyState`, `StatusBanner`, `PermissionDeniedCard`.

## 4. Bilingual Support (`en` / `hi`)

- Extended `src/utils/i18n.ts` with `AppLang`, `t`, `tNav`, `tRole`, `readAppLang`, `saveAppLang`, `applyLangToDocument`, and `APP_LANG_CHANGE_EVENT` while keeping `ComplianceLang`, `tCompliance`, `readComplianceLang`, and `saveComplianceLang` 100% backward compatible.
- Synchronized across the topbar `EN`/`हिं` toggle, `SettingsPage.tsx`, and `CompliancePage.tsx`.

## 5. Shell-Only PWA Architecture & Offline Safety

- **Icons (`public/`):** Generated crisp anti-aliased PNGs locally (no paid APIs):
  - `pwa-192x192.png` (`192×192`, `purpose: "any"`)
  - `pwa-512x512.png` (`512×512`, `purpose: "any"`)
  - `pwa-maskable-512x512.png` (`512×512` opaque `#10243b`, safe-zone padded ~15%, `purpose: "maskable"`)
  - `apple-touch-icon.png` (`180×180` opaque `#10243b`)
  - `icon.svg` (favicon)
- **Removed Superseded Manual Files:** Deleted `public/sw.js` and `public/manifest.json`; `vite-plugin-pwa` generates `dist/manifest.webmanifest` and `dist/sw.js` with `registerType: "autoUpdate"` and `devOptions.enabled: true`.
- **Fail-Closed Caching Security Policy:**
  - Workbox precaches only app-shell static assets (`**/*.{js,css,html,ico,png,svg,woff2}`).
  - Removed overlapping `includeAssets` and set `includeManifestIcons: false` in `vite.config.ts`, producing **79 unique precache entries (0 duplicates)** in `dist/sw.js` (`3005.83 KiB`).
  - Firebase Auth, Firestore, and all sensitive endpoints (`firestore.googleapis.com`, `identitytoolkit.googleapis.com`, `securetoken.googleapis.com`, `firebase.googleapis.com`, `firebaseinstallations.googleapis.com`, `*.firebaseio.com`) are explicitly set to **`NetworkOnly`**.
  - Customer records, prescriptions, restricted registers, and financial documents are **never** runtime-cached by the service worker.
  - `OfflineBanner` clearly informs users that local work stays available while Schedule `H`/`H1`/`X`/Rx dispensing remains **fail-closed offline**.
- **In-App Install UX:** `usePWAInstall.ts` + `PWAInstallButton.tsx` (native `beforeinstallprompt` + iOS Safari "Share → Add to Home Screen" dialog) surfaced in the sidebar, Help dialog, and `SettingsPage`.

## 6. Performance & Code Splitting

- Converted `AuthenticatedWorkspace`, `SuperAdminDashboard`, and all 19 workspace modules (`src/app/App.tsx` + `src/app/AuthenticatedWorkspace.tsx`) to `React.lazy` + `<Suspense fallback={<LoadingState />}>` wrapped inside `ModuleErrorBoundary` for graceful offline/post-update chunk-failure recovery, keeping the initial `index` chunk at `298.66 kB` (`66.54 kB` gzip) with zero `>500 kB` chunk warnings.
- Added Rollup `manualChunks` (`vendor-react`, `vendor-firebase-app`, `vendor-firebase-auth`, `vendor-firebase-firestore`, `vendor-dexie`, `vendor-icons`) in `vite.config.ts`.

---

## 7. Preserved Phase 4 Audit Limitations (`DL-1`–`DL-6`) & Operational Boundaries

> **Transparency note:** The repository's committed Phase 4 markdown files did not carry literal `DL-1`–`DL-6` prefixes prior to Phase 5; each distinct limitation documented across Phase 4 docs/reports is preserved individually below without merging, renaming, or removing any item. If an external audit sheet assigns different wording to `DL-1`–`DL-6`, reconcile verbatim against that sheet before final sign-off.

### Documented Limitations (`DL-1`–`DL-6`)
- **`DL-1` — Offline Cashier Accounting Sync Deferral:** Because `cashier` roles cannot write directly to cloud `journalEntries`, offline operational journal entries created on a cashier terminal remain stored locally (`canRoleSyncOperation` filters them from upload) until an `owner`, `manager`, or `accountant` signs in to sync or runs `backfillAccountingLedger`.
- **`DL-2` — Inventory Batch Cost Basis Assumption:** `SYSTEM_ACCOUNT_CODES.INVENTORY` (`1200`) reconciles directly with Batch Stock Valuation when batch `purchasePaise` reflects tax-exclusive cost (`gstInclusive: false`); tax-inclusive batch `purchasePaise` surfaces a drift warning in `verifyLedgerIntegrity`.
- **`DL-3` — Client-Side Architecture / Statutory Audit Boundary:** No paid backend/Cloud Functions were added. Trial Balance, Financial Statements, and GST summaries support internal store reconciliation and do not replace external Chartered Accountant audits or statutory GSTN portal filings (GSTR-2B / GSTR-3B / GSTR-9).
- **`DL-4` — No Production Deployment Performed:** Production Firebase project (`smart-medical-store-33f28`) remains untouched; no production hosting or rules deployment has been executed.
- **`DL-5` — Historical `FINAL-REVIEW.md` Phase 0/1 Sync Snapshot:** `FINAL-REVIEW.md` preserves an earlier review stating the sync worker was disabled; that snapshot is historical and superseded by the Phase 2–4 `syncEngine.ts` + `syncScheduler.ts` implementation.
- **`DL-6` — Local Container Java Absence (CI Verification Complete):** The AI Studio Linux container does not include Java for running `npm run test:rules` locally. **GitHub Actions with JDK 21 verified 16/16 Firestore Emulator rules tests PASS** (`.github/workflows/security-tests.yml`), so this is **not** an outstanding verification blocker.

### Separate Operational Boundaries
- **Bun Package Manager Mandate:** Use `bun` and `bun.lock` exclusively; never commit `package-lock.json`.
- **Restricted Dispensing Connectivity:** Schedule `H`/`H1`/`X` and prescription-restricted dispensing remains strictly online-only (fail-closed offline).
- **Backup Integrity Responsibility:** Browser IndexedDB clearing without a SHA-256 verified Backup v5 export results in permanent local data loss for unsynced items.
- **Role Isolation:** `super_admin` remains strictly isolated from tenant financial, prescription, and customer records.
