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

import { useStoreAccess } from "./storeAccessContext";
import { canAccessPage } from "./permissions";
import {
  buildExpensesReportCsv,
  buildPurchasesReportCsv,
  buildSalesReportCsv,
  getCategoryLabel,
} from "./reportsCsv";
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
import {
  getIstDayBoundsMs,
  istDateKeyToBoundsMs,
} from "../utils/format";
import { buildSafeCsv } from "../utils/csv";
import { REPORTS_DICT } from "../utils/i18nFinanceReports";
import { useModuleT } from "../utils/useAppLang";
import { logAndLocalizeError } from "../utils/errorLocalization";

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
  groupKey: keyof typeof REPORTS_DICT;
  labelKey: keyof typeof REPORTS_DICT;
}> = [
  { key: "pnl", groupKey: "grpCoreStatements", labelKey: "rep_pnl" },
  { key: "balance_sheet", groupKey: "grpCoreStatements", labelKey: "rep_balance_sheet" },
  { key: "trial_balance", groupKey: "grpCoreStatements", labelKey: "rep_trial_balance" },
  { key: "cash_flow", groupKey: "grpCoreStatements", labelKey: "rep_cash_flow" },
  { key: "cash_book", groupKey: "grpBooksLedgers", labelKey: "rep_cash_book" },
  { key: "bank_book", groupKey: "grpBooksLedgers", labelKey: "rep_bank_book" },
  { key: "general_ledger", groupKey: "grpBooksLedgers", labelKey: "rep_general_ledger" },
  { key: "account_ledger", groupKey: "grpBooksLedgers", labelKey: "rep_account_ledger" },
  { key: "customer_outstanding", groupKey: "grpPartiesAgeing", labelKey: "rep_customer_outstanding" },
  { key: "supplier_outstanding", groupKey: "grpPartiesAgeing", labelKey: "rep_supplier_outstanding" },
  { key: "receivables_ageing", groupKey: "grpPartiesAgeing", labelKey: "rep_receivables_ageing" },
  { key: "payables_ageing", groupKey: "grpPartiesAgeing", labelKey: "rep_payables_ageing" },
  { key: "daily_summary", groupKey: "grpOpsMargin", labelKey: "rep_daily_summary" },
  { key: "gross_profit", groupKey: "grpOpsMargin", labelKey: "rep_gross_profit" },
  { key: "expense_summary", groupKey: "grpOpsMargin", labelKey: "rep_expense_summary" },
  { key: "payment_collection", groupKey: "grpOpsMargin", labelKey: "rep_payment_collection" },
  { key: "stock_valuation", groupKey: "grpInventoryTax", labelKey: "rep_stock_valuation" },
  { key: "stock_movement", groupKey: "grpInventoryTax", labelKey: "rep_stock_movement" },
  { key: "gst_hsn", groupKey: "grpInventoryTax", labelKey: "rep_gst_hsn" },
  { key: "credit_debit_notes", groupKey: "grpInventoryTax", labelKey: "rep_credit_debit_notes" },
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
  labelKey: keyof typeof REPORTS_DICT;
}[] = [
  { value: "rent", label: "Shop rent", labelKey: "expRent" },
  { value: "salary", label: "Staff salary", labelKey: "expSalary" },
  { value: "electricity", label: "Electricity", labelKey: "expElectricity" },
  { value: "transport", label: "Transport", labelKey: "expTransport" },
  { value: "maintenance", label: "Maintenance", labelKey: "expMaintenance" },
  { value: "office_supplies", label: "Office supplies", labelKey: "expOfficeSupplies" },
  { value: "other", label: "Other", labelKey: "expOther" },
];

