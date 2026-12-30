import { useState, type FormEvent } from "react";
import type { User } from "firebase/auth";
import { registerStoreApplication } from "../database/cloud/storeRegistration";
import { STORE_REG_DICT } from "../utils/i18nCore";
import { useModuleT } from "../utils/useAppLang";
import { logAndLocalizeError } from "../utils/errorLocalization";

export default function StoreRegistrationForm({
  user,
  onSubmitted,
  onBack,
  onJoinExisting,
}: {
  user: User;
  onSubmitted: () => void;
  onBack?: () => void;
  onJoinExisting?: () => void;
}) {
  const { lang, tx } = useModuleT(STORE_REG_DICT);
  const [form, setForm] = useState({
    storeName: "",
    ownerName: user.displayName || "",
    ownerEmail: user.email || "",
    phone: "",
    address: "",
    city: "",
    state: "",
    postalCode: "",
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  function updateField(field: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      await registerStoreApplication(form);
      onSubmitted();
    } catch (err) {
      setError(
        logAndLocalizeError(
          "StoreRegistrationForm.submit",
          err,
          lang,
          tx("errFailed"),
        ),
      );
    } finally {
      setLoading(false);
    }
  }

  const fields: {
    key: keyof typeof form;
    label: string;
    type?: string;
    autoComplete?: string;
  }[] = [
    { key: "storeName", label: tx("storeName"), autoComplete: "organization" },
    { key: "ownerName", label: tx("ownerName"), autoComplete: "name" },
    { key: "ownerEmail", label: tx("ownerEmail"), type: "email", autoComplete: "email" },
    { key: "phone", label: tx("phone"), type: "tel", autoComplete: "tel" },
    { key: "address", label: tx("address"), autoComplete: "street-address" },
    { key: "city", label: tx("city"), autoComplete: "address-level2" },
    { key: "state", label: tx("state"), autoComplete: "address-level1" },
    { key: "postalCode", label: tx("postalCode"), autoComplete: "postal-code" },
  ];

  return (
    <div className="sms-gate-page">
      <form onSubmit={handleSubmit} className="sms-gate-card" aria-labelledby="store-reg-title">
        {onBack && (
          <div className="sms-gate-topbar">
            <button
              type="button"
              className="sms-gate-back-btn"
              onClick={onBack}
              disabled={loading}
            >
              <span aria-hidden="true">←</span> {tx("backToSignIn")}
            </button>
          </div>
        )}

        <h2 id="store-reg-title">{tx("title")}</h2>
        <p>{tx("subtitle")}</p>

        <div className="sms-gate-form-grid">
          {fields.map((field) => (
            <label key={field.key} className="sms-gate-label">
              {field.label}
              <input
                type={field.type || "text"}
                inputMode={
                  field.key === "phone"
                    ? "tel"
                    : field.key === "postalCode"
                      ? "numeric"
                      : undefined
                }
                autoComplete={field.autoComplete}
                value={form[field.key]}
                onChange={(event) => {
                  const raw = event.target.value;
                  const next =
                    field.key === "phone"
                      ? raw.replace(/[^+()\d\s-]/g, "").slice(0, 15)
                      : field.key === "postalCode"
                        ? raw.replace(/\D/g, "").slice(0, 6)
                        : raw;
                  updateField(field.key, next);
                }}
                required
                readOnly={field.key === "ownerEmail"}
                maxLength={
                  field.key === "address"
                    ? 250
                    : field.key === "postalCode"
                      ? 6
                      : field.key === "phone"
                        ? 15
                        : 100
                }
                className="sms-gate-input"
              />
            </label>
          ))}
        </div>

        {error && (
          <div className="sms-banner tone-error" role="alert" style={{ marginTop: 16 }}>
            <div className="sms-banner-body">
              <div className="sms-banner-text">{error}</div>
            </div>
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="sms-btn-primary"
          style={{ width: "100%", marginTop: 20 }}
        >
          {loading ? tx("submitting") : tx("submit")}
        </button>

        {(onJoinExisting || onBack) && (
          <div className="sms-gate-footer-actions">
            {onJoinExisting && (
              <div className="sms-gate-join-row">
                <span>{tx("alreadyInvited")}</span>
                <button
                  type="button"
                  className="sms-btn-secondary"
                  onClick={onJoinExisting}
                  disabled={loading}
                >
                  {tx("joinExisting")}
                </button>
              </div>
            )}
            {onBack && (
              <button
                type="button"
                className="sms-gate-back-link"
                onClick={onBack}
                disabled={loading}
              >
                {tx("signOutSwitch")}
              </button>
            )}
          </div>
        )}
      </form>
    </div>
  );
}
