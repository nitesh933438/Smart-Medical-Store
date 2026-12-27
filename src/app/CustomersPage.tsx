
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useAccessibleDialog } from "./useAccessibleDialog";
import {
  Plus,
  Search,
  Users,
  Phone,
  Mail,
  MapPin,
  Pencil,
  Trash2,
  X,
  UserCheck,
  UserX,
  IndianRupee,
} from "lucide-react";

import { useStoreAccess } from "./AccessGate";
import { ConfirmDialog } from "./ConfirmDialog";
import { canDeleteStoreRecord, canManagePage } from "./permissions";
import {
  addCustomer,
  deleteCustomer,
  getCustomers,
  setCustomerStatus,
  updateCustomer,
  type CreateCustomerInput,
} from "../database/local/customerService";
import type { CustomerRecord } from "../types/domain";

import "./CustomersPage.css";

const emptyForm = {
  name: "",
  phone: "",
  alternatePhone: "",
  email: "",
  address: "",
  city: "",
  state: "",
  postalCode: "",
  openingBalance: "0",
  notes: "",
};

type CustomerForm = typeof emptyForm;

function formatMoney(paise: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

export default function CustomersPage() {
  const { access } = useStoreAccess();
  const tenantId = access?.tenantId;
  const userId = access?.userId;
  const canManage = canManagePage(access.role, "Customers");
  const canDelete = canDeleteStoreRecord(access.role);

  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<CustomerRecord | null>(null);
  const [form, setForm] = useState<CustomerForm>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [pendingAction, setPendingAction] = useState<
    | { kind: "status"; customer: CustomerRecord; nextStatus: "active" | "inactive" }
    | { kind: "delete"; customer: CustomerRecord }
    | null
  >(null);
  const customerDialogRef = useAccessibleDialog<HTMLDivElement>({
    open: modalOpen,
    disabled: saving,
    onClose: () => {
      if (!saving) {
        setModalOpen(false);
        setEditingCustomer(null);
      }
    },
  });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadCustomers = useCallback(async () => {
    if (!tenantId) {
      setCustomers([]);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      const result = await getCustomers(tenantId);
      setCustomers(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load customers.");
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers]);


  const filteredCustomers = useMemo(() => {
    const term = search.trim().toLowerCase();

    return customers.filter((customer) => {
      const matchesSearch =
        !term ||
        customer.name.toLowerCase().includes(term) ||
        customer.phone.includes(term) ||
        customer.email?.toLowerCase().includes(term) ||
        customer.city?.toLowerCase().includes(term);

      const matchesStatus =
        statusFilter === "all" || customer.status === statusFilter;

      return matchesSearch && matchesStatus;
    });
  }, [customers, search, statusFilter]);

  const activeCount = customers.filter((c) => c.status === "active").length;
  const inactiveCount = customers.length - activeCount;

  const openAddModal = () => {
    setEditingCustomer(null);
    setForm(emptyForm);
    setError("");
    setModalOpen(true);
  };

  const openEditModal = (customer: CustomerRecord) => {
    setEditingCustomer(customer);
    setForm({
      name: customer.name,
      phone: customer.phone,
      alternatePhone: customer.alternatePhone ?? "",
      email: customer.email ?? "",
      address: customer.address ?? "",
      city: customer.city ?? "",
      state: customer.state ?? "",
      postalCode: customer.postalCode ?? "",
      openingBalance: String(customer.openingBalancePaise / 100),
      notes: customer.notes ?? "",
    });
    setError("");
    setModalOpen(true);
  };

  const closeModal = () => {
    if (saving) return;
    setModalOpen(false);
    setEditingCustomer(null);
    setForm(emptyForm);
    setError("");
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!tenantId || !userId) {
      setError("Store access is not available.");
      return;
    }

    const amount = Number(form.openingBalance);

    if (!Number.isFinite(amount) || amount < 0) {
      setError("Enter a valid opening balance.");
      return;
    }

    const openingBalancePaise = Math.round(amount * 100);

    const input: CreateCustomerInput = {
      tenantId,
      name: form.name.trim(),
      phone: form.phone.trim(),
      alternatePhone: form.alternatePhone.trim(),
      email: form.email.trim(),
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

      if (editingCustomer) {
        const customerId = editingCustomer.id;

        await updateCustomer(tenantId, customerId, {
          name: input.name,
          phone: input.phone,
          alternatePhone: input.alternatePhone,
          email: input.email,
          address: input.address,
          city: input.city,
          state: input.state,
          postalCode: input.postalCode,
          openingBalancePaise: input.openingBalancePaise,
          notes: input.notes,
        });

        setNotice("Saved successfully.");
      } else {
        await addCustomer(input);

        setNotice("Saved successfully.");
      }

      await loadCustomers();
      setModalOpen(false);
      setEditingCustomer(null);
      setForm(emptyForm);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save customer.");
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = (customer: CustomerRecord) => {
    if (!tenantId || !userId || !canManage || actionBusy) return;

    const nextStatus = customer.status === "active" ? "inactive" : "active";
    setPendingAction({ kind: "status", customer, nextStatus });
  };

  const handleDelete = (customer: CustomerRecord) => {
    if (!tenantId || !userId || !canDelete || actionBusy) return;
    setPendingAction({ kind: "delete", customer });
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
        await setCustomerStatus(tenantId, current.customer.id, current.nextStatus);
      } else {
        await deleteCustomer(tenantId, current.customer.id);
      }

      setNotice("Saved successfully.");
      await loadCustomers();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : current.kind === "status"
            ? "Unable to update status."
            : "Unable to delete customer.",
      );
    } finally {
      setActionBusy(false);
      setPendingAction(null);
    }
  };

  const updateField = (field: keyof CustomerForm, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  return (
    <section className="customers-page">
      <div className="customers-heading">
        <div>
          <span className="customers-eyebrow">CUSTOMER MANAGEMENT</span>
          <h1>Customers</h1>
          <p>Manage customer details and opening balances.</p>
        </div>

        {canManage && (
          <button className="customer-primary-btn" onClick={openAddModal}>
            <Plus size={18} />
            Add Customer
          </button>
        )}
      </div>

      {notice && !modalOpen && (
        <div className="customer-alert">
          {notice}
          <button onClick={() => setNotice("")} aria-label="Dismiss notice">
            <X size={16} />
          </button>
        </div>
      )}

      {error && !modalOpen && (
        <div className="customer-alert">
          {error}
          <button onClick={() => setError("")} aria-label="Dismiss error">
            <X size={16} />
          </button>
        </div>
      )}

      <div className="customer-stat-grid">
        <div className="customer-stat-card">
          <span className="customer-stat-icon"><Users size={20} /></span>
          <div>
            <span>Total Customers</span>
            <strong>{customers.length}</strong>
          </div>
        </div>

        <div className="customer-stat-card">
          <span className="customer-stat-icon active"><UserCheck size={20} /></span>
          <div>
            <span>Active Customers</span>
            <strong>{activeCount}</strong>
          </div>
        </div>

        <div className="customer-stat-card">
          <span className="customer-stat-icon inactive"><UserX size={20} /></span>
          <div>
            <span>Inactive Customers</span>
            <strong>{inactiveCount}</strong>
          </div>
        </div>
      </div>

      <div className="customer-toolbar">
        <div className="customer-search">
          <Search size={18} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search name, mobile, email or city..."
          />
        </div>

        <select
          value={statusFilter}
          onChange={(event) =>
            setStatusFilter(event.target.value as "all" | "active" | "inactive")
          }
        >
          <option value="all">All Customers</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
      </div>

      <div className="customer-table-card">
        {loading ? (
          <div className="customer-empty">Loading customers...</div>
        ) : filteredCustomers.length === 0 ? (
          <div className="customer-empty">
            <Users size={34} />
            <h3>No customers found</h3>
            <p>Add a customer or change your search.</p>
          </div>
        ) : (
          <div className="customer-table-wrap">
            <table className="customer-table">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Contact</th>
                  <th>Location</th>
                  <th>Opening Balance</th>
                  <th>Status</th>
                  {canManage && <th>Actions</th>}
                </tr>
              </thead>

              <tbody>
                {filteredCustomers.map((customer) => (
                  <tr key={customer.id}>
                    <td>
                      <div className="customer-name-cell">
                        <span className="customer-avatar">
                          {customer.name.charAt(0).toUpperCase()}
                        </span>
                        <div>
                          <strong>{customer.name}</strong>
                          <small>{customer.email || "No email added"}</small>
                        </div>
                      </div>
                    </td>

                    <td>
                      <span className="customer-contact">
                        <Phone size={14} />
                        {customer.phone}
                      </span>
                      {customer.alternatePhone && (
                        <small className="customer-secondary-contact">
                          {customer.alternatePhone}
                        </small>
                      )}
                    </td>

                    <td>
                      <span className="customer-contact">
                        <MapPin size={14} />
                        {[customer.city, customer.state].filter(Boolean).join(", ") || "—"}
                      </span>
                    </td>

                    <td className="customer-money">
                      {formatMoney(customer.openingBalancePaise)}
                    </td>

                    <td>
                      <span className={`customer-status ${customer.status}`}>
                        {customer.status}
                      </span>
                    </td>

                    {canManage && (
                      <td>
                        <div className="customer-actions">
                          <button
                            title="Edit customer"
                            onClick={() => openEditModal(customer)}
                          >
                            <Pencil size={16} />
                          </button>
                          <button
                            title={customer.status === "active" ? "Deactivate" : "Activate"}
                            onClick={() => void toggleStatus(customer)}
                          >
                            {customer.status === "active" ? <UserX size={16} /> : <UserCheck size={16} />}
                          </button>
                          {canDelete && (
                            <button
                              className="danger"
                              title="Delete customer"
                              onClick={() => void handleDelete(customer)}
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

      {modalOpen && (
        <div className="customer-modal-backdrop" onMouseDown={closeModal}>
          <div
            ref={customerDialogRef}
            className="customer-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="customer-modal-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="customer-modal-header">
              <div>
                <h2 id="customer-modal-title">{editingCustomer ? "Edit Customer" : "Add Customer"}</h2>
                <p>Enter customer information below.</p>
              </div>
              <button onClick={closeModal} aria-label="Close modal">
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="customer-form-grid">
                <label>
                  Customer Name *
                  <input
                    required
                    value={form.name}
                    onChange={(event) => updateField("name", event.target.value)}
                    placeholder="Enter customer name"
                  />
                </label>

                <label>
                  Mobile Number *
                  <input
                    required
                    inputMode="numeric"
                    maxLength={10}
                    pattern="[0-9]{10}"
                    value={form.phone}
                    onChange={(event) =>
                      updateField("phone", event.target.value.replace(/\D/g, "").slice(0, 10))
                    }
                    placeholder="10-digit mobile number"
                  />
                </label>

                <label>
                  Alternate Mobile
                  <input
                    inputMode="numeric"
                    maxLength={10}
                    value={form.alternatePhone}
                    onChange={(event) =>
                      updateField("alternatePhone", event.target.value.replace(/\D/g, "").slice(0, 10))
                    }
                    placeholder="Optional"
                  />
                </label>

                <label>
                  Email Address
                  <span className="customer-input-icon"><Mail size={15} /></span>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(event) => updateField("email", event.target.value)}
                    placeholder="customer@example.com"
                  />
                </label>

                <label className="customer-full-field">
                  Address
                  <input
                    value={form.address}
                    onChange={(event) => updateField("address", event.target.value)}
                    placeholder="House, street or locality"
                  />
                </label>

                <label>
                  City
                  <input
                    value={form.city}
                    onChange={(event) => updateField("city", event.target.value)}
                    placeholder="City"
                  />
                </label>

                <label>
                  State
                  <input
                    value={form.state}
                    onChange={(event) => updateField("state", event.target.value)}
                    placeholder="State"
                  />
                </label>

                <label>
                  Postal Code
                  <input
                    inputMode="numeric"
                    maxLength={6}
                    value={form.postalCode}
                    onChange={(event) =>
                      updateField("postalCode", event.target.value.replace(/\D/g, "").slice(0, 6))
                    }
                    placeholder="PIN code"
                  />
                </label>

                <label>
                  Opening Balance (₹)
                  <span className="customer-input-icon"><IndianRupee size={15} /></span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.openingBalance}
                    onChange={(event) => updateField("openingBalance", event.target.value)}
                  />
                </label>

                <label className="customer-full-field">
                  Notes
                  <textarea
                    rows={3}
                    value={form.notes}
                    onChange={(event) => updateField("notes", event.target.value)}
                    placeholder="Additional customer information..."
                  />
                </label>
              </div>

              {error && <div className="customer-alert">{error}</div>}

              <div className="customer-modal-footer">
                <button
                  type="button"
                  className="customer-secondary-btn"
                  onClick={closeModal}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="customer-primary-btn"
                  disabled={saving}
                >
                  {saving ? "Saving..." : editingCustomer ? "Update Customer" : "Save Customer"}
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
            ? "Delete customer"
            : pendingAction?.nextStatus === "inactive"
              ? "Deactivate customer"
              : "Activate customer"
        }
        message={
          pendingAction?.kind === "delete"
            ? `Delete customer "${pendingAction.customer.name}"? This action cannot be undone.`
            : pendingAction
              ? `${pendingAction.nextStatus === "inactive" ? "Deactivate" : "Activate"} ${pendingAction.customer.name}?`
              : ""
        }
        confirmLabel={
          pendingAction?.kind === "delete"
            ? "Delete customer"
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

