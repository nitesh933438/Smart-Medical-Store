# Smart Medical Store

**Offline-first, multi-tenant pharmacy management SaaS** built for independent Indian pharmacies — uniting point-of-sale billing, batch-level FEFO inventory, Schedule H/H1/X compliance, double-entry accounting, bidirectional cloud sync, and an installable cross-device PWA.

---

## Table of Contents

- [Core Capabilities](#core-capabilities)
- [Roles & Access Control](#roles--access-control)
- [Tech Stack](#tech-stack)
- [Architecture & Safety Highlights](#architecture--safety-highlights)
- [Quick Start (Bun)](#quick-start-bun)
- [Environment Configuration](#environment-configuration)
- [Scripts & Verification](#scripts--verification)
- [Firebase Emulator & CI Safety](#firebase-emulator--ci-safety)
- [Data Safety & Backup Guidance](#data-safety--backup-guidance)
- [Documentation Index](#documentation-index)
- [Operational Boundaries & Release Status](#operational-boundaries--release-status)

---

## Core Capabilities

| Area | Highlights |
| --- | --- |
| **Access & Onboarding** | Store registration, email verification, Super Admin approval workflow, Email/Password & Google sign-in, password reset, and isolated multi-tenant store workspaces. |
| **Dashboard & Workspace** | Overview dashboard with adaptive bento KPI cards, quick actions, live connectivity & sync status panel, pinned-utility scrollable sidebar, collapsible desktop drawer, tablet/mobile navigation, header custom profile photo upload, and role-aware workspace footer (`AppFooter`) with Privacy & Terms dialogs. |
| **Catalog & Inventory** | Medicines master, HSN/GST metadata, batch tracking with **FEFO** selection, expiry warnings, quarantine/recall alerts, and barcode lookup support. |
| **Billing & Returns** | Fast POS sales (thermal & A4 PDF/HTML invoices with custom logo, signature & footer note), purchases with GST supply-type detection, sales returns, purchase returns, customer receipts, supplier payments, and payment ledger. |
| **Double-Entry Accounting** | 29-account Indian pharmacy Chart of Accounts, automated journal posting across operational workflows, immutable posted journals with safe reversals, and ledger integrity verifier (`verifyLedgerIntegrity`). |
| **Reports & Reconciliation** | 20 financial & operational reports, cash & bank reconciliation, period closing locks, and append-only audit trail. |
| **Pharmacy Compliance** | Drug licences, prescription records, Rule 65 register, GST summaries, credit/debit notes, and **online-authorized** Schedule `H`/`H1`/`X` dispensing. |
| **Backup & Restore (v5)** | SHA-256 tamper-verified backup covering **27 Dexie stores** plus paginated cloud snapshot export/restore safeguards. |
| **Theme, Language & PWA** | Unified **Light / Dark / System** themes, full **English / Hindi (`EN` / `हिं`)** bilingual interface, safe-area responsive design (`320px` phones to `1440px+` desktops), reduced-motion animations, keyboard accessibility, lazy route splitting, and installable shell-only PWA across Android, iOS/iPadOS, Windows, and macOS. |

---

## Roles & Access Control

Access is enforced across both the UI (`permissions.ts`) and Firestore security rules (`firestore.rules`):

| Role | Scope |
| --- | --- |
| `owner` | Full store control, settings, staff invitations, compliance, accounting, backup & restore, sync resolution. |
| `manager` | Day-to-day operations, purchases, inventory, sales, compliance, reports, and ledger oversight. |
| `pharmacist` | Medicines, batches, prescriptions, Rule 65 & restricted dispensing workflows, and billing support. |
| `cashier` | Point-of-sale billing, customer receipts, and cashier-scoped customer ledger operations. |
| `accountant` | Double-entry journals, bank reconciliation, GST & financial reports, and ledger verification. |
| `staff` | Limited operational access scoped strictly by the RBAC matrix. |
| `super_admin` | Isolated platform administration console for store onboarding/approval (separate from tenant operational records). |

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Frontend** | React `19`, TypeScript `~5.7`, Vite `6`, Lucide React |
| **Local Database** | Dexie `4` (IndexedDB `v16`, offline-first storage + sync queues, checkpoints & conflict tracking) |
| **Cloud & Auth** | Firebase `11` (Authentication & Cloud Firestore) |
| **Documents & Export** | jsPDF `4` (A4 & thermal pharmacy invoices) |
| **PWA & Offline Shell** | `vite-plugin-pwa` `2` (Workbox shell-only precaching) |
| **Testing & Quality** | Vitest `5`, `fake-indexeddb`, `@firebase/rules-unit-testing`, ESLint `10`, TypeScript strict checks |
| **Package Manager** | Bun (`bun.lock` only) |

---

## Architecture & Safety Highlights

- **Offline-First Storage & Bidirectional Cloud Sync**
  - Operational records persist locally in Dexie `v16` (`syncCheckpoints`, `syncConflicts`).
  - Outbound writes flow through `syncEngine.ts` with idempotency keys, retry backoff, and `canRoleSyncOperation` role checks.
  - Inbound multi-device pulls use `inboundSync.ts` with bounded pagination, role/tenant scoping aligned with `firestore.rules`, echo prevention (pulled records are never re-enqueued), create-once immutability checks, and an explicit **conflict review UI** rather than silent last-write-wins overwrites.
- **Restricted Dispensing Fail-Closed Safety**
  - Schedule `H`/`H1`/`X` and prescription-restricted sales require an active online connection and commit atomically with `SmartMedicalRecoveryDB` durable recovery safeguards. They remain **fail-closed offline**.
- **Shared-Device Idle Auto-Lock**
  - Configurable inactivity lock (`SessionLockScreen`) hides workspace content while preserving non-secret lock metadata across reloads and tabs, keeps Firebase re-authentication fail-closed, stops the sync scheduler while locked/signed out, and never discards unsynced IndexedDB work or pending recovery records.
  - Settings includes a live pending-work check before switching devices or clearing storage.
- **Shell-Only PWA Service Worker**
  - Workbox precaches only the app shell and static assets. Firebase Auth, Firestore, and all sensitive business, patient, and financial API traffic are explicitly **`NetworkOnly`** and never runtime-cached.
  - Install prompts work natively on supported browsers, with built-in device-aware setup guides for **Android**, **iPhone/iPad (Safari)**, and **Desktop** inside Settings and Help & Shortcuts.

---

## Quick Start (Bun)

This repository uses **Bun** and `bun.lock` exclusively (do **not** commit `package-lock.json`).

```bash
# 1. Install dependencies from lockfile
bun install --frozen-lockfile

# 2. Create local environment file
cp .env.example .env.local

# 3. Start the development server (port 3000)
bun run dev
```

---

## Environment Configuration

Fill in your Firebase web-app credentials inside `.env.local` (never commit `.env` or `.env.local`):

```dotenv
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_APP_ID=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=

# Optional: local Firebase Emulator Suite (dev mode only)
# VITE_USE_FIREBASE_EMULATORS=false
# VITE_FIREBASE_EMULATOR_HOST=127.0.0.1
# VITE_FIREBASE_AUTH_EMULATOR_PORT=9099
# VITE_FIREBASE_FIRESTORE_EMULATOR_PORT=8080
```

---

## Scripts & Verification

| Command | Purpose |
| --- | --- |
| `bun run dev` | Start Vite dev server on `0.0.0.0:3000` |
| `bun run typecheck` | Run TypeScript project type checking (`tsc -b --pretty`) |
| `bun run lint` | Run ESLint across the repository |
| `bun run test` | Run Vitest unit & integration test suite |
| `bun run test:watch` | Run Vitest in interactive watch mode |
| `bun run build` | Typecheck and produce production bundle in `dist/` |
| `bun run preview` | Preview the built production bundle locally |
| `bun run audit:check` | Enforce dependency advisory policy (`scripts/check-bun-audit.ts`) |
| `bun run test:rules` | Run Firestore & Auth rules tests against local emulators (requires Java/JDK 21+) |
| `bun run test:rules:ci` | CI runner for `tests/firestore.rules.test.ts` |

Run the standard local verification gate:

```bash
bun run typecheck && bun run lint && bun run test && bun run build && bun run audit:check
```

---

## Firebase Emulator & CI Safety

- `firebase.json` configures local emulators (Auth `9099`, Firestore `8080`, Hosting `5000`, Emulator UI `4000`) and targets the demo project (`demo-smart-medical-store`) so production Firebase is untouched.
- `.github/workflows/security-tests.yml` runs on pushes/PRs to `main`, `master`, and `release/**` (plus `workflow_dispatch`) using Temurin JDK 21 for audit checks, typecheck, ESLint, unit tests, build, and `bun run test:rules:ci`.
- **Deployment safety:** Do not run unqualified `firebase deploy` commands until the full release gate is approved.

---

## Data Safety & Backup Guidance

- **Never clear browser IndexedDB data** unless a SHA-256 verified Backup v5 file has been exported and stored safely.
- **Export a fresh backup** before switching devices, updating browsers, or testing restore operations.
- Store branding metadata (name, owner, phone, email, GSTIN, address) syncs to the cloud; uploaded logos, signatures, profile avatar overrides, and custom bill footer notes remain stored locally on the device and are embedded into offline PDF/HTML bills.

---

## Documentation Index

- [`docs/PHASE-6-12-RELEASE-AUDIT.md`](docs/PHASE-6-12-RELEASE-AUDIT.md) — Phase 6–12 implementation record, verification matrix, advisory policy, and release status.
- [`docs/COMPREHENSIVE-SYSTEM-AUDIT.md`](docs/COMPREHENSIVE-SYSTEM-AUDIT.md) — Source-level module, role, device, sync, localization, data-safety, and CI audit.
- [`docs/RELEASE-REMEDIATION-PLAN.md`](docs/RELEASE-REMEDIATION-PLAN.md) — Prioritized acceptance criteria for remaining release work.
- [`docs/PHASE-5-DESIGN-A11Y-PWA.md`](docs/PHASE-5-DESIGN-A11Y-PWA.md) — Theme system, accessibility, localization, and shell-only PWA architecture.
- [`docs/PHASE-4-ACCOUNTING-MODEL.md`](docs/PHASE-4-ACCOUNTING-MODEL.md) & [`docs/PHASE-4-BACKUP-RESTORE.md`](docs/PHASE-4-BACKUP-RESTORE.md) — Double-entry COA and Backup v5 design.
- [`docs/PHASE-4-COMPLIANCE-REPORT.md`](docs/PHASE-4-COMPLIANCE-REPORT.md) — Preserved compliance audit notes and operational boundaries (`DL-1`–`DL-6`).

---

## Operational Boundaries & Release Status

- Offline `cashier` accounting journals stay local until an `owner`, `manager`, or `accountant` signs in to sync or runs `backfillAccountingLedger`.
- Inventory `1200` GL reconciles directly with tax-exclusive batch cost; tax-inclusive batch `purchasePaise` raises a drift warning in `verifyLedgerIntegrity`.
- Financial reports and GST summaries assist internal reconciliation and do not replace external CA audits or statutory GSTN filings.
- Live Firestore Emulator rules tests (`tests/firestore.rules.test.ts`) require JDK 21+ (verified via GitHub Actions when Java is absent locally).
- Final manual cross-device QA (360px–1920px viewports, screen readers, Android Chrome / iOS Safari PWA install, and real multi-device sync) should be completed on physical hardware before production rollout.
- No production deployment has been performed (`smart-medical-store-33f28` remains untouched).
