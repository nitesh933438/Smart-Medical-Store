import { localDb } from "./db";
import "./returnsDatabase";
import { assertTenantAccess } from "./serviceAccess";
import {
  deriveOpeningBalance,
  deriveSaleBalance,
  getDerivedPurchasesForTenant,
  getDerivedSalesForTenant,
  openingBalanceTargetId,
  reconcileTenantStock,
} from "./accountingService";
import {
  aggregateGstReport,
  formatIstDateKey,
  getIstDateParts,
  isBatchExpired,
  isBatchRecalled,
  IST_OFFSET_MS,
} from "./complianceService";
import {
  ensureDefaultChartOfAccounts,
  getSettlementAccountCode,
} from "./accountingEngine";
import { isValidIsoDateKey } from "../../utils/gst";
import { buildSafeCsv } from "../../utils/csv";
import type {
  AccountGroup,
  AccountRecord,
  JournalEntryRecord,
} from "../../types/accountingTypes";
import type {
  BatchRecord,
  CustomerRecord,
  ExpenseCategory,
  ExpenseRecord,
  MedicineRecord,
  PaymentMethod,
  SaleItemRecord,
  StockMovementRecord,
  SupplierRecord,
} from "../../types/domain";
import type { GstNoteRecord, GstSummaryReport } from "../../types/complianceTypes";
import type {
  PaymentLedgerRecord,
} from "../../types/paymentLedgerTypes";
import type {
  PurchaseReturnRecord,
  SalesReturnRecord,
} from "../../types/returnsTypes";

export interface FinancialReportFilter {
  tenantId: string;
  startDate?: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  asOfDate?: string; // YYYY-MM-DD
  financialYear?: string; // e.g., "2026-27"
  accountId?: string;
  customerId?: string;
  supplierId?: string;
  paymentMethod?: PaymentMethod | "all";
}

export interface DateBounds {
  startDate: string;
  endDate: string;
  startMs: number;
  endMs: number;
}

export function resolveReportDateBounds(
  filter: Pick<FinancialReportFilter, "startDate" | "endDate" | "asOfDate" | "financialYear">,
): DateBounds {
  let start = filter.startDate?.trim() || "";
  let end = filter.endDate?.trim() || filter.asOfDate?.trim() || "";

  if ((!start || !end) && filter.financialYear?.trim()) {
    const match = /^(\d{4})-(\d{2})$/.exec(filter.financialYear.trim());
    if (!match) {
      throw new Error("Financial year must be in YYYY-YY format (e.g. 2026-27).");
    }
    const startYear = Number(match[1]);
    const endTwoDigits = Number(match[2]);
    const expectedTwoDigits = (startYear + 1) % 100;
    if (endTwoDigits !== expectedTwoDigits) {
      throw new Error(
        `Invalid financial year "${filter.financialYear.trim()}". End digits must match start year (e.g. ${startYear}-${String(expectedTwoDigits).padStart(2, "0")}).`,
      );
    }
    if (!start) start = `${startYear}-04-01`;
    if (!end) end = `${startYear + 1}-03-31`;
  }

  if (!start) start = "2000-01-01";
  if (!end) end = "2099-12-31";

  if (!isValidIsoDateKey(start)) {
    throw new Error(`Invalid start date "${start}". Use YYYY-MM-DD.`);
  }
  if (!isValidIsoDateKey(end)) {
    throw new Error(`Invalid end date "${end}". Use YYYY-MM-DD.`);
  }
  if (start > end) {
    throw new Error("Start date cannot be after end date.");
  }

  const [sy, sm, sd] = start.split("-").map(Number);
  const [ey, em, ed] = end.split("-").map(Number);

  return {
    startDate: start,
    endDate: end,
    startMs: Date.UTC(sy, sm - 1, sd, 0, 0, 0, 0) - IST_OFFSET_MS,
    endMs: Date.UTC(ey, em - 1, ed, 23, 59, 59, 999) - IST_OFFSET_MS,
  };
}

function isLedgerPostedEntry(entry: JournalEntryRecord): boolean {
  return entry.status === "posted" || entry.status === "reversed";
}

function isDateWithin(dateKey: string, bounds: DateBounds): boolean {
  return dateKey >= bounds.startDate && dateKey <= bounds.endDate;
}

function isTimestampWithin(ts: number, bounds: DateBounds): boolean {
  return ts >= bounds.startMs && ts <= bounds.endMs;
}

function computeSignedBalance(
  group: AccountGroup,
  normalBalance: "debit" | "credit",
  debitPaise: number,
  creditPaise: number,
): number {
  if (normalBalance === "debit" || group === "asset" || group === "expense") {
    return normalBalance === "credit"
      ? creditPaise - debitPaise
      : debitPaise - creditPaise;
  }
  return creditPaise - debitPaise;
}

async function loadAccountsAndPostedJournals(tenantId: string) {
  await ensureDefaultChartOfAccounts(tenantId);
  const [accounts, journals] = await Promise.all([
    localDb.accounts.where("tenantId").equals(tenantId).toArray(),
    localDb.journalEntries.where("tenantId").equals(tenantId).toArray(),
  ]);
  const sortedAccounts = accounts.sort((a, b) => a.code.localeCompare(b.code));
  const postedJournals = journals
    .filter(isLedgerPostedEntry)
    .sort((a, b) => a.entryDate.localeCompare(b.entryDate) || a.createdAt - b.createdAt);
  return { accounts: sortedAccounts, postedJournals };
}

// =============================================================================
// 1. Profit & Loss Statement
// =============================================================================

export interface ProfitAndLossLine {
  accountId: string;
  code: string;
  name: string;
  subType: string;
  debitPaise: number;
  creditPaise: number;
  netAmountPaise: number;
}

export interface ProfitAndLossReport {
  bounds: DateBounds;
  incomeLines: ProfitAndLossLine[];
  cogsLines: ProfitAndLossLine[];
  expenseLines: ProfitAndLossLine[];
  grossSalesRevenuePaise: number;
  salesReturnsPaise: number;
  netIncomePaise: number;
  cogsPaise: number;
  grossProfitPaise: number;
  grossMarginBps: number;
  operatingExpensesPaise: number;
  netProfitPaise: number;
  netMarginBps: number;
}

export async function getProfitAndLossReport(
  filter: FinancialReportFilter,
): Promise<ProfitAndLossReport> {
  assertTenantAccess(filter.tenantId, "Reports", "view");
  const bounds = resolveReportDateBounds(filter);
  const { accounts, postedJournals } = await loadAccountsAndPostedJournals(
    filter.tenantId,
  );

  const totals = new Map<string, { debit: number; credit: number }>();
  for (const entry of postedJournals) {
    if (!isDateWithin(entry.entryDate, bounds)) continue;
    for (const line of entry.lines) {
      const prev = totals.get(line.accountId) ?? { debit: 0, credit: 0 };
      prev.debit += line.debitPaise;
      prev.credit += line.creditPaise;
      totals.set(line.accountId, prev);
    }
  }

  const incomeLines: ProfitAndLossLine[] = [];
  const cogsLines: ProfitAndLossLine[] = [];
  const expenseLines: ProfitAndLossLine[] = [];

  let grossSalesRevenuePaise = 0;
  let salesReturnsPaise = 0;
  let netIncomePaise = 0;
  let cogsPaise = 0;
  let operatingExpensesPaise = 0;

  for (const acc of accounts) {
    const t = totals.get(acc.id);
    if (!t || (t.debit === 0 && t.credit === 0)) continue;

    if (acc.group === "income") {
      const net = t.credit - t.debit; // positive = income, negative = contra (returns)
      incomeLines.push({
        accountId: acc.id,
        code: acc.code,
        name: acc.name,
        subType: acc.subType,
        debitPaise: t.debit,
        creditPaise: t.credit,
        netAmountPaise: net,
      });
      if (acc.subType === "sales_return") {
        salesReturnsPaise += t.debit - t.credit;
      } else {
        grossSalesRevenuePaise += t.credit - t.debit;
      }
      netIncomePaise += net;
    } else if (acc.group === "expense") {
      const net = t.debit - t.credit;
      const row: ProfitAndLossLine = {
        accountId: acc.id,
        code: acc.code,
        name: acc.name,
        subType: acc.subType,
        debitPaise: t.debit,
        creditPaise: t.credit,
        netAmountPaise: net,
      };
      if (acc.subType === "cogs" || acc.subType === "discount_received") {
        cogsLines.push(row);
        cogsPaise += net;
      } else {
        expenseLines.push(row);
        operatingExpensesPaise += net;
      }
    }
  }

  const grossProfitPaise = netIncomePaise - cogsPaise;
  const netProfitPaise = grossProfitPaise - operatingExpensesPaise;
  const marginBase = netIncomePaise > 0 ? netIncomePaise : grossSalesRevenuePaise;
  const grossMarginBps =
    marginBase > 0 ? Math.round((grossProfitPaise * 10000) / marginBase) : 0;
  const netMarginBps =
    marginBase > 0 ? Math.round((netProfitPaise * 10000) / marginBase) : 0;

  return {
    bounds,
    incomeLines,
    cogsLines,
    expenseLines,
    grossSalesRevenuePaise,
    salesReturnsPaise,
    netIncomePaise,
    cogsPaise,
    grossProfitPaise,
    grossMarginBps,
    operatingExpensesPaise,
    netProfitPaise,
    netMarginBps,
  };
}

// =============================================================================
// 2. Balance Sheet
// =============================================================================

export interface BalanceSheetLine {
  accountId: string;
  code: string;
  name: string;
  group: AccountGroup;
  debitPaise: number;
  creditPaise: number;
  balancePaise: number;
}

export interface BalanceSheetReport {
  asOfDate: string;
  assets: BalanceSheetLine[];
  liabilities: BalanceSheetLine[];
  equity: BalanceSheetLine[];
  retainedEarningsPaise: number;
  totalAssetsPaise: number;
  totalLiabilitiesPaise: number;
  totalEquityPaise: number;
  totalLiabilitiesAndEquityPaise: number;
  isBalanced: boolean;
  differencePaise: number;
}

