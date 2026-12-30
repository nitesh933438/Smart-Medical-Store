
import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  Building2,
  Check,
  ImagePlus,
  LockKeyhole,
  Palette,
  PenTool,
  Save,
  Settings,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";

import { useStoreAccess } from "./storeAccessContext";
import { canManagePage } from "./permissions";
import {
  getStoreSettings,
  saveStoreSettings,
  type StoreSettings,
} from "../database/cloud/storeSettings";
import { validateGstin } from "../utils/gst";
import { auth } from "../database/cloud/firebase";
import { listOpenSyncConflicts } from "../database/cloud/inboundSync";
import { getPendingRecoveryTerminalState } from "../database/local/restrictedRecoveryStore";
import { getSyncSummary } from "../database/local/syncQueueService";
import {
  readAppLang,
  saveAppLang,
  t,
  tRole,
  type AppLang,
} from "../utils/i18n";
import { SETTINGS_DICT } from "../utils/i18nShellAdmin";
import { useModuleT } from "../utils/useAppLang";
import { localizeError, logAndLocalizeError } from "../utils/errorLocalization";
import {
  formatSessionLockOption,
  readSessionLockMinutes,
  saveSessionLockMinutes,
  SESSION_LOCK_OPTIONS,
  type SessionLockMinutes,
} from "../utils/sessionLock";
import { PWAInstallButton } from "./PWAInstallButton";
import SignaturePad from "./SignaturePad";
import {
  formatFullStoreAddress,
  readStoreBranding,
  resizeImageFileToDataUrl,
  saveStoreBranding,
  syncBrandingProfileCache,
} from "../utils/storeBranding";

import "./SettingsPage.css";

const DEFAULT_SETTINGS: StoreSettings = {
  storeName: "",
  ownerName: "",
  phone: "",
  email: "",
  gstin: "",
  address: "",
  city: "",
  state: "",
  postalCode: "",
  theme: "system",
};

import {
  hasExplicitSavedThemePreference,
  setGlobalThemePreference,
} from "../utils/theme";

