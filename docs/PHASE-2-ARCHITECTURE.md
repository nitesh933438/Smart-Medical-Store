# Phase 2 Architecture — Offline-First Immutable Financial Architecture & Idempotent Sync

**Project:** Smart Medical Store  
**Phase:** Phase 2 (no production deployments; no Phase 3 work started)  
**Database Schema:** Dexie v13 (preserving v1–v12 migrations unchanged)

## 1. Core Design Principles

1. **Strict Financial Immutability:** Completed `sales`, `saleItems`, `purchases`, `purchaseItems`, `salesReturns`, `salesReturnItems`, `purchaseReturns`, `purchaseReturnItems`, `paymentLedger`, `paymentAllocations`, `stockMovements`, and `auditLogs` are append-only. No local service updates or deletes historical financial documents, and `firestore.rules` enforces `allow update, delete: if false;`.
2. **Derived Balances (Integer Paise Only):** Invoice `paidPaise`, `duePaise`, `netTotalPaise`, and party opening-balance outstanding amounts are computed deterministically from immutable creation snapshots + completed returns + append-only `paymentAllocations` using safe integer arithmetic (`Number.isSafeInteger`).
3. **Append-Only Corrections & Reversals:** Errors in payments, opening balances, or stock movements are corrected via compensating immutable records (`customer_receipt_reversal`, `supplier_payment_reversal`, `customer_opening_adjustment`, `supplier_opening_adjustment`, `paymentAllocations` with `direction: "reverse"`, and `stockMovements` with `type: "adjustment"` and `referenceId: "reversal:<movementId>"`).
4. **Offline-First Local Persistence:** Every mutation commits atomically inside a Dexie transaction alongside its `syncQueue` entry (carrying a globally unique `operationId`, `actorId`, `contentHash`, and `schemaVersion`).
5. **Idempotent Offline-to-Cloud Synchronization:** Replaying an operation never creates duplicate cloud documents, never overwrites immutable records, and never silently overwrites newer cloud master records.

---

## 2. Dexie Schema v13 & Migration Compatibility

All prior schema versions (`v1`–`v10` and `v12` in `src/database/local/db.ts`, plus `v11` in `src/database/local/returnsDatabase.ts`) are preserved untouched.

### New / Upgraded Stores in v13

| Store | Indexes | Purpose |
|---|---|---|
| `syncQueue` | `id, tenantId, entity, recordId, operation, status, operationId, nextRetryAt, createdAt, [tenantId+status], [tenantId+operationId], [tenantId+status+nextRetryAt]` | Durable offline queue with idempotency keys, retry backoff scheduling, conflict/error tracking, and `"synced"` confirmation status. |
| `paymentAllocations` | `id, tenantId, operationId, ledgerEntryId, partyType, partyId, targetType, targetId, createdAt, [tenantId+targetType+targetId], [tenantId+partyType+partyId], [tenantId+ledgerEntryId], [tenantId+operationId]` | Immutable append-only links between `paymentLedger` entries and invoices (`sale` / `purchase`) or party opening balances (`opening:<partyType>:<partyId>`). |

### Upgrade Hook (v12 → v13)

Existing `syncQueue` records are preserved and safely backfilled without data loss:
- `operationId` → ``legacy:${op.id}`` (if missing)
- `updatedAt` → `op.createdAt || now` (if missing)
- `schemaVersion` → `1` (if missing)

Store backups (`src/database/local/backupService.ts`) bumped to `schemaVersion: 3` to include `paymentAllocations`, while remaining backward compatible with `v1` and `v2` backup restores.

---

## 3. Balance & Stock Derivation Formulas (`src/database/local/accountingService.ts`)

### 3.1 Invoice Balance Derivation (`deriveSaleBalance` / `derivePurchaseBalance`)

Given immutable invoice creation snapshot `(totalPaise, paidPaise)`:
1. Initialize `paid = originalPaidPaise`, `due = max(0, originalTotalPaise - originalPaidPaise)`.
2. Collect all completed returns for that invoice and all `paymentAllocations` targeting that invoice (`targetType` = `"sale"` or `"purchase"`).
3. Sort deterministically by `(createdAt, id)`.
4. Replay each event in integer paise:
   - **Return:** `dueReduction = min(due, returnAmount)`, `refund = returnAmount - dueReduction`, `due -= dueReduction`, `paid -= min(paid, refund)`.
   - **Allocation (`apply`):** `applied = min(due, amount)`, `due -= applied`, `paid += applied`.
   - **Allocation (`reverse`):** `rev = min(paid, amount)`, `paid -= rev`, `due = min(netTotalSoFar, due + rev)`.
5. `netTotalPaise = max(0, originalTotalPaise - returnedPaise)`.