export async function getBalanceSheetReport(
  filter: FinancialReportFilter,
): Promise<BalanceSheetReport> {
  assertTenantAccess(filter.tenantId, "Reports", "view");
  const bounds = resolveReportDateBounds(filter);
  const { accounts, postedJournals } = await loadAccountsAndPostedJournals(
    filter.tenantId,
  );

  const totals = new Map<string, { debit: number; credit: number }>();
  for (const entry of postedJournals) {
    if (entry.entryDate > bounds.endDate) continue;
    for (const line of entry.lines) {
      const prev = totals.get(line.accountId) ?? { debit: 0, credit: 0 };
      prev.debit += line.debitPaise;
      prev.credit += line.creditPaise;
      totals.set(line.accountId, prev);
    }
  }

  const assets: BalanceSheetLine[] = [];
  const liabilities: BalanceSheetLine[] = [];
  const equity: BalanceSheetLine[] = [];

  let totalAssetsPaise = 0;
  let totalLiabilitiesPaise = 0;
  let explicitEquityPaise = 0;
  let cumulativeIncome = 0;
  let cumulativeExpense = 0;

  for (const acc of accounts) {
    const t = totals.get(acc.id) ?? { debit: 0, credit: 0 };
    if (acc.group === "income") {
      cumulativeIncome += t.credit - t.debit;
      continue;
    }
    if (acc.group === "expense") {
      cumulativeExpense += t.debit - t.credit;
      continue;
    }
    if (t.debit === 0 && t.credit === 0) continue;

    if (acc.group === "asset") {
      const bal = t.debit - t.credit;
      assets.push({
        accountId: acc.id,
        code: acc.code,
        name: acc.name,
        group: acc.group,
        debitPaise: t.debit,
        creditPaise: t.credit,
        balancePaise: bal,
      });
      totalAssetsPaise += bal;
    } else if (acc.group === "liability") {
      const bal = t.credit - t.debit;
      liabilities.push({
        accountId: acc.id,
        code: acc.code,
        name: acc.name,
        group: acc.group,
        debitPaise: t.debit,
        creditPaise: t.credit,
        balancePaise: bal,
      });
      totalLiabilitiesPaise += bal;
    } else if (acc.group === "equity") {
      const bal = t.credit - t.debit;
      equity.push({
        accountId: acc.id,
        code: acc.code,
        name: acc.name,
        group: acc.group,
        debitPaise: t.debit,
        creditPaise: t.credit,
        balancePaise: bal,
      });
      explicitEquityPaise += bal;
    }
  }

  const retainedEarningsPaise = cumulativeIncome - cumulativeExpense;
  const totalEquityPaise = explicitEquityPaise + retainedEarningsPaise;
  const totalLiabilitiesAndEquityPaise = totalLiabilitiesPaise + totalEquityPaise;
  const differencePaise = totalAssetsPaise - totalLiabilitiesAndEquityPaise;

  return {
    asOfDate: bounds.endDate,
    assets,
    liabilities,
    equity,
    retainedEarningsPaise,
    totalAssetsPaise,
    totalLiabilitiesPaise,
    totalEquityPaise,
    totalLiabilitiesAndEquityPaise,
    isBalanced: differencePaise === 0,
    differencePaise,
  };
}

// =============================================================================
// 3. Trial Balance
// =============================================================================

export interface TrialBalanceRow {
  accountId: string;
  code: string;
  name: string;
  group: AccountGroup;
  openingDebitPaise: number;
  openingCreditPaise: number;
  periodDebitPaise: number;
  periodCreditPaise: number;
  closingDebitPaise: number;
  closingCreditPaise: number;
}

export interface TrialBalanceReport {
  bounds: DateBounds;
  rows: TrialBalanceRow[];
  totalOpeningDebitPaise: number;
  totalOpeningCreditPaise: number;
  totalPeriodDebitPaise: number;
  totalPeriodCreditPaise: number;
  totalClosingDebitPaise: number;
  totalClosingCreditPaise: number;
  isBalanced: boolean;
}

export async function getTrialBalanceReport(
  filter: FinancialReportFilter,
): Promise<TrialBalanceReport> {
  assertTenantAccess(filter.tenantId, "Reports", "view");
  const bounds = resolveReportDateBounds(filter);
  const { accounts, postedJournals } = await loadAccountsAndPostedJournals(
    filter.tenantId,
  );

  const openMap = new Map<string, { debit: number; credit: number }>();
  const periodMap = new Map<string, { debit: number; credit: number }>();

  for (const entry of postedJournals) {
    if (entry.entryDate > bounds.endDate) continue;
    const targetMap = entry.entryDate < bounds.startDate ? openMap : periodMap;
    for (const line of entry.lines) {
      const prev = targetMap.get(line.accountId) ?? { debit: 0, credit: 0 };
      prev.debit += line.debitPaise;
      prev.credit += line.creditPaise;
      targetMap.set(line.accountId, prev);
    }
  }

  const rows: TrialBalanceRow[] = [];
  let totalOpeningDebitPaise = 0;
  let totalOpeningCreditPaise = 0;
  let totalPeriodDebitPaise = 0;
  let totalPeriodCreditPaise = 0;
  let totalClosingDebitPaise = 0;
  let totalClosingCreditPaise = 0;

  for (const acc of accounts) {
    const o = openMap.get(acc.id) ?? { debit: 0, credit: 0 };
    const p = periodMap.get(acc.id) ?? { debit: 0, credit: 0 };
    if (o.debit === 0 && o.credit === 0 && p.debit === 0 && p.credit === 0) {
      continue;
    }

    const openNet = o.debit - o.credit;
    const openingDebitPaise = openNet > 0 ? openNet : 0;
    const openingCreditPaise = openNet < 0 ? Math.abs(openNet) : 0;

    const closingNet = o.debit + p.debit - (o.credit + p.credit);
    const closingDebitPaise = closingNet > 0 ? closingNet : 0;
    const closingCreditPaise = closingNet < 0 ? Math.abs(closingNet) : 0;

    rows.push({
      accountId: acc.id,
      code: acc.code,
      name: acc.name,
      group: acc.group,
      openingDebitPaise,
      openingCreditPaise,
      periodDebitPaise: p.debit,
      periodCreditPaise: p.credit,
      closingDebitPaise,
      closingCreditPaise,
    });

    totalOpeningDebitPaise += openingDebitPaise;
    totalOpeningCreditPaise += openingCreditPaise;
    totalPeriodDebitPaise += p.debit;
    totalPeriodCreditPaise += p.credit;
    totalClosingDebitPaise += closingDebitPaise;
    totalClosingCreditPaise += closingCreditPaise;
  }

  const isBalanced =
    totalOpeningDebitPaise === totalOpeningCreditPaise &&
    totalPeriodDebitPaise === totalPeriodCreditPaise &&
    totalClosingDebitPaise === totalClosingCreditPaise;

  return {
    bounds,
    rows,
    totalOpeningDebitPaise,
    totalOpeningCreditPaise,
    totalPeriodDebitPaise,
    totalPeriodCreditPaise,
    totalClosingDebitPaise,
    totalClosingCreditPaise,
    isBalanced,
  };
}

// =============================================================================
// 4, 5, 8. Account Ledger, Cash Book & Bank Book
// =============================================================================

export interface LedgerStatementRow {
  journalEntryId: string;
  entryNumber: string;
  entryDate: string;
  sourceType: string;
  referenceNumber?: string;
  narration: string;
  partyName?: string;
  debitPaise: number;
  creditPaise: number;
  runningBalancePaise: number;
  status: string;
}

export interface AccountLedgerReport {
  bounds: DateBounds;
  account: AccountRecord;
  openingBalancePaise: number;
  totalDebitPaise: number;
  totalCreditPaise: number;
  closingBalancePaise: number;
  rows: LedgerStatementRow[];
}

export async function getAccountLedgerReport(
  filter: FinancialReportFilter & { accountId: string },
): Promise<AccountLedgerReport> {
  assertTenantAccess(filter.tenantId, "Reports", "view");
  const bounds = resolveReportDateBounds(filter);
  const { accounts, postedJournals } = await loadAccountsAndPostedJournals(
    filter.tenantId,
  );
  const account = accounts.find((a) => a.id === filter.accountId);
  if (!account) {
    throw new Error("Selected account was not found.");
  }

  let openDebit = 0;
  let openCredit = 0;
  for (const entry of postedJournals) {
    if (entry.entryDate >= bounds.startDate) break;
    for (const line of entry.lines) {
      if (line.accountId !== account.id) continue;
      openDebit += line.debitPaise;
      openCredit += line.creditPaise;
    }
  }

  const openingBalancePaise = computeSignedBalance(
    account.group,
    account.normalBalance,
    openDebit,
    openCredit,
  );

  let running = openingBalancePaise;
  let totalDebitPaise = 0;
  let totalCreditPaise = 0;
  const rows: LedgerStatementRow[] = [];

  for (const entry of postedJournals) {
    if (!isDateWithin(entry.entryDate, bounds)) continue;
    for (const line of entry.lines) {
      if (line.accountId !== account.id) continue;
      totalDebitPaise += line.debitPaise;
      totalCreditPaise += line.creditPaise;
      const delta = computeSignedBalance(
        account.group,
        account.normalBalance,
        line.debitPaise,
        line.creditPaise,
      );
      running += delta;
      rows.push({
        journalEntryId: entry.id,
        entryNumber: entry.entryNumber,
        entryDate: entry.entryDate,
        sourceType: entry.sourceType,
        referenceNumber: entry.referenceNumber,
        narration: line.description || entry.narration,
        partyName: line.partyName,
        debitPaise: line.debitPaise,
        creditPaise: line.creditPaise,
        runningBalancePaise: running,
        status: entry.status,
      });
    }
  }

  return {
    bounds,
    account,
    openingBalancePaise,
    totalDebitPaise,
    totalCreditPaise,
    closingBalancePaise: running,
    rows,
  };
}

export async function getCashBookReport(
  filter: FinancialReportFilter,
): Promise<AccountLedgerReport> {
  assertTenantAccess(filter.tenantId, "Reports", "view");
  const accounts = await ensureDefaultChartOfAccounts(filter.tenantId);
  const cashAccount =
    (filter.accountId
      ? accounts.find((a) => a.id === filter.accountId && a.subType === "cash")
      : undefined) ??
    accounts.find((a) => a.subType === "cash") ??
    accounts.find((a) => a.code === "1010");
  if (!cashAccount) {
    throw new Error("Cash account not configured.");
  }
  return getAccountLedgerReport({ ...filter, accountId: cashAccount.id });
}

export async function getBankBookReport(
  filter: FinancialReportFilter,
): Promise<AccountLedgerReport> {
  assertTenantAccess(filter.tenantId, "Reports", "view");
  const accounts = await ensureDefaultChartOfAccounts(filter.tenantId);
  const bankAccount =
    (filter.accountId
      ? accounts.find((a) => a.id === filter.accountId && a.subType === "bank")
      : undefined) ??
    accounts.find((a) => a.subType === "bank") ??
    accounts.find((a) => a.code === "1020");
  if (!bankAccount) {
    throw new Error("Bank account not configured.");
  }
  return getAccountLedgerReport({ ...filter, accountId: bankAccount.id });
}

// =============================================================================
// 6. Cash Flow Statement
// =============================================================================

export interface CashFlowLine {
  category: "operating" | "financing" | "other";
  label: string;
  inflowPaise: number;
  outflowPaise: number;
  netPaise: number;
}

export interface CashFlowStatementReport {
  bounds: DateBounds;
  openingCashAndBankPaise: number;
  operatingLines: CashFlowLine[];
  financingLines: CashFlowLine[];
  netOperatingCashFlowPaise: number;
  netFinancingCashFlowPaise: number;
  netCashChangePaise: number;
  closingCashAndBankPaise: number;
  tieOutMatched: boolean;
}

