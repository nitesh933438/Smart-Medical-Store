
import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  Building2,
  Check,
  LockKeyhole,
  Palette,
  Save,
  Settings,
  ShieldCheck,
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

  const canEdit = canManagePage(access.role, "Settings");

  const loadSettings = useCallback(async () => {
    if (!access.tenantId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");

    try {
      const cloudSettings = await getStoreSettings(access.tenantId);

      if (cloudSettings) {
        setSettings(cloudSettings);
        if (!hasExplicitSavedThemePreference()) {
          setGlobalThemePreference(cloudSettings.theme);
        }
      } else {
        const currentUser = auth?.currentUser;

        setSettings({
          ...DEFAULT_SETTINGS,
          storeName: access.tenantName ?? "",
          ownerName: currentUser?.displayName ?? "",
          email: currentUser?.email ?? "",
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
                value={settings.phone}
                onChange={(event) =>
                  updateField("phone", event.target.value)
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
                  updateField("gstin", event.target.value.toUpperCase())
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
                value={settings.postalCode}
                onChange={(event) =>
                  updateField("postalCode", event.target.value)
                }
                placeholder={tx("postalCodePlaceholder")}
                maxLength={12}
                disabled={!canEdit || saving}
              />
            </label>
          </div>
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

          <div style={{ marginTop: 14, maxWidth: 240 }}>
            <PWAInstallButton lang={lang} showInstalledBadge />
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
