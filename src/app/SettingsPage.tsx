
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

import { useStoreAccess } from "./AccessGate";
import { canManagePage } from "./permissions";
import {
  getStoreSettings,
  saveStoreSettings,
  type StoreSettings,
} from "../database/cloud/storeSettings";
import { validateGstin } from "../utils/gst";
import { auth } from "../database/cloud/firebase";
import {
  APP_LANG_CHANGE_EVENT,
  readAppLang,
  saveAppLang,
  type AppLang,
} from "../utils/i18n";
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

function applyTheme(theme: StoreSettings["theme"]) {
  try {
    localStorage.setItem("sms-auth-theme", theme);
  } catch {
    // Continue with the current session preference.
  }

  window.dispatchEvent(
    new CustomEvent("sms-theme-change", {
      detail: theme,
    }),
  );
}

export default function SettingsPage() {
  const { access } = useStoreAccess();

  const [settings, setSettings] =
    useState<StoreSettings>(DEFAULT_SETTINGS);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [lang, setLang] = useState<AppLang>(readAppLang);

  useEffect(() => {
    const handleLang = (event: Event) => {
      const next = (event as CustomEvent<AppLang>).detail;
      if (next === "en" || next === "hi") setLang(next);
    };
    window.addEventListener(APP_LANG_CHANGE_EVENT, handleLang);
    return () => window.removeEventListener(APP_LANG_CHANGE_EVENT, handleLang);
  }, []);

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
        applyTheme(cloudSettings.theme);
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
        err instanceof Error
          ? err.message
          : "Unable to load store settings.",
      );
    } finally {
      setLoading(false);
    }
  }, [access.tenantId, access.tenantName]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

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
      setError("Only the store owner can update these settings.");
      return;
    }

    if (!settings.storeName.trim()) {
      setError("Store name is required.");
      return;
    }

    if (settings.phone.trim() && !/^[+()\d\s-]{7,20}$/.test(settings.phone.trim())) {
      setError("Please enter a valid phone number.");
      return;
    }

    if (
      settings.email.trim() &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(settings.email.trim())
    ) {
      setError("Please enter a valid email address.");
      return;
    }

    const trimmedGstin = (settings.gstin ?? "").trim().toUpperCase();
    if (trimmedGstin) {
      const gstinCheck = validateGstin(trimmedGstin);
      if (!gstinCheck.valid) {
        setError(gstinCheck.error || "Please enter a valid 15-character GSTIN.");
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
      applyTheme(cleanedSettings.theme);

      setNotice("Store settings saved successfully to cloud.");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to save store settings.",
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
          <p>Loading store settings...</p>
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
          <span className="settings-eyebrow">PREFERENCES</span>
          <h1>Settings</h1>
          <p>Manage your store profile and application preferences.</p>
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
          You have view-only access. Only the store owner can edit settings.
        </div>
      )}

      <form onSubmit={handleSave}>
        <section className="settings-card">
          <div className="settings-card-heading">
            <Building2 size={19} />

            <div>
              <h2>Store Profile</h2>
              <p>Basic information about your medical store.</p>
            </div>
          </div>

          <div className="settings-grid">
            <label className="settings-field">
              <span>Store Name *</span>

              <input
                value={settings.storeName}
                onChange={(event) =>
                  updateField("storeName", event.target.value)
                }
                placeholder="Enter store name"
                required
                maxLength={120}
                disabled={!canEdit || saving}
              />
            </label>

            <label className="settings-field">
              <span>Owner Name</span>

              <input
                value={settings.ownerName}
                onChange={(event) =>
                  updateField("ownerName", event.target.value)
                }
                placeholder="Enter owner name"
                maxLength={120}
                disabled={!canEdit || saving}
              />
            </label>

            <label className="settings-field">
              <span>Phone Number</span>

              <input
                type="tel"
                value={settings.phone}
                onChange={(event) =>
                  updateField("phone", event.target.value)
                }
                placeholder="Enter phone number"
                maxLength={20}
                disabled={!canEdit || saving}
              />
            </label>

            <label className="settings-field">
              <span>Email Address</span>

              <input
                type="email"
                value={settings.email}
                onChange={(event) =>
                  updateField("email", event.target.value)
                }
                placeholder="Enter email"
                maxLength={254}
                disabled={!canEdit || saving}
              />
            </label>

            <label className="settings-field">
              <span>GSTIN (Optional)</span>

              <input
                value={settings.gstin ?? ""}
                onChange={(event) =>
                  updateField("gstin", event.target.value.toUpperCase())
                }
                placeholder="e.g. 27ABCDE1234F1Z5"
                maxLength={15}
                disabled={!canEdit || saving}
              />
            </label>

            <label className="settings-field settings-field-full">
              <span>Address</span>

              <input
                value={settings.address}
                onChange={(event) =>
                  updateField("address", event.target.value)
                }
                placeholder="Enter complete address"
                maxLength={250}
                disabled={!canEdit || saving}
              />
            </label>

            <label className="settings-field">
              <span>City</span>

              <input
                value={settings.city}
                onChange={(event) =>
                  updateField("city", event.target.value)
                }
                placeholder="City"
                maxLength={100}
                disabled={!canEdit || saving}
              />
            </label>

            <label className="settings-field">
              <span>State</span>

              <input
                value={settings.state}
                onChange={(event) =>
                  updateField("state", event.target.value)
                }
                placeholder="State"
                maxLength={100}
                disabled={!canEdit || saving}
              />
            </label>

            <label className="settings-field">
              <span>Postal Code</span>

              <input
                value={settings.postalCode}
                onChange={(event) =>
                  updateField("postalCode", event.target.value)
                }
                placeholder="Postal code"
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
              <h2>Appearance</h2>
              <p>Choose your preferred application theme.</p>
            </div>
          </div>

          <label className="settings-field settings-theme-field">
            <span>Theme Preference</span>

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
              <option value="system">System Default</option>
              <option value="light">Light Mode</option>
              <option value="dark">Dark Mode</option>
            </select>
          </label>

          <label className="settings-field settings-theme-field" style={{ marginTop: 14 }}>
            <span>Language / भाषा</span>

            <select
              value={lang}
              onChange={(event) => {
                const next: AppLang = event.target.value === "hi" ? "hi" : "en";
                setLang(next);
                saveAppLang(next);
              }}
            >
              <option value="en">English</option>
              <option value="hi">हिन्दी (Hindi)</option>
            </select>
          </label>

          <div style={{ marginTop: 14, maxWidth: 240 }}>
            <PWAInstallButton lang={lang} showInstalledBadge />
          </div>
        </section>

        <section className="settings-card">
          <div className="settings-card-heading">
            <ShieldCheck size={19} />

            <div>
              <h2>Account &amp; Security</h2>
              <p>Your current account and store access information.</p>
            </div>
          </div>

          <div className="settings-security-list">
            <div>
              <span>Account ID</span>
              <strong>{access.userId || "Not available"}</strong>
            </div>

            <div>
              <span>Store ID</span>
              <strong>{access.tenantId || "Not available"}</strong>
            </div>

            <div>
              <span>Store Name</span>
              <strong>{access.tenantName || "Not available"}</strong>
            </div>

            <div>
              <span>Current Role</span>
              <strong>{access.role || "Not available"}</strong>
            </div>
          </div>

          <p className="settings-security-note">
            Store access and permissions are controlled by your account role.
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
              {saving ? "Saving..." : "Save Settings"}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
