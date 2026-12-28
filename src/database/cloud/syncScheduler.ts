import { auth, firebaseConfigured, firestore } from "./firebase";
import { syncPendingOperations, type SyncRunOptions, type SyncRunResult } from "./syncEngine";
import { getServiceAccess } from "../local/serviceAccess";
import {
  DEFAULT_RETRY_CAP_MS,
  getSyncSummary,
  listSyncOperations,
  recoverStuckSyncOperations,
  retryAllFailedOperations,
  retryFailedOperation,
  type SyncQueueSummary,
} from "../local/syncQueueService";
import {
  listOpenSyncConflicts,
  pullInboundChanges,
  resolveSyncConflict,
  type InboundSyncOptions,
  type InboundSyncResult,
} from "./inboundSync";
import type {
  StoreRole,
  SyncConflictRecord,
  SyncConflictResolution,
  SyncOperation,
} from "../../types/domain";

export type SyncSchedulerState =
  | "idle"
  | "syncing"
  | "offline"
  | "error"
  | "paused";

export type SyncTriggerReason =
  | "startup"
  | "online"
  | "interval"
  | "retry"
  | "visibility"
  | "manual";

export interface SyncFailedItem {
  id: string;
  operationId: string;
  entity: string;
  recordId: string;
  operation: SyncOperation["operation"];
  attempts: number;
  updatedAt: number;
  error: string;
  errorCode?: string;
  conflictReason?: string;
}

export interface SyncSchedulerSnapshot {
  tenantId: string;
  state: SyncSchedulerState;
  online: boolean;
  isConfigured: boolean;
  isAuthorized: boolean;
  activeWorker: boolean;
  pending: number;
  syncing: number;
  synced: number;
  failed: number;
  total: number;
  lastSyncedAt?: number;
  lastRunAt?: number;
  lastTrigger?: SyncTriggerReason;
  lastError?: string;
  nextRetryAt?: number;
  failedItems: SyncFailedItem[];
  lastPulledAt?: number;
  lastPullInserted?: number;
  lastPullUpdated?: number;
  lastPullError?: string;
  openConflicts: number;
  conflicts: SyncConflictRecord[];
}

export interface SyncSchedulerConfig {
  tenantId: string;
  userId?: string;
  intervalMs?: number;
  minRetryDelayMs?: number;
  maxRetryDelayMs?: number;
  syncFn?: (tenantId: string, options?: SyncRunOptions) => Promise<SyncRunResult>;
  pullFn?: (tenantId: string, options?: InboundSyncOptions) => Promise<InboundSyncResult>;
  listConflictsFn?: (tenantId: string) => Promise<SyncConflictRecord[]>;
  resolveConflictFn?: (
    tenantId: string,
    conflictId: string,
    resolution: SyncConflictResolution,
  ) => Promise<SyncConflictRecord>;
  recoverFn?: (tenantId: string, now?: number) => Promise<number>;
  getSummaryFn?: (tenantId: string) => Promise<SyncQueueSummary>;
  listOpsFn?: (
    tenantId: string,
    status?: SyncOperation["status"],
  ) => Promise<SyncOperation[]>;
  retryOneFn?: (tenantId: string, syncQueueId: string, now?: number) => Promise<SyncOperation>;
  retryAllFn?: (tenantId: string, now?: number) => Promise<number>;
  isOnlineFn?: () => boolean;
  isAuthorizedFn?: () => boolean;
  isConfiguredFn?: () => boolean;
  subscribeOnline?: (cb: () => void) => () => void;
  subscribeOffline?: (cb: () => void) => () => void;
  subscribeVisibility?: (cb: () => void) => () => void;
  setIntervalFn?: (cb: () => void, ms: number) => ReturnType<typeof setInterval> | number;
  clearIntervalFn?: (id: ReturnType<typeof setInterval> | number) => void;
  setTimeoutFn?: (cb: () => void, ms: number) => ReturnType<typeof setTimeout> | number;
  clearTimeoutFn?: (id: ReturnType<typeof setTimeout> | number) => void;
  nowFn?: () => number;
  syncOptions?: Omit<SyncRunOptions, "shouldContinue" | "recoverStuck">;
}