export async function getCashFlowStatementReport(
  filter: FinancialReportFilter,
): Promise<CashFlowStatementReport> {
  assertTenantAccess(filter.tenantId, "Reports", "view");
  const bounds = resolveReportDateBounds(filter);
  const { accounts, postedJournals } = await loadAccountsAndPostedJournals(
    filter.tenantId,
  );
  const cashBankIds = new Set(
    accounts
      .filter((a) => a.subType === "cash" || a.subType === "bank")
      .map((a) => a.id),
  );

  let openingCashAndBankPaise = 0;
  const bucketMap = new Map<string, CashFlowLine>();

  const addFlow = (
    key: string,
    category: CashFlowLine["category"],
    label: string,
    inflow: number,
    outflow: number,
  ) => {
    const existing = bucketMap.get(key) ?? {
      category,
      label,
      inflowPaise: 0,
      outflowPaise: 0,
      netPaise: 0,
    };
    existing.inflowPaise += inflow;
    existing.outflowPaise += outflow;
    existing.netPaise = existing.inflowPaise - existing.outflowPaise;
    bucketMap.set(key, existing);
  };

  for (const entry of postedJournals) {
    let cashDelta = 0;
    for (const line of entry.lines) {
      if (cashBankIds.has(line.accountId)) {
        cashDelta += line.debitPaise - line.creditPaise;
      }
    }
    if (cashDelta === 0) continue;

    if (entry.entryDate < bounds.startDate) {
      openingCashAndBankPaise += cashDelta;
      continue;
    }
    if (entry.entryDate > bounds.endDate) continue;

    const inflow = cashDelta > 0 ? cashDelta : 0;
    const outflow = cashDelta < 0 ? Math.abs(cashDelta) : 0;

    switch (entry.sourceType) {
      case "sale":
        addFlow("op_sales", "operating", "Cash & Digital Sales Receipts", inflow, outflow);
        break;
      case "payment_receipt":
        addFlow("op_cust_coll", "operating", "Customer Receivable Collections", inflow, outflow);
        break;
      case "sales_return":
        addFlow("op_sales_ref", "operating", "Sales Return Refunds", inflow, outflow);
        break;
      case "purchase":
        addFlow("op_purchases", "operating", "Immediate Purchase Payments", inflow, outflow);
        break;
      case "payment_disbursement":
        addFlow("op_sup_pay", "operating", "Supplier Payable Disbursements", inflow, outflow);
        break;
      case "expense":
        addFlow("op_exp", "operating", "Operating Expenses Paid", inflow, outflow);
        break;
      case "payment_reversal":
        addFlow("op_pay_rev", "operating", "Payment Reversals", inflow, outflow);
        break;
      case "opening_balance":
        addFlow("fin_open", "financing", "Opening Cash/Bank & Capital Offset", inflow, outflow);
        break;
      default: {
        const hasCapital = entry.lines.some((l) => l.accountGroup === "equity");
        if (hasCapital) {
          addFlow("fin_manual", "financing", "Capital & Equity Cash Movements", inflow, outflow);
        } else {
          addFlow("op_other", "operating", "Other Operating Cash Movements", inflow, outflow);
        }
        break;
      }
    }
  }

  const allLines = Array.from(bucketMap.values());
  const operatingLines = allLines.filter((l) => l.category === "operating");
  const financingLines = allLines.filter((l) => l.category !== "operating");

  const netOperatingCashFlowPaise = operatingLines.reduce(
    (sum, l) => sum + l.netPaise,
    0,
  );
  const netFinancingCashFlowPaise = financingLines.reduce(
    (sum, l) => sum + l.netPaise,
    0,
  );
  const netCashChangePaise = netOperatingCashFlowPaise + netFinancingCashFlowPaise;
  const closingCashAndBankPaise = openingCashAndBankPaise + netCashChangePaise;

  return {
    bounds,
    openingCashAndBankPaise,
    operatingLines,
    financingLines,
    netOperatingCashFlowPaise,
    netFinancingCashFlowPaise,
    netCashChangePaise,
    closingCashAndBankPaise,
    tieOutMatched:
      openingCashAndBankPaise + netCashChangePaise === closingCashAndBankPaise,
  };
}

// =============================================================================
// 7. General Ledger
// =============================================================================

export interface GeneralLedgerRow {
  entryId: string;
  entryNumber: string;
  entryDate: string;
  sourceType: string;
  referenceNumber?: string;
  narration: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  accountGroup: AccountGroup;
  debitPaise: number;
  creditPaise: number;
  status: string;
}

export interface GeneralLedgerReport {
  bounds: DateBounds;
  rows: GeneralLedgerRow[];
  totalDebitPaise: number;
  totalCreditPaise: number;
  isBalanced: boolean;
}

export async function getGeneralLedgerReport(
  filter: FinancialReportFilter,
): Promise<GeneralLedgerReport> {
  assertTenantAccess(filter.tenantId, "Reports", "view");
  const bounds = resolveReportDateBounds(filter);
  const { postedJournals } = await loadAccountsAndPostedJournals(filter.tenantId);

  const rows: GeneralLedgerRow[] = [];
  let totalDebitPaise = 0;
  let totalCreditPaise = 0;

  for (const entry of postedJournals) {
    if (!isDateWithin(entry.entryDate, bounds)) continue;
    for (const line of entry.lines) {
      if (filter.accountId && line.accountId !== filter.accountId) continue;
      totalDebitPaise += line.debitPaise;
      totalCreditPaise += line.creditPaise;
      rows.push({
        entryId: entry.id,
        entryNumber: entry.entryNumber,
        entryDate: entry.entryDate,
        sourceType: entry.sourceType,
        referenceNumber: entry.referenceNumber,
        narration: line.description || entry.narration,
        accountId: line.accountId,
        accountCode: line.accountCode,
        accountName: line.accountName,
        accountGroup: line.accountGroup,
        debitPaise: line.debitPaise,
        creditPaise: line.creditPaise,
        status: entry.status,
      });
    }
  }

  return {
    bounds,
    rows,
    totalDebitPaise,
    totalCreditPaise,
    isBalanced: filter.accountId ? true : totalDebitPaise === totalCreditPaise,
  };
}

// =============================================================================
// 9 & 10. Customer & Supplier Outstanding Reports
// =============================================================================

export interface PartyOutstandingRow {
  partyId: string;
  partyName: string;
  phone: string;
  openingBalanceNetPaise: number;
  openingOutstandingPaise: number;
  invoiceTotalPaise: number;
  returnsTotalPaise: number;
  paidAgainstInvoicesPaise: number;
  invoiceOutstandingPaise: number;
  unallocatedAdvancePaise: number;
  netOutstandingPaise: number; // Positive = due from customer / due to supplier
}

export interface PartyOutstandingReport {
  rows: PartyOutstandingRow[];
  totalOpeningOutstandingPaise: number;
  totalInvoiceOutstandingPaise: number;
  totalAdvancePaise: number;
  totalNetOutstandingPaise: number;
}

function summarizePartyAdvances(
  ledgerEntries: PaymentLedgerRecord[],
  partyType: "customer" | "supplier",
  partyId: string,
): number {
  let advance = 0;
  for (const row of ledgerEntries) {
    if (row.partyType !== partyType || row.partyId !== partyId) continue;
    if (
      row.entryType === "customer_receipt" ||
      row.entryType === "supplier_payment" ||
      row.entryType === "sales_return_credit" ||
      row.entryType === "purchase_return_credit"
    ) {
      advance += row.advancePaise;
    } else if (
      row.entryType === "customer_receipt_reversal" ||
      row.entryType === "supplier_payment_reversal"
    ) {
      advance -= row.advancePaise;
    }
  }
  return Math.max(0, advance);
}

export async function getCustomerOutstandingReport(
  filter: FinancialReportFilter,
): Promise<PartyOutstandingReport> {
  assertTenantAccess(filter.tenantId, "Reports", "view");
  const [customers, derivedSales, ledger, allocations] = await Promise.all([
    localDb.customers.where("tenantId").equals(filter.tenantId).toArray(),
    getDerivedSalesForTenant(filter.tenantId),
    localDb
      .table<PaymentLedgerRecord>("paymentLedger")
      .where("tenantId")
      .equals(filter.tenantId)
      .toArray(),
    localDb.paymentAllocations.where("tenantId").equals(filter.tenantId).toArray(),
  ]);

  const rows: PartyOutstandingRow[] = [];
  for (const customer of customers) {
    if (filter.customerId && customer.id !== filter.customerId) continue;

    const opening = deriveOpeningBalance(
      "customer",
      customer.id,
      ledger,
      allocations,
      customer.openingBalancePaise ?? 0,
    );
    const custSales = derivedSales.filter(
      (s) => s.customerId === customer.id && s.status === "completed",
    );
    const invoiceTotalPaise = custSales.reduce(
      (sum, s) => sum + s.derivedBalance.originalTotalPaise,
      0,
    );
    const returnsTotalPaise = custSales.reduce(
      (sum, s) => sum + s.derivedBalance.returnedPaise,
      0,
    );
    const paidAgainstInvoicesPaise = custSales.reduce(
      (sum, s) => sum + s.derivedBalance.paidPaise,
      0,
    );
    const invoiceOutstandingPaise = custSales.reduce(
      (sum, s) => sum + s.derivedBalance.duePaise,
      0,
    );
    const unallocatedAdvancePaise = summarizePartyAdvances(
      ledger,
      "customer",
      customer.id,
    );
    const netOutstandingPaise =
      opening.outstandingPaise + invoiceOutstandingPaise - unallocatedAdvancePaise;

    if (
      opening.netOpeningPaise === 0 &&
      invoiceTotalPaise === 0 &&
      unallocatedAdvancePaise === 0
    ) {
      continue;
    }

    rows.push({
      partyId: customer.id,
      partyName: customer.name,
      phone: customer.phone,
      openingBalanceNetPaise: opening.netOpeningPaise,
      openingOutstandingPaise: opening.outstandingPaise,
      invoiceTotalPaise,
      returnsTotalPaise,
      paidAgainstInvoicesPaise,
      invoiceOutstandingPaise,
      unallocatedAdvancePaise,
      netOutstandingPaise,
    });
  }

  // Also include walk-in credit sales without customerId if any have due > 0
  const walkInDue = derivedSales
    .filter((s) => !s.customerId && s.status === "completed" && s.derivedBalance.duePaise > 0);
  if (!filter.customerId && walkInDue.length > 0) {
    const due = walkInDue.reduce((s, r) => s + r.derivedBalance.duePaise, 0);
    rows.push({
      partyId: "__walk_in__",
      partyName: "Walk-in Customers",
      phone: "—",
      openingBalanceNetPaise: 0,
      openingOutstandingPaise: 0,
      invoiceTotalPaise: walkInDue.reduce((s, r) => s + r.totalPaise, 0),
      returnsTotalPaise: walkInDue.reduce((s, r) => s + r.derivedBalance.returnedPaise, 0),
      paidAgainstInvoicesPaise: walkInDue.reduce((s, r) => s + r.derivedBalance.paidPaise, 0),
      invoiceOutstandingPaise: due,
      unallocatedAdvancePaise: 0,
      netOutstandingPaise: due,
    });
  }

  rows.sort((a, b) => b.netOutstandingPaise - a.netOutstandingPaise);

  return {
    rows,
    totalOpeningOutstandingPaise: rows.reduce((s, r) => s + r.openingOutstandingPaise, 0),
    totalInvoiceOutstandingPaise: rows.reduce((s, r) => s + r.invoiceOutstandingPaise, 0),
    totalAdvancePaise: rows.reduce((s, r) => s + r.unallocatedAdvancePaise, 0),
    totalNetOutstandingPaise: rows.reduce((s, r) => s + r.netOutstandingPaise, 0),
  };
}

