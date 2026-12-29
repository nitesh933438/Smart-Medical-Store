# Smart Medical Store — Phase 4 Backup & Restore Hardening
## Backup Schema v5 Across 27 Dexie Stores & Rollback Safety

**Date:** 2026-12-27  
**Format Identifier:** `smart-medical-store-backup`  
**Schema Version:** `BACKUP_VERSION = 5` (`BACKUP_DB_VERSION = 16`, aligned with Dexie `v16`; rejects invalid/negative/future `dbVersion > 16` and header/manifest `dbVersion` mismatches while preserving backward compatibility for legacy `schemaVersion` `1..5` exports with `dbVersion <= 16`)

---

## 1. Covered Object Stores (27 Tables)

`createStoreBackup(tenantId)` and `validateAndPreviewStoreBackup` cover all 27 tenant-scoped stores:
1. Core & Inventory: `medicines`, `batches`, `stockMovements`
2. Purchases & Parties: `purchases`, `purchaseItems`, `suppliers`, `customers`
3. Sales & Expenses: `sales`, `saleItems`, `expenses`
4. Audit & Sync: `auditLogs`, `syncQueue` *(excluded from backup payload sync replay; cloud export covers 26 tenant collections + `cloudComplianceData`)*
5. Phase 2 Returns & Payments: `salesReturns`, `salesReturnItems`, `purchaseReturns`, `purchaseReturnItems`, `paymentLedger`, `paymentAllocations`
6. Phase 3 Pharmacy Compliance: `drugLicences`, `prescriptions`, `restrictedRegister`, `gstNotes`
7. Phase 4 Accounting & Reconciliation: `accounts`, `journalEntries`, `reconciliations`, `bankStatementLines`, `reconciliationHistory`

---

## 2. Cryptographic & Structural Security Hardening

1. **Unconditional Canonical JSON SHA-256 Checksum (`manifest.checksum`):**
   - Sorted-key canonical serialization hashes the entire backup payload (`schemaVersion`, `dbVersion`, `tenantId`, `exportedAt`, `tables`).
   - Both `restoreStoreBackup` and `restoreStoreBackupFromJson` unconditionally recompute and verify the SHA-256 digest before touching Dexie.
   - Any post-export modification to record counts, monetary amounts, stock quantities, dates, or journal lines fails verification (`checksumStatus: "mismatch"`) and aborts restore.
   - Missing `manifest.checksum` on `schemaVersion >= 5` backups is classified as `"mismatch"` and rejected unconditionally.
   - Legacy `v1`–`v4` exports without a `manifest.checksum` are classified `checksumStatus: "missing_legacy"`, blocked by default, and require explicit opt-in via `allowUnverifiedLegacyRestore: true` (confirmed via UI checkbox in `BackupRestorePage.tsx`).
2. **Prototype Pollution & Sanitization Defense:**
   - Rejects backups containing `__proto__`, `constructor`, or `prototype` property keys (`FORBIDDEN_PROTO_KEYS`) anywhere in nested payloads.
   - Strips credential/secret fields (`idToken`, `accessToken`, `refreshToken`, `password`, `secret`, `apiKey`, `privateKey`, `secretKey`, `clientSecret`, `authToken`, `serviceAccountKey`, `firebaseConfig`) recursively on export and import (`SECRET_KEYS`).
3. **50 MB Payload Cap (`MAX_BACKUP_JSON_BYTES`)**: Prevents browser memory exhaustion / DoS via oversized JSON uploads.
4. **Tenant Isolation Enforcement:** Refuses backups whose `tenantId` or embedded row `tenantId` values do not match the active authenticated store's `tenantId`.
5. **Schedule G/C/C1/H/H1/X Fail-Closed Enforcement on Restore:** Restored `medicines` records cannot bypass explicit `schedule` classification or force `prescriptionRequired: false` for Schedule `H`, `H1`, or `X` (nor silently default Schedule `G`/`C`/`C1` to `prescriptionRequired: false`).
6. **Journal Ledger Integrity Validation on Restore:** Refuses backups containing duplicate `journalEntries.operationId` keys or unbalanced journal entries (`totalDebitPaise !== totalCreditPaise`, `< 2` lines, or non-integer amounts).
7. **Stale `syncQueue` Protection:** Restores drop stale `syncQueue` rows from imported backups so historical device sync queues cannot accidentally overwrite or replay out-of-order state against Firestore.

---

## 3. Rollback Safety, Recovery Guard & Immutable History Guard

- **Pending Restricted Recovery Guard:** Before restoring (`validateAndPreviewStoreBackup` / `restoreStoreBackup`), `backupService.ts` inspects both `SmartMedicalRecoveryDB` (`listPendingRestrictedRecoveries`) and volatile session recoveries (`getVolatileRecoveryCount`). If `pendingRecoveryCount > 0`, restore is **blocked** until unresolved cloud-committed restricted sales are safely recovered/cleared.
- **Immutable History Guard:** Before applying a restore, `backupService.ts` compares local append-only tables (`restrictedRegister`, `gstNotes`, `auditLogs`, `journalEntries`, `reconciliationHistory`) against the incoming backup:
  - If the incoming backup would drop **any** existing immutable record ID (`requiresHistoryReplacementConfirmation: true`), restore is **blocked by default** unless `allowReplaceHistory: true` is explicitly passed (and confirmed via checkbox in `BackupRestorePage.tsx`).
- **Pre-Restore Snapshot & Transactional Rollback:**
  - `restoreStoreBackup` captures a complete pre-restore in-memory snapshot of all 27 local stores for the tenant and executes the restore inside a single atomic `localDb.transaction("rw", ...)`.
  - If any constraint check, Dexie write, or post-write verification fails, Dexie rolls back automatically and an audited error is thrown without corrupting the store's local database.
  - Successful restores append a tamper-evident `auditLogs` record capturing `actorId`, timestamp, backup schema version, and per-table restored counts.

---

## 4. Backward Compatibility (`v1`–`v4`) & Paginated Cloud Snapshot

- **`v1`–`v4` Imports:** `parseStoreBackup` normalizes older backups where Phase 2/3/4 stores were absent (defaulting missing tables to empty arrays, migrating legacy fields cleanly, validating tenant ownership, and gating unsigned imports behind `allowUnverifiedLegacyRestore: true`).
- **Paginated Cloud Snapshot Export (`exportCloudStoreBackup`):** Available to `owner`, `manager`, and `accountant`; paginates each of the 26 tenant cloud collections using deterministic cursor pagination (`orderBy(documentId())`, `startAfter`, `limit(CLOUD_EXPORT_PAGE_SIZE = 500)`) and exports `cloudComplianceData` (`prescriptionUsage`, `gstNoteNumbers`) alongside the SHA-256 signed Backup v5 JSON.
