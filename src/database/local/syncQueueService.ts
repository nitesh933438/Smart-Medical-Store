import { localDb } from "./db";
import type { SyncOperation, SyncOperationStatus } from "../../types/domain";

export const SYNC_SCHEMA_VERSION = 1;
export const DEFAULT_MAX_SYNC_ATTEMPTS = 5;
export const DEFAULT_RETRY_BASE_MS = 2000;
export const DEFAULT_RETRY_CAP_MS = 60000;

const SENSITIVE_KEY_PATTERN =
  /^(idtoken|accesstoken|refreshtoken|token|password|secret|apikey|authorization|cookie|sessionkey|privatekey)$/i;

function createId(): string {
  return crypto.randomUUID();
}

/**
 * Recursively clones a payload, strips `undefined` values (required for
 * Firestore compatibility), and omits sensitive auth/credential keys so tokens
 * or secrets are never persisted in syncQueue records.
 */
export function sanitizeSyncPayload(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeSyncPayload(item));
  }
  if (typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
      if (raw === undefined) continue;
      if (SENSITIVE_KEY_PATTERN.test(key)) continue;
      output[key] = sanitizeSyncPayload(raw);
    }
    return output;
  }
  return String(value);
}

/**
 * Deterministic canonical JSON serialization (sorted object keys) used for
 * idempotent replay comparison and conflict detection.
 */