`getSales()`, `getSaleById()`, `getPurchases()`, `getPurchase()`, and `getPaymentLedgerSummary()` all return derived balances while raw IndexedDB `sales` and `purchases` rows remain unchanged.

### 3.2 Opening Balance Derivation (`deriveOpeningBalance`)

- Starts from immutable `customer_opening_balance` / `supplier_opening_balance` entries (falling back to legacy `party.openingBalancePaise` only if no ledger entry exists).
- Applies immutable `*_opening_adjustment` entries (`referenceId` prefix `opening_adj:inc:` adds; `opening_adj:dec:` subtracts).
- Subtracts net applied `paymentAllocations` targeting `opening:<partyType>:<partyId>`.
- `outstandingPaise = max(0, netOpeningPaise - allocatedPaise)`.

### 3.3 Stock Projection & Movement Verification

- `deriveBatchStockFromMovements(movements)` sums `quantityChange` after deduplicating by `operationId || id`, guaranteeing duplicate replays never double-deduct stock.
- `verifyBatchStock(tenantId, batchId)` and `reconcileTenantStock(tenantId)` compare stored `batch.quantity` projections against derived movement sums without mutating history.
- `reverseStockMovement(tenantId, movementId, reason, createdBy)` creates a compensating immutable `"adjustment"` movement and atomically updates the batch projection while preventing double-reversal and negative stock.

---

## 4. Sync Queue Lifecycle & Idempotent Sync Engine

### Files
- `src/database/local/syncQueueService.ts`: Queue helpers, payload sanitizer, canonical JSON serializer, deterministic 64-bit FNV-1a content fingerprint (`computeContentHash`), bounded exponential backoff, stuck-op recovery, and manual retry APIs.
- `src/database/cloud/syncAdapter.ts`: `CloudSyncAdapter` interface and real Firestore transactional implementation (`createFirestoreSyncAdapter`).
- `src/database/cloud/syncEngine.ts`: `syncPendingOperations(tenantId, options)`.

### Operation Lifecycle

```
pending -> syncing -> synced   (only after cloud confirmation)
              |
              +-> pending      (transient error, nextRetryAt = now + bounded backoff)
              +-> failed       (max attempts reached, permanent Firestore error, or conflict)
```

### Key Safety Guarantees

- **Unique `operationId`:** Every newly enqueued operation gets a UUID `operationId` (stock movements reuse `movement.operationId`; payment allocations reuse `allocation.operationId`).
- **Secret & `undefined` Stripping:** `sanitizeSyncPayload` recursively drops `undefined` fields (Firestore compatibility) and strips auth/credential keys (`token`, `idToken`, `accessToken`, `refreshToken`, `password`, `secret`, `apiKey`, `authorization`, `cookie`, `sessionKey`, `privateKey`).
- **Immutable Create-Once Replay:** `createDocumentIfAbsent` runs in a Firestore transaction:
  - Missing doc → create doc and mark `synced`.
  - Existing doc with identical `computeContentHash` → mark `synced` without rewriting.
  - Existing doc with divergent content → mark `failed` with `conflictReason` (never overwrite).
  - Non-`create` op targeting an immutable collection → immediately quarantined as `failed` conflict.
- **Mutable Conflict Detection:** `updateDocumentSafe` compares `remote.updatedAt` vs `local.updatedAt`. If remote is newer and content differs, the op is marked `failed` conflict rather than silently overwriting newer cloud state.
- **Tenant Isolation:** `buildSyncOperation` rejects mismatched `payload.tenantId !== op.tenantId`. In `syncEngine`, any mismatched record already in the queue is quarantined immediately as a permanent conflict (`status: "failed"`, `lastErrorCode: "conflict"`).
- **Single-Flight Concurrency Guard:** Per-tenant `activeSyncs` map prevents overlapping sync runs from issuing duplicate writes.
- **Crash / Restart Recovery:** `recoverStuckSyncOperations(tenantId)` resets orphaned `syncing` operations back to `pending` on startup.
- **Bounded Exponential Backoff:** Base `2000ms`, cap `60000ms`, default max attempts `5`. Failed operations remain retryable via `retryFailedOperation` / `retryAllFailedOperations`.
- **Legacy Compatibility:** Maps both singular and plural entity aliases (e.g., `medicine`/`medicines`, `saleItem`/`saleItems`) and fans out legacy array `saleItems` payloads to individual Firestore documents.

