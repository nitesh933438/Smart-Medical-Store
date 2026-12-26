# Smart Medical Store — Phase 3 Architecture
## Indian Pharmacy Compliance (Offline-First, Multi-Tenant, Immutable)

**Date:** 2026-12-25  
**Scope:** Phase 3 remediation complete (Phase 1 and Phase 2 preserved; Phase 4 not started).  
**Environment:** No production deployment or production Firebase modifications performed.

---

## 1. Overview

Phase 3 adds Indian pharmacy statutory and operational workflows directly on top of the Phase 1 security layer and Phase 2 immutable ledger / idempotent offline-to-cloud sync engine:

1. **Drug Licence & Pharmacist Verification Management** (`drugLicenceService.ts`) — Form 20, 21, 20B, 21B, 20F, 20G, and state-specific licences; explicit `permittedActivities` (`retail_general`, `retail_schedule_h`, `retail_schedule_h1`, `retail_schedule_x`, `wholesale_general`, `wholesale_schedule_x`); Rule 63 5-year retention fee due date tracking; 60-day advance expiry/retention alerts; manual pharmacist credential verification workflow (`unverified` / `pending_review` / `manually_verified` / `rejected`, recording qualification, verifier UID, timestamp, note, and `auditLogs`); blocks reactivating expired licences without updating dates; resets verification to `unverified` whenever `pharmacistRegNo` or `pharmacistQualification` changes. *(Never claims automated State Pharmacy Council lookup.)*
2. **GST Management** (`src/utils/gst.ts`, `complianceService.ts`) — GSTIN mod-36 check-digit validation, configurable integer-bps tax rates (never a single hardcoded rate), HSN validation (4/6/8 digits), inclusive and exclusive integer-paise math, intra-state CGST+SGST & inter-state IGST, CGST Act Section 170 rounding (`roundOffPaise`, 50 paise boundary), Rule 46(b) `<=16`-character serial format, `parseRupeesToPaise` exact integer-string parser (zero float drift), `getCreditNoteDeadlineIso` (CGST Sec. 34(2): 30 November following end of FY), Financial Year (Apr–Mar) & date-range reporting.
3. **Medicine Legal Classification** (`medicineService.ts`, `complianceService.ts`, `permissions.ts`) — Supports Schedules `OTC`, `G`, `C`, `C1`, `H`, `H1`, `X`; auto-enforces `prescriptionRequired` for `H`, `H1`, `X`; restricts `H`, `H1`, and `X` dispensing to authorized `owner`, `manager`, or `pharmacist` with an active, covering, manually verified drug licence; audits compliance classification changes (`schedule`, `prescriptionRequired`, `hsnCode`, `gstRateBps`, `gstInclusive`).
4. **Prescription Management** (`prescriptionService.ts`) — Minimum Rule 65 statutory fields (no Aadhaar, no diagnosis history), duplicate-copy retention flag for Schedule X, rejects duplicate `medicineId` rows within a prescription, immutable append-only storage. Cumulative dispensing usage (`getPrescriptionDispensingUsage`) is derived strictly from append-only `restrictedRegister` rows without mutating `prescriptions`.
5. **Restricted Dispensing Register** (`salesService.ts`, `complianceService.ts`) — Created atomically with sales of Schedule `H`, `H1`, or `X` medicines; records statutory columns including `dispensedByPharmacistRegNo` and computes `retentionUntilDate` (`H1` = 3 years, `H`/`X` = 2 years); CSV formula-injection neutralization (`=`, `+`, `-`, `@`, `\t`, `\r` prefixed with `'`).
6. **FEFO Inventory, Recall Blocking & Purchase/Return Safety** (`complianceService.ts`, `salesService.ts`, `purchaseService.ts`, `salesReturnService.ts`) — First Expiry First Out selection excluding zero-quantity, expired, recalled, and quarantined batches; multi-batch partial dispensing with exact last-row remainder allocation; near-expiry (`<=30d`, `<=90d`) alerts; auditable recall/quarantine/reactivation actions; blocks restocking expired/recalled/quarantined batches on sales returns (`restockable: false` remains allowed); blocks purchasing into recalled/quarantined/expired batches, creating expired batches, `purchasePricePaise > mrpPaise`, or overwriting mismatched valuation on existing stocked batches.
7. **Barcode Management** (`src/utils/barcode.ts`, `CompliancePage.tsx`) — Deterministic internal GS1-200 EAN-13 generation, offline SVG bar rendering, camera `BarcodeDetector` (where supported with graceful fallback), USB HID rapid-burst keyboard detection, manual search fallback, fully offline lookup (batch barcode → medicine barcode → SKU).
8. **Primary Workflow Integration** (`MedicinesPage.tsx`, `SalesPage.tsx`, `PurchasesPage.tsx`, `GstInvoiceModal.tsx`) — Schedule/HSN/GST/inclusive fields wired into `MedicinesPage`; supply type, GSTIN, prescription selector, auto-GST fields, exact rupee parsing, Section 170 round-off preview, restricted-schedule warning banner, and `GstInvoiceModal` trigger wired into `SalesPage` and `PurchasesPage`. Printable/downloadable HTML Tax Invoice & Credit/Debit Note modal separates exact `Invoice Total`, `Round Off (CGST Sec. 170)`, and `Rounded Payable` with strict HTML escaping and non-filing disclaimer.
9. **Bilingual & Responsive Compliance UI** (`CompliancePage.tsx`, `CompliancePage.css`) — Classic CSS matching light/dark/system variables, keyboard-navigable tabs (`ArrowLeft`/`ArrowRight`), English / Hindi (`EN` / `हिं`) label toggle, inline manual pharmacist verification/rejection panel, and `ITC Carry-Forward (Est.)` labeling with Sec. 17(5) reminder.

