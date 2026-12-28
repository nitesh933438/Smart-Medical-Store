# Smart Medical Store — Phase 5 Test, Performance & QA Report

**Date:** 2026-12-26 *(Updated after Phase 5 Targeted Audit Remediation)*  
**Scope:** Phase 5 Design, Themes, Accessibility, Bilingual (`en`/`hi`), Shell-Only PWA, Code-Splitting & Audit Remediation  
**Production Firebase (`smart-medical-store-33f28`):** Untouched. Zero production deployments, zero paid services.  
**Lockfile Policy:** Bun (`bun.lock`) exclusively — `package-lock.json` is absent.

> **Readiness status:** **NOT READY FOR FINAL RELEASE**. The 91/91 unit tests, TypeScript, ESLint and clean production build are recorded results from the implementation session, not independently rerun in this review environment. A prior GitHub Actions run reported Firestore Emulator **16/16**, but the current workflow has a blocking `bun audit` step that exits `1` with the documented advisories, so a fresh run may stop before reaching the emulator tests. Manual browser/device QA is still pending. See `docs/COMPREHENSIVE-SYSTEM-AUDIT.md` for the current source-level assessment.

---

## 1. Automated Verification Matrix (Post-Remediation)

| Check | Command | Exit Code | Exact Outcome |
|---|---|---|---|
| Unit & Regression Suite | `bun run test` (`vitest run`) | `0` | **PASS — 10/10 files, 91/91 tests** *(80 Phase 0–4 tests + 11 Phase 5 tests)* |
| TypeScript Build Check | `bun run typecheck` (`tsc -b --pretty`) | `0` | **PASS — 0 errors** |
| ESLint Check | `bun run lint` (`eslint .`) | `0` | **PASS — 0 errors**, 38 warnings *(pre-existing React hook/purity warnings)* |
| Clean Production Build & PWA | `bun run build` (`tsc -b && vite build`) | `0` | **PASS — built minified `dist/` in 7.90s; 54 total / 54 unique precache entries (`2457.46 KiB`), 0 duplicates** |
| Dependency Security Audit | `bun audit` (`bun.lock`) | `1` | **3 moderate dev-only transitive advisories** *(0 runtime dependencies affected; see §2)* |
| Firestore Emulator Rules (Phase 4 CI) | GitHub Actions JDK 21 (`.github/workflows/security-tests.yml` running `bun run test:rules:ci`) | `0` | **HISTORICAL RUN REPORTED PASS — 16/16 tests** *(must rerun current workflow after resolving the blocking audit step)* |

### Vitest Suite Breakdown (10 files, 91 tests)
- `tests/phase5.test.tsx` (**11/11 passed**):
  - Theme resolution (`light`/`dark`/`system`),
  - `en`/`hi` shell nav & role dictionary + `tCompliance` backward compatibility,
  - `OfflineBanner` online/offline & restricted-dispensing fail-closed notice,
  - `LoadingState`/`EmptyState`/`StatusBanner`/`PermissionDeniedCard`/`ModuleErrorBoundary` ARIA semantics,
  - Full 6-role + `super_admin` RBAC access matrix (`canAccessPage` / `canManagePage`),
  - Accessible names & `useAccessibleDialog` wiring across all 12 modal-bearing modules + `SalesPage` `activeRecovery` Escape lock + non-modal `SyncStatusPanel` focus restoration,
  - `useAccessibleDialog` live `Tab`/`Shift+Tab` trap, stack isolation, `inert` + `aria-hidden` background isolation, ref-stabilized callbacks, and focus restoration,
  - `App.tsx` mobile drawer `matchMedia("(max-width: 760px)")`, `inert`, and `aria-hidden` guards,
  - Dark-theme semantic CSS variable verification across `SuperAdminDashboard.css`, `DashboardOverview.css`, and 12 module stylesheets (preserving `GstInvoiceModal.css` print white & `.cp-barcode-box`),
  - PNG icon & Bun lockfile hygiene,
  - `vite.config.ts` `NetworkOnly` protections, absence of `includeAssets`, `includeManifestIcons: false`, and zero duplicate precache URLs in built `dist/sw.js`.
- `tests/phase4.test.ts` (**14/14**), `tests/phase3.test.ts` (**22/22**), `tests/phase2.test.ts` (**9/9**), `tests/security.test.ts` (**12/12**), `tests/syncScheduler.test.ts` (**7/7**), `tests/dbMigration.test.ts` (**6/6**), `tests/services.test.ts` (**4/4**), `tests/format.test.ts` (**4/4**), `tests/ui.test.tsx` (**2/2**).

---

> **CI ordering note (source audit 2026-12-27):** The current workflow executes `bun audit` as a blocking step before typecheck/tests/build/emulator tests, while this report records `bun audit` exit code `1`. Therefore a fresh run with the current advisories will stop at the audit step and will not reach the later checks. The recorded 16/16 emulator result is historical evidence from its reported run; rerun the current workflow after the dependency/advisory policy is resolved. Do not silently make the audit non-blocking.

