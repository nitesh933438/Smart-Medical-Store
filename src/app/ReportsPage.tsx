
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChartNoAxesCombined,
  Download,
  IndianRupee,
  ShoppingBag,
  TrendingUp,
  Package,
  CalendarDays,
  RefreshCw,
  ReceiptText,
  Wallet,
} from "lucide-react";

import { useStoreAccess } from "./AccessGate";
import { canAccessPage } from "./permissions";
import { getSales } from "../database/local/salesService";
import { getPurchases } from "../database/local/purchaseService";
import { getInventorySummary } from "../database/local/inventoryService";
import { getExpenses } from "../database/local/expenseService";

import type {
  SaleRecord,
  PurchaseRecord,
  ExpenseRecord,
  ExpenseCategory,
} from "../types/domain";

import "./ReportsPage.css";

type Period = "7" | "30" | "90" | "all";

const expenseCategories: {
  value: ExpenseCategory;
  label: string;
}[] = [
  { value: "rent", label: "Shop rent" },
  { value: "salary", label: "Staff salary" },
  { value: "electricity", label: "Electricity" },
  { value: "transport", label: "Transport" },
  { value: "maintenance", label: "Maintenance" },
  { value: "office_supplies", label: "Office supplies" },
  { value: "other", label: "Other" },
];

function formatMoney(paise: number): string {
  return (paise / 100).toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  });
}

function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString("en-IN");
}

function escapeCsv(value: unknown): string {
  const text = String(value ?? "");
  return `"${text.replace(/"/g, '""')}"`;
}

