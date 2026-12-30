import { Check, Download, Laptop, Share, Smartphone, X } from "lucide-react";
import { useState } from "react";
import { t, type AppLang } from "../utils/i18n";
import { useAccessibleDialog } from "./useAccessibleDialog";
import { usePWAInstall } from "./usePWAInstall";

interface PWAInstallButtonProps {
  lang?: AppLang;
  compact?: boolean;
  showInstalledBadge?: boolean;
  showManualGuide?: boolean;
}

export function PWAInstallButton({
  lang = "en",
  compact = false,
  showInstalledBadge = false,
  showManualGuide = false,
}: PWAInstallButtonProps) {
  const {
    canInstallPrompt,
    isInstalled,
    isIosInstallable,
    devicePlatform,
    promptInstall,
  } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);

  const dialogRef = useAccessibleDialog<HTMLDivElement>({
    open: guideOpen,
    onClose: () => setGuideOpen(false),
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

  if (!canInstallPrompt && !isIosInstallable && !showManualGuide) {
    return null;
  }

  async function handleClick() {
    if (canInstallPrompt) {
      const result = await promptInstall();
      if (result === "unavailable" && showManualGuide) {
        setGuideOpen(true);
      }
      return;
    }
    setGuideOpen(true);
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

      {guideOpen && (
        <div
          className="sms-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setGuideOpen(false);
          }}
        >
          <div
            ref={dialogRef}
            className="sms-modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-install-guide-title"
          >
            <div className="sms-modal-head">
              <h2 id="pwa-install-guide-title">
                {isIosInstallable
                  ? t("iosInstallTitle", lang)
                  : t("installGuideTitle", lang)}
              </h2>
              <button
                type="button"
                className="sms-icon-dismiss"
                aria-label={t("close", lang)}
                onClick={() => setGuideOpen(false)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            {isIosInstallable ? (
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
            ) : (
              <div className="sms-install-guide-list">
                <p className="sms-install-guide-note">
                  {t("installGuideNote", lang)}
                </p>

                <div
                  className={`sms-install-guide-item ${devicePlatform === "android" ? "current" : ""}`}
                >
                  <strong>
                    <Smartphone size={15} aria-hidden="true" />
                    <span>{t("installGuideAndroidTitle", lang)}</span>
                  </strong>
                  <p>{t("installGuideAndroidStep", lang)}</p>
                </div>

                <div
                  className={`sms-install-guide-item ${devicePlatform === "ios" ? "current" : ""}`}
                >
                  <strong>
                    <Share size={15} aria-hidden="true" />
                    <span>{t("installGuideIosTitle", lang)}</span>
                  </strong>
                  <p>
                    1. {t("iosInstallStep1", lang)} 2. {t("iosInstallStep2", lang)} 3.{" "}
                    {t("iosInstallStep3", lang)}
                  </p>
                </div>

                <div
                  className={`sms-install-guide-item ${devicePlatform === "desktop" ? "current" : ""}`}
                >
                  <strong>
                    <Laptop size={15} aria-hidden="true" />
                    <span>{t("installGuideDesktopTitle", lang)}</span>
                  </strong>
                  <p>
                    {t("installGuideDesktopStep", lang)}{" "}
                    {t("installGuideSafariMacStep", lang)}
                  </p>
                </div>
              </div>
            )}

            <div className="sms-modal-foot">
              <button
                type="button"
                className="sms-btn-primary"
                onClick={() => setGuideOpen(false)}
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
