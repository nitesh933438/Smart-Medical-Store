import { Check, Download, Share, X } from "lucide-react";
import { useState } from "react";
import { t, type AppLang } from "../utils/i18n";
import { useAccessibleDialog } from "./useAccessibleDialog";
import { usePWAInstall } from "./usePWAInstall";

interface PWAInstallButtonProps {
  lang?: AppLang;
  compact?: boolean;
  showInstalledBadge?: boolean;
}

export function PWAInstallButton({
  lang = "en",
  compact = false,
  showInstalledBadge = false,
}: PWAInstallButtonProps) {
  const { canInstallPrompt, isInstalled, isIosInstallable, promptInstall } =
    usePWAInstall();
  const [iosGuideOpen, setIosGuideOpen] = useState(false);

  const dialogRef = useAccessibleDialog<HTMLDivElement>({
    open: iosGuideOpen,
    onClose: () => setIosGuideOpen(false),
  });

  if (isInstalled) {
    if (!showInstalledBadge) return null;
    return (
      <span className="sms-pwa-installed">
        <Check size={14} aria-hidden="true" />
        <span>{t("appInstalled", lang)}</span>
      </span>
    );
  }

  if (!canInstallPrompt && !isIosInstallable) {
    return null;
  }

  async function handleClick() {
    if (canInstallPrompt) {
      await promptInstall();
      return;
    }
    if (isIosInstallable) {
      setIosGuideOpen(true);
    }
  }

  return (
    <>
      <button
        type="button"
        className={compact ? "icon-btn sms-pwa-btn-compact" : "sms-pwa-btn"}
        aria-label={t("installApp", lang)}
        title={t("installApp", lang)}
        onClick={() => void handleClick()}
      >
        <Download size={16} aria-hidden="true" />
        {!compact && <span>{t("installApp", lang)}</span>}
      </button>

      {iosGuideOpen && (
        <div
          className="sms-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIosGuideOpen(false);
          }}
        >
          <div
            ref={dialogRef}
            className="sms-modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-ios-guide-title"
          >
            <div className="sms-modal-head">
              <h2 id="pwa-ios-guide-title">{t("iosInstallTitle", lang)}</h2>
              <button
                type="button"
                className="sms-icon-dismiss"
                aria-label={t("close", lang)}
                onClick={() => setIosGuideOpen(false)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <ol className="sms-ios-steps">
              <li>
                <Share size={15} aria-hidden="true" />
                <span>{t("iosInstallStep1", lang)}</span>
              </li>
              <li>
                <span>{t("iosInstallStep2", lang)}</span>
              </li>
              <li>
                <span>{t("iosInstallStep3", lang)}</span>
              </li>
            </ol>
            <div className="sms-modal-foot">
              <button
                type="button"
                className="sms-btn-primary"
                onClick={() => setIosGuideOpen(false)}
              >
                {t("close", lang)}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
