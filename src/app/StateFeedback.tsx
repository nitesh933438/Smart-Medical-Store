import {
  AlertCircle,
  CheckCircle2,
  Info,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import type { ReactNode } from "react";

interface LoadingStateProps {
  label?: string;
  compact?: boolean;
}

export function LoadingState({
  label = "Loading…",
  compact = false,
}: LoadingStateProps) {
  return (
    <div
      className={`sms-state-loading ${compact ? "is-compact" : ""}`}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="sms-skeleton-header" aria-hidden="true" />
      {!compact && (
        <div className="sms-skeleton-grid" aria-hidden="true">
          <div className="sms-skeleton-card" />
          <div className="sms-skeleton-card" />
          <div className="sms-skeleton-card" />
        </div>
      )}
      <span className="sms-loading-label">{label}</span>
    </div>
  );
}

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
}: EmptyStateProps) {
  return (
    <div className="empty-state">
      <div aria-hidden="true">{icon}</div>
      <b>{title}</b>
      <p>{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          className="sms-btn-secondary sms-empty-action"
          onClick={onAction}
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

interface StatusBannerProps {
  tone: "error" | "warning" | "success" | "info";
  title?: string;
  children: ReactNode;
  onRetry?: () => void;
  retryLabel?: string;
  onDismiss?: () => void;
  dismissLabel?: string;
  actions?: ReactNode;
}

export function StatusBanner({
  tone,
  title,
  children,
  onRetry,
  retryLabel = "Retry",
  onDismiss,
  dismissLabel = "Dismiss",
  actions,
}: StatusBannerProps) {
  const Icon =
    tone === "success"
      ? CheckCircle2
      : tone === "info"
        ? Info
        : AlertCircle;

  const isAlert = tone === "error" || tone === "warning";

  return (
    <div
      className={`sms-banner tone-${tone}`}
      role={isAlert ? "alert" : "status"}
      aria-live={isAlert ? "assertive" : "polite"}
    >
      <Icon size={18} className="sms-banner-icon" aria-hidden="true" />
      <div className="sms-banner-body">
        {title && <strong>{title}</strong>}
        <div className="sms-banner-text">{children}</div>
      </div>
      {(actions || onRetry || onDismiss) && (
        <div className="sms-banner-actions">
          {actions}
          {onRetry && (
            <button
              type="button"
              className="sms-btn-secondary"
              onClick={onRetry}
            >
              <RefreshCw size={14} aria-hidden="true" />
              {retryLabel}
            </button>
          )}
          {onDismiss && (
            <button
              type="button"
              className="sms-icon-dismiss"
              aria-label={dismissLabel}
              onClick={onDismiss}
            >
              <X size={15} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

interface PermissionDeniedCardProps {
  title?: string;
  subtitle?: string;
  body?: string;
}

export function PermissionDeniedCard({
  title = "Access Restricted",
  subtitle = "You do not have permission to open this module.",
  body = "Contact your store owner or administrator if you need access to this module.",
}: PermissionDeniedCardProps) {
  return (
    <section className="panel" role="region" aria-label={title}>
      <div className="panel-heading">
        <div>
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
      </div>

      <EmptyState
        icon={<ShieldCheck size={24} />}
        title={title}
        description={body}
      />
    </section>
  );
}