## 2. Remaining Dependency Advisories (`bun audit`)

Zero advisories affect production runtime dependencies (`react`, `react-dom`, `dexie`, `firebase`, `lucide-react`). Three **moderate dev/build-only transitive advisories** remain unforced to avoid breaking `workbox-build` / `eslint`:

1. **`glob@11.1.0`** — `GHSA-3g3m-2fjr-6pw4` (*AbortSignal cancellation bypass*, `>=9.0.0 <13.0.7`).
   - Chain: `vite-plugin-pwa@2.0.0 > workbox-build@7.4.1 > glob@11.1.0`.
2. **`minimatch` (`10.2.6` vulnerable; `bun audit` also groups `11.0.22` and `5.1.9`)** — `GHSA-g3hv-75wg-m249` (*DoS via globparts amplification*, `>=7.0.0 <11.0.1`).
3. **`minimatch` (`10.2.6` vulnerable; `bun audit` also groups `11.0.22` and `5.1.9`)** — `GHSA-c859-jr93-m5j4` (*`minimatch.escape()` mismatch*, `>=7.4.0 <=11.0.7`).
   - Verified chains from `bun.lock` / `bun audit`:
     - `minimatch@10.2.6`: `vite-plugin-pwa@2.0.0 > workbox-build@7.4.1 > glob@11.1.0 > minimatch@10.2.6` *(in vulnerable range)*.
     - `minimatch@11.0.22`: `eslint@10.17.0 > @eslint/config-array@0.23.7 > minimatch@11.0.22` & `typescript-eslint@8.77.0 > @typescript-eslint/utils > @typescript-eslint/typescript-estree > minimatch` *(above `11.0.7`, grouped by package name)*.
     - `minimatch@5.1.9`: `vite-plugin-pwa@2.0.0 > workbox-build@7.4.1 > @trickfilm400/rollup-plugin-off-main-thread@3.0.0-pre1 > ejs@3.1.10 > jake@10.9.4 > filelist@1.0.6 > minimatch@5.1.9` *(below `7.0.0`, grouped by package name)*.

**Safe handling:** Dev/lint/build-time only; do not force cross-major `glob@13` overrides. Monitor upstream `vite-plugin-pwa` / `workbox-build` updates.

---

## 3. Clean Production Bundle Sizes & PWA Precache (`bun run build`)

| Asset | Size (Raw) | Gzip | Notes |
|---|---:|---:|---|
| `dist/index.html` | `1.76 kB` | `0.63 kB` | App shell HTML |
| `dist/manifest.webmanifest` | `0.58 kB` | — | `id: "/"`, `standalone`, `any` + `maskable` PNGs |
| `dist/assets/index-BZWp5GdG.js` | **`697.95 kB`** | **`193.65 kB`** | Minified (`250` lines; −69.7% vs Phase 4 monolith `2,303.60 kB`) |
| `dist/assets/index-C8FtSBgl.css` | **`82.10 kB`** | **`15.55 kB`** | Minified (`2` lines; −41.2% vs Phase 4 `139.55 kB`) |
| `dist/assets/vendor-firebase-B-JdwBC3.js` | `586.63 kB` | `140.22 kB` | Split vendor chunk |
| `dist/assets/vendor-dexie-QUUpgIa2.js` | `99.69 kB` | `32.61 kB` | Split vendor chunk |
| `dist/assets/vendor-icons-BAfVeC06.js` | `59.94 kB` | `15.22 kB` | Split vendor chunk |
| `dist/assets/vendor-react-DnfsOBiH.js` | `9.93 kB` | `3.14 kB` | Split vendor chunk |
| `dist/assets/SuperAdminDashboard-Boee8Lz2.js` | `37.29 kB` | `5.48 kB` | Lazy-loaded |
| `dist/assets/SuperAdminDashboard-DACTkeVV.css` | `10.01 kB` | `2.37 kB` | Fully themed via CSS variables |
| Lazy workspace module JS chunks (19) | `8.33 kB`–`127.90 kB` | `1.69 kB`–`14.84 kB` | Loaded on demand & precached once |

### Verified `dist/sw.js` Output (Post-Remediation)
- **Total precache entries:** **`54`**
- **Unique precache entries:** **`54`**
- **Duplicate count:** **`0`** (`pwa-maskable-512x512.png`, `pwa-512x512.png`, `pwa-192x192.png`, `icon.svg`, `apple-touch-icon.png`, `index.html`, and `manifest.webmanifest` each appear exactly once)
- **Firebase/Auth/Firestore `NetworkOnly` rules:** **`2`** confirmed active; `NavigationRoute` denylist covers `/^\/__\/auth\//` and `/^\/api\//`.

---

## 4. Audit Findings Remediation Summary