function formatMoney(paise: number, locale = "en-IN"): string {
  return (paise / 100).toLocaleString(locale, {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  });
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
  const { lang, tx } = useModuleT(REPORTS_DICT);
  const locale = lang === "hi" ? "hi-IN" : "en-IN";
  const fmtMoney = (paise: number) => formatMoney(paise, locale);
  const getLocalizedCategoryLabel = (category: ExpenseCategory): string => {
    const found = expenseCategories.find((item) => item.value === category);
    return found ? tx(found.labelKey) : category;
  };
  const paymentMethodLabel = (method: string): string => {
    const norm = method.toLowerCase().replace(/\s+/g, "_");
    switch (norm) {
      case "cash":
        return tx("methodCash");
      case "upi":
        return tx("methodUpi");
      case "card":
        return tx("methodCard");
      case "bank_transfer":
        return tx("methodBankTransfer");
      case "credit":
        return tx("methodCredit");
      default:
        return method;
    }
  };
  const ageingBucketLabel = (bucket: string): string => {
    switch (bucket) {
      case "0_30":
        return tx("mBucket0To30");
      case "31_60":
        return tx("mBucket31To60");
      case "61_90":
        return tx("mBucket61To90");
      case "90_plus":
        return tx("mBucket90Plus");
      default:
        return bucket.replace("_", "-");
    }
  };
  const stockValuationStatusLabel = (
    classification: "sellable" | "expired" | "quarantined_or_recalled",
    statusLabel: string,
  ): string => {
    if (classification === "expired") return tx("stockStatusExpired");
    if (classification === "quarantined_or_recalled") {
      return statusLabel.toLowerCase().includes("recalled")
        ? tx("stockStatusRecalled")
        : tx("stockStatusQuarantined");
    }
    return tx("stockStatusSellable");
  };
  const stockMovementTypeLabel = (type: string): string => {
    switch (type) {
      case "purchase":
        return tx("movPurchase");
      case "sale":
        return tx("movSale");
      case "return":
        return tx("movReturn");
      case "adjustment":
        return tx("movAdjustment");
      case "damage":
        return tx("movDamage");
      default:
        return type;
    }
  };
  const paymentSourceLabel = (source: string): string => {
    switch (source) {
      case "sale_counter":
        return tx("srcSaleCounter");
      case "customer_receipt":
        return tx("srcCustomerReceipt");
      case "supplier_payment":
        return tx("srcSupplierPayment");
      case "purchase_direct":
        return tx("srcPurchaseDirect");
      case "refund_or_reversal":
        return tx("srcRefundReversal");
      default:
        return source.replace(/_/g, " ");
    }
  };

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
  const [nowAnchorMs, setNowAnchorMs] = useState<number>(() => Date.now());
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
      setNowAnchorMs(Date.now());

      if (coaRows.length > 0 && !filterAccountId) {
        setFilterAccountId(coaRows[0].id);
      }
    } catch (err) {
      setError(
        logAndLocalizeError("ReportsPage.loadReports", err, lang, tx("errLoadReports")),
      );
    } finally {
      setLoading(false);
    }
  }, [tenantId, access.role, filterAccountId, lang, tx]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        void loadReports();
      }
    });
    return () => {
      cancelled = true;
    };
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
      setError(logAndLocalizeError("ReportsPage.loadSelected", err, lang, tx("errLoadSelected")));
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
    lang,
    tx,
  ]);

  useEffect(() => {
    if (mode !== "financial") return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        void loadSelectedFinancialReport();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [mode, loadSelectedFinancialReport]);

  const dateRange = useMemo(() => {
    if (startDate || endDate) {
      const startBounds = startDate ? istDateKeyToBoundsMs(startDate) : null;
      const endBounds = endDate ? istDateKeyToBoundsMs(endDate) : null;
      const start = startBounds ? startBounds.startMs : 0;
      const end = endBounds ? endBounds.inclusiveEndMs : Number.MAX_SAFE_INTEGER;

      return { start, end };
    }

    if (period === "all") {
      return { start: 0, end: Number.MAX_SAFE_INTEGER };
    }

    const days = Number(period);
    const end = nowAnchorMs;
    const todayIst = getIstDayBoundsMs(nowAnchorMs);
    const start = todayIst.startMs - (days - 1) * 86_400_000;

    return { start, end };
  }, [period, startDate, endDate, nowAnchorMs]);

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
      const method = sale.paymentMethod;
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
      const method = expense.paymentMethod;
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
      const key = getIstDayBoundsMs(sale.saleDate).startMs;

      totals.set(key, (totals.get(key) ?? 0) + sale.totalPaise);
    }

    return [...totals.entries()]
      .sort((a, b) => b[0] - a[0])
      .slice(0, 10)
      .map(([timestamp, amount]) => [
        new Date(timestamp).toLocaleDateString(locale, {
          timeZone: "Asia/Kolkata",
        }),
        amount,
      ] as const);
  }, [filteredSales, locale]);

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
      return <div className="reports-loading">{tx("loadingGenerating")}</div>;
    }
    if (!reportPayload) {
      return <div className="reports-empty">{tx("emptySelectReport")}</div>;
    }

    switch (reportPayload.key) {
      case "pnl": {
        const r = reportPayload.data;
        return (
          <div className="reports-suite-body">
            <div className="reports-suite-metrics">
              <div><span>{tx("mNetIncome")}</span><strong className="num">{fmtMoney(r.netIncomePaise)}</strong></div>
              <div><span>{tx("colCogs")}</span><strong className="num">{fmtMoney(r.cogsPaise)}</strong></div>
              <div><span>{tx("mGrossProfitPct", { pct: (r.grossMarginBps / 100).toFixed(1) })}</span><strong className="num">{fmtMoney(r.grossProfitPaise)}</strong></div>
              <div><span>{tx("mNetProfitPct", { pct: (r.netMarginBps / 100).toFixed(1) })}</span><strong className="num">{fmtMoney(r.netProfitPaise)}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>{tx("colSection")}</th><th>{tx("colCode")}</th><th>{tx("colAccount")}</th><th className="num">{tx("colAmountInr")}</th></tr></thead>
              <tbody>
                {r.incomeLines.map((l) => (
                  <tr key={l.accountId}><td>{tx("secIncome")}</td><td>{l.code}</td><td>{l.name}</td><td className="num">{fmtMoney(l.netAmountPaise)}</td></tr>
                ))}
                {r.cogsLines.map((l) => (
                  <tr key={l.accountId}><td>{tx("colCogs")}</td><td>{l.code}</td><td>{l.name}</td><td className="num">{fmtMoney(l.netAmountPaise)}</td></tr>
                ))}
                {r.expenseLines.map((l) => (
                  <tr key={l.accountId}><td>{tx("secExpense")}</td><td>{l.code}</td><td>{l.name}</td><td className="num">{fmtMoney(l.netAmountPaise)}</td></tr>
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
              <div><span>{tx("mTotalAssets")}</span><strong className="num">{fmtMoney(r.totalAssetsPaise)}</strong></div>
              <div><span>{tx("mTotalLiabilities")}</span><strong className="num">{fmtMoney(r.totalLiabilitiesPaise)}</strong></div>
              <div><span>{tx("mTotalEquity")}</span><strong className="num">{fmtMoney(r.totalEquityPaise)}</strong></div>
              <div><span>{tx("mEquilibriumCheck")}</span><strong>{r.isBalanced ? tx("mBalancedZero") : tx("mVariance", { amount: fmtMoney(r.differencePaise) })}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>{tx("colSide")}</th><th>{tx("colCode")}</th><th>{tx("colAccount")}</th><th className="num">{tx("colBalanceInr")}</th></tr></thead>
              <tbody>
                {r.assets.map((l) => (
                  <tr key={l.accountId}><td>{tx("secAsset")}</td><td>{l.code}</td><td>{l.name}</td><td className="num">{fmtMoney(l.balancePaise)}</td></tr>
                ))}
                {r.liabilities.map((l) => (
                  <tr key={l.accountId}><td>{tx("secLiability")}</td><td>{l.code}</td><td>{l.name}</td><td className="num">{fmtMoney(l.balancePaise)}</td></tr>
                ))}
                {r.equity.map((l) => (
                  <tr key={l.accountId}><td>{tx("secEquity")}</td><td>{l.code}</td><td>{l.name}</td><td className="num">{fmtMoney(l.balancePaise)}</td></tr>
                ))}
                <tr><td>{tx("secEquity")}</td><td>RE</td><td>{tx("retainedEarningsRow")}</td><td className="num">{fmtMoney(r.retainedEarningsPaise)}</td></tr>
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
              <div><span>{tx("mOpeningDrCr")}</span><strong className="num">{fmtMoney(r.totalOpeningDebitPaise)} / {fmtMoney(r.totalOpeningCreditPaise)}</strong></div>
              <div><span>{tx("mPeriodDrCr")}</span><strong className="num">{fmtMoney(r.totalPeriodDebitPaise)} / {fmtMoney(r.totalPeriodCreditPaise)}</strong></div>
              <div><span>{tx("mClosingDrCr")}</span><strong className="num">{fmtMoney(r.totalClosingDebitPaise)} / {fmtMoney(r.totalClosingCreditPaise)}</strong></div>
              <div><span>{tx("colStatus")}</span><strong>{r.isBalanced ? tx("mBalanced") : tx("mOutOfBalance")}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>{tx("colCode")}</th><th>{tx("colAccount")}</th><th className="num">{tx("colOpenDr")}</th><th className="num">{tx("colOpenCr")}</th><th className="num">{tx("colPeriodDr")}</th><th className="num">{tx("colPeriodCr")}</th><th className="num">{tx("colCloseDr")}</th><th className="num">{tx("colCloseCr")}</th></tr></thead>
              <tbody>
                {r.rows.map((row) => (
                  <tr key={row.accountId}>
                    <td>{row.code}</td><td>{row.name}</td>
                    <td className="num">{fmtMoney(row.openingDebitPaise)}</td>
                    <td className="num">{fmtMoney(row.openingCreditPaise)}</td>
                    <td className="num">{fmtMoney(row.periodDebitPaise)}</td>
                    <td className="num">{fmtMoney(row.periodCreditPaise)}</td>
                    <td className="num">{fmtMoney(row.closingDebitPaise)}</td>
                    <td className="num">{fmtMoney(row.closingCreditPaise)}</td>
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
              <div><span>{tx("colAccount")}</span><strong>{r.account.code} · {r.account.name}</strong></div>
              <div><span>{tx("mOpeningBalance")}</span><strong className="num">{fmtMoney(r.openingBalancePaise)}</strong></div>
              <div><span>{tx("mPeriodDrCr")}</span><strong className="num">{fmtMoney(r.totalDebitPaise)} / {fmtMoney(r.totalCreditPaise)}</strong></div>
              <div><span>{tx("mClosingBalance")}</span><strong className="num">{fmtMoney(r.closingBalancePaise)}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>{tx("colDate")}</th><th>{tx("colVoucher")}</th><th>{tx("colNarration")}</th><th className="num">{tx("colDebit")}</th><th className="num">{tx("colCredit")}</th><th className="num">{tx("colBalance")}</th></tr></thead>
              <tbody>
                {r.rows.map((row, idx) => (
                  <tr key={`${row.journalEntryId}-${idx}`}>
                    <td>{row.entryDate}</td><td>{row.entryNumber}</td><td>{row.narration}</td>
                    <td className="num">{fmtMoney(row.debitPaise)}</td>
                    <td className="num">{fmtMoney(row.creditPaise)}</td>
                    <td className="num">{fmtMoney(row.runningBalancePaise)}</td>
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
              <div><span>{tx("mOpeningCashBank")}</span><strong className="num">{fmtMoney(r.openingCashAndBankPaise)}</strong></div>
              <div><span>{tx("mOperatingNetFlow")}</span><strong className="num">{fmtMoney(r.netOperatingCashFlowPaise)}</strong></div>
              <div><span>{tx("mFinancingNetFlow")}</span><strong className="num">{fmtMoney(r.netFinancingCashFlowPaise)}</strong></div>
              <div><span>{tx("mClosingCashBank")}</span><strong className="num">{fmtMoney(r.closingCashAndBankPaise)}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>{tx("colCategory")}</th><th>{tx("colActivity")}</th><th className="num">{tx("colInflow")}</th><th className="num">{tx("colOutflow")}</th><th className="num">{tx("colNet")}</th></tr></thead>
              <tbody>
                {[...r.operatingLines, ...r.financingLines].map((l, idx) => (
                  <tr key={idx}>
                    <td>{l.category === "operating" ? tx("flowOperating") : tx("flowFinancing")}</td><td>{l.label}</td>
                    <td className="num">{fmtMoney(l.inflowPaise)}</td>
                    <td className="num">{fmtMoney(l.outflowPaise)}</td>
                    <td className="num">{fmtMoney(l.netPaise)}</td>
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
              <div><span>{tx("mLines")}</span><strong>{r.rows.length}</strong></div>
              <div><span>{tx("mTotalDebits")}</span><strong className="num">{fmtMoney(r.totalDebitPaise)}</strong></div>
              <div><span>{tx("mTotalCredits")}</span><strong className="num">{fmtMoney(r.totalCreditPaise)}</strong></div>
              <div><span>{tx("colStatus")}</span><strong>{r.isBalanced ? tx("mBalanced") : tx("mFiltered")}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>{tx("colDate")}</th><th>{tx("colVoucher")}</th><th>{tx("colAccount")}</th><th>{tx("colNarration")}</th><th className="num">{tx("colDebit")}</th><th className="num">{tx("colCredit")}</th></tr></thead>
              <tbody>
                {r.rows.map((row, idx) => (
                  <tr key={`${row.entryId}-${idx}`}>
                    <td>{row.entryDate}</td><td>{row.entryNumber}</td><td>{row.accountCode} · {row.accountName}</td><td>{row.narration}</td>
                    <td className="num">{fmtMoney(row.debitPaise)}</td>
                    <td className="num">{fmtMoney(row.creditPaise)}</td>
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
              <div><span>{tx("mParties")}</span><strong>{r.rows.length}</strong></div>
              <div><span>{tx("colOpeningDue")}</span><strong className="num">{fmtMoney(r.totalOpeningOutstandingPaise)}</strong></div>
              <div><span>{tx("colInvoiceDue")}</span><strong className="num">{fmtMoney(r.totalInvoiceOutstandingPaise)}</strong></div>
              <div><span>{tx("colNetOutstanding")}</span><strong className="num">{fmtMoney(r.totalNetOutstandingPaise)}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>{tx("colParty")}</th><th>{tx("colPhone")}</th><th className="num">{tx("colOpeningDue")}</th><th className="num">{tx("colInvoiceDue")}</th><th className="num">{tx("colAdvances")}</th><th className="num">{tx("colNetOutstanding")}</th></tr></thead>
              <tbody>
                {r.rows.map((row) => (
                  <tr key={row.partyId}>
                    <td>{row.partyName}</td><td>{row.phone}</td>
                    <td className="num">{fmtMoney(row.openingOutstandingPaise)}</td>
                    <td className="num">{fmtMoney(row.invoiceOutstandingPaise)}</td>
                    <td className="num">{fmtMoney(row.unallocatedAdvancePaise)}</td>
                    <td className="num">{fmtMoney(row.netOutstandingPaise)}</td>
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
              <div><span>{tx("mBucket0To30")}</span><strong className="num">{fmtMoney(r.bucket0To30Paise)}</strong></div>
              <div><span>{tx("mBucket31To60")}</span><strong className="num">{fmtMoney(r.bucket31To60Paise)}</strong></div>
              <div><span>{tx("mBucket61To90")}</span><strong className="num">{fmtMoney(r.bucket61To90Paise)}</strong></div>
              <div><span>{tx("mBucket90Plus")}</span><strong className="num">{fmtMoney(r.bucket90PlusPaise)}</strong></div>
              <div><span>{tx("mLessAdvancesNetDue")}</span><strong className="num">−{fmtMoney(r.unallocatedAdvancePaise)} / {fmtMoney(r.totalDuePaise)}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>{tx("colInvoice")}</th><th>{tx("colDate")}</th><th>{tx("colParty")}</th><th className="num">{tx("colTotal")}</th><th className="num">{tx("colDue")}</th><th>{tx("colAge")}</th><th>{tx("colBucket")}</th></tr></thead>
              <tbody>
                {r.rows.map((row) => (
                  <tr key={row.invoiceId}>
                    <td>{row.invoiceNumber}</td><td>{row.invoiceDate}</td><td>{row.partyName}</td>
                    <td className="num">{fmtMoney(row.totalPaise)}</td>
                    <td className="num">{fmtMoney(row.duePaise)}</td>
                    <td>{tx("ageDaysShort", { days: row.ageDays })}</td><td>{ageingBucketLabel(row.bucket)}</td>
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
              <div><span>{tx("mTotalSales")}</span><strong className="num">{fmtMoney(r.totalSalesPaise)}</strong></div>
              <div><span>{tx("mSalesReturns")}</span><strong className="num">{fmtMoney(r.totalSalesReturnsPaise)}</strong></div>
              <div><span>{tx("mTotalPurchases")}</span><strong className="num">{fmtMoney(r.totalPurchasesPaise)}</strong></div>
              <div><span>{tx("mPurchaseReturns")}</span><strong className="num">{fmtMoney(r.totalPurchaseReturnsPaise)}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>{tx("colDate")}</th><th className="num">{tx("colSales")}</th><th className="num">{tx("colSReturns")}</th><th className="num">{tx("colPurchases")}</th><th className="num">{tx("colPReturns")}</th><th className="num">{tx("colNet")}</th></tr></thead>
              <tbody>
                {r.rows.map((row) => (
                  <tr key={row.dateKey}>
                    <td>{row.dateKey}</td>
                    <td className="num">{fmtMoney(row.salesTotalPaise)} ({row.salesCount})</td>
                    <td className="num">{fmtMoney(row.salesReturnsPaise)}</td>
                    <td className="num">{fmtMoney(row.purchasesTotalPaise)} ({row.purchasesCount})</td>
                    <td className="num">{fmtMoney(row.purchaseReturnsPaise)}</td>
                    <td className="num">{fmtMoney(row.netSalesMinusPurchasesPaise)}</td>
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
              <div><span>{tx("mNetRevenueExclTax")}</span><strong className="num">{fmtMoney(r.totalRevenueExclTaxPaise)}</strong></div>
              <div><span>{tx("colCogs")}</span><strong className="num">{fmtMoney(r.totalCogsPaise)}</strong></div>
              <div><span>{tx("colGrossProfit")}</span><strong className="num">{fmtMoney(r.totalGrossProfitPaise)}</strong></div>
              <div><span>{tx("mOverallMargin")}</span><strong>{(r.overallMarginBps / 100).toFixed(2)}%</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>{tx("colMedicine")}</th><th className="num">{tx("colNetQty")}</th><th className="num">{tx("colRevenue")}</th><th className="num">{tx("colCogs")}</th><th className="num">{tx("colGrossProfit")}</th><th className="num">{tx("colMargin")}</th></tr></thead>
              <tbody>
                {r.rows.map((row) => (
                  <tr key={row.medicineId}>
                    <td>{row.medicineName}</td>
                    <td className="num">{row.netQuantity}</td>
                    <td className="num">{fmtMoney(row.netRevenueExclTaxPaise)}</td>
                    <td className="num">{fmtMoney(row.netCogsPaise)}</td>
                    <td className="num">{fmtMoney(row.grossProfitPaise)}</td>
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
              <div><span>{tx("mExpensesTotal")}</span><strong className="num">{fmtMoney(r.totalExpensesPaise)}</strong></div>
              <div><span>{tx("mLedgerPostedTotal")}</span><strong className="num">{fmtMoney(r.ledgerExpensesTotalPaise)}</strong></div>
              <div><span>{tx("mLedgerVariance")}</span><strong className="num">{fmtMoney(r.variancePaise)}</strong></div>
              <div><span>{tx("mCount")}</span><strong>{r.expenses.length}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>{tx("colCategory")}</th><th className="num">{tx("colEntries")}</th><th className="num">{tx("colTotalInr")}</th></tr></thead>
              <tbody>
                {r.byCategory.map((c) => (
                  <tr key={c.category}><td>{getLocalizedCategoryLabel(c.category)}</td><td className="num">{c.count}</td><td className="num">{fmtMoney(c.totalPaise)}</td></tr>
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
              <div><span>{tx("mSellableStockCost")}</span><strong className="num">{fmtMoney(r.sellableCostPaise)}</strong></div>
              <div><span>{tx("mSellableMrpValue")}</span><strong className="num">{fmtMoney(r.sellableMrpPaise)}</strong></div>
              <div><span>{tx("mExpiredStockExcl")}</span><strong className="num">{fmtMoney(r.expiredCostPaise)} ({r.expiredUnits}u)</strong></div>
              <div><span>{tx("mRecalledQuarantined")}</span><strong className="num">{fmtMoney(r.recalledOrQuarantinedCostPaise)} ({r.recalledOrQuarantinedUnits}u)</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>{tx("colMedicine")}</th><th>{tx("colBatch")}</th><th>{tx("colExpiry")}</th><th className="num">{tx("colQty")}</th><th className="num">{tx("colCostValue")}</th><th className="num">{tx("colMrpValue")}</th><th>{tx("colStatus")}</th></tr></thead>
              <tbody>
                {r.rows.map((row) => (
                  <tr key={row.batchId}>
                    <td>{row.medicineName}</td><td>{row.batchNumber}</td>
                    <td>{String(row.expiryMonth).padStart(2, "0")}/{row.expiryYear}</td>
                    <td className="num">{row.quantity}</td>
                    <td className="num">{fmtMoney(row.costValuePaise)}</td>
                    <td className="num">{fmtMoney(row.mrpValuePaise)}</td>
                    <td>{stockValuationStatusLabel(row.classification, row.statusLabel)}</td>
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
              <div><span>{tx("mTotalInflowUnits")}</span><strong className="num">{r.totalInUnits}</strong></div>
              <div><span>{tx("mTotalOutflowUnits")}</span><strong className="num">{r.totalOutUnits}</strong></div>
              <div><span>{tx("mMovementRows")}</span><strong>{r.rows.length}</strong></div>
              <div><span>{tx("mMismatchedBatches")}</span><strong>{r.mismatchedBatches}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>{tx("colDate")}</th><th>{tx("colMedicine")}</th><th>{tx("colBatch")}</th><th>{tx("colType")}</th><th className="num">{tx("colQtyChange")}</th><th className="num">{tx("colCostImpact")}</th><th>{tx("colNote")}</th></tr></thead>
              <tbody>
                {r.rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.dateKey}</td><td>{row.medicineName}</td><td>{row.batchNumber}</td><td>{stockMovementTypeLabel(row.type)}</td>
                    <td className="num">{row.quantityChange > 0 ? `+${row.quantityChange}` : row.quantityChange}</td>
                    <td className="num">{fmtMoney(row.costValueImpactPaise)}</td>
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
              <div><span>{tx("mOutputGst")}</span><strong className="num">{fmtMoney(r.outputTaxPaise)}</strong></div>
              <div><span>{tx("mInputGst")}</span><strong className="num">{fmtMoney(r.inputTaxPaise)}</strong></div>
              <div><span>{tx("mNetGstPayable")}</span><strong className="num">{fmtMoney(r.netPayableTaxPaise)}</strong></div>
              <div><span>{tx("mHsnSlabs")}</span><strong>{r.bySalesHsn.length}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>{tx("colHsn")}</th><th>{tx("colRate")}</th><th className="num">{tx("colQty")}</th><th className="num">{tx("colTaxable")}</th><th className="num">{tx("colCgst")}</th><th className="num">{tx("colSgst")}</th><th className="num">{tx("colIgst")}</th></tr></thead>
              <tbody>
                {r.bySalesHsn.map((row) => (
                  <tr key={`${row.hsnCode}-${row.gstRateBps}`}>
                    <td>{row.hsnCode}</td><td>{(row.gstRateBps / 100).toFixed(2)}%</td>
                    <td className="num">{row.quantity}</td>
                    <td className="num">{fmtMoney(row.taxableValuePaise)}</td>
                    <td className="num">{fmtMoney(row.cgstPaise)}</td>
                    <td className="num">{fmtMoney(row.sgstPaise)}</td>
                    <td className="num">{fmtMoney(row.igstPaise)}</td>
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
              <div><span>{tx("mCreditNotes", { count: r.creditNotesCount })}</span><strong className="num">{fmtMoney(r.creditTotalPaise)}</strong></div>
              <div><span>{tx("mCreditGst")}</span><strong className="num">{fmtMoney(r.creditTaxPaise)}</strong></div>
              <div><span>{tx("mDebitNotes", { count: r.debitNotesCount })}</span><strong className="num">{fmtMoney(r.debitTotalPaise)}</strong></div>
              <div><span>{tx("mDebitGst")}</span><strong className="num">{fmtMoney(r.debitTaxPaise)}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>{tx("colNoteNo")}</th><th>{tx("colType")}</th><th>{tx("colDate")}</th><th>{tx("colParty")}</th><th className="num">{tx("colTaxable")}</th><th className="num">{tx("colGst")}</th><th className="num">{tx("colTotal")}</th></tr></thead>
              <tbody>
                {r.notes.map((n) => (
                  <tr key={n.id}>
                    <td>{n.noteNumber}</td><td>{n.noteType === "credit_note" ? tx("noteCreditNote") : tx("noteDebitNote")}</td><td>{n.noteDate}</td><td>{n.partyName}</td>
                    <td className="num">{fmtMoney(n.taxableValuePaise)}</td>
                    <td className="num">{fmtMoney(n.totalTaxPaise)}</td>
                    <td className="num">{fmtMoney(n.totalPaise)}</td>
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
              <div><span>{tx("mTotalCollected")}</span><strong className="num">{fmtMoney(r.totalCollectedPaise)}</strong></div>
              <div><span>{tx("mTotalDisbursed")}</span><strong className="num">{fmtMoney(r.totalDisbursedPaise)}</strong></div>
              <div><span>{tx("mNetFlow")}</span><strong className="num">{fmtMoney(r.netCollectionPaise)}</strong></div>
              <div><span>{tx("mAllocationIssues")}</span><strong>{r.allocationIntegrityIssues}</strong></div>
            </div>
            <table className="reports-fin-table">
              <thead><tr><th>{tx("colDate")}</th><th>{tx("colSource")}</th><th>{tx("colParty")}</th><th>{tx("colMethod")}</th><th className="num">{tx("colInflow")}</th><th className="num">{tx("colOutflow")}</th></tr></thead>
              <tbody>
                {r.rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.dateKey}</td><td>{paymentSourceLabel(row.source)}</td><td>{row.partyName}</td><td>{paymentMethodLabel(row.paymentMethod)}</td>
                    <td className="num">{fmtMoney(row.inflowPaise)}</td>
                    <td className="num">{fmtMoney(row.outflowPaise)}</td>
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
          <span className="reports-eyebrow">{tx("eyebrow")}</span>
          <h1>{tx("title")}</h1>
          <p>{tx("subtitle")}</p>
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
              {tx("tabFinancialSuite")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "overview"}
              className={mode === "overview" ? "active" : ""}
              onClick={() => setMode("overview")}
            >
              {tx("tabOperationalOverview")}
            </button>
          </div>

          <button
            type="button"
            className="reports-refresh-btn"
            onClick={() => window.print()}
          >
            <Printer size={16} />
            {tx("btnPrintPdf")}
          </button>

          <button
            type="button"
            className="reports-refresh-btn"
            onClick={() => void loadReports()}
            disabled={loading}
          >
            <RefreshCw size={16} />
            {tx("btnRefresh")}
          </button>
        </div>
      </div>

      {integrity && !integrity.isHealthy && (
        <div className="reports-integrity-banner" role="alert">
          <AlertTriangle size={17} />
          <div>
            <strong>{tx("integrityNoticeLabel")}</strong>{" "}
            {integrity.warnings[0] || tx("integrityNoticeFallback")}
          </div>
        </div>
      )}

      <div className="reports-filter-card">
        <div className="reports-filter-title">
          <CalendarDays size={18} />
          <strong>{tx("filterTitle")}</strong>
        </div>

        {mode === "overview" ? (
          <div className="reports-periods">
            {[
              { value: "7", label: tx("period7") },
              { value: "30", label: tx("period30") },
              { value: "90", label: tx("period90") },
              { value: "all", label: tx("periodAll") },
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
              {tx("lblFinancialYear")}
              <select
                value={financialYear}
                onChange={(e) => setFinancialYear(e.target.value)}
              >
                <option value="">{tx("optAllCustom")}</option>
                <option value="2025-26">FY 2025-26</option>
                <option value="2026-27">FY 2026-27</option>
                <option value="2027-28">FY 2027-28</option>
              </select>
            </label>

            {(selectedReport === "account_ledger" || selectedReport === "general_ledger") && (
              <label>
                {tx("lblAccount")}
                <select
                  value={filterAccountId}
                  onChange={(e) => setFilterAccountId(e.target.value)}
                >
                  {selectedReport === "general_ledger" && <option value="">{tx("optAllAccounts")}</option>}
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
                {tx("lblCustomer")}
                <select
                  value={filterCustomerId}
                  onChange={(e) => setFilterCustomerId(e.target.value)}
                >
                  <option value="">{tx("optAllCustomers")}</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </label>
            )}

            {suppliers.length > 0 && (
              <label>
                {tx("lblSupplier")}
                <select
                  value={filterSupplierId}
                  onChange={(e) => setFilterSupplierId(e.target.value)}
                >
                  <option value="">{tx("optAllSuppliers")}</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </label>
            )}

            <label>
              {tx("lblPaymentMethod")}
              <select
                value={filterPaymentMethod}
                onChange={(e) => setFilterPaymentMethod(e.target.value as PaymentMethod | "all")}
              >
                <option value="all">{tx("optAllMethods")}</option>
                <option value="cash">{tx("methodCash")}</option>
                <option value="upi">{tx("methodUpi")}</option>
                <option value="card">{tx("methodCard")}</option>
                <option value="bank_transfer">{tx("methodBankTransfer")}</option>
                <option value="credit">{tx("methodCredit")}</option>
              </select>
            </label>
          </div>
        )}

        <div className="reports-date-fields">
          <label>
            {tx("lblFrom")}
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
            {tx("lblTo")}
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
              {tx("btnClearDates")}
            </button>
          )}
        </div>
      </div>

      {error && <div className="reports-error">{error}</div>}

      {invalidDateRange && (
        <div className="reports-error">
          {tx("errInvalidDateRange")}
        </div>
      )}

      {mode === "financial" ? (
        <div className="reports-suite-layout">
          <aside className="reports-catalog">
            <h2>{tx("all20Title")}</h2>
            <div className="reports-catalog-list">
              {FINANCIAL_REPORT_CATALOG.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={selectedReport === item.key ? "active" : ""}
                  onClick={() => setSelectedReport(item.key)}
                >
                  <small>{tx(item.groupKey)}</small>
                  <span>{tx(item.labelKey)}</span>
                </button>
              ))}
            </div>
          </aside>

          <article className="reports-panel reports-suite-panel">
            <div className="reports-panel-heading">
              <div>
                <h2>
                  {tx(
                    FINANCIAL_REPORT_CATALOG.find((x) => x.key === selectedReport)?.labelKey ??
                      "rep_pnl",
                  )}
                </h2>
                <p>
                  {tx("computedFromSuffix", {
                    period: financialYear
                      ? tx("fyPrefix", { fy: financialYear })
                      : tx("filteredPeriod"),
                  })}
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
                  {tx("btnExportCsv")}
                </button>
              )}
            </div>
            {renderFinancialReportBody()}
          </article>
        </div>
      ) : loading ? (
        <div className="reports-loading">{tx("loadingBusinessReports")}</div>
      ) : (
        <>
          <div className="reports-section-heading">
            <div>
              <h2>{tx("ovSalesTitle")}</h2>
              <p>{tx("ovSalesDesc")}</p>
            </div>
          </div>

          <div className="reports-stats">
            <article>
              <div className="reports-stat-icon teal">
                <IndianRupee size={20} />
              </div>
              <span>{tx("ovTotalRevenue")}</span>
              <strong>{fmtMoney(summary.revenuePaise)}</strong>
              <small>{tx("ovCompletedInvoices", { count: summary.invoiceCount })}</small>
            </article>

            <article>
              <div className="reports-stat-icon blue">
                <TrendingUp size={20} />
              </div>
              <span>{tx("ovCollectedPayments")}</span>
              <strong>{fmtMoney(summary.collectedPaise)}</strong>
              <small>{tx("ovPaymentsReceived")}</small>
            </article>

            <article>
              <div className="reports-stat-icon amber">
                <ShoppingBag size={20} />
              </div>
              <span>{tx("ovCustomerOutstanding")}</span>
              <strong>{fmtMoney(summary.salesDuePaise)}</strong>
              <small>{tx("ovPendingCustomerPayments")}</small>
            </article>

            <article>
              <div className="reports-stat-icon purple">
                <ChartNoAxesCombined size={20} />
              </div>
              <span>{tx("ovAverageSale")}</span>
              <strong>{fmtMoney(summary.averageSalePaise)}</strong>
              <small>{tx("ovAvgInvoiceValue")}</small>
            </article>
          </div>

          <div className="reports-section-heading">
            <div>
              <h2>{tx("ovPurchaseTitle")}</h2>
              <p>{tx("ovPurchaseDesc")}</p>
            </div>
          </div>

          <div className="reports-stats reports-purchase-stats">
            <article>
              <div className="reports-stat-icon blue">
                <Package size={20} />
              </div>
              <span>{tx("ovPurchaseValue")}</span>
              <strong>{fmtMoney(summary.purchaseValuePaise)}</strong>
              <small>{tx("ovCompletedInvoices", { count: summary.purchaseCount })}</small>
            </article>

            <article>
              <div className="reports-stat-icon teal">
                <IndianRupee size={20} />
              </div>
              <span>{tx("ovSupplierPayments")}</span>
              <strong>{fmtMoney(summary.purchasePaidPaise)}</strong>
              <small>{tx("ovPaymentsMade")}</small>
            </article>

            <article>
              <div className="reports-stat-icon amber">
                <ShoppingBag size={20} />
              </div>
              <span>{tx("ovSupplierOutstanding")}</span>
              <strong>{fmtMoney(summary.purchaseDuePaise)}</strong>
              <small>{tx("ovPendingSupplierPayments")}</small>
            </article>

            <article>
              <div className="reports-stat-icon purple">
                <TrendingUp size={20} />
              </div>
              <span>{tx("ovSalesLessPurchases")}</span>
              <strong>
                {fmtMoney(
                  summary.revenuePaise - summary.purchaseValuePaise,
                )}
              </strong>
              <small>{tx("ovBeforeExpenses")}</small>
            </article>
          </div>

          <div className="reports-section-heading">
            <div>
              <h2>{tx("ovExpenseTitle")}</h2>
              <p>{tx("ovExpenseDesc")}</p>
            </div>
          </div>

          <div className="reports-stats reports-expense-stats">
            <article>
              <div className="reports-stat-icon amber">
                <Wallet size={20} />
              </div>
              <span>{tx("ovTotalExpenses")}</span>
              <strong>{fmtMoney(summary.expenseValuePaise)}</strong>
              <small>{tx("ovRecordedExpenses", { count: summary.expenseCount })}</small>
            </article>

            <article>
              <div className="reports-stat-icon blue">
                <ReceiptText size={20} />
              </div>
              <span>{tx("ovSalesLessBoth")}</span>
              <strong>
                {fmtMoney(summary.salesLessPurchasesAndExpenses)}
              </strong>
              <small>{tx("ovSimpleDiffNote")}</small>
            </article>
          </div>

          <div className="reports-content-grid">
            <article className="reports-panel">
              <div className="reports-panel-heading">
                <div>
                  <h2>{tx("ovExpenseByCatTitle")}</h2>
                  <p>{tx("ovExpenseByCatDesc")}</p>
                </div>
              </div>

              {expenseCategoryBreakdown.length === 0 ? (
                <div className="reports-empty">
                  {tx("ovNoExpenses")}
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
                          <span>{getLocalizedCategoryLabel(category)}</span>
                          <strong>{fmtMoney(amount)}</strong>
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
                  <h2>{tx("ovExpensePayTitle")}</h2>
                  <p>{tx("ovExpensePayDesc")}</p>
                </div>
              </div>

              {expensePaymentBreakdown.length === 0 ? (
                <div className="reports-empty">
                  {tx("ovNoExpensePayments")}
                </div>
              ) : (
                <div className="reports-payment-list">
                  {expensePaymentBreakdown.map(([method, amount]) => (
                    <div className="reports-payment-row" key={method}>
                      <span>{paymentMethodLabel(method)}</span>
                      <strong>{fmtMoney(amount)}</strong>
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
                  <h2>{tx("ovTopMedicinesTitle")}</h2>
                  <p>{tx("ovTopMedicinesDesc")}</p>
                </div>
              </div>

              {topMedicines.length === 0 ? (
                <div className="reports-empty">
                  {tx("ovNoMedicineSales")}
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
                          <strong>{tx("ovUnitsCount", { count: medicine.quantity })}</strong>
                        </div>

                        <div className="reports-bar-track">
                          <div
                            className="reports-bar-fill"
                            style={{ width: `${percentage}%` }}
                          />
                        </div>

                        <small>{fmtMoney(medicine.revenuePaise)}</small>
                      </div>
                    );
                  })}
                </div>
              )}
            </article>

            <article className="reports-panel">
              <div className="reports-panel-heading">
                <div>
                  <h2>{tx("ovSalesPayTitle")}</h2>
                  <p>{tx("ovSalesPayDesc")}</p>
                </div>
              </div>

              {paymentBreakdown.length === 0 ? (
                <div className="reports-empty">
                  {tx("ovNoPayments")}
                </div>
              ) : (
                <div className="reports-payment-list">
                  {paymentBreakdown.map(([method, amount]) => (
                    <div className="reports-payment-row" key={method}>
                      <span>{paymentMethodLabel(method)}</span>
                      <strong>{fmtMoney(amount)}</strong>
                    </div>
                  ))}
                </div>
              )}
            </article>
          </div>

          <article className="reports-panel reports-inventory-panel">
            <div className="reports-panel-heading">
              <div>
                <h2>{tx("ovInvSnapTitle")}</h2>
                <p>{tx("ovInvSnapDesc")}</p>
              </div>
            </div>

            <div className="reports-inventory-grid">
              <div>
                <span>{tx("ovTotalStockUnits")}</span>
                <strong>{inventory.totalUnits.toLocaleString(locale)}</strong>
              </div>

              <div>
                <span>{tx("ovStockPurchaseValue")}</span>
                <strong>{fmtMoney(inventory.stockValuePaise)}</strong>
              </div>

              <div>
                <span>{tx("ovExpiringSoon")}</span>
                <strong>{inventory.expiringSoon}</strong>
              </div>

              <div>
                <span>{tx("ovExpiredBatches")}</span>
                <strong>{inventory.expiredBatches}</strong>
              </div>
            </div>
          </article>

          <div className="reports-content-grid">
            <article className="reports-panel">
              <div className="reports-panel-heading">
                <div>
                  <h2>{tx("ovRecentDailyTitle")}</h2>
                  <p>{tx("ovRecentDailyDesc")}</p>
                </div>
              </div>

              {dailySales.length === 0 ? (
                <div className="reports-empty">
                  {tx("ovNoDailySales")}
                </div>
              ) : (
                <div className="reports-daily-list">
                  {dailySales.map(([date, amount]) => (
                    <div className="reports-daily-row" key={date}>
                      <span>{date}</span>
                      <strong>{fmtMoney(amount)}</strong>
                    </div>
                  ))}
                </div>
              )}
            </article>

            <article className="reports-panel">
              <div className="reports-panel-heading">
                <div>
                  <h2>{tx("ovExportTitle")}</h2>
                  <p>{tx("ovExportDesc")}</p>
                </div>
              </div>

              <div className="reports-export-actions">
                <button
                  type="button"
                  onClick={exportSales}
                  disabled={filteredSales.length === 0}
                >
                  <Download size={17} />
                  {tx("ovExportSalesCsv")}
                </button>

                <button
                  type="button"
                  onClick={exportPurchases}
                  disabled={filteredPurchases.length === 0}
                >
                  <Download size={17} />
                  {tx("ovExportPurchasesCsv")}
                </button>

                <button
                  type="button"
                  onClick={exportExpenses}
                  disabled={filteredExpenses.length === 0}
                >
                  <Download size={17} />
                  {tx("ovExportExpensesCsv")}
                </button>
              </div>

              <p className="reports-export-note">
                {tx("ovExportNote")}
              </p>
            </article>
          </div>
        </>
      )}
    </section>
  );
}
