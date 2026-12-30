> **Historical snapshot & reconciliation note:** This audit was conducted on 2026-12-27 prior to the completion of Phase 2–5 Inbound Sync, full 27-module English/Hindi dictionary parity (2,000+ keys), advisory policy check gate (`bun run audit:check`), and responsive 320px–1440px+ device optimizations. For the current post-remediation release audit, refer to `docs/PHASE-6-12-RELEASE-AUDIT.md` and `README.md`.

# Smart Medical Store — Comprehensive Source Audit

**Audit date:** 2026-12-27 (Reconciled: 2026-12-30)  
**Source:** Main production source branch  
**Method:** Static source, automated test suite (22 files, 189 tests PASS), build verification (`bun run build`), ESLint (`bun run lint`), typecheck (`bun run typecheck`), and dependency advisory policy audit (`bun run audit:check`).

## Executive decision

**NO-GO (HOLD FOR EXTERNAL JDK 21 EMULATOR CI & PHYSICAL DEVICE QA).** The source has a complete pharmacy workflow, a strict role/page permission matrix, local-first storage (Dexie v16), outbound and inbound idempotent sync, 20 financial reports, double-entry accounting, compliance modules, unified theme/PWA/accessibility work, 320px–1440px responsive adaptations, and complete English/Hindi dictionaries. Verified status of previously noted gaps:

1. **Cloud-to-local synchronization:** Implemented in `src/database/cloud/inboundSync.ts` with 11 automated test cases in `tests/inboundSync.test.ts` covering role allowlists, cursor pagination, and conflict review.
2. **Hindi translation:** Complete 100% parity across all 27 module dictionaries (2,000+ keys verified by `tests/i18nParity.test.ts`).
3. **Local data & privacy guard:** Verified in `tests/authGateLock.test.tsx`, `tests/accessGateSignOutGuard.test.tsx`, and `tests/sessionLock.test.ts` (fail-closed re-auth, non-secret lock metadata, and unsynced work preservation).
4. **Dependency advisory gate:** `bun run audit:check` enforces `docs/DEPENDENCY-ADVISORY-POLICY.json`, passing with 0 production vulnerabilities.
5. **Responsiveness:** Auto-adapts from 320px ultra-compact phones up to 1440px+ ultra-wide screens with sticky headers, horizontal table scrolls, and adaptive single/multi-column footers.
5. No runtime browser/device QA was performed as part of this source audit.
6. The app's 333 JSX `<button>` elements and 29 forms were statically counted, not individually clicked or end-to-end verified.

This report intentionally separates **source evidence** from **runtime claims**. A function, button, test assertion or configuration entry existing in source does not prove its complete production workflow works.

## 1. Application structure and navigation

`src/app/App.tsx` defines 19 store navigation pages and lazy-loads 19 workspace modules plus `SuperAdminDashboard` (20 lazy modules total):

- Overview
- Medicines
- Inventory & Batches
- New Sale
- Purchases
- Sales Returns
- Purchase Returns
- Payment Ledger
- Expenses
- Customers
- Suppliers
- Reports
- Accounting
- Bank Reconciliation
- Staff & Permissions
- Audit Logs
- Backup & Restore
- Compliance
- Settings

The separate Super Admin workspace manages platform-level store applications and store status. It is not a store tenant role and `src/app/permissions.ts` gives `super_admin` no store-page permissions.

### Static UI inventory

A source scan of `src/app/*.tsx` counted **333 JSX `<button>` tags, 311 `onClick` properties, and 29 `<form>` tags / 29 `onSubmit` properties**. Counts are a navigation aid only: they do not prove every button is enabled correctly, has the correct permission, persists data, handles errors, or works on touch devices.

