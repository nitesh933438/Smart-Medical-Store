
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

import { useStoreAccess } from "./AccessGate";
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

import { formatLocalDateKey } from "../utils/format";

import "./ExpensesPage.css";

const categories: { value: ExpenseCategory; label: string }[] = [
  { value: "rent", label: "Shop rent" },
  { value: "salary", label: "Staff salary" },
  { value: "electricity", label: "Electricity" },
  { value: "transport", label: "Transport" },
  { value: "maintenance", label: "Maintenance" },
  { value: "office_supplies", label: "Office supplies" },
  { value: "other", label: "Other" },
];

const paymentMethods: PaymentMethod[] = [
  "cash",
  "upi",
  "card",
  "bank_transfer",
];

const formatMoney = (paise: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(paise / 100);

const formatDate = (timestamp: number) =>
  new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(timestamp));

function toDateInput(timestamp?: number) {
  return formatLocalDateKey(timestamp ?? Date.now());
}

function categoryLabel(category: ExpenseCategory) {
  return categories.find((item) => item.value === category)?.label ?? category;
}

export default function ExpensesPage() {
  const { access } = useStoreAccess();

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
        err instanceof Error ? err.message : "Unable to load expenses.",
      );
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    void loadExpenses();
  }, [loadExpenses]);

  const filteredExpenses = useMemo(() => {
    const term = search.trim().toLowerCase();

    if (!term) return expenses;

    return expenses.filter((expense) =>
      [
        expense.title,
        expense.category,
        expense.description ?? "",
        expense.referenceNumber ?? "",
        expense.paymentMethod,
      ]
        .join(" ")
        .toLowerCase()
        .includes(term),
    );
  }, [expenses, search]);

  const totalExpense = filteredExpenses.reduce(
    (total, expense) => total + expense.amountPaise,
    0,
  );

  const currentMonthTotal = expenses.reduce((total, expense) => {
    const date = new Date(expense.expenseDate);
    const now = new Date();

    return date.getMonth() === now.getMonth() &&
      date.getFullYear() === now.getFullYear()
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
      throw new Error("Audit user or store information is missing.");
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
      setError("Please enter an expense title.");
      return;
    }

    if (
      !Number.isFinite(amountNumber) ||
      amountNumber <= 0 ||
      !Number.isSafeInteger(Math.round(amountNumber * 100))
    ) {
      setError("Please enter a valid expense amount.");
      return;
    }

    const parsedDate = new Date(`${expenseDate}T12:00:00`).getTime();

    if (!Number.isSafeInteger(parsedDate)) {
      setError("Please select a valid expense date.");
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
        err instanceof Error ? err.message : "Unable to save expense.";

      setError(
        expenseSaved
          ? `Expense saved, but audit logging failed: ${message}`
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
        err instanceof Error ? err.message : "Unable to delete expense.";

      setError(
        `Expense operation or audit logging failed: ${message}`,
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
          Store workspace is not available.
        </div>
      </section>
    );
  }

  return (
    <section className="expenses-page">
      <div className="expenses-heading">
        <div>
          <span className="expenses-eyebrow">FINANCE MANAGEMENT</span>
          <h1>Expenses</h1>
          <p>Track your pharmacy's daily operating expenses.</p>
        </div>

        <div className="expenses-heading-actions">
          <button
            type="button"
            className="expense-secondary-btn"
            onClick={() => void loadExpenses()}
            disabled={loading}
          >
            <RefreshCw size={16} />
            Refresh
          </button>

          {canManage && (
            <button
              type="button"
              className="expense-primary-btn"
              onClick={openAddForm}
            >
              <Plus size={17} />
              Add expense
            </button>
          )}
        </div>
      </div>

      <div className="expense-summary-grid">
        <article className="expense-summary-card">
          <div className="expense-summary-icon teal">
            <Wallet size={20} />
          </div>
          <span>All listed expenses</span>
          <strong>{formatMoney(totalExpense)}</strong>
          <small>{filteredExpenses.length} records</small>
        </article>

        <article className="expense-summary-card">
          <div className="expense-summary-icon purple">
            <IndianRupee size={20} />
          </div>
          <span>Current month</span>
          <strong>{formatMoney(currentMonthTotal)}</strong>
          <small>Expenses recorded this month</small>
        </article>

        <article className="expense-summary-card">
          <div className="expense-summary-icon blue">
            <ReceiptText size={20} />
          </div>
          <span>Total entries</span>
          <strong>{expenses.length}</strong>
          <small>Expense records in this store</small>
        </article>
      </div>

      <div className="expenses-table-panel">
        <div className="expenses-table-heading">
          <div>
            <h2>Expense history</h2>
            <p>Review and manage recorded expenses.</p>
          </div>

          <label className="expense-search">
            <Search size={17} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search expenses..."
            />
          </label>
        </div>

        {error && !showForm && (
          <div className="expense-error">{error}</div>
        )}

        {loading ? (
          <div className="expenses-empty">Loading expenses...</div>
        ) : filteredExpenses.length === 0 ? (
          <div className="expenses-empty">
            <div className="expenses-empty-icon">
              <ReceiptText size={25} />
            </div>
            <b>
              {search ? "No matching expenses" : "No expenses recorded yet"}
            </b>
            <p>
              {search
                ? "Try another search term."
                : "Add your first expense to start tracking store costs."}
            </p>
          </div>
        ) : (
          <div className="expenses-table-wrap">
            <table className="expenses-table">
              <thead>
                <tr>
                  <th>Expense</th>
                  <th>Category</th>
                  <th>Date</th>
                  <th>Payment</th>
                  <th>Amount</th>
                  {canManage && <th>Actions</th>}
                </tr>
              </thead>

              <tbody>
                {filteredExpenses.map((expense) => (
                  <tr key={expense.id}>
                    <td>
                      <div className="expense-name-cell">
                        <b>{expense.title}</b>
                        {expense.referenceNumber && (
                          <small>Ref: {expense.referenceNumber}</small>
                        )}
                      </div>
                    </td>

                    <td>
                      <span className="expense-category-tag">
                        {categoryLabel(expense.category)}
                      </span>
                    </td>

                    <td>{formatDate(expense.expenseDate)}</td>

                    <td className="expense-payment">
                      {expense.paymentMethod.replace("_", " ")}
                    </td>

                    <td className="expense-amount">
                      {formatMoney(expense.amountPaise)}
                    </td>

                    {canManage && (
                      <td>
                        <div className="expense-row-actions">
                          <button
                            type="button"
                            aria-label="Edit expense"
                            onClick={() => openEditForm(expense)}
                          >
                            <Pencil size={16} />
                          </button>

                          {canDelete && (
                            <button
                              type="button"
                              aria-label="Delete expense"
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
                <span className="expenses-eyebrow">STORE FINANCES</span>
                <h2 id="expense-modal-title">
                  {editingId ? "Edit expense" : "Add new expense"}
                </h2>
              </div>

              <button
                type="button"
                className="expense-close-btn"
                aria-label="Close"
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
                  <span>Expense title *</span>
                  <input
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    placeholder="e.g. Shop electricity bill"
                    required
                    maxLength={120}
                  />
                </label>

                <label className="expense-field">
                  <span>Category *</span>
                  <select
                    value={category}
                    onChange={(event) =>
                      setCategory(event.target.value as ExpenseCategory)
                    }
                  >
                    {categories.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="expense-field">
                  <span>Amount (₹) *</span>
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
                  <span>Payment method *</span>
                  <select
                    value={paymentMethod}
                    onChange={(event) =>
                      setPaymentMethod(event.target.value as PaymentMethod)
                    }
                  >
                    {paymentMethods.map((method) => (
                      <option key={method} value={method}>
                        {method.replace("_", " ").toUpperCase()}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="expense-field">
                  <span>Expense date *</span>
                  <input
                    type="date"
                    value={expenseDate}
                    onChange={(event) => setExpenseDate(event.target.value)}
                    required
                  />
                </label>

                <label className="expense-field">
                  <span>Reference number</span>
                  <input
                    value={referenceNumber}
                    onChange={(event) =>
                      setReferenceNumber(event.target.value)
                    }
                    placeholder="Optional receipt / bill number"
                    maxLength={80}
                  />
                </label>

                <label className="expense-field full">
                  <span>Description</span>
                  <textarea
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    placeholder="Add additional details..."
                    rows={3}
                    maxLength={500}
                  />
                </label>
              </div>

              {error && <div className="expense-error">{error}</div>}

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
                  Cancel
                </button>

                <button
                  type="submit"
                  className="expense-primary-btn"
                  disabled={saving}
                >
                  {saving
                    ? "Saving..."
                    : editingId
                      ? "Save changes"
                      : "Save expense"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDeleteExpense)}
        title="Delete expense"
        message={
          pendingDeleteExpense
            ? `Delete expense "${pendingDeleteExpense.title}"? This action cannot be undone.`
            : ""
        }
        confirmLabel="Delete expense"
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
