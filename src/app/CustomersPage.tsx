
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

import { useStoreAccess } from "./storeAccessContext";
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
import type { AppLang } from "../utils/i18n";
import { CUSTOMERS_DICT } from "../utils/i18nMaster";
import { useModuleT } from "../utils/useAppLang";
import { logAndLocalizeError } from "../utils/errorLocalization";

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

function formatMoney(paise: number, lang: AppLang): string {
  return new Intl.NumberFormat(lang === "hi" ? "hi-IN" : "en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

export default function CustomersPage() {
  const { access } = useStoreAccess();
  const { lang, tx } = useModuleT(CUSTOMERS_DICT);
  const tenantId = access?.tenantId;
  const userId = access?.userId;
  const canManage = canManagePage(access.role, "Customers");
  const canDelete = canDeleteStoreRecord(access.role);

  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [balanceFilter, setBalanceFilter] = useState<"all" | "with_balance" | "zero_balance">("all");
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
      setError(logAndLocalizeError("CustomersPage.load", err, lang, tx("errLoad")));
    } finally {
      setLoading(false);
    }
  }, [tenantId, lang, tx]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        void loadCustomers();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [loadCustomers]);


  const hasActiveFilters = Boolean(
    search.trim() || statusFilter !== "all" || balanceFilter !== "all",
  );

  function clearFilters() {
    setSearch("");
    setStatusFilter("all");
    setBalanceFilter("all");
  }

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

      const matchesBalance =
        balanceFilter === "all" ||
        (balanceFilter === "with_balance"
          ? customer.openingBalancePaise > 0
          : customer.openingBalancePaise === 0);

      return matchesSearch && matchesStatus && matchesBalance;
    });
  }, [customers, search, statusFilter, balanceFilter]);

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
      setError(tx("errNoAccess"));
      return;
    }

    const amount =
      form.openingBalance.trim() === "" ? 0 : Number(form.openingBalance);

    if (!Number.isFinite(amount) || amount < 0) {
      setError(tx("errInvalidBalance"));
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

        setNotice(tx("saved"));
      } else {
        await addCustomer(input);

        setNotice(tx("saved"));
      }

      await loadCustomers();
      setModalOpen(false);
      setEditingCustomer(null);
      setForm(emptyForm);
    } catch (err) {
      setError(logAndLocalizeError("CustomersPage.save", err, lang, tx("errSave")));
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

      setNotice(tx("saved"));
      await loadCustomers();
    } catch (err) {
      setError(
        logAndLocalizeError(
          "CustomersPage.action",
          err,
          lang,
          current.kind === "status"
            ? tx("errStatus")
            : tx("errDelete"),
        ),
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
          <span className="customers-eyebrow">{tx("eyebrow")}</span>
          <h1>{tx("title")}</h1>
          <p>{tx("subtitle")}</p>
        </div>

        {canManage && (
          <button type="button" className="customer-primary-btn" onClick={openAddModal}>
            <Plus size={18} />
            {tx("addCustomer")}
          </button>
        )}
      </div>

      {notice && !modalOpen && (
        <div className="customer-alert" role="status">
          {notice}
          <button type="button" onClick={() => setNotice("")} aria-label={tx("dismissNotice")}>
            <X size={16} />
          </button>
        </div>
      )}

      {error && !modalOpen && (
        <div className="customer-alert" role="alert">
          {error}
          <button type="button" onClick={() => setError("")} aria-label={tx("dismissError")}>
            <X size={16} />
          </button>
        </div>
      )}

      <div className="customer-stat-grid">
        <div className="customer-stat-card">
          <span className="customer-stat-icon"><Users size={20} /></span>
          <div>
            <span>{tx("totalCustomers")}</span>
            <strong>{customers.length}</strong>
          </div>
        </div>

        <div className="customer-stat-card">
          <span className="customer-stat-icon active"><UserCheck size={20} /></span>
          <div>
            <span>{tx("activeCustomers")}</span>
            <strong>{activeCount}</strong>
          </div>
        </div>

        <div className="customer-stat-card">
          <span className="customer-stat-icon inactive"><UserX size={20} /></span>
          <div>
            <span>{tx("inactiveCustomers")}</span>
            <strong>{inactiveCount}</strong>
          </div>
        </div>
      </div>

      <div className="customer-toolbar">
        <div className="customer-search">
          <Search size={18} />
          <input
            aria-label={tx("searchPlaceholder")}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={tx("searchPlaceholder")}
          />
        </div>

        <select
          aria-label={tx("colStatus")}
          value={statusFilter}
          onChange={(event) =>
            setStatusFilter(event.target.value as "all" | "active" | "inactive")
          }
        >
          <option value="all">{tx("allCustomers")}</option>
          <option value="active">{tx("active")}</option>
          <option value="inactive">{tx("inactive")}</option>
        </select>

        <select
          aria-label={tx("filterAllBalances")}
          value={balanceFilter}
          onChange={(event) =>
            setBalanceFilter(
              event.target.value as "all" | "with_balance" | "zero_balance",
            )
          }
        >
          <option value="all">{tx("filterAllBalances")}</option>
          <option value="with_balance">{tx("filterWithBalance")}</option>
          <option value="zero_balance">{tx("filterZeroBalance")}</option>
        </select>

        {hasActiveFilters && (
          <button
            type="button"
            className="sms-filter-clear"
            onClick={clearFilters}
          >
            {tx("clearFilters")}
          </button>
        )}

        <span className="sms-filter-meta">
          {tx("filteredCount", {
            shown: filteredCustomers.length,
            total: customers.length,
          })}
        </span>
      </div>

      <div className="customer-table-card">
        {loading ? (
          <div className="customer-empty">{tx("loading")}</div>
        ) : filteredCustomers.length === 0 ? (
          <div className="customer-empty">
            <Users size={34} />
            <h3>{tx("emptyTitle")}</h3>
            <p>{tx("emptyDesc")}</p>
            {hasActiveFilters && (
              <button
                type="button"
                className="sms-filter-clear"
                onClick={clearFilters}
              >
                {tx("clearFilters")}
              </button>
            )}
          </div>
        ) : (
          <div className="customer-table-wrap">
            <table className="customer-table">
              <thead>
                <tr>
                  <th>{tx("colCustomer")}</th>
                  <th>{tx("colContact")}</th>
                  <th>{tx("colLocation")}</th>
                  <th>{tx("colOpeningBalance")}</th>
                  <th>{tx("colStatus")}</th>
                  {canManage && <th>{tx("colActions")}</th>}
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
                          <small>{customer.email || tx("noEmail")}</small>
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
                      {formatMoney(customer.openingBalancePaise, lang)}
                    </td>

                    <td>
                      <span className={`customer-status ${customer.status}`}>
                        {customer.status === "active" ? tx("active") : tx("inactive")}
                      </span>
                    </td>

                    {canManage && (
                      <td>
                        <div className="customer-actions">
                          <button
                            type="button"
                            title={tx("editTitle")}
                            aria-label={`${tx("editTitle")}: ${customer.name}`}
                            onClick={() => openEditModal(customer)}
                          >
                            <Pencil size={16} />
                          </button>
                          <button
                            type="button"
                            title={customer.status === "active" ? tx("deactivate") : tx("activate")}
                            aria-label={`${customer.status === "active" ? tx("deactivate") : tx("activate")}: ${customer.name}`}
                            onClick={() => void toggleStatus(customer)}
                          >
                            {customer.status === "active" ? <UserX size={16} /> : <UserCheck size={16} />}
                          </button>
                          {canDelete && (
                            <button
                              type="button"
                              className="danger"
                              title={tx("deleteTitle")}
                              aria-label={`${tx("deleteTitle")}: ${customer.name}`}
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
                <h2 id="customer-modal-title">{editingCustomer ? tx("editCustomer") : tx("addCustomer")}</h2>
                <p>{tx("modalSubtitle")}</p>
              </div>
              <button type="button" onClick={closeModal} aria-label={tx("closeModal")}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="customer-form-grid">
                <label>
                  {tx("fieldName")}
                  <input
                    required
                    value={form.name}
                    onChange={(event) => updateField("name", event.target.value)}
                    placeholder={tx("phName")}
                  />
                </label>

                <label>
                  {tx("fieldPhone")}
                  <input
                    required
                    inputMode="numeric"
                    maxLength={10}
                    pattern="[0-9]{10}"
                    value={form.phone}
                    onChange={(event) =>
                      updateField("phone", event.target.value.replace(/\D/g, "").slice(0, 10))
                    }
                    placeholder={tx("phPhone")}
                  />
                </label>

                <label>
                  {tx("fieldAltPhone")}
                  <input
                    inputMode="numeric"
                    maxLength={10}
                    value={form.alternatePhone}
                    onChange={(event) =>
                      updateField("alternatePhone", event.target.value.replace(/\D/g, "").slice(0, 10))
                    }
                    placeholder={tx("phOptional")}
                  />
                </label>

                <label>
                  {tx("fieldEmail")}
                  <span className="customer-input-icon"><Mail size={15} /></span>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(event) => updateField("email", event.target.value)}
                    placeholder="customer@example.com"
                  />
                </label>

                <label className="customer-full-field">
                  {tx("fieldAddress")}
                  <input
                    value={form.address}
                    onChange={(event) => updateField("address", event.target.value)}
                    placeholder={tx("phAddress")}
                  />
                </label>

                <label>
                  {tx("fieldCity")}
                  <input
                    value={form.city}
                    onChange={(event) => updateField("city", event.target.value)}
                    placeholder={tx("fieldCity")}
                  />
                </label>

                <label>
                  {tx("fieldState")}
                  <input
                    value={form.state}
                    onChange={(event) => updateField("state", event.target.value)}
                    placeholder={tx("fieldState")}
                  />
                </label>

                <label>
                  {tx("fieldPostal")}
                  <input
                    inputMode="numeric"
                    maxLength={6}
                    value={form.postalCode}
                    onChange={(event) =>
                      updateField("postalCode", event.target.value.replace(/\D/g, "").slice(0, 6))
                    }
                    placeholder={tx("phPostal")}
                  />
                </label>

                <label>
                  {tx("fieldOpeningBalance")}
                  <span className="customer-input-icon"><IndianRupee size={15} /></span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    value={form.openingBalance}
                    onChange={(event) => updateField("openingBalance", event.target.value)}
                  />
                </label>

                <label className="customer-full-field">
                  {tx("fieldNotes")}
                  <textarea
                    rows={3}
                    value={form.notes}
                    onChange={(event) => updateField("notes", event.target.value)}
                    placeholder={tx("phNotes")}
                  />
                </label>
              </div>

              {error && <div className="customer-alert" role="alert">{error}</div>}

              <div className="customer-modal-footer">
                <button
                  type="button"
                  className="customer-secondary-btn"
                  onClick={closeModal}
                  disabled={saving}
                >
                  {tx("cancel")}
                </button>
                <button
                  type="submit"
                  className="customer-primary-btn"
                  disabled={saving}
                >
                  {saving ? tx("saving") : editingCustomer ? tx("updateCustomer") : tx("saveCustomer")}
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
            ? tx("deleteTitle")
            : pendingAction?.nextStatus === "inactive"
              ? tx("confirmDeactivateTitle")
              : tx("confirmActivateTitle")
        }
        message={
          pendingAction?.kind === "delete"
            ? tx("confirmDeleteMsg", { name: pendingAction.customer.name })
            : pendingAction
              ? pendingAction.nextStatus === "inactive"
                ? tx("confirmDeactivateMsg", { name: pendingAction.customer.name })
                : tx("confirmActivateMsg", { name: pendingAction.customer.name })
              : ""
        }
        confirmLabel={
          pendingAction?.kind === "delete"
            ? tx("deleteTitle")
            : pendingAction?.nextStatus === "inactive"
              ? tx("deactivate")
              : tx("activate")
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