export interface SyncSchedulerController {
  start: () => Promise<void>;
  stop: () => void;
  triggerNow: (reason?: SyncTriggerReason) => Promise<SyncRunResult | null>;
  refreshStatus: () => Promise<SyncSchedulerSnapshot>;
  retryFailed: () => Promise<number>;
  retryOne: (syncQueueId: string) => Promise<boolean>;
  resolveConflict: (
    conflictId: string,
    resolution: SyncConflictResolution,
  ) => Promise<SyncConflictRecord>;
  getSnapshot: () => SyncSchedulerSnapshot;
  subscribe: (listener: (snapshot: SyncSchedulerSnapshot) => void) => () => void;
  isRunning: () => boolean;
}

const DEFAULT_INTERVAL_MS = 15_000;
const DEFAULT_MIN_RETRY_DELAY_MS = 1_000;
const MAX_ERROR_LENGTH = 180;

function sanitizeErrorMessage(message?: string): string {
  if (!message) return "Sync failed. Please retry.";
  const cleaned = message
    .replace(/(bearer\s+)?[a-zA-Z0-9_-]{32,}\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+/gi, "[redacted]")
    .trim();
  return cleaned.length > MAX_ERROR_LENGTH
    ? `${cleaned.slice(0, MAX_ERROR_LENGTH)}…`
    : cleaned;
}

export function formatSyncTimestamp(timestamp?: number): string {
  if (!timestamp) return "Not yet confirmed";
  try {
    return new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(timestamp));
  } catch {
    return "Unknown";
  }
}

function toFailedItem(op: SyncOperation): SyncFailedItem {
  return {
    id: op.id,
    operationId: op.operationId || `legacy:${op.id}`,
    entity: op.entity,
    recordId: op.recordId,
    operation: op.operation,
    attempts: op.attempts ?? 0,
    updatedAt: op.updatedAt ?? op.createdAt,
    error: sanitizeErrorMessage(op.conflictReason || op.lastError),
    errorCode: op.lastErrorCode,
    conflictReason: op.conflictReason
      ? sanitizeErrorMessage(op.conflictReason)
      : undefined,
  };
}

function getDefaultOnline(): boolean {
  if (typeof navigator === "undefined") return true;
  return navigator.onLine;
}

function createWindowEventSubscription(eventName: "online" | "offline") {
  return (cb: () => void) => {
    if (typeof window === "undefined") return () => {};
    window.addEventListener(eventName, cb);
    return () => window.removeEventListener(eventName, cb);
  };
}

function defaultSubscribeVisibility(cb: () => void) {
  if (typeof document === "undefined") return () => {};
  const handler = () => {
    if (document.visibilityState === "visible") cb();
  };
  document.addEventListener("visibilitychange", handler);
  return () => document.removeEventListener("visibilitychange", handler);
}

function computeNextRetryAt(pendingOps: SyncOperation[], now: number): number | undefined {
  let earliest: number | undefined;
  for (const op of pendingOps) {
    if (typeof op.nextRetryAt === "number" && op.nextRetryAt > now) {
      if (earliest === undefined || op.nextRetryAt < earliest) {
        earliest = op.nextRetryAt;
      }
    }
  }
  return earliest;
}

function deriveState(params: {
  online: boolean;
  isConfigured: boolean;
  isAuthorized: boolean;
  activeWorker: boolean;
  failed: number;
  openConflicts?: number;
  lastError?: string;
}): SyncSchedulerState {
  if (!params.isConfigured || !params.isAuthorized) return "paused";
  if (!params.online) return "offline";
  if (params.activeWorker) return "syncing";
  if (params.failed > 0 || (params.openConflicts ?? 0) > 0 || Boolean(params.lastError)) {
    return "error";
  }
  return "idle";
}

