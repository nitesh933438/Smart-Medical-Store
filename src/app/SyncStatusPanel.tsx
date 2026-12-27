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
  formatSyncTimestamp,
  getActiveSyncScheduler,
  subscribeActiveScheduler,
  type SyncSchedulerController,
  type SyncSchedulerSnapshot,
} from "../database/cloud/syncScheduler";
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
};

const NOOP_UNSUBSCRIBE = () => {};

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

function getSyncLabel(snapshot: SyncSchedulerSnapshot): string {
  if (!snapshot.isConfigured) return "Cloud off";
  if (!snapshot.isAuthorized) return "Paused";
  if (!snapshot.online) {
    return snapshot.pending > 0 ? `${snapshot.pending} queued` : "Offline";
  }
  if (snapshot.activeWorker || snapshot.state === "syncing") {
    return "Syncing…";
  }
  if (snapshot.failed > 0) {
    return `${snapshot.failed} failed`;
  }
  if (snapshot.pending > 0) {
    return `${snapshot.pending} pending`;
  }
  return "Synced";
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
  if (snapshot.failed > 0 || snapshot.state === "error") {
    return <AlertTriangle size={14} />;
  }
  return <CheckCircle2 size={14} />;
}

interface SyncStatusButtonProps {
  scheduler?: SyncSchedulerController | null;
}

export function SyncStatusButton({ scheduler: explicitScheduler }: SyncStatusButtonProps) {
  const scheduler = useResolvedScheduler(explicitScheduler);
  const snapshot = useSyncSchedulerSnapshot(scheduler);
  const [open, setOpen] = useState(false);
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

  const label = getSyncLabel(snapshot);

  function toggleOpen() {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen && scheduler) {
      void scheduler.refreshStatus();
    }
  }

  return (
    <div className="sync-control" ref={containerRef}>
      <button
        ref={triggerRef}
        type="button"
        className={`sync-trigger state-${snapshot.state}`}
        aria-expanded={open}
        aria-label={`Cloud sync status: ${label}`}
        title={`Cloud sync: ${label}`}
        onClick={toggleOpen}
      >
        {renderStatusIcon(snapshot)}
        <span className="sync-trigger-label">{label}</span>
      </button>

      {open && (
        <div
          className="sync-popover"
          role="dialog"
          aria-label="Cloud synchronization status"
        >
          <div className="sync-popover-head">
            <div>
              <b>Cloud sync</b>
              <small>
                {snapshot.isConfigured
                  ? snapshot.online
                    ? "Background sync active"
                    : "Offline — local changes are queued safely"
                  : "Firebase cloud sync is not configured"}
              </small>
            </div>
            <button
              type="button"
              className="sync-close-btn"
              aria-label="Close sync panel"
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
              <span>Pending</span>
            </div>
            <div className="sync-count-box">
              <strong>{snapshot.syncing}</strong>
              <span>Syncing</span>
            </div>
            <div className="sync-count-box tone-good">
              <strong>{snapshot.synced}</strong>
              <span>Synced</span>
            </div>
            <div className="sync-count-box tone-error">
              <strong>{snapshot.failed}</strong>
              <span>Failed</span>
            </div>
          </div>

          <div className="sync-meta">
            <div className="sync-meta-row">
              <span>Last confirmed</span>
              <b>{formatSyncTimestamp(snapshot.lastSyncedAt)}</b>
            </div>
            <div className="sync-meta-row">
              <span>Last attempt</span>
              <b>{snapshot.lastRunAt ? formatSyncTimestamp(snapshot.lastRunAt) : "—"}</b>
            </div>
            {snapshot.nextRetryAt && snapshot.online && (
              <div className="sync-meta-row">
                <span>Next retry</span>
                <b>{formatSyncTimestamp(snapshot.nextRetryAt)}</b>
              </div>
            )}
          </div>

          {!snapshot.online && (
            <div className="sync-note">
              Operations remain safely stored on this device and will sync automatically when connectivity returns.
            </div>
          )}

          {snapshot.lastError && snapshot.failed === 0 && (
            <div className="sync-note">{snapshot.lastError}</div>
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
                      Retry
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
              {snapshot.activeWorker ? "Syncing…" : "Sync now"}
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
                Retry failed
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
  const canSync =
    Boolean(scheduler) &&
    snapshot.online &&
    snapshot.isConfigured &&
    snapshot.isAuthorized &&
    !snapshot.activeWorker;

  const statusText = getSyncLabel(snapshot);
  const statusClass =
    snapshot.failed > 0
      ? "error"
      : !snapshot.online || !snapshot.isConfigured || !snapshot.isAuthorized || snapshot.pending > 0
        ? "pending"
        : "good";

  return (
    <>
      <div className="health-row">
        <span>Cloud sync</span>
        <b className={statusClass}>{statusText}</b>
      </div>

      <div className="health-row">
        <span>Queued / Failed</span>
        <b>
          {snapshot.pending} pending · {snapshot.failed} failed
        </b>
      </div>

      <div className="sync-health-action">
        <small>Last confirmed: {formatSyncTimestamp(snapshot.lastSyncedAt)}</small>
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
          {snapshot.activeWorker ? "Syncing…" : "Sync now"}
        </button>
      </div>
    </>
  );
}
