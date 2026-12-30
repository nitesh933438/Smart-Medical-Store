
import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { useAccessibleDialog } from "./useAccessibleDialog";
import {
  IndianRupee,
  Plus,
  Search,
  Pencil,
  Trash2,
  X,
  ReceiptText,
  RefreshCw,
  Wallet,
} from "lucide-react";

import { useStoreAccess } from "./storeAccessContext";
import { ConfirmDialog } from "./ConfirmDialog";
import { canDeleteStoreRecord, canManagePage } from "./permissions";

import {
  addExpense,
  deleteExpense,
  getExpenses,
  updateExpense,
} from "../database/local/expenseService";

import { addAuditLog } from "../database/local/auditService";

import type {
  ExpenseCategory,
  ExpenseRecord,
  PaymentMethod,
} from "../types/domain";

import {
  formatIstDateKey,
  getIstDayBoundsMs,
  tryIstDateKeyToNoonMs,
} from "../utils/format";
import type { AppLang } from "../utils/i18n";
import { EXPENSES_DICT } from "../utils/i18nMaster";
import { translateDict, useModuleT } from "../utils/useAppLang";
import { logAndLocalizeError } from "../utils/errorLocalization";

import "./ExpensesPage.css";

const categoryKeyMap: Record<ExpenseCategory, keyof typeof EXPENSES_DICT> = {
  rent: "catRent",
  salary: "catSalary",
  electricity: "catElectricity",
  transport: "catTransport",
  maintenance: "catMaintenance",
  office_supplies: "catOfficeSupplies",
  other: "catOther",
};

const categoryValues: ExpenseCategory[] = [
  "rent",
  "salary",
  "electricity",
  "transport",
  "maintenance",
  "office_supplies",
  "other",
];

const paymentMethodKeyMap: Record<PaymentMethod, keyof typeof EXPENSES_DICT> = {
  cash: "payCash",
  upi: "payUpi",
  card: "payCard",
  bank_transfer: "payBank",
  credit: "payCredit",
  other: "payOther",
};

const paymentMethods: PaymentMethod[] = [
  "cash",
  "upi",
  "card",
  "bank_transfer",
];