export async function getSupplierOutstandingReport(
  filter: FinancialReportFilter,
): Promise<PartyOutstandingReport> {
  assertTenantAccess(filter.tenantId, "Reports", "view");
  const [suppliers, derivedPurchases, ledger, allocations] = await Promise.all([
    localDb.suppliers.where("tenantId").equals(filter.tenantId).toArray(),
    getDerivedPurchasesForTenant(filter.tenantId),
    localDb
      .table<PaymentLedgerRecord>("paymentLedger")
      .where("tenantId")
      .equals(filter.tenantId)
      .toArray(),
    localDb.paymentAllocations.where("tenantId").equals(filter.tenantId).toArray(),
  ]);

  const rows: PartyOutstandingRow[] = [];
  for (const supplier of suppliers) {
    if (filter.supplierId && supplier.id !== filter.supplierId) continue;

    const opening = deriveOpeningBalance(
      "supplier",
      supplier.id,
      ledger,
      allocations,
      supplier.openingBalancePaise ?? 0,
    );
    const supPurchases = derivedPurchases.filter(
      (p) => p.supplierId === supplier.id && p.status === "completed",
    );
    const invoiceTotalPaise = supPurchases.reduce(
      (sum, p) => sum + p.derivedBalance.originalTotalPaise,
      0,
    );
    const returnsTotalPaise = supPurchases.reduce(
      (sum, p) => sum + p.derivedBalance.returnedPaise,
      0,
    );
    const paidAgainstInvoicesPaise = supPurchases.reduce(
      (sum, p) => sum + p.derivedBalance.paidPaise,
      0,
    );
    const invoiceOutstandingPaise = supPurchases.reduce(
      (sum, p) => sum + p.derivedBalance.duePaise,
      0,
    );
    const unallocatedAdvancePaise = summarizePartyAdvances(
      ledger,
      "supplier",
      supplier.id,
    );
    const netOutstandingPaise =
      opening.outstandingPaise + invoiceOutstandingPaise - unallocatedAdvancePaise;

    if (
      opening.netOpeningPaise === 0 &&
      invoiceTotalPaise === 0 &&
      unallocatedAdvancePaise === 0
    ) {
      continue;
    }

    rows.push({
      partyId: supplier.id,
      partyName: supplier.name,
      phone: supplier.phone,
      openingBalanceNetPaise: opening.netOpeningPaise,
      openingOutstandingPaise: opening.outstandingPaise,
      invoiceTotalPaise,
      returnsTotalPaise,
      paidAgainstInvoicesPaise,
      invoiceOutstandingPaise,
      unallocatedAdvancePaise,
      netOutstandingPaise,
    });
  }

  rows.sort((a, b) => b.netOutstandingPaise - a.netOutstandingPaise);

  return {
    rows,
    totalOpeningOutstandingPaise: rows.reduce((s, r) => s + r.openingOutstandingPaise, 0),
    totalInvoiceOutstandingPaise: rows.reduce((s, r) => s + r.invoiceOutstandingPaise, 0),
    totalAdvancePaise: rows.reduce((s, r) => s + r.unallocatedAdvancePaise, 0),
    totalNetOutstandingPaise: rows.reduce((s, r) => s + r.netOutstandingPaise, 0),
  };
}

// =============================================================================
// 11 & 12. Receivables Ageing & Payables Ageing
// =============================================================================

export type AgeingBucketKey = "0_30" | "31_60" | "61_90" | "90_plus";

export interface AgeingInvoiceRow {
  invoiceId: string;
  invoiceNumber: string;
  invoiceDate: string;
  partyId?: string;
  partyName: string;
  totalPaise: number;
  paidPaise: number;
  duePaise: number;
  ageDays: number;
  bucket: AgeingBucketKey;
}

export interface AgeingReport {
  asOfDate: string;
  rows: AgeingInvoiceRow[];
  bucket0To30Paise: number;
  bucket31To60Paise: number;
  bucket61To90Paise: number;
  bucket90PlusPaise: number;
  grossDuePaise: number;
  openingDuePaise: number;
  unallocatedAdvancePaise: number;
  totalDuePaise: number;
}

function classifyAgeingBucket(days: number): AgeingBucketKey {
  if (days <= 30) return "0_30";
  if (days <= 60) return "31_60";
  if (days <= 90) return "61_90";
  return "90_plus";
}

function daysBetweenMs(earlierMs: number, laterMs: number): number {
  return Math.max(0, Math.floor((laterMs - earlierMs) / 86_400_000));
}

function resolveOpeningAgeTimestamp(
  partyCreatedAt: number,
  ledger: PaymentLedgerRecord[],
  partyType: "customer" | "supplier",
  partyId: string,
): number {
  const entryType =
    partyType === "customer"
      ? "customer_opening_balance"
      : "supplier_opening_balance";
  const openingEntry = ledger.find(
    (row) => row.partyType === partyType && row.partyId === partyId && row.entryType === entryType,
  );
  if (openingEntry && isValidIsoDateKey(openingEntry.transactionDate)) {
    const [oy, om, od] = openingEntry.transactionDate.split("-").map(Number);
    return Date.UTC(oy, om - 1, od, 0, 0, 0, 0) - IST_OFFSET_MS;
  }
  return partyCreatedAt;
}

export async function getReceivablesAgeingReport(
  filter: FinancialReportFilter,
): Promise<AgeingReport> {
  assertTenantAccess(filter.tenantId, "Reports", "view");
  const asOfIso = filter.asOfDate?.trim() || filter.endDate?.trim() || formatIstDateKey();
  if (!isValidIsoDateKey(asOfIso)) {
    throw new Error(`Invalid ageing as-of date "${asOfIso}".`);
  }
  const [y, m, d] = asOfIso.split("-").map(Number);
  const asOfMs = Date.UTC(y, m - 1, d, 23, 59, 59, 999) - IST_OFFSET_MS;

  const [customers, derivedSales, ledger, allocations] = await Promise.all([
    localDb.customers.where("tenantId").equals(filter.tenantId).toArray() as Promise<CustomerRecord[]>,
    getDerivedSalesForTenant(filter.tenantId),
    localDb
      .table<PaymentLedgerRecord>("paymentLedger")
      .where("tenantId")
      .equals(filter.tenantId)
      .toArray(),
    localDb.paymentAllocations.where("tenantId").equals(filter.tenantId).toArray(),
  ]);

  const rows: AgeingInvoiceRow[] = [];
  let b0 = 0;
  let b31 = 0;
  let b61 = 0;
  let b90 = 0;
  let openingDuePaise = 0;
  let unallocatedAdvancePaise = 0;

  const pushBucketAmount = (ageDays: number, due: number): AgeingBucketKey => {
    const bucket = classifyAgeingBucket(ageDays);
    if (bucket === "0_30") b0 += due;
    else if (bucket === "31_60") b31 += due;
    else if (bucket === "61_90") b61 += due;
    else b90 += due;
    return bucket;
  };

  for (const customer of customers) {
    if (filter.customerId && customer.id !== filter.customerId) continue;

    const opening = deriveOpeningBalance(
      "customer",
      customer.id,
      ledger,
      allocations,
      customer.openingBalancePaise ?? 0,
    );
    const openingTs = resolveOpeningAgeTimestamp(
      customer.createdAt,
      ledger,
      "customer",
      customer.id,
    );
    if (opening.outstandingPaise > 0 && openingTs <= asOfMs) {
      const ageDays = daysBetweenMs(openingTs, asOfMs);
      const bucket = pushBucketAmount(ageDays, opening.outstandingPaise);
      openingDuePaise += opening.outstandingPaise;
      rows.push({
        invoiceId: openingBalanceTargetId("customer", customer.id),
        invoiceNumber: "OPENING BALANCE",
        invoiceDate: formatIstDateKey(openingTs),
        partyId: customer.id,
        partyName: customer.name,
        totalPaise: opening.netOpeningPaise,
        paidPaise: Math.max(0, opening.netOpeningPaise - opening.outstandingPaise),
        duePaise: opening.outstandingPaise,
        ageDays,
        bucket,
      });
    }

    unallocatedAdvancePaise += summarizePartyAdvances(
      ledger,
      "customer",
      customer.id,
    );
  }

  for (const sale of derivedSales) {
    if (sale.status !== "completed" || sale.saleDate > asOfMs) continue;
    if (filter.customerId && sale.customerId !== filter.customerId) continue;
    const due = sale.derivedBalance.duePaise;
    if (due <= 0) continue;

    const ageDays = daysBetweenMs(sale.saleDate, asOfMs);
    const bucket = pushBucketAmount(ageDays, due);

    rows.push({
      invoiceId: sale.id,
      invoiceNumber: sale.invoiceNumber,
      invoiceDate: formatIstDateKey(sale.saleDate),
      partyId: sale.customerId,
      partyName: sale.customerName,
      totalPaise: sale.derivedBalance.netTotalPaise,
      paidPaise: sale.derivedBalance.paidPaise,
      duePaise: due,
      ageDays,
      bucket,
    });
  }

  rows.sort((a, b) => b.ageDays - a.ageDays);
  const grossDuePaise = b0 + b31 + b61 + b90;

  return {
    asOfDate: asOfIso,
    rows,
    bucket0To30Paise: b0,
    bucket31To60Paise: b31,
    bucket61To90Paise: b61,
    bucket90PlusPaise: b90,
    grossDuePaise,
    openingDuePaise,
    unallocatedAdvancePaise,
    totalDuePaise: grossDuePaise - unallocatedAdvancePaise,
  };
}

export async function getPayablesAgeingReport(
  filter: FinancialReportFilter,
): Promise<AgeingReport> {
  assertTenantAccess(filter.tenantId, "Reports", "view");
  const asOfIso = filter.asOfDate?.trim() || filter.endDate?.trim() || formatIstDateKey();
  if (!isValidIsoDateKey(asOfIso)) {
    throw new Error(`Invalid ageing as-of date "${asOfIso}".`);
  }
  const [y, m, d] = asOfIso.split("-").map(Number);
  const asOfMs = Date.UTC(y, m - 1, d, 23, 59, 59, 999) - IST_OFFSET_MS;

  const [suppliers, derivedPurchases, ledger, allocations] = await Promise.all([
    localDb.suppliers.where("tenantId").equals(filter.tenantId).toArray() as Promise<SupplierRecord[]>,
    getDerivedPurchasesForTenant(filter.tenantId),
    localDb
      .table<PaymentLedgerRecord>("paymentLedger")
      .where("tenantId")
      .equals(filter.tenantId)
      .toArray(),
    localDb.paymentAllocations.where("tenantId").equals(filter.tenantId).toArray(),
  ]);

  const rows: AgeingInvoiceRow[] = [];
  let b0 = 0;
  let b31 = 0;
  let b61 = 0;
  let b90 = 0;
  let openingDuePaise = 0;
  let unallocatedAdvancePaise = 0;

  const pushBucketAmount = (ageDays: number, due: number): AgeingBucketKey => {
    const bucket = classifyAgeingBucket(ageDays);
    if (bucket === "0_30") b0 += due;
    else if (bucket === "31_60") b31 += due;
    else if (bucket === "61_90") b61 += due;
    else b90 += due;
    return bucket;
  };

  for (const supplier of suppliers) {
    if (filter.supplierId && supplier.id !== filter.supplierId) continue;

    const opening = deriveOpeningBalance(
      "supplier",
      supplier.id,
      ledger,
      allocations,
      supplier.openingBalancePaise ?? 0,
    );
    const openingTs = resolveOpeningAgeTimestamp(
      supplier.createdAt,
      ledger,
      "supplier",
      supplier.id,
    );
    if (opening.outstandingPaise > 0 && openingTs <= asOfMs) {
      const ageDays = daysBetweenMs(openingTs, asOfMs);
      const bucket = pushBucketAmount(ageDays, opening.outstandingPaise);
      openingDuePaise += opening.outstandingPaise;
      rows.push({
        invoiceId: openingBalanceTargetId("supplier", supplier.id),
        invoiceNumber: "OPENING BALANCE",
        invoiceDate: formatIstDateKey(openingTs),
        partyId: supplier.id,
        partyName: supplier.name,
        totalPaise: opening.netOpeningPaise,
        paidPaise: Math.max(0, opening.netOpeningPaise - opening.outstandingPaise),
        duePaise: opening.outstandingPaise,
        ageDays,
        bucket,
      });
    }

    unallocatedAdvancePaise += summarizePartyAdvances(
      ledger,
      "supplier",
      supplier.id,
    );
  }

  for (const purchase of derivedPurchases) {
    if (purchase.status !== "completed" || purchase.purchaseDate > asOfMs) continue;
    if (filter.supplierId && purchase.supplierId !== filter.supplierId) continue;
    const due = purchase.derivedBalance.duePaise;
    if (due <= 0) continue;

    const ageDays = daysBetweenMs(purchase.purchaseDate, asOfMs);
    const bucket = pushBucketAmount(ageDays, due);

    rows.push({
      invoiceId: purchase.id,
      invoiceNumber: purchase.invoiceNumber,
      invoiceDate: formatIstDateKey(purchase.purchaseDate),
      partyId: purchase.supplierId,
      partyName: purchase.supplierName,
      totalPaise: purchase.derivedBalance.netTotalPaise,
      paidPaise: purchase.derivedBalance.paidPaise,
      duePaise: due,
      ageDays,
      bucket,
    });
  }

  rows.sort((a, b) => b.ageDays - a.ageDays);
  const grossDuePaise = b0 + b31 + b61 + b90;

  return {
    asOfDate: asOfIso,
    rows,
    bucket0To30Paise: b0,
    bucket31To60Paise: b31,
    bucket61To90Paise: b61,
    bucket90PlusPaise: b90,
    grossDuePaise,
    openingDuePaise,
    unallocatedAdvancePaise,
    totalDuePaise: grossDuePaise - unallocatedAdvancePaise,
  };
}

