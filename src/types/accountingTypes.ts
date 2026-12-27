export type AccountGroup =
  | "asset"
  | "liability"
  | "equity"
  | "income"
  | "expense";

export type AccountNormalBalance = "debit" | "credit";

export type AccountSubType =
  | "cash"
  | "bank"
  | "receivable"
  | "inventory"
  | "tax_input"
  | "supplier_advance"
  | "fixed_asset"
  | "payable"
  | "tax_output"
  | "customer_advance"
  | "accrued_liability"
  | "capital"
  | "retained_earnings"
  | "opening_equity"
  | "sales_revenue"
  | "sales_return"
  | "other_income"
  | "cogs"
  | "operating_expense"
  | "discount_allowed"
  | "discount_received"
  | "inventory_adjustment"
  | "round_off";

export interface AccountRecord {
  id: string;
  tenantId: string;
  code: string;
  name: string;
  group: AccountGroup;
  normalBalance: AccountNormalBalance;
  subType: AccountSubType;
  description?: string;
  openingBalancePaise: number;
  isSystem: boolean;
  isActive: boolean;
  createdAt: number;
  updatedAt: number;
  createdBy: string;
}

export type JournalEntryStatus = "draft" | "posted" | "reversed";

export type JournalSourceType =
  | "manual"
  | "opening_balance"
  | "sale"
  | "purchase"
  | "sales_return"
  | "purchase_return"
  | "expense"
  | "payment_receipt"
  | "payment_disbursement"
  | "payment_reversal"
  | "gst_credit_note"
  | "gst_debit_note"
  | "inventory_adjustment"
  | "reversal";

export interface JournalLine {
  id: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  accountGroup: AccountGroup;
  debitPaise: number;
  creditPaise: number;
  description?: string;
  partyType?: "customer" | "supplier";
  partyId?: string;
  partyName?: string;
}

export interface JournalEntryRecord {
  id: string;
  tenantId: string;
  operationId: string;
  entryNumber: string;
  entryDate: string; // YYYY-MM-DD
  financialYear: string; // e.g., 2026-27
  sourceType: JournalSourceType;
  sourceId?: string;
  referenceNumber?: string;
  narration: string;
  lines: JournalLine[];
  totalDebitPaise: number;
  totalCreditPaise: number;
  status: JournalEntryStatus;
  reversedEntryId?: string;
  reversalEntryId?: string;
  reversalReason?: string;
  reversedAt?: number;
  reversedBy?: string;
  postedAt?: number;
  postedBy?: string;
  createdAt: number;
  updatedAt: number;
  createdBy: string;
}

export type ReconciliationBookType = "bank" | "cash";
export type ReconciliationStatus = "open" | "closed";
export type BankStatementLineStatus =
  | "unmatched"
  | "partially_matched"
  | "matched";

export interface ReconciliationRecord {
  id: string;
  tenantId: string;
  operationId: string;
  accountId: string;
  accountName: string;
  bookType: ReconciliationBookType;
  periodStart: string; // YYYY-MM-DD
  periodEnd: string; // YYYY-MM-DD
  statementOpeningBalancePaise: number;
  statementClosingBalancePaise: number;
  bookOpeningBalancePaise: number;
  bookClosingBalancePaise: number;
  clearedBalancePaise: number;
  unreconciledDifferencePaise: number;
  matchedCount: number;
  unmatchedCount: number;
  status: ReconciliationStatus;
  closedAt?: number;
  closedBy?: string;
  reopenedAt?: number;
  reopenedBy?: string;
  reopenReason?: string;
  notes?: string;
  createdAt: number;
  updatedAt: number;
  createdBy: string;
}

export interface BankStatementLineRecord {
  id: string;
  tenantId: string;
  reconciliationId: string;
  accountId: string;
  lineDate: string; // YYYY-MM-DD
  description: string;
  referenceNumber?: string;
  debitPaise: number; // Withdrawal / payment out
  creditPaise: number; // Deposit / receipt in
  signedAmountPaise: number; // creditPaise - debitPaise
  balancePaise?: number;
  fingerprint: string;
  matchStatus: BankStatementLineStatus;
  matchedJournalEntryIds: string[];
  matchedAmountPaise: number;
  notes?: string;
  importedAt: number;
  importedBy: string;
  updatedAt: number;
}

export type ReconciliationHistoryAction =
  | "create"
  | "import"
  | "match"
  | "partial_match"
  | "unmatch"
  | "close"
  | "reopen";

export interface ReconciliationHistoryRecord {
  id: string;
  tenantId: string;
  reconciliationId: string;
  action: ReconciliationHistoryAction;
  statementLineId?: string;
  journalEntryIds?: string[];
  amountPaise?: number;
  reason?: string;
  performedBy: string;
  performedByName: string;
  createdAt: number;
}