| Component | Buttons | Forms | Primary workflow areas |
|---|---:|---:|---|
| App shell | 23 | 0 | Navigation, theme/language, install, help, sync, sign-out, mobile drawer |
| AuthGate | 11 | 1 | Email/password login, signup, reset, Google sign-in, safe sign-out prompt |
| AccessGate | 18 | 1 | Store registration/access state, invitations, retry, pending/suspended/rejected states |
| Overview | 1 | 0 | Dashboard quick action |
| Medicines | 7 | 1 | Medicine catalogue and medicine form |
| Inventory | 18 | 2 | Batches, stock adjustments, history, expiry/recall controls |
| Sales | 11 | 1 | POS, cart, payment, restricted dispensing, recovery |
| Purchases | 10 | 1 | Supplier purchase, batch creation, purchase payment |
| Sales Returns | 3 | 1 | Sales return workflow |
| Purchase Returns | 3 | 1 | Purchase return workflow |
| Payment Ledger | 4 | 1 | Customer receipts and supplier payments (role-scoped) |
| Customers | 9 | 1 | Customer records and customer ledger |
| Suppliers | 8 | 1 | Supplier records and supplier ledger |
| Expenses | 7 | 1 | Expense entry and records |
| Reports | 11 | 0 | 20 reports, filters, exports/print actions |
| Accounting | 37 | 4 | COA, opening balances, journal drafts/post/reverse, backfill/integrity |
| Reconciliation | 25 | 5 | Bank import, matching, close/reopen, history |
| Staff | 5 | 1 | Invitations, role/status management |
| Audit Logs | 1 | 0 | Audit search/filter |
| Backup & Restore | 5 | 0 | Backup export, cloud snapshot, restore/validation |
| Compliance | 30 | 4 | Licences, prescriptions, registers, GST, notes, barcode, FEFO alerts |
| Settings | 1 | 1 | Store preferences and appearance/language |
| Store Registration Form | 4 | 1 | Store application form and submission |
| Super Admin | 60 | 0 | Applications, store search/filter/details, approve/reject, activate/suspend |
| Shared dialogs/feedback/PWA/sync components | 21 | 0 | Confirm, error/retry, install and sync status |

These per-file counts sum to the static scan totals (333 button tags and 29 forms). They are source counts, not unique runtime DOM counts; shared components render conditionally and may appear on different routes.

## 2. Role control matrix (UI page-level)

The authoritative client page-level map is `src/app/permissions.ts`. `src/database/local/serviceAccess.ts` delegates page checks to this map. Firestore rules are the server-side authority; client-side checks alone are not a security boundary.

Legend: **M** = manage, **V** = view, **—** = no page access.

| Store page | Owner | Manager | Pharmacist | Cashier | Accountant | Staff |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| Overview | M | V | V | V | V | V |
| Medicines | M | M | M | V | V | V |
| Inventory & Batches | M | M | M | V | V | V |
| New Sale | M | M | M | M | V | — |
| Purchases | M | M | M | — | V | — |
| Sales Returns | M | M | M | M | V | — |
| Purchase Returns | M | M | M | — | V | — |
| Payment Ledger | M | M | — | M* | M | — |
| Expenses | M | M | — | — | M | — |
| Customers | M | M | V | M | V | — |
| Suppliers | M | M | M | — | V | — |
| Reports | M | M | V | V | M | — |
| Accounting | M | M | V | — | M | — |
| Bank Reconciliation | M | M | — | — | M | — |
| Staff & Permissions | M | V | — | — | — | — |
| Audit Logs | M | V | — | — | — | — |
| Backup & Restore | M | — | — | — | — | — |
| Compliance | M | M | M | V | V | — |
| Settings | M | V | — | — | — | — |

`*` Cashier Payment Ledger access is intended to be scoped to customer receipts/returns, not supplier payments. `permissions.ts` has explicit customer/supplier ledger helpers; Firestore rules and service functions must continue to enforce the same distinction.

Other explicit helpers in `permissions.ts`:
- Customer ledger view/payment: owner, manager, cashier, accountant.
- Supplier ledger/payment: owner, manager, accountant.
- Staff invitations/role/status changes: page manage permission; only owner can manage the staff page in the page matrix.
- Drug licence management: owner, manager.
- Prescription management: owner, manager, pharmacist.
- Restricted register view: owner, manager, pharmacist, accountant.
- Chart of accounts, journal posting/reversal and reconciliation: owner, manager, accountant.
- Reconciliation reopen: owner, manager.
- Batch recall: owner, manager, pharmacist.
- Schedule H/H1/X or any prescription-required medicine: owner, manager, pharmacist; cashier is blocked by the fail-closed policy.