// =============================================================================
// 13. Daily Sales and Purchase Summary
// =============================================================================

export interface DailySalesPurchaseRow {
  dateKey: string;
  salesCount: number;
  salesTaxablePaise: number;
  salesTaxPaise: number;
  salesTotalPaise: number;
  salesCollectedAtCounterPaise: number;
  salesReturnsPaise: number;
  purchasesCount: number;
  purchasesTaxablePaise: number;
  purchasesTaxPaise: number;
  purchasesTotalPaise: number;
  purchasesPaidAtReceiptPaise: number;
  purchaseReturnsPaise: number;
  netSalesMinusPurchasesPaise: number;
}

export interface DailySalesPurchaseSummaryReport {
  bounds: DateBounds;
  rows: DailySalesPurchaseRow[];
  totalSalesPaise: number;
  totalSalesReturnsPaise: number;
  totalPurchasesPaise: number;
  totalPurchaseReturnsPaise: number;
}

export async function getDailySalesAndPurchaseSummaryReport(
  filter: FinancialReportFilter,
): Promise<DailySalesPurchaseSummaryReport> {
  assertTenantAccess(filter.tenantId, "Reports", "view");
  const bounds = resolveReportDateBounds(filter);

  const [sales, purchases, salesReturns, purchaseReturns] = await Promise.all([
    localDb.sales.where("tenantId").equals(filter.tenantId).toArray(),
    localDb.purchases.where("tenantId").equals(filter.tenantId).toArray(),
    localDb
      .table<SalesReturnRecord>("salesReturns")
      .where("tenantId")
      .equals(filter.tenantId)
      .toArray(),
    localDb
      .table<PurchaseReturnRecord>("purchaseReturns")
      .where("tenantId")
      .equals(filter.tenantId)
      .toArray(),
  ]);

  const byDate = new Map<string, DailySalesPurchaseRow>();
  const ensureRow = (dateKey: string): DailySalesPurchaseRow => {
    const existing = byDate.get(dateKey);
    if (existing) return existing;
    const row: DailySalesPurchaseRow = {
      dateKey,
      salesCount: 0,
      salesTaxablePaise: 0,
      salesTaxPaise: 0,
      salesTotalPaise: 0,
      salesCollectedAtCounterPaise: 0,
      salesReturnsPaise: 0,
      purchasesCount: 0,
      purchasesTaxablePaise: 0,
      purchasesTaxPaise: 0,
      purchasesTotalPaise: 0,
      purchasesPaidAtReceiptPaise: 0,
      purchaseReturnsPaise: 0,
      netSalesMinusPurchasesPaise: 0,
    };
    byDate.set(dateKey, row);
    return row;
  };

  for (const s of sales) {
    if (s.status !== "completed" || !isTimestampWithin(s.saleDate, bounds)) continue;
    if (filter.customerId && s.customerId !== filter.customerId) continue;
    if (
      filter.paymentMethod &&
      filter.paymentMethod !== "all" &&
      s.paymentMethod !== filter.paymentMethod
    ) {
      continue;
    }
    const row = ensureRow(formatIstDateKey(s.saleDate));
    row.salesCount += 1;
    row.salesTaxablePaise +=
      s.taxableValuePaise ?? Math.max(0, s.subtotalPaise - s.discountPaise);
    row.salesTaxPaise += s.taxPaise;
    row.salesTotalPaise += s.totalPaise;
    row.salesCollectedAtCounterPaise += s.paidPaise;
  }

  for (const p of purchases) {
    if (p.status !== "completed" || !isTimestampWithin(p.purchaseDate, bounds)) continue;
    if (filter.supplierId && p.supplierId !== filter.supplierId) continue;
    const row = ensureRow(formatIstDateKey(p.purchaseDate));
    row.purchasesCount += 1;
    row.purchasesTaxablePaise +=
      p.taxableValuePaise ?? Math.max(0, p.subtotalPaise - p.discountPaise);
    row.purchasesTaxPaise += p.taxPaise;
    row.purchasesTotalPaise += p.totalPaise;
    row.purchasesPaidAtReceiptPaise += p.paidPaise;
  }

  for (const sr of salesReturns) {
    if (sr.status !== "completed" || !isDateWithin(sr.returnDate, bounds)) continue;
    if (filter.customerId && sr.customerId !== filter.customerId) continue;
    ensureRow(sr.returnDate).salesReturnsPaise += sr.totalReturnPaise;
  }

  for (const pr of purchaseReturns) {
    if (pr.status !== "completed" || !isDateWithin(pr.returnDate, bounds)) continue;
    if (filter.supplierId && pr.supplierId !== filter.supplierId) continue;
    ensureRow(pr.returnDate).purchaseReturnsPaise += pr.totalReturnPaise;
  }

  const rows = Array.from(byDate.values())
    .map((r) => ({
      ...r,
      netSalesMinusPurchasesPaise:
        r.salesTotalPaise -
        r.salesReturnsPaise -
        (r.purchasesTotalPaise - r.purchaseReturnsPaise),
    }))
    .sort((a, b) => b.dateKey.localeCompare(a.dateKey));

  return {
    bounds,
    rows,
    totalSalesPaise: rows.reduce((s, r) => s + r.salesTotalPaise, 0),
    totalSalesReturnsPaise: rows.reduce((s, r) => s + r.salesReturnsPaise, 0),
    totalPurchasesPaise: rows.reduce((s, r) => s + r.purchasesTotalPaise, 0),
    totalPurchaseReturnsPaise: rows.reduce((s, r) => s + r.purchaseReturnsPaise, 0),
  };
}

// =============================================================================
// 14. Gross Profit and Margin Report
// =============================================================================

export interface GrossProfitMedicineRow {
  medicineId: string;
  medicineName: string;
  quantitySold: number;
  quantityReturnedRestocked: number;
  netQuantity: number;
  netRevenueExclTaxPaise: number;
  netCogsPaise: number;
  grossProfitPaise: number;
  marginBps: number;
}

export interface GrossProfitMarginReport {
  bounds: DateBounds;
  rows: GrossProfitMedicineRow[];
  totalRevenueExclTaxPaise: number;
  totalCogsPaise: number;
  totalGrossProfitPaise: number;
  overallMarginBps: number;
}

export async function getGrossProfitMarginReport(
  filter: FinancialReportFilter,
): Promise<GrossProfitMarginReport> {
  assertTenantAccess(filter.tenantId, "Reports", "view");
  const bounds = resolveReportDateBounds(filter);

  const [sales, saleItems, batches, salesReturns] = await Promise.all([
    localDb.sales.where("tenantId").equals(filter.tenantId).toArray(),
    localDb.saleItems.where("tenantId").equals(filter.tenantId).toArray(),
    localDb.batches.where("tenantId").equals(filter.tenantId).toArray(),
    localDb
      .table<SalesReturnRecord>("salesReturns")
      .where("tenantId")
      .equals(filter.tenantId)
      .toArray(),
  ]);

  const batchMap = new Map<string, BatchRecord>(batches.map((b) => [b.id, b]));
  const saleItemMap = new Map<string, SaleItemRecord>(
    saleItems.map((item) => [item.id, item]),
  );
  for (const s of sales) {
    for (const item of s.items) {
      if (!saleItemMap.has(item.id)) {
        saleItemMap.set(item.id, item);
      }
    }
  }
  const map = new Map<string, GrossProfitMedicineRow>();
  const ensure = (medicineId: string, medicineName: string) => {
    const existing = map.get(medicineId);
    if (existing) return existing;
    const row: GrossProfitMedicineRow = {
      medicineId,
      medicineName,
      quantitySold: 0,
      quantityReturnedRestocked: 0,
      netQuantity: 0,
      netRevenueExclTaxPaise: 0,
      netCogsPaise: 0,
      grossProfitPaise: 0,
      marginBps: 0,
    };
    map.set(medicineId, row);
    return row;
  };

  for (const sale of sales) {
    if (sale.status !== "completed" || !isTimestampWithin(sale.saleDate, bounds)) {
      continue;
    }
    if (filter.customerId && sale.customerId !== filter.customerId) continue;
    for (const item of sale.items) {
      const row = ensure(item.medicineId, item.medicineName);
      const batch = batchMap.get(item.batchId);
      const rev =
        item.taxableValuePaise ??
        Math.max(0, item.lineTotalPaise - item.taxPaise);
      const cogs = item.quantity * (batch?.purchasePaise ?? 0);
      row.quantitySold += item.quantity;
      row.netQuantity += item.quantity;
      row.netRevenueExclTaxPaise += rev;
      row.netCogsPaise += cogs;
    }
  }

  for (const sr of salesReturns) {
    if (sr.status !== "completed" || !isDateWithin(sr.returnDate, bounds)) continue;
    if (filter.customerId && sr.customerId !== filter.customerId) continue;
    for (const ri of sr.items) {
      const row = ensure(ri.medicineId, ri.medicineName);
      const batch = batchMap.get(ri.batchId);
      const origItem = saleItemMap.get(ri.saleItemId);
      let returnExclTaxPaise = ri.returnAmountPaise;
      if (origItem && origItem.lineTotalPaise > 0) {
        const returnTaxPaise = Math.min(
          ri.returnAmountPaise,
          Math.round(
            (ri.returnAmountPaise * origItem.taxPaise) / origItem.lineTotalPaise,
          ),
        );
        returnExclTaxPaise = ri.returnAmountPaise - returnTaxPaise;
      }
      row.netRevenueExclTaxPaise -= returnExclTaxPaise;
      if (ri.restockable && batch) {
        row.quantityReturnedRestocked += ri.quantity;
        row.netQuantity -= ri.quantity;
        row.netCogsPaise -= ri.quantity * batch.purchasePaise;
      }
    }
  }

  const rows = Array.from(map.values())
    .map((r) => {
      const gp = r.netRevenueExclTaxPaise - r.netCogsPaise;
      return {
        ...r,
        grossProfitPaise: gp,
        marginBps:
          r.netRevenueExclTaxPaise > 0
            ? Math.round((gp * 10000) / r.netRevenueExclTaxPaise)
            : 0,
      };
    })
    .sort((a, b) => b.grossProfitPaise - a.grossProfitPaise);

  const totalRevenueExclTaxPaise = rows.reduce(
    (s, r) => s + r.netRevenueExclTaxPaise,
    0,
  );
  const totalCogsPaise = rows.reduce((s, r) => s + r.netCogsPaise, 0);
  const totalGrossProfitPaise = totalRevenueExclTaxPaise - totalCogsPaise;

  return {
    bounds,
    rows,
    totalRevenueExclTaxPaise,
    totalCogsPaise,
    totalGrossProfitPaise,
    overallMarginBps:
      totalRevenueExclTaxPaise > 0
        ? Math.round((totalGrossProfitPaise * 10000) / totalRevenueExclTaxPaise)
        : 0,
  };
}