const formatMoney = (paise: number, lang: AppLang) =>
  new Intl.NumberFormat(lang === "hi" ? "hi-IN" : "en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(paise / 100);

const formatDate = (timestamp: number, lang: AppLang) =>
  new Intl.DateTimeFormat(lang === "hi" ? "hi-IN" : "en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(new Date(timestamp));

function toDateInput(timestamp?: number) {
  return formatIstDateKey(timestamp ?? Date.now());
}

function categoryLabel(category: ExpenseCategory, lang: AppLang) {
  const key = categoryKeyMap[category];
  return key ? translateDict(EXPENSES_DICT, key, lang) : category;
}

function paymentLabel(method: PaymentMethod, lang: AppLang) {
  const key = paymentMethodKeyMap[method];
  return key ? translateDict(EXPENSES_DICT, key, lang) : method.replace("_", " ").toUpperCase();
}

export default function ExpensesPage() {
  const { access } = useStoreAccess();
  const { lang, tx } = useModuleT(EXPENSES_DICT);

  const tenantId = access.tenantId;
  const userId = access.userId;

  const canManage = canManagePage(access.role, "Expenses");
  const canDelete = canDeleteStoreRecord(access.role);

  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [pendingDeleteExpense, setPendingDeleteExpense] =
    useState<ExpenseRecord | null>(null);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<"all" | ExpenseCategory>("all");
  const [methodFilter, setMethodFilter] = useState<"all" | PaymentMethod>("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const formDialogRef = useAccessibleDialog<HTMLDivElement>({
    open: showForm,
    disabled: saving,
    onClose: () => setShowForm(false),
  });
  const [error, setError] = useState("");

  const [category, setCategory] = useState<ExpenseCategory>("other");
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethod>("cash");
  const [expenseDate, setExpenseDate] = useState(toDateInput());
  const [description, setDescription] = useState("");
  const [referenceNumber, setReferenceNumber] = useState("");

  const loadExpenses = useCallback(async () => {
    if (!tenantId) {
      setExpenses([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");

    try {
      const records = await getExpenses(tenantId);
      setExpenses(records);
    } catch (err) {
      setError(
        logAndLocalizeError("ExpensesPage.load", err, lang, tx("errLoad")),
      );
    } finally {
      setLoading(false);
    }
  }, [tenantId, lang, tx]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        void loadExpenses();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [loadExpenses]);

  const hasActiveFilters = Boolean(
    search.trim() ||
      categoryFilter !== "all" ||
      methodFilter !== "all" ||
      fromDate ||
      toDate,
  );

  function clearFilters() {
    setSearch("");
    setCategoryFilter("all");
    setMethodFilter("all");
    setFromDate("");
    setToDate("");
  }

  const filteredExpenses = useMemo(() => {
    const term = search.trim().toLowerCase();

    return expenses.filter((expense) => {
      if (categoryFilter !== "all" && expense.category !== categoryFilter) {
        return false;
      }
      if (methodFilter !== "all" && expense.paymentMethod !== methodFilter) {
        return false;
      }
      if (fromDate || toDate) {
        const key = toDateInput(expense.expenseDate);
        if (fromDate && key < fromDate) return false;
        if (toDate && key > toDate) return false;
      }
      if (!term) return true;

      return [
        expense.title,
        expense.category,
        expense.description ?? "",
        expense.referenceNumber ?? "",
        expense.paymentMethod,
      ]
        .join(" ")
        .toLowerCase()
        .includes(term);
    });
  }, [expenses, search, categoryFilter, methodFilter, fromDate, toDate]);

  const totalExpense = filteredExpenses.reduce(
    (total, expense) => total + expense.amountPaise,
    0,
  );

  const nowIst = getIstDayBoundsMs();
  const currentMonthTotal = expenses.reduce((total, expense) => {
    const expIst = getIstDayBoundsMs(expense.expenseDate);

    return expIst.month === nowIst.month && expIst.year === nowIst.year
      ? total + expense.amountPaise
      : total;
  }, 0);

  const resetForm = () => {
    setCategory("other");
    setTitle("");
    setAmount("");
    setPaymentMethod("cash");
    setExpenseDate(toDateInput());
    setDescription("");
    setReferenceNumber("");
    setEditingId(null);
    setError("");
  };

  const openAddForm = () => {
    resetForm();
    setShowForm(true);
  };

  const openEditForm = (expense: ExpenseRecord) => {
    setEditingId(expense.id);
    setCategory(expense.category);
    setTitle(expense.title);
    setAmount((expense.amountPaise / 100).toString());
    setPaymentMethod(expense.paymentMethod);
    setExpenseDate(toDateInput(expense.expenseDate));
    setDescription(expense.description ?? "");
    setReferenceNumber(expense.referenceNumber ?? "");
    setError("");
    setShowForm(true);
  };

  const writeAudit = async (
    expense: ExpenseRecord,
    action: "create" | "update" | "delete",
    descriptionText: string,
  ) => {
    if (!tenantId || !userId) {
      throw new Error(tx("errAuditMissing"));
    }

    await addAuditLog({
      tenantId,
      entity: "expense",
      entityId: expense.id,
      action,
      description: descriptionText,
      performedBy: userId,
      performedByName: userId,
      metadata: {
        title: expense.title,
        category: expense.category,
        amountPaise: expense.amountPaise,
        paymentMethod: expense.paymentMethod,
        expenseDate: expense.expenseDate,
        referenceNumber: expense.referenceNumber ?? null,
      },
    });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!tenantId || !userId || !canManage) return;

    const amountNumber = Number(amount);

    if (!title.trim()) {
      setError(tx("errTitleRequired"));
      return;
    }

    if (
      !Number.isFinite(amountNumber) ||
      amountNumber <= 0 ||
      !Number.isSafeInteger(Math.round(amountNumber * 100))
    ) {
      setError(tx("errInvalidAmount"));
      return;
    }

    const parsedDate = tryIstDateKeyToNoonMs(expenseDate);

    if (parsedDate === null) {
      setError(tx("errInvalidDate"));
      return;
    }

    setSaving(true);
    setError("");

    let expenseSaved = false;

    try {
      const input = {
        category,
        title: title.trim(),
        amountPaise: Math.round(amountNumber * 100),
        paymentMethod,
        expenseDate: parsedDate,
        description: description.trim() || undefined,
        referenceNumber: referenceNumber.trim() || undefined,
      };

      let savedExpense: ExpenseRecord;

      if (editingId) {
        savedExpense = await updateExpense(tenantId, editingId, input);
        expenseSaved = true;

        await writeAudit(
          savedExpense,
          "update",
          `Updated expense: ${savedExpense.title}`,
        );
      } else {
        savedExpense = await addExpense({
          tenantId,
          ...input,
          createdBy: userId,
        });
        expenseSaved = true;

        await writeAudit(
          savedExpense,
          "create",
          `Created expense: ${savedExpense.title}`,
        );
      }

      setShowForm(false);
      resetForm();
      await loadExpenses();
    } catch (err) {
      const message =
        logAndLocalizeError("ExpensesPage.save", err, lang, tx("errSave"));

      setError(
        expenseSaved
          ? tx("errSaveAudit", { msg: message })
          : message,
      );

      if (expenseSaved) {
        setShowForm(false);
        resetForm();
        await loadExpenses();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (expense: ExpenseRecord) => {
    if (!tenantId || !userId || !canDelete || deleting) return;
    setPendingDeleteExpense(expense);
  };

  const confirmDeleteExpense = async () => {
    if (!tenantId || !userId || !canDelete || !pendingDeleteExpense || deleting) {
      return;
    }

    const expense = pendingDeleteExpense;
    setDeleting(true);

    try {
      await deleteExpense(tenantId, expense.id);

      await writeAudit(
        expense,
        "delete",
        `Deleted expense: ${expense.title}`,
      );

      await loadExpenses();
    } catch (err) {
      const message =
        logAndLocalizeError("ExpensesPage.delete", err, lang, tx("errDelete"));

      setError(
        tx("errDeleteAudit", { msg: message }),
      );

      await loadExpenses();
    } finally {
      setDeleting(false);
      setPendingDeleteExpense(null);
    }
  };

  if (!tenantId) {
    return (
      <section className="expenses-page">
        <div className="expenses-empty">
          {tx("noWorkspace")}
        </div>
      </section>
    );
  }

  return (
    <section className="expenses-page">
      <div className="expenses-heading">
        <div>
          <span className="expenses-eyebrow">{tx("eyebrow")}</span>
          <h1>{tx("title")}</h1>
          <p>{tx("subtitle")}</p>
        </div>

        <div className="expenses-heading-actions">
          <button
            type="button"
            className="expense-secondary-btn"
            onClick={() => void loadExpenses()}
            disabled={loading}
          >
            <RefreshCw size={16} />
            {tx("refresh")}
          </button>

          {canManage && (
            <button
              type="button"
              className="expense-primary-btn"
              onClick={openAddForm}
            >
              <Plus size={17} />
              {tx("addExpense")}
            </button>
          )}
        </div>
      </div>

      <div className="expense-summary-grid">
        <article className="expense-summary-card">
          <div className="expense-summary-icon teal">
            <Wallet size={20} />
          </div>
          <span>{tx("allListed")}</span>
          <strong>{formatMoney(totalExpense, lang)}</strong>
          <small>{tx("recordsCount", { count: filteredExpenses.length })}</small>
        </article>

        <article className="expense-summary-card">
          <div className="expense-summary-icon purple">
            <IndianRupee size={20} />
          </div>
          <span>{tx("currentMonth")}</span>
          <strong>{formatMoney(currentMonthTotal, lang)}</strong>
          <small>{tx("currentMonthSub")}</small>
        </article>

        <article className="expense-summary-card">
          <div className="expense-summary-icon blue">
            <ReceiptText size={20} />
          </div>
          <span>{tx("totalEntries")}</span>
          <strong>{expenses.length}</strong>
          <small>{tx("totalEntriesSub")}</small>
        </article>
      </div>

      <div className="expenses-table-panel">
        <div className="expenses-table-heading">
          <div>
            <h2>{tx("historyTitle")}</h2>
            <p>{tx("historySub")}</p>
          </div>

          <label className="expense-search">
            <Search size={17} />
            <input
              aria-label={tx("searchPlaceholder")}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={tx("searchPlaceholder")}
            />
          </label>
        </div>

        <div className="sms-filter-bar">
          <select
            aria-label={tx("filterAllCategories")}
            value={categoryFilter}
            onChange={(e) =>
              setCategoryFilter(e.target.value as "all" | ExpenseCategory)
            }
          >
            <option value="all">{tx("filterAllCategories")}</option>
            {categoryValues.map((cat) => (
              <option key={cat} value={cat}>
                {categoryLabel(cat, lang)}
              </option>
            ))}
          </select>

          <select
            aria-label={tx("filterAllPayments")}
            value={methodFilter}
            onChange={(e) =>
              setMethodFilter(e.target.value as "all" | PaymentMethod)
            }
          >
            <option value="all">{tx("filterAllPayments")}</option>
            {paymentMethods.map((method) => (
              <option key={method} value={method}>
                {paymentLabel(method, lang)}
              </option>
            ))}
          </select>

          <input
            type="date"
            aria-label={tx("filterFromDate")}
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
          />
          <input
            type="date"
            aria-label={tx("filterToDate")}
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
          />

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
              shown: filteredExpenses.length,
              total: expenses.length,
            })}
          </span>
        </div>

        {error && !showForm && (
          <div className="expense-error" role="alert">{error}</div>
        )}

        {loading ? (
          <div className="expenses-empty">{tx("loading")}</div>
        ) : filteredExpenses.length === 0 ? (
          <div className="expenses-empty">
            <div className="expenses-empty-icon">
              <ReceiptText size={25} />
            </div>
            <b>
              {hasActiveFilters ? tx("emptyMatch") : tx("emptyNone")}
            </b>
            <p>
              {hasActiveFilters
                ? tx("emptySearchDesc")
                : tx("emptyNoneDesc")}
            </p>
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
          <div className="expenses-table-wrap">
            <table className="expenses-table">
              <thead>
                <tr>
                  <th>{tx("colExpense")}</th>
                  <th>{tx("colCategory")}</th>
                  <th>{tx("colDate")}</th>
                  <th>{tx("colPayment")}</th>
                  <th>{tx("colAmount")}</th>
                  {canManage && <th>{tx("colActions")}</th>}
                </tr>
              </thead>

              <tbody>
                {filteredExpenses.map((expense) => (
                  <tr key={expense.id}>
                    <td>
                      <div className="expense-name-cell">
                        <b>{expense.title}</b>
                        {expense.referenceNumber && (
                          <small>{tx("refPrefix", { ref: expense.referenceNumber })}</small>
                        )}
                      </div>
                    </td>

                    <td>
                      <span className="expense-category-tag">
                        {categoryLabel(expense.category, lang)}
                      </span>
                    </td>

                    <td>{formatDate(expense.expenseDate, lang)}</td>

                    <td className="expense-payment">
                      {paymentLabel(expense.paymentMethod, lang)}
                    </td>

                    <td className="expense-amount">
                      {formatMoney(expense.amountPaise, lang)}
                    </td>

                    {canManage && (
                      <td>
                        <div className="expense-row-actions">
                          <button
                            type="button"
                            aria-label={tx("editExpense")}
                            onClick={() => openEditForm(expense)}
                          >
                            <Pencil size={16} />
                          </button>

                          {canDelete && (
                            <button
                              type="button"
                              aria-label={tx("deleteExpense")}
                              onClick={() => void handleDelete(expense)}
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
        <div className="expense-modal-backdrop">
          <div
            ref={formDialogRef}
            className="expense-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="expense-modal-title"
          >
            <div className="expense-modal-heading">
              <div>
                <span className="expenses-eyebrow">{tx("modalEyebrow")}</span>
                <h2 id="expense-modal-title">
                  {editingId ? tx("editExpense") : tx("addNewExpense")}
                </h2>
              </div>

              <button
                type="button"
                className="expense-close-btn"
                aria-label={tx("close")}
                onClick={() => {
                  setShowForm(false);
                  resetForm();
                }}
              >
                <X size={19} />
              </button>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="expense-form-grid">
                <label className="expense-field">
                  <span>{tx("fieldTitle")}</span>
                  <input
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    placeholder={tx("phTitle")}
                    required
                    maxLength={120}
                  />
                </label>

                <label className="expense-field">
                  <span>{tx("fieldCategory")}</span>
                  <select
                    value={category}
                    onChange={(event) =>
                      setCategory(event.target.value as ExpenseCategory)
                    }
                  >
                    {categoryValues.map((value) => (
                      <option key={value} value={value}>
                        {categoryLabel(value, lang)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="expense-field">
                  <span>{tx("fieldAmount")}</span>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                    placeholder="0.00"
                    required
                  />
                </label>

                <label className="expense-field">
                  <span>{tx("fieldPayment")}</span>
                  <select
                    value={paymentMethod}
                    onChange={(event) =>
                      setPaymentMethod(event.target.value as PaymentMethod)
                    }
                  >
                    {paymentMethods.map((method) => (
                      <option key={method} value={method}>
                        {paymentLabel(method, lang)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="expense-field">
                  <span>{tx("fieldDate")}</span>
                  <input
                    type="date"
                    value={expenseDate}
                    onChange={(event) => setExpenseDate(event.target.value)}
                    required
                  />
                </label>

                <label className="expense-field">
                  <span>{tx("fieldRef")}</span>
                  <input
                    value={referenceNumber}
                    onChange={(event) =>
                      setReferenceNumber(event.target.value)
                    }
                    placeholder={tx("phRef")}
                    maxLength={80}
                  />
                </label>

                <label className="expense-field full">
                  <span>{tx("fieldDesc")}</span>
                  <textarea
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    placeholder={tx("phDesc")}
                    rows={3}
                    maxLength={500}
                  />
                </label>
              </div>

              {error && <div className="expense-error" role="alert">{error}</div>}

              <div className="expense-form-actions">
                <button
                  type="button"
                  className="expense-secondary-btn"
                  onClick={() => {
                    setShowForm(false);
                    resetForm();
                  }}
                  disabled={saving}
                >
                  {tx("cancel")}
                </button>

                <button
                  type="submit"
                  className="expense-primary-btn"
                  disabled={saving}
                >
                  {saving
                    ? tx("saving")
                    : editingId
                      ? tx("saveChanges")
                      : tx("saveExpense")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDeleteExpense)}
        title={tx("deleteExpense")}
        message={
          pendingDeleteExpense
            ? tx("confirmDeleteMsg", { title: pendingDeleteExpense.title })
            : ""
        }
        confirmLabel={tx("deleteExpense")}
        tone="danger"
        busy={deleting}
        onCancel={() => {
          if (!deleting) setPendingDeleteExpense(null);
        }}
        onConfirm={() => {
          void confirmDeleteExpense();
        }}
      />
    </section>
  );
}
