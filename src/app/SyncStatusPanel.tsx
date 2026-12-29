import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  PauseCircle,
  RefreshCw,
  RotateCcw,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import {
  getActiveSyncScheduler,
  subscribeActiveScheduler,
  type SyncSchedulerController,
  type SyncSchedulerSnapshot,
} from "../database/cloud/syncScheduler";
import { getServiceAccess } from "../database/local/serviceAccess";
import {
  APP_LANG_CHANGE_EVENT,
  formatLocalizedDate,
  readAppLang,
  t,
  type AppLang,
} from "../utils/i18n";
import { localizeError, logAndLocalizeError } from "../utils/errorLocalization";
import type { SyncConflictRecord } from "../types/domain";
import "./SyncStatusPanel.css";

const EMPTY_SNAPSHOT: SyncSchedulerSnapshot = {
  tenantId: "",
  state: "paused",
  online: typeof navigator !== "undefined" ? navigator.onLine : true,
  isConfigured: false,
  isAuthorized: false,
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

const NOOP_UNSUBSCRIBE = () => {};

function conflictReasonLabel(
  reason: SyncConflictRecord["reason"],
  lang: AppLang,
): string {
  switch (reason) {
    case "pending_local_edit":
      return t("syncConflictPendingLocal", lang);
    case "immutable_mismatch":
      return t("syncConflictImmutable", lang);
    case "stock_or_balance_divergence":
      return t("syncConflictDivergence", lang);
    case "version_conflict":
      return t("syncConflictVersion", lang);
    case "tenant_mismatch":
      return t("syncConflictTenantMismatch", lang);
    case "invalid_remote_record":
      return t("syncConflictInvalidRemote", lang);
  }
}

function useAppLang(): AppLang {
  const [lang, setLang] = useState<AppLang>(readAppLang);
  useEffect(() => {
    const handle = (event: Event) => {
      const next = (event as CustomEvent<AppLang>).detail;
      if (next === "en" || next === "hi") setLang(next);
    };
    window.addEventListener(APP_LANG_CHANGE_EVENT, handle);
    return () => window.removeEventListener(APP_LANG_CHANGE_EVENT, handle);
  }, []);
  return lang;
}

function useSyncSchedulerSnapshot(
  scheduler: SyncSchedulerController | null,
): SyncSchedulerSnapshot {
  const subscribe = useCallback(
    (listener: () => void) =>
      scheduler ? scheduler.subscribe(listener) : NOOP_UNSUBSCRIBE,
    [scheduler],
  );

  const getSnapshot = useCallback(
    () => (scheduler ? scheduler.getSnapshot() : EMPTY_SNAPSHOT),
    [scheduler],
  );

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

function useResolvedScheduler(
  explicit?: SyncSchedulerController | null,
): SyncSchedulerController | null {
  const active = useSyncExternalStore(
    subscribeActiveScheduler,
    getActiveSyncScheduler,
    getActiveSyncScheduler,
  );
  return explicit !== undefined ? explicit : active;
}

function getSyncLabel(snapshot: SyncSchedulerSnapshot, lang: AppLang): string {
  if (!snapshot.isConfigured) return t("syncCloudOff", lang);
  if (!snapshot.isAuthorized) return t("syncPaused", lang);
  if (!snapshot.online) {
    return snapshot.pending > 0
      ? `${snapshot.pending} ${t("syncQueuedLabel", lang)}`
      : t("offline", lang);
  }
  if (snapshot.activeWorker || snapshot.state === "syncing") {
    return t("syncingNow", lang);
  }
  if (snapshot.openConflicts > 0) {
    return `${snapshot.openConflicts} ${t("syncConflictsLabel", lang)}`;
  }
  if (snapshot.failed > 0) {
    return `${snapshot.failed} ${t("syncFailedLabel", lang)}`;
  }
  if (snapshot.pending > 0) {
    return `${snapshot.pending} ${t("syncPendingLabel", lang)}`;
  }
  return t("syncSynced", lang);
}

function renderStatusIcon(snapshot: SyncSchedulerSnapshot) {
  if (!snapshot.isConfigured || !snapshot.isAuthorized) {
    return <PauseCircle size={14} />;
  }
  if (!snapshot.online) {
    return <CloudOff size={14} />;
  }
  if (snapshot.activeWorker || snapshot.state === "syncing") {
    return <RefreshCw size={14} className="sync-spin" />;
  }
  if (snapshot.failed > 0 || snapshot.openConflicts > 0 || snapshot.state === "error") {
    return <AlertTriangle size={14} />;
  }
  return <CheckCircle2 size={14} />;
}

function canAcceptCloudForConflict(conflict: SyncConflictRecord): boolean {
  if (
    conflict.reason === "tenant_mismatch" ||
    conflict.reason === "invalid_remote_record" ||
    !conflict.remoteSnapshot
  ) {
    return false;
  }
  if (
    conflict.reason === "immutable_mismatch" ||
    conflict.reason === "stock_or_balance_divergence"
  ) {
    try {
      const access = getServiceAccess();
      return access.role === "owner" || access.role === "manager";
    } catch {
      return false;
    }
  }
  return true;
}

interface SyncStatusButtonProps {
  scheduler?: SyncSchedulerController | null;
}

export function SyncStatusButton({ scheduler: explicitScheduler }: SyncStatusButtonProps) {
  const scheduler = useResolvedScheduler(explicitScheduler);
  const snapshot = useSyncSchedulerSnapshot(scheduler);
  const lang = useAppLang();
  const [open, setOpen] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [conflictError, setConflictError] = useState("");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;

    function handleOutsideClick(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
      }
    }

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const canSync =
    Boolean(scheduler) &&
    snapshot.online &&
    snapshot.isConfigured &&
    snapshot.isAuthorized &&
    !snapshot.activeWorker;

  const label = getSyncLabel(snapshot, lang);

  function toggleOpen() {
    const nextOpen = !open;
    setOpen(nextOpen);
    setConflictError("");
    if (nextOpen && scheduler) {
      void scheduler.refreshStatus();
    }
  }

  async function handleResolve(
    conflictId: string,
    resolution: "keep_local" | "accept_cloud" | "dismiss",
  ) {
    if (!scheduler || resolvingId) return;
    setResolvingId(conflictId);
    setConflictError("");
    try {
      await scheduler.resolveConflict(conflictId, resolution);
    } catch (err) {
      setConflictError(
        logAndLocalizeError(
          "SyncStatusPanel.resolveConflict",
          err,
          lang,
          t("syncErrResolveConflict", lang),
        ),
      );
    } finally {
      setResolvingId(null);
    }
  }

  return (
    <div className="sync-control" ref={containerRef}>
      <button
        ref={triggerRef}
        type="button"
        className={`sync-trigger state-${snapshot.state}`}
        aria-expanded={open}
        aria-label={`${t("syncCloud", lang)}: ${label}`}
        title={`${t("syncCloud", lang)}: ${label}`}
        onClick={toggleOpen}
      >
        {renderStatusIcon(snapshot)}
        <span className="sync-trigger-label">{label}</span>
      </button>

      {open && (
        <div
          className="sync-popover"
          role="dialog"
          aria-label={t("syncCloud", lang)}
        >
          <div className="sync-popover-head">
            <div>
              <b>{t("syncCloud", lang)}</b>
              <small>
                {snapshot.isConfigured
                  ? snapshot.online
                    ? t("syncBackgroundActive", lang)
                    : t("syncOfflineSub", lang)
                  : t("syncNotConfigured", lang)}
              </small>
            </div>
            <button
              type="button"
              className="sync-close-btn"
              aria-label={t("syncClosePanel", lang)}
              onClick={() => {
                setOpen(false);
                triggerRef.current?.focus({ preventScroll: true });
              }}
            >
              <X size={15} />
            </button>
          </div>

          <div className="sync-counts">
            <div className="sync-count-box tone-pending">
              <strong>{snapshot.pending}</strong>
              <span>{t("syncPending", lang)}</span>
            </div>
            <div className="sync-count-box">
              <strong>{snapshot.syncing}</strong>
              <span>{t("syncSyncing", lang)}</span>
            </div>
            <div className="sync-count-box tone-good">
              <strong>{snapshot.synced}</strong>
              <span>{t("syncSynced", lang)}</span>
            </div>
            <div className="sync-count-box tone-error">
              <strong>{snapshot.failed}</strong>
              <span>{t("syncFailed", lang)}</span>
            </div>
          </div>

          <div className="sync-meta">
            <div className="sync-meta-row">
              <span>{t("syncLastConfirmed", lang)}</span>
              <b>{formatLocalizedDate(snapshot.lastSyncedAt, lang)}</b>
            </div>
            <div className="sync-meta-row">
              <span>{t("syncLastAttempt", lang)}</span>
              <b>{snapshot.lastRunAt ? formatLocalizedDate(snapshot.lastRunAt, lang) : "—"}</b>
            </div>
            <div className="sync-meta-row">
              <span>{t("syncLastPull", lang)}</span>
              <b>
                {snapshot.lastPulledAt
                  ? formatLocalizedDate(snapshot.lastPulledAt, lang)
                  : "—"}
              </b>
            </div>
            {snapshot.nextRetryAt && snapshot.online && (
              <div className="sync-meta-row">
                <span>{t("syncNextRetry", lang)}</span>
                <b>{formatLocalizedDate(snapshot.nextRetryAt, lang)}</b>
              </div>
            )}
          </div>

          {!snapshot.online && (
            <div className="sync-note">{t("syncOfflineNote", lang)}</div>
          )}

          {snapshot.lastPullError && (
            <div className="sync-note">
              {localizeError(snapshot.lastPullError, lang, t("syncErrResolveConflict", lang))}
            </div>
          )}

          {snapshot.lastError && snapshot.failed === 0 && (
            <div className="sync-note">
              {localizeError(snapshot.lastError, lang, t("syncErrResolveConflict", lang))}
            </div>
          )}

          {conflictError && (
            <div className="sync-note sync-note-error" role="alert">
              {conflictError}
            </div>
          )}

          {snapshot.conflicts.length > 0 && (
            <div className="sync-conflicts-section">
              <div className="sync-section-label">
                {t("syncConflictsTitle", lang)} ({snapshot.openConflicts})
              </div>
              <div className="sync-failed-list">
                {snapshot.conflicts.map((conflict) => {
                  const allowCloud = canAcceptCloudForConflict(conflict);
                  const restrictedByRole =
                    (conflict.reason === "immutable_mismatch" ||
                      conflict.reason === "stock_or_balance_divergence") &&
                    Boolean(conflict.remoteSnapshot) &&
                    !allowCloud;
                  const busy = resolvingId === conflict.id;

                  return (
                    <div className="sync-conflict-item" key={conflict.id}>
                      <div className="sync-failed-item-top">
                        <b>
                          {conflict.collection} · {conflictReasonLabel(conflict.reason, lang)}
                        </b>
                      </div>
                      <p>
                        {localizeError(
                          conflict.message,
                          lang,
                          t("syncErrResolveConflict", lang),
                        )}
                      </p>
                      {restrictedByRole && (
                        <small className="sync-conflict-hint">
                          {t("syncConflictAdminOnly", lang)}
                        </small>
                      )}
                      <div className="sync-conflict-actions">
                        {conflict.reason !== "tenant_mismatch" && (
                          <button
                            type="button"
                            className="text-btn"
                            disabled={busy || !snapshot.isAuthorized}
                            onClick={() => void handleResolve(conflict.id, "keep_local")}
                          >
                            {t("syncKeepLocal", lang)}
                          </button>
                        )}
                        {allowCloud && (
                          <button
                            type="button"
                            className="text-btn"
                            disabled={busy || !snapshot.isAuthorized}
                            onClick={() => void handleResolve(conflict.id, "accept_cloud")}
                          >
                            {t("syncAcceptCloud", lang)}
                          </button>
                        )}
                        <button
                          type="button"
                          className="text-btn"
                          disabled={busy || !snapshot.isAuthorized}
                          onClick={() => void handleResolve(conflict.id, "dismiss")}
                        >
                          {t("syncDismissConflict", lang)}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {snapshot.failedItems.length > 0 && (
            <div className="sync-failed-list">
              {snapshot.failedItems.map((item) => (
                <div className="sync-failed-item" key={item.id}>
                  <div className="sync-failed-item-top">
                    <b>
                      {item.entity} · {item.operation}
                    </b>
                    <button
                      type="button"
                      className="text-btn"
                      disabled={!snapshot.isAuthorized || snapshot.activeWorker}
                      onClick={() => {
                        if (scheduler) {
                          void scheduler.retryOne(item.id);
                        }
                      }}
                    >
                      {t("syncRetryOne", lang)}
                    </button>
                  </div>
                  <p>{item.conflictReason || item.error}</p>
                </div>
              ))}
            </div>
          )}

          <div className="sync-actions">
            <button
              type="button"
              className="sync-btn primary"
              disabled={!canSync}
              onClick={() => {
                if (scheduler) {
                  void scheduler.triggerNow("manual");
                }
              }}
            >
              <RefreshCw
                size={13}
                className={snapshot.activeWorker ? "sync-spin" : ""}
              />
              {snapshot.activeWorker ? t("syncingNow", lang) : t("syncNow", lang)}
            </button>

            {snapshot.failed > 0 && (
              <button
                type="button"
                className="sync-btn"
                disabled={!snapshot.isAuthorized || snapshot.activeWorker}
                onClick={() => {
                  if (scheduler) {
                    void scheduler.retryFailed();
                  }
                }}
              >
                <RotateCcw size={13} />
                {t("syncRetryFailed", lang)}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

interface SyncHealthRowsProps {
  scheduler?: SyncSchedulerController | null;
}

export function SyncHealthRows({ scheduler: explicitScheduler }: SyncHealthRowsProps) {
  const scheduler = useResolvedScheduler(explicitScheduler);
  const snapshot = useSyncSchedulerSnapshot(scheduler);
  const lang = useAppLang();
  const canSync =
    Boolean(scheduler) &&
    snapshot.online &&
    snapshot.isConfigured &&
    snapshot.isAuthorized &&
    !snapshot.activeWorker;

  const statusText = getSyncLabel(snapshot, lang);
  const statusClass =
    snapshot.failed > 0 || snapshot.openConflicts > 0
      ? "error"
      : !snapshot.online || !snapshot.isConfigured || !snapshot.isAuthorized || snapshot.pending > 0
        ? "pending"
        : "good";

  return (
    <>
      <div className="health-row">
        <span>{t("syncCloud", lang)}</span>
        <b className={statusClass}>{statusText}</b>
      </div>

      <div className="health-row">
        <span>{t("syncQueuedFailed", lang)}</span>
        <b>
          {snapshot.pending} {t("syncPendingLabel", lang)} · {snapshot.failed}{" "}
          {t("syncFailedLabel", lang)}
          {snapshot.openConflicts > 0
            ? ` · ${snapshot.openConflicts} ${t("syncConflictsLabel", lang)}`
            : ""}
        </b>
      </div>

      <div className="sync-health-action">
        <small>
          {t("syncLastConfirmed", lang)}: {formatLocalizedDate(snapshot.lastSyncedAt, lang)}
        </small>
        <button
          type="button"
          className="text-btn"
          disabled={!canSync}
          onClick={() => {
            if (scheduler) {
              void scheduler.triggerNow("manual");
            }
          }}
        >
          {snapshot.activeWorker ? t("syncingNow", lang) : t("syncNow", lang)}
        </button>
      </div>
    </>
  );
}