// =============================================================================
// 15. Expense Summary Report
// =============================================================================

export interface ExpenseSummaryReport {
  bounds: DateBounds;
  expenses: ExpenseRecord[];
  byCategory: Array<{ category: ExpenseCategory; count: number; totalPaise: number }>;
  byPaymentMethod: Array<{ paymentMethod: PaymentMethod; count: number; totalPaise: number }>;
  totalExpensesPaise: number;
  ledgerExpensesTotalPaise: number;
  variancePaise: number;
}

export async function getExpenseSummaryReport(
  filter: FinancialReportFilter,
): Promise<ExpenseSummaryReport> {
  assertTenantAccess(filter.tenantId, "Reports", "view");
  const bounds = resolveReportDateBounds(filter);
  const [expenses, { accounts, postedJournals }] = await Promise.all([
    localDb.expenses.where("tenantId").equals(filter.tenantId).toArray(),
    loadAccountsAndPostedJournals(filter.tenantId),
  ]);

  const filtered = expenses
    .filter((e) => {
      if (!isTimestampWithin(e.expenseDate, bounds)) return false;
      if (
        filter.paymentMethod &&
        filter.paymentMethod !== "all" &&
        e.paymentMethod !== filter.paymentMethod
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => b.expenseDate - a.expenseDate);

  const catMap = new Map<ExpenseCategory, { count: number; totalPaise: number }>();
  const payMap = new Map<PaymentMethod, { count: number; totalPaise: number }>();
  let totalExpensesPaise = 0;

  for (const exp of filtered) {
    totalExpensesPaise += exp.amountPaise;
    const c = catMap.get(exp.category) ?? { count: 0, totalPaise: 0 };
    c.count += 1;
    c.totalPaise += exp.amountPaise;
    catMap.set(exp.category, c);

    const p = payMap.get(exp.paymentMethod) ?? { count: 0, totalPaise: 0 };
    p.count += 1;
    p.totalPaise += exp.amountPaise;
    payMap.set(exp.paymentMethod, p);
  }

  const operatingExpAccountIds = new Set(
    accounts
      .filter((a) => a.subType === "operating_expense")
      .map((a) => a.id),
  );
  const expenseById = new Map(expenses.map((e) => [e.id, e]));
  const journalById = new Map(postedJournals.map((j) => [j.id, j]));
  const cashOrBankCodes = new Set(["1010", "1020"]);

  const entryMatchesPaymentFilter = (entry: JournalEntryRecord): boolean => {
    if (!filter.paymentMethod || filter.paymentMethod === "all") return true;

    const linkedExpense =
      entry.sourceType === "expense" && entry.sourceId
        ? expenseById.get(entry.sourceId)
        : entry.sourceType === "reversal" && entry.reversedEntryId
          ? (() => {
              const orig = journalById.get(entry.reversedEntryId);
              return orig?.sourceType === "expense" && orig.sourceId
                ? expenseById.get(orig.sourceId)
                : undefined;
            })()
          : undefined;

    if (linkedExpense) {
      const targetCode = getSettlementAccountCode(filter.paymentMethod);
      const entrySettlementCode = entry.lines.find((l) =>
        cashOrBankCodes.has(l.accountCode),
      )?.accountCode;
      if (filter.paymentMethod === "credit") {
        return entrySettlementCode === undefined && linkedExpense.paymentMethod === "credit";
      }
      if (entry.status === "reversed" || entry.sourceType === "reversal") {
        return entrySettlementCode === targetCode;
      }
      return (
        linkedExpense.paymentMethod === filter.paymentMethod &&
        entrySettlementCode === targetCode
      );
    }

    const entrySettlementCode = entry.lines.find((l) =>
      cashOrBankCodes.has(l.accountCode),
    )?.accountCode;
    if (filter.paymentMethod === "credit") {
      return entrySettlementCode === undefined;
    }
    return entrySettlementCode === getSettlementAccountCode(filter.paymentMethod);
  };

  let ledgerExpensesTotalPaise = 0;
  for (const entry of postedJournals) {
    if (!isDateWithin(entry.entryDate, bounds)) continue;
    if (!entryMatchesPaymentFilter(entry)) continue;
    for (const line of entry.lines) {
      if (operatingExpAccountIds.has(line.accountId)) {
        ledgerExpensesTotalPaise += line.debitPaise - line.creditPaise;
      }
    }
  }

  return {
    bounds,
    expenses: filtered,
    byCategory: Array.from(catMap.entries()).map(([category, v]) => ({
      category,
      ...v,
    })),
    byPaymentMethod: Array.from(payMap.entries()).map(([paymentMethod, v]) => ({
      paymentMethod,
      ...v,
    })),
    totalExpensesPaise,
    ledgerExpensesTotalPaise,
    variancePaise: totalExpensesPaise - ledgerExpensesTotalPaise,
  };
}

// =============================================================================
// 16. Stock Valuation Report (Active Sellable vs Expired vs Recalled)
// =============================================================================

export interface StockValuationBatchRow {
  batchId: string;
  medicineId: string;
  medicineName: string;
  batchNumber: string;
  expiryMonth: number;
  expiryYear: number;
  quantity: number;
  purchasePaise: number;
  mrpPaise: number;
  costValuePaise: number;
  mrpValuePaise: number;
  classification: "sellable" | "expired" | "quarantined_or_recalled";
  statusLabel: string;
  movementConsistent: boolean;
  movementVariance: number;
}

export interface StockValuationReport {
  asOfDate: string;
  rows: StockValuationBatchRow[];
  sellableUnits: number;
  sellableCostPaise: number;
  sellableMrpPaise: number;
  unrealizedMarginPaise: number;
  expiredUnits: number;
  expiredCostPaise: number;
  recalledOrQuarantinedUnits: number;
  recalledOrQuarantinedCostPaise: number;
  totalGrossCostPaise: number;
  negativeStockBatches: number;
  mismatchedStockBatches: number;
}

export async function getStockValuationReport(
  filter: FinancialReportFilter,
): Promise<StockValuationReport> {
  assertTenantAccess(filter.tenantId, "Reports", "view");
  const asOfIso = filter.asOfDate?.trim() || filter.endDate?.trim() || formatIstDateKey();
  const istNow = getIstDateParts();
  const [y, m, d] = isValidIsoDateKey(asOfIso)
    ? asOfIso.split("-").map(Number)
    : [istNow.year, istNow.month, istNow.day];
  const refMs = Date.UTC(y, m - 1, d, 12, 0, 0) - IST_OFFSET_MS;

  const [batches, medicines, stockRecon] = await Promise.all([
    localDb.batches.where("tenantId").equals(filter.tenantId).toArray(),
    localDb.medicines.where("tenantId").equals(filter.tenantId).toArray(),
    reconcileTenantStock(filter.tenantId),
  ]);

  const medMap = new Map<string, MedicineRecord>(medicines.map((x) => [x.id, x]));
  const reconMap = new Map(stockRecon.rows.map((r) => [r.batchId, r]));

  const rows: StockValuationBatchRow[] = [];
  let sellableUnits = 0;
  let sellableCostPaise = 0;
  let sellableMrpPaise = 0;
  let expiredUnits = 0;
  let expiredCostPaise = 0;
  let recalledOrQuarantinedUnits = 0;
  let recalledOrQuarantinedCostPaise = 0;
  let negativeStockBatches = 0;

  for (const batch of batches) {
    if (batch.quantity < 0) negativeStockBatches += 1;
    if (batch.quantity === 0) continue;

    const expired = isBatchExpired(batch, refMs);
    const recalled = isBatchRecalled(batch);
    const classification: StockValuationBatchRow["classification"] = expired
      ? "expired"
      : recalled
        ? "quarantined_or_recalled"
        : "sellable";
    const costValue = batch.quantity * batch.purchasePaise;
    const mrpValue = batch.quantity * batch.mrpPaise;
    const recon = reconMap.get(batch.id);

    if (classification === "sellable") {
      sellableUnits += batch.quantity;
      sellableCostPaise += costValue;
      sellableMrpPaise += mrpValue;
    } else if (classification === "expired") {
      expiredUnits += batch.quantity;
      expiredCostPaise += costValue;
    } else {
      recalledOrQuarantinedUnits += batch.quantity;
      recalledOrQuarantinedCostPaise += costValue;
    }

    rows.push({
      batchId: batch.id,
      medicineId: batch.medicineId,
      medicineName: medMap.get(batch.medicineId)?.name ?? "Unknown Medicine",
      batchNumber: batch.batchNumber,
      expiryMonth: batch.expiryMonth,
      expiryYear: batch.expiryYear,
      quantity: batch.quantity,
      purchasePaise: batch.purchasePaise,
      mrpPaise: batch.mrpPaise,
      costValuePaise: costValue,
      mrpValuePaise: mrpValue,
      classification,
      statusLabel: expired
        ? "Expired (Excluded)"
        : recalled
          ? `${batch.status ?? "Blocked"} (Excluded)`
          : "Active Sellable",
      movementConsistent: recon?.consistent ?? true,
      movementVariance: recon?.variance ?? 0,
    });
  }

  rows.sort((a, b) => a.medicineName.localeCompare(b.medicineName));

  return {
    asOfDate: asOfIso,
    rows,
    sellableUnits,
    sellableCostPaise,
    sellableMrpPaise,
    unrealizedMarginPaise: sellableMrpPaise - sellableCostPaise,
    expiredUnits,
    expiredCostPaise,
    recalledOrQuarantinedUnits,
    recalledOrQuarantinedCostPaise,
    totalGrossCostPaise:
      sellableCostPaise + expiredCostPaise + recalledOrQuarantinedCostPaise,
    negativeStockBatches,
    mismatchedStockBatches: stockRecon.mismatchedBatches,
  };
}

// =============================================================================
// 17. Stock Movement Report
// =============================================================================

export interface StockMovementReportRow {
  id: string;
  dateKey: string;
  createdAt: number;
  medicineName: string;
  batchNumber: string;
  type: StockMovementRecord["type"];
  quantityChange: number;
  unitCostPaise: number;
  costValueImpactPaise: number;
  note: string;
}

export interface StockMovementReport {
  bounds: DateBounds;
  rows: StockMovementReportRow[];
  totalInUnits: number;
  totalOutUnits: number;
  mismatchedBatches: number;
}

export async function getStockMovementReport(
  filter: FinancialReportFilter,
): Promise<StockMovementReport> {
  assertTenantAccess(filter.tenantId, "Reports", "view");
  const bounds = resolveReportDateBounds(filter);

  const [movements, medicines, batches, recon] = await Promise.all([
    localDb.stockMovements.where("tenantId").equals(filter.tenantId).toArray(),
    localDb.medicines.where("tenantId").equals(filter.tenantId).toArray(),
    localDb.batches.where("tenantId").equals(filter.tenantId).toArray(),
    reconcileTenantStock(filter.tenantId),
  ]);

  const medMap = new Map<string, MedicineRecord>(medicines.map((x) => [x.id, x]));
  const batchMap = new Map<string, BatchRecord>(batches.map((x) => [x.id, x]));

  let totalInUnits = 0;
  let totalOutUnits = 0;
  const rows: StockMovementReportRow[] = [];

  for (const m of movements) {
    if (!isTimestampWithin(m.createdAt, bounds)) continue;
    const batch = batchMap.get(m.batchId);
    const unitCost = batch?.purchasePaise ?? 0;
    if (m.quantityChange > 0) totalInUnits += m.quantityChange;
    else totalOutUnits += Math.abs(m.quantityChange);

    rows.push({
      id: m.id,
      dateKey: formatIstDateKey(m.createdAt),
      createdAt: m.createdAt,
      medicineName: medMap.get(m.medicineId)?.name ?? m.medicineId,
      batchNumber: batch?.batchNumber ?? m.batchId,
      type: m.type,
      quantityChange: m.quantityChange,
      unitCostPaise: unitCost,
      costValueImpactPaise: m.quantityChange * unitCost,
      note: m.note ?? "",
    });
  }

  rows.sort((a, b) => b.createdAt - a.createdAt);

  return {
    bounds,
    rows,
    totalInUnits,
    totalOutUnits,
    mismatchedBatches: recon.mismatchedBatches,
  };
}

// =============================================================================
// 18. GST Summary & HSN Summary
// =============================================================================

export async function getGstAndHsnReport(
  filter: FinancialReportFilter,
): Promise<GstSummaryReport> {
  assertTenantAccess(filter.tenantId, "Reports", "view");
  const bounds = resolveReportDateBounds(filter);

  const [sales, purchases, gstNotes] = await Promise.all([
    localDb.sales.where("tenantId").equals(filter.tenantId).toArray(),
    localDb.purchases.where("tenantId").equals(filter.tenantId).toArray(),
    localDb.gstNotes.where("tenantId").equals(filter.tenantId).toArray(),
  ]);

  return aggregateGstReport(
    sales.filter((s) => isTimestampWithin(s.saleDate, bounds)),
    purchases.filter((p) => isTimestampWithin(p.purchaseDate, bounds)),
    gstNotes.filter((n) => isDateWithin(n.noteDate, bounds)),
    {
      financialYear: filter.financialYear?.trim() || undefined,
      fromDate: bounds.startDate,
      toDate: bounds.endDate,
    },
  );
}

// =============================================================================
// 19. Credit/Debit Note Summary
// =============================================================================

export interface CreditDebitNoteSummaryReport {
  bounds: DateBounds;
  notes: GstNoteRecord[];
  creditNotesCount: number;
  creditTaxablePaise: number;
  creditTaxPaise: number;
  creditTotalPaise: number;
  debitNotesCount: number;
  debitTaxablePaise: number;
  debitTaxPaise: number;
  debitTotalPaise: number;
}

export async function getCreditDebitNoteSummaryReport(
  filter: FinancialReportFilter,
): Promise<CreditDebitNoteSummaryReport> {
  assertTenantAccess(filter.tenantId, "Reports", "view");
  const bounds = resolveReportDateBounds(filter);

  const allNotes = await localDb.gstNotes
    .where("tenantId")
    .equals(filter.tenantId)
    .toArray();
  const notes = allNotes
    .filter((n) => {
      if (!isDateWithin(n.noteDate, bounds)) return false;
      if (filter.customerId && n.partyType === "customer" && n.partyId !== filter.customerId) {
        return false;
      }
      if (filter.supplierId && n.partyType === "supplier" && n.partyId !== filter.supplierId) {
        return false;
      }
      return true;
    })
    .sort((a, b) => b.noteDate.localeCompare(a.noteDate));

  let creditNotesCount = 0;
  let creditTaxablePaise = 0;
  let creditTaxPaise = 0;
  let creditTotalPaise = 0;
  let debitNotesCount = 0;
  let debitTaxablePaise = 0;
  let debitTaxPaise = 0;
  let debitTotalPaise = 0;

  for (const n of notes) {
    if (n.noteType === "credit_note") {
      creditNotesCount += 1;
      creditTaxablePaise += n.taxableValuePaise;
      creditTaxPaise += n.totalTaxPaise;
      creditTotalPaise += n.totalPaise;
    } else {
      debitNotesCount += 1;
      debitTaxablePaise += n.taxableValuePaise;
      debitTaxPaise += n.totalTaxPaise;
      debitTotalPaise += n.totalPaise;
    }
  }

  return {
    bounds,
    notes,
    creditNotesCount,
    creditTaxablePaise,
    creditTaxPaise,
    creditTotalPaise,
    debitNotesCount,
    debitTaxablePaise,
    debitTaxPaise,
    debitTotalPaise,
  };
}

// =============================================================================
// 20. Payment and Collection Report
// =============================================================================

export interface PaymentCollectionRow {
  id: string;
  dateKey: string;
  source: "sale_counter" | "customer_receipt" | "supplier_payment" | "purchase_direct" | "refund_or_reversal";
  partyName: string;
  referenceNumber: string;
  paymentMethod: PaymentMethod;
  inflowPaise: number;
  outflowPaise: number;
}

export interface PaymentAndCollectionReport {
  bounds: DateBounds;
  rows: PaymentCollectionRow[];
  byPaymentMethod: Array<{
    paymentMethod: PaymentMethod;
    inflowPaise: number;
    outflowPaise: number;
    netPaise: number;
  }>;
  totalCollectedPaise: number;
  totalDisbursedPaise: number;
  netCollectionPaise: number;
  allocationIntegrityIssues: number;
}

export async function getPaymentAndCollectionReport(
  filter: FinancialReportFilter,
): Promise<PaymentAndCollectionReport> {
  assertTenantAccess(filter.tenantId, "Reports", "view");
  const bounds = resolveReportDateBounds(filter);

  const [sales, purchases, salesReturns, ledger, allocations] = await Promise.all([
    localDb.sales.where("tenantId").equals(filter.tenantId).toArray(),
    localDb.purchases.where("tenantId").equals(filter.tenantId).toArray(),
    localDb
      .table<SalesReturnRecord>("salesReturns")
      .where("tenantId")
      .equals(filter.tenantId)
      .toArray(),
    localDb
      .table<PaymentLedgerRecord>("paymentLedger")
      .where("tenantId")
      .equals(filter.tenantId)
      .toArray(),
    localDb.paymentAllocations.where("tenantId").equals(filter.tenantId).toArray(),
  ]);

  const saleMap = new Map(sales.map((s) => [s.id, s]));

  const rows: PaymentCollectionRow[] = [];

  for (const s of sales) {
    if (s.status !== "completed" || s.paidPaise <= 0 || !isTimestampWithin(s.saleDate, bounds)) {
      continue;
    }
    if (filter.customerId && s.customerId !== filter.customerId) continue;
    if (
      filter.paymentMethod &&
      filter.paymentMethod !== "all" &&
      s.paymentMethod !== filter.paymentMethod
    ) {
      continue;
    }
    rows.push({
      id: `sale-${s.id}`,
      dateKey: formatIstDateKey(s.saleDate),
      source: "sale_counter",
      partyName: s.customerName,
      referenceNumber: s.invoiceNumber,
      paymentMethod: s.paymentMethod,
      inflowPaise: s.paidPaise,
      outflowPaise: 0,
    });
  }

  for (const p of purchases) {
    if (
      p.status !== "completed" ||
      p.paidPaise <= 0 ||
      !isTimestampWithin(p.purchaseDate, bounds)
    ) {
      continue;
    }
    if (filter.supplierId && p.supplierId !== filter.supplierId) continue;
    const purchasePayMethod = p.paymentMethod ?? "cash";
    if (
      filter.paymentMethod &&
      filter.paymentMethod !== "all" &&
      purchasePayMethod !== filter.paymentMethod
    ) {
      continue;
    }
    rows.push({
      id: `pur-${p.id}`,
      dateKey: formatIstDateKey(p.purchaseDate),
      source: "purchase_direct",
      partyName: p.supplierName,
      referenceNumber: p.invoiceNumber,
      paymentMethod: purchasePayMethod,
      inflowPaise: 0,
      outflowPaise: p.paidPaise,
    });
  }

  for (const sr of salesReturns) {
    if (
      sr.status !== "completed" ||
      Boolean(sr.customerId) ||
      sr.refundMethod === "credit" ||
      !isDateWithin(sr.returnDate, bounds)
    ) {
      continue;
    }
    if (filter.customerId || filter.supplierId) continue;
    if (
      filter.paymentMethod &&
      filter.paymentMethod !== "all" &&
      sr.refundMethod !== filter.paymentMethod
    ) {
      continue;
    }
    const origSale = saleMap.get(sr.saleId);
    let refundOutflowPaise = sr.totalReturnPaise;
    if (origSale) {
      const priorReturns = salesReturns.filter(
        (other) =>
          other.saleId === origSale.id &&
          other.status === "completed" &&
          (other.createdAt < sr.createdAt ||
            (other.createdAt === sr.createdAt && other.id < sr.id)),
      );
      const priorAllocs = allocations.filter(
        (a) =>
          a.targetType === "sale" &&
          a.targetId === origSale.id &&
          a.createdAt <= sr.createdAt,
      );
      const preBalance = deriveSaleBalance(origSale, priorReturns, priorAllocs);
      const dueReduction = Math.min(preBalance.duePaise, sr.totalReturnPaise);
      refundOutflowPaise = sr.totalReturnPaise - dueReduction;
    }
    if (refundOutflowPaise <= 0) continue;
    rows.push({
      id: `walkin-sr-${sr.id}`,
      dateKey: sr.returnDate,
      source: "refund_or_reversal",
      partyName: sr.customerName || "Walk-in",
      referenceNumber: sr.invoiceNumber,
      paymentMethod: sr.refundMethod,
      inflowPaise: 0,
      outflowPaise: refundOutflowPaise,
    });
  }

  let allocationIntegrityIssues = 0;

  for (const entry of ledger) {
    if (
      entry.entryType === "customer_opening_balance" ||
      entry.entryType === "customer_opening_adjustment" ||
      entry.entryType === "supplier_opening_balance" ||
      entry.entryType === "supplier_opening_adjustment" ||
      entry.entryType === "sales_return_credit" ||
      entry.entryType === "purchase_return_credit"
    ) {
      continue;
    }
    if (
      entry.entryType === "customer_receipt" ||
      entry.entryType === "supplier_payment"
    ) {
      if (entry.allocatedPaise + entry.advancePaise !== entry.amountPaise) {
        allocationIntegrityIssues += 1;
      }
    }
    if (!isDateWithin(entry.transactionDate, bounds)) continue;
    if (filter.customerId && entry.partyType === "customer" && entry.partyId !== filter.customerId) {
      continue;
    }
    if (filter.supplierId && entry.partyType === "supplier" && entry.partyId !== filter.supplierId) {
      continue;
    }
    if (
      filter.paymentMethod &&
      filter.paymentMethod !== "all" &&
      entry.paymentMethod !== filter.paymentMethod
    ) {
      continue;
    }

    const isInflow =
      entry.entryType === "customer_receipt" ||
      entry.entryType === "supplier_payment_reversal";
    rows.push({
      id: entry.id,
      dateKey: entry.transactionDate,
      source:
        entry.entryType === "customer_receipt"
          ? "customer_receipt"
          : entry.entryType === "supplier_payment"
            ? "supplier_payment"
            : "refund_or_reversal",
      partyName: entry.partyName,
      referenceNumber: entry.referenceNumber || entry.id.slice(0, 8),
      paymentMethod: entry.paymentMethod,
      inflowPaise: isInflow ? entry.amountPaise : 0,
      outflowPaise: isInflow ? 0 : entry.amountPaise,
    });
  }

  rows.sort((a, b) => b.dateKey.localeCompare(a.dateKey));

  const modeMap = new Map<
    PaymentMethod,
    { inflowPaise: number; outflowPaise: number }
  >();
  let totalCollectedPaise = 0;
  let totalDisbursedPaise = 0;

  for (const r of rows) {
    totalCollectedPaise += r.inflowPaise;
    totalDisbursedPaise += r.outflowPaise;
    const prev = modeMap.get(r.paymentMethod) ?? {
      inflowPaise: 0,
      outflowPaise: 0,
    };
    prev.inflowPaise += r.inflowPaise;
    prev.outflowPaise += r.outflowPaise;
    modeMap.set(r.paymentMethod, prev);
  }

  return {
    bounds,
    rows,
    byPaymentMethod: Array.from(modeMap.entries()).map(([paymentMethod, v]) => ({
      paymentMethod,
      inflowPaise: v.inflowPaise,
      outflowPaise: v.outflowPaise,
      netPaise: v.inflowPaise - v.outflowPaise,
    })),
    totalCollectedPaise,
    totalDisbursedPaise,
    netCollectionPaise: totalCollectedPaise - totalDisbursedPaise,
    allocationIntegrityIssues,
  };
}

// =============================================================================
// Source-to-Ledger Financial Integrity Verification
// =============================================================================

export interface LedgerIntegritySummary {
  trialBalanceBalanced: boolean;
  balanceSheetBalanced: boolean;
  stockMovementMismatches: number;
  negativeStockBatches: number;
  paymentAllocationIssues: number;
  unpostedSalesCount: number;
  unpostedPurchasesCount: number;
  customerLedgerArPaise: number;
  customerSubledgerNetPaise: number;
  supplierLedgerApPaise: number;
  supplierSubledgerNetPaise: number;
  inventoryLedgerPaise: number;
  inventoryValuationGrossPaise: number;
  postedJournalCount: number;
  totalDebitPaise: number;
  totalCreditPaise: number;
  trialBalanceDiffPaise: number;
  unpostedRecordsCount: number;
  unbalancedEntries: string[];
  isHealthy: boolean;
  warnings: string[];
}

export async function verifyLedgerIntegrity(
  tenantId: string,
): Promise<LedgerIntegritySummary> {
  assertTenantAccess(tenantId, "Reports", "view");
  const filter: FinancialReportFilter = { tenantId };
  const [
    tb,
    bs,
    stockVal,
    custOut,
    supOut,
    payReport,
    sales,
    purchases,
    journals,
  ] = await Promise.all([
    getTrialBalanceReport(filter),
    getBalanceSheetReport(filter),
    getStockValuationReport(filter),
    getCustomerOutstandingReport(filter),
    getSupplierOutstandingReport(filter),
    getPaymentAndCollectionReport(filter),
    localDb.sales.where("tenantId").equals(tenantId).toArray(),
    localDb.purchases.where("tenantId").equals(tenantId).toArray(),
    localDb.journalEntries.where("tenantId").equals(tenantId).toArray(),
  ]);

  const postedSourceOps = new Set(journals.map((j) => j.operationId));
  const unpostedSalesCount = sales.filter(
    (s) => s.status === "completed" && !postedSourceOps.has(`je:sale:${s.id}`),
  ).length;
  const unpostedPurchasesCount = purchases.filter(
    (p) =>
      p.status === "completed" && !postedSourceOps.has(`je:purchase:${p.id}`),
  ).length;

  const findBsBal = (code: string, side: "asset" | "liability") => {
    const list = side === "asset" ? bs.assets : bs.liabilities;
    return list.find((l) => l.code === code)?.balancePaise ?? 0;
  };

  const arNet =
    findBsBal("1100", "asset") - findBsBal("2210", "liability");
  const apNet =
    findBsBal("2010", "liability") - findBsBal("1410", "asset");
  const invLedger = findBsBal("1200", "asset");

  const postedJournalCount = journals.filter(
    (j) => j.status === "posted" || j.status === "reversed",
  ).length;
  const totalDebitPaise = tb.totalClosingDebitPaise;
  const totalCreditPaise = tb.totalClosingCreditPaise;
  const trialBalanceDiffPaise = Math.abs(totalDebitPaise - totalCreditPaise);
  const unpostedRecordsCount = unpostedSalesCount + unpostedPurchasesCount;
  const unbalancedEntries = journals
    .filter(
      (j) =>
        (j.status === "posted" || j.status === "reversed") &&
        j.totalDebitPaise !== j.totalCreditPaise,
    )
    .map((j) => j.entryNumber);

  const warnings: string[] = [];
  if (!tb.isBalanced) {
    warnings.push(
      `Trial Balance is out of balance by ${(trialBalanceDiffPaise / 100).toFixed(2)} INR.`,
    );
  }
  if (!bs.isBalanced) {
    warnings.push("Balance Sheet Assets do not equal Liabilities + Equity.");
  }
  if (unbalancedEntries.length > 0) {
    warnings.push(
      `${unbalancedEntries.length} posted journal voucher(s) are unbalanced (${unbalancedEntries.join(", ")}).`,
    );
  }
  if (unpostedRecordsCount > 0) {
    warnings.push(
      `${unpostedRecordsCount} historical operational record(s) have no journal voucher yet. Run Historical Ledger Backfill.`,
    );
  }
  if (stockVal.mismatchedStockBatches > 0) {
    warnings.push(
      `${stockVal.mismatchedStockBatches} batch(es) show a stock movement vs quantity variance.`,
    );
  }
  if (stockVal.negativeStockBatches > 0) {
    warnings.push(
      `${stockVal.negativeStockBatches} batch(es) have negative stock quantity.`,
    );
  }
  if (payReport.allocationIntegrityIssues > 0) {
    warnings.push(
      `${payReport.allocationIntegrityIssues} payment ledger allocation mismatch(es) detected.`,
    );
  }
  if (arNet !== custOut.totalNetOutstandingPaise) {
    warnings.push(
      `Accounts Receivable GL (${(arNet / 100).toFixed(2)} INR) differs from Customer Subledger (${(custOut.totalNetOutstandingPaise / 100).toFixed(2)} INR).`,
    );
  }
  if (apNet !== supOut.totalNetOutstandingPaise) {
    warnings.push(
      `Accounts Payable GL (${(apNet / 100).toFixed(2)} INR) differs from Supplier Subledger (${(supOut.totalNetOutstandingPaise / 100).toFixed(2)} INR).`,
    );
  }
  if (invLedger !== stockVal.totalGrossCostPaise) {
    warnings.push(
      `Inventory GL (${(invLedger / 100).toFixed(2)} INR) differs from Batch Stock Valuation (${(stockVal.totalGrossCostPaise / 100).toFixed(2)} INR).`,
    );
  }

  return {
    trialBalanceBalanced: tb.isBalanced,
    balanceSheetBalanced: bs.isBalanced,
    stockMovementMismatches: stockVal.mismatchedStockBatches,
    negativeStockBatches: stockVal.negativeStockBatches,
    paymentAllocationIssues: payReport.allocationIntegrityIssues,
    unpostedSalesCount,
    unpostedPurchasesCount,
    customerLedgerArPaise: arNet,
    customerSubledgerNetPaise: custOut.totalNetOutstandingPaise,
    supplierLedgerApPaise: apNet,
    supplierSubledgerNetPaise: supOut.totalNetOutstandingPaise,
    inventoryLedgerPaise: invLedger,
    inventoryValuationGrossPaise: stockVal.totalGrossCostPaise,
    postedJournalCount,
    totalDebitPaise,
    totalCreditPaise,
    trialBalanceDiffPaise,
    unpostedRecordsCount,
    unbalancedEntries,
    isHealthy: warnings.length === 0,
    warnings,
  };
}

// =============================================================================
// Shared CSV Formatting Helper for Financial Reports (Formula-Safe)
// =============================================================================

const paiseToInrStr = (p: number) => (p / 100).toFixed(2);

export function buildTrialBalanceCsv(report: TrialBalanceReport): string {
  return buildSafeCsv(
    [
      "Code",
      "Account",
      "Group",
      "Opening Dr (₹)",
      "Opening Cr (₹)",
      "Period Dr (₹)",
      "Period Cr (₹)",
      "Closing Dr (₹)",
      "Closing Cr (₹)",
    ],
    report.rows.map((r) => [
      r.code,
      r.name,
      r.group,
      paiseToInrStr(r.openingDebitPaise),
      paiseToInrStr(r.openingCreditPaise),
      paiseToInrStr(r.periodDebitPaise),
      paiseToInrStr(r.periodCreditPaise),
      paiseToInrStr(r.closingDebitPaise),
      paiseToInrStr(r.closingCreditPaise),
    ]),
    { alwaysQuote: true },
  );
}

export function buildProfitAndLossCsv(report: ProfitAndLossReport): string {
  const rows = [
    ...report.incomeLines.map((l) => [
      "Income",
      l.code,
      l.name,
      paiseToInrStr(l.netAmountPaise),
    ]),
    ...report.cogsLines.map((l) => [
      "COGS",
      l.code,
      l.name,
      paiseToInrStr(l.netAmountPaise),
    ]),
    ["Summary", "", "Gross Profit", paiseToInrStr(report.grossProfitPaise)],
    ...report.expenseLines.map((l) => [
      "Operating Expense",
      l.code,
      l.name,
      paiseToInrStr(l.netAmountPaise),
    ]),
    ["Summary", "", "Net Profit", paiseToInrStr(report.netProfitPaise)],
  ];
  return buildSafeCsv(
    ["Section", "Code", "Account", "Amount (₹)"],
    rows,
    { alwaysQuote: true },
  );
}

export function buildStockValuationCsv(report: StockValuationReport): string {
  return buildSafeCsv(
    [
      "Medicine",
      "Batch",
      "Expiry",
      "Qty",
      "Cost Rate (₹)",
      "MRP Rate (₹)",
      "Cost Valuation (₹)",
      "MRP Potential (₹)",
      "Classification",
      "Stock Movement Variance",
    ],
    report.rows.map((r) => [
      r.medicineName,
      r.batchNumber,
      `${String(r.expiryMonth).padStart(2, "0")}/${r.expiryYear}`,
      r.quantity,
      paiseToInrStr(r.purchasePaise),
      paiseToInrStr(r.mrpPaise),
      paiseToInrStr(r.costValuePaise),
      paiseToInrStr(r.mrpValuePaise),
      r.statusLabel,
      r.movementVariance,
    ]),
    { alwaysQuote: true },
  );
}
