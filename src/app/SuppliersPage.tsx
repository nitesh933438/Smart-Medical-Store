
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useAccessibleDialog } from "./useAccessibleDialog";
import {
  Plus,
  Search,
  Users,
  Phone,
  Building2,
  Pencil,
  X,
  Power,
  Trash2,
  MapPin,
} from "lucide-react";

import { useStoreAccess } from "./AccessGate";
import { ConfirmDialog } from "./ConfirmDialog";
import { canDeleteStoreRecord, canManagePage } from "./permissions";
import {
  addSupplier,
  deleteSupplier,
  getSuppliers,
  setSupplierStatus,
  updateSupplier,
  type CreateSupplierInput,
} from "../database/local/supplierService";
import type { SupplierRecord } from "../types/domain";

import "./SuppliersPage.css";

interface SupplierForm {
  name: string;
  companyName: string;
  phone: string;
  alternatePhone: string;
  email: string;
  gstin: string;
  address: string;
  city: string;
  state: string;
  postalCode: string;
  openingBalance: string;
  notes: string;
}

const emptyForm: SupplierForm = {
  name: "",
  companyName: "",
  phone: "",
  alternatePhone: "",
  email: "",
  gstin: "",
  address: "",
  city: "",
  state: "",
  postalCode: "",
  openingBalance: "0",
  notes: "",
};

function formatMoney(paise: number): string {
  return (paise / 100).toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  });
}

