import { useId } from "react";
import { X } from "lucide-react";

import { useAccessibleDialog } from "./useAccessibleDialog";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "primary";
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Accessible in-app confirmation modal replacing native browser confirm popups
 * (which are blocked inside embedded frames).
 */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "danger",
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useAccessibleDialog<HTMLDivElement>({
    open,
    disabled: busy,
    onClose: onCancel,
  });

  if (!open) return null;

  return (
    <div
      className="sms-modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) {
          onCancel();
        }
      }}
    >
      <div
        ref={dialogRef}
        className="sms-modal-card sms-confirm-card"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
      >
        <div className="sms-modal-head">
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className="sms-icon-dismiss"
            onClick={onCancel}
            disabled={busy}
            aria-label="Close dialog"
          >
            <X size={18} />
          </button>
        </div>

        <p id={descriptionId} className="sms-confirm-message">
          {message}
        </p>

        <div className="sms-modal-foot">
          <button
            type="button"
            className="sms-btn-secondary"
            onClick={onCancel}
            disabled={busy}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={tone === "danger" ? "sms-btn-danger" : "sms-btn-primary"}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? "Please wait..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
