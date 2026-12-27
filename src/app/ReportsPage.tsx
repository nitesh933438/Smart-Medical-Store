import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ChartNoAxesCombined,
  Download,
  IndianRupee,
  ShoppingBag,
  TrendingUp,
  Package,
  CalendarDays,
  Printer,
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
import { getCustomers } from "../database/local/customerService";
import { getSuppliers } from "../database/local/supplierService";
import { getChartOfAccounts } from "../database/local/accountingEngine";
import {
  buildProfitAndLossCsv,
  buildStockValuationCsv,
  buildTrialBalanceCsv,
  getAccountLedgerReport,
  getBalanceSheetReport,
  getBankBookReport,
  getCashBookReport,
  getCashFlowStatementReport,
  getCreditDebitNoteSummaryReport,
  getCustomerOutstandingReport,
  getDailySalesAndPurchaseSummaryReport,
  getExpenseSummaryReport,
  getGeneralLedgerReport,
  getGrossProfitMarginReport,
  getGstAndHsnReport,
  getPayablesAgeingReport,
  getPaymentAndCollectionReport,
  getProfitAndLossReport,
  getReceivablesAgeingReport,
  getStockMovementReport,
  getStockValuationReport,
  getSupplierOutstandingReport,
  getTrialBalanceReport,
  verifyLedgerIntegrity,
  type AccountLedgerReport,
  type AgeingReport,
  type BalanceSheetReport,
  type CashFlowStatementReport,
  type CreditDebitNoteSummaryReport,
  type DailySalesPurchaseSummaryReport,
  type ExpenseSummaryReport,
  type GeneralLedgerReport,
  type GrossProfitMarginReport,
  type LedgerIntegritySummary,
  type PartyOutstandingReport,
  type PaymentAndCollectionReport,
  type ProfitAndLossReport,
  type StockMovementReport,
  type StockValuationReport,
  type TrialBalanceReport,
} from "../database/local/financialReportsService";
import { buildSafeCsv } from "../utils/csv";

import type {
  CustomerRecord,
  ExpenseCategory,
  ExpenseRecord,
  PaymentMethod,
  PurchaseRecord,
  SaleRecord,
  SupplierRecord,
} from "../types/domain";
import type { AccountRecord } from "../types/accountingTypes";
import type { GstSummaryReport } from "../types/complianceTypes";

import "./ReportsPage.css";

type Period = "7" | "30" | "90" | "all";
type ReportsWorkspaceMode = "financial" | "overview";

export type FinancialReportKey =
  | "pnl"
  | "balance_sheet"
  | "trial_balance"
  | "cash_book"
  | "bank_book"
  | "cash_flow"
  | "general_ledger"
  | "account_ledger"
  | "customer_outstanding"
  | "supplier_outstanding"
  | "receivables_ageing"
  | "payables_ageing"
  | "daily_summary"
  | "gross_profit"
  | "expense_summary"
  | "stock_valuation"
  | "stock_movement"
  | "gst_hsn"
  | "credit_debit_notes"
  | "payment_collection";

const FINANCIAL_REPORT_CATALOG: Array<{
  key: FinancialReportKey;
  group: string;
  label: string;
}> = [
  { key: "pnl", group: "Core Statements", label: "1. Profit & Loss" },
  { key: "balance_sheet", group: "Core Statements", label: "2. Balance Sheet" },
  { key: "trial_balance", group: "Core Statements", label: "3. Trial Balance" },
  { key: "cash_flow", group: "Core Statements", label: "6. Cash Flow Statement" },
  { key: "cash_book", group: "Books & Ledgers", label: "4. Cash Book" },
  { key: "bank_book", group: "Books & Ledgers", label: "5. Bank Book" },
  { key: "general_ledger", group: "Books & Ledgers", label: "7. General Ledger" },
  { key: "account_ledger", group: "Books & Ledgers", label: "8. Account Ledger" },
  { key: "customer_outstanding", group: "Parties & Ageing", label: "9. Customer Outstanding" },
  { key: "supplier_outstanding", group: "Parties & Ageing", label: "10. Supplier Outstanding" },
  { key: "receivables_ageing", group: "Parties & Ageing", label: "11. Receivables Ageing" },
  { key: "payables_ageing", group: "Parties & Ageing", label: "12. Payables Ageing" },
  { key: "daily_summary", group: "Operations & Margin", label: "13. Daily Sales & Purchase" },
  { key: "gross_profit", group: "Operations & Margin", label: "14. Gross Profit & Margin" },
  { key: "expense_summary", group: "Operations & Margin", label: "15. Expense Summary" },
  { key: "payment_collection", group: "Operations & Margin", label: "20. Payment & Collection" },
  { key: "stock_valuation", group: "Inventory & Tax", label: "16. Stock Valuation" },
  { key: "stock_movement", group: "Inventory & Tax", label: "17. Stock Movement" },
  { key: "gst_hsn", group: "Inventory & Tax", label: "18. GST & HSN Summary" },
  { key: "credit_debit_notes", group: "Inventory & Tax", label: "19. Credit/Debit Notes" },
];

type LoadedReportPayload =
  | { key: "pnl"; data: ProfitAndLossReport }
  | { key: "balance_sheet"; data: BalanceSheetReport }
  | { key: "trial_balance"; data: TrialBalanceReport }
  | { key: "cash_book"; data: AccountLedgerReport }
  | { key: "bank_book"; data: AccountLedgerReport }
  | { key: "cash_flow"; data: CashFlowStatementReport }
  | { key: "general_ledger"; data: GeneralLedgerReport }
  | { key: "account_ledger"; data: AccountLedgerReport }
  | { key: "customer_outstanding"; data: PartyOutstandingReport }
  | { key: "supplier_outstanding"; data: PartyOutstandingReport }
  | { key: "receivables_ageing"; data: AgeingReport }
  | { key: "payables_ageing"; data: AgeingReport }
  | { key: "daily_summary"; data: DailySalesPurchaseSummaryReport }
  | { key: "gross_profit"; data: GrossProfitMarginReport }
  | { key: "expense_summary"; data: ExpenseSummaryReport }
  | { key: "stock_valuation"; data: StockValuationReport }
  | { key: "stock_movement"; data: StockMovementReport }
  | { key: "gst_hsn"; data: GstSummaryReport }
  | { key: "credit_debit_notes"; data: CreditDebitNoteSummaryReport }
  | { key: "payment_collection"; data: PaymentAndCollectionReport };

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