function downloadCsv(filename: string, rows: unknown[][]) {
  const csv = rows.map((row) => row.map(escapeCsv).join(",")).join("\n");
  const blob = new Blob(["\uFEFF", csv], {
    type: "text/csv;charset=utf-8;",
  });

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = filename;
  link.click();

  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function getCategoryLabel(category: ExpenseCategory): string {
  return (
    expenseCategories.find((item) => item.value === category)?.label ??
    category
  );
}

export default function ReportsPage() {
  const { access } = useStoreAccess();
  const tenantId = access.tenantId;

  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);

  const [inventory, setInventory] = useState({
    totalBatches: 0,
    totalUnits: 0,
    expiredBatches: 0,
    expiringSoon: 0,
    stockValuePaise: 0,
  });

  const [period, setPeriod] = useState<Period>("30");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadReports = useCallback(async () => {
    if (!tenantId) {
      setSales([]);
      setPurchases([]);
      setExpenses([]);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError("");

      const canViewSales = canAccessPage(access.role, "New Sale");
      const canViewPurchases = canAccessPage(access.role, "Purchases");
      const canViewInventory = canAccessPage(access.role, "Inventory & Batches");
      const canViewExpenses = canAccessPage(access.role, "Expenses");

      const [saleData, purchaseData, inventoryData, expenseData] =
        await Promise.all([
          canViewSales ? getSales(tenantId) : Promise.resolve([]),
          canViewPurchases ? getPurchases(tenantId) : Promise.resolve([]),
          canViewInventory
            ? getInventorySummary(tenantId)
            : Promise.resolve({
                totalBatches: 0,
                totalUnits: 0,
                expiredBatches: 0,
                expiringSoon: 0,
                stockValuePaise: 0,
              }),
          canViewExpenses ? getExpenses(tenantId) : Promise.resolve([]),
        ]);

      setSales(saleData);
      setPurchases(purchaseData);
      setInventory(inventoryData);
      setExpenses(expenseData);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load reports.",
      );
    } finally {
      setLoading(false);
    }
  }, [tenantId, access.role]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const dateRange = useMemo(() => {
    if (startDate || endDate) {
      const start = startDate
        ? new Date(`${startDate}T00:00:00`).getTime()
        : 0;

      const end = endDate
        ? new Date(`${endDate}T23:59:59.999`).getTime()
        : Number.MAX_SAFE_INTEGER;

      return { start, end };
    }

    if (period === "all") {
      return { start: 0, end: Number.MAX_SAFE_INTEGER };
    }

    const days = Number(period);
    const end = Date.now();
    const start = new Date();

    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - (days - 1));

    return { start: start.getTime(), end };
  }, [period, startDate, endDate]);

  const filteredSales = useMemo(
    () =>
      sales.filter(
        (sale) =>
          sale.status === "completed" &&
          sale.saleDate >= dateRange.start &&
          sale.saleDate <= dateRange.end,
      ),
    [sales, dateRange],
  );

  const filteredPurchases = useMemo(
    () =>
      purchases.filter(
        (purchase) =>
          purchase.status === "completed" &&
          purchase.purchaseDate >= dateRange.start &&
          purchase.purchaseDate <= dateRange.end,
      ),
    [purchases, dateRange],
  );

  const filteredExpenses = useMemo(
    () =>
      expenses.filter(
        (expense) =>
          expense.expenseDate >= dateRange.start &&
          expense.expenseDate <= dateRange.end,
      ),
    [expenses, dateRange],
  );

  const summary = useMemo(() => {
    const revenuePaise = filteredSales.reduce(
      (total, sale) => total + sale.totalPaise,
      0,
    );

    const collectedPaise = filteredSales.reduce(
      (total, sale) => total + sale.paidPaise,
      0,
    );

    const salesDuePaise = filteredSales.reduce(
      (total, sale) => total + sale.duePaise,
      0,
    );

    const purchaseValuePaise = filteredPurchases.reduce(
      (total, purchase) => total + purchase.totalPaise,
      0,
    );

    const purchasePaidPaise = filteredPurchases.reduce(
      (total, purchase) => total + purchase.paidPaise,
      0,
    );

    const purchaseDuePaise = filteredPurchases.reduce(
      (total, purchase) => total + purchase.duePaise,
      0,
    );

    const discountPaise = filteredSales.reduce(
      (total, sale) => total + sale.discountPaise,
      0,
    );

    const expenseValuePaise = filteredExpenses.reduce(
      (total, expense) => total + expense.amountPaise,
      0,
    );

    return {
      revenuePaise,
      collectedPaise,
      salesDuePaise,
      purchaseValuePaise,
      purchasePaidPaise,
      purchaseDuePaise,
      discountPaise,
      expenseValuePaise,
      invoiceCount: filteredSales.length,
      purchaseCount: filteredPurchases.length,
      expenseCount: filteredExpenses.length,
      averageSalePaise: filteredSales.length
        ? Math.round(revenuePaise / filteredSales.length)
        : 0,
      salesLessPurchasesAndExpenses:
        revenuePaise - purchaseValuePaise - expenseValuePaise,
    };
  }, [filteredSales, filteredPurchases, filteredExpenses]);

  const topMedicines = useMemo(() => {
    const totals = new Map<
      string,
      { name: string; quantity: number; revenuePaise: number }
    >();

    for (const sale of filteredSales) {
      for (const item of sale.items) {
        const existing = totals.get(item.medicineId);

        if (existing) {
          existing.quantity += item.quantity;
          existing.revenuePaise += item.lineTotalPaise;
        } else {
          totals.set(item.medicineId, {
            name: item.medicineName,
            quantity: item.quantity,
            revenuePaise: item.lineTotalPaise,
          });
        }
      }
    }

    return [...totals.values()]
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 8);
  }, [filteredSales]);

  const paymentBreakdown = useMemo(() => {
    const totals = new Map<string, number>();

    for (const sale of filteredSales) {
      const method = sale.paymentMethod.replace("_", " ");
      totals.set(method, (totals.get(method) ?? 0) + sale.paidPaise);
    }

    return [...totals.entries()].sort((a, b) => b[1] - a[1]);
  }, [filteredSales]);

  const expenseCategoryBreakdown = useMemo(() => {
    const totals = new Map<ExpenseCategory, number>();

    for (const expense of filteredExpenses) {
      totals.set(
        expense.category,
        (totals.get(expense.category) ?? 0) + expense.amountPaise,
      );
    }

    return [...totals.entries()].sort((a, b) => b[1] - a[1]);
  }, [filteredExpenses]);

  const expensePaymentBreakdown = useMemo(() => {
    const totals = new Map<string, number>();

    for (const expense of filteredExpenses) {
      const method = expense.paymentMethod.replace("_", " ");
      totals.set(
        method,
        (totals.get(method) ?? 0) + expense.amountPaise,
      );
    }

    return [...totals.entries()].sort((a, b) => b[1] - a[1]);
  }, [filteredExpenses]);

  const dailySales = useMemo(() => {
    const totals = new Map<number, number>();

    for (const sale of filteredSales) {
      const date = new Date(sale.saleDate);
      date.setHours(0, 0, 0, 0);
      const key = date.getTime();

      totals.set(key, (totals.get(key) ?? 0) + sale.totalPaise);
    }

    return [...totals.entries()]
      .sort((a, b) => b[0] - a[0])
      .slice(0, 10)
      .map(([timestamp, amount]) => [
        new Date(timestamp).toLocaleDateString("en-IN"),
        amount,
      ] as const);
  }, [filteredSales]);

  const exportSales = () => {
    const rows: unknown[][] = [
      [
        "Invoice",
        "Date",
        "Customer",
        "Payment Method",
        "Subtotal (₹)",
        "Discount (₹)",
        "Tax (₹)",
        "Total (₹)",
        "Paid (₹)",
        "Due (₹)",
        "Status",
      ],
      ...filteredSales.map((sale) => [
        sale.invoiceNumber,
        formatDate(sale.saleDate),
        sale.customerName,
        sale.paymentMethod,
        (sale.subtotalPaise / 100).toFixed(2),
        (sale.discountPaise / 100).toFixed(2),
        (sale.taxPaise / 100).toFixed(2),
        (sale.totalPaise / 100).toFixed(2),
        (sale.paidPaise / 100).toFixed(2),
        (sale.duePaise / 100).toFixed(2),
        sale.status,
      ]),
    ];

    downloadCsv("smart-medical-sales-report.csv", rows);
  };

  const exportPurchases = () => {
    const rows: unknown[][] = [
      [
        "Invoice",
        "Date",
        "Supplier",
        "Total (₹)",
        "Paid (₹)",
        "Due (₹)",
        "Status",
      ],
      ...filteredPurchases.map((purchase) => [
        purchase.invoiceNumber,
        formatDate(purchase.purchaseDate),
        purchase.supplierName,
        (purchase.totalPaise / 100).toFixed(2),
        (purchase.paidPaise / 100).toFixed(2),
        (purchase.duePaise / 100).toFixed(2),
        purchase.status,
      ]),
    ];

    downloadCsv("smart-medical-purchases-report.csv", rows);
  };

  const exportExpenses = () => {
    const rows: unknown[][] = [
      [
        "Title",
        "Category",
        "Date",
        "Payment Method",
        "Amount (₹)",
        "Reference Number",
        "Description",
      ],
      ...filteredExpenses.map((expense) => [
        expense.title,
        getCategoryLabel(expense.category),
        formatDate(expense.expenseDate),
        expense.paymentMethod,
        (expense.amountPaise / 100).toFixed(2),
        expense.referenceNumber ?? "",
        expense.description ?? "",
      ]),
    ];

    downloadCsv("smart-medical-expenses-report.csv", rows);
  };

  const clearCustomDates = () => {
    setStartDate("");
    setEndDate("");
    setPeriod("30");
  };

  const invalidDateRange =
    Boolean(startDate && endDate && startDate > endDate);

  return (
    <section className="reports-page">
      <div className="reports-heading">
        <div>
          <span className="reports-eyebrow">BUSINESS ANALYTICS</span>
          <h1>Reports & Analytics</h1>
          <p>Track sales, purchases, expenses, payments and inventory.</p>
        </div>

        <button
          type="button"
          className="reports-refresh-btn"
          onClick={() => void loadReports()}
          disabled={loading}
        >
          <RefreshCw size={17} />
          Refresh
        </button>
      </div>

      <div className="reports-filter-card">
        <div className="reports-filter-title">
          <CalendarDays size={18} />
          <strong>Report period</strong>
        </div>

        <div className="reports-periods">
          {[
            { value: "7", label: "7 Days" },
            { value: "30", label: "30 Days" },
            { value: "90", label: "90 Days" },
            { value: "all", label: "All Time" },
          ].map((option) => (
            <button
              key={option.value}
              type="button"
              className={
                period === option.value && !startDate && !endDate
                  ? "active"
                  : ""
              }
              onClick={() => {
                setPeriod(option.value as Period);
                setStartDate("");
                setEndDate("");
              }}
            >
              {option.label}
            </button>
          ))}
        </div>

        <div className="reports-date-fields">
          <label>
            From
            <input
              type="date"
              value={startDate}
              max={endDate || undefined}
              onChange={(event) => {
                setStartDate(event.target.value);
                setPeriod("all");
              }}
            />
          </label>

          <label>
            To
            <input
              type="date"
              value={endDate}
              min={startDate || undefined}
              onChange={(event) => {
                setEndDate(event.target.value);
                setPeriod("all");
              }}
            />
          </label>

          {(startDate || endDate) && (
            <button
              type="button"
              className="reports-clear-btn"
              onClick={clearCustomDates}
            >
              Clear dates
            </button>
          )}
        </div>
      </div>

      {error && <div className="reports-error">{error}</div>}

      {invalidDateRange && (
        <div className="reports-error">
          Start date cannot be later than end date.
        </div>
      )}

      {loading ? (
        <div className="reports-loading">Loading business reports...</div>
      ) : (
        <>
          <div className="reports-section-heading">
            <div>
              <h2>Sales overview</h2>
              <p>Completed sales within the selected period.</p>
            </div>
          </div>

          <div className="reports-stats">
            <article>
              <div className="reports-stat-icon teal">
                <IndianRupee size={20} />
              </div>
              <span>Total Revenue</span>
              <strong>{formatMoney(summary.revenuePaise)}</strong>
              <small>{summary.invoiceCount} completed invoices</small>
            </article>

            <article>
              <div className="reports-stat-icon blue">
                <TrendingUp size={20} />
              </div>
              <span>Collected Payments</span>
              <strong>{formatMoney(summary.collectedPaise)}</strong>
              <small>Payments received</small>
            </article>

            <article>
              <div className="reports-stat-icon amber">
                <ShoppingBag size={20} />
              </div>
              <span>Customer Outstanding</span>
              <strong>{formatMoney(summary.salesDuePaise)}</strong>
              <small>Pending customer payments</small>
            </article>

            <article>
              <div className="reports-stat-icon purple">
                <ChartNoAxesCombined size={20} />
              </div>
              <span>Average Sale</span>
              <strong>{formatMoney(summary.averageSalePaise)}</strong>
              <small>Average invoice value</small>
            </article>
          </div>

          <div className="reports-section-heading">
            <div>
              <h2>Purchase overview</h2>
              <p>Supplier purchases within the selected period.</p>
            </div>
          </div>

          <div className="reports-stats reports-purchase-stats">
            <article>
              <div className="reports-stat-icon blue">
                <Package size={20} />
              </div>
              <span>Purchase Value</span>
              <strong>{formatMoney(summary.purchaseValuePaise)}</strong>
              <small>{summary.purchaseCount} completed invoices</small>
            </article>

            <article>
              <div className="reports-stat-icon teal">
                <IndianRupee size={20} />
              </div>
              <span>Supplier Payments</span>
              <strong>{formatMoney(summary.purchasePaidPaise)}</strong>
              <small>Payments made</small>
            </article>

            <article>
              <div className="reports-stat-icon amber">
                <ShoppingBag size={20} />
              </div>
              <span>Supplier Outstanding</span>
              <strong>{formatMoney(summary.purchaseDuePaise)}</strong>
              <small>Pending supplier payments</small>
            </article>

            <article>
              <div className="reports-stat-icon purple">
                <TrendingUp size={20} />
              </div>
              <span>Sales Less Purchases</span>
              <strong>
                {formatMoney(
                  summary.revenuePaise - summary.purchaseValuePaise,
                )}
              </strong>
              <small>Before operating expenses</small>
            </article>
          </div>

          <div className="reports-section-heading">
            <div>
              <h2>Expense overview</h2>
              <p>Operating expenses recorded within the selected period.</p>
            </div>
          </div>

          <div className="reports-stats reports-expense-stats">
            <article>
              <div className="reports-stat-icon amber">
                <Wallet size={20} />
              </div>
              <span>Total Expenses</span>
              <strong>{formatMoney(summary.expenseValuePaise)}</strong>
              <small>{summary.expenseCount} recorded expenses</small>
            </article>

            <article>
              <div className="reports-stat-icon blue">
                <ReceiptText size={20} />
              </div>
              <span>Sales Less Purchases & Expenses</span>
              <strong>
                {formatMoney(summary.salesLessPurchasesAndExpenses)}
              </strong>
              <small>Simple operating difference, not net profit</small>
            </article>
          </div>

          <div className="reports-content-grid">
            <article className="reports-panel">
              <div className="reports-panel-heading">
                <div>
                  <h2>Expense by category</h2>
                  <p>Where the store's expenses are going.</p>
                </div>
              </div>

              {expenseCategoryBreakdown.length === 0 ? (
                <div className="reports-empty">
                  No expenses recorded in this period.
                </div>
              ) : (
                <div className="reports-top-list">
                  {expenseCategoryBreakdown.map(([category, amount]) => {
                    const maximum =
                      expenseCategoryBreakdown[0]?.[1] || 1;
                    const percentage = (amount / maximum) * 100;

                    return (
                      <div className="reports-top-item" key={category}>
                        <div className="reports-top-meta">
                          <span>{getCategoryLabel(category)}</span>
                          <strong>{formatMoney(amount)}</strong>
                        </div>

                        <div className="reports-bar-track">
                          <div
                            className="reports-bar-fill"
                            style={{ width: `${percentage}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </article>

            <article className="reports-panel">
              <div className="reports-panel-heading">
                <div>
                  <h2>Expense payment breakdown</h2>
                  <p>Expenses grouped by payment method.</p>
                </div>
              </div>

              {expensePaymentBreakdown.length === 0 ? (
                <div className="reports-empty">
                  No expense payments recorded.
                </div>
              ) : (
                <div className="reports-payment-list">
                  {expensePaymentBreakdown.map(([method, amount]) => (
                    <div className="reports-payment-row" key={method}>
                      <span>{method}</span>
                      <strong>{formatMoney(amount)}</strong>
                    </div>
                  ))}
                </div>
              )}
            </article>
          </div>

          <div className="reports-content-grid">
            <article className="reports-panel">
              <div className="reports-panel-heading">
                <div>
                  <h2>Top-selling medicines</h2>
                  <p>Ranked by units sold.</p>
                </div>
              </div>

              {topMedicines.length === 0 ? (
                <div className="reports-empty">
                  No medicine sales in this period.
                </div>
              ) : (
                <div className="reports-top-list">
                  {topMedicines.map((medicine, index) => {
                    const maximum = topMedicines[0]?.quantity || 1;
                    const percentage = (medicine.quantity / maximum) * 100;

                    return (
                      <div className="reports-top-item" key={medicine.name}>
                        <div className="reports-top-meta">
                          <span>
                            <b>{index + 1}.</b> {medicine.name}
                          </span>
                          <strong>{medicine.quantity} units</strong>
                        </div>

                        <div className="reports-bar-track">
                          <div
                            className="reports-bar-fill"
                            style={{ width: `${percentage}%` }}
                          />
                        </div>

                        <small>{formatMoney(medicine.revenuePaise)}</small>
                      </div>
                    );
                  })}
                </div>
              )}
            </article>

            <article className="reports-panel">
              <div className="reports-panel-heading">
                <div>
                  <h2>Sales payment breakdown</h2>
                  <p>Collected amount by payment method.</p>
                </div>
              </div>

              {paymentBreakdown.length === 0 ? (
                <div className="reports-empty">
                  No payments recorded in this period.
                </div>
              ) : (
                <div className="reports-payment-list">
                  {paymentBreakdown.map(([method, amount]) => (
                    <div className="reports-payment-row" key={method}>
                      <span>{method}</span>
                      <strong>{formatMoney(amount)}</strong>
                    </div>
                  ))}
                </div>
              )}
            </article>
          </div>

          <article className="reports-panel reports-inventory-panel">
            <div className="reports-panel-heading">
              <div>
                <h2>Current inventory snapshot</h2>
                <p>Current stock position, not restricted by report dates.</p>
              </div>
            </div>

            <div className="reports-inventory-grid">
              <div>
                <span>Total Stock Units</span>
                <strong>{inventory.totalUnits.toLocaleString("en-IN")}</strong>
              </div>

              <div>
                <span>Stock Purchase Value</span>
                <strong>{formatMoney(inventory.stockValuePaise)}</strong>
              </div>

              <div>
                <span>Expiring Within 3 Months</span>
                <strong>{inventory.expiringSoon}</strong>
              </div>

              <div>
                <span>Expired Batches</span>
                <strong>{inventory.expiredBatches}</strong>
              </div>
            </div>
          </article>

          <div className="reports-content-grid">
            <article className="reports-panel">
              <div className="reports-panel-heading">
                <div>
                  <h2>Recent daily sales</h2>
                  <p>Latest 10 sales dates in this period.</p>
                </div>
              </div>

              {dailySales.length === 0 ? (
                <div className="reports-empty">
                  No daily sales data available.
                </div>
              ) : (
                <div className="reports-daily-list">
                  {dailySales.map(([date, amount]) => (
                    <div className="reports-daily-row" key={date}>
                      <span>{date}</span>
                      <strong>{formatMoney(amount)}</strong>
                    </div>
                  ))}
                </div>
              )}
            </article>

            <article className="reports-panel">
              <div className="reports-panel-heading">
                <div>
                  <h2>Export reports</h2>
                  <p>Download filtered records as spreadsheet-compatible CSV.</p>
                </div>
              </div>

              <div className="reports-export-actions">
                <button
                  type="button"
                  onClick={exportSales}
                  disabled={filteredSales.length === 0}
                >
                  <Download size={17} />
                  Export Sales CSV
                </button>

                <button
                  type="button"
                  onClick={exportPurchases}
                  disabled={filteredPurchases.length === 0}
                >
                  <Download size={17} />
                  Export Purchases CSV
                </button>

                <button
                  type="button"
                  onClick={exportExpenses}
                  disabled={filteredExpenses.length === 0}
                >
                  <Download size={17} />
                  Export Expenses CSV
                </button>
              </div>

              <p className="reports-export-note">
                CSV files can be opened in Excel, LibreOffice or Google Sheets.
              </p>
            </article>
          </div>
        </>
      )}
    </section>
  );
}