export function canonicalStringify(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalStringify(item)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${JSON.stringify(k)}:${canonicalStringify(v)}`);
  return `{${entries.join(",")}}`;
}

/**
 * Deterministic 64-bit FNV-1a hex fingerprint for payload equality checks
 * during idempotent sync replay. Synchronous and dependency-free.
 */
export function computeContentHash(value: unknown): string {
  const input = canonicalStringify(sanitizeSyncPayload(value));
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5 ^ 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= c ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

export interface BuildSyncOperationInput {
  tenantId: string;
  entity: string;
  recordId: string;
  operation: SyncOperation["operation"];
  payload: unknown;
  createdAt?: number;
  operationId?: string;
  actorId?: string;
}

export function buildSyncOperation(
  input: BuildSyncOperationInput,
): SyncOperation {
  const tenantId = input.tenantId?.trim();
  if (!tenantId) {
    throw new Error("Sync operation requires a valid tenantId.");
  }
  const recordId = input.recordId?.trim();
  if (!recordId) {
    throw new Error("Sync operation requires a valid recordId.");
  }

  const sanitizedPayload = sanitizeSyncPayload(input.payload);
  if (
    sanitizedPayload &&
    typeof sanitizedPayload === "object" &&
    !Array.isArray(sanitizedPayload)
  ) {
    const payloadTenant = (sanitizedPayload as Record<string, unknown>).tenantId;
    if (typeof payloadTenant === "string" && payloadTenant !== tenantId) {
      throw new Error(
        "Cross-tenant sync payload rejected: payload tenantId does not match operation tenantId.",
      );
    }
  }

  const now = input.createdAt ?? Date.now();
  return {
    id: createId(),
    operationId: input.operationId?.trim() || createId(),
    tenantId,
    entity: input.entity,
    recordId,
    operation: input.operation,
    payload: sanitizedPayload,
    actorId: input.actorId,
    createdAt: now,
    updatedAt: now,
    attempts: 0,
    status: "pending",
    schemaVersion: SYNC_SCHEMA_VERSION,
    contentHash: computeContentHash(sanitizedPayload),
  };
}

export async function enqueueSyncOperation(
  input: BuildSyncOperationInput,
): Promise<SyncOperation> {
  const op = buildSyncOperation(input);
  await localDb.syncQueue.add(op);
  return op;
}

/**
 * Computes bounded exponential backoff delay in milliseconds.
 */
export function computeRetryDelayMs(
  attempts: number,
  options?: { baseMs?: number; capMs?: number },
): number {
  const baseMs = options?.baseMs ?? DEFAULT_RETRY_BASE_MS;
  const capMs = options?.capMs ?? DEFAULT_RETRY_CAP_MS;
  const safeAttempts = Math.max(1, Math.floor(attempts));
  return Math.min(capMs, baseMs * Math.pow(2, safeAttempts - 1));
}

/**
 * Recovers operations left in `syncing` status after an abrupt app close,
 * crash, or browser refresh. Safe to run on startup before starting sync.
 */
export async function recoverStuckSyncOperations(
  tenantId: string,
  now = Date.now(),
): Promise<number> {
  if (!tenantId?.trim()) return 0;

  const stuck = await localDb.syncQueue
    .where("[tenantId+status]")
    .equals([tenantId, "syncing"])
    .toArray();

  if (stuck.length === 0) return 0;

  await localDb.transaction("rw", localDb.syncQueue, async () => {
    for (const op of stuck) {
      await localDb.syncQueue.put({
        ...op,
        status: "pending",
        updatedAt: now,
        nextRetryAt: now,
        lastError: op.lastError || "Recovered after interrupted sync.",
      });
    }
  });

  return stuck.length;
}

export interface SyncQueueSummary {
  pending: number;
  syncing: number;
  synced: number;
  failed: number;
  total: number;
  lastSyncedAt?: number;
}

export async function getSyncSummary(
  tenantId: string,
): Promise<SyncQueueSummary> {
  if (!tenantId?.trim()) {
    return { pending: 0, syncing: 0, synced: 0, failed: 0, total: 0 };
  }

  const ops = await localDb.syncQueue
    .where("tenantId")
    .equals(tenantId)
    .toArray();

  const summary: SyncQueueSummary = {
    pending: 0,
    syncing: 0,
    synced: 0,
    failed: 0,
    total: ops.length,
  };

  for (const op of ops) {
    if (op.status === "pending") summary.pending += 1;
    else if (op.status === "syncing") summary.syncing += 1;
    else if (op.status === "synced") {
      summary.synced += 1;
      if (op.syncedAt && (!summary.lastSyncedAt || op.syncedAt > summary.lastSyncedAt)) {
        summary.lastSyncedAt = op.syncedAt;
      }
    } else if (op.status === "failed") summary.failed += 1;
  }

  return summary;
}

export async function listSyncOperations(
  tenantId: string,
  status?: SyncOperationStatus,
): Promise<SyncOperation[]> {
  if (!tenantId?.trim()) return [];

  const rows = status
    ? await localDb.syncQueue
        .where("[tenantId+status]")
        .equals([tenantId, status])
        .toArray()
    : await localDb.syncQueue
        .where("tenantId")
        .equals(tenantId)
        .toArray();

  return rows.sort((a, b) => a.createdAt - b.createdAt);
}

/**
 * Resets a single failed operation back to pending for manual retry.
 * Preserves operationId so replay remains idempotent.
 */
export async function retryFailedOperation(
  tenantId: string,
  syncQueueId: string,
  now = Date.now(),
): Promise<SyncOperation> {
  const existing = await localDb.syncQueue.get(syncQueueId);
  if (!existing || existing.tenantId !== tenantId) {
    throw new Error("Sync operation not found for this store.");
  }
  if (existing.status !== "failed") {
    return existing;
  }

  const updated: SyncOperation = {
    ...existing,
    status: "pending",
    attempts: 0,
    nextRetryAt: now,
    updatedAt: now,
    lastError: undefined,
    lastErrorCode: undefined,
  };
  await localDb.syncQueue.put(updated);
  return updated;
}

export async function retryAllFailedOperations(
  tenantId: string,
  now = Date.now(),
): Promise<number> {
  const failed = await listSyncOperations(tenantId, "failed");
  if (failed.length === 0) return 0;

  await localDb.transaction("rw", localDb.syncQueue, async () => {
    for (const op of failed) {
      await localDb.syncQueue.put({
        ...op,
        status: "pending",
        attempts: 0,
        nextRetryAt: now,
        updatedAt: now,
        lastError: undefined,
        lastErrorCode: undefined,
      });
    }
  });

  return failed.length;
}
