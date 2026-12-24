import { useState, type FormEvent } from "react";
import type { User } from "firebase/auth";
import { registerStoreApplication } from "../database/cloud/storeRegistration";
export default function StoreRegistrationForm({
  user,
  onSubmitted,
}: {
  user: User;
  onSubmitted: () => void;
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
          : "Registration failed. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }
  const fields: {
    key: keyof typeof form;
    label: string;
    type?: string;
  }[] = [
    { key: "storeName", label: "Medical store name" },
    { key: "ownerName", label: "Owner full name" },
    { key: "ownerEmail", label: "Owner email", type: "email" },
    { key: "phone", label: "Mobile number", type: "tel" },
    { key: "address", label: "Full store address" },
    { key: "city", label: "City" },
    { key: "state", label: "State" },
    { key: "postalCode", label: "PIN code" },
  ];
  return (
    <div className="auth-loading" style={{ padding: 20 }}>
      <form
        onSubmit={handleSubmit}
        style={{
          width: "100%",
          maxWidth: 560,
          padding: 28,
          borderRadius: 16,
          background: "var(--surface, #fff)",
          color: "var(--text, #10243b)",
          boxShadow: "0 12px 40px rgba(16,36,59,.12)",
        }}
      >
        <h2 style={{ marginTop: 0 }}>Register your medical store</h2>
        <p style={{ opacity: 0.7, marginBottom: 22 }}>
          Submit your store details for platform administrator approval.
        </p>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
            gap: 14,
          }}
        >
          {fields.map((field) => (
            <label
              key={field.key}
              style={{ display: "grid", gap: 6, fontSize: 13 }}
            >
              {field.label}
              <input
                type={field.type || "text"}
                value={form[field.key]}
                onChange={(event) =>
                  updateField(field.key, event.target.value)
                }
                required
                readOnly={field.key === "ownerEmail"}
                maxLength={field.key === "address" ? 250 : 100}
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  padding: "11px 12px",
                  border: "1px solid #cbd5e1",
                  borderRadius: 8,
                  font: "inherit",
                  background:
                    field.key === "ownerEmail" ? "#eef2f7" : "white",
                  color: "#10243b",
                }}
              />
            </label>
          ))}
        </div>
        {error && (
          <p role="alert" style={{ color: "#c62828", marginTop: 16 }}>
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={loading}
          style={{
            width: "100%",
            marginTop: 22,
            padding: 13,
            border: 0,
            borderRadius: 9,
            background: "#087f8c",
            color: "white",
            fontWeight: 700,
            cursor: loading ? "wait" : "pointer",
          }}
        >
          {loading ? "Submitting..." : "Submit store registration"}
        </button>
      </form>
    </div>
  );
}
