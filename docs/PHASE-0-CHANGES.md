# Phase 0 — Baseline Fixes, Tooling & Safety Net

This document summarizes the changes made in **Phase 0** of the approved 6-phase Smart Medical Store roadmap. No production Firebase resources were modified and nothing was deployed.

## 1. Dexie Database Migration (v10 / v11 → v12)

### Why we did NOT blindly merge `returnsDatabase.ts` into `db.ts`
- `src/database/local/db.ts` defines schema versions **1 through 10** on `SmartMedicalStoreDB`.
- `src/database/local/returnsDatabase.ts` attaches version **11** (`salesReturns`, `salesReturnItems`, `purchaseReturns`, `purchaseReturnItems`, `paymentLedger`) via side-effect import from `paymentLedgerService.ts`, `purchaseReturnService.ts`, `salesReturnService.ts`, `backupService.ts`, `supplierService.ts`, and `customerService.ts`.
- All 6 modules are imported at app startup, so existing user browsers are already on **v11** (or **v10** on older installs).

### Backward-Compatible Fix
- Added **version 12** in `src/database/local/db.ts` with the missing compound index on `batches`:
  `[tenantId+medicineId+expiryYear+expiryMonth]` (required by `src/database/local/purchaseService.ts`).
- Left `src/database/local/returnsDatabase.ts` completely intact. Because Dexie preserves omitted object stores across versions and orders version definitions numerically (`11` before `12`), both **v10 → v12** and **v11 → v12** upgrades succeed without losing any existing table or record.
- Exported `SmartMedicalDB` (with optional database name parameter) and `BATCHES_INDEXES_V12` so unit tests run against isolated `fake-indexeddb` instances.
- Verified with `tests/dbMigration.test.ts` covering fresh v12, v10 → v12, and v11 → v12 upgrades.

> **Follow-up note (Phase 2):** Keep `returnsDatabase.ts` imported before `localDb.open()` (guaranteed today via static imports in `App.tsx`). Full consolidation of v11 tables into typed `SmartMedicalDB` properties should be planned carefully once sync/schema changes are approved.

## 2. UTF-8 Mojibake Fixes
- Fixed garbled characters in:
  - `src/app/CustomersPage.tsx`: `â€”` → `—`, `Opening Balance (â‚¹)` → `Opening Balance (₹)`.
  - `src/app/SuppliersPage.tsx`: `Opening Balance (â‚¹)` → `Opening Balance (₹)`.
- Scan also noted 6 files with harmless UTF-8 BOM headers (left untouched to keep Phase 0 diffs minimal):
  - `src/database/local/customerService.ts`
  - `src/database/cloud/storeApplicationAdmin.ts`
  - `src/database/cloud/storeRegistration.ts`
  - `src/app/StoreRegistrationForm.tsx`
  - `src/app/SuperAdminDashboard.css`
  - `src/types/domain.ts`

## 3. IST-Safe Date & Formatting Utilities
- Created `src/utils/format.ts` exporting `formatLocalDateKey`, `formatIstDateKey`, `formatDateIN`, and `formatINR`.
- Replaced UTC `new Date().toISOString().slice(0, 10)` (which shifts back one day between 00:00 and 05:30 IST) in:
  - `src/app/SalesPage.tsx`
  - `src/app/PurchasesPage.tsx`
  - `src/app/BackupRestorePage.tsx`
  - `src/app/ExpensesPage.tsx` (now reuses `formatLocalDateKey`)
  - `src/database/local/salesService.ts`
  - `src/database/local/purchaseService.ts`

## 4. Linting & Automated Testing Setup
- Installed devDependencies only: `eslint`, `@eslint/js`, `typescript-eslint`, `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh`, `globals`, `vitest`, `fake-indexeddb`.
- Added `eslint.config.js` and `vitest.config.ts`.
  - React 19 Compiler strict rules (`react-hooks/set-state-in-effect`, `react-hooks/purity`) are configured as `"warn"` in Phase 0 so pre-existing pages are not refactored prematurely while `rules-of-hooks` and all JS/TS errors remain blocking.
  - Baseline lint warnings to clean up in later phases: 18 `react-hooks/set-state-in-effect`, 1 `react-hooks/purity` (`src/app/ReportsPage.tsx`), 6 `react-hooks/exhaustive-deps`, and 1 `react-refresh/only-export-components` (`src/app/AccessGate.tsx`).
- Added npm scripts in `package.json`: `lint`, `test`, `test:watch`.
- Added test suites:
  - `tests/setup.ts` (`fake-indexeddb/auto`)
  - `tests/format.test.ts` (IST boundary + INR formatting)
  - `tests/dbMigration.test.ts` (fresh v12, v10 → v12, v11 → v12)
  - `tests/services.test.ts` (`createPurchase` merge & new batch, `createSale` FEFO & insufficient stock, `adjustBatchStock` & summary, `paymentLedgerService` receipts/payments/summary)

## 5. Firebase Emulator Configuration (Local Only)
- Updated `firebase.json` with an `emulators` block:
  - Auth: `9099`
  - Firestore: `8080`
  - Hosting: `5000`
  - Emulator UI: `4000`
  - `singleProjectMode: true`
- Added strictly opt-in dev-only emulator wiring in `src/database/cloud/firebase.ts` (active **only** when `import.meta.env.DEV && import.meta.env.VITE_USE_FIREBASE_EMULATORS === "true"`).
- Documented commented optional variables in `.env.example`. No real secrets or `.env` files were created or committed.
- Note: `@firebase/rules-unit-testing` and live Firestore Emulator rule tests belong to **Phase 1**.