export function createSyncScheduler(
  config: SyncSchedulerConfig,
): SyncSchedulerController {
  const tenantId = config.tenantId?.trim() || "";
  const intervalMs = Math.max(250, config.intervalMs ?? DEFAULT_INTERVAL_MS);
  const minRetryDelayMs = Math.max(
    10,
    config.minRetryDelayMs ?? DEFAULT_MIN_RETRY_DELAY_MS,
  );
  const maxRetryDelayMs = Math.max(
    minRetryDelayMs,
    config.maxRetryDelayMs ?? DEFAULT_RETRY_CAP_MS,
  );

  const syncFn = config.syncFn ?? syncPendingOperations;
  const pullFn = config.pullFn ?? pullInboundChanges;
  const listConflictsFn = config.listConflictsFn ?? listOpenSyncConflicts;
  const resolveConflictFn =
    config.resolveConflictFn ??
    ((tid: string, cid: string, res: SyncConflictResolution) =>
      resolveSyncConflict(tid, cid, res));
  const recoverFn = config.recoverFn ?? recoverStuckSyncOperations;
  const getSummaryFn = config.getSummaryFn ?? getSyncSummary;
  const listOpsFn = config.listOpsFn ?? listSyncOperations;
  const retryOneFn = config.retryOneFn ?? retryFailedOperation;
  const retryAllFn = config.retryAllFn ?? retryAllFailedOperations;
  const isOnlineFn = config.isOnlineFn ?? getDefaultOnline;
  const isAuthorizedFn = config.isAuthorizedFn ?? (() => Boolean(tenantId));
  const isConfiguredFn = config.isConfiguredFn ?? (() => firebaseConfigured && Boolean(firestore));
  const subscribeOnline =
    config.subscribeOnline ?? createWindowEventSubscription("online");
  const subscribeOffline =
    config.subscribeOffline ?? createWindowEventSubscription("offline");
  const subscribeVisibility =
    config.subscribeVisibility ?? defaultSubscribeVisibility;
  const setIntervalFn = config.setIntervalFn ?? setInterval;
  const clearIntervalFn = config.clearIntervalFn ?? clearInterval;
  const setTimeoutFn = config.setTimeoutFn ?? setTimeout;
  const clearTimeoutFn = config.clearTimeoutFn ?? clearTimeout;
  const nowFn = config.nowFn ?? (() => Date.now());

  const listeners = new Set<(snapshot: SyncSchedulerSnapshot) => void>();

  let started = false;
  let disposed = false;
  let runGeneration = 0;
  let intervalId: ReturnType<typeof setInterval> | number | null = null;
  let retryTimeoutId: ReturnType<typeof setTimeout> | number | null = null;
  let unsubOnline: (() => void) | null = null;
  let unsubOffline: (() => void) | null = null;
  let unsubVisibility: (() => void) | null = null;
  let inFlightPromise: Promise<SyncRunResult | null> | null = null;
  let inFlightToken: object | null = null;

  let snapshot: SyncSchedulerSnapshot = {
    tenantId,
    state: deriveState({
      online: isOnlineFn(),
      isConfigured: isConfiguredFn(),
      isAuthorized: isAuthorizedFn(),
      activeWorker: false,
      failed: 0,
      openConflicts: 0,
    }),
    online: isOnlineFn(),
    isConfigured: isConfiguredFn(),
    isAuthorized: isAuthorizedFn(),
    activeWorker: false,
    pending: 0,
    syncing: 0,
    synced: 0,
    failed: 0,
    total: 0,
    failedItems: [],
    openConflicts: 0,
    conflicts: [],
  };

  function emit(next: SyncSchedulerSnapshot) {
    snapshot = next;
    for (const listener of listeners) {
      try {
        listener(next);
      } catch {
        // Isolate subscriber errors from scheduler lifecycle.
      }
    }
  }

  function clearRetryTimer() {
    if (retryTimeoutId !== null) {
      clearTimeoutFn(retryTimeoutId as ReturnType<typeof setTimeout>);
      retryTimeoutId = null;
    }
  }

  function scheduleRetryWake(nextRetryAt?: number) {
    clearRetryTimer();
    if (disposed || !started || !nextRetryAt) return;
    if (!isOnlineFn() || !isConfiguredFn() || !isAuthorizedFn()) return;

    const rawDelay = nextRetryAt - nowFn();
    const clampedDelay = Math.min(
      maxRetryDelayMs,
      Math.max(minRetryDelayMs, rawDelay),
    );
    retryTimeoutId = setTimeoutFn(() => {
      retryTimeoutId = null;
      if (disposed || !started) return;
      void triggerNow("retry");
    }, clampedDelay);
  }

  function canRunSync(): boolean {
    if (disposed || !tenantId) return false;
    if (!isConfiguredFn()) return false;
    if (!isAuthorizedFn()) return false;
    if (!isOnlineFn()) return false;
    return true;
  }

  async function refreshStatus(
    overrides?: Partial<
      Pick<
        SyncSchedulerSnapshot,
        | "lastRunAt"
        | "lastTrigger"
        | "lastError"
        | "activeWorker"
        | "lastPulledAt"
        | "lastPullInserted"
        | "lastPullUpdated"
        | "lastPullError"
      >
    >,
  ): Promise<SyncSchedulerSnapshot> {
    if (disposed) return snapshot;

    const gen = runGeneration;
    const online = isOnlineFn();
    const isConfigured = isConfiguredFn();
    const isAuthorized = isAuthorizedFn();

    if (!tenantId || !isAuthorized) {
      const next: SyncSchedulerSnapshot = {
        ...snapshot,
        online,
        isConfigured,
        isAuthorized,
        activeWorker: false,
        state: deriveState({
          online,
          isConfigured,
          isAuthorized,
          activeWorker: false,
          failed: snapshot.failed,
          openConflicts: snapshot.openConflicts,
          lastError: overrides?.lastError,
        }),
        ...(overrides ?? {}),
      };
      emit(next);
      return next;
    }

    try {
      const [summary, failedOps, pendingOps, openConflicts] = await Promise.all([
        getSummaryFn(tenantId),
        listOpsFn(tenantId, "failed"),
        listOpsFn(tenantId, "pending"),
        listConflictsFn(tenantId).catch(() => [] as SyncConflictRecord[]),
      ]);

      if (disposed || gen !== runGeneration) return snapshot;

      const now = nowFn();
      const nextRetryAt = computeNextRetryAt(pendingOps, now);
      const activeWorker = overrides?.activeWorker ?? Boolean(inFlightPromise);
      const lastError =
        overrides && "lastError" in overrides
          ? overrides.lastError
          : failedOps.length > 0
            ? sanitizeErrorMessage(
                failedOps[0].conflictReason || failedOps[0].lastError,
              )
            : undefined;

      const next: SyncSchedulerSnapshot = {
        tenantId,
        online,
        isConfigured,
        isAuthorized,
        activeWorker,
        pending: summary.pending,
        syncing: summary.syncing,
        synced: summary.synced,
        failed: summary.failed,
        total: summary.total,
        lastSyncedAt: summary.lastSyncedAt,
        lastRunAt: overrides?.lastRunAt ?? snapshot.lastRunAt,
        lastTrigger: overrides?.lastTrigger ?? snapshot.lastTrigger,
        lastError,
        nextRetryAt,
        failedItems: failedOps.slice(0, 20).map(toFailedItem),
        lastPulledAt:
          overrides && "lastPulledAt" in overrides
            ? overrides.lastPulledAt
            : snapshot.lastPulledAt,
        lastPullInserted:
          overrides && "lastPullInserted" in overrides
            ? overrides.lastPullInserted
            : snapshot.lastPullInserted,
        lastPullUpdated:
          overrides && "lastPullUpdated" in overrides
            ? overrides.lastPullUpdated
            : snapshot.lastPullUpdated,
        lastPullError:
          overrides && "lastPullError" in overrides
            ? overrides.lastPullError
            : snapshot.lastPullError,
        openConflicts: openConflicts.length,
        conflicts: openConflicts.slice(0, 25),
        state: deriveState({
          online,
          isConfigured,
          isAuthorized,
          activeWorker,
          failed: summary.failed,
          openConflicts: openConflicts.length,
          lastError,
        }),
      };

      emit(next);
      if (!activeWorker && nextRetryAt) {
        scheduleRetryWake(nextRetryAt);
      }
      return next;
    } catch (err) {
      if (disposed || gen !== runGeneration) return snapshot;
      const message = sanitizeErrorMessage(
        err instanceof Error ? err.message : String(err),
      );
      const next: SyncSchedulerSnapshot = {
        ...snapshot,
        online,
        isConfigured,
        isAuthorized,
        activeWorker: false,
        lastError: message,
        state: deriveState({
          online,
          isConfigured,
          isAuthorized,
          activeWorker: false,
          failed: snapshot.failed,
          lastError: message,
        }),
      };
      emit(next);
      return next;
    }
  }

  async function triggerNow(
    reason: SyncTriggerReason = "manual",
  ): Promise<SyncRunResult | null> {
    if (disposed || !tenantId) return null;

    // Single-flight guard: never start duplicate concurrent workers.
    if (inFlightPromise) {
      return null;
    }

    const online = isOnlineFn();
    const isConfigured = isConfiguredFn();
    const isAuthorized = isAuthorizedFn();

    if (!online || !isConfigured || !isAuthorized) {
      clearRetryTimer();
      await refreshStatus({
        activeWorker: false,
        lastTrigger: reason,
        lastError: undefined,
      });
      return null;
    }

    const gen = runGeneration;
    const token = {};
    inFlightToken = token;
    clearRetryTimer();

    const run = (async (): Promise<SyncRunResult | null> => {
      emit({
        ...snapshot,
        online: true,
        isConfigured: true,
        isAuthorized: true,
        activeWorker: true,
        lastTrigger: reason,
        state: "syncing",
      });

      let runError: string | undefined;
      let result: SyncRunResult | null = null;
      let pullInserted: number | undefined;
      let pullUpdated: number | undefined;
      let lastPulledAt: number | undefined;
      let lastPullError: string | undefined;

      try {
        await recoverFn(tenantId, nowFn());

        if (disposed || gen !== runGeneration || !canRunSync()) {
          return null;
        }

        result = await syncFn(tenantId, {
          ...(config.syncOptions ?? {}),
          recoverStuck: false,
          shouldContinue: () =>
            !disposed && gen === runGeneration && canRunSync(),
        });

        if (result.errors.length > 0) {
          runError = sanitizeErrorMessage(result.errors[0].message);
        }

        const shouldRunPull =
          Boolean(config.pullFn) || !config.syncOptions?.skipSessionCheck;

        if (shouldRunPull && !disposed && gen === runGeneration && canRunSync()) {
          try {
            const pullResult = await pullFn(tenantId, {
              shouldContinue: () =>
                !disposed && gen === runGeneration && canRunSync(),
            });
            if (!pullResult.skippedConcurrent) {
              pullInserted = pullResult.inserted;
              pullUpdated = pullResult.updated;
              lastPulledAt = nowFn();
            }
            if (pullResult.errors.length > 0) {
              lastPullError = sanitizeErrorMessage(
                `${pullResult.errors[0].collection}: ${pullResult.errors[0].message}`,
              );
            }
          } catch (pullErr) {
            lastPullError = sanitizeErrorMessage(
              pullErr instanceof Error ? pullErr.message : String(pullErr),
            );
          }
        }
      } catch (err) {
        runError = sanitizeErrorMessage(
          err instanceof Error ? err.message : String(err),
        );
      } finally {
        if (inFlightToken === token) {
          inFlightToken = null;
          inFlightPromise = null;
        }
      }

      if (disposed || gen !== runGeneration) {
        return result;
      }

      await refreshStatus({
        activeWorker: false,
        lastRunAt: nowFn(),
        lastTrigger: reason,
        lastError: runError,
        ...(lastPulledAt !== undefined ? { lastPulledAt } : {}),
        ...(pullInserted !== undefined ? { lastPullInserted: pullInserted } : {}),
        ...(pullUpdated !== undefined ? { lastPullUpdated: pullUpdated } : {}),
        lastPullError,
      });

      return result;
    })();

    inFlightPromise = run;
    return run;
  }

  async function start(): Promise<void> {
    if (disposed || !tenantId || started) return;
    started = true;

    // Recover orphaned `syncing` operations from an abrupt close/restart immediately,
    // even if currently offline, so local queue counts reflect true pending state.
    if (isAuthorizedFn()) {
      try {
        await recoverFn(tenantId, nowFn());
      } catch {
        // Non-fatal: next sync attempt retries recovery.
      }
    }

    if (disposed || !started) return;

    unsubOnline = subscribeOnline(() => {
      if (disposed || !started) return;
      void triggerNow("online");
    });

    unsubOffline = subscribeOffline(() => {
      if (disposed || !started) return;
      clearRetryTimer();
      void refreshStatus({ activeWorker: Boolean(inFlightPromise) });
    });

    unsubVisibility = subscribeVisibility(() => {
      if (disposed || !started) return;
      if (isOnlineFn() && isConfiguredFn() && isAuthorizedFn()) {
        void triggerNow("visibility");
      } else {
        void refreshStatus();
      }
    });

    intervalId = setIntervalFn(() => {
      if (disposed || !started) return;
      if (isOnlineFn() && isConfiguredFn() && isAuthorizedFn()) {
        void triggerNow("interval");
      } else {
        void refreshStatus();
      }
    }, intervalMs);

    await refreshStatus();
    if (disposed || !started) return;

    if (canRunSync()) {
      await triggerNow("startup");
    }
  }

  function stop(): void {
    if (disposed) return;
    disposed = true;
    started = false;
    runGeneration += 1;

    if (intervalId !== null) {
      clearIntervalFn(intervalId as ReturnType<typeof setInterval>);
      intervalId = null;
    }
    clearRetryTimer();

    unsubOnline?.();
    unsubOffline?.();
    unsubVisibility?.();
    unsubOnline = null;
    unsubOffline = null;
    unsubVisibility = null;

    inFlightToken = null;
    inFlightPromise = null;
    listeners.clear();
  }

  async function retryFailed(): Promise<number> {
    if (disposed || !tenantId || !isAuthorizedFn()) return 0;
    const count = await retryAllFn(tenantId, nowFn());
    await refreshStatus({ lastError: undefined });
    if (count > 0 && canRunSync()) {
      void triggerNow("manual");
    }
    return count;
  }

  async function retryOne(syncQueueId: string): Promise<boolean> {
    if (disposed || !tenantId || !isAuthorizedFn()) return false;
    const updated = await retryOneFn(tenantId, syncQueueId, nowFn());
    await refreshStatus({ lastError: undefined });
    if (updated.status === "pending" && canRunSync()) {
      void triggerNow("manual");
    }
    return updated.status === "pending";
  }

  async function resolveConflict(
    conflictId: string,
    resolution: SyncConflictResolution,
  ): Promise<SyncConflictRecord> {
    if (disposed || !tenantId || !isAuthorizedFn()) {
      throw new Error("Sync scheduler is not authorized for this store.");
    }
    const resolved = await resolveConflictFn(tenantId, conflictId, resolution);
    await refreshStatus();
    return resolved;
  }

  function getSnapshot(): SyncSchedulerSnapshot {
    return snapshot;
  }

  function subscribe(
    listener: (next: SyncSchedulerSnapshot) => void,
  ): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function isRunning(): boolean {
    return started && !disposed;
  }

  return {
    start,
    stop,
    triggerNow,
    refreshStatus,
    retryFailed,
    retryOne,
    resolveConflict,
    getSnapshot,
    subscribe,
    isRunning,
  };
}