function downloadCsv(filename: string, csv: string) {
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

export function buildSalesReportCsv(sales: SaleRecord[]): string {
  return buildSafeCsv(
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
    sales.map((sale) => [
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
    { alwaysQuote: true },
  );
}

export function buildPurchasesReportCsv(purchases: PurchaseRecord[]): string {
  return buildSafeCsv(
    [
      "Invoice",
      "Date",
      "Supplier",
      "Total (₹)",
      "Paid (₹)",
      "Due (₹)",
      "Status",
    ],
    purchases.map((purchase) => [
      purchase.invoiceNumber,
      formatDate(purchase.purchaseDate),
      purchase.supplierName,
      (purchase.totalPaise / 100).toFixed(2),
      (purchase.paidPaise / 100).toFixed(2),
      (purchase.duePaise / 100).toFixed(2),
      purchase.status,
    ]),
    { alwaysQuote: true },
  );
}

export function buildExpensesReportCsv(expenses: ExpenseRecord[]): string {
  return buildSafeCsv(
    [
      "Title",
      "Category",
      "Date",
      "Payment Method",
      "Amount (₹)",
      "Reference Number",
      "Description",
    ],
    expenses.map((expense) => [
      expense.title,
      getCategoryLabel(expense.category),
      formatDate(expense.expenseDate),
      expense.paymentMethod,
      (expense.amountPaise / 100).toFixed(2),
      expense.referenceNumber ?? "",
      expense.description ?? "",
    ]),
    { alwaysQuote: true },
  );
}

function getCategoryLabel(category: ExpenseCategory): string {
  return (
    expenseCategories.find((item) => item.value === category)?.label ??
    category
  );
}

function buildFinancialSuiteCsv(payload: LoadedReportPayload): string {
  const rs = (paise: number) => (paise / 100).toFixed(2);
  switch (payload.key) {
    case "pnl":
      return buildProfitAndLossCsv(payload.data);
    case "trial_balance":
      return buildTrialBalanceCsv(payload.data);
    case "stock_valuation":
      return buildStockValuationCsv(payload.data);
    case "balance_sheet":
      return buildSafeCsv(
        ["Section", "Code", "Account", "Balance (₹)"],
        [
          ...payload.data.assets.map((l) => ["Asset", l.code, l.name, rs(l.balancePaise)]),
          ...payload.data.liabilities.map((l) => ["Liability", l.code, l.name, rs(l.balancePaise)]),
          ...payload.data.equity.map((l) => ["Equity", l.code, l.name, rs(l.balancePaise)]),
          ["Equity", "RE", "Current Period Retained Earnings", rs(payload.data.retainedEarningsPaise)],
        ],
      );
    case "cash_book":
    case "bank_book":
    case "account_ledger":
      return buildSafeCsv(
        ["Date", "Voucher", "Source", "Narration", "Debit (₹)", "Credit (₹)", "Running Balance (₹)"],
        payload.data.rows.map((r) => [
          r.entryDate,
          r.entryNumber,
          r.sourceType,
          r.narration,
          rs(r.debitPaise),
          rs(r.creditPaise),
          rs(r.runningBalancePaise),
        ]),
      );
    case "cash_flow":
      return buildSafeCsv(
        ["Category", "Activity", "Inflow (₹)", "Outflow (₹)", "Net (₹)"],
        [...payload.data.operatingLines, ...payload.data.financingLines].map((l) => [
          l.category,
          l.label,
          rs(l.inflowPaise),
          rs(l.outflowPaise),
          rs(l.netPaise),
        ]),
      );
    case "general_ledger":
      return buildSafeCsv(
        ["Date", "Voucher", "Code", "Account", "Narration", "Debit (₹)", "Credit (₹)"],
        payload.data.rows.map((r) => [
          r.entryDate,
          r.entryNumber,
          r.accountCode,
          r.accountName,
          r.narration,
          rs(r.debitPaise),
          rs(r.creditPaise),
        ]),
      );
    case "customer_outstanding":
    case "supplier_outstanding":
      return buildSafeCsv(
        ["Party", "Phone", "Opening Due (₹)", "Invoice Total (₹)", "Returns (₹)", "Invoice Due (₹)", "Advances (₹)", "Net Outstanding (₹)"],
        payload.data.rows.map((r) => [
          r.partyName,
          r.phone,
          rs(r.openingOutstandingPaise),
          rs(r.invoiceTotalPaise),
          rs(r.returnsTotalPaise),
          rs(r.invoiceOutstandingPaise),
          rs(r.unallocatedAdvancePaise),
          rs(r.netOutstandingPaise),
        ]),
      );
    case "receivables_ageing":
    case "payables_ageing":
      return buildSafeCsv(
        ["Invoice", "Date", "Party", "Total (₹)", "Paid (₹)", "Due (₹)", "Age Days", "Bucket"],
        payload.data.rows.map((r) => [
          r.invoiceNumber,
          r.invoiceDate,
          r.partyName,
          rs(r.totalPaise),
          rs(r.paidPaise),
          rs(r.duePaise),
          r.ageDays,
          r.bucket,
        ]),
      );
    case "daily_summary":
      return buildSafeCsv(
        ["Date", "Sales Invoices", "Sales Total (₹)", "Sales Returns (₹)", "Purchases", "Purchases Total (₹)", "Purchase Returns (₹)", "Net (₹)"],
        payload.data.rows.map((r) => [
          r.dateKey,
          r.salesCount,
          rs(r.salesTotalPaise),
          rs(r.salesReturnsPaise),
          r.purchasesCount,
          rs(r.purchasesTotalPaise),
          rs(r.purchaseReturnsPaise),
          rs(r.netSalesMinusPurchasesPaise),
        ]),
      );
    case "gross_profit":
      return buildSafeCsv(
        ["Medicine", "Sold Qty", "Restocked Returns", "Net Qty", "Net Revenue Excl Tax (₹)", "COGS (₹)", "Gross Profit (₹)", "Margin %"],
        payload.data.rows.map((r) => [
          r.medicineName,
          r.quantitySold,
          r.quantityReturnedRestocked,
          r.netQuantity,
          rs(r.netRevenueExclTaxPaise),
          rs(r.netCogsPaise),
          rs(r.grossProfitPaise),
          (r.marginBps / 100).toFixed(2),
        ]),
      );
    case "expense_summary":
      return buildSafeCsv(
        ["Category", "Entries", "Total (₹)"],
        payload.data.byCategory.map((c) => [getCategoryLabel(c.category), c.count, rs(c.totalPaise)]),
      );
    case "stock_movement":
      return buildSafeCsv(
        ["Date", "Medicine", "Batch", "Type", "Qty Change", "Unit Cost (₹)", "Cost Impact (₹)", "Note"],
        payload.data.rows.map((r) => [
          r.dateKey,
          r.medicineName,
          r.batchNumber,
          r.type,
          r.quantityChange,
          rs(r.unitCostPaise),
          rs(r.costValueImpactPaise),
          r.note,
        ]),
      );
    case "gst_hsn":
      return buildSafeCsv(
        ["HSN Code", "Rate %", "Qty", "Taxable (₹)", "CGST (₹)", "SGST (₹)", "IGST (₹)", "Total (₹)"],
        payload.data.bySalesHsn.map((r) => [
          r.hsnCode,
          (r.gstRateBps / 100).toFixed(2),
          r.quantity,
          rs(r.taxableValuePaise),
          rs(r.cgstPaise),
          rs(r.sgstPaise),
          rs(r.igstPaise),
          rs(r.totalPaise),
        ]),
      );
    case "credit_debit_notes":
      return buildSafeCsv(
        ["Note No", "Type", "Date", "Party", "Reference", "Taxable (₹)", "Tax (₹)", "Total (₹)"],
        payload.data.notes.map((n) => [
          n.noteNumber,
          n.noteType,
          n.noteDate,
          n.partyName,
          n.referenceInvoiceNumber ?? n.referenceId,
          rs(n.taxableValuePaise),
          rs(n.totalTaxPaise),
          rs(n.totalPaise),
        ]),
      );
    case "payment_collection":
      return buildSafeCsv(
        ["Date", "Source", "Party", "Reference", "Method", "Inflow (₹)", "Outflow (₹)"],
        payload.data.rows.map((r) => [
          r.dateKey,
          r.source,
          r.partyName,
          r.referenceNumber,
          r.paymentMethod,
          rs(r.inflowPaise),
          rs(r.outflowPaise),
        ]),
      );
  }
}

export default function ReportsPage() {
  const { access } = useStoreAccess();
  const tenantId = access.tenantId;

  const [mode, setMode] = useState<ReportsWorkspaceMode>("financial");
  const [selectedReport, setSelectedReport] = useState<FinancialReportKey>("pnl");
  const [financialYear, setFinancialYear] = useState("");
  const [filterAccountId, setFilterAccountId] = useState("");
  const [filterCustomerId, setFilterCustomerId] = useState("");
  const [filterSupplierId, setFilterSupplierId] = useState("");
  const [filterPaymentMethod, setFilterPaymentMethod] = useState<PaymentMethod | "all">("all");

  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [integrity, setIntegrity] = useState<LedgerIntegritySummary | null>(null);
  const [reportPayload, setReportPayload] = useState<LoadedReportPayload | null>(null);
  const [reportLoading, setReportLoading] = useState(false);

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

      const [
        saleData,
        purchaseData,
        inventoryData,
        expenseData,
        coaRows,
        customerRows,
        supplierRows,
        integritySummary,
      ] = await Promise.all([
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
        getChartOfAccounts(tenantId).catch(() => []),
        canAccessPage(access.role, "Customers")
          ? getCustomers(tenantId).catch(() => [])
          : Promise.resolve([]),
        canAccessPage(access.role, "Suppliers")
          ? getSuppliers(tenantId).catch(() => [])
          : Promise.resolve([]),
        verifyLedgerIntegrity(tenantId).catch(() => null),
      ]);

      setSales(saleData);
      setPurchases(purchaseData);
      setInventory(inventoryData);
      setExpenses(expenseData);
      setAccounts(coaRows);
      setCustomers(customerRows);
      setSuppliers(supplierRows);
      setIntegrity(integritySummary);

      if (coaRows.length > 0 && !filterAccountId) {
        setFilterAccountId(coaRows[0].id);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load reports.",
      );
    } finally {
      setLoading(false);
    }
  }, [tenantId, access.role, filterAccountId]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const loadSelectedFinancialReport = useCallback(async () => {
    if (!tenantId) return;
    if (startDate && endDate && startDate > endDate) return;

    setReportLoading(true);
    try {
      const baseFilter = {
        tenantId,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        financialYear: financialYear || undefined,
        accountId: filterAccountId || undefined,
        customerId: filterCustomerId || undefined,
        supplierId: filterSupplierId || undefined,
        paymentMethod: filterPaymentMethod,
      };

      switch (selectedReport) {
        case "pnl":
          setReportPayload({ key: "pnl", data: await getProfitAndLossReport(baseFilter) });
          break;
        case "balance_sheet":
          setReportPayload({ key: "balance_sheet", data: await getBalanceSheetReport(baseFilter) });
          break;
        case "trial_balance":
          setReportPayload({ key: "trial_balance", data: await getTrialBalanceReport(baseFilter) });
          break;
        case "cash_book":
          setReportPayload({ key: "cash_book", data: await getCashBookReport(baseFilter) });
          break;
        case "bank_book":
          setReportPayload({ key: "bank_book", data: await getBankBookReport(baseFilter) });
          break;
        case "cash_flow":
          setReportPayload({ key: "cash_flow", data: await getCashFlowStatementReport(baseFilter) });
          break;
        case "general_ledger":
          setReportPayload({
            key: "general_ledger",
            data: await getGeneralLedgerReport({
              ...baseFilter,
              accountId: filterAccountId || undefined,
            }),
          });
          break;
        case "account_ledger": {
          const targetAcc = filterAccountId || accounts[0]?.id;
          if (!targetAcc) {
            setReportPayload(null);
            break;
          }
          setReportPayload({
            key: "account_ledger",
            data: await getAccountLedgerReport({ ...baseFilter, accountId: targetAcc }),
          });
          break;
        }
        case "customer_outstanding":
          setReportPayload({
            key: "customer_outstanding",
            data: await getCustomerOutstandingReport(baseFilter),
          });
          break;
        case "supplier_outstanding":
          setReportPayload({
            key: "supplier_outstanding",
            data: await getSupplierOutstandingReport(baseFilter),
          });
          break;
        case "receivables_ageing":
          setReportPayload({
            key: "receivables_ageing",
            data: await getReceivablesAgeingReport(baseFilter),
          });
          break;
        case "payables_ageing":
          setReportPayload({
            key: "payables_ageing",
            data: await getPayablesAgeingReport(baseFilter),
          });
          break;
        case "daily_summary":
          setReportPayload({
            key: "daily_summary",
            data: await getDailySalesAndPurchaseSummaryReport(baseFilter),
          });
          break;
        case "gross_profit":
          setReportPayload({
            key: "gross_profit",
            data: await getGrossProfitMarginReport(baseFilter),
          });
          break;
        case "expense_summary":
          setReportPayload({
            key: "expense_summary",
            data: await getExpenseSummaryReport(baseFilter),
          });
          break;
        case "stock_valuation":
          setReportPayload({
            key: "stock_valuation",
            data: await getStockValuationReport(baseFilter),
          });
          break;
        case "stock_movement":
          setReportPayload({
            key: "stock_movement",
            data: await getStockMovementReport(baseFilter),
          });
          break;
        case "gst_hsn":
          setReportPayload({
            key: "gst_hsn",
            data: await getGstAndHsnReport(baseFilter),
          });
          break;
        case "credit_debit_notes":
          setReportPayload({
            key: "credit_debit_notes",
            data: await getCreditDebitNoteSummaryReport(baseFilter),
          });
          break;
        case "payment_collection":
          setReportPayload({
            key: "payment_collection",
            data: await getPaymentAndCollectionReport(baseFilter),
          });
          break;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load selected financial report.");
    } finally {
      setReportLoading(false);
    }
  }, [
    tenantId,
    selectedReport,
    startDate,
    endDate,
    financialYear,
    filterAccountId,
    filterCustomerId,
    filterSupplierId,
    filterPaymentMethod,
    accounts,
  ]);

  useEffect(() => {
    if (mode === "financial") {
      void loadSelectedFinancialReport();
    }
  }, [mode, loadSelectedFinancialReport]);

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
    downloadCsv(
      "smart-medical-sales-report.csv",
      buildSalesReportCsv(filteredSales),
    );
  };

  const exportPurchases = () => {
    downloadCsv(
      "smart-medical-purchases-report.csv",
      buildPurchasesReportCsv(filteredPurchases),
    );
  };

  const exportExpenses = () => {
    downloadCsv(
      "smart-medical-expenses-report.csv",
      buildExpensesReportCsv(filteredExpenses),
    );
  };

  const clearCustomDates = () => {
    setStartDate("");
    setEndDate("");
    setFinancialYear("");
    setPeriod("30");
  };

  const invalidDateRange =
    Boolean(startDate && endDate && startDate > endDate);

  function renderFinancialReportBody() {
    if (reportLoading) {
      return <div className="reports-loading">Generating report from double-entry ledger...</div>;
    }
    if (!reportPayload) {
      return <div className="reports-empty">Select a report and date period.</div>;
    }

    switch (reportPayload.key) {
      case "pnl": {
        const r = reportPayload.data;
        return (
          <div className="reports-suite-body">
            <div className="reports-suite-metrics">
              <div><span>Net Income</span><strong className="num">{formatMoney(r.netIncomePaise)}</strong></div>
              <div><span>COGS</span><strong className="num">{formatMoney(r.cogsPaise)}</strong></div>
              <div><span>Gross Profit ({(r.grossMarginBps / 100).toFixed(1)}%)</span><strong className="num">{formatMoney(r.grossProfitPaise)}</strong></div>
              <div><span>Net Profit ({(r.netMarginBps / 100).toFixed(1)}%)</span><strong className="num">{formatMoney(r.netProfitPaise)}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>Section</th><th>Code</th><th>Account</th><th className="num">Amount (₹)</th></tr></thead>
              <tbody>
                {r.incomeLines.map((l) => (
                  <tr key={l.accountId}><td>Income</td><td>{l.code}</td><td>{l.name}</td><td className="num">{formatMoney(l.netAmountPaise)}</td></tr>
                ))}
                {r.cogsLines.map((l) => (
                  <tr key={l.accountId}><td>COGS</td><td>{l.code}</td><td>{l.name}</td><td className="num">{formatMoney(l.netAmountPaise)}</td></tr>
                ))}
                {r.expenseLines.map((l) => (
                  <tr key={l.accountId}><td>Expense</td><td>{l.code}</td><td>{l.name}</td><td className="num">{formatMoney(l.netAmountPaise)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      case "balance_sheet": {
        const r = reportPayload.data;
        return (
          <div className="reports-suite-body">
            <div className="reports-suite-metrics">
              <div><span>Total Assets</span><strong className="num">{formatMoney(r.totalAssetsPaise)}</strong></div>
              <div><span>Total Liabilities</span><strong className="num">{formatMoney(r.totalLiabilitiesPaise)}</strong></div>
              <div><span>Total Equity (incl. Retained Earnings)</span><strong className="num">{formatMoney(r.totalEquityPaise)}</strong></div>
              <div><span>Equilibrium Check</span><strong>{r.isBalanced ? "Balanced (Diff ₹0)" : `Variance ${formatMoney(r.differencePaise)}`}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>Side</th><th>Code</th><th>Account</th><th className="num">Balance (₹)</th></tr></thead>
              <tbody>
                {r.assets.map((l) => (
                  <tr key={l.accountId}><td>Asset</td><td>{l.code}</td><td>{l.name}</td><td className="num">{formatMoney(l.balancePaise)}</td></tr>
                ))}
                {r.liabilities.map((l) => (
                  <tr key={l.accountId}><td>Liability</td><td>{l.code}</td><td>{l.name}</td><td className="num">{formatMoney(l.balancePaise)}</td></tr>
                ))}
                {r.equity.map((l) => (
                  <tr key={l.accountId}><td>Equity</td><td>{l.code}</td><td>{l.name}</td><td className="num">{formatMoney(l.balancePaise)}</td></tr>
                ))}
                <tr><td>Equity</td><td>RE</td><td>Retained Earnings (Net Income − Expenses)</td><td className="num">{formatMoney(r.retainedEarningsPaise)}</td></tr>
              </tbody>
            </table>
          </div>
        );
      }

      case "trial_balance": {
        const r = reportPayload.data;
        return (
          <div className="reports-suite-body">
            <div className="reports-suite-metrics">
              <div><span>Opening Dr / Cr</span><strong className="num">{formatMoney(r.totalOpeningDebitPaise)} / {formatMoney(r.totalOpeningCreditPaise)}</strong></div>
              <div><span>Period Dr / Cr</span><strong className="num">{formatMoney(r.totalPeriodDebitPaise)} / {formatMoney(r.totalPeriodCreditPaise)}</strong></div>
              <div><span>Closing Dr / Cr</span><strong className="num">{formatMoney(r.totalClosingDebitPaise)} / {formatMoney(r.totalClosingCreditPaise)}</strong></div>
              <div><span>Status</span><strong>{r.isBalanced ? "Balanced" : "Out of Balance"}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>Code</th><th>Account</th><th className="num">Open Dr</th><th className="num">Open Cr</th><th className="num">Period Dr</th><th className="num">Period Cr</th><th className="num">Close Dr</th><th className="num">Close Cr</th></tr></thead>
              <tbody>
                {r.rows.map((row) => (
                  <tr key={row.accountId}>
                    <td>{row.code}</td><td>{row.name}</td>
                    <td className="num">{formatMoney(row.openingDebitPaise)}</td>
                    <td className="num">{formatMoney(row.openingCreditPaise)}</td>
                    <td className="num">{formatMoney(row.periodDebitPaise)}</td>
                    <td className="num">{formatMoney(row.periodCreditPaise)}</td>
                    <td className="num">{formatMoney(row.closingDebitPaise)}</td>
                    <td className="num">{formatMoney(row.closingCreditPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      case "cash_book":
      case "bank_book":
      case "account_ledger": {
        const r = reportPayload.data;
        return (
          <div className="reports-suite-body">
            <div className="reports-suite-metrics">
              <div><span>Account</span><strong>{r.account.code} · {r.account.name}</strong></div>
              <div><span>Opening Balance</span><strong className="num">{formatMoney(r.openingBalancePaise)}</strong></div>
              <div><span>Period Dr / Cr</span><strong className="num">{formatMoney(r.totalDebitPaise)} / {formatMoney(r.totalCreditPaise)}</strong></div>
              <div><span>Closing Balance</span><strong className="num">{formatMoney(r.closingBalancePaise)}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>Date</th><th>Voucher</th><th>Narration</th><th className="num">Debit</th><th className="num">Credit</th><th className="num">Balance</th></tr></thead>
              <tbody>
                {r.rows.map((row, idx) => (
                  <tr key={`${row.journalEntryId}-${idx}`}>
                    <td>{row.entryDate}</td><td>{row.entryNumber}</td><td>{row.narration}</td>
                    <td className="num">{formatMoney(row.debitPaise)}</td>
                    <td className="num">{formatMoney(row.creditPaise)}</td>
                    <td className="num">{formatMoney(row.runningBalancePaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      case "cash_flow": {
        const r = reportPayload.data;
        return (
          <div className="reports-suite-body">
            <div className="reports-suite-metrics">
              <div><span>Opening Cash & Bank</span><strong className="num">{formatMoney(r.openingCashAndBankPaise)}</strong></div>
              <div><span>Operating Net Flow</span><strong className="num">{formatMoney(r.netOperatingCashFlowPaise)}</strong></div>
              <div><span>Financing Net Flow</span><strong className="num">{formatMoney(r.netFinancingCashFlowPaise)}</strong></div>
              <div><span>Closing Cash & Bank</span><strong className="num">{formatMoney(r.closingCashAndBankPaise)}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>Category</th><th>Activity</th><th className="num">Inflow</th><th className="num">Outflow</th><th className="num">Net</th></tr></thead>
              <tbody>
                {[...r.operatingLines, ...r.financingLines].map((l, idx) => (
                  <tr key={idx}>
                    <td>{l.category}</td><td>{l.label}</td>
                    <td className="num">{formatMoney(l.inflowPaise)}</td>
                    <td className="num">{formatMoney(l.outflowPaise)}</td>
                    <td className="num">{formatMoney(l.netPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      case "general_ledger": {
        const r = reportPayload.data;
        return (
          <div className="reports-suite-body">
            <div className="reports-suite-metrics">
              <div><span>Lines</span><strong>{r.rows.length}</strong></div>
              <div><span>Total Debits</span><strong className="num">{formatMoney(r.totalDebitPaise)}</strong></div>
              <div><span>Total Credits</span><strong className="num">{formatMoney(r.totalCreditPaise)}</strong></div>
              <div><span>Status</span><strong>{r.isBalanced ? "Balanced" : "Filtered"}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>Date</th><th>Voucher</th><th>Account</th><th>Narration</th><th className="num">Debit</th><th className="num">Credit</th></tr></thead>
              <tbody>
                {r.rows.map((row, idx) => (
                  <tr key={`${row.entryId}-${idx}`}>
                    <td>{row.entryDate}</td><td>{row.entryNumber}</td><td>{row.accountCode} · {row.accountName}</td><td>{row.narration}</td>
                    <td className="num">{formatMoney(row.debitPaise)}</td>
                    <td className="num">{formatMoney(row.creditPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      case "customer_outstanding":
      case "supplier_outstanding": {
        const r = reportPayload.data;
        return (
          <div className="reports-suite-body">
            <div className="reports-suite-metrics">
              <div><span>Parties</span><strong>{r.rows.length}</strong></div>
              <div><span>Opening Due</span><strong className="num">{formatMoney(r.totalOpeningOutstandingPaise)}</strong></div>
              <div><span>Invoice Due</span><strong className="num">{formatMoney(r.totalInvoiceOutstandingPaise)}</strong></div>
              <div><span>Net Outstanding</span><strong className="num">{formatMoney(r.totalNetOutstandingPaise)}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>Party</th><th>Phone</th><th className="num">Opening Due</th><th className="num">Invoice Due</th><th className="num">Advances</th><th className="num">Net Outstanding</th></tr></thead>
              <tbody>
                {r.rows.map((row) => (
                  <tr key={row.partyId}>
                    <td>{row.partyName}</td><td>{row.phone}</td>
                    <td className="num">{formatMoney(row.openingOutstandingPaise)}</td>
                    <td className="num">{formatMoney(row.invoiceOutstandingPaise)}</td>
                    <td className="num">{formatMoney(row.unallocatedAdvancePaise)}</td>
                    <td className="num">{formatMoney(row.netOutstandingPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      case "receivables_ageing":
      case "payables_ageing": {
        const r = reportPayload.data;
        return (
          <div className="reports-suite-body">
            <div className="reports-suite-metrics">
              <div><span>0–30 Days</span><strong className="num">{formatMoney(r.bucket0To30Paise)}</strong></div>
              <div><span>31–60 Days</span><strong className="num">{formatMoney(r.bucket31To60Paise)}</strong></div>
              <div><span>61–90 Days</span><strong className="num">{formatMoney(r.bucket61To90Paise)}</strong></div>
              <div><span>90+ Days</span><strong className="num">{formatMoney(r.bucket90PlusPaise)}</strong></div>
              <div><span>Less Advances / Net Due</span><strong className="num">−{formatMoney(r.unallocatedAdvancePaise)} / {formatMoney(r.totalDuePaise)}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>Invoice</th><th>Date</th><th>Party</th><th className="num">Total</th><th className="num">Due</th><th>Age</th><th>Bucket</th></tr></thead>
              <tbody>
                {r.rows.map((row) => (
                  <tr key={row.invoiceId}>
                    <td>{row.invoiceNumber}</td><td>{row.invoiceDate}</td><td>{row.partyName}</td>
                    <td className="num">{formatMoney(row.totalPaise)}</td>
                    <td className="num">{formatMoney(row.duePaise)}</td>
                    <td>{row.ageDays}d</td><td>{row.bucket.replace("_", "-")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      case "daily_summary": {
        const r = reportPayload.data;
        return (
          <div className="reports-suite-body">
            <div className="reports-suite-metrics">
              <div><span>Total Sales</span><strong className="num">{formatMoney(r.totalSalesPaise)}</strong></div>
              <div><span>Sales Returns</span><strong className="num">{formatMoney(r.totalSalesReturnsPaise)}</strong></div>
              <div><span>Total Purchases</span><strong className="num">{formatMoney(r.totalPurchasesPaise)}</strong></div>
              <div><span>Purchase Returns</span><strong className="num">{formatMoney(r.totalPurchaseReturnsPaise)}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>Date</th><th className="num">Sales</th><th className="num">S.Returns</th><th className="num">Purchases</th><th className="num">P.Returns</th><th className="num">Net</th></tr></thead>
              <tbody>
                {r.rows.map((row) => (
                  <tr key={row.dateKey}>
                    <td>{row.dateKey}</td>
                    <td className="num">{formatMoney(row.salesTotalPaise)} ({row.salesCount})</td>
                    <td className="num">{formatMoney(row.salesReturnsPaise)}</td>
                    <td className="num">{formatMoney(row.purchasesTotalPaise)} ({row.purchasesCount})</td>
                    <td className="num">{formatMoney(row.purchaseReturnsPaise)}</td>
                    <td className="num">{formatMoney(row.netSalesMinusPurchasesPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      case "gross_profit": {
        const r = reportPayload.data;
        return (
          <div className="reports-suite-body">
            <div className="reports-suite-metrics">
              <div><span>Net Revenue Excl Tax</span><strong className="num">{formatMoney(r.totalRevenueExclTaxPaise)}</strong></div>
              <div><span>COGS</span><strong className="num">{formatMoney(r.totalCogsPaise)}</strong></div>
              <div><span>Gross Profit</span><strong className="num">{formatMoney(r.totalGrossProfitPaise)}</strong></div>
              <div><span>Overall Margin</span><strong>{(r.overallMarginBps / 100).toFixed(2)}%</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>Medicine</th><th className="num">Net Qty</th><th className="num">Revenue</th><th className="num">COGS</th><th className="num">Gross Profit</th><th className="num">Margin</th></tr></thead>
              <tbody>
                {r.rows.map((row) => (
                  <tr key={row.medicineId}>
                    <td>{row.medicineName}</td>
                    <td className="num">{row.netQuantity}</td>
                    <td className="num">{formatMoney(row.netRevenueExclTaxPaise)}</td>
                    <td className="num">{formatMoney(row.netCogsPaise)}</td>
                    <td className="num">{formatMoney(row.grossProfitPaise)}</td>
                    <td className="num">{(row.marginBps / 100).toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      case "expense_summary": {
        const r = reportPayload.data;
        return (
          <div className="reports-suite-body">
            <div className="reports-suite-metrics">
              <div><span>Expenses Total</span><strong className="num">{formatMoney(r.totalExpensesPaise)}</strong></div>
              <div><span>Ledger Posted Total</span><strong className="num">{formatMoney(r.ledgerExpensesTotalPaise)}</strong></div>
              <div><span>Ledger Variance</span><strong className="num">{formatMoney(r.variancePaise)}</strong></div>
              <div><span>Count</span><strong>{r.expenses.length}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>Category</th><th className="num">Entries</th><th className="num">Total (₹)</th></tr></thead>
              <tbody>
                {r.byCategory.map((c) => (
                  <tr key={c.category}><td>{getCategoryLabel(c.category)}</td><td className="num">{c.count}</td><td className="num">{formatMoney(c.totalPaise)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      case "stock_valuation": {
        const r = reportPayload.data;
        return (
          <div className="reports-suite-body">
            <div className="reports-suite-metrics">
              <div><span>Sellable Stock Cost</span><strong className="num">{formatMoney(r.sellableCostPaise)}</strong></div>
              <div><span>Sellable MRP Value</span><strong className="num">{formatMoney(r.sellableMrpPaise)}</strong></div>
              <div><span>Expired Stock (Excluded)</span><strong className="num">{formatMoney(r.expiredCostPaise)} ({r.expiredUnits}u)</strong></div>
              <div><span>Recalled / Quarantined</span><strong className="num">{formatMoney(r.recalledOrQuarantinedCostPaise)} ({r.recalledOrQuarantinedUnits}u)</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>Medicine</th><th>Batch</th><th>Expiry</th><th className="num">Qty</th><th className="num">Cost Value</th><th className="num">MRP Value</th><th>Status</th></tr></thead>
              <tbody>
                {r.rows.map((row) => (
                  <tr key={row.batchId}>
                    <td>{row.medicineName}</td><td>{row.batchNumber}</td>
                    <td>{String(row.expiryMonth).padStart(2, "0")}/{row.expiryYear}</td>
                    <td className="num">{row.quantity}</td>
                    <td className="num">{formatMoney(row.costValuePaise)}</td>
                    <td className="num">{formatMoney(row.mrpValuePaise)}</td>
                    <td>{row.statusLabel}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      case "stock_movement": {
        const r = reportPayload.data;
        return (
          <div className="reports-suite-body">
            <div className="reports-suite-metrics">
              <div><span>Total Inflow Units</span><strong className="num">{r.totalInUnits}</strong></div>
              <div><span>Total Outflow Units</span><strong className="num">{r.totalOutUnits}</strong></div>
              <div><span>Movement Rows</span><strong>{r.rows.length}</strong></div>
              <div><span>Mismatched Batches</span><strong>{r.mismatchedBatches}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>Date</th><th>Medicine</th><th>Batch</th><th>Type</th><th className="num">Qty Change</th><th className="num">Cost Impact</th><th>Note</th></tr></thead>
              <tbody>
                {r.rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.dateKey}</td><td>{row.medicineName}</td><td>{row.batchNumber}</td><td>{row.type}</td>
                    <td className="num">{row.quantityChange > 0 ? `+${row.quantityChange}` : row.quantityChange}</td>
                    <td className="num">{formatMoney(row.costValueImpactPaise)}</td>
                    <td>{row.note || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      case "gst_hsn": {
        const r = reportPayload.data;
        return (
          <div className="reports-suite-body">
            <div className="reports-suite-metrics">
              <div><span>Output GST</span><strong className="num">{formatMoney(r.outputTaxPaise)}</strong></div>
              <div><span>Input GST</span><strong className="num">{formatMoney(r.inputTaxPaise)}</strong></div>
              <div><span>Net GST Payable</span><strong className="num">{formatMoney(r.netPayableTaxPaise)}</strong></div>
              <div><span>HSN Slabs</span><strong>{r.bySalesHsn.length}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>HSN</th><th>Rate</th><th className="num">Qty</th><th className="num">Taxable</th><th className="num">CGST</th><th className="num">SGST</th><th className="num">IGST</th></tr></thead>
              <tbody>
                {r.bySalesHsn.map((row) => (
                  <tr key={`${row.hsnCode}-${row.gstRateBps}`}>
                    <td>{row.hsnCode}</td><td>{(row.gstRateBps / 100).toFixed(2)}%</td>
                    <td className="num">{row.quantity}</td>
                    <td className="num">{formatMoney(row.taxableValuePaise)}</td>
                    <td className="num">{formatMoney(row.cgstPaise)}</td>
                    <td className="num">{formatMoney(row.sgstPaise)}</td>
                    <td className="num">{formatMoney(row.igstPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      case "credit_debit_notes": {
        const r = reportPayload.data;
        return (
          <div className="reports-suite-body">
            <div className="reports-suite-metrics">
              <div><span>Credit Notes ({r.creditNotesCount})</span><strong className="num">{formatMoney(r.creditTotalPaise)}</strong></div>
              <div><span>Credit GST</span><strong className="num">{formatMoney(r.creditTaxPaise)}</strong></div>
              <div><span>Debit Notes ({r.debitNotesCount})</span><strong className="num">{formatMoney(r.debitTotalPaise)}</strong></div>
              <div><span>Debit GST</span><strong className="num">{formatMoney(r.debitTaxPaise)}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>Note No</th><th>Type</th><th>Date</th><th>Party</th><th className="num">Taxable</th><th className="num">GST</th><th className="num">Total</th></tr></thead>
              <tbody>
                {r.notes.map((n) => (
                  <tr key={n.id}>
                    <td>{n.noteNumber}</td><td>{n.noteType.replace("_", " ")}</td><td>{n.noteDate}</td><td>{n.partyName}</td>
                    <td className="num">{formatMoney(n.taxableValuePaise)}</td>
                    <td className="num">{formatMoney(n.totalTaxPaise)}</td>
                    <td className="num">{formatMoney(n.totalPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      case "payment_collection": {
        const r = reportPayload.data;
        return (
          <div className="reports-suite-body">
            <div className="reports-suite-metrics">
              <div><span>Total Collected</span><strong className="num">{formatMoney(r.totalCollectedPaise)}</strong></div>
              <div><span>Total Disbursed</span><strong className="num">{formatMoney(r.totalDisbursedPaise)}</strong></div>
              <div><span>Net Flow</span><strong className="num">{formatMoney(r.netCollectionPaise)}</strong></div>
              <div><span>Allocation Issues</span><strong>{r.allocationIntegrityIssues}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>Date</th><th>Source</th><th>Party</th><th>Method</th><th className="num">Inflow</th><th className="num">Outflow</th></tr></thead>
              <tbody>
                {r.rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.dateKey}</td><td>{row.source.replace(/_/g, " ")}</td><td>{row.partyName}</td><td>{row.paymentMethod}</td>
                    <td className="num">{formatMoney(row.inflowPaise)}</td>
                    <td className="num">{formatMoney(row.outflowPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
    }
  }

  return (
    <section className="reports-page">
      <div className="reports-heading">
        <div>
          <span className="reports-eyebrow">FINANCIAL & BUSINESS ANALYTICS</span>
          <h1>Reports & Financial Statements</h1>
          <p>20 statutory, accounting, ageing, GST, inventory, and cashflow reports derived in integer paise.</p>
        </div>

        <div className="reports-header-actions">
          <div className="reports-mode-switch" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "financial"}
              className={mode === "financial" ? "active" : ""}
              onClick={() => setMode("financial")}
            >
              Financial Suite (20)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "overview"}
              className={mode === "overview" ? "active" : ""}
              onClick={() => setMode("overview")}
            >
              Operational Overview
            </button>
          </div>

          <button
            type="button"
            className="reports-refresh-btn"
            onClick={() => window.print()}
          >
            <Printer size={16} />
            Print / PDF
          </button>

          <button
            type="button"
            className="reports-refresh-btn"
            onClick={() => void loadReports()}
            disabled={loading}
          >
            <RefreshCw size={16} />
            Refresh
          </button>
        </div>
      </div>

      {integrity && !integrity.isHealthy && (
        <div className="reports-integrity-banner" role="alert">
          <AlertTriangle size={17} />
          <div>
            <strong>Ledger Integrity Notice:</strong>{" "}
            {integrity.warnings[0] || "Review unposted records or ledger balance in Accounting."}
          </div>
        </div>
      )}

      <div className="reports-filter-card">
        <div className="reports-filter-title">
          <CalendarDays size={18} />
          <strong>Report period & filters</strong>
        </div>

        {mode === "overview" ? (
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
        ) : (
          <div className="reports-extra-filters">
            <label>
              Financial Year
              <select
                value={financialYear}
                onChange={(e) => setFinancialYear(e.target.value)}
              >
                <option value="">All / Custom</option>
                <option value="2025-26">FY 2025-26</option>
                <option value="2026-27">FY 2026-27</option>
                <option value="2027-28">FY 2027-28</option>
              </select>
            </label>

            {(selectedReport === "account_ledger" || selectedReport === "general_ledger") && (
              <label>
                Account
                <select
                  value={filterAccountId}
                  onChange={(e) => setFilterAccountId(e.target.value)}
                >
                  {selectedReport === "general_ledger" && <option value="">All accounts</option>}
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.code} · {acc.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {customers.length > 0 && (
              <label>
                Customer
                <select
                  value={filterCustomerId}
                  onChange={(e) => setFilterCustomerId(e.target.value)}
                >
                  <option value="">All customers</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </label>
            )}

            {suppliers.length > 0 && (
              <label>
                Supplier
                <select
                  value={filterSupplierId}
                  onChange={(e) => setFilterSupplierId(e.target.value)}
                >
                  <option value="">All suppliers</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </label>
            )}

            <label>
              Payment Method
              <select
                value={filterPaymentMethod}
                onChange={(e) => setFilterPaymentMethod(e.target.value as PaymentMethod | "all")}
              >
                <option value="all">All methods</option>
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="card">Card</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="credit">Credit</option>
              </select>
            </label>
          </div>
        )}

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

          {(startDate || endDate || financialYear) && (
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

      {mode === "financial" ? (
        <div className="reports-suite-layout">
          <aside className="reports-catalog">
            <h2>All 20 Financial Reports</h2>
            <div className="reports-catalog-list">
              {FINANCIAL_REPORT_CATALOG.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={selectedReport === item.key ? "active" : ""}
                  onClick={() => setSelectedReport(item.key)}
                >
                  <small>{item.group}</small>
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          </aside>

          <article className="reports-panel reports-suite-panel">
            <div className="reports-panel-heading">
              <div>
                <h2>
                  {FINANCIAL_REPORT_CATALOG.find((x) => x.key === selectedReport)?.label}
                </h2>
                <p>
                  {financialYear ? `FY ${financialYear}` : "Filtered period"} · Computed from verified local & ledger data
                </p>
              </div>
              {reportPayload && (
                <button
                  type="button"
                  className="reports-refresh-btn"
                  onClick={() =>
                    downloadCsv(
                      `smart-medical-${selectedReport}.csv`,
                      buildFinancialSuiteCsv(reportPayload),
                    )
                  }
                >
                  <Download size={15} />
                  Export CSV
                </button>
              )}
            </div>
            {renderFinancialReportBody()}
          </article>
        </div>
      ) : loading ? (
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