export default function SuppliersPage() {
  const { access } = useStoreAccess();
  const tenantId = access.tenantId;
  const userId = access.userId;
  const canManage = canManagePage(access.role, "Suppliers");
  const canDelete = canDeleteStoreRecord(access.role);

  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [pendingAction, setPendingAction] = useState<
    | { kind: "status"; supplier: SupplierRecord; nextStatus: "active" | "inactive" }
    | { kind: "delete"; supplier: SupplierRecord }
    | null
  >(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [showForm, setShowForm] = useState(false);
  const [editingSupplier, setEditingSupplier] =
    useState<SupplierRecord | null>(null);
  const supplierDialogRef = useAccessibleDialog<HTMLDivElement>({
    open: showForm,
    disabled: saving,
    onClose: () => {
      if (!saving) {
        setShowForm(false);
        setEditingSupplier(null);
      }
    },
  });
  const [form, setForm] = useState<SupplierForm>({ ...emptyForm });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadSuppliers = useCallback(async () => {
    if (!tenantId) {
      setSuppliers([]);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      const data = await getSuppliers(tenantId);
      setSuppliers(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load suppliers.",
      );
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    void loadSuppliers();
  }, [loadSuppliers]);


  const filteredSuppliers = useMemo(() => {
    const query = search.trim().toLowerCase();

    return suppliers.filter((supplier) => {
      const matchesSearch =
        !query ||
        [
          supplier.name,
          supplier.companyName,
          supplier.phone,
          supplier.email,
          supplier.gstin,
          supplier.city,
        ]
          .filter(Boolean)
          .some((value) => value!.toLowerCase().includes(query));

      const matchesStatus =
        statusFilter === "all" || supplier.status === statusFilter;

      return matchesSearch && matchesStatus;
    });
  }, [suppliers, search, statusFilter]);

  const activeCount = suppliers.filter(
    (supplier) => supplier.status === "active",
  ).length;

  const totalOpeningBalance = suppliers.reduce(
    (sum, supplier) => sum + supplier.openingBalancePaise,
    0,
  );

  const updateField = (field: keyof SupplierForm, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const openAddForm = () => {
    setEditingSupplier(null);
    setForm({ ...emptyForm });
    setError("");
    setNotice("");
    setShowForm(true);
  };

  const openEditForm = (supplier: SupplierRecord) => {
    setEditingSupplier(supplier);
    setForm({
      name: supplier.name,
      companyName: supplier.companyName ?? "",
      phone: supplier.phone,
      alternatePhone: supplier.alternatePhone ?? "",
      email: supplier.email ?? "",
      gstin: supplier.gstin ?? "",
      address: supplier.address ?? "",
      city: supplier.city ?? "",
      state: supplier.state ?? "",
      postalCode: supplier.postalCode ?? "",
      openingBalance: (supplier.openingBalancePaise / 100).toFixed(2),
      notes: supplier.notes ?? "",
    });
    setError("");
    setNotice("");
    setShowForm(true);
  };

  const closeForm = () => {
    if (saving) return;
    setShowForm(false);
    setEditingSupplier(null);
    setForm({ ...emptyForm });
    setError("");
  };

  const submitSupplier = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!tenantId || !userId) {
      setError("Store access is not available.");
      return;
    }

    const openingBalance = Number(form.openingBalance);

    if (!Number.isFinite(openingBalance) || openingBalance < 0) {
      setError("Enter a valid opening balance.");
      return;
    }

    const openingBalancePaise = Math.round(openingBalance * 100);

    const input: CreateSupplierInput = {
      tenantId,
      name: form.name.trim(),
      companyName: form.companyName.trim(),
      phone: form.phone.trim(),
      alternatePhone: form.alternatePhone.trim(),
      email: form.email.trim(),
      gstin: form.gstin.trim().toUpperCase(),
      address: form.address.trim(),
      city: form.city.trim(),
      state: form.state.trim(),
      postalCode: form.postalCode.trim(),
      openingBalancePaise,
      notes: form.notes.trim(),
      createdBy: userId,
    };

    try {
      setSaving(true);
      setError("");
      setNotice("");

      if (editingSupplier) {
        const supplierId = editingSupplier.id;

        await updateSupplier(tenantId, supplierId, {
          name: input.name,
          companyName: input.companyName,
          phone: input.phone,
          alternatePhone: input.alternatePhone,
          email: input.email,
          gstin: input.gstin,
          address: input.address,
          city: input.city,
          state: input.state,
          postalCode: input.postalCode,
          openingBalancePaise: input.openingBalancePaise,
          notes: input.notes,
        });

        setNotice("Saved successfully.");
      } else {
        await addSupplier(input);

        setNotice("Saved successfully.");
      }

      setShowForm(false);
      setEditingSupplier(null);
      setForm({ ...emptyForm });
      await loadSuppliers();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to save supplier.",
      );
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = (supplier: SupplierRecord) => {
    if (!tenantId || !userId || !canManage || actionBusy) return;

    const nextStatus =
      supplier.status === "active" ? "inactive" : "active";
    setPendingAction({ kind: "status", supplier, nextStatus });
  };

  const removeSupplier = (supplier: SupplierRecord) => {
    if (!tenantId || !userId || !canDelete || actionBusy) return;
    setPendingAction({ kind: "delete", supplier });
  };

  const executePendingAction = async () => {
    if (!tenantId || !userId || !pendingAction || actionBusy) return;

    const current = pendingAction;
    if (current.kind === "status" && !canManage) return;
    if (current.kind === "delete" && !canDelete) return;

    setActionBusy(true);
    setError("");
    setNotice("");

    try {
      if (current.kind === "status") {
        await setSupplierStatus(tenantId, current.supplier.id, current.nextStatus);
      } else {
        await deleteSupplier(tenantId, current.supplier.id);
      }

      setNotice("Saved successfully.");
      await loadSuppliers();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : current.kind === "status"
            ? "Unable to update status."
            : "Unable to delete supplier.",
      );
    } finally {
      setActionBusy(false);
      setPendingAction(null);
    }
  };

  return (
    <section className="suppliers-page">
      <div className="suppliers-heading">
        <div>
          <span className="suppliers-eyebrow">BUSINESS CONTACTS</span>
          <h1>Suppliers</h1>
          <p>Manage medicine distributors and supplier accounts.</p>
        </div>

        {canManage && (
          <button className="supplier-primary-btn" onClick={openAddForm}>
            <Plus size={18} />
            Add Supplier
          </button>
        )}
      </div>

      {notice && (
        <p className="supplier-notice">
          {notice}
          <button onClick={() => setNotice("")} aria-label="Dismiss notice">
            <X size={15} />
          </button>
        </p>
      )}

      <div className="supplier-stats">
        <article>
          <span><Users size={19} /> Total Suppliers</span>
          <strong>{suppliers.length}</strong>
          <small>Registered suppliers</small>
        </article>

        <article>
          <span><Building2 size={19} /> Active Suppliers</span>
          <strong>{activeCount}</strong>
          <small>Available for purchases</small>
        </article>

        <article>
          <span><Phone size={19} /> Opening Balance</span>
          <strong>{formatMoney(totalOpeningBalance)}</strong>
          <small>Combined opening balances</small>
        </article>
      </div>

      <div className="supplier-list-card">
        <div className="supplier-list-heading">
          <div>
            <h2>Supplier Directory</h2>
            <p>{filteredSuppliers.length} suppliers found</p>
          </div>

          <div className="supplier-filters">
            <div className="supplier-search">
              <Search size={17} />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search suppliers..."
              />
            </div>

            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
            >
              <option value="all">All Status</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>
        </div>

        {error && !showForm && (
          <p className="supplier-error">{error}</p>
        )}

        {loading ? (
          <div className="supplier-empty">Loading suppliers...</div>
        ) : filteredSuppliers.length === 0 ? (
          <div className="supplier-empty">
            <Users size={32} />
            <strong>No suppliers found</strong>
            <span>Add your first medicine supplier.</span>
          </div>
        ) : (
          <div className="supplier-table-wrap">
            <table className="supplier-table">
              <thead>
                <tr>
                  <th>Supplier</th>
                  <th>Contact</th>
                  <th>Location</th>
                  <th>Opening Balance</th>
                  <th>Status</th>
                  {canManage && <th>Actions</th>}
                </tr>
              </thead>

              <tbody>
                {filteredSuppliers.map((supplier) => (
                  <tr key={supplier.id}>
                    <td>
                      <strong>{supplier.name}</strong>
                      <small>{supplier.companyName || "Individual supplier"}</small>
                    </td>

                    <td>
                      <strong>{supplier.phone}</strong>
                      <small>{supplier.email || "No email"}</small>
                    </td>

                    <td>
                      <span className="supplier-location">
                        <MapPin size={13} />
                        {[supplier.city, supplier.state]
                          .filter(Boolean)
                          .join(", ") || "Not provided"}
                      </span>
                    </td>

                    <td>{formatMoney(supplier.openingBalancePaise)}</td>

                    <td>
                      <span
                        className={`supplier-status ${supplier.status}`}
                      >
                        {supplier.status}
                      </span>
                    </td>

                    {canManage && (
                      <td>
                        <div className="supplier-actions">
                          <button
                            className="supplier-icon-btn"
                            title="Edit supplier"
                            onClick={() => openEditForm(supplier)}
                          >
                            <Pencil size={16} />
                          </button>

                          <button
                            className="supplier-icon-btn"
                            title={
                              supplier.status === "active"
                                ? "Deactivate supplier"
                                : "Activate supplier"
                            }
                            onClick={() => void toggleStatus(supplier)}
                          >
                            <Power size={16} />
                          </button>

                          {canDelete && (
                            <button
                              className="supplier-icon-btn danger"
                              title="Delete supplier"
                              onClick={() => void removeSupplier(supplier)}
                            >
                              <Trash2 size={16} />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showForm && (
        <div className="supplier-modal-backdrop">
          <div
            ref={supplierDialogRef}
            className="supplier-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="supplier-modal-title"
          >
            <div className="supplier-modal-heading">
              <div>
                <h2 id="supplier-modal-title">
                  {editingSupplier ? "Edit Supplier" : "Add New Supplier"}
                </h2>
                <p>Enter supplier business and contact information.</p>
              </div>

              <button
                className="supplier-icon-btn"
                type="button"
                aria-label="Close supplier modal"
                onClick={closeForm}
                disabled={saving}
              >
                <X size={19} />
              </button>
            </div>

            <form onSubmit={submitSupplier}>
              <div className="supplier-form-grid">
                <label>
                  Supplier Name *
                  <input
                    required
                    value={form.name}
                    onChange={(event) => updateField("name", event.target.value)}
                    placeholder="Enter supplier name"
                  />
                </label>

                <label>
                  Company Name
                  <input
                    value={form.companyName}
                    onChange={(event) =>
                      updateField("companyName", event.target.value)
                    }
                    placeholder="Company / distributor"
                  />
                </label>

                <label>
                  Phone Number *
                  <input
                    required
                    type="tel"
                    value={form.phone}
                    onChange={(event) => updateField("phone", event.target.value)}
                    placeholder="Mobile number"
                  />
                </label>

                <label>
                  Alternate Phone
                  <input
                    type="tel"
                    value={form.alternatePhone}
                    onChange={(event) =>
                      updateField("alternatePhone", event.target.value)
                    }
                    placeholder="Optional"
                  />
                </label>

                <label>
                  Email
                  <input
                    type="email"
                    value={form.email}
                    onChange={(event) => updateField("email", event.target.value)}
                    placeholder="supplier@example.com"
                  />
                </label>

                <label>
                  GSTIN
                  <input
                    value={form.gstin}
                    onChange={(event) => updateField("gstin", event.target.value)}
                    placeholder="GST identification number"
                    maxLength={15}
                  />
                </label>

                <label className="supplier-wide-field">
                  Address
                  <input
                    value={form.address}
                    onChange={(event) => updateField("address", event.target.value)}
                    placeholder="Street / area"
                  />
                </label>

                <label>
                  City
                  <input
                    value={form.city}
                    onChange={(event) => updateField("city", event.target.value)}
                  />
                </label>

                <label>
                  State
                  <input
                    value={form.state}
                    onChange={(event) => updateField("state", event.target.value)}
                  />
                </label>

                <label>
                  Postal Code
                  <input
                    value={form.postalCode}
                    onChange={(event) =>
                      updateField("postalCode", event.target.value)
                    }
                  />
                </label>

                <label>
                  Opening Balance (₹)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.openingBalance}
                    onChange={(event) =>
                      updateField("openingBalance", event.target.value)
                    }
                  />
                </label>

                <label className="supplier-wide-field">
                  Notes
                  <textarea
                    rows={3}
                    value={form.notes}
                    onChange={(event) => updateField("notes", event.target.value)}
                  />
                </label>
              </div>

              {error && <p className="supplier-error">{error}</p>}

              <div className="supplier-form-actions">
                <button
                  type="button"
                  className="supplier-secondary-btn"
                  onClick={closeForm}
                  disabled={saving}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="supplier-primary-btn"
                  disabled={saving}
                >
                  {saving
                    ? "Saving..."
                    : editingSupplier
                      ? "Update Supplier"
                      : "Save Supplier"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingAction)}
        title={
          pendingAction?.kind === "delete"
            ? "Delete supplier"
            : pendingAction?.nextStatus === "inactive"
              ? "Deactivate supplier"
              : "Activate supplier"
        }
        message={
          pendingAction?.kind === "delete"
            ? `Delete supplier "${pendingAction.supplier.name}"? This cannot be undone.`
            : pendingAction
              ? `${pendingAction.nextStatus === "inactive" ? "Deactivate" : "Activate"} ${pendingAction.supplier.name}?`
              : ""
        }
        confirmLabel={
          pendingAction?.kind === "delete"
            ? "Delete supplier"
            : pendingAction?.nextStatus === "inactive"
              ? "Deactivate"
              : "Activate"
        }
        tone={
          pendingAction?.kind === "status" && pendingAction.nextStatus === "active"
            ? "primary"
            : "danger"
        }
        busy={actionBusy}
        onCancel={() => {
          if (!actionBusy) setPendingAction(null);
        }}
        onConfirm={() => {
          void executePendingAction();
        }}
      />
    </section>
  );
}

