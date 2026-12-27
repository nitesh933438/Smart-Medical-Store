# Smart Medical Store — Release Remediation Plan

This plan closes the gaps in `docs/COMPREHENSIVE-SYSTEM-AUDIT.md`. It is not authorization to deploy.

## Workstream 1 — Multi-device synchronization (highest priority)

### Required outcome
A sale, purchase, stock movement, customer/supplier change, payment, return, expense, compliance record or accounting record committed on one authorized device becomes available on other authorized devices in the same tenant, with deterministic conflict handling and no cross-tenant leakage.

### Implementation guardrails
- Preserve the existing outbound idempotent sync queue; do not replace it with blind document overwrites.
- Add an explicit inbound replication layer with tenant/user/role gating.
- Use per-device checkpoints and bounded pagination/listeners; do not load unbounded tenant history at startup.
- Do not write inbound cloud snapshots back into the outbound sync queue.
- Immutable financial/audit/restricted-dispensing documents must be create-once and deduplicated by stable IDs/operation IDs.
- Mutable master data needs version checks and explicit conflict UI; never use last-write-wins for stock quantities or financial balances.
- Model deletes as authorized tombstones where appropriate; never physically delete immutable ledgers.
- Stop listeners immediately on sign-out, tenant switch, membership suspension, permission downgrade or auth change.
- Preserve offline fail-closed Schedule H/H1/X/Rx dispensing and existing recovery locks.

### Required tests
- Two independent browser profiles, same tenant: device A creates/updates; device B receives and persists the change.
- Device B offline during changes; reconnect and reconcile without duplicates.
- Concurrent edits to same medicine/customer/supplier; conflict resolution.
- Concurrent stock sale/return and expiry/recall; no oversell or negative-stock bypass.
- Duplicate/reordered snapshots and repeated queue replay.
- Role downgrade/suspension while listener active.
- Tenant switch and sign-out while listener active.
- Firestore rules deny cross-tenant reads and role-forbidden collection reads.
- Related transaction bundles remain atomic/consistent.

## Workstream 2 — Complete bilingual application

- Build a typed dictionary for every user-visible string in all app surfaces.
- Keep `en` and `hi` key sets exactly equal; add a test for parity.
- Translate buttons, placeholders, validation, error messages, confirmations, table headings, empty states, tooltips, reports, print labels and Super Admin.
- Ensure dynamic strings use parameter interpolation and avoid concatenating translated fragments.
- Use locale-aware dates/numbers/currency, preserving INR/paise arithmetic.
- Verify language persists after refresh and updates every mounted module immediately.

## Workstream 3 — Role/action security audit

Create a machine-readable matrix with one row per action: role, page, UI control, service method, Firestore collection/rule, allowed/denied tests. Include create/read/update/delete/export/print/approve/reject/suspend/restore/reconcile/reverse actions.

Negative tests must prove that hiding a button is not the only protection. Service methods and Firestore rules must independently reject unauthorized actions. Pay special attention to:
- cashier customer receipt vs supplier payment;
- pharmacist vs cashier restricted dispensing;
- staff invitation and role changes;
- accounting posting/reversal and bank reconciliation close/reopen;
- backup restore and cross-tenant imports;
- Super Admin vs tenant data isolation.

## Workstream 4 — Shared-device and local data safety

- Define tenant-scoped local database access and the local-data retention policy.
- Add a device lock/session expiry option suitable for shared counters.
- On sign-out/tenant switch, stop all listeners/schedulers and prevent the next user from seeing prior session UI state.
- Preserve pending sync and restricted recovery records; never silently erase them.
- Provide an owner-controlled device retirement/export workflow with explicit backup and pending-work checks.
- Decide whether Firestore persistent cache should remain persistent or move to memory cache; test offline requirements before changing it.
- Document IndexedDB and browser storage limitations accurately.

## Workstream 5 — CI and dependency policy

- Keep `bun.lock` as the sole lockfile.
- Keep `bun audit` blocking until dependencies are fixed, or adopt an explicit reviewed exception policy with expiry and package-specific scope.
- Do not use broad cross-major overrides to silence advisories.
- Correct all README/docs commands to Bun.
- Verify a fresh GitHub Actions run reaches and passes typecheck, lint, unit tests, build and Auth+Firestore Emulator rules.

## Workstream 6 — Device QA and end-to-end controls

Use separate test accounts for Owner, Manager, Pharmacist, Cashier, Accountant and Staff, plus a platform Super Admin account. Test every critical workflow, including forbidden actions.

### Critical workflows
1. Registration → email verification → Super Admin approval → owner access.
2. Owner invites staff → invite accepted → role change/suspend/reactivate.
3. Medicine creation → batch purchase → FEFO stock → sale → payment → invoice.
4. Restricted prescription sale → durable recovery → reconciliation → audit register.
5. Sales return → refund/credit allocation → stock movement.
6. Purchase return → supplier debit note/payment allocation.
7. Expense → journal posting → reversal.
8. Bank statement import → match/unmatch → close/reopen.
9. Backup export → verify checksum → restore into isolated test tenant/database.
10. Offline OTC workflow → reconnect → cloud sync → second device receives records.
11. Tenant switch/sign-out with pending sync/recovery work.
12. Super Admin approve/reject/suspend/activate without access to tenant PII/financial records.

### Device matrix
- Windows Chrome and Edge desktop.
- Android Chrome mobile.
- iOS Safari PWA.
- Tablet viewport and landscape.
- 360×800, 390×844, 768×1024, 1024×768, 1440×900, 1920×1080.
- Keyboard-only, screen-reader labels, 200% zoom, reduced motion, offline/online and blocked-chunk tests.

## Completion rule
A workstream is complete only when source changes, automated tests, negative security tests, docs and runtime evidence agree. “Implemented” is not “verified”; “verified in emulator” is not “verified on a real device”; and none of these alone authorizes production deployment.
