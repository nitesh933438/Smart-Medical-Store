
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

import { useStoreAccess } from "./storeAccessContext";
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
import type { AppLang } from "../utils/i18n";
import { SUPPLIERS_DICT } from "../utils/i18nMaster";
import { useModuleT } from "../utils/useAppLang";
import { logAndLocalizeError } from "../utils/errorLocalization";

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

function formatMoney(paise: number, lang: AppLang): string {
  return (paise / 100).toLocaleString(lang === "hi" ? "hi-IN" : "en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  });
}

export default function SuppliersPage() {
  const { access } = useStoreAccess();
  const { lang, tx } = useModuleT(SUPPLIERS_DICT);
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
  const [balanceFilter, setBalanceFilter] = useState<"all" | "with_balance" | "zero_balance">("all");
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
        logAndLocalizeError("SuppliersPage.load", err, lang, tx("errLoad")),
      );
    } finally {
      setLoading(false);
    }
  }, [tenantId, lang, tx]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        void loadSuppliers();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [loadSuppliers]);


  const hasActiveFilters = Boolean(
    search.trim() || statusFilter !== "all" || balanceFilter !== "all",
  );

  function clearFilters() {
    setSearch("");
    setStatusFilter("all");
    setBalanceFilter("all");
  }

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

      const matchesBalance =
        balanceFilter === "all" ||
        (balanceFilter === "with_balance"
          ? supplier.openingBalancePaise > 0
          : supplier.openingBalancePaise === 0);

      return matchesSearch && matchesStatus && matchesBalance;
    });
  }, [suppliers, search, statusFilter, balanceFilter]);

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
      setError(tx("errNoAccess"));
      return;
    }

    const openingBalance =
      form.openingBalance.trim() === "" ? 0 : Number(form.openingBalance);

    if (!Number.isFinite(openingBalance) || openingBalance < 0) {
      setError(tx("errInvalidBalance"));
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

        setNotice(tx("saved"));
      } else {
        await addSupplier(input);

        setNotice(tx("saved"));
      }

      setShowForm(false);
      setEditingSupplier(null);
      setForm({ ...emptyForm });
      await loadSuppliers();
    } catch (err) {
      setError(
        logAndLocalizeError("SuppliersPage.save", err, lang, tx("errSave")),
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

      setNotice(tx("saved"));
      await loadSuppliers();
    } catch (err) {
      setError(
        logAndLocalizeError(
          "SuppliersPage.action",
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

  return (
    <section className="suppliers-page">
      <div className="suppliers-heading">
        <div>
          <span className="suppliers-eyebrow">{tx("eyebrow")}</span>
          <h1>{tx("title")}</h1>
          <p>{tx("subtitle")}</p>
        </div>

        {canManage && (
          <button type="button" className="supplier-primary-btn" onClick={openAddForm}>
            <Plus size={18} />
            {tx("addSupplier")}
          </button>
        )}
      </div>

      {notice && (
        <p className="supplier-notice" role="status">
          {notice}
          <button type="button" onClick={() => setNotice("")} aria-label={tx("dismissNotice")}>
            <X size={15} />
          </button>
        </p>
      )}

      <div className="supplier-stats">
        <article>
          <span><Users size={19} /> {tx("totalSuppliers")}</span>
          <strong>{suppliers.length}</strong>
          <small>{tx("totalSuppliersSub")}</small>
        </article>

        <article>
          <span><Building2 size={19} /> {tx("activeSuppliers")}</span>
          <strong>{activeCount}</strong>
          <small>{tx("activeSuppliersSub")}</small>
        </article>

        <article>
          <span><Phone size={19} /> {tx("openingBalance")}</span>
          <strong>{formatMoney(totalOpeningBalance, lang)}</strong>
          <small>{tx("openingBalanceSub")}</small>
        </article>
      </div>

      <div className="supplier-list-card">
        <div className="supplier-list-heading">
          <div>
            <h2>{tx("directoryTitle")}</h2>
            <p>{tx("foundCount", { count: filteredSuppliers.length })}</p>
          </div>

          <div className="supplier-filters">
            <div className="supplier-search">
              <Search size={17} />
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
              onChange={(event) => setStatusFilter(event.target.value)}
            >
              <option value="all">{tx("allStatus")}</option>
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
          </div>
        </div>

        {error && !showForm && (
          <p className="supplier-error" role="alert">{error}</p>
        )}

        {loading ? (
          <div className="supplier-empty">{tx("loading")}</div>
        ) : filteredSuppliers.length === 0 ? (
          <div className="supplier-empty">
            <Users size={32} />
            <strong>{tx("emptyTitle")}</strong>
            <span>{tx("emptySub")}</span>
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
          <div className="supplier-table-wrap">
            <table className="supplier-table">
              <thead>
                <tr>
                  <th>{tx("colSupplier")}</th>
                  <th>{tx("colContact")}</th>
                  <th>{tx("colLocation")}</th>
                  <th>{tx("colOpeningBalance")}</th>
                  <th>{tx("colStatus")}</th>
                  {canManage && <th>{tx("colActions")}</th>}
                </tr>
              </thead>

              <tbody>
                {filteredSuppliers.map((supplier) => (
                  <tr key={supplier.id}>
                    <td>
                      <strong>{supplier.name}</strong>
                      <small>{supplier.companyName || tx("individualSupplier")}</small>
                    </td>

                    <td>
                      <strong>{supplier.phone}</strong>
                      <small>{supplier.email || tx("noEmail")}</small>
                    </td>

                    <td>
                      <span className="supplier-location">
                        <MapPin size={13} />
                        {[supplier.city, supplier.state]
                          .filter(Boolean)
                          .join(", ") || tx("notProvided")}
                      </span>
                    </td>

                    <td>{formatMoney(supplier.openingBalancePaise, lang)}</td>

                    <td>
                      <span
                        className={`supplier-status ${supplier.status}`}
                      >
                        {supplier.status === "active" ? tx("active") : tx("inactive")}
                      </span>
                    </td>

                    {canManage && (
                      <td>
                        <div className="supplier-actions">
                          <button
                            type="button"
                            className="supplier-icon-btn"
                            title={tx("editSupplier")}
                            aria-label={`${tx("editSupplier")}: ${supplier.name}`}
                            onClick={() => openEditForm(supplier)}
                          >
                            <Pencil size={16} />
                          </button>

                          <button
                            type="button"
                            className="supplier-icon-btn"
                            title={
                              supplier.status === "active"
                                ? tx("deactivateSupplier")
                                : tx("activateSupplier")
                            }
                            aria-label={`${
                              supplier.status === "active"
                                ? tx("deactivateSupplier")
                                : tx("activateSupplier")
                            }: ${supplier.name}`}
                            onClick={() => void toggleStatus(supplier)}
                          >
                            <Power size={16} />
                          </button>

                          {canDelete && (
                            <button
                              type="button"
                              className="supplier-icon-btn danger"
                              title={tx("deleteSupplier")}
                              aria-label={`${tx("deleteSupplier")}: ${supplier.name}`}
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
                  {editingSupplier ? tx("editTitle") : tx("addNewTitle")}
                </h2>
                <p>{tx("modalSubtitle")}</p>
              </div>

              <button
                className="supplier-icon-btn"
                type="button"
                aria-label={tx("closeModal")}
                onClick={closeForm}
                disabled={saving}
              >
                <X size={19} />
              </button>
            </div>

            <form onSubmit={submitSupplier}>
              <div className="supplier-form-grid">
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
                  {tx("fieldCompany")}
                  <input
                    value={form.companyName}
                    onChange={(event) =>
                      updateField("companyName", event.target.value)
                    }
                    placeholder={tx("phCompany")}
                  />
                </label>

                <label>
                  {tx("fieldPhone")}
                  <input
                    required
                    type="tel"
                    inputMode="tel"
                    maxLength={15}
                    value={form.phone}
                    onChange={(event) =>
                      updateField(
                        "phone",
                        event.target.value
                          .replace(/[^+()\d\s-]/g, "")
                          .slice(0, 15),
                      )
                    }
                    placeholder={tx("phPhone")}
                  />
                </label>

                <label>
                  {tx("fieldAltPhone")}
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    value={form.alternatePhone}
                    onChange={(event) =>
                      updateField(
                        "alternatePhone",
                        event.target.value.replace(/\D/g, "").slice(0, 10),
                      )
                    }
                    placeholder={tx("phOptional")}
                  />
                </label>

                <label>
                  {tx("fieldEmail")}
                  <input
                    type="email"
                    value={form.email}
                    onChange={(event) => updateField("email", event.target.value)}
                    placeholder="supplier@example.com"
                  />
                </label>

                <label>
                  {tx("fieldGstin")}
                  <input
                    value={form.gstin}
                    onChange={(event) =>
                      updateField(
                        "gstin",
                        event.target.value
                          .toUpperCase()
                          .replace(/[^A-Z0-9]/g, "")
                          .slice(0, 15),
                      )
                    }
                    placeholder={tx("phGstin")}
                    maxLength={15}
                  />
                </label>

                <label className="supplier-wide-field">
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
                  />
                </label>

                <label>
                  {tx("fieldState")}
                  <input
                    value={form.state}
                    onChange={(event) => updateField("state", event.target.value)}
                  />
                </label>

                <label>
                  {tx("fieldPostal")}
                  <input
                    inputMode="numeric"
                    maxLength={6}
                    value={form.postalCode}
                    onChange={(event) =>
                      updateField(
                        "postalCode",
                        event.target.value.replace(/\D/g, "").slice(0, 6),
                      )
                    }
                  />
                </label>

                <label>
                  {tx("fieldOpeningBalance")}
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    value={form.openingBalance}
                    onChange={(event) =>
                      updateField("openingBalance", event.target.value)
                    }
                  />
                </label>

                <label className="supplier-wide-field">
                  {tx("fieldNotes")}
                  <textarea
                    rows={3}
                    value={form.notes}
                    onChange={(event) => updateField("notes", event.target.value)}
                  />
                </label>
              </div>

              {error && <p className="supplier-error" role="alert">{error}</p>}

              <div className="supplier-form-actions">
                <button
                  type="button"
                  className="supplier-secondary-btn"
                  onClick={closeForm}
                  disabled={saving}
                >
                  {tx("cancel")}
                </button>

                <button
                  type="submit"
                  className="supplier-primary-btn"
                  disabled={saving}
                >
                  {saving
                    ? tx("saving")
                    : editingSupplier
                      ? tx("updateSupplier")
                      : tx("saveSupplier")}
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
            ? tx("deleteSupplier")
            : pendingAction?.nextStatus === "inactive"
              ? tx("deactivateSupplier")
              : tx("activateSupplier")
        }
        message={
          pendingAction?.kind === "delete"
            ? tx("confirmDeleteMsg", { name: pendingAction.supplier.name })
            : pendingAction
              ? pendingAction.nextStatus === "inactive"
                ? tx("confirmDeactivateMsg", { name: pendingAction.supplier.name })
                : tx("confirmActivateMsg", { name: pendingAction.supplier.name })
              : ""
        }
        confirmLabel={
          pendingAction?.kind === "delete"
            ? tx("deleteSupplier")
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