---

## 2. Database Schema & Dexie v14 Migration

Existing migrations `v1`–`v13` remain completely unchanged. **No breaking schema change was introduced during remediation** (new optional fields on `DrugLicenceRecord` and `RestrictedRegisterEntry` are fully backward compatible with existing v14 stores).

### Version 14 (`src/database/local/db.ts`)
- **`batches` updated index (`BATCHES_INDEXES_V14`):** `id, tenantId, medicineId, batchNumber, batchBarcode, status, expiryYear, expiryMonth, quantity, [tenantId+medicineId], [tenantId+batchBarcode], [tenantId+expiryYear+expiryMonth], [tenantId+medicineId+expiryYear+expiryMonth]` *(adds `batchBarcode`, `status`, and `[tenantId+batchBarcode]` while preserving all v12 compound FEFO indexes).*
- **Compliance object stores:**
  - `drugLicences` (`DRUG_LICENCES_INDEXES_V14`): `id, tenantId, licenceNumber, category, status, validUntil, retentionFeeDueDate, [tenantId+status], [tenantId+category]`
  - `prescriptions` (`PRESCRIPTIONS_INDEXES_V14`): `id, tenantId, referenceNumber, prescriptionDate, customerId, createdAt, [tenantId+prescriptionDate], [tenantId+referenceNumber], [tenantId+customerId]`
  - `restrictedRegister` (`RESTRICTED_REGISTER_INDEXES_V14`): `id, tenantId, operationId, schedule, saleId, saleDate, medicineId, batchId, prescriptionId, createdAt, [tenantId+schedule+saleDate], [tenantId+saleId], [tenantId+prescriptionId]`
  - `gstNotes` (`GST_NOTES_INDEXES_V14`): `id, tenantId, operationId, noteType, noteNumber, financialYear, noteDate, referenceId, returnId, createdAt, [tenantId+noteType+noteDate], [tenantId+financialYear], [tenantId+referenceId]`
- **Migration test coverage (`tests/dbMigration.test.ts`):** Verifies fresh `v14` DB creation and upgrade paths from `v10 -> v14`, `v11 -> v14`, `v12 -> v14`, and `v13 -> v14`. Direct `v1 -> v14` upgrade coverage is not currently tested.

### Backup Compatibility (`src/database/local/backupService.ts`)
- `BACKUP_VERSION = 4` (`schemaVersion: 4`) exports all 4 compliance tables.
- Restoring legacy `v1`, `v2`, and `v3` backups remains supported.
- Cross-tenant backup restore payloads are rejected.
- **Immutable history protection:** `restoreStoreBackup` refuses to erase non-empty local `restrictedRegister`, `gstNotes`, or `auditLogs` records unless the incoming backup contains every existing ID (superset) or `allowReplaceHistory: true` is explicitly passed.

---

## 3. Cloud Sync & Immutable Financial Integrity

- `src/database/cloud/syncEngine.ts` maps `drugLicence`/`drugLicences`, `prescription`/`prescriptions`, `restrictedRegister`, and `gstNote`/`gstNotes`.
- `prescriptions`, `restrictedRegister`, and `gstNotes` are registered in `IMMUTABLE_COLLECTIONS` (append-only; updates/deletes disallowed).
- All Phase 3 writes enqueue idempotent `syncQueue` operations with `operationId` and verified `actorId` inside the same Dexie transaction as the record and `auditLogs` entry.
- **GST-Inclusive & Header/Line Invariants (Fixed):**
  - For every allocated `SaleItemRecord`, `lineTotalPaise = taxableValuePaise + taxPaise` (inclusive MRP ₹105.00 @ 5% GST yields `taxableValuePaise = 10000`, `taxPaise = 500`, `lineTotalPaise = 10500` — never double-counted as ₹110.00).
  - Multi-batch splits assign exact integer remainders to the final allocated row so `sum(saleItems.*) === sale.*` across `discountPaise`, `taxableValuePaise`, `cgstPaise`, `sgstPaise`, `igstPaise`, `taxPaise`, and `lineTotalPaise`.
  - Both `sales` and `purchases` preserve `subtotalPaise - discountPaise + taxPaise === totalPaise` and `paidPaise + duePaise === totalPaise`, while storing `roundOffPaise` (CGST Sec. 170) for display without altering strict header equality checks.
  - Auto-GST executes when `gstRateBps` is defined and `!manualTaxOverride` even if `taxPaise === 0` is passed.

