import {
  AlertCircle,
  CheckCircle2,
  Info,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import { STATE_FEEDBACK_DICT } from "../utils/i18nCore";
import { useModuleT } from "../utils/useAppLang";

interface LoadingStateProps {
  label?: string;
  compact?: boolean;
}

export function LoadingState({
  label,
  compact = false,
}: LoadingStateProps) {
  const { tx } = useModuleT(STATE_FEEDBACK_DICT);
  const resolvedLabel = label ?? tx("loading");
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
      <span className="sms-loading-label">{resolvedLabel}</span>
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
  retryLabel,
  onDismiss,
  dismissLabel,
  actions,
}: StatusBannerProps) {
  const { tx } = useModuleT(STATE_FEEDBACK_DICT);
  const resolvedRetry = retryLabel ?? tx("retry");
  const resolvedDismiss = dismissLabel ?? tx("dismiss");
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
              {resolvedRetry}
            </button>
          )}
          {onDismiss && (
            <button
              type="button"
              className="sms-icon-dismiss"
              aria-label={resolvedDismiss}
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
  title,
  subtitle,
  body,
}: PermissionDeniedCardProps) {
  const { tx } = useModuleT(STATE_FEEDBACK_DICT);
  const resolvedTitle = title ?? tx("accessRestrictedTitle");
  const resolvedSubtitle = subtitle ?? tx("accessRestrictedSub");
  const resolvedBody = body ?? tx("accessRestrictedBody");
  return (
    <section className="panel" role="region" aria-label={resolvedTitle}>
      <div className="panel-heading">
        <div>
          <h2>{resolvedTitle}</h2>
          <p>{resolvedSubtitle}</p>
        </div>
      </div>

      <EmptyState
        icon={<ShieldCheck size={24} />}
        title={resolvedTitle}
        description={resolvedBody}
      />
    </section>
  );
}