| Audit Finding | Status | Notes |
|---|---|---|
| Legacy modals missing `useAccessibleDialog`, Escape, focus trap, background `inert`, and focus restoration | **FIXED** | All 24 modal dialogs wired to upgraded `useAccessibleDialog` (including `SalesPage` ×2, `PurchasesPage` ×2, `CustomersPage`, `SuppliersPage` ARIA semantics + `activeRecovery` lock). `SyncStatusPanel` kept non-modal with Escape/close focus return. |
| Mobile drawer missing `inert`/`aria-hidden` when closed & focus trap when open | **FIXED** | `App.tsx` tracks `matchMedia("(max-width: 760px)")`, hides closed mobile `<aside>` with `inert` + `aria-hidden="true"`, traps focus when open on mobile, supports Escape, returns focus to `menuToggleRef`, and preserves desktop navigation. |
| `SuperAdminDashboard.css`, `DashboardOverview.css` & module stylesheets hardcoded light backgrounds | **FIXED** | Replaced with semantic theme tokens across all 14 stylesheets; intentionally preserved `GstInvoiceModal.css` print white and `.cp-barcode-box`. |
| Duplicate icon precache entries (`5x` duplicates in `dist/sw.js`) | **FIXED** | Removed overlapping `includeAssets` and set `includeManifestIcons: false` in `vite.config.ts`; verified `54` total / `54` unique / `0` duplicates. |
| Stale/unminified `dist/` output vs test report metrics | **FIXED** | Fresh `bun run build` verified minified production bundle sizes and recorded verbatim above. |
| Systematic `aria-invalid`, `aria-describedby`, `<th scope="col">` & `SuperAdmin` skip link | **NOT FIXED (deferred low-priority)** | Noted transparently; outside targeted remediation scope. |
| Manual browser/device QA & automated DOM runtime focus tests | **PENDING** | No `jsdom`/browser harness installed; manual QA checklist below has not been executed. |

---

## 5. Manual Browser / Device QA Checklist *(Not Yet Executed)*

- [ ] Visual check across **Desktop (`1440×900`)**, **Tablet (`768×1024`)**, and **Mobile (`390×844` / `360×800`)** verifying zero clipped controls, readable tables, and no floating overlap.
- [ ] Interactive **Light / Dark / System** switching across Auth, AccessGate, StoreRegistration, ErrorBoundary, **SuperAdmin**, and all **19 store modules** (confirm readable contrast & intentional white print/barcode surfaces).
- [ ] Interactive **English / Hindi (`EN` / `हिं`)** toggle across shell navigation, header, Settings, and Compliance Center.
- [ ] Real browser **keyboard-only** walkthrough (`Tab`, `Shift+Tab`, `Enter`, `Space`, `Escape`): skip link focus jump, closed mobile drawer unfocusable, open mobile drawer focus trap & focus return, modal focus trap (including dynamic rows in `AccountingPage`/`SalesPage`) & background unfocusable, `SalesPage` Escape blocked during active recovery, `SyncStatusPanel` non-modal focus return.
- [ ] Verify **`prefers-reduced-motion: reduce`** suppresses transitions/shimmer.
- [ ] **PWA installation** test on Chromium desktop/Android (`beforeinstallprompt`) and **iOS Safari** guide modal.
- [ ] **Offline safety drill** (DevTools Offline): verify shell loads, `OfflineBanner` appears, OTC local reads/drafts remain usable, and Schedule `H`/`H1`/`X`/Rx dispensing remains **fail-closed offline**.
- [ ] **Lazy-chunk failure recovery** drill: block one chunk in DevTools Network panel and verify `ModuleErrorBoundary` Retry/Reload recovery.
- [ ] Sign-out recovery guard check: verify sidebar Sign Out invokes `hasBlockingPendingRecoveryForSignOut` with an active pending restricted-dispensing recovery record.

---

## 6. Preserved Phase 4 Audit Limitations (`DL-1`–`DL-6`)

All six Phase 4 limitations remain preserved verbatim in `docs/PHASE-5-DESIGN-A11Y-PWA.md` §7:
- **`DL-1`** — Offline `cashier` accounting JE sync deferral.
- **`DL-2`** — Inventory `1200` GL tax-exclusive batch cost basis assumption.
- **`DL-3`** — Client-side architecture / statutory CA & GSTN audit disclaimer.
- **`DL-4`** — No production deployment performed (`smart-medical-store-33f28` untouched).
- **`DL-5`** — Historical `FINAL-REVIEW.md` Phase 0/1 sync disclaimer (superseded by Phase 2–4).
- **`DL-6`** — Local AI Studio container lacks Java; a prior GitHub Actions JDK 21 run reported 16/16 Firestore Emulator rules tests PASS. Current workflow must be rerun after the blocking `bun audit` issue is addressed.

---

> **Phase 6–12 follow-up (2026-12-27):** Inbound multi-device cloud sync (Dexie `v16`), shared-device idle lock, expanded EN/HI parity, machine-readable RBAC matrix, and policy-enforced `bun run audit:check` CI gate are documented separately in **`docs/PHASE-6-12-RELEASE-AUDIT.md`** (historical Phase 5 metrics above remain preserved unchanged).
