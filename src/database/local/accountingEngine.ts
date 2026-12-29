import Dexie from "dexie";
import { localDb } from "./db";
import "./returnsDatabase";
import {
  assertActorMatchesSession,
  assertPermission,
  assertTenantAccess,
} from "./serviceAccess";
import { buildSyncOperation } from "./syncQueueService";
import {
  canManageChartOfAccounts,
  canPostJournalEntry,
  canReverseJournalEntry,
} from "../../app/permissions";
import {
  getIndianFinancialYear,
  isValidIsoDateKey,
} from "../../utils/gst";
import { formatIstDateKey } from "../../utils/format";
import {
  derivePurchaseBalance,
  deriveSaleBalance,
} from "./accountingService";
import type {
  AuditLogRecord,
  BatchRecord,
  ExpenseCategory,
  ExpenseRecord,
  PurchaseItemRecord,
  PurchaseRecord,
  SaleItemRecord,
  SaleRecord,
  StockMovementRecord,
} from "../../types/domain";
import type { GstNoteRecord } from "../../types/complianceTypes";
import type { PaymentLedgerRecord } from "../../types/paymentLedgerTypes";
import type {
  PurchaseReturnItemRecord,
  PurchaseReturnRecord,
  SalesReturnItemRecord,
  SalesReturnRecord,
} from "../../types/returnsTypes";
import type {
  AccountGroup,
  AccountNormalBalance,
  AccountRecord,
  AccountSubType,
  JournalEntryRecord,
  JournalLine,
  JournalSourceType,
} from "../../types/accountingTypes";

export interface DefaultAccountTemplate {
  code: string;
  name: string;
  group: AccountGroup;
  normalBalance: AccountNormalBalance;
  subType: AccountSubType;
  description: string;
}

export const SYSTEM_ACCOUNT_CODES = {
  CASH: "1010",
  BANK: "1020",
  ACCOUNTS_RECEIVABLE: "1100",
  INVENTORY: "1200",
  INPUT_CGST: "1310",
  INPUT_SGST: "1320",
  INPUT_IGST: "1330",
  SUPPLIER_ADVANCES: "1410",
  ACCOUNTS_PAYABLE: "2010",
  OUTPUT_CGST: "2110",
  OUTPUT_SGST: "2120",
  OUTPUT_IGST: "2130",
  CUSTOMER_ADVANCES: "2210",
  OWNER_CAPITAL: "3010",
  OPENING_EQUITY: "3090",
  SALES_REVENUE: "4010",
  SALES_RETURNS: "4020",
  OTHER_INCOME: "4900",
  COGS: "5010",
  PURCHASE_DISCOUNTS: "5020",
  INVENTORY_ADJUSTMENT: "5110",
  RENT_EXPENSE: "5210",
  SALARY_EXPENSE: "5220",
  ELECTRICITY_EXPENSE: "5230",
  TRANSPORT_EXPENSE: "5240",
  MAINTENANCE_EXPENSE: "5250",
  OFFICE_SUPPLIES_EXPENSE: "5260",
  OTHER_EXPENSE: "5270",
  ROUND_OFF: "5900",
} as const;

export const DEFAULT_PHARMACY_COA: DefaultAccountTemplate[] = [
  {
    code: SYSTEM_ACCOUNT_CODES.CASH,
    name: "Cash in Hand",
    group: "asset",
    normalBalance: "debit",
    subType: "cash",
    description: "Store cash drawer and petty cash",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.BANK,
    name: "Bank Account",
    group: "asset",
    normalBalance: "debit",
    subType: "bank",
    description: "Primary pharmacy current bank account (UPI/Card/NEFT)",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.ACCOUNTS_RECEIVABLE,
    name: "Accounts Receivable",
    group: "asset",
    normalBalance: "debit",
    subType: "receivable",
    description: "Customer credit dues and pending receivables",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.INVENTORY,
    name: "Medicine Inventory",
    group: "asset",
    normalBalance: "debit",
    subType: "inventory",
    description: "Stock on hand valued at batch purchase cost",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.INPUT_CGST,
    name: "Input CGST",
    group: "asset",
    normalBalance: "debit",
    subType: "tax_input",
    description: "Recoverable Central GST paid on purchases",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.INPUT_SGST,
    name: "Input SGST",
    group: "asset",
    normalBalance: "debit",
    subType: "tax_input",
    description: "Recoverable State GST paid on purchases",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.INPUT_IGST,
    name: "Input IGST",
    group: "asset",
    normalBalance: "debit",
    subType: "tax_input",
    description: "Recoverable Integrated GST paid on inter-state purchases",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.SUPPLIER_ADVANCES,
    name: "Supplier Advances",
    group: "asset",
    normalBalance: "debit",
    subType: "supplier_advance",
    description: "Advance payments and unadjusted credits with suppliers",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.ACCOUNTS_PAYABLE,
    name: "Accounts Payable",
    group: "liability",
    normalBalance: "credit",
    subType: "payable",
    description: "Outstanding supplier invoice balances",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.OUTPUT_CGST,
    name: "Output CGST",
    group: "liability",
    normalBalance: "credit",
    subType: "tax_output",
    description: "Central GST collected on sales",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.OUTPUT_SGST,
    name: "Output SGST",
    group: "liability",
    normalBalance: "credit",
    subType: "tax_output",
    description: "State GST collected on sales",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.OUTPUT_IGST,
    name: "Output IGST",
    group: "liability",
    normalBalance: "credit",
    subType: "tax_output",
    description: "Integrated GST collected on inter-state sales",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.CUSTOMER_ADVANCES,
    name: "Customer Advances",
    group: "liability",
    normalBalance: "credit",
    subType: "customer_advance",
    description: "Unadjusted customer advances and return credits",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.OWNER_CAPITAL,
    name: "Owner Capital",
    group: "equity",
    normalBalance: "credit",
    subType: "capital",
    description: "Proprietor / partner capital introduced",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.OPENING_EQUITY,
    name: "Opening Balance Offset",
    group: "equity",
    normalBalance: "credit",
    subType: "opening_equity",
    description: "Counter-account for opening balance and legacy stock migrations",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.SALES_REVENUE,
    name: "Pharmacy Sales Revenue",
    group: "income",
    normalBalance: "credit",
    subType: "sales_revenue",
    description: "Net taxable revenue from medicine and OTC sales",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.SALES_RETURNS,
    name: "Sales Returns & Allowances",
    group: "income",
    normalBalance: "debit",
    subType: "sales_return",
    description: "Contra-revenue for returned sales and credit notes",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.OTHER_INCOME,
    name: "Other Operating Income",
    group: "income",
    normalBalance: "credit",
    subType: "other_income",
    description: "Miscellaneous pharmacy store income",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.COGS,
    name: "Cost of Goods Sold",
    group: "expense",
    normalBalance: "debit",
    subType: "cogs",
    description: "Purchase cost of medicines dispensed and sold",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.PURCHASE_DISCOUNTS,
    name: "Purchase Credits & Discounts",
    group: "expense",
    normalBalance: "credit",
    subType: "discount_received",
    description: "Contra-expense for standalone supplier debit notes",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.INVENTORY_ADJUSTMENT,
    name: "Inventory Adjustments & Write-Offs",
    group: "expense",
    normalBalance: "debit",
    subType: "inventory_adjustment",
    description: "Shrinkage, damage, expiry write-offs, and stock corrections",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.RENT_EXPENSE,
    name: "Shop Rent Expense",
    group: "expense",
    normalBalance: "debit",
    subType: "operating_expense",
    description: "Store lease and premises rent",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.SALARY_EXPENSE,
    name: "Staff Salaries",
    group: "expense",
    normalBalance: "debit",
    subType: "operating_expense",
    description: "Pharmacist and store staff payroll",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.ELECTRICITY_EXPENSE,
    name: "Electricity & Utilities",
    group: "expense",
    normalBalance: "debit",
    subType: "operating_expense",
    description: "Power, cold-chain refrigeration, water, internet",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.TRANSPORT_EXPENSE,
    name: "Freight & Transport",
    group: "expense",
    normalBalance: "debit",
    subType: "operating_expense",
    description: "Delivery, courier, and distributor freight",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.MAINTENANCE_EXPENSE,
    name: "Repairs & Maintenance",
    group: "expense",
    normalBalance: "debit",
    subType: "operating_expense",
    description: "Store equipment and fixture upkeep",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.OFFICE_SUPPLIES_EXPENSE,
    name: "Office & Store Supplies",
    group: "expense",
    normalBalance: "debit",
    subType: "operating_expense",
    description: "Thermal paper, bags, labels, stationery",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.OTHER_EXPENSE,
    name: "General Operating Expenses",
    group: "expense",
    normalBalance: "debit",
    subType: "operating_expense",
    description: "Miscellaneous operating costs",
  },
  {
    code: SYSTEM_ACCOUNT_CODES.ROUND_OFF,
    name: "Round Off Adjustment",
    group: "expense",
    normalBalance: "debit",
    subType: "round_off",
    description: "CGST Sec. 170 invoice rounding difference",
  },
];

export function systemAccountId(tenantId: string, code: string): string {
  return `coa:${tenantId}:${code}`;
}

export function defaultNormalBalanceForGroup(group: AccountGroup): AccountNormalBalance {
  return group === "asset" || group === "expense" ? "debit" : "credit";
}

