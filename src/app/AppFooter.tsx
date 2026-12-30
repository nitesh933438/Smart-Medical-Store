import {
  ArrowUp,
  CircleHelp,
  FileText,
  Globe,
  Mail,
  MapPin,
  Monitor,
  Moon,
  Phone,
  Pill,
  ReceiptText,
  ShieldCheck,
  Sun,
  UserCheck,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { useState } from "react";

import type { StoreRole } from "../types/domain";
import { canAccessPage, type StorePage } from "./permissions";
import { PWAInstallButton } from "./PWAInstallButton";
import { useAccessibleDialog } from "./useAccessibleDialog";
import { t, tNav, type AppLang } from "../utils/i18n";
import {
  formatFullStoreAddress,
  sanitizeImageDataUrl,
  type StoreBrandingData,
} from "../utils/storeBranding";
import type { ThemePreference } from "../utils/theme";

const APP_VERSION = "0.1.0";

interface AppFooterProps {
  storeName: string;
  storeBranding: StoreBrandingData | null;
  role: StoreRole | null;
  lang: AppLang;
  online: boolean;
  themePreference: ThemePreference;
  onNavigate: (page: StorePage) => void;
  onOpenHelp: () => void;
  onToggleLang: () => void;
  onCycleTheme: () => void;
}

const OPERATION_LINKS: StorePage[] = [
  "Overview",
  "New Sale",
  "Medicines",
  "Inventory & Batches",
  "Purchases",
  "Customers",
];

const FINANCE_LINKS: StorePage[] = [
  "Reports",
  "Accounting",
  "Compliance",
  "Backup & Restore",
  "Settings",
];

export function AppFooter({
  storeName,
  storeBranding,
  role,
  lang,
  online,
  themePreference,
  onNavigate,
  onOpenHelp,
  onToggleLang,
  onCycleTheme,
}: AppFooterProps) {
  const [legalDialog, setLegalDialog] = useState<"privacy" | "terms" | null>(
    null,
  );
  const legalDialogRef = useAccessibleDialog<HTMLDivElement>({
    open: legalDialog !== null,
    onClose: () => setLegalDialog(null),
  });

  const displayStoreName = storeName.trim() || t("brandName", lang);
  const logoUrl = sanitizeImageDataUrl(storeBranding?.logoDataUrl);
  const fullAddress = formatFullStoreAddress({
    address: storeBranding?.address,
    city: storeBranding?.city,
    postalCode: storeBranding?.postalCode,
  });
  const stateLabel = storeBranding?.state?.trim();
  const locationText = [fullAddress, stateLabel].filter(Boolean).join(", ");
  const phone = storeBranding?.phone?.trim();
  const phoneHref = phone ? `tel:${phone.replace(/[^\d+]/g, "")}` : undefined;
  const storeEmail = storeBranding?.email?.trim();
  const emailHref = storeEmail ? `mailto:${storeEmail}` : undefined;
  const gstin = storeBranding?.gstin?.trim().toUpperCase();
  const ownerName = storeBranding?.ownerName?.trim();

  const visibleOperations = OPERATION_LINKS.filter((page) =>
    canAccessPage(role, page),
  );
  const visibleFinance = FINANCE_LINKS.filter((page) =>
    canAccessPage(role, page),
  );

  const themeLabel =
    themePreference === "light"
      ? t("themeLight", lang)
      : themePreference === "dark"
        ? t("themeDark", lang)
        : t("themeSystem", lang);
  const ThemeIcon =
    themePreference === "light"
      ? Sun
      : themePreference === "dark"
        ? Moon
        : Monitor;

  return (
    <>
      <footer className="app-footer" aria-label={t("footerAriaLabel", lang)}>
        {/* Top Live Status & Version Strip */}
        <div className="app-footer-topbar">
          <div
            className={`app-footer-status ${online ? "is-online" : "is-offline"}`}
          >
            {online ? (
              <Wifi size={14} aria-hidden="true" />
            ) : (
              <WifiOff size={14} aria-hidden="true" />
            )}
            <span>
              {online
                ? t("footerOnlineStatus", lang)
                : t("footerOfflineStatus", lang)}
            </span>
          </div>

          <div className="app-footer-meta-pills">
            <span className="app-footer-version tabular-nums">
              v{APP_VERSION}
            </span>
            <button
              type="button"
              className="app-footer-theme-btn"
              onClick={onCycleTheme}
              title={`${t("themeLabel", lang)}: ${themeLabel}`}
              aria-label={`${t("themeLabel", lang)}: ${themeLabel}`}
            >
              <ThemeIcon size={14} aria-hidden="true" />
              <span>{themeLabel}</span>
            </button>
          </div>
        </div>

        <div className="app-footer-grid">
          {/* Column 1: Store & Brand Identity */}
          <div className="app-footer-col app-footer-col-brand">
            <div className="app-footer-brand-head">
              <div className="app-footer-logo" aria-hidden="true">
                {logoUrl ? (
                  <img
                    src={logoUrl}
                    alt=""
                    className="app-footer-logo-img"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <Pill size={18} />
                )}
              </div>
              <div className="app-footer-brand-text">
                <strong>{displayStoreName}</strong>
                <span>{t("footerTagline", lang)}</span>
              </div>
            </div>

            <ul className="app-footer-meta">
              {locationText && (
                <li>
                  <MapPin size={14} aria-hidden="true" />
                  <span>{locationText}</span>
                </li>
              )}
              {phone && phoneHref && (
                <li>
                  <Phone size={14} aria-hidden="true" />
                  <a href={phoneHref}>{phone}</a>
                </li>
              )}
              {storeEmail && emailHref && (
                <li>
                  <Mail size={14} aria-hidden="true" />
                  <a href={emailHref}>{storeEmail}</a>
                </li>
              )}
              {gstin && (
                <li>
                  <ReceiptText size={14} aria-hidden="true" />
                  <span className="tabular-nums">
                    {t("footerGstinPrefix", lang)}: {gstin}
                  </span>
                </li>
              )}
              {(ownerName || role) && (
                <li>
                  <UserCheck size={14} aria-hidden="true" />
                  <span>
                    {ownerName
                      ? `${t("footerOwnerPrefix", lang)}: ${ownerName}${role ? " · " : ""}`
                      : ""}
                    {role ? `${t("footerRolePrefix", lang)}: ${role}` : ""}
                  </span>
                </li>
              )}
            </ul>

            <div className="app-footer-pwa">
              <PWAInstallButton
                lang={lang}
                showInstalledBadge
                showManualGuide
              />
            </div>
          </div>

          {/* Column 2: Store Operations */}
          {visibleOperations.length > 0 && (
            <nav
              className="app-footer-col"
              aria-label={t("footerColOperations", lang)}
            >
              <h3 className="app-footer-heading">
                {t("footerColOperations", lang)}
              </h3>
              <ul className="app-footer-nav-list">
                {visibleOperations.map((page) => (
                  <li key={page}>
                    <button
                      type="button"
                      className="app-footer-link"
                      onClick={() => onNavigate(page)}
                    >
                      {tNav(page, lang)}
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
          )}

          {/* Column 3: Finance & Compliance */}
          {visibleFinance.length > 0 && (
            <nav
              className="app-footer-col"
              aria-label={t("footerColFinance", lang)}
            >
              <h3 className="app-footer-heading">
                {t("footerColFinance", lang)}
              </h3>
              <ul className="app-footer-nav-list">
                {visibleFinance.map((page) => (
                  <li key={page}>
                    <button
                      type="button"
                      className="app-footer-link"
                      onClick={() => onNavigate(page)}
                    >
                      {tNav(page, lang)}
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
          )}

          {/* Column 4: Support, Legal & Safety */}
          <div className="app-footer-col app-footer-col-support">
            <h3 className="app-footer-heading">
              {t("footerColSupport", lang)}
            </h3>

            <div className="app-footer-support-actions">
              <button
                type="button"
                className="app-footer-support-btn"
                onClick={onOpenHelp}
              >
                <CircleHelp size={15} aria-hidden="true" />
                <span>{t("footerHelpShortcuts", lang)}</span>
              </button>

              <button
                type="button"
                className="app-footer-support-btn"
                onClick={() => setLegalDialog("privacy")}
              >
                <ShieldCheck size={15} aria-hidden="true" />
                <span>{t("footerPrivacyShort", lang)}</span>
              </button>

              <button
                type="button"
                className="app-footer-support-btn"
                onClick={() => setLegalDialog("terms")}
              >
                <FileText size={15} aria-hidden="true" />
                <span>{t("footerTermsShort", lang)}</span>
              </button>
            </div>

            <div className="app-footer-safety-notes">
              <p>
                <ShieldCheck size={14} aria-hidden="true" />
                <span>{t("footerSafetyOtc", lang)}</span>
              </p>
              <p>{t("footerSafetyBackup", lang)}</p>
            </div>
          </div>
        </div>

        {/* Bottom Attribution & Utility Bar */}
        <div className="app-footer-bottom">
          <div className="app-footer-copy">
            <span>
              © {new Date().getFullYear()} {displayStoreName}.{" "}
              {t("footerAllRights", lang)}
            </span>
            <span className="app-footer-sep" aria-hidden="true">
              •
            </span>
            <span>{t("footerPoweredBy", lang)}</span>
            <span className="app-footer-sep" aria-hidden="true">
              •
            </span>
            <strong className="app-footer-creator">
              {t("footerBuiltBy", lang)}
            </strong>
          </div>

          <div className="app-footer-bottom-actions">
            <button
              type="button"
              className="app-footer-btn"
              onClick={onToggleLang}
            >
              <Globe size={14} aria-hidden="true" />
              <span>{t("footerSwitchLang", lang)}</span>
            </button>

            <button
              type="button"
              className="app-footer-btn app-footer-top-btn"
              aria-label={t("footerBackToTop", lang)}
              title={t("footerBackToTop", lang)}
              onClick={() => {
                const reduced =
                  typeof window.matchMedia === "function" &&
                  window.matchMedia("(prefers-reduced-motion: reduce)").matches;
                window.scrollTo({
                  top: 0,
                  behavior: reduced ? "auto" : "smooth",
                });
              }}
            >
              <ArrowUp size={14} aria-hidden="true" />
              <span>{t("footerBackToTop", lang)}</span>
            </button>
          </div>
        </div>
      </footer>

      {legalDialog && (
        <div
          className="sms-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLegalDialog(null);
          }}
        >
          <div
            ref={legalDialogRef}
            className="sms-modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sms-legal-modal-title"
          >
            <div className="sms-modal-head">
              <h2 id="sms-legal-modal-title">
                {legalDialog === "privacy"
                  ? t("footerPrivacyTitle", lang)
                  : t("footerTermsTitle", lang)}
              </h2>
              <button
                type="button"
                className="sms-icon-dismiss"
                aria-label={t("close", lang)}
                onClick={() => setLegalDialog(null)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            {legalDialog === "privacy" ? (
              <ul className="sms-help-list app-footer-legal-list">
                <li>
                  <strong>{t("footerPrivacyItem1Title", lang)}</strong>
                  {t("footerPrivacyItem1Body", lang)}
                </li>
                <li>
                  <strong>{t("footerPrivacyItem2Title", lang)}</strong>
                  {t("footerPrivacyItem2Body", lang)}
                </li>
                <li>
                  <strong>{t("footerPrivacyItem3Title", lang)}</strong>
                  {t("footerPrivacyItem3Body", lang)}
                </li>
              </ul>
            ) : (
              <ul className="sms-help-list app-footer-legal-list">
                <li>
                  <strong>{t("footerTermsItem1Title", lang)}</strong>
                  {t("footerTermsItem1Body", lang)}
                </li>
                <li>
                  <strong>{t("footerTermsItem2Title", lang)}</strong>
                  {t("footerTermsItem2Body", lang)}
                </li>
                <li>
                  <strong>{t("footerTermsItem3Title", lang)}</strong>
                  {t("footerTermsItem3Body", lang)}
                </li>
              </ul>
            )}

            <div className="sms-modal-foot">
              <button
                type="button"
                className="sms-btn-primary"
                onClick={() => setLegalDialog(null)}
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
