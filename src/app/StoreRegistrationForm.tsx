import { useState, type FormEvent } from "react";
import type { User } from "firebase/auth";
import { registerStoreApplication } from "../database/cloud/storeRegistration";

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
        err instanceof Error
          ? err.message
          : "Registration failed. Please try again.",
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
    { key: "storeName", label: "Medical store name", autoComplete: "organization" },
    { key: "ownerName", label: "Owner full name", autoComplete: "name" },
    { key: "ownerEmail", label: "Owner email", type: "email", autoComplete: "email" },
    { key: "phone", label: "Mobile number", type: "tel", autoComplete: "tel" },
    { key: "address", label: "Full store address", autoComplete: "street-address" },
    { key: "city", label: "City", autoComplete: "address-level2" },
    { key: "state", label: "State", autoComplete: "address-level1" },
    { key: "postalCode", label: "PIN code", autoComplete: "postal-code" },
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
              <span aria-hidden="true">←</span> Back to sign in
            </button>
          </div>
        )}

        <h2 id="store-reg-title">Register your medical store</h2>
        <p>Submit your store details for platform administrator approval.</p>

        <div className="sms-gate-form-grid">
          {fields.map((field) => (
            <label key={field.key} className="sms-gate-label">
              {field.label}
              <input
                type={field.type || "text"}
                autoComplete={field.autoComplete}
                value={form[field.key]}
                onChange={(event) => updateField(field.key, event.target.value)}
                required
                readOnly={field.key === "ownerEmail"}
                maxLength={field.key === "address" ? 250 : 100}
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
          {loading ? "Submitting..." : "Submit store registration"}
        </button>

        {(onJoinExisting || onBack) && (
          <div className="sms-gate-footer-actions">
            {onJoinExisting && (
              <div className="sms-gate-join-row">
                <span>Already invited by a Store Owner?</span>
                <button
                  type="button"
                  className="sms-btn-secondary"
                  onClick={onJoinExisting}
                  disabled={loading}
                >
                  Join an existing store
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
                Sign out and switch account
              </button>
            )}
          </div>
        )}
      </form>
    </div>
  );
}
