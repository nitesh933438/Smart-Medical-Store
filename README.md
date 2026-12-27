# Smart Medical Store

An offline-first, multi-tenant pharmacy management SaaS built with React 19, TypeScript, Vite 6, Dexie (IndexedDB `v15`), Firebase Authentication/Firestore, and a shell-only PWA service worker (`vite-plugin-pwa`).

## Included modules

- Store registration, email verification, and Super Admin approval workflow
- Email/password, Google sign-in, and password reset
- Store overview dashboard with live connection/sync health
- Medicines catalog and inventory batches (FEFO, expiry, quarantine/recall alerts)
- Sales (POS + online-authorized Schedule H/H1/X/Rx dispensing with durable recovery) & Purchases
- Sales returns, purchase returns, customer receipts, supplier payments, and payment ledger
- Double-entry accounting (29-account Indian pharmacy COA, immutable posted journals, reversals)
- 20 financial & operational reports + ledger integrity verifier
- Cash & bank reconciliation with period closing locks and append-only audit trail
- Compliance Center (drug licences, prescriptions, Rule 65 register, GST reports, notes, barcode lookup)
- Staff invitations, role-based access control (`owner`, `manager`, `pharmacist`, `cashier`, `accountant`, `staff`, isolated `super_admin`), and audit logs
- SHA-256 verified Backup & Restore v5 (27 Dexie stores + paginated cloud snapshot)
- Phase 5: Unified Light/Dark/System themes, Hindi/English (`EN`/`हिं`) shell & compliance support, WCAG AA accessibility, lazy route splitting, and safe installable PWA shell

## Package manager & local setup (Bun)

This repository uses **Bun** and `bun.lock` exclusively (do **not** commit `package-lock.json`).

```bash
bun install --frozen-lockfile
cp .env.example .env.local
```

Configure the Firebase web-app values in `.env.local` (never commit `.env` or `.env.local`):

```dotenv
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_APP_ID=
```

Start the dev server:

```bash
bun run dev
```

## Verification commands

```bash
bun run typecheck
bun run lint
bun run test
bun run build
bun audit
```

### Local Firebase Emulator Suite (optional)

`firebase.json` configures local emulators (Auth `9099`, Firestore `8080`, Hosting `5000`, Emulator UI `4000`) and does **not** touch production Firebase. A previous GitHub Actions run reported **16/16** Firestore Emulator rules tests passing with JDK 21. However, the current workflow has a blocking `bun audit` step that exits `1` with the three advisories documented in the Phase 5 report, so a fresh workflow run may stop before reaching the emulator step. Resolve the advisory policy and rerun the full workflow before treating CI as green.

```bash
bun run test:rules
```

## Firebase CLI safety

The Firebase CLI default project is configured as the demo emulator project. Production Firebase must not be deployed until the complete release gate is approved. Do not run unqualified `firebase deploy` commands.

## Architecture & PWA safety

- **Offline-first IndexedDB + outbound Cloud Sync:** Operational records are stored locally in Dexie `v15` and queued for idempotent local-to-cloud writes via `syncEngine.ts` and `syncScheduler.ts` with backoff and role-scoped authorization (`canRoleSyncOperation`). **Cloud-to-local pull/live reconciliation across devices is not implemented yet**; do not assume changes made on one device automatically appear in another device.
- **Restricted Dispensing Safety:** Schedule `H`/`H1`/`X` and prescription-restricted dispensing requires an active online connection and commits atomically with `SmartMedicalRecoveryDB` recovery safeguards. It remains **fail-closed offline**.
- **Shell-Only PWA Service Worker:** `vite-plugin-pwa` (Workbox) precaches only the app shell and static assets. Firebase Auth, Firestore, and all sensitive business/patient/financial API requests are explicitly configured as **`NetworkOnly`** and are **never** runtime-cached.

## Preserved Phase 4 audit limitations & operational boundaries

See `docs/PHASE-5-DESIGN-A11Y-PWA.md` and `docs/PHASE-4-COMPLIANCE-REPORT.md` for the full list of preserved Phase 4 limitations (`DL-1`–`DL-6`) and operational boundaries, including:
- Offline `cashier` accounting JEs remain local until an `owner`, `manager`, or `accountant` signs in to sync or runs `backfillAccountingLedger`.
- Inventory `1200` GL reconciles directly with tax-exclusive batch cost; tax-inclusive batch `purchasePaise` surfaces a drift warning in `verifyLedgerIntegrity`.
- Financial reports and GST summaries support internal reconciliation and do not replace external CA audit or statutory GSTN filings.
- Historical `FINAL-REVIEW.md` preserves the original Phase 0/1 review snapshot (its old "sync disabled" note is superseded by Phase 2–4).
- No production deployment has been performed (`smart-medical-store-33f28` remains untouched).

## Current release limitations

- Hindi/English support is partial: shell and Compliance are translated, but not every module label, validation message, dialog, report or Super Admin string has complete Hindi coverage.
- Shared-device logout, tenant switching and persistent local-data retention need a dedicated security/UX policy and runtime verification. Do not clear IndexedDB blindly because unsynced transactions and restricted-dispensing recovery data may be present.
- The current source audit has not completed real browser/device QA or end-to-end testing of every button/form. See `docs/COMPREHENSIVE-SYSTEM-AUDIT.md` and `docs/RELEASE-REMEDIATION-PLAN.md`.

## Audit and release plan

- `docs/COMPREHENSIVE-SYSTEM-AUDIT.md` — source-level module, role, device, sync, localization, data-safety and CI audit.
- `docs/RELEASE-REMEDIATION-PLAN.md` — prioritized acceptance criteria for remaining release work.

## Data safety

- Do not clear browser IndexedDB data unless a SHA-256 verified backup exists.
- Export a backup before changing devices or testing restore.