function assertNonNegInt(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer in paise.`);
  }
  return value;
}

export function getExpenseAccountCode(category: ExpenseCategory): string {
  switch (category) {
    case "rent":
      return SYSTEM_ACCOUNT_CODES.RENT_EXPENSE;
    case "salary":
      return SYSTEM_ACCOUNT_CODES.SALARY_EXPENSE;
    case "electricity":
      return SYSTEM_ACCOUNT_CODES.ELECTRICITY_EXPENSE;
    case "transport":
      return SYSTEM_ACCOUNT_CODES.TRANSPORT_EXPENSE;
    case "maintenance":
      return SYSTEM_ACCOUNT_CODES.MAINTENANCE_EXPENSE;
    case "office_supplies":
      return SYSTEM_ACCOUNT_CODES.OFFICE_SUPPLIES_EXPENSE;
    default:
      return SYSTEM_ACCOUNT_CODES.OTHER_EXPENSE;
  }
}

export function getSettlementAccountCode(paymentMethod?: string): string {
  if (
    paymentMethod === "upi" ||
    paymentMethod === "card" ||
    paymentMethod === "bank_transfer"
  ) {
    return SYSTEM_ACCOUNT_CODES.BANK;
  }
  if (paymentMethod === "credit") {
    return SYSTEM_ACCOUNT_CODES.ACCOUNTS_PAYABLE;
  }
  return SYSTEM_ACCOUNT_CODES.CASH;
}

function buildAccountFromTemplate(
  tenantId: string,
  tpl: DefaultAccountTemplate,
  actorId: string,
  now: number,
): AccountRecord {
  return {
    id: systemAccountId(tenantId, tpl.code),
    tenantId,
    code: tpl.code,
    name: tpl.name,
    group: tpl.group,
    normalBalance: tpl.normalBalance,
    subType: tpl.subType,
    description: tpl.description,
    openingBalancePaise: 0,
    isSystem: true,
    isActive: true,
    createdAt: now,
    updatedAt: now,
    createdBy: actorId,
  };
}

/**
 * Ensures all default pharmacy COA accounts exist inside an open Dexie transaction
 * containing `localDb.accounts`. Does NOT enqueue sync items by default so
 * operational sales/purchases don't flood syncQueue batches.
 */
export async function ensureDefaultAccountsInTx(
  tenantId: string,
  actorId: string,
  now = Date.now(),
  queueSync = false,
): Promise<Map<string, AccountRecord>> {
  const existing = await localDb.accounts
    .where("tenantId")
    .equals(tenantId)
    .toArray();
  const byCode = new Map<string, AccountRecord>();
  for (const acc of existing) {
    byCode.set(acc.code, acc);
  }

  const missing: AccountRecord[] = [];
  for (const tpl of DEFAULT_PHARMACY_COA) {
    if (!byCode.has(tpl.code)) {
      const created = buildAccountFromTemplate(tenantId, tpl, actorId, now);
      byCode.set(tpl.code, created);
      missing.push(created);
    }
  }

  if (missing.length > 0) {
    await localDb.accounts.bulkAdd(missing);
    if (queueSync) {
      await localDb.syncQueue.bulkAdd(
        missing.map((acc) =>
          buildSyncOperation({
            tenantId,
            entity: "account",
            recordId: acc.id,
            operation: "create",
            payload: acc,
            actorId,
            createdAt: now,
          }),
        ),
      );
    }
  }

  return byCode;
}

export async function ensureDefaultChartOfAccounts(
  tenantId: string,
  actorId?: string,
): Promise<AccountRecord[]> {
  const access = assertTenantAccess(tenantId, "Accounting", "view");
  const effectiveActor = actorId?.trim() || access.userId;
  const now = Date.now();
  const canSyncCoa = canManageChartOfAccounts(access.role);

  await localDb.transaction(
    "rw",
    [localDb.accounts, localDb.syncQueue],
    async () => {
      await ensureDefaultAccountsInTx(tenantId, effectiveActor, now, canSyncCoa);
    },
  );

  return getChartOfAccounts(tenantId);
}

export async function getChartOfAccounts(
  tenantId: string,
): Promise<AccountRecord[]> {
  assertTenantAccess(tenantId, "Accounting", "view");
  const rows = await localDb.accounts
    .where("tenantId")
    .equals(tenantId)
    .toArray();
  return rows.sort((a, b) => a.code.localeCompare(b.code));
}

export interface CreateAccountInput {
  tenantId: string;
  code: string;
  name: string;
  group: AccountGroup;
  normalBalance?: AccountNormalBalance;
  subType: AccountSubType;
  description?: string;
  openingBalancePaise?: number;
  openingDate?: string;
  createdBy: string;
}

export async function createAccount(
  input: CreateAccountInput,
): Promise<AccountRecord> {
  const access = assertTenantAccess(input.tenantId, "Accounting", "manage");
  assertPermission(
    canManageChartOfAccounts(access.role),
    "Only owner, manager, or accountant can manage the Chart of Accounts.",
  );
  assertActorMatchesSession(access, input.createdBy, "account creation");

  const code = input.code.trim().toUpperCase();
  const name = input.name.trim();
  if (!/^[A-Z0-9_-]{3,16}$/.test(code)) {
    throw new Error("Account code must be 3–16 alphanumeric characters.");
  }
  if (!name) {
    throw new Error("Account name is required.");
  }
  const openingPaise = assertNonNegInt(
    input.openingBalancePaise ?? 0,
    "Opening balance",
  );
  const openingDate = input.openingDate?.trim() || formatIstDateKey();
  if (openingPaise > 0 && !isValidIsoDateKey(openingDate)) {
    throw new Error("Opening balance date must be a valid YYYY-MM-DD date.");
  }

  const normalBalance =
    input.normalBalance ?? defaultNormalBalanceForGroup(input.group);
  const now = Date.now();
  const accountId = crypto.randomUUID();

  let createdAccount!: AccountRecord;

  await localDb.transaction(
    "rw",
    [localDb.accounts, localDb.journalEntries, localDb.auditLogs, localDb.syncQueue],
    async () => {
      const byCode = await ensureDefaultAccountsInTx(
        access.tenantId,
        access.userId,
        now,
        true,
      );
      if (byCode.has(code)) {
        throw new Error(`Account code "${code}" already exists.`);
      }

      createdAccount = {
        id: accountId,
        tenantId: access.tenantId,
        code,
        name,
        group: input.group,
        normalBalance,
        subType: input.subType,
        description: input.description?.trim() || undefined,
        openingBalancePaise: openingPaise,
        isSystem: false,
        isActive: true,
        createdAt: now,
        updatedAt: now,
        createdBy: access.userId,
      };

      await localDb.accounts.add(createdAccount);
      await localDb.syncQueue.add(
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "account",
          recordId: createdAccount.id,
          operation: "create",
          payload: createdAccount,
          actorId: access.userId,
          createdAt: now,
        }),
      );

      const audit: AuditLogRecord = {
        id: crypto.randomUUID(),
        tenantId: access.tenantId,
        entity: "account",
        entityId: createdAccount.id,
        action: "create",
        description: `Created account ${code} ${name} (${input.group}).`,
        performedBy: access.userId,
        performedByName: access.role,
        createdAt: now,
        metadata: {
          code,
          name,
          group: input.group,
          openingBalancePaise: openingPaise,
        },
      };
      await localDb.auditLogs.add(audit);
      await localDb.syncQueue.add(
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "auditLog",
          recordId: audit.id,
          operation: "create",
          payload: audit,
          actorId: access.userId,
          createdAt: now,
        }),
      );

      if (openingPaise > 0) {
        const offsetAcc = byCode.get(SYSTEM_ACCOUNT_CODES.OPENING_EQUITY)!;
        const debitLine =
          normalBalance === "debit"
            ? { account: createdAccount, amount: openingPaise }
            : { account: offsetAcc, amount: openingPaise };
        const creditLine =
          normalBalance === "debit"
            ? { account: offsetAcc, amount: openingPaise }
            : { account: createdAccount, amount: openingPaise };

        await postJournalEntryInTx({
          tenantId: access.tenantId,
          operationId: `je:acc_open:${createdAccount.id}:init`,
          entryDate: openingDate,
          sourceType: "opening_balance",
          sourceId: createdAccount.id,
          referenceNumber: `OPEN-${code}`,
          narration: `Opening balance for ${code} ${name}`,
          actorId: access.userId,
          actorRole: access.role,
          now,
          queueSync: true,
          lines: [
            buildJournalLine(debitLine.account, debitLine.amount, 0),
            buildJournalLine(creditLine.account, 0, creditLine.amount),
          ],
        });
      }
    },
  );

  return createdAccount;
}

export async function updateAccountDetails(
  tenantId: string,
  accountId: string,
  changes: { name?: string; description?: string; isActive?: boolean },
  updatedBy: string,
): Promise<AccountRecord> {
  const access = assertTenantAccess(tenantId, "Accounting", "manage");
  assertPermission(
    canManageChartOfAccounts(access.role),
    "Only owner, manager, or accountant can update Chart of Accounts.",
  );
  assertActorMatchesSession(access, updatedBy, "account update");

  const now = Date.now();
  let updated!: AccountRecord;

  await localDb.transaction(
    "rw",
    [localDb.accounts, localDb.auditLogs, localDb.syncQueue],
    async () => {
      const existing = await localDb.accounts.get(accountId);
      if (!existing || existing.tenantId !== access.tenantId) {
        throw new Error("Account not found in this store.");
      }

      if (existing.isSystem && changes.isActive === false) {
        throw new Error("System control accounts cannot be deactivated.");
      }

      const nextName = changes.name !== undefined ? changes.name.trim() : existing.name;
      if (!nextName) {
        throw new Error("Account name cannot be empty.");
      }

      updated = {
        ...existing,
        name: nextName,
        description:
          changes.description !== undefined
            ? changes.description.trim() || undefined
            : existing.description,
        isActive: changes.isActive ?? existing.isActive,
        updatedAt: now,
      };

      await localDb.accounts.put(updated);
      await localDb.syncQueue.add(
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "account",
          recordId: updated.id,
          operation: "update",
          payload: updated,
          actorId: access.userId,
          createdAt: now,
        }),
      );

      const audit: AuditLogRecord = {
        id: crypto.randomUUID(),
        tenantId: access.tenantId,
        entity: "account",
        entityId: updated.id,
        action: "update",
        description: `Updated account ${updated.code} ${updated.name}.`,
        performedBy: access.userId,
        performedByName: access.role,
        createdAt: now,
        metadata: {
          previousName: existing.name,
          newName: updated.name,
          isActive: updated.isActive,
        },
      };
      await localDb.auditLogs.add(audit);
      await localDb.syncQueue.add(
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "auditLog",
          recordId: audit.id,
          operation: "create",
          payload: audit,
          actorId: access.userId,
          createdAt: now,
        }),
      );
    },
  );

  return updated;
}

export async function adjustAccountOpeningBalance(
  tenantId: string,
  accountId: string,
  newOpeningBalancePaise: number,
  effectiveDate: string,
  reason: string,
  performedBy: string,
): Promise<{ account: AccountRecord; journalEntry: JournalEntryRecord | null }> {
  const access = assertTenantAccess(tenantId, "Accounting", "manage");
  assertPermission(
    canManageChartOfAccounts(access.role),
    "Only owner, manager, or accountant can adjust opening balances.",
  );
  assertActorMatchesSession(access, performedBy, "opening balance adjustment");

  const nextOpening = assertNonNegInt(newOpeningBalancePaise, "Opening balance");
  if (!isValidIsoDateKey(effectiveDate)) {
    throw new Error("Effective date must be a valid YYYY-MM-DD date.");
  }
  const cleanReason = reason.trim();
  if (!cleanReason) {
    throw new Error("A reason is required to adjust an opening balance.");
  }

  const now = Date.now();
  let updatedAccount!: AccountRecord;
  let adjustmentEntry: JournalEntryRecord | null = null;

  await localDb.transaction(
    "rw",
    [localDb.accounts, localDb.journalEntries, localDb.auditLogs, localDb.syncQueue],
    async () => {
      const byCode = await ensureDefaultAccountsInTx(
        access.tenantId,
        access.userId,
        now,
        true,
      );
      const existing = await localDb.accounts.get(accountId);
      if (!existing || existing.tenantId !== access.tenantId) {
        throw new Error("Account not found in this store.");
      }

      const oldOpening = existing.openingBalancePaise ?? 0;
      const delta = nextOpening - oldOpening;
      if (delta === 0) {
        updatedAccount = existing;
        return;
      }

      updatedAccount = {
        ...existing,
        openingBalancePaise: nextOpening,
        updatedAt: now,
      };
      await localDb.accounts.put(updatedAccount);
      await localDb.syncQueue.add(
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "account",
          recordId: updatedAccount.id,
          operation: "update",
          payload: updatedAccount,
          actorId: access.userId,
          createdAt: now,
        }),
      );

      const offsetAcc = byCode.get(SYSTEM_ACCOUNT_CODES.OPENING_EQUITY)!;
      const absDelta = Math.abs(delta);
      const isNormalSideIncrease =
        (existing.normalBalance === "debit" && delta > 0) ||
        (existing.normalBalance === "credit" && delta < 0);

      adjustmentEntry = await postJournalEntryInTx({
        tenantId: access.tenantId,
        operationId: `je:acc_open:${existing.id}:${now}`,
        entryDate: effectiveDate.trim(),
        sourceType: "opening_balance",
        sourceId: existing.id,
        referenceNumber: `OPENADJ-${existing.code}`,
        narration: `Opening balance adjustment for ${existing.code} ${existing.name}: ${cleanReason}`,
        actorId: access.userId,
        actorRole: access.role,
        now,
        queueSync: true,
        lines: isNormalSideIncrease
          ? [
              buildJournalLine(updatedAccount, absDelta, 0, cleanReason),
              buildJournalLine(offsetAcc, 0, absDelta, cleanReason),
            ]
          : [
              buildJournalLine(offsetAcc, absDelta, 0, cleanReason),
              buildJournalLine(updatedAccount, 0, absDelta, cleanReason),
            ],
      });

      const audit: AuditLogRecord = {
        id: crypto.randomUUID(),
        tenantId: access.tenantId,
        entity: "account",
        entityId: updatedAccount.id,
        action: "opening_balance",
        description: `Adjusted opening balance for ${existing.code} ${existing.name} from ${oldOpening} to ${nextOpening} paise (${cleanReason}).`,
        performedBy: access.userId,
        performedByName: access.role,
        createdAt: now,
        metadata: {
          accountId: existing.id,
          code: existing.code,
          oldOpeningPaise: oldOpening,
          newOpeningPaise: nextOpening,
          deltaPaise: delta,
          journalEntryId: adjustmentEntry.id,
          reason: cleanReason,
        },
      };
      await localDb.auditLogs.add(audit);
      await localDb.syncQueue.add(
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "auditLog",
          recordId: audit.id,
          operation: "create",
          payload: audit,
          actorId: access.userId,
          createdAt: now,
        }),
      );
    },
  );

  return { account: updatedAccount, journalEntry: adjustmentEntry };
}

export function buildJournalLine(
  account: Pick<AccountRecord, "id" | "code" | "name" | "group">,
  debitPaise: number,
  creditPaise: number,
  description?: string,
  party?: { partyType: "customer" | "supplier"; partyId?: string; partyName?: string },
): JournalLine {
  const debit = assertNonNegInt(debitPaise, `Debit on ${account.code}`);
  const credit = assertNonNegInt(creditPaise, `Credit on ${account.code}`);
  if ((debit > 0) === (credit > 0)) {
    throw new Error(
      `Journal line for ${account.code} ${account.name} must have either positive debit OR positive credit (not both or zero).`,
    );
  }
  return {
    id: crypto.randomUUID(),
    accountId: account.id,
    accountCode: account.code,
    accountName: account.name,
    accountGroup: account.group,
    debitPaise: debit,
    creditPaise: credit,
    description: description?.trim() || undefined,
    partyType: party?.partyType,
    partyId: party?.partyId,
    partyName: party?.partyName,
  };
}

export function validateJournalLinesBalance(lines: JournalLine[]): {
  totalDebitPaise: number;
  totalCreditPaise: number;
} {
  if (!Array.isArray(lines) || lines.length < 2) {
    throw new Error("A journal entry must contain at least 2 lines.");
  }

  let totalDebitPaise = 0;
  let totalCreditPaise = 0;

  for (const line of lines) {
    const d = assertNonNegInt(line.debitPaise, "Line debit");
    const c = assertNonNegInt(line.creditPaise, "Line credit");
    if ((d > 0) === (c > 0)) {
      throw new Error(
        `Invalid journal line for ${line.accountCode}: line must have exactly one positive side.`,
      );
    }
    totalDebitPaise += d;
    totalCreditPaise += c;
  }

  if (
    !Number.isSafeInteger(totalDebitPaise) ||
    !Number.isSafeInteger(totalCreditPaise) ||
    totalDebitPaise <= 0
  ) {
    throw new Error("Journal entry total must be greater than zero.");
  }

  if (totalDebitPaise !== totalCreditPaise) {
    throw new Error(
      `Journal entry is unbalanced: Debits (${totalDebitPaise}p) != Credits (${totalCreditPaise}p).`,
    );
  }

  return { totalDebitPaise, totalCreditPaise };
}

function buildEntryNumber(
  sourceType: JournalSourceType,
  financialYear: string,
  seqHint: string,
): string {
  const fyShort = financialYear.replace(/[^0-9]/g, "").slice(2, 6) || "2627";
  const prefixMap: Record<JournalSourceType, string> = {
    manual: "JV",
    opening_balance: "OB",
    sale: "SL",
    purchase: "PU",
    sales_return: "SR",
    purchase_return: "PR",
    expense: "EX",
    payment_receipt: "RC",
    payment_disbursement: "PM",
    payment_reversal: "RV",
    gst_credit_note: "CN",
    gst_debit_note: "DN",
    inventory_adjustment: "IA",
    reversal: "RV",
  };
  return `${prefixMap[sourceType] ?? "JV"}/${fyShort}/${seqHint}`;
}

export async function postPrebuiltJournalEntryInTx(params: {
  entry: JournalEntryRecord;
  actorId: string;
  queueSync?: boolean;
}): Promise<JournalEntryRecord> {
  const { entry, actorId, queueSync } = params;
  if (!isValidIsoDateKey(entry.entryDate)) {
    throw new Error(`Invalid journal entry date "${entry.entryDate}".`);
  }
  const cleanOpId = entry.operationId.trim();
  if (!cleanOpId) {
    throw new Error("Journal entry operationId is required.");
  }

  const existingByOp = await localDb.journalEntries
    .where("[tenantId+operationId]")
    .equals([entry.tenantId, cleanOpId])
    .first();
  if (existingByOp) {
    return existingByOp;
  }

  const existingById = await localDb.journalEntries.get(entry.id);
  if (existingById && existingById.tenantId === entry.tenantId) {
    return existingById;
  }

  const { totalDebitPaise, totalCreditPaise } = validateJournalLinesBalance(
    entry.lines,
  );
  const normalized: JournalEntryRecord = {
    ...entry,
    operationId: cleanOpId,
    totalDebitPaise,
    totalCreditPaise,
  };

  await localDb.journalEntries.add(normalized);

  if (queueSync) {
    await localDb.syncQueue.add(
      buildSyncOperation({
        tenantId: normalized.tenantId,
        entity: "journalEntry",
        recordId: normalized.id,
        operation: "create",
        operationId: normalized.operationId,
        payload: normalized,
        actorId,
        createdAt: normalized.createdAt,
      }),
    );
  }

  return normalized;
}

export interface PostJournalInTxInput {
  id?: string;
  tenantId: string;
  operationId: string;
  entryDate: string;
  sourceType: JournalSourceType;
  sourceId?: string;
  referenceNumber?: string;
  narration: string;
  lines: JournalLine[];
  status?: "draft" | "posted";
  reversedEntryId?: string;
  actorId: string;
  actorRole?: string;
  now?: number;
  queueSync?: boolean;
}

/**
 * Idempotently writes a journal entry inside the caller's Dexie rw transaction
 * (`journalEntries` + optional `syncQueue`).
 */
export async function postJournalEntryInTx(
  input: PostJournalInTxInput,
): Promise<JournalEntryRecord> {
  if (!isValidIsoDateKey(input.entryDate)) {
    throw new Error(`Invalid journal entry date "${input.entryDate}".`);
  }
  const cleanOpId = input.operationId.trim();
  if (!cleanOpId) {
    throw new Error("Journal entry operationId is required.");
  }

  const existingByOp = await localDb.journalEntries
    .where("[tenantId+operationId]")
    .equals([input.tenantId, cleanOpId])
    .first();
  if (existingByOp) {
    return existingByOp;
  }

  const { totalDebitPaise, totalCreditPaise } = validateJournalLinesBalance(
    input.lines,
  );
  const now = input.now ?? Date.now();
  const status = input.status ?? "posted";
  const financialYear = getIndianFinancialYear(input.entryDate);
  const id = input.id?.trim() || crypto.randomUUID();

  const entry: JournalEntryRecord = {
    id,
    tenantId: input.tenantId,
    operationId: cleanOpId,
    entryNumber: buildEntryNumber(
      input.sourceType,
      financialYear,
      id.slice(0, 6).toUpperCase(),
    ),
    entryDate: input.entryDate.trim(),
    financialYear,
    sourceType: input.sourceType,
    sourceId: input.sourceId,
    referenceNumber: input.referenceNumber?.trim() || undefined,
    narration: input.narration.trim() || "Automated accounting entry",
    lines: input.lines,
    totalDebitPaise,
    totalCreditPaise,
    status,
    reversedEntryId: input.reversedEntryId,
    postedAt: status === "posted" ? now : undefined,
    postedBy: status === "posted" ? input.actorId : undefined,
    createdAt: now,
    updatedAt: now,
    createdBy: input.actorId,
  };

  await localDb.journalEntries.add(entry);

  if (input.queueSync) {
    await localDb.syncQueue.add(
      buildSyncOperation({
        tenantId: input.tenantId,
        entity: "journalEntry",
        recordId: entry.id,
        operation: "create",
        operationId: entry.operationId,
        payload: entry,
        actorId: input.actorId,
        createdAt: now,
      }),
    );
  }

  return entry;
}

export async function getJournalEntries(
  tenantId: string,
  options?: {
    startDate?: string;
    endDate?: string;
    status?: JournalEntryRecord["status"];
    accountId?: string;
  },
): Promise<JournalEntryRecord[]> {
  assertTenantAccess(tenantId, "Accounting", "view");
  const rows = await localDb.journalEntries
    .where("[tenantId+entryDate]")
    .between(
      [tenantId, options?.startDate || Dexie.minKey],
      [tenantId, options?.endDate || Dexie.maxKey],
    )
    .toArray();

  return rows
    .filter((entry) => {
      if (options?.status && entry.status !== options.status) return false;
      if (
        options?.accountId &&
        !entry.lines.some((line) => line.accountId === options.accountId)
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => b.entryDate.localeCompare(a.entryDate) || b.createdAt - a.createdAt);
}

export interface CreateManualJournalInput {
  tenantId: string;
  entryDate: string;
  referenceNumber?: string;
  narration: string;
  lines: Array<{
    accountId: string;
    debitPaise: number;
    creditPaise: number;
    description?: string;
    partyType?: "customer" | "supplier";
    partyId?: string;
    partyName?: string;
  }>;
  postImmediately?: boolean;
  createdBy: string;
}

export async function createManualJournalEntry(
  input: CreateManualJournalInput,
): Promise<JournalEntryRecord> {
  const access = assertTenantAccess(input.tenantId, "Accounting", "manage");
  assertPermission(
    canPostJournalEntry(access.role),
    "Only owner, manager, or accountant can create journal entries.",
  );
  assertActorMatchesSession(access, input.createdBy, "journal entry creation");

  if (!isValidIsoDateKey(input.entryDate)) {
    throw new Error("Journal entry date must be a valid YYYY-MM-DD calendar date.");
  }
  const narration = input.narration.trim();
  if (!narration) {
    throw new Error("Journal entry narration is required.");
  }
  if (!input.lines || input.lines.length < 2) {
    throw new Error("A journal entry requires at least 2 lines.");
  }

  const now = Date.now();
  const status = input.postImmediately === false ? "draft" : "posted";
  let created!: JournalEntryRecord;

  await localDb.transaction(
    "rw",
    [localDb.accounts, localDb.journalEntries, localDb.auditLogs, localDb.syncQueue],
    async () => {
      await ensureDefaultAccountsInTx(access.tenantId, access.userId, now, true);
      const resolvedLines: JournalLine[] = [];

      for (const line of input.lines) {
        const account = await localDb.accounts.get(line.accountId);
        if (!account || account.tenantId !== access.tenantId) {
          throw new Error("Selected account was not found in this store.");
        }
        if (!account.isActive) {
          throw new Error(`Account "${account.code} ${account.name}" is inactive.`);
        }
        resolvedLines.push(
          buildJournalLine(
            account,
            line.debitPaise,
            line.creditPaise,
            line.description,
            line.partyType
              ? {
                  partyType: line.partyType,
                  partyId: line.partyId,
                  partyName: line.partyName,
                }
              : undefined,
          ),
        );
      }

      created = await postJournalEntryInTx({
        tenantId: access.tenantId,
        operationId: `je:manual:${crypto.randomUUID()}`,
        entryDate: input.entryDate.trim(),
        sourceType: "manual",
        referenceNumber: input.referenceNumber,
        narration,
        lines: resolvedLines,
        status,
        actorId: access.userId,
        actorRole: access.role,
        now,
        queueSync: true,
      });

      const audit: AuditLogRecord = {
        id: crypto.randomUUID(),
        tenantId: access.tenantId,
        entity: "journal_entry",
        entityId: created.id,
        action: status === "posted" ? "post" : "create",
        description: `${status === "posted" ? "Posted" : "Saved draft"} manual journal ${created.entryNumber} (${created.totalDebitPaise} paise): ${narration}`,
        performedBy: access.userId,
        performedByName: access.role,
        createdAt: now,
        metadata: {
          entryNumber: created.entryNumber,
          entryDate: created.entryDate,
          totalPaise: created.totalDebitPaise,
          status: created.status,
          lineCount: created.lines.length,
        },
      };
      await localDb.auditLogs.add(audit);
      await localDb.syncQueue.add(
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "auditLog",
          recordId: audit.id,
          operation: "create",
          payload: audit,
          actorId: access.userId,
          createdAt: now,
        }),
      );
    },
  );

  return created;
}

export async function updateDraftJournalEntry(
  tenantId: string,
  entryId: string,
  changes: {
    entryDate?: string;
    referenceNumber?: string;
    narration?: string;
    lines?: CreateManualJournalInput["lines"];
  },
  updatedBy: string,
): Promise<JournalEntryRecord> {
  const access = assertTenantAccess(tenantId, "Accounting", "manage");
  assertPermission(
    canPostJournalEntry(access.role),
    "Only owner, manager, or accountant can edit draft journal entries.",
  );
  assertActorMatchesSession(access, updatedBy, "draft journal update");

  const now = Date.now();
  let updated!: JournalEntryRecord;

  await localDb.transaction(
    "rw",
    [localDb.accounts, localDb.journalEntries, localDb.auditLogs, localDb.syncQueue],
    async () => {
      const existing = await localDb.journalEntries.get(entryId);
      if (!existing || existing.tenantId !== access.tenantId) {
        throw new Error("Journal entry not found.");
      }
      if (existing.status !== "draft") {
        throw new Error(
          `Journal entry ${existing.entryNumber} is ${existing.status} and strictly immutable. Create a reversal entry instead.`,
        );
      }

      const nextDate = changes.entryDate?.trim() || existing.entryDate;
      if (!isValidIsoDateKey(nextDate)) {
        throw new Error("Journal entry date must be a valid YYYY-MM-DD calendar date.");
      }
      const nextNarration =
        changes.narration !== undefined
          ? changes.narration.trim()
          : existing.narration;
      if (!nextNarration) {
        throw new Error("Narration is required.");
      }

      let nextLines = existing.lines;
      if (changes.lines) {
        const resolved: JournalLine[] = [];
        for (const line of changes.lines) {
          const account = await localDb.accounts.get(line.accountId);
          if (!account || account.tenantId !== access.tenantId || !account.isActive) {
            throw new Error("Selected account is missing or inactive.");
          }
          resolved.push(
            buildJournalLine(
              account,
              line.debitPaise,
              line.creditPaise,
              line.description,
            ),
          );
        }
        nextLines = resolved;
      }

      const { totalDebitPaise, totalCreditPaise } =
        validateJournalLinesBalance(nextLines);

      updated = {
        ...existing,
        entryDate: nextDate,
        financialYear: getIndianFinancialYear(nextDate),
        referenceNumber:
          changes.referenceNumber !== undefined
            ? changes.referenceNumber.trim() || undefined
            : existing.referenceNumber,
        narration: nextNarration,
        lines: nextLines,
        totalDebitPaise,
        totalCreditPaise,
        updatedAt: now,
      };

      await localDb.journalEntries.put(updated);
      await localDb.syncQueue.add(
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "journalEntry",
          recordId: updated.id,
          operation: "update",
          payload: updated,
          actorId: access.userId,
          createdAt: now,
        }),
      );
    },
  );

  return updated;
}

export async function postDraftJournalEntry(
  tenantId: string,
  entryId: string,
  postedBy: string,
): Promise<JournalEntryRecord> {
  const access = assertTenantAccess(tenantId, "Accounting", "manage");
  assertPermission(
    canPostJournalEntry(access.role),
    "Only owner, manager, or accountant can post journal entries.",
  );
  assertActorMatchesSession(access, postedBy, "posting journal entry");

  const now = Date.now();
  let posted!: JournalEntryRecord;

  await localDb.transaction(
    "rw",
    [localDb.accounts, localDb.journalEntries, localDb.auditLogs, localDb.syncQueue],
    async () => {
      const existing = await localDb.journalEntries.get(entryId);
      if (!existing || existing.tenantId !== access.tenantId) {
        throw new Error("Journal entry not found.");
      }
      if (existing.status !== "draft") {
        throw new Error(`Only draft entries can be posted (current status: ${existing.status}).`);
      }

      validateJournalLinesBalance(existing.lines);
      for (const line of existing.lines) {
        const acc = await localDb.accounts.get(line.accountId);
        if (!acc || acc.tenantId !== access.tenantId || !acc.isActive) {
          throw new Error(`Account ${line.accountCode} ${line.accountName} is missing or inactive.`);
        }
      }

      posted = {
        ...existing,
        status: "posted",
        postedAt: now,
        postedBy: access.userId,
        updatedAt: now,
      };

      await localDb.journalEntries.put(posted);
      await localDb.syncQueue.add(
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "journalEntry",
          recordId: posted.id,
          operation: "update",
          payload: posted,
          actorId: access.userId,
          createdAt: now,
        }),
      );

      const audit: AuditLogRecord = {
        id: crypto.randomUUID(),
        tenantId: access.tenantId,
        entity: "journal_entry",
        entityId: posted.id,
        action: "post",
        description: `Posted draft journal ${posted.entryNumber} (${posted.totalDebitPaise} paise).`,
        performedBy: access.userId,
        performedByName: access.role,
        createdAt: now,
        metadata: {
          entryNumber: posted.entryNumber,
          totalPaise: posted.totalDebitPaise,
        },
      };
      await localDb.auditLogs.add(audit);
      await localDb.syncQueue.add(
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "auditLog",
          recordId: audit.id,
          operation: "create",
          payload: audit,
          actorId: access.userId,
          createdAt: now,
        }),
      );
    },
  );

  return posted;
}

export async function deleteDraftJournalEntry(
  tenantId: string,
  entryId: string,
  deletedBy: string,
): Promise<void> {
  const access = assertTenantAccess(tenantId, "Accounting", "manage");
  assertPermission(
    canPostJournalEntry(access.role),
    "Only owner, manager, or accountant can delete draft journal entries.",
  );
  assertActorMatchesSession(access, deletedBy, "deleting draft journal entry");

  const now = Date.now();
  await localDb.transaction(
    "rw",
    [localDb.journalEntries, localDb.auditLogs, localDb.syncQueue],
    async () => {
      const existing = await localDb.journalEntries.get(entryId);
      if (!existing || existing.tenantId !== access.tenantId) {
        throw new Error("Journal entry not found.");
      }
      if (existing.status !== "draft") {
        throw new Error(
          `Cannot delete ${existing.status} journal entry ${existing.entryNumber}. Posted entries are immutable and can only be reversed.`,
        );
      }

      await localDb.journalEntries.delete(entryId);
      await localDb.syncQueue.add(
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "journalEntry",
          recordId: entryId,
          operation: "delete",
          payload: { id: entryId, tenantId: access.tenantId },
          actorId: access.userId,
          createdAt: now,
        }),
      );
    },
  );
}

export async function reverseJournalEntry(input: {
  tenantId: string;
  entryId: string;
  reversalDate: string;
  reason: string;
  reversedBy: string;
}): Promise<{ original: JournalEntryRecord; reversal: JournalEntryRecord }> {
  const access = assertTenantAccess(input.tenantId, "Accounting", "manage");
  assertPermission(
    canReverseJournalEntry(access.role),
    "Only owner, manager, or accountant can reverse posted journal entries.",
  );
  assertActorMatchesSession(access, input.reversedBy, "journal reversal");

  if (!isValidIsoDateKey(input.reversalDate)) {
    throw new Error("Reversal date must be a valid YYYY-MM-DD calendar date.");
  }
  const cleanReason = input.reason.trim();
  if (!cleanReason) {
    throw new Error("A reason is required to reverse a posted journal entry.");
  }

  const now = Date.now();
  let updatedOriginal!: JournalEntryRecord;
  let reversalEntry!: JournalEntryRecord;

  await localDb.transaction(
    "rw",
    [localDb.journalEntries, localDb.auditLogs, localDb.syncQueue],
    async () => {
      const original = await localDb.journalEntries.get(input.entryId);
      if (!original || original.tenantId !== access.tenantId) {
        throw new Error("Journal entry not found.");
      }
      if (original.status !== "posted") {
        throw new Error(
          original.status === "reversed"
            ? `Journal entry ${original.entryNumber} has already been reversed.`
            : "Only posted journal entries can be reversed (delete drafts directly).",
        );
      }
      if (input.reversalDate.trim() < original.entryDate) {
        throw new Error(
          `Reversal date (${input.reversalDate}) cannot precede original entry date (${original.entryDate}).`,
        );
      }

      const swappedLines: JournalLine[] = original.lines.map((line) => ({
        ...line,
        id: crypto.randomUUID(),
        debitPaise: line.creditPaise,
        creditPaise: line.debitPaise,
        description: `Reversal: ${line.description || original.narration}`,
      }));

      reversalEntry = await postJournalEntryInTx({
        tenantId: access.tenantId,
        operationId: `je:reversal:${original.id}`,
        entryDate: input.reversalDate.trim(),
        sourceType: "reversal",
        sourceId: original.id,
        referenceNumber: original.entryNumber,
        narration: `Reversal of ${original.entryNumber} (${original.narration}): ${cleanReason}`,
        lines: swappedLines,
        status: "posted",
        reversedEntryId: original.id,
        actorId: access.userId,
        actorRole: access.role,
        now,
        queueSync: false,
      });

      updatedOriginal = {
        ...original,
        status: "reversed",
        reversalEntryId: reversalEntry.id,
        reversalReason: cleanReason,
        reversedAt: now,
        reversedBy: access.userId,
        updatedAt: now,
      };
      await localDb.journalEntries.put(updatedOriginal);

      // Enqueue reversal creation BEFORE original status update so sequential
      // replay satisfies Firestore getAfter rules on journalEntries.
      await localDb.syncQueue.bulkAdd([
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "journalEntry",
          recordId: reversalEntry.id,
          operation: "create",
          operationId: reversalEntry.operationId,
          payload: reversalEntry,
          actorId: access.userId,
          createdAt: now,
        }),
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "journalEntry",
          recordId: updatedOriginal.id,
          operation: "update",
          operationId: `je:rev_mark:${updatedOriginal.id}`,
          payload: updatedOriginal,
          actorId: access.userId,
          createdAt: now + 1,
        }),
      ]);

      const audit: AuditLogRecord = {
        id: crypto.randomUUID(),
        tenantId: access.tenantId,
        entity: "journal_entry",
        entityId: updatedOriginal.id,
        action: "reversal",
        description: `Reversed journal ${original.entryNumber} via ${reversalEntry.entryNumber}: ${cleanReason}`,
        performedBy: access.userId,
        performedByName: access.role,
        createdAt: now,
        metadata: {
          originalEntryId: original.id,
          originalEntryNumber: original.entryNumber,
          reversalEntryId: reversalEntry.id,
          reversalEntryNumber: reversalEntry.entryNumber,
          totalPaise: original.totalDebitPaise,
          reason: cleanReason,
        },
      };
      await localDb.auditLogs.add(audit);
      await localDb.syncQueue.add(
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "auditLog",
          recordId: audit.id,
          operation: "create",
          payload: audit,
          actorId: access.userId,
          createdAt: now + 2,
        }),
      );
    },
  );

  return { original: updatedOriginal, reversal: reversalEntry };
}

// =============================================================================
// Automated Double-Entry Builders for Operational Pharmacy Transactions
// =============================================================================

function resolveSystemAccountsMap(
  tenantId: string,
  actorId: string,
  now: number,
  accountsMap?: Map<string, AccountRecord>,
): Map<string, AccountRecord> {
  const byCode = new Map<string, AccountRecord>();
  if (accountsMap) {
    for (const [code, acc] of accountsMap.entries()) {
      byCode.set(code, acc);
    }
  }
  for (const tpl of DEFAULT_PHARMACY_COA) {
    if (!byCode.has(tpl.code)) {
      byCode.set(tpl.code, buildAccountFromTemplate(tenantId, tpl, actorId, now));
    }
  }
  return byCode;
}

export function buildSaleJournalEntry(params: {
  sale: SaleRecord;
  saleItems: SaleItemRecord[];
  batchesById: Map<string, Pick<BatchRecord, "id" | "purchasePaise">>;
  actorId: string;
  accountsMap?: Map<string, AccountRecord>;
  entryId?: string;
  getLineId?: (index: number) => string;
}): JournalEntryRecord | null {
  const {
    sale,
    saleItems,
    batchesById,
    actorId,
    accountsMap,
    entryId,
    getLineId,
  } = params;
  if (sale.status !== "completed") return null;

  const accounts = resolveSystemAccountsMap(
    sale.tenantId,
    actorId,
    sale.createdAt,
    accountsMap,
  );

  const taxablePaise =
    sale.taxableValuePaise ?? Math.max(0, sale.subtotalPaise - sale.discountPaise);
  const cgst =
    sale.cgstPaise ??
    (sale.supplyType === "inter_state" ? 0 : Math.floor(sale.taxPaise / 2));
  const sgst =
    sale.sgstPaise ??
    (sale.supplyType === "inter_state" ? 0 : sale.taxPaise - cgst);
  const igst =
    sale.igstPaise ?? (sale.supplyType === "inter_state" ? sale.taxPaise : 0);

  const settlementTotal = sale.paidPaise + sale.duePaise;
  const invoicePreRoundTotal = taxablePaise + cgst + sgst + igst;
  const roundDiff = settlementTotal - invoicePreRoundTotal;

  let cogsPaise = 0;
  for (const item of saleItems) {
    const batch = batchesById.get(item.batchId);
    if (batch && batch.purchasePaise > 0) {
      cogsPaise += item.quantity * batch.purchasePaise;
    }
  }

  const lines: JournalLine[] = [];
  const party =
    sale.customerId
      ? {
          partyType: "customer" as const,
          partyId: sale.customerId,
          partyName: sale.customerName,
        }
      : {
          partyType: "customer" as const,
          partyName: sale.customerName,
        };

  if (sale.paidPaise > 0) {
    const settleAcc = accounts.get(
      sale.paymentMethod === "credit"
        ? SYSTEM_ACCOUNT_CODES.CASH
        : getSettlementAccountCode(sale.paymentMethod),
    )!;
    lines.push(
      buildJournalLine(
        settleAcc,
        sale.paidPaise,
        0,
        `Receipt on ${sale.invoiceNumber}`,
        party,
      ),
    );
  }
  if (sale.duePaise > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.ACCOUNTS_RECEIVABLE)!,
        sale.duePaise,
        0,
        `Receivable on ${sale.invoiceNumber}`,
        party,
      ),
    );
  }

  if (taxablePaise > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.SALES_REVENUE)!,
        0,
        taxablePaise,
        `Sales revenue ${sale.invoiceNumber}`,
      ),
    );
  }
  if (cgst > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.OUTPUT_CGST)!,
        0,
        cgst,
        `Output CGST ${sale.invoiceNumber}`,
      ),
    );
  }
  if (sgst > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.OUTPUT_SGST)!,
        0,
        sgst,
        `Output SGST ${sale.invoiceNumber}`,
      ),
    );
  }
  if (igst > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.OUTPUT_IGST)!,
        0,
        igst,
        `Output IGST ${sale.invoiceNumber}`,
      ),
    );
  }
  if (roundDiff > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.ROUND_OFF)!,
        0,
        roundDiff,
        `Sec. 170 round-off ${sale.invoiceNumber}`,
      ),
    );
  } else if (roundDiff < 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.ROUND_OFF)!,
        Math.abs(roundDiff),
        0,
        `Sec. 170 round-off ${sale.invoiceNumber}`,
      ),
    );
  }

  if (cogsPaise > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.COGS)!,
        cogsPaise,
        0,
        `COGS for ${sale.invoiceNumber}`,
      ),
    );
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.INVENTORY)!,
        0,
        cogsPaise,
        `Inventory issue for ${sale.invoiceNumber}`,
      ),
    );
  }

  if (lines.length < 2) return null;

  const finalLines = getLineId
    ? lines.map((line, index) => ({ ...line, id: getLineId(index) }))
    : lines;

  const { totalDebitPaise, totalCreditPaise } = validateJournalLinesBalance(
    finalLines,
  );
  const entryDate = formatIstDateKey(sale.saleDate);
  if (!isValidIsoDateKey(entryDate)) {
    throw new Error(`Invalid journal entry date "${entryDate}".`);
  }
  const financialYear = getIndianFinancialYear(entryDate);
  const id = entryId?.trim() || crypto.randomUUID();
  const now = sale.createdAt;

  return {
    id,
    tenantId: sale.tenantId,
    operationId: `je:sale:${sale.id}`,
    entryNumber: buildEntryNumber(
      "sale",
      financialYear,
      id.slice(0, 6).toUpperCase(),
    ),
    entryDate,
    financialYear,
    sourceType: "sale",
    sourceId: sale.id,
    referenceNumber: sale.invoiceNumber,
    narration: `Sale invoice ${sale.invoiceNumber} — ${sale.customerName}`,
    lines: finalLines,
    totalDebitPaise,
    totalCreditPaise,
    status: "posted",
    postedAt: now,
    postedBy: actorId,
    createdAt: now,
    updatedAt: now,
    createdBy: actorId,
  };
}

export async function postSaleJournalInTx(params: {
  sale: SaleRecord;
  saleItems: SaleItemRecord[];
  batchesById: Map<string, Pick<BatchRecord, "id" | "purchasePaise">>;
  actorId: string;
  queueSync: boolean;
  prebuiltEntry?: JournalEntryRecord | null;
}): Promise<JournalEntryRecord | null> {
  const { sale, saleItems, batchesById, actorId, queueSync, prebuiltEntry } = params;
  if (sale.status !== "completed") return null;

  const accounts = await ensureDefaultAccountsInTx(
    sale.tenantId,
    actorId,
    sale.createdAt,
    false,
  );

  const entry =
    prebuiltEntry ??
    buildSaleJournalEntry({
      sale,
      saleItems,
      batchesById,
      actorId,
      accountsMap: accounts,
    });
  if (!entry) return null;

  return postPrebuiltJournalEntryInTx({
    entry,
    actorId,
    queueSync,
  });
}

export async function postPurchaseJournalInTx(params: {
  purchase: PurchaseRecord;
  actorId: string;
  paymentMethod?: "cash" | "upi" | "card" | "bank_transfer" | "credit" | "other";
  queueSync: boolean;
}): Promise<JournalEntryRecord | null> {
  const { purchase, actorId, paymentMethod, queueSync } = params;
  if (purchase.status !== "completed" || purchase.totalPaise <= 0) return null;

  const accounts = await ensureDefaultAccountsInTx(
    purchase.tenantId,
    actorId,
    purchase.createdAt,
    false,
  );

  const taxablePaise =
    purchase.taxableValuePaise ??
    Math.max(0, purchase.subtotalPaise - purchase.discountPaise);
  const cgst =
    purchase.cgstPaise ??
    (purchase.supplyType === "inter_state" ? 0 : Math.floor(purchase.taxPaise / 2));
  const sgst =
    purchase.sgstPaise ??
    (purchase.supplyType === "inter_state" ? 0 : purchase.taxPaise - cgst);
  const igst =
    purchase.igstPaise ??
    (purchase.supplyType === "inter_state" ? purchase.taxPaise : 0);

  const settlementTotal = purchase.paidPaise + purchase.duePaise;
  const invoicePreRoundTotal = taxablePaise + cgst + sgst + igst;
  const roundDiff = settlementTotal - invoicePreRoundTotal;

  const lines: JournalLine[] = [];
  const party = {
    partyType: "supplier" as const,
    partyId: purchase.supplierId,
    partyName: purchase.supplierName,
  };

  if (taxablePaise > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.INVENTORY)!,
        taxablePaise,
        0,
        `Inventory purchased ${purchase.invoiceNumber}`,
      ),
    );
  }
  if (cgst > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.INPUT_CGST)!,
        cgst,
        0,
        `Input CGST ${purchase.invoiceNumber}`,
      ),
    );
  }
  if (sgst > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.INPUT_SGST)!,
        sgst,
        0,
        `Input SGST ${purchase.invoiceNumber}`,
      ),
    );
  }
  if (igst > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.INPUT_IGST)!,
        igst,
        0,
        `Input IGST ${purchase.invoiceNumber}`,
      ),
    );
  }

  if (roundDiff > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.ROUND_OFF)!,
        roundDiff,
        0,
        `Sec. 170 round-off ${purchase.invoiceNumber}`,
      ),
    );
  } else if (roundDiff < 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.ROUND_OFF)!,
        0,
        Math.abs(roundDiff),
        `Sec. 170 round-off ${purchase.invoiceNumber}`,
      ),
    );
  }

  if (purchase.paidPaise > 0) {
    const effectiveMethod = paymentMethod ?? purchase.paymentMethod ?? "cash";
    const payAcc = accounts.get(
      effectiveMethod === "credit"
        ? SYSTEM_ACCOUNT_CODES.CASH
        : getSettlementAccountCode(effectiveMethod),
    )!;
    lines.push(
      buildJournalLine(
        payAcc,
        0,
        purchase.paidPaise,
        `Paid on ${purchase.invoiceNumber}`,
        party,
      ),
    );
  }
  if (purchase.duePaise > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.ACCOUNTS_PAYABLE)!,
        0,
        purchase.duePaise,
        `Payable on ${purchase.invoiceNumber}`,
        party,
      ),
    );
  }

  if (lines.length < 2) return null;

  return postJournalEntryInTx({
    tenantId: purchase.tenantId,
    operationId: `je:purchase:${purchase.id}`,
    entryDate: formatIstDateKey(purchase.purchaseDate),
    sourceType: "purchase",
    sourceId: purchase.id,
    referenceNumber: purchase.invoiceNumber,
    narration: `Purchase invoice ${purchase.invoiceNumber} — ${purchase.supplierName}`,
    lines,
    actorId,
    now: purchase.createdAt,
    queueSync,
  });
}

function splitTaxForReturn(
  totalReturnPaise: number,
  originalInvoice: {
    totalPaise: number;
    taxableValuePaise?: number;
    subtotalPaise: number;
    discountPaise: number;
    taxPaise: number;
    cgstPaise?: number;
    sgstPaise?: number;
    igstPaise?: number;
    supplyType?: "intra_state" | "inter_state";
  },
  itemBreakdown?: Array<{
    returnAmountPaise: number;
    quantity: number;
    originalItem?: {
      quantity: number;
      lineTotalPaise: number;
      taxableValuePaise?: number;
      taxPaise: number;
      cgstPaise?: number;
      sgstPaise?: number;
      igstPaise?: number;
    };
  }>,
) {
  if (totalReturnPaise <= 0 || originalInvoice.totalPaise <= 0) {
    return { taxable: totalReturnPaise, cgst: 0, sgst: 0, igst: 0 };
  }

  if (itemBreakdown && itemBreakdown.length > 0 && itemBreakdown.every((x) => x.originalItem && x.originalItem.lineTotalPaise > 0)) {
    let totalTaxable = 0;
    let totalCgst = 0;
    let totalSgst = 0;
    let totalIgst = 0;
    let distributedAmount = 0;

    for (let idx = 0; idx < itemBreakdown.length; idx += 1) {
      const entry = itemBreakdown[idx];
      const orig = entry.originalItem!;
      const lineAmount =
        idx === itemBreakdown.length - 1
          ? Math.max(0, totalReturnPaise - distributedAmount)
          : entry.returnAmountPaise;
      distributedAmount += lineAmount;

      const origTotal = orig.lineTotalPaise;
      const origCgst =
        orig.cgstPaise ??
        (originalInvoice.supplyType === "inter_state" ? 0 : Math.floor(orig.taxPaise / 2));
      const origSgst =
        orig.sgstPaise ??
        (originalInvoice.supplyType === "inter_state" ? 0 : orig.taxPaise - origCgst);
      const origIgst =
        orig.igstPaise ??
        (originalInvoice.supplyType === "inter_state" ? orig.taxPaise : 0);

      const lineTax = Math.min(
        lineAmount,
        Math.round((lineAmount * orig.taxPaise) / origTotal),
      );
      const lineTaxable = lineAmount - lineTax;
      let lineCgst = 0;
      let lineSgst = 0;
      let lineIgst = 0;
      if (originalInvoice.supplyType === "inter_state" || origIgst > 0) {
        lineIgst = lineTax;
      } else if (origCgst + origSgst > 0) {
        lineCgst = Math.min(lineTax, Math.round((lineTax * origCgst) / (origCgst + origSgst)));
        lineSgst = lineTax - lineCgst;
      } else {
        lineCgst = Math.floor(lineTax / 2);
        lineSgst = lineTax - lineCgst;
      }
      totalTaxable += lineTaxable;
      totalCgst += lineCgst;
      totalSgst += lineSgst;
      totalIgst += lineIgst;
    }

    return { taxable: totalTaxable, cgst: totalCgst, sgst: totalSgst, igst: totalIgst };
  }

  const origTax = originalInvoice.taxPaise;
  if (origTax <= 0) {
    return { taxable: totalReturnPaise, cgst: 0, sgst: 0, igst: 0 };
  }
  const returnTax = Math.min(
    totalReturnPaise,
    Math.round((totalReturnPaise * origTax) / originalInvoice.totalPaise),
  );
  const taxable = totalReturnPaise - returnTax;
  if (originalInvoice.supplyType === "inter_state") {
    return { taxable, cgst: 0, sgst: 0, igst: returnTax };
  }
  const cgst = Math.floor(returnTax / 2);
  const sgst = returnTax - cgst;
  return { taxable, cgst, sgst, igst: 0 };
}

export async function postSalesReturnJournalInTx(params: {
  salesReturn: SalesReturnRecord;
  returnItems: SalesReturnItemRecord[];
  sale: SaleRecord;
  saleItems?: SaleItemRecord[];
  dueReductionPaise: number;
  refundOrCreditPaise: number;
  batchesById: Map<string, Pick<BatchRecord, "id" | "purchasePaise">>;
  actorId: string;
  queueSync: boolean;
}): Promise<JournalEntryRecord | null> {
  const {
    salesReturn,
    returnItems,
    sale,
    saleItems,
    dueReductionPaise,
    refundOrCreditPaise,
    batchesById,
    actorId,
    queueSync,
  } = params;
  if (salesReturn.totalReturnPaise <= 0) return null;

  const accounts = await ensureDefaultAccountsInTx(
    salesReturn.tenantId,
    actorId,
    salesReturn.createdAt,
    false,
  );
  const origSaleItems = saleItems ?? sale.items ?? [];
  const origItemById = new Map(origSaleItems.map((i) => [i.id, i]));
  const split = splitTaxForReturn(
    salesReturn.totalReturnPaise,
    sale,
    returnItems.map((ri) => ({
      returnAmountPaise: ri.returnAmountPaise,
      quantity: ri.quantity,
      originalItem: origItemById.get(ri.saleItemId),
    })),
  );
  const party = {
    partyType: "customer" as const,
    partyId: salesReturn.customerId,
    partyName: salesReturn.customerName,
  };

  const lines: JournalLine[] = [];
  if (split.taxable > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.SALES_RETURNS)!,
        split.taxable,
        0,
        `Sales return ${salesReturn.invoiceNumber}`,
      ),
    );
  }
  if (split.cgst > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.OUTPUT_CGST)!,
        split.cgst,
        0,
        `CGST reversal on return ${salesReturn.invoiceNumber}`,
      ),
    );
  }
  if (split.sgst > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.OUTPUT_SGST)!,
        split.sgst,
        0,
        `SGST reversal on return ${salesReturn.invoiceNumber}`,
      ),
    );
  }
  if (split.igst > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.OUTPUT_IGST)!,
        split.igst,
        0,
        `IGST reversal on return ${salesReturn.invoiceNumber}`,
      ),
    );
  }

  if (dueReductionPaise > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.ACCOUNTS_RECEIVABLE)!,
        0,
        dueReductionPaise,
        `AR reduced on return ${salesReturn.invoiceNumber}`,
        party,
      ),
    );
  }
  if (refundOrCreditPaise > 0) {
    const creditAcc =
      salesReturn.refundMethod === "credit"
        ? accounts.get(SYSTEM_ACCOUNT_CODES.CUSTOMER_ADVANCES)!
        : accounts.get(getSettlementAccountCode(salesReturn.refundMethod))!;
    lines.push(
      buildJournalLine(
        creditAcc,
        0,
        refundOrCreditPaise,
        salesReturn.refundMethod === "credit"
          ? `Customer credit on return ${salesReturn.invoiceNumber}`
          : `Refund paid on return ${salesReturn.invoiceNumber}`,
        party,
      ),
    );
  }

  let cogsRestoredPaise = 0;
  for (const item of returnItems) {
    if (!item.restockable) continue;
    const batch = batchesById.get(item.batchId);
    if (batch && batch.purchasePaise > 0) {
      cogsRestoredPaise += item.quantity * batch.purchasePaise;
    }
  }
  if (cogsRestoredPaise > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.INVENTORY)!,
        cogsRestoredPaise,
        0,
        `Restocked inventory ${salesReturn.invoiceNumber}`,
      ),
    );
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.COGS)!,
        0,
        cogsRestoredPaise,
        `COGS reversed ${salesReturn.invoiceNumber}`,
      ),
    );
  }

  if (lines.length < 2) return null;

  return postJournalEntryInTx({
    tenantId: salesReturn.tenantId,
    operationId: `je:sales_return:${salesReturn.id}`,
    entryDate: salesReturn.returnDate,
    sourceType: "sales_return",
    sourceId: salesReturn.id,
    referenceNumber: salesReturn.invoiceNumber,
    narration: `Sales return against ${salesReturn.invoiceNumber} — ${salesReturn.customerName}`,
    lines,
    actorId,
    now: salesReturn.createdAt,
    queueSync,
  });
}

export async function postPurchaseReturnJournalInTx(params: {
  purchaseReturn: PurchaseReturnRecord;
  purchase: PurchaseRecord;
  purchaseItems?: PurchaseItemRecord[];
  returnItems?: PurchaseReturnItemRecord[];
  dueReductionPaise: number;
  supplierCreditPaise: number;
  actorId: string;
  queueSync: boolean;
}): Promise<JournalEntryRecord | null> {
  const {
    purchaseReturn,
    purchase,
    purchaseItems,
    returnItems,
    dueReductionPaise,
    supplierCreditPaise,
    actorId,
    queueSync,
  } = params;
  if (purchaseReturn.totalReturnPaise <= 0) return null;

  const accounts = await ensureDefaultAccountsInTx(
    purchaseReturn.tenantId,
    actorId,
    purchaseReturn.createdAt,
    false,
  );
  const origPurchaseItems = purchaseItems ?? purchase.items ?? [];
  const origPurchaseItemById = new Map(origPurchaseItems.map((i) => [i.id, i]));
  const effectiveReturnItems = returnItems ?? purchaseReturn.items ?? [];
  const split = splitTaxForReturn(
    purchaseReturn.totalReturnPaise,
    purchase,
    effectiveReturnItems.map((ri) => ({
      returnAmountPaise: ri.returnAmountPaise,
      quantity: ri.quantity,
      originalItem: origPurchaseItemById.get(ri.purchaseItemId),
    })),
  );
  const party = {
    partyType: "supplier" as const,
    partyId: purchaseReturn.supplierId,
    partyName: purchaseReturn.supplierName,
  };

  const lines: JournalLine[] = [];
  if (dueReductionPaise > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.ACCOUNTS_PAYABLE)!,
        dueReductionPaise,
        0,
        `Payable reduced ${purchaseReturn.invoiceNumber}`,
        party,
      ),
    );
  }
  if (supplierCreditPaise > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.SUPPLIER_ADVANCES)!,
        supplierCreditPaise,
        0,
        `Supplier credit ${purchaseReturn.invoiceNumber}`,
        party,
      ),
    );
  }

  if (split.taxable > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.INVENTORY)!,
        0,
        split.taxable,
        `Inventory returned ${purchaseReturn.invoiceNumber}`,
      ),
    );
  }
  if (split.cgst > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.INPUT_CGST)!,
        0,
        split.cgst,
        `Input CGST reversed ${purchaseReturn.invoiceNumber}`,
      ),
    );
  }
  if (split.sgst > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.INPUT_SGST)!,
        0,
        split.sgst,
        `Input SGST reversed ${purchaseReturn.invoiceNumber}`,
      ),
    );
  }
  if (split.igst > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.INPUT_IGST)!,
        0,
        split.igst,
        `Input IGST reversed ${purchaseReturn.invoiceNumber}`,
      ),
    );
  }

  if (lines.length < 2) return null;

  return postJournalEntryInTx({
    tenantId: purchaseReturn.tenantId,
    operationId: `je:purchase_return:${purchaseReturn.id}`,
    entryDate: purchaseReturn.returnDate,
    sourceType: "purchase_return",
    sourceId: purchaseReturn.id,
    referenceNumber: purchaseReturn.invoiceNumber,
    narration: `Purchase return against ${purchaseReturn.invoiceNumber} — ${purchaseReturn.supplierName}`,
    lines,
    actorId,
    now: purchaseReturn.createdAt,
    queueSync,
  });
}

export async function postExpenseJournalInTx(params: {
  expense: ExpenseRecord;
  actorId: string;
  queueSync: boolean;
  operationSuffix?: string;
}): Promise<JournalEntryRecord | null> {
  const { expense, actorId, queueSync, operationSuffix } = params;
  if (expense.amountPaise <= 0) return null;

  const accounts = await ensureDefaultAccountsInTx(
    expense.tenantId,
    actorId,
    expense.createdAt,
    false,
  );
  const expAcc = accounts.get(getExpenseAccountCode(expense.category))!;
  const payAcc = accounts.get(getSettlementAccountCode(expense.paymentMethod))!;

  return postJournalEntryInTx({
    tenantId: expense.tenantId,
    operationId: `je:expense:${expense.id}${operationSuffix ? `:${operationSuffix}` : ""}`,
    entryDate: formatIstDateKey(expense.expenseDate),
    sourceType: "expense",
    sourceId: expense.id,
    referenceNumber: expense.referenceNumber,
    narration: `Expense: ${expense.title} (${expense.category})`,
    lines: [
      buildJournalLine(expAcc, expense.amountPaise, 0, expense.title),
      buildJournalLine(payAcc, 0, expense.amountPaise, `Paid via ${expense.paymentMethod}`),
    ],
    actorId,
    now: expense.updatedAt || expense.createdAt,
    queueSync,
  });
}

export async function reverseExpenseJournalInTx(params: {
  tenantId: string;
  expenseId: string;
  reason: string;
  actorId: string;
  now: number;
  queueSync: boolean;
  originalExpenseDate?: number;
}): Promise<void> {
  const entries = await localDb.journalEntries
    .where("[tenantId+sourceType+sourceId]")
    .equals([params.tenantId, "expense", params.expenseId])
    .toArray();
  const active = entries.find((e) => e.status === "posted");
  if (!active) return;

  // Use the original expense's posting date so backdated edits/deletions net to zero
  // inside the original month/FY while preserving `params.now` as audit metadata.
  const reversalDate =
    params.originalExpenseDate !== undefined
      ? formatIstDateKey(params.originalExpenseDate)
      : active.entryDate;

  const reversal = await postJournalEntryInTx({
    tenantId: params.tenantId,
    operationId: `je:reversal:${active.id}:${params.now}`,
    entryDate: reversalDate >= active.entryDate ? reversalDate : active.entryDate,
    sourceType: "reversal",
    sourceId: active.id,
    referenceNumber: active.entryNumber,
    narration: `Reversal of ${active.entryNumber}: ${params.reason}`,
    lines: active.lines.map((l) => ({
      ...l,
      id: crypto.randomUUID(),
      debitPaise: l.creditPaise,
      creditPaise: l.debitPaise,
    })),
    reversedEntryId: active.id,
    actorId: params.actorId,
    now: params.now,
    queueSync: false,
  });

  const updatedActive: JournalEntryRecord = {
    ...active,
    status: "reversed",
    reversalEntryId: reversal.id,
    reversalReason: params.reason,
    reversedAt: params.now,
    reversedBy: params.actorId,
    updatedAt: params.now,
  };
  await localDb.journalEntries.put(updatedActive);

  if (params.queueSync) {
    await localDb.syncQueue.bulkAdd([
      buildSyncOperation({
        tenantId: params.tenantId,
        entity: "journalEntry",
        recordId: reversal.id,
        operation: "create",
        operationId: reversal.operationId,
        payload: reversal,
        actorId: params.actorId,
        createdAt: params.now,
      }),
      buildSyncOperation({
        tenantId: params.tenantId,
        entity: "journalEntry",
        recordId: updatedActive.id,
        operation: "update",
        operationId: `je:rev_mark:${updatedActive.id}:${params.now}`,
        payload: updatedActive,
        actorId: params.actorId,
        createdAt: params.now + 1,
      }),
    ]);
  }
}

export async function postPaymentLedgerJournalInTx(params: {
  entry: PaymentLedgerRecord;
  actorId: string;
  queueSync: boolean;
}): Promise<JournalEntryRecord | null> {
  const { entry, actorId, queueSync } = params;
  if (entry.amountPaise <= 0) return null;

  // Sales returns & purchase returns already post their own comprehensive JEs
  if (
    entry.entryType === "sales_return_refund" ||
    entry.entryType === "sales_return_credit" ||
    entry.entryType === "purchase_return_credit"
  ) {
    return null;
  }

  const accounts = await ensureDefaultAccountsInTx(
    entry.tenantId,
    actorId,
    entry.createdAt,
    false,
  );
  const party = {
    partyType: entry.partyType,
    partyId: entry.partyId,
    partyName: entry.partyName,
  };

  if (
    entry.entryType === "customer_opening_balance" ||
    entry.entryType === "customer_opening_adjustment"
  ) {
    const isDecrease = (entry.referenceId ?? "").startsWith("opening_adj:dec:");
    const arAcc = accounts.get(SYSTEM_ACCOUNT_CODES.ACCOUNTS_RECEIVABLE)!;
    const eqAcc = accounts.get(SYSTEM_ACCOUNT_CODES.OPENING_EQUITY)!;
    return postJournalEntryInTx({
      tenantId: entry.tenantId,
      operationId: `je:payment_ledger:${entry.id}`,
      entryDate: entry.transactionDate,
      sourceType: "opening_balance",
      sourceId: entry.id,
      referenceNumber: entry.referenceNumber,
      narration: `Customer opening balance (${entry.partyName})`,
      lines: isDecrease
        ? [
            buildJournalLine(eqAcc, entry.amountPaise, 0, entry.notes, party),
            buildJournalLine(arAcc, 0, entry.amountPaise, entry.notes, party),
          ]
        : [
            buildJournalLine(arAcc, entry.amountPaise, 0, entry.notes, party),
            buildJournalLine(eqAcc, 0, entry.amountPaise, entry.notes, party),
          ],
      actorId,
      now: entry.createdAt,
      queueSync,
    });
  }

  if (
    entry.entryType === "supplier_opening_balance" ||
    entry.entryType === "supplier_opening_adjustment"
  ) {
    const isDecrease = (entry.referenceId ?? "").startsWith("opening_adj:dec:");
    const apAcc = accounts.get(SYSTEM_ACCOUNT_CODES.ACCOUNTS_PAYABLE)!;
    const eqAcc = accounts.get(SYSTEM_ACCOUNT_CODES.OPENING_EQUITY)!;
    return postJournalEntryInTx({
      tenantId: entry.tenantId,
      operationId: `je:payment_ledger:${entry.id}`,
      entryDate: entry.transactionDate,
      sourceType: "opening_balance",
      sourceId: entry.id,
      referenceNumber: entry.referenceNumber,
      narration: `Supplier opening balance (${entry.partyName})`,
      lines: isDecrease
        ? [
            buildJournalLine(apAcc, entry.amountPaise, 0, entry.notes, party),
            buildJournalLine(eqAcc, 0, entry.amountPaise, entry.notes, party),
          ]
        : [
            buildJournalLine(eqAcc, entry.amountPaise, 0, entry.notes, party),
            buildJournalLine(apAcc, 0, entry.amountPaise, entry.notes, party),
          ],
      actorId,
      now: entry.createdAt,
      queueSync,
    });
  }

  const payAcc = accounts.get(
    entry.paymentMethod === "credit"
      ? SYSTEM_ACCOUNT_CODES.CASH
      : getSettlementAccountCode(entry.paymentMethod),
  )!;

  if (entry.entryType === "customer_receipt") {
    const lines: JournalLine[] = [
      buildJournalLine(payAcc, entry.amountPaise, 0, `Receipt from ${entry.partyName}`, party),
    ];
    if (entry.allocatedPaise > 0) {
      lines.push(
        buildJournalLine(
          accounts.get(SYSTEM_ACCOUNT_CODES.ACCOUNTS_RECEIVABLE)!,
          0,
          entry.allocatedPaise,
          `AR settled (${entry.partyName})`,
          party,
        ),
      );
    }
    if (entry.advancePaise > 0) {
      lines.push(
        buildJournalLine(
          accounts.get(SYSTEM_ACCOUNT_CODES.CUSTOMER_ADVANCES)!,
          0,
          entry.advancePaise,
          `Customer advance (${entry.partyName})`,
          party,
        ),
      );
    }
    if (lines.length < 2) return null;
    return postJournalEntryInTx({
      tenantId: entry.tenantId,
      operationId: `je:payment_ledger:${entry.id}`,
      entryDate: entry.transactionDate,
      sourceType: "payment_receipt",
      sourceId: entry.id,
      referenceNumber: entry.referenceNumber,
      narration: `Customer receipt — ${entry.partyName}`,
      lines,
      actorId,
      now: entry.createdAt,
      queueSync,
    });
  }

  if (entry.entryType === "supplier_payment") {
    const lines: JournalLine[] = [];
    if (entry.allocatedPaise > 0) {
      lines.push(
        buildJournalLine(
          accounts.get(SYSTEM_ACCOUNT_CODES.ACCOUNTS_PAYABLE)!,
          entry.allocatedPaise,
          0,
          `AP settled (${entry.partyName})`,
          party,
        ),
      );
    }
    if (entry.advancePaise > 0) {
      lines.push(
        buildJournalLine(
          accounts.get(SYSTEM_ACCOUNT_CODES.SUPPLIER_ADVANCES)!,
          entry.advancePaise,
          0,
          `Supplier advance (${entry.partyName})`,
          party,
        ),
      );
    }
    lines.push(
      buildJournalLine(payAcc, 0, entry.amountPaise, `Payment to ${entry.partyName}`, party),
    );
    if (lines.length < 2) return null;
    return postJournalEntryInTx({
      tenantId: entry.tenantId,
      operationId: `je:payment_ledger:${entry.id}`,
      entryDate: entry.transactionDate,
      sourceType: "payment_disbursement",
      sourceId: entry.id,
      referenceNumber: entry.referenceNumber,
      narration: `Supplier payment — ${entry.partyName}`,
      lines,
      actorId,
      now: entry.createdAt,
      queueSync,
    });
  }

  if (entry.entryType === "customer_receipt_reversal") {
    const lines: JournalLine[] = [];
    if (entry.allocatedPaise > 0) {
      lines.push(
        buildJournalLine(
          accounts.get(SYSTEM_ACCOUNT_CODES.ACCOUNTS_RECEIVABLE)!,
          entry.allocatedPaise,
          0,
          `AR restored on reversal (${entry.partyName})`,
          party,
        ),
      );
    }
    if (entry.advancePaise > 0) {
      lines.push(
        buildJournalLine(
          accounts.get(SYSTEM_ACCOUNT_CODES.CUSTOMER_ADVANCES)!,
          entry.advancePaise,
          0,
          `Customer advance reversed (${entry.partyName})`,
          party,
        ),
      );
    }
    lines.push(
      buildJournalLine(payAcc, 0, entry.amountPaise, `Customer receipt reversal (${entry.partyName})`, party),
    );
    if (lines.length < 2) return null;
    return postJournalEntryInTx({
      tenantId: entry.tenantId,
      operationId: `je:payment_ledger:${entry.id}`,
      entryDate: entry.transactionDate,
      sourceType: "payment_reversal",
      sourceId: entry.id,
      referenceNumber: entry.referenceNumber,
      narration: `Customer receipt reversal — ${entry.partyName}`,
      lines,
      actorId,
      now: entry.createdAt,
      queueSync,
    });
  }

  if (entry.entryType === "supplier_payment_reversal") {
    const lines: JournalLine[] = [
      buildJournalLine(payAcc, entry.amountPaise, 0, `Supplier payment reversal (${entry.partyName})`, party),
    ];
    if (entry.allocatedPaise > 0) {
      lines.push(
        buildJournalLine(
          accounts.get(SYSTEM_ACCOUNT_CODES.ACCOUNTS_PAYABLE)!,
          0,
          entry.allocatedPaise,
          `AP restored on reversal (${entry.partyName})`,
          party,
        ),
      );
    }
    if (entry.advancePaise > 0) {
      lines.push(
        buildJournalLine(
          accounts.get(SYSTEM_ACCOUNT_CODES.SUPPLIER_ADVANCES)!,
          0,
          entry.advancePaise,
          `Supplier advance reversed (${entry.partyName})`,
          party,
        ),
      );
    }
    if (lines.length < 2) return null;
    return postJournalEntryInTx({
      tenantId: entry.tenantId,
      operationId: `je:payment_ledger:${entry.id}`,
      entryDate: entry.transactionDate,
      sourceType: "payment_reversal",
      sourceId: entry.id,
      referenceNumber: entry.referenceNumber,
      narration: `Supplier payment reversal — ${entry.partyName}`,
      lines,
      actorId,
      now: entry.createdAt,
      queueSync,
    });
  }

  return null;
}

export async function postGstNoteJournalInTx(params: {
  note: GstNoteRecord;
  actorId: string;
  queueSync: boolean;
}): Promise<JournalEntryRecord | null> {
  const { note, actorId, queueSync } = params;
  // GST notes issued as statutory documentation for an existing sales/purchase
  // return do not re-post revenue/inventory impact already posted by the return.
  if (note.returnId) return null;

  const totalPaise = note.taxableValuePaise + note.totalTaxPaise;
  if (totalPaise <= 0) return null;

  const accounts = await ensureDefaultAccountsInTx(
    note.tenantId,
    actorId,
    note.createdAt,
    false,
  );
  const party = {
    partyType: note.partyType,
    partyId: note.partyId,
    partyName: note.partyName,
  };

  if (note.noteType === "credit_note") {
    const lines: JournalLine[] = [];
    if (note.taxableValuePaise > 0) {
      lines.push(
        buildJournalLine(
          accounts.get(SYSTEM_ACCOUNT_CODES.SALES_RETURNS)!,
          note.taxableValuePaise,
          0,
          `Credit Note ${note.noteNumber}`,
        ),
      );
    }
    if (note.cgstPaise > 0) {
      lines.push(
        buildJournalLine(
          accounts.get(SYSTEM_ACCOUNT_CODES.OUTPUT_CGST)!,
          note.cgstPaise,
          0,
          `Output CGST Credit Note ${note.noteNumber}`,
        ),
      );
    }
    if (note.sgstPaise > 0) {
      lines.push(
        buildJournalLine(
          accounts.get(SYSTEM_ACCOUNT_CODES.OUTPUT_SGST)!,
          note.sgstPaise,
          0,
          `Output SGST Credit Note ${note.noteNumber}`,
        ),
      );
    }
    if (note.igstPaise > 0) {
      lines.push(
        buildJournalLine(
          accounts.get(SYSTEM_ACCOUNT_CODES.OUTPUT_IGST)!,
          note.igstPaise,
          0,
          `Output IGST Credit Note ${note.noteNumber}`,
        ),
      );
    }
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.ACCOUNTS_RECEIVABLE)!,
        0,
        totalPaise,
        `AR credit ${note.noteNumber}`,
        party,
      ),
    );
    return postJournalEntryInTx({
      tenantId: note.tenantId,
      operationId: `je:gst_note:${note.id}`,
      entryDate: note.noteDate,
      sourceType: "gst_credit_note",
      sourceId: note.id,
      referenceNumber: note.noteNumber,
      narration: `GST Credit Note ${note.noteNumber} against ${note.referenceInvoiceNumber}`,
      lines,
      actorId,
      now: note.createdAt,
      queueSync,
    });
  }

  // Standalone Supplier Debit Note
  const lines: JournalLine[] = [
    buildJournalLine(
      accounts.get(SYSTEM_ACCOUNT_CODES.ACCOUNTS_PAYABLE)!,
      totalPaise,
      0,
      `AP debit ${note.noteNumber}`,
      party,
    ),
  ];
  if (note.taxableValuePaise > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.PURCHASE_DISCOUNTS)!,
        0,
        note.taxableValuePaise,
        `Debit Note ${note.noteNumber}`,
      ),
    );
  }
  if (note.cgstPaise > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.INPUT_CGST)!,
        0,
        note.cgstPaise,
        `Input CGST Debit Note ${note.noteNumber}`,
      ),
    );
  }
  if (note.sgstPaise > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.INPUT_SGST)!,
        0,
        note.sgstPaise,
        `Input SGST Debit Note ${note.noteNumber}`,
      ),
    );
  }
  if (note.igstPaise > 0) {
    lines.push(
      buildJournalLine(
        accounts.get(SYSTEM_ACCOUNT_CODES.INPUT_IGST)!,
        0,
        note.igstPaise,
        `Input IGST Debit Note ${note.noteNumber}`,
      ),
    );
  }

  return postJournalEntryInTx({
    tenantId: note.tenantId,
    operationId: `je:gst_note:${note.id}`,
    entryDate: note.noteDate,
    sourceType: "gst_debit_note",
    sourceId: note.id,
    referenceNumber: note.noteNumber,
    narration: `GST Debit Note ${note.noteNumber} against ${note.referenceInvoiceNumber}`,
    lines,
    actorId,
    now: note.createdAt,
    queueSync,
  });
}

export async function postInventoryAdjustmentJournalInTx(params: {
  movement: StockMovementRecord;
  batchPurchasePaise: number;
  isOpeningStock?: boolean;
  actorId: string;
  queueSync: boolean;
}): Promise<JournalEntryRecord | null> {
  const { movement, batchPurchasePaise, isOpeningStock, actorId, queueSync } = params;
  if (
    movement.type !== "adjustment" &&
    movement.type !== "damage"
  ) {
    return null;
  }
  const valuePaise = Math.abs(movement.quantityChange) * batchPurchasePaise;
  if (valuePaise <= 0) return null;

  const accounts = await ensureDefaultAccountsInTx(
    movement.tenantId,
    actorId,
    movement.createdAt,
    false,
  );
  const invAcc = accounts.get(SYSTEM_ACCOUNT_CODES.INVENTORY)!;
  const counterAcc = isOpeningStock
    ? accounts.get(SYSTEM_ACCOUNT_CODES.OPENING_EQUITY)!
    : accounts.get(SYSTEM_ACCOUNT_CODES.INVENTORY_ADJUSTMENT)!;

  return postJournalEntryInTx({
    tenantId: movement.tenantId,
    operationId: `je:stock_mov:${movement.id}`,
    entryDate: formatIstDateKey(movement.createdAt),
    sourceType: isOpeningStock ? "opening_balance" : "inventory_adjustment",
    sourceId: movement.id,
    referenceNumber: movement.batchId.slice(0, 8).toUpperCase(),
    narration: movement.note || "Inventory stock adjustment",
    lines:
      movement.quantityChange > 0
        ? [
            buildJournalLine(invAcc, valuePaise, 0, movement.note),
            buildJournalLine(counterAcc, 0, valuePaise, movement.note),
          ]
        : [
            buildJournalLine(counterAcc, valuePaise, 0, movement.note),
            buildJournalLine(invAcc, 0, valuePaise, movement.note),
          ],
    actorId,
    now: movement.createdAt,
    queueSync,
  });
}

/**
 * Backfills missing idempotent accounting journal entries for any historical
 * operational records created before Phase 4 (safe across repeat invocations).
 */
export async function backfillAccountingLedger(
  tenantId: string,
  performedBy?: string,
  options?: { queueSync?: boolean },
): Promise<{ accountsSeeded: number; journalEntriesCreated: number }> {
  const access = assertTenantAccess(tenantId, "Accounting", "manage");
  assertPermission(
    canManageChartOfAccounts(access.role) || access.role === "owner",
    "Only owner, manager, or accountant can rebuild/backfill the accounting ledger.",
  );
  const actorId = performedBy?.trim() || access.userId;
  const queueSync = options?.queueSync ?? true;
  const now = Date.now();
  let accountsSeeded = 0;
  let journalEntriesCreated = 0;

  await localDb.transaction(
    "rw",
    [
      localDb.accounts,
      localDb.journalEntries,
      localDb.sales,
      localDb.saleItems,
      localDb.purchases,
      localDb.purchaseItems,
      localDb.table("salesReturns"),
      localDb.table("salesReturnItems"),
      localDb.table("purchaseReturns"),
      localDb.table("purchaseReturnItems"),
      localDb.expenses,
      localDb.table("paymentLedger"),
      localDb.paymentAllocations,
      localDb.gstNotes,
      localDb.batches,
      localDb.stockMovements,
      localDb.auditLogs,
      localDb.syncQueue,
    ],
    async () => {
      const preAccounts = await localDb.accounts
        .where("tenantId")
        .equals(access.tenantId)
        .count();
      await ensureDefaultAccountsInTx(access.tenantId, actorId, now, queueSync);
      const postAccounts = await localDb.accounts
        .where("tenantId")
        .equals(access.tenantId)
        .count();
      accountsSeeded = Math.max(0, postAccounts - preAccounts);

      const preEntries = await localDb.journalEntries
        .where("tenantId")
        .equals(access.tenantId)
        .count();

      const [
        batches,
        sales,
        saleItems,
        purchases,
        purchaseItems,
        salesReturns,
        salesReturnItems,
        purchaseReturns,
        purchaseReturnItems,
        expenses,
        paymentLedger,
        paymentAllocations,
        gstNotes,
        stockMovements,
        existingJournals,
      ] = await Promise.all([
        localDb.batches.where("tenantId").equals(access.tenantId).toArray(),
        localDb.sales.where("tenantId").equals(access.tenantId).toArray(),
        localDb.saleItems.where("tenantId").equals(access.tenantId).toArray(),
        localDb.purchases.where("tenantId").equals(access.tenantId).toArray(),
        localDb.purchaseItems.where("tenantId").equals(access.tenantId).toArray(),
        localDb
          .table<SalesReturnRecord>("salesReturns")
          .where("tenantId")
          .equals(access.tenantId)
          .toArray(),
        localDb
          .table<SalesReturnItemRecord>("salesReturnItems")
          .where("tenantId")
          .equals(access.tenantId)
          .toArray(),
        localDb
          .table<PurchaseReturnRecord>("purchaseReturns")
          .where("tenantId")
          .equals(access.tenantId)
          .toArray(),
        localDb
          .table<PurchaseReturnItemRecord>("purchaseReturnItems")
          .where("tenantId")
          .equals(access.tenantId)
          .toArray(),
        localDb.expenses.where("tenantId").equals(access.tenantId).toArray(),
        localDb
          .table<PaymentLedgerRecord>("paymentLedger")
          .where("tenantId")
          .equals(access.tenantId)
          .toArray(),
        localDb.paymentAllocations.where("tenantId").equals(access.tenantId).toArray(),
        localDb.gstNotes.where("tenantId").equals(access.tenantId).toArray(),
        localDb.stockMovements.where("tenantId").equals(access.tenantId).toArray(),
        localDb.journalEntries.where("tenantId").equals(access.tenantId).toArray(),
      ]);

      const batchesById = new Map<string, BatchRecord>(
        batches.map((b) => [b.id, b]),
      );
      const itemsBySale = new Map<string, SaleItemRecord[]>();
      for (const si of saleItems) {
        const list = itemsBySale.get(si.saleId) ?? [];
        list.push(si);
        itemsBySale.set(si.saleId, list);
      }
      const itemsByPurchase = new Map<string, PurchaseItemRecord[]>();
      for (const pi of purchaseItems) {
        const list = itemsByPurchase.get(pi.purchaseId) ?? [];
        list.push(pi);
        itemsByPurchase.set(pi.purchaseId, list);
      }
      const salesById = new Map<string, SaleRecord>(sales.map((s) => [s.id, s]));
      const purchasesById = new Map<string, PurchaseRecord>(
        purchases.map((p) => [p.id, p]),
      );
      const returnItemsByReturn = new Map<string, SalesReturnItemRecord[]>();
      for (const ri of salesReturnItems) {
        const list = returnItemsByReturn.get(ri.returnId) ?? [];
        list.push(ri);
        returnItemsByReturn.set(ri.returnId, list);
      }
      const purchaseReturnItemsByReturn = new Map<string, PurchaseReturnItemRecord[]>();
      for (const pri of purchaseReturnItems) {
        const list = purchaseReturnItemsByReturn.get(pri.returnId) ?? [];
        list.push(pri);
        purchaseReturnItemsByReturn.set(pri.returnId, list);
      }
      const expenseIdsWithExistingJournals = new Set(
        existingJournals
          .filter((j) => j.sourceType === "expense" && Boolean(j.sourceId))
          .map((j) => j.sourceId!),
      );

      for (const purchase of purchases) {
        await postPurchaseJournalInTx({ purchase, actorId, queueSync });
      }
      for (const sale of sales) {
        await postSaleJournalInTx({
          sale,
          saleItems: itemsBySale.get(sale.id) ?? sale.items ?? [],
          batchesById,
          actorId,
          queueSync,
        });
      }

      const sortedSalesReturns = [...salesReturns].sort(
        (a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id),
      );
      const priorReturnsBySale = new Map<string, SalesReturnRecord[]>();
      for (const sr of sortedSalesReturns) {
        const sale = salesById.get(sr.saleId);
        if (!sale) continue;
        const priorReturns = priorReturnsBySale.get(sale.id) ?? [];
        const preReturnBalance = deriveSaleBalance(
          sale,
          priorReturns,
          paymentAllocations.filter(
            (a) =>
              a.targetType === "sale" &&
              a.targetId === sale.id &&
              a.createdAt <= sr.createdAt,
          ),
        );
        const dueReductionPaise = Math.min(preReturnBalance.duePaise, sr.totalReturnPaise);
        const refundOrCreditPaise = sr.totalReturnPaise - dueReductionPaise;

        await postSalesReturnJournalInTx({
          salesReturn: sr,
          returnItems: returnItemsByReturn.get(sr.id) ?? sr.items ?? [],
          sale,
          saleItems: itemsBySale.get(sale.id) ?? sale.items ?? [],
          dueReductionPaise,
          refundOrCreditPaise,
          batchesById,
          actorId,
          queueSync,
        });
        priorReturns.push(sr);
        priorReturnsBySale.set(sale.id, priorReturns);
      }

      const sortedPurchaseReturns = [...purchaseReturns].sort(
        (a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id),
      );
      const priorReturnsByPurchase = new Map<string, PurchaseReturnRecord[]>();
      for (const pr of sortedPurchaseReturns) {
        const purchase = purchasesById.get(pr.purchaseId);
        if (!purchase) continue;
        const priorReturns = priorReturnsByPurchase.get(purchase.id) ?? [];
        const preReturnBalance = derivePurchaseBalance(
          purchase,
          priorReturns,
          paymentAllocations.filter(
            (a) =>
              a.targetType === "purchase" &&
              a.targetId === purchase.id &&
              a.createdAt <= pr.createdAt,
          ),
        );
        const dueReductionPaise = Math.min(preReturnBalance.duePaise, pr.totalReturnPaise);
        const supplierCreditPaise = pr.totalReturnPaise - dueReductionPaise;

        await postPurchaseReturnJournalInTx({
          purchaseReturn: pr,
          purchase,
          purchaseItems: itemsByPurchase.get(purchase.id) ?? purchase.items ?? [],
          returnItems: purchaseReturnItemsByReturn.get(pr.id) ?? pr.items ?? [],
          dueReductionPaise,
          supplierCreditPaise,
          actorId,
          queueSync,
        });
        priorReturns.push(pr);
        priorReturnsByPurchase.set(purchase.id, priorReturns);
      }

      for (const exp of expenses) {
        // Avoid duplicating an expense journal when a legacy expense was edited post-Phase-4
        // (its original journal was reversed and replaced with a timestamp-suffixed active entry).
        if (expenseIdsWithExistingJournals.has(exp.id)) {
          continue;
        }
        await postExpenseJournalInTx({ expense: exp, actorId, queueSync });
      }
      for (const ledger of paymentLedger) {
        await postPaymentLedgerJournalInTx({ entry: ledger, actorId, queueSync });
      }
      for (const note of gstNotes) {
        await postGstNoteJournalInTx({ note, actorId, queueSync });
      }
      for (const mov of stockMovements) {
        if (mov.type === "adjustment" || mov.type === "damage") {
          const batch = batchesById.get(mov.batchId);
          if (batch) {
            await postInventoryAdjustmentJournalInTx({
              movement: mov,
              batchPurchasePaise: batch.purchasePaise,
              isOpeningStock: mov.note === "Opening stock",
              actorId,
              queueSync,
            });
          }
        }
      }

      const postEntries = await localDb.journalEntries
        .where("tenantId")
        .equals(access.tenantId)
        .count();
      journalEntriesCreated = Math.max(0, postEntries - preEntries);

      if (accountsSeeded > 0 || journalEntriesCreated > 0) {
        const audit: AuditLogRecord = {
          id: crypto.randomUUID(),
          tenantId: access.tenantId,
          entity: "journal_entry",
          entityId: access.tenantId,
          action: "post",
          description: `Historical ledger backfill seeded ${accountsSeeded} account(s) and posted ${journalEntriesCreated} missing journal entry(ies).`,
          performedBy: actorId,
          performedByName: access.role,
          createdAt: now,
          metadata: {
            operation: "ledger_backfill",
            accountsSeeded,
            journalEntriesCreated,
            queueSync,
          },
        };
        await localDb.auditLogs.add(audit);
        if (queueSync) {
          await localDb.syncQueue.add(
            buildSyncOperation({
              tenantId: access.tenantId,
              entity: "auditLog",
              recordId: audit.id,
              operation: "create",
              payload: audit,
              actorId,
              createdAt: now,
            }),
          );
        }
      }
    },
  );

  return { accountsSeeded, journalEntriesCreated };
}
