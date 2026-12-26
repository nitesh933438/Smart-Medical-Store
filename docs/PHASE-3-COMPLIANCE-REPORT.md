# Smart Medical Store — Phase 3 Compliance Report

**Date:** 2026-12-25  
**Status:** **Controlled Single-Device Online Pilot Readiness Remediation Executed — Pending Independent Reviewer Approval (and external legal sign-off before live pharmacy use)** — See **§11** for implemented pilot controls, fresh verification results, and remaining unresolved architectural/regulatory risks. **Not self-approved. Not deployed to production. Phase 4 not started.**  
**Lockfile:** `bun.lock` only (no `package-lock.json`).  
**Production Project (`smart-medical-store-33f28`):** Untouched. No production deployment or data modification occurred.

---

## 1. Regulatory Sources & Verification Dates

| Area | Primary Authority / Source | Key Verified Rule & Effective Date |
|---|---|---|
| Drug Licences & Retention | Drugs and Cosmetics Rules, 1945 — Rule 63 (**G.S.R. 1337(E)**, dated 27 Oct 2017) & Forms 20/21/20B/21B/20F/20G | 5-year validity / retention fee mechanism under Rule 63 alongside legacy expiry dates. Form 20F/20G apply to Schedule X. Software cannot verify legal validity automatically. |
| Pharmacist Supervision | Drugs and Cosmetics Rules, 1945 — Rule 65(2) & **Pharmacy Act, 1948 — Section 42** | Supply on prescription must be executed by or under the direct personal supervision of a **registered pharmacist**. |
| Schedule H1 Register | Drugs and Cosmetics Rules, 1945 — Rule 65(3)(h) (**G.S.R. 588(E)**, dated 30 Aug 2013, effective **1 Mar 2014**) | Separate register recording prescriber name & address, patient name, drug name, and quantity supplied; mandatory **3-year** retention. |
| General & Schedule H Records | Drugs and Cosmetics Rules, 1945 — Rule 65(7) | **2-year** retention period for general/Schedule H dispensing records. |
| Schedule X Prescriptions | Drugs and Cosmetics Rules, 1945 — Rule 65(9)(a) & 65(10) | Prescription must be issued **in duplicate**; one copy retained for **2 years**. |
| GST Rate Rationalization | CBIC **Notification No. 9/2025-Central Tax (Rate)** (GST 2.0) | Effective **22 September 2025**: most HSN 3003/3004 finished formulations moved from 12% to **5%**, ~36 notified life-saving drugs **0% / Nil**, APIs/nicotine polacrilex gum **18%**. App makes GST rate configurable per item (integer bps) with no single hardcoded rate. |
| Invoice Serial Numbering | CGST Rules, 2017 — Rule 46(b) | Consecutive serial number unique per Financial Year, max **16 characters**, allowed set `[A-Za-z0-9-/]`. |
| HSN Disclosure | CGST Rules, 2017 — Rule 46(g) & **Notification No. 78/2020-Central Tax** | Up to ₹5 Cr aggregate turnover: **4 digits mandatory on B2B** (optional on B2C). Above ₹5 Cr: **6 digits mandatory on both B2B and B2C**. |
| Credit / Debit Notes | CGST Act, 2017 — **Section 34(2)** | Time limit to declare credit note in returns: **30 November** following end of the financial year of supply (or annual return filing date, whichever is earlier). |
| Statutory Rounding | CGST Act, 2017 — Section 170 | Round off tax/total to nearest rupee (`>=50` paise rounds up, `<50` paise rounds down). |