### Firestore Limits Respected
- Single-doc writes execute within the 10-lookup security rule limit (e.g. `hasRole` + 1–2 `existsAfter` checks).
- Sync engine defaults to `batchSize: 50` (well under Firestore's 500-write batch limit) and commits operation state transitions independently so a single failing operation cannot abort or lose other succeeded operations.

---

## 5. Background Sync Scheduler & Status UI

### Files
- `src/database/cloud/syncScheduler.ts`: Lifecycle-managed background worker (`createSyncScheduler`, `startTenantSyncScheduler`, `stopTenantSyncScheduler`, `getActiveSyncScheduler`, `subscribeActiveScheduler`).
- `src/app/SyncStatusPanel.tsx` + `src/app/SyncStatusPanel.css`: Compact topbar `SyncStatusButton` popover and Overview `SyncHealthRows` powered by `useSyncExternalStore` and matching existing CSS variables (light & dark mode).
- `src/app/App.tsx`: Binds scheduler startup/teardown to the verified store member session inside `Dashboard`.

### Runtime Guarantees
1. **Startup / Restart Recovery:** Immediately executes `recoverStuckSyncOperations(tenantId)` on `start()` so operations stranded in `"syncing"` after a crash or reload return to `"pending"`.
2. **Offline / Reconnect Handling:** Never calls Firestore or increments `attempts` while `navigator.onLine === false` or Firebase is unconfigured. Subscribes to `online`, `offline`, and `visibilitychange` events to resume automatically when connectivity returns.
3. **Single-Flight Concurrency Protection:** Guards both at the scheduler instance (`inFlightToken` / `inFlightPromise`) and per-tenant engine (`activeSyncs`) levels, plus a session-wide singleton manager (`activeScheduler`) that stops any previous tenant's scheduler on switch.
4. **Periodic Scheduling & Bounded Retries:** Polls on a default `15000ms` interval and schedules a clamped follow-up wake-up timer (`1000ms`–`60000ms`) aligned to the earliest `nextRetryAt` of retried operations. Permanent errors and max-attempt failures halt automatically with manual `retryOne` / `retryFailed` controls that preserve `operationId`.
5. **Cloud-Confirmed Status Only:** UI counts and `lastSyncedAt` are always read back from IndexedDB after cloud confirmation; in-flight writes report `"syncing"` and never prematurely report `"synced"`.
6. **Auth & Tenant Isolation:** Verifies `getServiceAccess()` (`tenantId` + `userId`) and `auth.currentUser.uid` before starting and before every queued operation via `shouldContinue` + per-op `assertTenantAccess` inside `syncEngine.ts`. Stopping/signing out immediately halts remaining ops cleanly in `"pending"` state and ignores stale in-flight completions.
7. **Secret-Safe UI Diagnostics:** Failed-item messages are truncated and JWT/bearer-like substrings are redacted (`[redacted]`); raw payloads are never rendered in the popover.

---

## 6. Firestore Security Rules Additions (Strictly Additive)

No existing rules were weakened. Three additive security enhancements were made in `firestore.rules`:
1. Added `customer_opening_adjustment`, `supplier_opening_adjustment`, `customer_receipt_reversal`, and `supplier_payment_reversal` to `paymentLedger` (restricted to `owner`, `manager`, `accountant` — `cashier` cannot create reversals or opening adjustments).
2. Added strictly immutable `tenants/{tenantId}/paymentAllocations/{documentId}` (`allow update, delete: if false;`, validated `id`, `tenantId`, `operationId`, `ledgerEntryId`, `partyType`, `partyId`, `targetType`, `targetId`, positive `amountPaise`, `direction in ["apply", "reverse"]`, `createdBy == request.auth.uid`; `cashier` restricted to customer `"apply"` only).
3. Added `"reversal"` and `"adjustment"` to the `auditLogs` action allowlist.

---

## 7. Known Limitations & Remaining Scope

- **No cross-device cloud-to-local pull / live listener reconciliation yet:** Phase 2 implements durable offline-to-cloud push synchronization with idempotency, conflict checks, automatic reconnect/background scheduling, and status UI. Live cloud-to-local delta pull across multiple devices belongs to a future phase.
- **Same-device instant queue trigger:** Operations enqueued via `buildSyncOperation` inside multi-table Dexie transactions are picked up automatically on the next `15000ms` scheduler tick, `visibilitychange`, `online` event, app restart, or manual **Sync now** (no invasive event emitter was added to every local service).
- **Client-side IndexedDB boundary:** As documented in Phase 1, IndexedDB is not a security boundary against a compromised local device; authoritative tenant isolation and immutability are enforced by Firestore Security Rules.
- **Cloud referential checks on `paymentAllocations`:** To stay well within Firestore's per-write lookup budget, `paymentAllocations` validates required schema, tenant ownership, role, positive integer amount, and actor identity without extra `existsAfter` calls on both `ledgerEntryId` and `targetId`.
- **GitHub sync visibility:** No `.git` directory is present in this container environment, so repository commit/push status cannot be verified from inside the container.