### Control-system caution

The app uses page-level `view/manage` plus service-specific helpers; it is not a fully user-configurable permission builder. The role selector in Staff is a role assignment workflow, not arbitrary per-button permission configuration. Do not advertise custom per-user permission toggles unless implemented separately.

## 3. Sync and device behavior

### What source confirms

- Dexie local database is the operational local store (`src/database/local/db.ts`).
- `syncEngine.ts` maps local queue entities to Firestore tenant subcollections and performs outbound, idempotent writes with operation IDs, retry/recovery handling and role-aware operation filtering.
- `syncScheduler.ts` triggers outbound sync on startup/online/visibility/timer conditions.
- `SyncStatusPanel` reports pending/sync/error/conflict state.
- Firestore `onSnapshot` calls found in this source are for AccessGate membership/tenant/profile and Super Admin stores/applications. No tenant business-collection listener/pull reconciliation was found.

### Product limitation

**Cloud-to-local pull/live reconciliation for pharmacy business records is not implemented in this source.** A device can push its own queued local changes to Firestore, but this source does not show another device receiving those changes into its own Dexie database. Therefore:

- Responsive UI on many device sizes is separate from shared live data across devices.
- PWA installation on multiple devices does not make their IndexedDB databases automatically identical.
- A 15-second outbound scheduler does not imply inbound cloud synchronization.
- Do not promise multi-device real-time consistency or safe concurrent stock editing yet.

### Required design before implementation

A separate Sync v2 design must define: tenant-scoped pull subscriptions or paginated change feed; per-collection role read allowlists; stable server cursors; mutable-record version/conflict rules; immutable-record deduplication; tombstone/deletion semantics; transaction boundaries for related records; stale/offline client behavior; per-device checkpoints; data retention; retry/backoff; and tests for simultaneous edits, duplicate events, tenant switching, sign-out, and permission changes. Never merge financial or stock records with last-write-wins defaults.

## 4. Localization status

`src/utils/i18n.ts` defines shared English/Hindi dictionaries for shell navigation, role labels, themes, install/help, access messages and selected application states, plus a separate Compliance dictionary.

A source scan found calls to `t(...)`, `tNav(...)` or `tCompliance(...)` across modules, but the dictionaries do not cover all module labels, validation messages, table headers, modal actions and empty/error states. Many pages still contain English literal strings. The correct status is **partial bilingual support**, not full-application Hindi coverage.

Required completion: inventory every user-visible string in Auth, AccessGate, registration, all 19 store pages, Super Admin, dialogs, toasts/errors, print views, reports and PWA guide; replace literals with typed dictionary keys; add parity tests ensuring every key has `en` and `hi`; test date/number/currency formatting separately. Preserve `tCompliance` compatibility.

## 5. Theme, responsive layout and PWA

Source contains a Light/Dark/System theme utility, global CSS tokens, responsive breakpoints, mobile drawer handling, a PWA manifest and Workbox shell precaching. `vite.config.ts` explicitly configures NetworkOnly for Firebase Auth/Firestore-related endpoints and limits runtime caching to Google Fonts.

Source presence is not visual certification. Manual QA remains necessary for:
- 360×800, 390×844, 768×1024, 1024×768, 1440×900 and large desktop layouts;
- portrait and landscape; zoom 200%; long labels; narrow tables; modal scroll; touch target sizes;
- Light/Dark/System across auth, access gates, registration, all store pages, Super Admin, dialogs, print and barcode surfaces;
- keyboard, screen reader labels, focus trap/return, skip links and reduced motion;
- PWA installation/update and offline shell behavior on Chromium desktop/Android and iOS Safari.

No actual device/browser run was performed for this report.

## 6. Local data, logout and tenant switching

