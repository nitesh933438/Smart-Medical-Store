import { WifiOff } from "lucide-react";
import { t, type AppLang } from "../utils/i18n";

interface OfflineBannerProps {
  online: boolean;
  lang?: AppLang;
}

export function OfflineBanner({ online, lang = "en" }: OfflineBannerProps) {
  if (online) return null;

  return (
    <div
      className="sms-offline-banner"
      role="status"
      aria-live="polite"
    >
      <WifiOff size={17} aria-hidden="true" />
      <div>
        <strong>{t("offlineBannerTitle", lang)}</strong>
        <p>{t("offlineBannerBody", lang)}</p>
      </div>
    </div>
  );
}
