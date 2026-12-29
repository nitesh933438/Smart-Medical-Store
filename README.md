# Smart Medical Store

An offline-first, multi-tenant pharmacy management SaaS built with React 19, TypeScript, Vite 6, Dexie (IndexedDB `v16`), Firebase Authentication/Firestore, and a shell-only PWA service worker (`vite-plugin-pwa`).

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
- Phase 6–12 Remediation: Role-scoped inbound multi-device cloud sync (`inboundSync.ts`) with conflict review UI, shared-device idle auto-lock & pre-switch pending-work checker, machine-readable RBAC matrix, expanded EN/HI dictionaries, and policy-enforced `bun run audit:check` gate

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
bun run audit:check
```

### Local Firebase Emulator Suite (optional)

`firebase.json` configures local emulators (Auth `9099`, Firestore `8080`, Hosting `5000`, Emulator UI `4000`) and does **not** touch production Firebase. `.github/workflows/security-tests.yml` runs automatically on pushes and pull requests to `main`, `master`, and `release/**` (as well as `workflow_dispatch`) using Temurin JDK 21 and `bun run audit:check`, typecheck, ESLint, unit tests, build, and `bun run test:rules:ci`. Run the workflow on GitHub Actions to confirm a fresh emulator pass whenever Java/JDK 21 is unavailable locally.

```bash
bun run test:rules
```

## Firebase CLI safety

The Firebase CLI default project is configured as the demo emulator project. Production Firebase must not be deployed until the complete release gate is approved. Do not run unqualified `firebase deploy` commands.

## Architecture & PWA safety

- **Offline-first IndexedDB + Bidirectional Cloud Sync:** Operational records are stored locally in Dexie `v16` (`syncCheckpoints`, `syncConflicts` added in v16). Outbound writes use `syncEngine.ts` with idempotency, backoff, and `canRoleSyncOperation`. Inbound multi-device pulls use `inboundSync.ts` with bounded pagination, role/tenant scoping (matching `firestore.rules` including cashier customer-only ledger queries), echo prevention (never re-enqueuing pulled records), immutable create-once checks, and explicit conflict review instead of silent last-write-wins on stock quantities, journals, reconciliations, or locally pending edits.
- **Shared-Device Security:** Configurable idle auto-lock (`SessionLockScreen`) hides store screens after inactivity, persists non-secret lock metadata (`locked`, `userId`, `tenantId`, `role`, `lockedAt`) across page reloads and tabs, detects offline connectivity cleanly while keeping Firebase re-authentication fail-closed, and clears lock state on unlock, account switch, or sign-out without deleting unsynced IndexedDB work or restricted recovery records. `AuthGate` / `AccessGate` / `AuthenticatedWorkspace` key cleanly by user, tenant, and role, stopping the sync scheduler on lock/sign-out. Settings provides a live pending-work check before switching devices or clearing storage.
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

- Full Hindi/English (`EN`/`हिं`) localization is implemented across shell, gates, modules, compliance, and error boundaries, verified by parity and error-localization tests.
- Live Firestore Emulator rules tests (`tests/firestore.rules.test.ts`) must be verified on GitHub Actions under JDK 21 (local container lacks Java/JDK 21).
- Real browser/device manual QA (360px–1920px, screen readers, Android Chrome / iOS Safari PWA install, multi-tab & real two-device sync) has not been executed yet.

## Audit and release plan

- `docs/PHASE-6-12-RELEASE-AUDIT.md` — Phase 6–12 implementation record, verification matrix, advisory policy, and honest release status.
- `docs/COMPREHENSIVE-SYSTEM-AUDIT.md` — prior source-level module, role, device, sync, localization, data-safety and CI audit.
- `docs/RELEASE-REMEDIATION-PLAN.md` — prioritized acceptance criteria for remaining release work.

## Data safety

- Do not clear browser IndexedDB data unless a SHA-256 verified backup exists.
- Export a backup before changing devices or testing restore.