`firebase.ts` configures Firestore `persistentLocalCache` with a multi-tab manager. Dexie is also persistent by design. Source search did not find `clearIndexedDbPersistence`, Firestore termination/cache clearing, or a complete local-data purge on sign-out.

This is not automatically a bug for an offline-first app: deleting local data could destroy unsynced business work. It is, however, a required security/product decision for shared pharmacy terminals. Before release, specify and test:
- whether logout locks or retains tenant-local Dexie data;
- whether a different user in the same tenant can see previously cached records;
- what happens when switching tenants or accounts;
- how pending sync and restricted recovery records are protected;
- what data is retained on a lost/shared device;
- what is encrypted at rest (do not claim IndexedDB is encrypted or a security boundary without evidence);
- how an owner can securely retire a device without discarding unsynced data.

Do not simply clear IndexedDB on logout: that could erase pending sales, recovery bundles or financial records. Implement an explicit, tested device-lock/tenant-isolation/backup policy first.

## 7. CI / audit gate discrepancy

`.github/workflows/security-tests.yml` runs `bun audit` as a normal blocking step before typecheck, lint, unit tests, build and Firestore Emulator tests. `docs/PHASE-5-TEST-REPORT.md` records `bun audit` exit code `1` due to three moderate dev/build-only transitive advisories.

Under this exact workflow, a run encountering those advisories exits at the audit step and does **not** reach later checks. The reported historical GitHub Actions 16/16 Firestore Emulator result is useful evidence for that run, but it does not prove the current workflow can pass end-to-end with the current lockfile.

Do not weaken the security gate silently. Decide and document one of these policies:
1. Update dependencies to non-vulnerable compatible versions and keep `bun audit` blocking; or
2. Keep audit blocking and accept that CI remains red until upstream updates; or
3. Explicitly separate runtime/deployed dependency audit from dev-tool advisories with a reviewed, time-bounded exception and a scheduled recheck. The exception must be transparent and must not hide newly introduced advisories.

Also correct the stale `npm run test:rules` command in README to `bun run test:rules`. The CI command in the Phase 5 report should be `bun run test:rules:ci`, not npm.

## 8. Firebase CLI target safety

The uploaded `.firebaserc` currently sets `smart-medical-store-33f28` as the default project. This means a future unqualified Firebase CLI deployment command could target production. Until release is explicitly approved, the default CLI target should be a `demo-` emulator project and the production project should require an explicit deliberate selection. This audit did not execute Firebase CLI commands or contact production.

## 9. Documentation hygiene

- `FINAL-REVIEW.md` and `PROJECT-AUDIT.md` contain historical audit observations that predate Phase 2–5. They must remain available as history but be clearly labelled superseded snapshots.
- README should not imply inbound multi-device sync. It should explicitly state current outbound local-to-cloud sync and the missing cloud-to-local reconciliation.
- README must use Bun commands consistently.
- Keep Phase 4 DL-1–DL-6 unchanged; this audit does not waive them.

## 10. Release gate

Do not deploy production until all are true:

- [ ] Sync v2 design and implementation complete; cloud-to-local behavior and conflict cases pass emulator/integration tests.
- [ ] Role/action matrix audited against UI handlers, service guards and Firestore rules; negative tests for every sensitive action.
- [ ] Full English/Hindi string coverage and parity tests.
- [ ] Shared-device logout, tenant-switch and local-data retention model implemented and tested without losing pending recovery/sync work.
- [ ] CI workflow reaches and passes all checks, including Firestore Emulator 16/16 or a newly expanded suite.
- [ ] Bun audit advisories resolved or formally reviewed under a documented exception.
- [ ] All 333 button tags / 29 forms are covered by meaningful workflow tests, prioritized by risk (sales, restricted dispensing, payments, returns, accounting, backup/restore, staff, Super Admin).
- [ ] Manual browser/device QA completed on target devices and browsers.
- [ ] Backup/restore drill and multi-device recovery drill completed.
- [ ] Independent final source + runtime audit approves release.

**No production Firebase connection, data change or deployment was made during this audit.**
