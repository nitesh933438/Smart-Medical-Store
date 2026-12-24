# Sync engine contract

The sync worker is intentionally not enabled until authentication, tenant membership,
Firestore rules, idempotency keys and conflict policy are implemented and tested.

Required rules:
- Every cloud document is scoped to a tenant.
- Tenant ID comes from verified membership, never from a client-supplied role claim alone.
- Writes carry an immutable operation ID for idempotency.
- Stock movements are append-only ledger entries; do not sync stock as blind quantity overwrites.
- Conflicts are surfaced for review; never silently discard a sale or stock movement.
- Offline mode is device-local. Cross-device sync requires connectivity.