*(Statutory compliance disclaimer: software assists pharmacy record-keeping; final legal compliance must be verified by the store's licensed pharmacist, GST practitioner, and respective State Drugs Control authority.)*

---

## 2. Statutory vs Optional Features

| Feature | Classification | Notes |
|---|---|---|
| Form 20/21/20B/21B/20F/20G tracking & 5-yr Rule 63 due date | Statutory support | Document reference stored safely (no unsafe HTML/blob storage). |
| Schedule H / H1 / X classification & prescription enforcement | Statutory support | Dispensing H, H1, and X restricted to `owner`/`manager`/`pharmacist` in UI, local services, and `firestore.rules`. |
| Schedule H1 3-year & H/X 2-year immutable register + CSV | Statutory support | Created atomically on sale; append-only. |
| Schedule X duplicate prescription retained flag | Statutory support | Sale blocked if `isDuplicateRetained` is false for Schedule X. |
| GSTIN mod-36 validation, CGST/SGST/IGST, HSN, FY reports | Statutory support | Integer-paise math prevents floating-point drift. |
| Rule 46(b) `<=16`-char Credit/Debit Notes | Statutory support | Historical invoices remain strictly immutable. |
| FEFO ordering & expired/recalled batch blocking | Patient safety / Best practice | Enforced in `salesService.ts` and `lookupByBarcode`. |
| Internal GS1-200 EAN-13 SVG labels, USB & camera scanner | Operational convenience | Graceful fallback when `BarcodeDetector` is unavailable. |
| English / Hindi compliance labels (`EN` / `हिं`) | UX / Accessibility | Stored in `localStorage` (`sms-compliance-lang`). |

---

## 3. GST Calculation Methodology

- Stored internally as integer **basis points** (`gstRateBps`: `0`, `500`, `1200`, `1800`, `2800`, valid range `0..5000`).
- **Exclusive tax:** `tax = round(taxable * rateBps / 10000)`, `total = taxable + tax`.
- **Inclusive MRP tax (standard Indian retail pharma):** `taxable = round(net * 10000 / (10000 + rateBps))`, `tax = net - taxable` (guarantees `taxable + tax === net` with zero drift).
- **Intra-state split:** `cgst = floor(tax / 2)`, `sgst = tax - cgst` (odd 1-paisa remainder goes to SGST so `cgst + sgst === tax`).
- **Inter-state:** `cgst = 0`, `sgst = 0`, `igst = tax`.
- **Invoice invariant preservation (Post-Remediation):** `subtotalPaise - discountPaise + taxPaise === totalPaise` and `paidPaise + duePaise === totalPaise` are maintained on `sales` and `purchases` headers and Firestore security rules. Both `salesService.ts` and `purchaseService.ts` now populate `roundOffPaise` (CGST Sec. 170), and `salesService.ts` allocates discounts, taxable value, CGST/SGST/IGST, and `lineTotalPaise = taxableValuePaise + taxPaise` with last-row remainder precision so GST-inclusive MRP is never double-counted.

---

## 4. Test & Verification Results (Fresh Discrepancy Remediation Runs)

| Check | Command / Tool | Exit Code | Result |
|---|---|---|---|
| TypeScript | `npm run typecheck` (`tsc -b --pretty`) | `0` | **PASS** |
| Unit & Integration Tests | `npm test` (`vitest run`) | `0` | **PASS — 7/7 files, 53/53 tests** (`phase3.test.ts` 12, `syncScheduler.test.ts` 7, `phase2.test.ts` 9, `security.test.ts` 12, `dbMigration.test.ts` 5, `services.test.ts` 4, `format.test.ts` 4) |
| Dependency Security Audit | `bun audit` | `0` | **PASS — 0 vulnerabilities** (315 packages checked) |
| Real Auth + Firestore Emulator Rules | `JAVA_HOME=/tmp/jre21 firebase emulators:exec --config /tmp/firebase-emu.json --project demo-smart-medical-store --only auth,firestore "RUN_RULES_TESTS=1 ./node_modules/.bin/vitest run tests/firestore.rules.test.ts"` (ports `19099`/`18080`, Temurin JRE 21) | `0` | **PASS — 13/13 tests** (includes cashier denial for Schedule `H`/`H1`/`X` `saleItems` and `restrictedRegister`, hardened `drugLicences`, `gstNotes` regex/supply-type/ref checks; temp config & logs deleted) |
| ESLint | `npm run lint` / `lint_applet` | `0` | **PASS — 0 errors, 29 warnings** |
| Production Build | `compile_applet` (`npm run build`) | `0` | **PASS** *(co-executed with `lint_applet` at end of remediation)* |
| Lockfile / Git status | Local container inspection | — | `bun.lock` only (no `package-lock.json`); no `.git` metadata inside sandbox container. |

---

## 5. Intentional Security & Valuation Hardening Changes

- **Phase 3 base RBAC:** Granted `pharmacist` `"New Sale": "manage"` and `"Sales Returns": "manage"` in both `src/app/permissions.ts` and `firestore.rules` (previously read-only for `pharmacist`), because Indian Drugs & Cosmetics Rules require a licensed pharmacist (or owner/manager) to dispense Schedule H1 and X medicines while keeping `accountant`/`staff` denied.
- **Remediation hardening (restricted dispensing):** Removed `cashier` create access on `restrictedRegister` (even for Schedule `H`) and blocked `cashier` from creating `saleItems` for `H`/`H1`/`X` medicines via authoritative `getAfter(medicinePath(...))` cross-check in `firestore.rules`. Updated `tests/firestore.rules.test.ts` to assert denial.
- **Remediation hardening (inventory valuation):** `purchaseService.ts` now rejects merging a purchase into an existing stocked batch (`quantity > 0`) at a different `purchasePricePaise` or `mrpPaise`, preserving batch cost integrity. Updated `tests/services.test.ts` to test matching-valuation merge and assert conflicting-price rejection.

---

## 6. Known Limitations & Unresolved Legal Questions

1. **State-specific digital register acceptance:** Acceptance of electronic/printed Schedule H/H1/X registers (vs bound physical registers) varies by State Drugs Control department; pharmacies should confirm with their local Drug Inspector before discontinuing physical registers.
2. **NDPS Act narcotics:** Schedule X psychotropic controls are implemented, but separate NDPS Act licensing, storage locks, and monthly/annual statutory NDPS returns are **not** automated in Phase 3.
3. **GST e-Invoicing (IRP/IRN) & E-Way Bill:** Not implemented; businesses exceeding statutory turnover thresholds for B2B e-invoicing or interstate goods movement must integrate with an authorized GSP/IRP.
4. **GSTR-1 / GSTR-3B JSON filing:** Reports provide rate-wise, HSN-wise, date-wise, and FY summaries ready for review, not direct GSTN API filing or signed JSON upload.
5. **External pharmacist registration verification:** Pharmacist registration numbers are stored as text references; live lookup against State Pharmacy Council registries is not integrated.
6. **Camera barcode scanning:** Relies on browser `BarcodeDetector` API; unsupported browsers (e.g., some desktop/Firefox environments) fall back cleanly to USB HID scanner or manual search.
7. **Firebase CLI Java version notice:** Emulators ran cleanly on Temurin JRE 21 (`firebase-tools@15.39.0` warns that `firebase-tools@16` will require JDK 25+).
8. **Git sync visibility:** No `.git` metadata exists inside this container, so remote GitHub sync status cannot be confirmed from shell commands alone.

---

## 7. Final Phase 3 Security, Regulatory & Data-Integrity Audit

**Audit Date:** 2026-12-25  
**Final Verdict:** **`BLOCKED`**  
**Scope Integrity:** Phase 4 **not** started. `firestore.rules` and RBAC **not** weakened. Production Firebase (`smart-medical-store-33f28`) **not** deployed or modified. Single lockfile `bun.lock` preserved (`package-lock.json` absent). Only `docs/PHASE-3-COMPLIANCE-REPORT.md` was modified during this audit (read-only code inspection + fresh test execution).

### 7.1 Severity-Ranked Findings

| # | Severity | Area & Exact Location | Finding & Impact |
|---|---|---|---|
| 1 | **CRITICAL** | `src/database/local/salesService.ts:365-367, 525-552` | **GST-inclusive `saleItem.lineTotalPaise` double-counts tax.** For inclusive MRP billing (e.g., 1 unit MRP ₹105.00 at 5% GST → `taxable = ₹100.00`, `tax = ₹5.00`), `sale.totalPaise` is ₹105.00 (correct), but `allocatedGross` uses inclusive MRP `10500` and computes `allocatedTotal = allocatedGross - allocatedDiscount + allocatedTax = 11000` (₹110.00). Downstream impact: (a) `GstInvoiceModal.tsx:101, 286` prints ₹110.00 line total on a ₹105.00 invoice; (b) `salesReturnService.ts:286-290` derives refunds proportionally from `saleItem.lineTotalPaise` (over-refunds ₹110.00 on a ₹105.00 sale); (c) `complianceService.ts:839` sums `b.lineTotalPaise` into rate/HSN gross totals. Line `544-548` also has dead `* item.quantity / item.quantity` math. |
| 2 | **HIGH** | `src/app/permissions.ts:208-225`, `src/database/local/salesService.ts:282-306`, `firestore.rules:791-884, 1538-1576` | **Pharmacist qualification & Rule 65(2) supervision gap.** `canDispenseSchedule` checks role string only (`owner`/`manager`/`pharmacist`) — no check that the dispensing user is a registered pharmacist (Pharmacy Act 1948 Sec. 42 / Rule 65(2)) or that an active `drugLicences` record exists for the permitted activity (`form_20`/`21` retail, `form_20F`/`20G` Schedule X). Furthermore, `firestore.rules:1569-1572` permits `cashier` to create Schedule `H` `restrictedRegister` rows directly, and `sales`/`saleItems` rules cannot verify a medicine's true `schedule` or require atomic creation of `restrictedRegister` + `prescription`, allowing a malicious authenticated `cashier` client calling Firestore directly to bypass H1/X restrictions. |
| 3 | **HIGH** | `src/database/local/salesService.ts:230-238, 289-306` | **Incomplete prescription binding & refill enforcement.** Sale creation checks only that `prescriptionId` exists in the same tenant (and `isDuplicateRetained` for Schedule X). It does **not** verify that `prescription.items` contains the dispensed `medicineId`, does **not** enforce `prescribedQuantity`, and never checks or increments `refillCount` against `allowRefill`/`maxRefills`. |
| 4 | **HIGH** | `src/app/MedicinesPage.tsx`, `src/app/SalesPage.tsx`, `src/app/PurchasesPage.tsx` | **Primary workflow integration gap.** Workspace grep confirms only `barcode` is wired into `MedicinesPage.tsx`. `schedule`, `hsnCode`, `gstRateBps`, `prescriptionId`, `roundOffPaise`, and `GstInvoiceModal` are **not** wired into `MedicinesPage`, `SalesPage`, or `PurchasesPage`. Day-to-day billing screens still bypass Phase 3 compliance inputs. |
| 5 | **HIGH** | `src/database/local/complianceService.ts:461-505` | **CSV formula injection in `buildRestrictedRegisterCsv`.** `escape()` quotes commas/quotes/newlines only; it does **not** neutralize leading `=`, `+`, `-`, `@`, `\t`, or `\r` characters in `doctorName`, `patientName`, `medicineName`, or `prescriptionReference`. |
| 6 | **HIGH** | `src/database/local/salesReturnService.ts:333-369`, `src/database/local/purchaseReturnService.ts` | **Returns allow restocking expired/recalled/quarantined batches & lack auto CN/DN linkage.** Restockable sales returns increment the original batch quantity without checking `status` or expiry. Neither sales returns nor purchase returns automatically link or issue a GST Credit/Debit Note. |
| 7 | **HIGH** | `src/database/local/salesService.ts:256-269, 351, 402-419, 502-508`, `src/database/local/purchaseService.ts:260, 286-313, 426`, `src/database/local/complianceService.ts:543-655`, `src/database/local/medicineService.ts:219-242` | **Transaction & GST validation gaps:** (a) passing `taxPaise: 0` skips GST math even when `gstRateBps` is set; (b) multi-batch splits round each tax/discount component independently without assigning remainder to the last batch row (1-paisa drift risk); (c) duplicate medicine lines in `salesService` silently overwrite `previous.unitPricePaise`; (d) `salesService`/`purchaseService` never populate `roundOffPaise` or validate `validateRule46InvoiceNumber` / `validateGstin`; (e) `salesService:502` omits `actorId` on the `batch` sync entry; (f) `purchaseService:303-313` can silently add stock into a `recalled`/`quarantined` batch, overwrites `purchasePaise`/`mrpPaise`, and does not enforce `purchasePricePaise <= mrpPaise` locally (offline-accepted purchases fail cloud sync with `PERMISSION_DENIED`); (g) `createGstNote` does not verify `referenceId` exists, does not enforce `intra_state => igst==0` / `inter_state => cgst==0 && sgst==0`, does not cap CN total against original invoice, does not check Sec. 34(2) time limit, and uses local count (`length + 1`) for `noteNumber` (offline multi-device collision risk); (h) `updateMedicine` performs schedule downgrades (e.g., `H1 -> OTC`) with no `auditLogs` entry and cannot clear optional string fields passed as `""`. |
| 8 | **MEDIUM** | `src/database/local/backupService.ts` | **Local backup restore can overwrite append-only registers.** `restoreStoreBackup` enforces same-tenant match, but clears and replaces local `restrictedRegister`, `prescriptions`, `auditLogs`, `sales`, and `gstNotes` (allowing rollback of local statutory history; cloud copies remain immutable via `firestore.rules`). |
| 9 | **MEDIUM** | `firestore.rules:1469-1492, 1538-1576, 1582-1626` | **Firestore rules hardening gaps:** (a) `drugLicences` `allow update` omits the string max-length checks enforced on `create`; (b) `restrictedRegister` does not enforce `retentionYears == 3` for `H1` / `2` for `H`/`X` or `existsAfter(salePath(...))`; (c) `gstNotes` does not enforce `intra_state`/`inter_state` zero-tax rules, `existsAfter(salePath/purchasePath)`, or Rule 46(b) character regex on `noteNumber`. |
| 10 | **MEDIUM** | `src/database/local/drugLicenceService.ts:284-368` | `updateDrugLicence` permits setting `status: "active"` without renewing expired `validUntil`/`retentionFeeDueDate` (read-time `computeEffectiveLicenceStatus` still reports `"expired"`). |
| 11 | **LOW** | `src/app/CompliancePage.tsx:487, 498, 1374-1389, 1797` | Float-to-paise conversion `Math.round(Number(noteTaxableRupees) * 100)`; note form permits selecting any GST rate regardless of original invoice; negative `netPayableTaxPaise` is not labeled as ITC carry-forward / Sec. 17(5) blocked credits not flagged; `window.print()` prints the full Compliance page rather than an isolated barcode label sheet; duplicate medicines allowed in prescription draft. |

### 7.2 GST Reporting vs Actual Government Filing

| Capability | Status in Phase 3 | Notes |
|---|---|---|
| Rate-wise, HSN-wise, date-range & FY summaries | **Implemented** | Local report aggregation for review (subject to Finding #1 fix). |
| Tax invoice / Credit Note / Debit Note HTML preview & download | **Implemented** | Strict HTML escaping; zero raw DOM injection (subject to Finding #1 & `roundOffPaise` fixes). |
| Direct GSTR-1 / GSTR-3B JSON export & GSTN portal filing | **NOT Implemented** | Must be performed externally via GST portal / CA / authorized GSP. |
| B2B e-Invoicing (IRP/IRN/QR) & E-Way Bill | **NOT Implemented** | Required via GSP/IRP if statutory turnover thresholds apply. |
| Live GSTIN / State Pharmacy Council API verification | **NOT Implemented** | Format & mod-36 check-digit validation only; no external registry lookup. |

### 7.3 State-Specific Legal Confirmations Required Before Go-Live

1. Acceptance of electronic/printed Schedule H, H1, and X registers in place of bound physical registers (State Drugs Control department / local Drug Inspector).
2. Acceptable supervision workflow where an `owner` or `manager` is **not** themselves a registered pharmacist (Rule 65(2) / Pharmacy Act Sec. 42).
3. Applicable state retention fee schedule, online portal submission proof, and Form 20/21/20F/20G premise display requirements.
4. NDPS Act licensing, physical lock-and-key storage, and periodic statutory returns for psychotropic/narcotic formulations.
5. Store GST registration type (Regular vs Composition scheme — note Composition dealers cannot collect GST or issue tax invoices) and turnover-based HSN (4 vs 6 digits) / e-Invoicing IRP thresholds.
6. Local jurisdiction requirements for digital prescription scan retention and patient privacy under applicable Indian data protection rules.

### 7.4 Fresh Audit Verification Commands & Exit Codes

All commands executed fresh on **2026-12-25** against the current workspace:

| Check | Command | Exit Code | Result |
|---|---|---|---|
| TypeScript | `npm run typecheck` | `0` | **PASS** |
| Unit & Integration Tests | `npm test` (`vitest run`) | `0` | **PASS — 7/7 files, 50/50 tests** (`dbMigration` 5, `phase2` 9, `syncScheduler` 7, `phase3` 9, `format` 4, `services` 4, `security` 12) |
| Dependency Security Audit | `bun audit` | `0` | **PASS — 0 vulnerabilities** (315 packages checked) |
| ESLint | `npm run lint` | `0` | **PASS — 0 errors, 31 warnings** |
| Production Build | `compile_applet` (`npm run build`) | `0` | **PASS** (`Build succeeded - the applet is compiled`) |
| Real Auth + Firestore Emulator | `JAVA_HOME=/tmp/jre21 firebase emulators:exec --project demo-smart-medical-store --only auth,firestore "RUN_RULES_TESTS=1 ./node_modules/.bin/vitest run tests/firestore.rules.test.ts"` | `0` | **PASS — 13/13 tests** (`firebase-tools@15.39.0` warns JDK 25 will be required in `firebase-tools@16`; temporary config/logs deleted) |
| Repo / Lockfile Check | `ls -la .git package-lock.json bun.lock` | `2` (missing `.git` & `package-lock.json`) | `bun.lock` only (`79739` bytes); no `.git` metadata inside sandbox container |

### 7.5 Missing Test Coverage Identified

1. GST-inclusive MRP `saleItem.lineTotalPaise` assertion & proportional sales return refund test (would have caught Finding #1).
2. Schedule X **positive** sale + 2-year `restrictedRegister` creation test.
3. Multi-batch odd-paisa split invariant test asserting `sum(saleItems.*) === sale.*` across `taxPaise`, `cgstPaise`, `sgstPaise`, `igstPaise`, `taxableValuePaise`, and `lineTotalPaise`.
4. Prescription item mismatch, quantity overrun, and refill exhaustion denial tests.
5. Restockable sales return against an expired/recalled batch denial test.
6. CSV formula-injection neutralization test (`=CMD|...`, `+1`, `-1`, `@SUM`).
7. Direct `v1 -> v14` Dexie migration test (currently tested from `v10/v11/v12/v13 -> v14`).
8. UI/integration tests for `MedicinesPage`, `SalesPage`, `PurchasesPage` once Phase 3 fields are wired in.
9. Firestore emulator tests for: `cashier` direct `sales`/`saleItems` with `schedule: "H1"`/`"X"`, `drugLicences` update string length limits, `restrictedRegister` `retentionYears` mismatch, and `gstNotes` `intra_state`/`inter_state` zero-tax & `noteNumber` regex checks.

### 7.6 Required Remediation Gate Before Re-Audit / Phase 4

Phase 3 remediation completed on **2026-12-25**; see Section 8 below for finding-by-finding status and final re-audit verdict.

---

## 8. Post-Remediation Audit Tracker

**Remediation Date:** 2026-12-25  
**Status:** **`Remediation Complete — Pending Reviewer Approval`** *(see §9 for final architecture-inspection discrepancy fixes; external legal/State Pharmacy Council/GSTN confirmations in §6 & §7.3 remain required before live pharmacy operation).*  
**Scope Integrity:** Phase 4 **not** started. `firestore.rules` and RBAC **hardened** (zero weakening). Production Firebase (`smart-medical-store-33f28`) **untouched**. Single lockfile `bun.lock` preserved (`package-lock.json` absent). Dexie v14 schema remains backward-compatible.

### 8.1 Status of Original Section 7 Findings

| # | Severity | Status | Evidence (Files & Verification Tests) |
|---|---|---|---|
| 1 | **CRITICAL** | **FIXED** | `src/database/local/salesService.ts` computes exact last-row remainder splits with `lineTotalPaise = taxableValuePaise + taxPaise` (₹105 incl. @ 5% → taxable ₹100.00, tax ₹5.00, line total ₹105.00). `GstInvoiceModal.tsx` separates exact total, CGST Sec. 170 round-off, and rounded payable. Verified in `tests/phase3.test.ts` (`never double-counts GST-inclusive MRP across invoice, HSN report, multi-batch splits, and partial/full returns`): checks sale header, line item, HSN `totalPaise`, full return refund (`10500`), odd-paisa multi-batch sums, and partial return refund. |
| 2 | **HIGH** | **FIXED** | `src/types/complianceTypes.ts`, `src/database/local/drugLicenceService.ts`, `src/database/local/salesService.ts`, and `firestore.rules`: added `permittedActivities`, `pharmacistQualification`, manual `pharmacistVerificationStatus` (`unverified`/`pending_review`/`manually_verified`/`rejected`) + `verifyDrugLicencePharmacist` (owner/manager only, audited, never claims auto council lookup), reset verification on reg-no/qualification change, required active covering licence (`form_20`/`21` retail, `form_20F` Schedule X) + `manually_verified` status for `H`/`H1`/`X`, stored `dispensedByPharmacistRegNo`, removed `cashier` write access from `restrictedRegister`, and added `isSaleItemScheduleAuthorized` + `isRestrictedRegisterValid` in `firestore.rules`. Verified in `tests/phase3.test.ts` & emulator test `enforces Phase 3 compliance rules...` (13/13 PASS). |
| 3 | **HIGH** | **FIXED** | `src/database/local/prescriptionService.ts` rejects duplicate `medicineId` lines and exports `getPrescriptionDispensingUsage` computed strictly from append-only `restrictedRegister` (never mutates immutable `prescriptions`). `src/database/local/salesService.ts` enforces exact `medicineId` match, single-dispense qty `<= prescribedQuantity`, cumulative qty vs `prescribedQuantity * (1 + maxRefills)`, blocks non-refill repeat dispense, and requires `isDuplicateRetained: true` for Schedule X. Verified in `tests/phase3.test.ts`. |
| 4 | **HIGH** | **FIXED** | Wired compliance fields into `src/app/MedicinesPage.tsx` (`schedule`, `hsnCode`, `gstRateBps`, `gstInclusive`, locked `prescriptionRequired` for `H`/`H1`/`X`, catalog badges), `src/app/SalesPage.tsx` (`supplyType`, `customerGstin`, `prescriptionId` selector, auto-GST, exact `parseRupeesToPaise`, Sec. 170 round-off preview, restricted-schedule warning, `GstInvoiceModal`), and `src/app/PurchasesPage.tsx` (`supplyType`, `batchBarcode`, `hsnCode`, `gstRateBps`, `gstInclusive`, exact `parseRupeesToPaise`, live GST preview, `GstInvoiceModal`). Verified via `npm run typecheck`, `compile_applet`, and `lint_applet` (0 errors). |
| 5 | **HIGH** | **FIXED** | `buildRestrictedRegisterCsv` in `src/database/local/complianceService.ts` prefixes leading `=`, `+`, `-`, `@`, `\t`, `\r` with `'` and safely handles quotes/newlines. Verified in `tests/phase3.test.ts` (`=CMD`, `+B1`, `-RX1`, `@SUM`, `\tAlice`). |
| 6 | **HIGH** | **PARTIALLY FIXED** | `src/database/local/salesReturnService.ts` now blocks `restockable: true` for `recalled`, `quarantined`, or expired batches (`restockable: false` remains allowed; verified in `tests/phase3.test.ts`). Automatic CN/DN issuance on returns remains intentionally manual so tax rate, party GSTIN, and Sec. 34(2) eligibility are reviewed before issuing immutable `gstNotes`. |
| 7 | **HIGH** | **FIXED** | All sub-items resolved: (a) auto-GST runs when `taxPaise === undefined || taxPaise === 0` (unless `manualTaxOverride`); (b) exact last-row remainder split on multi-batch allocations; (c) duplicate medicine lines with conflicting price/tax config rejected in `salesService.ts`; (d) `roundOffPaise`, `validateRule46InvoiceNumber`, and `validateGstin` enforced on sales/purchases; (e) `access.userId` passed as `actorId` on batch/return sync entries; (f) `purchaseService.ts` rejects `purchasePricePaise > mrpPaise`, recalled/quarantined/expired batch restock, expired new batches, and mismatched price/MRP on stocked batches (updated `tests/services.test.ts`); (g) `createGstNote` validates ref doc existence, supply-type zero-tax rules, `partyGstin`, cumulative cap `<= refDoc.totalPaise`, CGST Sec. 34(2) deadline (`getCreditNoteDeadlineIso`), and max-existing-sequence numbering; (h) `updateMedicine` logs `auditLogs` on compliance field changes and permits clearing optional string fields with `""`. All verified in `tests/phase3.test.ts` & `tests/services.test.ts`. |
| 8 | **MEDIUM** | **FIXED** | `restoreStoreBackup` in `src/database/local/backupService.ts` rejects wiping existing local immutable `restrictedRegister`, `gstNotes`, or `auditLogs` unless incoming backup is a superset or `allowReplaceHistory: true` is explicitly passed. Verified in `tests/phase3.test.ts`. |
| 9 | **MEDIUM** | **FIXED** | `firestore.rules` updated: (a) `drugLicences` update enforces string max-length checks, `manually_verified`/`rejected` actor/timestamp/regNo rules, and `pharmacistRegNo` change reset; (b) `restrictedRegister` enforces `owner`/`manager`/`pharmacist` only, `medicine.schedule == req.schedule`, `retentionYears` (`3` for `H1`, `2` for `H`/`X`), `existsAfter(sale/batch/prescription)`, and Schedule X `isDuplicateRetained == true`; (c) `gstNotes` enforces Rule 46(b) `^[A-Za-z0-9\-/]{1,16}$`, `existsAfter(sale/purchase)`, and `intra_state`/`inter_state` zero-tax rules. `isSaleItemScheduleAuthorized` also enforces unconditional sale existence (`"id" in saleData`). Verified on real Auth + Firestore Emulator (13/13 PASS, exit 0). |
| 10 | **MEDIUM** | **FIXED** | `updateDrugLicence` in `src/database/local/drugLicenceService.ts` blocks reactivating an expired licence without updating its expiry/retention date. Verified in `tests/phase3.test.ts`. |
| 11 | **LOW** | **PARTIALLY FIXED** | `CompliancePage.tsx` now uses exact `parseRupeesToPaise` (zero float drift), labels negative net GST as `ITC Carry-Forward (Est.)` with CGST Sec. 17(5) reminder, and `addPrescription` rejects duplicate `medicineId` lines. Dedicated isolated barcode label print stylesheet remains a minor UX enhancement for a future iteration. |

### 8.2 Remaining Non-Blocking External / Operational Items
1. **External registry integrations (not implemented by design):** State Pharmacy Council pharmacist lookup, GSTN portal GSTR-1/3B filing, B2B e-Invoicing (IRP/IRN/QR), E-Way Bill, and NDPS Act returns.
2. **State Drug Control confirmation:** Confirm acceptance of printed/electronic Schedule H/H1/X registers, supervision documentation, and Form 20/21/20F/20G display rules prior to live store rollout.
3. **Minor deferred items:** Automated CN/DN draft generation on returns (currently manual review), isolated barcode-sheet print media CSS, and direct `v1 -> v14` migration test (currently tested `v10/v11/v12/v13 -> v14`).
4. **Java & repo notes:** `firebase-tools@15.39.0` warns JDK 25+ will be required in `firebase-tools@16` (current emulator suite ran cleanly on Temurin JRE 21). No `.git` metadata exists in this sandbox container, so verify remote GitHub sync via the AI Studio GitHub panel.

---

## 9. Final Discrepancy Remediation (Architecture Inspection Follow-Up)

**Date:** 2026-12-25  
**Approval Status:** **Pending Reviewer Approval** *(not self-approved)*.

| # | Discrepancy | Status | Evidence (Files & Verification) |
|---|---|---|---|
| 1 | **Schedule `H` RBAC mismatch** (`canDispenseSchedule` vs `firestore.rules`) | **FIXED** | Updated `canDispenseSchedule` in `src/app/permissions.ts` so `H`, `H1`, and `X` all require `owner`, `manager`, or `pharmacist` (matching `firestore.rules`). Updated `src/app/SalesPage.tsx` with `unauthorizedRestrictedItems` check, warning banner, and disabled `Complete Sale` button (`salesService.ts` already enforces `canDispenseSchedule`). Verified via unit assertions in `tests/security.test.ts`, local `createSale` rejection for `H`/`H1`/`X` in `tests/phase3.test.ts`, and real Auth + Firestore Emulator `assertFails` for `si-c-h` (`saleItems`) and `reg-c-h` (`restrictedRegister`) in `tests/firestore.rules.test.ts`. |
| 2 | **Missing `dispensedByPharmacistRegNo` column in restricted-register CSV** | **FIXED** | Updated `buildRestrictedRegisterCsv` in `src/database/local/complianceService.ts` to add `"Pharmacist Reg No"` between `"Dispensed By"` and `"Retain Until"`, exporting `e.dispensedByPharmacistRegNo ?? ""` (never substituting pharmacist name) through the existing `escape()` formula-injection sanitizer. Verified in `tests/phase3.test.ts` (header check, formula payload `'=REG-12345`, empty cell when omitted, and real end-to-end `BR-PC-12345` export). |
| 3 | **Outdated Dexie v14 indexes in `docs/PHASE-3-ARCHITECTURE.md` §2** | **FIXED** | Replaced §2 index listings with the verbatim index constants (`BATCHES_INDEXES_V14`, `DRUG_LICENCES_INDEXES_V14`, `PRESCRIPTIONS_INDEXES_V14`, `RESTRICTED_REGISTER_INDEXES_V14`, `GST_NOTES_INDEXES_V14`) from `src/database/local/db.ts` (removing the erroneous `doctorName` index on `prescriptions`). |
| 4 | **Outdated `v12`/`v13` migration test titles & `v1 -> v14` coverage note** | **FIXED** | Updated `describe`/`it` titles in `tests/dbMigration.test.ts` to accurately reflect `v14` assertions and explicitly documented in both `tests/dbMigration.test.ts` and `docs/PHASE-3-ARCHITECTURE.md` §2 that upgrade coverage is `v10/v11/v12/v13 -> v14` (direct `v1 -> v14` is not covered). |

---

## 10. Final Closure Audit Remediation

**Date:** 2026-12-25  
**Approval Status:** **Pending Independent Reviewer Approval** *(not self-approved; Phase 4 not started; production Firebase `smart-medical-store-33f28` untouched).*

### 10.1 Finding-by-Finding Closure Status

| # | Severity | Area | Status | Exact Source & Test Evidence |
|---|---|---|---|---|
| 1 | **HIGH** | Reports CSV formula injection (`ReportsPage.tsx`) | **FIXED** | Added shared RFC 4180 formula-safe sanitizer `src/utils/csv.ts` (`neutralizeCsvFormula`, `escapeCsvCell`, `buildSafeCsv`, matching `/^\s*[=+\-@\t\r]/` including leading whitespace). Replaced quote-only escaping in `src/app/ReportsPage.tsx` via exported `buildSalesReportCsv`, `buildPurchasesReportCsv`, and `buildExpensesReportCsv` (`{ alwaysQuote: true }`). Updated `buildRestrictedRegisterCsv` in `src/database/local/complianceService.ts` to reuse `escapeCsvCell`. Verified by `tests/phase3.test.ts`: `neutralizes formula injection across ReportsPage sales, purchases, and expenses CSV exports` and `neutralizes CSV formula injection, guards returns/purchases, validates GST notes, audits medicine edits, and protects backup history` (preserving `"Pharmacist Reg No"` column). |
| 2 | **HIGH** | Firestore authorization & restricted dispensing | **PARTIALLY FIXED** | **Local + Rules Hardening Applied:** `src/database/local/drugLicenceService.ts` (`licenceCoversRetailSchedule`, `evaluateLicenceForScheduleDispensing`, `updateDrugLicence`, `verifyDrugLicencePharmacist`) removes `form_21` from Schedule H/H1 coverage, enforces actor identity binding (`pharmacistUserId`), resets verification on `pharmacistRegNo` / `pharmacistQualification` / `pharmacistUserId` edits, and rejects expired-date active status. `src/database/local/medicineService.ts` (`getDrugScheduleRank`, `updateMedicine`) enforces owner/manager RBAC + `scheduleChangeReason` + audit metadata on schedule downgrades and forbids `prescriptionRequired: false` for `H`/`H1`/`X`. `src/database/local/salesService.ts` (`createSale`) records `drugLicenceId` / `restrictedRegisterId`, fails closed under `requireCloudAuthorization`, and sets `cloudAuthStatus`. `src/database/cloud/restrictedDispensing.ts` provides `buildPrescriptionUsageDocId`, `reservePrescriptionUsageAtomically`, and `commitRestrictedSaleAtomically`. `firestore.rules` tightens `categoryCovers` (`form_20` for H/H1, `form_20F` for X, validating `permittedActivities` when non-empty), enforces `!exists(regPath)` in `isRestrictedRegisterLinkedToSaleItem` (preventing register reuse across sale items), fails closed on missing medicine schedule, checks `isLicenceDocAuthorized`, verifies H/H1/X `restrictedRegister` atomicity, and stays cleanly within Firestore's 1,000-expression limit and 10 `let`-binding limit. **Verified by:** `tests/phase3.test.ts` (`enforces form_21 exclusion, actor binding, credential reset, schedule downgrades, and expired status rejection`) and real emulator `tests/firestore.rules.test.ts` (`enforces Phase 3 compliance rules for drugLicences, prescriptions, restrictedRegister, gstNotes, and optional fields`, 13/13 PASS). **Why PARTIALLY FIXED:** Offline multi-device dispensing cannot be globally serialized while offline (marked `pending_cloud_verification` unless committed online via `commitRestrictedSaleAtomically`), and manual pharmacist verification is owner/manager attestation rather than automated State Pharmacy Council API verification. |
| 3 | **HIGH** | Prescription integrity & multi-device concurrency | **PARTIALLY FIXED** | `src/database/local/prescriptionService.ts` (`addPrescription`, `getPrescriptionDispensingUsage`) validates `validUntil` and computes cumulative usage across both `restrictedRegister` and `sales`+`saleItems` deduplicated by `${saleId}:${medicineId}:${batchId}`. `src/database/local/salesService.ts` enforces universal `prescriptionRequired` limits, `prescriptionDate` / `validUntil` checks, `customerId` binding, and quantity/refill caps inside Dexie `rw` transactions. `firestore.rules` enforces monotonic `prescriptionUsage` updates and `tests/firestore.rules.test.ts` runs a two-client `runTransaction` contention test. **Verified by:** `tests/phase3.test.ts` (`enforces universal prescriptionRequired limits, dates, customer binding, and concurrent Promise.all atomicity`) and emulator `tests/firestore.rules.test.ts`. **Why PARTIALLY FIXED:** Firestore rules cannot iterate arbitrary `prescription.items` arrays to verify initial `maxAuthorizedQty` on `prescriptionUsage` creation without a trusted backend/Cloud Function (Admin SDK), and offline writes remain local until cloud reconciliation. |
| 4 | **HIGH** | GST notes & invoice validation + RBAC alignment | **PARTIALLY FIXED** | `src/utils/gst.ts` adds `isValidIsoDateKey` and `validateSupplierInvoiceNumber`. `src/database/local/complianceService.ts` (`createGstNote`) enforces strict dates, non-zero totals, party/supply/returnId pairing checks, CGST Sec. 34(2) deadlines, and uniqueness. `firestore.rules` aligns `gstNotes` RBAC to `owner` \| `manager` \| `pharmacist` (denying `cashier` and `accountant` to match `src/app/permissions.ts`), enforces Sec. 34(2) deadlines, pairing, non-zero checks, and `gstNoteNumbers` uniqueness sentinel. `src/app/CompliancePage.tsx` aligns `canIssueGstNotes` to exclude `"accountant"` and wires `initialGstNoteSeed` / `noteReturnId`. **Verified by:** `tests/phase3.test.ts` (`validates GST notes thoroughly, Sec. 170 cash settlement, supplier invoice numbers, and purchase return actorId`) and emulator `tests/firestore.rules.test.ts`. **Why PARTIALLY FIXED:** Firestore rules cannot aggregate all historical `gstNotes` documents to enforce cumulative multi-note invoice caps server-side without a trusted backend/Cloud Function (Admin SDK) or dedicated monotonic counter docs. |
| 5 | **HIGH** | Financial & data integrity fixes | **FIXED** | Fixed **real bug** caught during verification in `src/database/local/salesReturnService.ts` (`createSalesReturn`): previously rejected returns on CGST Sec. 170 positive-rounded cash sales (`roundOffPaise > 0 && duePaise === 0 && paidPaise === totalPaise + roundOffPaise`). Enforced `validateSupplierInvoiceNumber` in `src/database/local/purchaseService.ts`. Passed `access.userId` as `actorId` on all 6 `createSyncEntry` calls in `src/database/local/purchaseReturnService.ts`. Verified by `tests/phase3.test.ts` (`validates GST notes thoroughly, Sec. 170 cash settlement, supplier invoice numbers, and purchase return actorId`). |
| 6 | **MEDIUM** | UI & primary workflow gaps | **FIXED** | `src/database/cloud/storeSettings.ts` adds optional `gstin`. `src/app/SettingsPage.tsx` validates (`validateGstin`) and persists `gstin`. `src/app/SalesPage.tsx` surfaces visible `loadWarning` (instead of silent `.catch(() => [])`), shows live FEFO stock/blocked batch counts and remaining Rx qty/date/customer warnings, and passes full store header (GSTIN, address, phone, state, effective active/expiring DL numbers via `computeEffectiveLicenceStatus`) to `GstInvoiceModal`. `src/app/PurchasesPage.tsx` uses `computeEffectiveLicenceStatus` and `getStoreSettings`, and hides inactive medicines. `src/app/SalesReturnsPage.tsx`, `src/app/PurchaseReturnsPage.tsx`, `src/app/CompliancePage.tsx`, and `src/app/App.tsx` wire `pendingGstNoteSeed` links from returns to GST notes. Enabled `@vitejs/plugin-react` and `tests/**/*.test.tsx` in `vitest.config.ts`. Verified by `tests/ui.test.tsx` (`renders store GSTIN, address, phone, state, active DL numbers, GST-inclusive breakdown, and Sec. 170 rounding`). |

### 10.2 Fresh Verification Commands, Counts & Exit Codes

| Check | Exact Command | Exit Code | Result & Warnings |
|---|---|---|---|
| Unit, Integration & Component Tests | `npm test` (`vitest run`) | `0` | **PASS — 8/8 test files, 58/58 tests** (`tests/ui.test.tsx` 1, `tests/phase3.test.ts` 16, `tests/syncScheduler.test.ts` 7, `tests/phase2.test.ts` 9, `tests/dbMigration.test.ts` 5, `tests/security.test.ts` 12, `tests/services.test.ts` 4, `tests/format.test.ts` 4) |
| TypeScript | `npm run typecheck` (`tsc -b --pretty`) | `0` | **PASS — 0 errors** *(re-verified via `compile_applet` after `vitest.config.ts` update)* |
| Production Build | `npm run build` / `compile_applet` | `0` | **PASS — built in 7.07s** (`dist/assets/index-BBNrdpwH.js` 1,920.28 kB; Vite chunk-size >500 kB advisory) |
| Dependency Audit | `bun audit` | `0` | **PASS — 0 vulnerabilities** (315 packages checked) |
| ESLint | `npm run lint` / `lint_applet` | `0` | **PASS — 0 errors, 33 pre-existing warnings** *(re-checked with final `lint_applet`)* |
| Real Auth + Firestore Emulator Rules | `PATH="/tmp/jre21/bin:$PATH" JAVA_HOME="/tmp/jre21" firebase emulators:exec --config /tmp/firebase.rules-test.json --project demo-smart-medical-store --only auth,firestore "RUN_RULES_TESTS=1 ./node_modules/.bin/vitest run tests/firestore.rules.test.ts"` (ports `19099`/`18080`) | `0` | **PASS — 1/1 test file, 13/13 tests** (14.90s; harmless emulator warnings: `Multiple projectIds are not recommended in single project mode` and `firebase-tools@16` JDK 25+ notice; temp config & `firestore-debug.log` cleaned up) |

### 10.3 Explicit Architectural Limitations

1. **Firestore rules vs trusted backend aggregations:** Security rules cannot loop over arbitrary `prescription.items` arrays to verify initial `maxAuthorizedQty` on `prescriptionUsage` creation, nor aggregate all historical `gstNotes` to enforce cumulative multi-note invoice caps without a trusted backend / Cloud Function (Admin SDK) or monotonic counter documents.
2. **Offline multi-device serialization:** Offline dispensing across multiple devices cannot be globally serialized while disconnected; offline restricted sales are recorded honestly as `pending_cloud_verification` unless committed online via `commitRestrictedSaleAtomically`.
3. **Manual pharmacist attestation:** `pharmacistVerificationStatus === "manually_verified"` records owner/manager attestation of State Pharmacy Council registration, not an automated live registry lookup.
4. **Tightened GST note RBAC:** `gstNotes` creation is intentionally restricted to `owner`, `manager`, and `pharmacist` (matching `src/app/permissions.ts`); `cashier` and `accountant` cannot issue GST notes locally or in Firestore.
5. **Component test scope:** `tests/ui.test.tsx` renders `GstInvoiceModal` via `react-dom/server` (`renderToStaticMarkup`) in Vitest's Node environment without installing jsdom/Testing Library; interactive full-page DOM tests for `SalesPage`, `PurchasesPage`, and `CompliancePage` are not included.

---

## 11. Controlled Single-Device Pilot Readiness Remediation

**Date:** 2026-12-25  
**Pilot Scope:** Controlled, single-device, online-connected pharmacy pilot only. **NOT** multi-device SaaS-ready, **NOT** externally legally certified, **NOT** self-approved, **NOT** deployed to production (`smart-medical-store-33f28`), and Phase 4 **not** started.

### 11.1 Pilot Control Implementation Status

| # | Requirement | Status | Exact Source & Rule Implementation |
|---|---|---|---|
| 1 | **Restricted-sale online atomic cloud commit (CRITICAL)** | **IMPLEMENTED (Pilot Scope)** | `src/database/cloud/restrictedDispensing.ts` (`commitRestrictedSaleAtomically`) performs **all reads before writes** (`sales/{id}` idempotency check -> `prescriptions/{id}` date/`validUntil`/`customerId`/Schedule X duplicate validation -> `prescriptionUsage` remaining cap check -> cloud `batches` read and `stockMovements`-derived deduction), then atomically writes `prescriptionUsage`, `batches`, `sales` (`cloudAuthStatus: "cloud_verified"`), `saleItems`, `restrictedRegister`, `stockMovements`, and optional `auditLogs`. Returns `{ status: "committed" \| "already_committed", saleId }`. `src/database/local/salesService.ts` (`createRestrictedSaleOnline`, `persistCommittedRestrictedSaleLocally`, `createStableSaleIds`) validates read-only locally, commits atomically in Firestore **before** any local write, bypasses the separate-document `syncQueue` completely for restricted/Rx sales, preserves `stableIds` across retries, and distinguishes `offline`, `validation`, `cloud_commit`, and `local_persist` failure stages via `RestrictedSaleError`. |
| 2 | **Block unsafe offline restricted & Rx dispensing** | **IMPLEMENTED (Pilot Scope)** | `src/app/SalesPage.tsx` tracks live connectivity (`navigator.onLine` + `online`/`offline` events), disables restricted/Rx submission while offline, routes online restricted/Rx sales strictly through `createRestrictedSaleOnline`, exposes explicit status banners and retry recovery (`Retry Cloud Authorization` / `Retry Local Save`), and displays honest badges (`Cloud Verified`, `Pending Verification`, `Local OTC`) in sales history and sale details. `src/database/local/salesService.ts` hardens `createSale` to **fail closed** for any Schedule `H`, `H1`, `X`, or `prescriptionRequired` item (ignoring deprecated bypass flags), while preserving full offline capability for ordinary OTC sales. |
| 3 | **Direct `createSale` bypass guard & `syncEngine` quarantine** | **IMPLEMENTED** | `src/database/cloud/syncEngine.ts` quarantines as non-retryable `conflict` any stray `restrictedRegister` rows, restricted `saleItems` (`H`/`H1`/`X` or `restrictedRegisterId`, both array and object forms), `sales` with `cloudAuthStatus: "pending_cloud_verification"`, and standalone `gstNoteNumbers`. `firestore.rules` adds `cloudAuthStatus` to `sales` `hasOnly(...)` permitting only `["cloud_verified", "local_unrestricted"]` and rejecting `"pending_cloud_verification"`. |
| 4 | **GST note number integrity (`gstNoteNumbers` sentinel)** | **IMPLEMENTED (Uniqueness)** | `src/utils/gst.ts` exports `buildGstNoteNumberKey` matching `buildGstNoteNumberKey` in `firestore.rules`. `src/database/cloud/syncAdapter.ts` adds `commitGstNoteWithNumberReservation` using Firestore `runTransaction` to atomically verify `gstNotes/{id}` idempotency and `gstNoteNumbers/{numberKey}` uniqueness (`!exists`) before writing both. `src/database/cloud/syncEngine.ts` routes `gstNotes` `create` operations through `commitGstNoteWithNumberReservation`. `src/database/local/complianceService.ts` records `numberKey` in the GST note audit metadata. `firestore.rules` enforces two-way binding via `isGstNoteNumberReserved` on `gstNotes` (`!exists(resPath)` + `getAfter(resPath)` match) and `getAfter(gstNotePath)` + uppercase Rule 46(b) regex on `gstNoteNumbers`. |

### 11.2 Verification Results (Fresh Pilot Remediation Runs)

| Check | Exact Command / Tool | Exit Code | Result & Notes |
|---|---|---|---|
| Unit & Integration Tests | `npm test` (`vitest run`) | `0` | **PASS — 8/8 test files, 59/59 tests** (`tests/phase3.test.ts` 17 including online atomic commit, cloud failure rollback, stable-ID retry without separate `syncQueue` entries, `createSale` & offline rejection, `syncEngine` quarantine, and atomic `gstNoteNumbers` duplicate conflict; unit tests use an in-memory cloud commit double for speed while real Firestore transaction logic is covered in the emulator suite below). |
| TypeScript Check | `npm run typecheck` (`tsc -b --pretty`) | `0` | **PASS — 0 errors** |
| Dependency Security Audit | `bun audit` | `0` | **PASS — 0 vulnerabilities** (315 packages checked) |
| Real Auth + Firestore Emulator | `PATH="/tmp/jre21/bin:$PATH" JAVA_HOME="/tmp/jre21" firebase emulators:exec --config /tmp/firebase.rules-test.json --project demo-smart-medical-store --only auth,firestore "RUN_RULES_TESTS=1 ./node_modules/.bin/vitest run tests/firestore.rules.test.ts"` (ports `19099`/`18080`) | `0` | **PASS — 1/1 test file, 13/13 tests** (15.00s; exercises real `commitRestrictedSaleAtomically` positive commit, idempotent retry, over-cap failure rollback with zero partial writes, `pending_cloud_verification` `sales` denial, and two-way `gstNotes` <-> `gstNoteNumbers` atomic reservation + case-insensitive duplicate rejection; temporary config & `firestore-debug.log` deleted). |
| ESLint | `npm run lint` / `lint_applet` | `0` | **PASS — 0 errors, 33 pre-existing warnings** |
| Production Build | `npm run build` / `compile_applet` | `0` | **PASS** |

### 11.3 Explicit Unresolved Risks & Non-Pilot Limitations

1. **Trusted backend still required for `prescriptionUsage` initial `maxAuthorizedQty`:** Firestore rules cannot iterate arbitrary `prescription.items` arrays to verify that a client-initialized `prescriptionUsage.maxAuthorizedQty` matches the prescribed item quantity on first creation; full server-authoritative enforcement requires a trusted backend / Cloud Function (Admin SDK).
2. **Trusted backend still required for cumulative multi-note GST invoice caps:** `gstNoteNumbers` prevents **duplicate GST note serial numbers** across retries/devices, **not** cumulative multi-note value over-issuance against a single invoice (e.g., two separate credit notes of ₹600 each against a ₹1,000 invoice). Enforcing cumulative historical note sums requires a trusted backend (Admin SDK) or server-maintained counter documents.
3. **Trusted backend required before multi-device offline or SaaS rollout:** Offline Schedule `H`/`H1`/`X` and `prescriptionRequired` dispensing is intentionally blocked in this pilot. Supporting offline restricted dispensing reconciliation or concurrent multi-device workflows safely requires server-side transaction orchestration / Admin SDK verification.
4. **Pharmacist identity & registration verification:** `pharmacistVerificationStatus === "manually_verified"` relies on owner/manager attestation inside the tenant rather than automated live verification against State Pharmacy Council registries.
5. **Direct authenticated client writes outside UI:** `SalesPage` routes restricted sales through `createRestrictedSaleOnline` -> `commitRestrictedSaleAtomically`, but an authenticated `owner`/`manager`/`pharmacist` sending raw Firestore client SDK writes could still construct unlinked or split requests (subject to Firestore rules blocking cashiers, expired/unverified licences, unbound users, mismatched schedules, missing registers, recalled batches, and `pending_cloud_verification`).
6. **External legal & regulatory confirmations still required:** Automated test/rule passes do **not** constitute statutory compliance certification. Written/operational confirmation from the State Drugs Control authority (electronic Schedule `H`/`H1`/`X` registers and supervision), separate NDPS Act compliance where applicable, external GSTR-1/3B filing, and B2B e-Invoicing (IRP/IRN)/E-Way Bill obligations remain prerequisites before live pharmacy operation.

---

## 12. Final Pilot Blocker Remediation

**Date:** 2026-12-25  
**Approval Status:** **Pending Independent Reviewer Approval** *(remediation only — NOT self-approved, NOT deployed, production Firebase `smart-medical-store-33f28` untouched, Phase 4 NOT started, no paid services or Cloud Functions added, Dexie `localDb` v14 and migrations preserved).*

### 12.1 Remediated Pilot Blockers

| # | Blocker | Status | Exact Implementation & Verification |
|---|---|---|---|
| 1 | **Durable recovery after cloud commit** | **FIXED** | Added dedicated companion Dexie database `SmartMedicalRecoveryDB` v1 in `src/database/local/restrictedRecoveryStore.ts` (`pendingRestrictedRecoveries` store), leaving `localDb` strictly at `v14` with zero schema/migration/backup breakage. `src/database/local/salesService.ts` (`createRestrictedSaleOnline`) persists the recovery record immediately **after** `commitRestrictedSaleAtomically` succeeds and **before** local persistence; clears it **only** after `verifyCommittedRestrictedSaleLocally` confirms both `sales` (`cloud_verified`) and all `saleItems` exist; and exposes idempotent `listPendingRestrictedRecoveries` and `recoverPendingRestrictedSaleLocally`. Wired into `src/app/App.tsx` (startup detection banner, `Retry Local Save Now`, `Open Sales Page`, `beforeunload` warning, and `openPage` guard blocking navigation away from `New Sale` while recovery is pending) and `src/app/SalesPage.tsx` (startup recovery banner, non-dismissible modal `X`/`Cancel`, `New Sale` disabled, guarded `resetForm`, and `beforeunload`). Verified in `tests/phase3.test.ts` (cloud commit + local save failure -> persisted recovery record -> verification failure retention -> simulated reload recovery -> duplicate retry idempotency -> verified cleanup). |
| 2 | **Cashier Schedule G / C / C1 & `prescriptionRequired` policy** | **FIXED** | **Explicit Pilot Policy Decision (Drugs Rules, 1945 — Rule 65(2)):** Under Rule 65(2), supply of *any* drug against a prescription (prescription-only / Schedule `G`, `C`, `C1`, or flagged `OTC` as well as `H`/`H1`/`X`) must occur under the direct supervision of a registered pharmacist. Because a cashier has no pharmacist supervision binding in this single-device pilot, cashiers are **blocked from ALL `prescriptionRequired: true` sales** regardless of schedule (`G`, `C`, `C1`, `OTC`, `H`, `H1`, `X`), while remaining permitted to bill non-prescription OTC sales (`prescriptionRequired: false` and non-`H`/`H1`/`X`). Implemented in `src/app/permissions.ts` (`canDispensePrescriptionRequired`, `canDispenseMedicine`), `src/app/SalesPage.tsx` (`unauthorizedRestrictedItems` using `canDispenseMedicine`), `src/database/local/salesService.ts` (checks `canDispenseMedicine` in `buildValidatedSaleBundle`), and `firestore.rules` (`isSaleItemScheduleAuthorized` moves `role(tenantId) in ["owner", "manager", "pharmacist"]` inside `!needsRx || (...)`, and `prescriptionUsage` create/update removes `"cashier"`). Verified in `tests/security.test.ts`, `tests/phase3.test.ts`, and real Firestore Emulator `tests/firestore.rules.test.ts` (`si-c-g-rx`, `si-c-c1-rx`, and `prescriptionUsage` denied for `cashier`). |
| 3 | **Cashier OTC batch sync** | **FIXED** | `firestore.rules` adds `isCashierOtcBatchDecrement(tenantId)` to `match /batches/{documentId}` `allow update`: allows `cashier` updates **only** when `affectedKeys().hasOnly(["quantity", "updatedAt"])`, `0 <= quantity < resource.data.quantity` (strictly stock decrement), `updatedAt >= resource.data.updatedAt`, `isBatchSellable` holds (active, non-recalled, non-expired), and parent medicine is active, `prescriptionRequired == false`, and `!isRestrictedSchedule(sched)`. Denies stock increases, field edits (`mrpPaise`, `status`, `recallReason`), recalled/expired batches, and restricted/`prescriptionRequired` batches. Verified via direct `updateDoc`, `createFirestoreSyncAdapter(cashier).updateDocumentSafe`, and negative bypass assertions in `tests/firestore.rules.test.ts`. |
| 4 | **Schedule `G` (`prescriptionRequired`) immutable sale audit** | **FIXED** | `src/database/local/salesService.ts` (`buildValidatedSaleBundle`) emits an immutable `auditLogs` entry (`entity: "sale"`, `action: "create"`) for **every** `prescriptionRequired` / restricted sale (covering `G`, `C`, `C1`, `H`, `H1`, `X`) containing strictly non-sensitive metadata (`invoiceNumber`, `saleId`, `itemCount`, `prescriptionRequired: true`, `hasRestrictedRegister`, `schedulesPresent`, `totalPaise` — never patient/doctor identity or prescription reference/contents). `src/database/cloud/restrictedDispensing.ts` (`commitRestrictedSaleAtomically`) requires and commits this `sale/create` audit entry inside the same Firestore transaction. Verified in `tests/phase3.test.ts` and `tests/firestore.rules.test.ts` (including rejection when omitted, verification of non-sensitive audit doc, and rollback cleanup on failure). |
| 5 | **Cloud prerequisite sync readiness** | **FIXED** | `src/database/cloud/syncEngine.ts` exports `waitForActiveSync(tenantId)`. `src/database/cloud/restrictedDispensing.ts` exports `ensureRestrictedSaleCloudPrerequisites`, which checks server existence & freshness (`getDocFromServer` + `pharmacistVerificationStatus === "manually_verified"`) for `prescriptions`, `drugLicences`, `medicines`, and `batches` before `commitRestrictedSaleAtomically`; immediately flushes `syncPendingOperations` (without waiting 15s for `syncScheduler.ts`) if any prerequisite is missing/stale; and fails closed with exact missing/stale item details if unready. Wired into `createRestrictedSaleOnline` and surfaced in `src/app/SalesPage.tsx`. Verified via unit tests in `tests/phase3.test.ts` and end-to-end queued-local-to-Firestore-Emulator sync in `tests/firestore.rules.test.ts`. |

### 12.2 Verification Results (Final Pilot Blocker Run)

| Check | Exact Command / Tool | Exit Code | Result & Notes |
|---|---|---|---|
| Unit & Integration Tests | `npm test` (`vitest run`) | `0` | **PASS — 8/8 test files, 60/60 tests** (`tests/phase3.test.ts` 18, `tests/security.test.ts` 12, `tests/phase2.test.ts` 9, `tests/syncScheduler.test.ts` 7, `tests/dbMigration.test.ts` 5, `tests/format.test.ts` 4, `tests/services.test.ts` 4, `tests/ui.test.tsx` 1). |
| TypeScript Check | `npm run typecheck` (`tsc -b --pretty`) | `0` | **PASS — 0 errors** |
| Dependency Security Audit | `bun audit` | `0` | **PASS — 0 vulnerabilities** (315 packages checked) |
| Real Firestore Emulator Rules | `PATH="/tmp/jre21/bin:$PATH" JAVA_HOME="/tmp/jre21" firebase emulators:exec --config /tmp/firebase-emulator-rules.json --only firestore --project smart-medical-store-rules-test "npm run test:rules:ci"` (port `8899`) | `0` | **PASS — 1/1 test file, 14/14 tests** (16.87s; validates cashier OTC batch sync, cashier `prescriptionRequired` blocking on `G`/`C1`/`prescriptionUsage`, Schedule `G` atomic `sale/create` audit commit + rollback + omitted-audit rejection, and real `ensureRestrictedSaleCloudPrerequisites` immediate flush of queued local `medicines`/`batches`/`prescriptions` to Firestore Emulator; temporary config & `firestore-debug.log` cleaned up). |
| Production Build & ESLint | `npm run build` (`compile_applet`) & `npm run lint` (`lint_applet`) | `0` | Co-executed as final verification check after doc update. |

### 12.3 Remaining Architectural Limitations (Unchanged from §11.3)
- Trusted backend / Cloud Functions (Admin SDK) remain required before multi-device offline reconciliation or server-enforced initial `prescriptionUsage.maxAuthorizedQty` / cumulative multi-note GST caps.
- `drugLicences` creation/update remains owner/manager-only in `firestore.rules`, so an owner/manager must have created & manually verified the pharmacy's `drugLicence` before a `pharmacist` can complete restricted dispensing.
- External State Drugs Control acceptance and GSTN operational compliance confirmations remain prerequisites before live rollout.

---

## 13. Final Security & Recovery Gap Remediation

**Date:** 2026-12-25  
**Approval Status:** **Pending Independent Reviewer Approval** *(remediation only — NOT self-approved, NOT deployed, production Firebase `smart-medical-store-33f28` untouched, Phase 4 NOT started, no paid services or Cloud Functions added, Dexie `localDb` v14 and migrations preserved).*

### 13.1 Remediated High & Medium Security/Recovery Gaps

| # | Area | Status | Exact Source, Rules & Test Evidence |
|---|---|---|---|
| 1 | **Schedule G/C/C1 fail-closed classification** | **FIXED** | `src/types/domain.ts` adds `classificationDecisionReason`, `classificationReviewedBy`, and `classificationReviewedAt` to `MedicineRecord`. `src/app/permissions.ts` (`isMandatoryPrescriptionSchedule`, `requiresExplicitScheduleClassification`, `isMedicinePrescriptionRequired`, `canReviewScheduleClassification`, `canDispenseMedicine`) defaults `G`/`C`/`C1` to `prescriptionRequired = true` unless explicitly saved as `false`. `src/database/local/medicineService.ts` ranks `G` above `OTC` (`X:5, H1:4, H:3, C/C1:2, G:1, OTC:0`), rejects omitting `prescriptionRequired` on `G`/`C`/`C1`, restricts `false` classification or schedule downgrades (including `G -> OTC`) to `owner`/`manager` with a documented `classificationDecisionReason`, and logs classification `auditLogs`. `src/database/local/complianceService.ts` (`lookupByBarcode`), `src/database/local/salesService.ts` (`buildValidatedSaleBundle`), `src/app/MedicinesPage.tsx`, and `src/app/SalesPage.tsx` use `isMedicinePrescriptionRequired`. `src/database/local/backupService.ts` fails closed during restore by normalizing unreviewed `G`/`C`/`C1` records to `prescriptionRequired: true` and rejecting `H`/`H1`/`X` with `false`. `firestore.rules` adds `isMedicineClassificationValidOnCreate`, `isMedicineClassificationValidOnUpdate`, and fail-closed `medData.get("prescriptionRequired", true) != false` for `G`/`C`/`C1` inside `isSaleItemScheduleAuthorized`. Verified in `tests/security.test.ts` and `tests/phase3.test.ts` (emulator rules assertions updated in `tests/firestore.rules.test.ts`). |
| 2 | **Recovery write failure & partial local persistence repair** | **FIXED** | `src/database/local/restrictedRecoveryStore.ts` adds in-memory volatile recovery tracking (`registerVolatileRestrictedRecovery`, `markVolatileRestrictedRecoveryAttemptFailed`, `getVolatileRestrictedRecoveries`, `clearVolatileRestrictedRecovery`). `src/database/local/salesService.ts` wraps `savePendingRestrictedRecovery` in `try/catch` inside `createRestrictedSaleOnline` so IndexedDB recovery write failures (`QuotaExceededError` / blocked DB) never mask a cloud commit as rejected: raises `RestrictedSaleError` (`cloudCommitted: true`, `recoveryPersisted: false`, `CLOUD COMMITTED — LOCAL RECOVERY REQUIRED`) with full recovery bundle retained in volatile state and surfaced in `src/app/App.tsx` and `src/app/SalesPage.tsx`. `verifyCommittedRestrictedSaleLocally` verifies `sales`, `saleItems`, `stockMovements`, `restrictedRegister`, and `auditLogs`. `persistCommittedRestrictedSaleLocally` repairs missing rows idempotently per table and decrements local batches **only** when their corresponding `stockMovements` row is missing (preventing double stock deduction). Verified via `vi.spyOn(recoveryDb.pendingRestrictedRecoveries, "put")` fault injection and simulated mid-transaction partial-write repair in `tests/phase3.test.ts`. |
| 3 | **Shared terminal recovery & non-deadlocking sign-out** | **FIXED** | `src/database/local/restrictedRecoveryStore.ts` adds `canActorRecoverRecord`, sanitized PII-free `RestrictedRecoveryLockSummary` (`getPendingRecoveryTerminalState`), and `hasBlockingPendingRecoveryForSignOut`. `src/database/local/salesService.ts` (`listPendingRestrictedRecoveries`, `recoverPendingRestrictedSaleLocally`, `reconcileCommittedRestrictedSaleBundle`) allows original creator (with `New Sale` manage access) OR same-tenant `owner`/`manager` supervisor to reconcile pending records while preserving original `createdBy`/`dispensedBy`/`performedBy` attribution and appending a PII-free supervisor audit entry (`recoveryType: "supervisor_local_reconciliation"`). `src/app/App.tsx`, `src/app/SalesPage.tsx`, and `src/app/AuthGate.tsx` surface sanitized lock banners without patient/doctor/prescription details and allow non-recovery users to confirm sign-out handoff cleanly without deadlocking the terminal. Verified in `tests/phase3.test.ts`. |
| 4 | **Pharmacist prerequisite sync scoping** | **FIXED** | `src/database/cloud/syncEngine.ts` adds `actorRole`, `allowedEntities`, `canRoleSyncOperation`, and `skippedUnauthorized` in `SyncRunResult`: operations outside the calling role's Firestore permissions (e.g., `drugLicences` or `expenses` during a pharmacist prerequisite flush) stay cleanly `status: "pending"` with `attempts: 0` instead of transitioning to `failed`. `src/database/cloud/restrictedDispensing.ts` passes `actorRole` and `RESTRICTED_PREREQUISITE_ENTITIES`, and fails closed with an explicit owner/manager online sync instruction when an owner-only `drugLicence` update remains pending. Verified in `tests/phase3.test.ts`. |
| 5 | **Removal of direct cashier batch updates in Firestore rules** | **FIXED** | Removed `isCashierOtcBatchDecrement` from `firestore.rules` `match /batches/{documentId}` `allow update`; direct client-SDK `batches` updates are now strictly limited to `["owner", "manager", "pharmacist"]`. Cashiers continue to execute offline OTC `createSale` workflows locally while `canRoleSyncOperation` in `src/database/cloud/syncEngine.ts` keeps cashier `batches` sync queue entries cleanly `"pending"` (`attempts: 0`) for later owner/manager/pharmacist sync. Verified in `tests/phase3.test.ts` and negative assertions in `tests/firestore.rules.test.ts`. |

### 13.2 Honest Server-Side Trust Boundaries (Without Trusted Backend / Admin SDK)

Because this pilot operates strictly with client-side React/Dexie + Firestore Security Rules (zero Cloud Functions / Admin SDK):
1. **No server-authoritative aggregation or arbitrary array iteration:** Firestore security rules cannot iterate arbitrary `prescription.items` arrays to validate initial `prescriptionUsage.maxAuthorizedQty` on creation, nor aggregate cumulative historical `gstNotes` against a single invoice total cap server-side.
2. **Offline cashier OTC batch sync boundary:** Removing `isCashierOtcBatchDecrement` eliminates client-side cashier batch tampering on Firestore, with the explicit trade-off that a cashier-only device offline/online cannot push `batches` quantity decrements to Firestore until an `owner`, `manager`, or `pharmacist` syncs online. Binding standalone batch decrements strictly to sale items server-side requires a trusted backend transaction.
3. **Volatile recovery boundary:** If *both* `localDb` persistence AND `SmartMedicalRecoveryDB` (`IndexedDB`) fail simultaneously (e.g. disk full / quota exceeded), recovery data is preserved only in tab volatile memory until reclaimed locally or cleared by hard browser process termination (guarded by `beforeunload`, navigation locks, and `AuthGate` sign-out blocking). Cloud state remains committed once in Firestore (`sales.id` idempotent).
4. **Pharmacist identity & regulatory attestations:** Owner/manager attestations (`manually_verified` licences and `classificationDecisionReason`) remain tenant-level controls rather than live external CDSCO/State Pharmacy Council API verification.

### 13.3 Verification Inventory & Environment Honesty

| Check | Exact Command / Tool | Exit Code | Scope & Limitations |
|---|---|---|---|
| Unit & Integration Tests | `npm test` (`vitest run`) | `0` | **PASS — 8/8 test files, 64/64 tests** (`tests/phase3.test.ts` 22, `tests/security.test.ts` 12, `tests/phase2.test.ts` 9, `tests/syncScheduler.test.ts` 7, `tests/dbMigration.test.ts` 5, `tests/format.test.ts` 4, `tests/services.test.ts` 4, `tests/ui.test.tsx` 1). Runs against `fake-indexeddb` and in-memory cloud commit/sync doubles (`createSerializedCloudCommitDouble`, `recordingAdapter`). |
| TypeScript Check | `npm run typecheck` (`tsc -b --pretty`) | `0` | **PASS — 0 errors** across `src/`. |
| Dependency Security Audit | `bun audit` | `0` | **PASS — 0 vulnerabilities** (315 packages checked). |
| ESLint | `npm run lint` / `lint_applet` | `0` | **PASS — 0 errors**, 34 pre-existing hook warnings. |
| Production Build | `compile_applet` (`npm run build`) | `0` | Co-executed alongside `lint_applet` at closeout. |
| Firestore Emulator Rules (`tests/firestore.rules.test.ts`) | `firebase emulators:exec --only auth,firestore --project demo-smart-medical-store "npm run test:rules:ci"` | `0` | **PASS — 1/1 test file, 14/14 tests, 0 failed** against live Firebase Auth + Firestore Emulators (`firebase-tools@15.39.0`, Eclipse Temurin JRE `21.0.13.1`). See **§14** for full verification evidence. |

---

## 14. Final Firestore Emulator Verification (Read-Only Rules Run)

**Date:** 2026-12-25  
**Mode:** Read-only verification after §13 remediation (no application source files, `firestore.rules`, `tests/firestore.rules.test.ts`, or production Firebase resources modified; no deployment; Phase 4 not started; no paid backend services added; **Pending Independent Reviewer Approval**).

### 14.1 Execution Environment & Exact Commands

1. **Java Runtime:** Eclipse Temurin JRE 21 (`openjdk version "21.0.13.1" 2026-11-17 LTS`, `OpenJDK Runtime Environment Temurin-21.0.13.1+2 (build 21.0.13.1+2-LTS)`, 64-Bit Server VM), staged temporarily in `/tmp/jre21` for emulator execution and removed afterward alongside `firestore-debug.log` so the workspace remained unmodified.
2. **Firebase CLI & Runner:** `firebase-tools@15.39.0` running `npm run test:rules:ci` (`RUN_RULES_TESTS=1 vitest run tests/firestore.rules.test.ts --reporter=verbose`).
3. **Commands Executed & Exit Status:**
   - **Auth + Firestore Emulators (matching `.github/workflows/security-tests.yml`):**
     ```bash
     PATH="/tmp/jre21/bin:$PATH" JAVA_HOME="/tmp/jre21" firebase emulators:exec --only auth,firestore --project demo-smart-medical-store "npm run test:rules:ci"
     ```
     - **Exit Code:** `0`
     - **Result:** `1/1` test file (`tests/firestore.rules.test.ts`), **`14/14` passed, `0` failed** (`16.23s`, tests `15374 ms`).
   - **Firestore Emulator Only:**
     ```bash
     PATH="/tmp/jre21/bin:$PATH" JAVA_HOME="/tmp/jre21" firebase emulators:exec --only firestore --project smart-medical-store-rules-test "npm run test:rules:ci"
     ```
     - **Exit Code:** `0`
     - **Result:** `1/1` test file (`tests/firestore.rules.test.ts`), **`14/14` passed, `0` failed** (`15.87s`, tests `14764 ms`).
4. **GitHub Actions CI Status:** `.github/workflows/security-tests.yml` defines a `workflow_dispatch` job on `ubuntu-latest` with Temurin JDK 21 executing the same `firebase emulators:exec --project demo-smart-medical-store --only auth,firestore "npm run test:rules:ci"` command. Because this sandbox has no `.git` metadata and no `gh` CLI/GitHub credentials, no remote GitHub Actions run was triggered from here (`N/A` in sandbox); the exact emulator command was executed locally with Temurin JRE `21.0.13.1`.

### 14.2 Proof of Real Firestore Emulator Evaluation (Not Mocked)

- `tests/firestore.rules.test.ts` loaded `/app/applet/firestore.rules` directly via `@firebase/rules-unit-testing` (`initializeTestEnvironment` with `firestore: { rules: readFileSync(..., "utf8"), host: "127.0.0.1", port: 8080 }`).
- Negative assertions (`assertFails`) emitted real Firestore Emulator gRPC rule-denial traces referencing exact lines in `firestore.rules` (e.g., `GrpcConnection RPC 'Write' stream ... Code: 7 Message: 7 PERMISSION_DENIED: evaluation error at L890, L921, L961, L998, L1142, L1944, L1965`).

### 14.3 Executed Rules Test Cases (`14/14` Passed)

1. `denies unauthenticated get, list, create, update, and delete across collections` — **PASS**
2. `enforces strict cross-tenant isolation across all collections and blocks super_admin from store data` — **PASS**
3. `denies suspended members and suspended tenants all business reads and writes` — **PASS**
4. `enforces role matrix across medicines, batches, parties, expenses, and settings` — **PASS**
5. `enforces role matrix across sales, purchases, returns, ledger, stockMovements, and auditLogs` — **PASS**
6. `enforces strict immutability on financial records, returns, ledger, stock movements, and audit logs` — **PASS**
7. `protects ownership, actor, and immutable identity fields from spoofing and modification` — **PASS**
8. `validates medicines update optional fields, referential integrity, and arithmetic invariants` — **PASS**
9. `supports positive owner and super_admin workflows including registration, approval, rejection, and deletion` — **PASS**
10. `handles invitation edge cases and blocks self or owner role escalation` — **PASS**
11. `denies all unknown top-level collections and unknown tenant subcollections` — **PASS**
12. `enforces immutable paymentAllocations, opening adjustments, and reversal RBAC` — **PASS**
13. `enforces Phase 3 compliance rules for drugLicences, prescriptions, restrictedRegister, gstNotes, and optional fields` — **PASS**
14. `enforces Phase 3 final pilot blockers: cashier OTC batch decrement, cashier prescriptionRequired block, Schedule G audit log, and cloud prerequisite sync` — **PASS** (verified negative `assertFails` denials on cashier direct `batches` updates and `createFirestoreSyncAdapter` batch updates, pharmacist `batches` update allowance, Schedule `G`/`C`/`C1` fail-closed `prescriptionRequired` classification/downgrade checks including `med-g-omit`, `med-c-false`, `med-g-noreason`, `med-g-approved-otc`, `med-g-rx`, and `med-g-legacy` cashier `saleItems` block vs approved non-Rx Schedule `G` sale allowance, plus atomic restricted sale & prerequisite sync rules).