let activeScheduler: {
  tenantId: string;
  userId: string;
  role: StoreRole | null;
  controller: SyncSchedulerController;
} | null = null;

const activeSchedulerListeners = new Set<() => void>();

function notifyActiveSchedulerListeners() {
  for (const listener of activeSchedulerListeners) {
    try {
      listener();
    } catch {
      // Keep scheduler lifecycle isolated from UI listener errors.
    }
  }
}

function isProductionSessionAuthorized(
  tenantId: string,
  userId: string,
  expectedRole?: StoreRole | null,
): boolean {
  try {
    const access = getServiceAccess();
    if (access.tenantId !== tenantId || access.userId !== userId) {
      return false;
    }
    if (expectedRole && access.role !== expectedRole) {
      return false;
    }
    if (auth && auth.currentUser && auth.currentUser.uid !== userId) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Starts (or replaces) the single active background sync scheduler for the
 * verified store member session. Automatically stops any previous tenant's
 * scheduler to preserve strict tenant isolation.
 */
export function startTenantSyncScheduler(
  tenantId: string,
  userId: string,
  options?: { intervalMs?: number; role?: StoreRole | null },
): SyncSchedulerController {
  const cleanTenantId = tenantId.trim();
  const cleanUserId = userId.trim();
  let currentRole: StoreRole | null = options?.role ?? null;
  if (!currentRole) {
    try {
      currentRole = getServiceAccess().role;
    } catch {
      currentRole = null;
    }
  }

  if (
    activeScheduler &&
    activeScheduler.tenantId === cleanTenantId &&
    activeScheduler.userId === cleanUserId &&
    activeScheduler.role === currentRole &&
    activeScheduler.controller.isRunning()
  ) {
    return activeScheduler.controller;
  }

  if (activeScheduler) {
    activeScheduler.controller.stop();
    activeScheduler = null;
  }

  const controller = createSyncScheduler({
    tenantId: cleanTenantId,
    userId: cleanUserId,
    intervalMs: options?.intervalMs ?? DEFAULT_INTERVAL_MS,
    isAuthorizedFn: () =>
      isProductionSessionAuthorized(cleanTenantId, cleanUserId, currentRole),
    isConfiguredFn: () => firebaseConfigured && Boolean(firestore),
  });

  activeScheduler = {
    tenantId: cleanTenantId,
    userId: cleanUserId,
    role: currentRole,
    controller,
  };
  notifyActiveSchedulerListeners();

  void controller.start();
  return controller;
}

export function stopTenantSyncScheduler(controller?: SyncSchedulerController): void {
  if (!activeScheduler) return;
  if (controller && activeScheduler.controller !== controller) return;
  activeScheduler.controller.stop();
  activeScheduler = null;
  notifyActiveSchedulerListeners();
}

export function getActiveSyncScheduler(): SyncSchedulerController | null {
  return activeScheduler?.controller ?? null;
}

export function subscribeActiveScheduler(listener: () => void): () => void {
  activeSchedulerListeners.add(listener);
  return () => {
    activeSchedulerListeners.delete(listener);
  };
}
