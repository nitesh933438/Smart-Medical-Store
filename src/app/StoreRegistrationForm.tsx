import { useState, type FormEvent } from "react";
import type { User } from "firebase/auth";
import { Building2, ShieldCheck } from "lucide-react";
import { registerStoreApplication } from "../database/cloud/storeRegistration";
import { STORE_REG_DICT } from "../utils/i18nCore";
import { useModuleT } from "../utils/useAppLang";
import { logAndLocalizeError } from "../utils/errorLocalization";
import { GateUtilityControls } from "./GateUtilityControls";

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

    const storeName = form.storeName.trim();
    const ownerName = form.ownerName.trim();
    const ownerEmail = form.ownerEmail.trim().toLowerCase();
    const phone = form.phone.trim();
    const address = form.address.trim();
    const city = form.city.trim();
    const state = form.state.trim();
    const postalCode = form.postalCode.trim();

    if (storeName.length < 2) {
      setError(tx("errStoreNameShort"));
      return;
    }
    if (ownerName.length < 2) {
      setError(tx("errOwnerNameShort"));
      return;
    }
    if (phone.replace(/\D/g, "").length < 10) {
      setError(tx("errPhoneInvalid"));
      return;
    }
    if (address.length < 5) {
      setError(tx("errAddressShort"));
      return;
    }
    if (city.length < 2 || state.length < 2) {
      setError(tx("errCityState"));
      return;
    }
    if (!/^\d{6}$/.test(postalCode)) {
      setError(tx("errPostalCode"));
      return;
    }

    setLoading(true);
    try {
      await registerStoreApplication({
        storeName,
        ownerName,
        ownerEmail,
        phone,
        address,
        city,
        state,
        postalCode,
      });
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
    placeholder?: string;
    type?: string;
    autoComplete?: string;
    fullWidth?: boolean;
  }[] = [
    {
      key: "storeName",
      label: tx("storeName"),
      placeholder: tx("phStoreName"),
      autoComplete: "organization",
    },
    {
      key: "ownerName",
      label: tx("ownerName"),
      placeholder: tx("phOwnerName"),
      autoComplete: "name",
    },
    {
      key: "ownerEmail",
      label: tx("ownerEmail"),
      type: "email",
      autoComplete: "email",
    },
    {
      key: "phone",
      label: tx("phone"),
      placeholder: tx("phPhone"),
      type: "tel",
      autoComplete: "tel",
    },
    {
      key: "address",
      label: tx("address"),
      placeholder: tx("phAddress"),
      autoComplete: "street-address",
      fullWidth: true,
    },
    {
      key: "city",
      label: tx("city"),
      placeholder: tx("phCity"),
      autoComplete: "address-level2",
    },
    {
      key: "state",
      label: tx("state"),
      placeholder: tx("phState"),
      autoComplete: "address-level1",
    },
    {
      key: "postalCode",
      label: tx("postalCode"),
      placeholder: tx("phPostalCode"),
      autoComplete: "postal-code",
    },
  ];

  const accountEmail = user.email || form.ownerEmail;

  return (
    <div className="sms-gate-page">
      <form
        onSubmit={handleSubmit}
        className="sms-gate-card"
        aria-labelledby="store-reg-title"
      >
        <div className={`sms-gate-topbar ${onBack ? "" : "is-end"}`}>
          {onBack && (
            <button
              type="button"
              className="sms-gate-back-btn"
              onClick={onBack}
              disabled={loading}
            >
              <span aria-hidden="true">←</span> {tx("backToSignIn")}
            </button>
          )}
          <GateUtilityControls lang={lang} disabled={loading} />
        </div>

        <div className="sms-gate-header-row">
          <div className="sms-gate-badge tone-accent" aria-hidden="true">
            <Building2 size={24} />
          </div>
          <div>
            <h2 id="store-reg-title">{tx("title")}</h2>
            <p>{tx("subtitle")}</p>
          </div>
        </div>

        {accountEmail && (
          <div className="sms-gate-account-chip">
            <ShieldCheck size={14} aria-hidden="true" />
            <span>{tx("signedInAs", { email: accountEmail })}</span>
          </div>
        )}

        <div className="sms-gate-form-grid">
          {fields.map((field) => (
            <label
              key={field.key}
              className={`sms-gate-label ${field.fullWidth ? "is-full" : ""}`}
            >
              {field.label}
              <input
                type={field.type || "text"}
                inputMode={
                  field.key === "phone"
                    ? "tel"
                    : field.key === "postalCode"
                      ? "numeric"
                      : field.key === "ownerEmail"
                        ? "email"
                        : undefined
                }
                autoComplete={field.autoComplete}
                placeholder={field.placeholder}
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
                disabled={loading}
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
          <div
            className="sms-banner tone-error"
            role="alert"
            style={{ marginTop: 16 }}
          >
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