export default function SettingsPage() {
  const { access } = useStoreAccess();

  const [settings, setSettings] =
    useState<StoreSettings>(DEFAULT_SETTINGS);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const { lang, tx } = useModuleT(SETTINGS_DICT);
  const [idleLockMinutes, setIdleLockMinutes] = useState<SessionLockMinutes>(
    readSessionLockMinutes,
  );
  const [checkingDevice, setCheckingDevice] = useState(false);
  const [deviceCheck, setDeviceCheck] = useState<{
    pendingOps: number;
    failedOps: number;
    openConflicts: number;
    recoveryLocks: number;
  } | null>(null);
  const [logoDataUrl, setLogoDataUrl] = useState<string | undefined>(undefined);
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | undefined>(undefined);
  const [invoiceFooterNote, setInvoiceFooterNote] = useState("");
  const [showSigPad, setShowSigPad] = useState(false);

  const canEdit = canManagePage(access.role, "Settings");

  const loadSettings = useCallback(async () => {
    if (!access.tenantId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");

    const localBranding = readStoreBranding(access.tenantId);
    setLogoDataUrl(localBranding?.logoDataUrl);
    setSignatureDataUrl(localBranding?.signatureDataUrl);
    setInvoiceFooterNote(localBranding?.invoiceFooterNote ?? "");

    try {
      const cloudSettings = await getStoreSettings(access.tenantId);

      if (cloudSettings) {
        setSettings(cloudSettings);
        syncBrandingProfileCache(access.tenantId, cloudSettings);
        if (!hasExplicitSavedThemePreference()) {
          setGlobalThemePreference(cloudSettings.theme);
        }
      } else {
        const currentUser = auth?.currentUser;

        setSettings({
          ...DEFAULT_SETTINGS,
          storeName: localBranding?.storeName || access.tenantName || "",
          ownerName: localBranding?.ownerName || currentUser?.displayName || "",
          phone: localBranding?.phone ?? "",
          email: currentUser?.email ?? "",
          gstin: localBranding?.gstin ?? "",
          address: localBranding?.address ?? "",
          city: localBranding?.city ?? "",
          state: localBranding?.state ?? "",
          postalCode: localBranding?.postalCode ?? "",
        });
      }
    } catch (err) {
      setError(
        logAndLocalizeError("SettingsPage.load", err, readAppLang(), t("settingsErrLoad", readAppLang())),
      );
    } finally {
      setLoading(false);
    }
  }, [access.tenantId, access.tenantName]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        void loadSettings();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [loadSettings]);

  async function handleCheckPendingWork() {
    if (!access.tenantId || checkingDevice) return;
    setCheckingDevice(true);
    try {
      const [summary, conflicts, recovery] = await Promise.all([
        getSyncSummary(access.tenantId),
        listOpenSyncConflicts(access.tenantId),
        getPendingRecoveryTerminalState(
          access.tenantId,
          access.userId,
          access.role,
        ),
      ]);
      setDeviceCheck({
        pendingOps: summary.pending + summary.syncing,
        failedOps: summary.failed,
        openConflicts: conflicts.length,
        recoveryLocks:
          recovery.summaries.length +
          recovery.blockedByOtherUserCount +
          recovery.volatileCount,
      });
    } catch {
      setError(t("settingsErrPendingCheck", lang));
    } finally {
      setCheckingDevice(false);
    }
  }

  function updateField<K extends keyof StoreSettings>(
    field: K,
    value: StoreSettings[K],
  ) {
    setSettings((current) => ({
      ...current,
      [field]: value,
    }));

    setNotice("");
    setError("");
  }

  async function handleLogoFileChange(file: File | undefined) {
    if (!file) return;
    setError("");
    setNotice("");
    try {
      const dataUrl = await resizeImageFileToDataUrl(file, {
        maxWidth: 320,
        maxHeight: 160,
        preserveTransparency: true,
      });
      setLogoDataUrl(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : tx("brandingErrSaveLocal"));
    }
  }

  async function handleSignatureFileChange(file: File | undefined) {
    if (!file) return;
    setError("");
    setNotice("");
    try {
      const dataUrl = await resizeImageFileToDataUrl(file, {
        maxWidth: 420,
        maxHeight: 140,
        preserveTransparency: true,
      });
      setSignatureDataUrl(dataUrl);
      setShowSigPad(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : tx("brandingErrSaveLocal"));
    }
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!access.tenantId || !access.userId || !canEdit) {
      setError(t("settingsErrOwnerOnly", lang));
      return;
    }

    if (!settings.storeName.trim()) {
      setError(t("settingsErrStoreNameRequired", lang));
      return;
    }

    if (settings.phone.trim() && !/^[+()\d\s-]{7,20}$/.test(settings.phone.trim())) {
      setError(t("settingsErrInvalidPhone", lang));
      return;
    }

    if (
      settings.email.trim() &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(settings.email.trim())
    ) {
      setError(t("settingsErrInvalidEmail", lang));
      return;
    }

    const trimmedGstin = (settings.gstin ?? "").trim().toUpperCase();
    if (trimmedGstin) {
      const gstinCheck = validateGstin(trimmedGstin);
      if (!gstinCheck.valid) {
        setError(localizeError(gstinCheck.error, lang, t("settingsErrInvalidGstin", lang)));
        return;
      }
    }

    setSaving(true);
    setError("");
    setNotice("");

    try {
      const cleanedSettings: StoreSettings = {
        storeName: settings.storeName.trim(),
        ownerName: settings.ownerName.trim(),
        phone: settings.phone.trim(),
        email: settings.email.trim(),
        gstin: trimmedGstin,
        address: settings.address.trim(),
        city: settings.city.trim(),
        state: settings.state.trim(),
        postalCode: settings.postalCode.trim(),
        theme: settings.theme,
      };

      await saveStoreSettings(
        access.tenantId,
        cleanedSettings,
        access.userId,
      );

      try {
        saveStoreBranding(access.tenantId, {
          storeName: cleanedSettings.storeName,
          ownerName: cleanedSettings.ownerName || undefined,
          phone: cleanedSettings.phone || undefined,
          address: cleanedSettings.address || undefined,
          city: cleanedSettings.city || undefined,
          state: cleanedSettings.state || undefined,
          postalCode: cleanedSettings.postalCode || undefined,
          gstin: cleanedSettings.gstin || undefined,
          logoDataUrl,
          signatureDataUrl,
          invoiceFooterNote,
        });
      } catch {
        setError(tx("brandingErrSaveLocal"));
        setSaving(false);
        return;
      }

      setSettings(cleanedSettings);
      setGlobalThemePreference(cleanedSettings.theme);

      setNotice(t("settingsSaveSuccess", lang));
    } catch (err) {
      setError(
        logAndLocalizeError("SettingsPage.save", err, lang, t("settingsErrSave", lang)),
      );
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="settings-page">
        <div className="settings-loading">
          <span className="settings-spinner" />
          <p>{t("settingsLoading", lang)}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="settings-page">
      <div className="settings-heading">
        <div className="settings-heading-icon">
          <Settings size={22} />
        </div>

        <div>
          <span className="settings-eyebrow">{t("settingsEyebrow", lang)}</span>
          <h1>{t("settingsTitle", lang)}</h1>
          <p>{t("settingsSubtitle", lang)}</p>
        </div>
      </div>

      {error && (
        <div className="settings-notice settings-error" role="alert">
          {error}
        </div>
      )}

      {notice && (
        <div className="settings-notice settings-success" role="status">
          <Check size={17} />
          {notice}
        </div>
      )}

      {!canEdit && (
        <div className="settings-notice">
          <LockKeyhole size={17} />
          {t("viewOnlyNotice", lang)}
        </div>
      )}

      <form onSubmit={handleSave}>
        <section className="settings-card">
          <div className="settings-card-heading">
            <Building2 size={19} />

            <div>
              <h2>{t("settingsProfileTitle", lang)}</h2>
              <p>{t("settingsProfileSub", lang)}</p>
            </div>
          </div>

          <div className="settings-grid">
            <label className="settings-field">
              <span>{tx("storeNameLabel")}</span>

              <input
                value={settings.storeName}
                onChange={(event) =>
                  updateField("storeName", event.target.value)
                }
                placeholder={tx("storeNamePlaceholder")}
                required
                maxLength={120}
                disabled={!canEdit || saving}
              />
            </label>

            <label className="settings-field">
              <span>{tx("ownerNameLabel")}</span>

              <input
                value={settings.ownerName}
                onChange={(event) =>
                  updateField("ownerName", event.target.value)
                }
                placeholder={tx("ownerNamePlaceholder")}
                maxLength={120}
                disabled={!canEdit || saving}
              />
            </label>

            <label className="settings-field">
              <span>{tx("phoneLabel")}</span>

              <input
                type="tel"
                inputMode="tel"
                value={settings.phone}
                onChange={(event) =>
                  updateField(
                    "phone",
                    event.target.value
                      .replace(/[^+()\d\s-]/g, "")
                      .slice(0, 20),
                  )
                }
                placeholder={tx("phonePlaceholder")}
                maxLength={20}
                disabled={!canEdit || saving}
              />
            </label>

            <label className="settings-field">
              <span>{tx("emailLabel")}</span>

              <input
                type="email"
                value={settings.email}
                onChange={(event) =>
                  updateField("email", event.target.value)
                }
                placeholder={tx("emailPlaceholder")}
                maxLength={254}
                disabled={!canEdit || saving}
              />
            </label>

            <label className="settings-field">
              <span>{tx("gstinLabel")}</span>

              <input
                value={settings.gstin ?? ""}
                onChange={(event) =>
                  updateField(
                    "gstin",
                    event.target.value
                      .toUpperCase()
                      .replace(/[^A-Z0-9]/g, "")
                      .slice(0, 15),
                  )
                }
                placeholder={tx("gstinPlaceholder")}
                maxLength={15}
                disabled={!canEdit || saving}
              />
            </label>

            <label className="settings-field settings-field-full">
              <span>{tx("addressLabel")}</span>

              <input
                value={settings.address}
                onChange={(event) =>
                  updateField("address", event.target.value)
                }
                placeholder={tx("addressPlaceholder")}
                maxLength={250}
                disabled={!canEdit || saving}
              />
            </label>

            <label className="settings-field">
              <span>{tx("cityLabel")}</span>

              <input
                value={settings.city}
                onChange={(event) =>
                  updateField("city", event.target.value)
                }
                placeholder={tx("cityPlaceholder")}
                maxLength={100}
                disabled={!canEdit || saving}
              />
            </label>

            <label className="settings-field">
              <span>{tx("stateLabel")}</span>

              <input
                value={settings.state}
                onChange={(event) =>
                  updateField("state", event.target.value)
                }
                placeholder={tx("statePlaceholder")}
                maxLength={100}
                disabled={!canEdit || saving}
              />
            </label>

            <label className="settings-field">
              <span>{tx("postalCodeLabel")}</span>

              <input
                inputMode="numeric"
                value={settings.postalCode}
                onChange={(event) =>
                  updateField(
                    "postalCode",
                    event.target.value.replace(/\D/g, "").slice(0, 6),
                  )
                }
                placeholder={tx("postalCodePlaceholder")}
                maxLength={6}
                disabled={!canEdit || saving}
              />
            </label>
          </div>
        </section>

        <section className="settings-card">
          <div className="settings-card-heading">
            <ImagePlus size={19} />

            <div>
              <h2>{tx("brandingTitle")}</h2>
              <p>{tx("brandingSub")}</p>
            </div>
          </div>

          <div className="settings-branding-grid">
            <div className="settings-brand-box">
              <strong>{tx("logoLabel")}</strong>
              <div className="settings-logo-preview-wrap">
                {logoDataUrl ? (
                  <img
                    src={logoDataUrl}
                    alt={settings.storeName || tx("logoLabel")}
                    className="settings-logo-preview"
                  />
                ) : (
                  <span className="settings-brand-empty">
                    {tx("noLogoHint")}
                  </span>
                )}
              </div>

              {canEdit && (
                <div className="settings-brand-actions">
                  <label className="settings-upload-label">
                    <Upload size={14} aria-hidden="true" />
                    {tx("uploadLogo")}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      disabled={saving}
                      onChange={(e) => {
                        void handleLogoFileChange(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                  </label>
                  {logoDataUrl && (
                    <button
                      type="button"
                      className="sms-btn-secondary"
                      disabled={saving}
                      onClick={() => {
                        setLogoDataUrl(undefined);
                        setNotice("");
                      }}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      {tx("removeLogo")}
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="settings-brand-box">
              <strong>{tx("signatureLabel")}</strong>
              {showSigPad && canEdit ? (
                <SignaturePad
                  disabled={saving}
                  clearLabel={tx("clearPad")}
                  applyLabel={tx("applySignature")}
                  hintLabel={tx("signaturePadHint")}
                  onApply={(dataUrl) => {
                    setSignatureDataUrl(dataUrl);
                    setShowSigPad(false);
                    setNotice(tx("brandingNoticeApplied"));
                  }}
                />
              ) : (
                <div className="settings-logo-preview-wrap">
                  {signatureDataUrl ? (
                    <img
                      src={signatureDataUrl}
                      alt={tx("signatureLabel")}
                      className="settings-sig-preview"
                    />
                  ) : (
                    <span className="settings-brand-empty">
                      {tx("signaturePadHint")}
                    </span>
                  )}
                </div>
              )}

              {canEdit && (
                <div className="settings-brand-actions">
                  <button
                    type="button"
                    className="sms-btn-secondary"
                    disabled={saving}
                    onClick={() => setShowSigPad((open) => !open)}
                  >
                    <PenTool size={14} aria-hidden="true" />
                    {tx("drawSignatureTab")}
                  </button>
                  <label className="settings-upload-label">
                    <Upload size={14} aria-hidden="true" />
                    {tx("uploadSignatureBtn")}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      disabled={saving}
                      onChange={(e) => {
                        void handleSignatureFileChange(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                  </label>
                  {signatureDataUrl && (
                    <button
                      type="button"
                      className="sms-btn-secondary"
                      disabled={saving}
                      onClick={() => {
                        setSignatureDataUrl(undefined);
                        setNotice("");
                      }}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      {tx("removeSignature")}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          <label className="settings-field" style={{ marginTop: 18 }}>
            <span>{tx("footerNoteLabel")}</span>
            <textarea
              value={invoiceFooterNote}
              onChange={(event) => {
                setInvoiceFooterNote(event.target.value);
                setNotice("");
              }}
              placeholder={tx("footerNotePlaceholder")}
              maxLength={180}
              disabled={!canEdit || saving}
            />
          </label>

          <div className="settings-bill-preview" aria-label={tx("livePreviewTitle")}>
            <div className="settings-bill-preview-head">
              <div className="settings-bill-preview-brand">
                {logoDataUrl && (
                  <img
                    src={logoDataUrl}
                    alt={settings.storeName || tx("logoLabel")}
                  />
                )}
                <div>
                  <h3>{settings.storeName.trim() || access.tenantName || "Smart Medical Store"}</h3>
                  {settings.ownerName.trim() && (
                    <p><strong>{settings.ownerName.trim()}</strong></p>
                  )}
                  {(settings.address || settings.city || settings.state || settings.postalCode) && (
                    <p>
                      {[
                        formatFullStoreAddress({
                          address: settings.address,
                          city: settings.city,
                          postalCode: settings.postalCode,
                        }),
                        settings.state.trim(),
                      ]
                        .filter(Boolean)
                        .join(", ")}
                    </p>
                  )}
                  {(settings.phone.trim() || settings.gstin?.trim()) && (
                    <p>
                      {[
                        settings.phone.trim() ? `Ph: ${settings.phone.trim()}` : "",
                        settings.gstin?.trim() ? `GSTIN: ${settings.gstin.trim().toUpperCase()}` : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  )}
                </div>
              </div>
              <div style={{ fontSize: 11, color: "#64748b", textAlign: "right" }}>
                <strong style={{ color: "#09746a", display: "block" }}>
                  {tx("livePreviewTitle")}
                </strong>
                <span>{tx("livePreviewSub")}</span>
              </div>
            </div>

            <div className="settings-bill-preview-foot">
              <span>{invoiceFooterNote.trim() || tx("footerNotePlaceholder")}</span>
              <div className="settings-bill-preview-sig">
                {signatureDataUrl && (
                  <img src={signatureDataUrl} alt={tx("signatureLabel")} />
                )}
                <strong>
                  For {settings.storeName.trim() || access.tenantName || "Smart Medical Store"}
                </strong>
              </div>
            </div>
          </div>

          <p className="settings-security-note">{tx("localBrandingNote")}</p>
        </section>

        <section className="settings-card">
          <div className="settings-card-heading">
            <Palette size={19} />

            <div>
              <h2>{t("settingsAppearanceTitle", lang)}</h2>
              <p>{t("settingsAppearanceSub", lang)}</p>
            </div>
          </div>

          <label className="settings-field settings-theme-field">
            <span>{t("themeLabel", lang)}</span>

            <select
              value={settings.theme}
              onChange={(event) =>
                updateField(
                  "theme",
                  event.target.value as StoreSettings["theme"],
                )
              }
              disabled={!canEdit || saving}
            >
              <option value="system">{t("themeSystem", lang)}</option>
              <option value="light">{t("themeLight", lang)}</option>
              <option value="dark">{t("themeDark", lang)}</option>
            </select>
          </label>

          <label className="settings-field settings-theme-field" style={{ marginTop: 14 }}>
            <span>{tx("languageDualLabel")}</span>

            <select
              value={lang}
              onChange={(event) => {
                const next: AppLang = event.target.value === "hi" ? "hi" : "en";
                saveAppLang(next);
              }}
            >
              <option value="en">{tx("langEnglish")}</option>
              <option value="hi">{tx("langHindi")}</option>
            </select>
          </label>

          <div style={{ marginTop: 14, maxWidth: 260 }}>
            <PWAInstallButton lang={lang} showInstalledBadge showManualGuide />
          </div>
        </section>

        <section className="settings-card">
          <div className="settings-card-heading">
            <LockKeyhole size={19} />

            <div>
              <h2>{t("settingsSharedDeviceTitle", lang)}</h2>
              <p>{t("settingsSharedDeviceSub", lang)}</p>
            </div>
          </div>

          <label className="settings-field settings-theme-field">
            <span>{t("settingsAutoLockLabel", lang)}</span>

            <select
              value={idleLockMinutes}
              onChange={(event) => {
                const next = Number(event.target.value) as SessionLockMinutes;
                setIdleLockMinutes(next);
                saveSessionLockMinutes(next);
              }}
            >
              {SESSION_LOCK_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {formatSessionLockOption(option, lang)}
                </option>
              ))}
            </select>
          </label>

          <p className="settings-security-note" style={{ marginTop: 10 }}>
            {t("settingsAutoLockHint", lang)}
          </p>

          <div style={{ marginTop: 14, display: "grid", gap: 10 }}>
            <div>
              <button
                type="button"
                className="sms-btn-secondary"
                disabled={checkingDevice || !access.tenantId}
                onClick={() => void handleCheckPendingWork()}
              >
                {checkingDevice
                  ? t("settingsChecking", lang)
                  : t("settingsCheckPendingBtn", lang)}
              </button>
            </div>

            {deviceCheck && (
              <div
                className={`settings-notice ${
                  deviceCheck.pendingOps +
                    deviceCheck.failedOps +
                    deviceCheck.openConflicts +
                    deviceCheck.recoveryLocks ===
                  0
                    ? "settings-success"
                    : "settings-error"
                }`}
                role="status"
              >
                <div>
                  <strong>
                    {deviceCheck.pendingOps +
                      deviceCheck.failedOps +
                      deviceCheck.openConflicts +
                      deviceCheck.recoveryLocks ===
                    0
                      ? t("settingsPendingSafe", lang)
                      : t("settingsPendingWarn", lang)}
                  </strong>
                  <div style={{ marginTop: 6, fontSize: 12 }}>
                    {t("syncPending", lang)}: {deviceCheck.pendingOps} ·{" "}
                    {t("syncFailed", lang)}: {deviceCheck.failedOps} ·{" "}
                    {t("syncConflictsLabel", lang)}: {deviceCheck.openConflicts} ·{" "}
                    {tx("recoveryLocksLabel")}:{" "}
                    {deviceCheck.recoveryLocks}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        <section className="settings-card">
          <div className="settings-card-heading">
            <ShieldCheck size={19} />

            <div>
              <h2>{t("settingsSecurityTitle", lang)}</h2>
              <p>{t("settingsSecuritySub", lang)}</p>
            </div>
          </div>

          <div className="settings-security-list">
            <div>
              <span>{tx("accountIdLabel")}</span>
              <strong>{access.userId || tx("notAvailable")}</strong>
            </div>

            <div>
              <span>{tx("storeIdLabel")}</span>
              <strong>{access.tenantId || tx("notAvailable")}</strong>
            </div>

            <div>
              <span>{tx("storeNameSummaryLabel")}</span>
              <strong>{access.tenantName || tx("notAvailable")}</strong>
            </div>

            <div>
              <span>{tx("currentRoleLabel")}</span>
              <strong>{access.role ? tRole(access.role, lang) : tx("notAvailable")}</strong>
            </div>
          </div>

          <p className="settings-security-note">
            {tx("permissionsFooterNote")}
          </p>
        </section>

        {canEdit && (
          <div className="settings-actions">
            <button
              type="submit"
              className="settings-save-button"
              disabled={saving}
            >
              <Save size={17} />
              {saving ? t("saving", lang) : t("settingsSaveButton", lang)}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