---

## 4. Security & RBAC Alignment (Hardened)

- **`src/app/permissions.ts`:**
  - `"Compliance"` page (`owner`/`manager`/`pharmacist`: `manage`; `cashier`/`accountant`: `view`; `staff`/`super_admin`: denied).
  - `pharmacist` retains `"New Sale": "manage"` and `"Sales Returns": "manage"` to legally dispense restricted schedules.
  - `canManageDrugLicences`, `canManagePrescriptions`, `canViewRestrictedRegister`, `canDispenseSchedule`, and `canRecallBatch`.
- **`firestore.rules` (strictly hardened, zero weakening):**
  - Optional Phase 3 field allowlists with strict type/range validation on `medicines`, `batches`, `sales`, `saleItems`, `purchases`, and `purchaseItems`.
  - **`saleItems` `allow create` cross-check (`isSaleItemScheduleAuthorized`):** Verifies the sale document exists (`"id" in saleData`), cross-checks authoritative `getAfter(medicinePath(...))` schedule so clients cannot spoof `schedule: "OTC"`, blocks `cashier` from creating `H`/`H1`/`X` `saleItems`, requires a valid `prescriptionId` on `sale` pointing to an existing prescription for `H`/`H1`/`X`, and requires `isDuplicateRetained == true` for `X`. Deduplicates `getAfter`/`role` lookups to stay within Firestore's 10-call limit.
  - **`drugLicences/{documentId}`:** Owner/manager write, pharmacist/accountant read, delete denied; string max-length checks enforced on **both** `create` and `update`; `create` restricted to `unverified`/`pending_review`; setting `manually_verified`/`rejected` requires `pharmacistVerifiedBy == uid`, `pharmacistVerifiedAt`, and non-empty `pharmacistRegNo`; changing `pharmacistRegNo` requires resetting `pharmacistVerificationStatus` to `unverified`.
  - **`prescriptions/{documentId}`:** Owner/manager/pharmacist create, strictly immutable (`update, delete: if false`).
  - **`restrictedRegister/{documentId}`:** **Cashier create access removed** — strictly `owner`/`manager`/`pharmacist` only; cross-checks authoritative `medicine.schedule == req.schedule`, `existsAfter(sale)`, `existsAfter(batch)`, `prescriptionId` existence, `retentionYears` (`3` for `H1`, `2` for `H`/`X`), and `isDuplicateRetained == true` for `X`; strictly immutable (`update, delete: if false`).
  - **`gstNotes/{documentId}`:** Owner/manager/accountant/pharmacist create any note; `cashier` restricted to `credit_note`; enforces Rule 46(b) regex `^[A-Za-z0-9\-/]{1,16}$`, existing `sale`/`purchase` reference via `existsAfter`, `intra_state => igst == 0`, `inter_state => cgst == 0 && sgst == 0`, exact `cgst + sgst + igst == totalTaxPaise`, string max lengths; strictly immutable.

---

## 5. Key Files Added / Updated

- **Added (Phase 3):** `src/types/complianceTypes.ts`, `src/utils/gst.ts`, `src/utils/barcode.ts`, `src/utils/i18n.ts`, `src/database/local/drugLicenceService.ts`, `src/database/local/prescriptionService.ts`, `src/database/local/complianceService.ts`, `src/app/CompliancePage.tsx`, `src/app/CompliancePage.css`, `src/app/GstInvoiceModal.tsx`, `src/app/GstInvoiceModal.css`, `tests/phase3.test.ts`, `docs/PHASE-3-ARCHITECTURE.md`, `docs/PHASE-3-COMPLIANCE-REPORT.md`.
- **Updated (Phase 3 + Remediation):** `src/types/domain.ts`, `src/database/local/db.ts`, `src/database/local/backupService.ts`, `src/database/cloud/syncEngine.ts`, `src/app/permissions.ts`, `src/database/local/salesService.ts`, `src/database/local/salesReturnService.ts`, `src/database/local/purchaseService.ts`, `src/database/local/medicineService.ts`, `src/app/App.tsx`, `src/app/MedicinesPage.tsx`, `src/app/SalesPage.tsx`, `src/app/PurchasesPage.tsx`, `firestore.rules`, `tests/security.test.ts`, `tests/services.test.ts`, `tests/dbMigration.test.ts`, `tests/phase3.test.ts`, `tests/firestore.rules.test.ts`.

