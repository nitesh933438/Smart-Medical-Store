
import { assertPermission, assertTenantAccess } from "./serviceAccess";
import { canDeleteStoreRecord } from "../../app/permissions";

import Dexie from "dexie";

import { localDb } from "./db";
import {
  postExpenseJournalInTx,
  reverseExpenseJournalInTx,
} from "./accountingEngine";
import { buildSyncOperation } from "./syncQueueService";

import type {
  ExpenseCategory,
  ExpenseRecord,
  PaymentMethod,
  SyncOperation,
} from "../../types/domain";

export interface CreateExpenseInput {
  tenantId: string;
  category: ExpenseCategory;
  title: string;
  amountPaise: number;
  paymentMethod: PaymentMethod;
  expenseDate: number;
  description?: string;
  referenceNumber?: string;
  createdBy: string;
}

export type UpdateExpenseInput = Partial<
  Omit<CreateExpenseInput, "tenantId" | "createdBy">
>;

export interface ExpenseSummary {
  totalExpensesPaise: number;
  totalCount: number;
  categoryTotals: Record<ExpenseCategory, number>;
  paymentTotals: Record<PaymentMethod, number>;
}

const expenseCategories: ExpenseCategory[] = [
  "rent",
  "salary",
  "electricity",
  "transport",
  "maintenance",
  "office_supplies",
  "other",
];

const paymentMethods: PaymentMethod[] = [
  "cash",
  "upi",
  "card",
  "bank_transfer",
  "credit",
  "other",
];

function createId(): string {
  return crypto.randomUUID();
}

function normalize(value?: string): string | undefined {
  const result = value?.trim();
  return result || undefined;
}

function validateExpense(
  input: CreateExpenseInput | UpdateExpenseInput
): void {
  if ("category" in input && input.category !== undefined) {
    if (!expenseCategories.includes(input.category)) {
      throw new Error("Invalid expense category.");
    }
  }

  if ("title" in input && input.title !== undefined) {
    if (!input.title.trim()) {
      throw new Error("Expense title is required.");
    }
  }

  if ("amountPaise" in input && input.amountPaise !== undefined) {
    if (
      !Number.isSafeInteger(input.amountPaise) ||
      input.amountPaise <= 0
    ) {
      throw new Error("Expense amount must be greater than zero.");
    }
  }

  if ("paymentMethod" in input && input.paymentMethod !== undefined) {
    if (!paymentMethods.includes(input.paymentMethod)) {
      throw new Error("Invalid payment method.");
    }
  }

  if ("expenseDate" in input && input.expenseDate !== undefined) {
    if (
      !Number.isSafeInteger(input.expenseDate) ||
      input.expenseDate <= 0
    ) {
      throw new Error("Invalid expense date.");
    }
  }
}

function createSyncOperation(
  tenantId: string,
  recordId: string,
  operation: SyncOperation["operation"],
  payload: unknown
): SyncOperation {
  return buildSyncOperation({
    tenantId,
    entity: "expense",
    recordId,
    operation,
    payload,
  });
}

export async function getExpenses(
  tenantId: string
): Promise<ExpenseRecord[]> {
  assertTenantAccess(tenantId, "Expenses", "view");

  if (!tenantId) return [];

  return localDb.expenses
    .where("[tenantId+expenseDate]")
    .between(
      [tenantId, Dexie.minKey],
      [tenantId, Dexie.maxKey]
    )
    .reverse()
    .toArray();
}

export async function searchExpenses(
  tenantId: string,
  query: string
): Promise<ExpenseRecord[]> {
  const expenses = await getExpenses(tenantId);
  const term = query.trim().toLowerCase();

  if (!term) return expenses;

  return expenses.filter(
    (expense) =>
      expense.title.toLowerCase().includes(term) ||
      expense.category.toLowerCase().includes(term) ||
      expense.description?.toLowerCase().includes(term) ||
      expense.referenceNumber?.toLowerCase().includes(term) ||
      expense.paymentMethod.toLowerCase().includes(term)
  );
}

export async function addExpense(
  input: CreateExpenseInput
): Promise<ExpenseRecord> {
  const access = assertTenantAccess(input.tenantId, "Expenses", "manage");

  if (!input.tenantId.trim()) {
    throw new Error("Store information is required.");
  }

  if (!input.createdBy.trim() || input.createdBy !== access.userId) {
    throw new Error("The active user does not match the expense creator.");
  }

  validateExpense(input);

  const now = Date.now();

  const expense: ExpenseRecord = {
    id: createId(),
    tenantId: input.tenantId,
    category: input.category,
    title: input.title.trim(),
    amountPaise: input.amountPaise,
    paymentMethod: input.paymentMethod,
    expenseDate: input.expenseDate,
    description: normalize(input.description),
    referenceNumber: normalize(input.referenceNumber),
    createdAt: now,
    updatedAt: now,
    createdBy: input.createdBy,
  };

  const syncOperation = createSyncOperation(
    input.tenantId,
    expense.id,
    "create",
    expense
  );

  await localDb.transaction(
    "rw",
    [localDb.expenses, localDb.accounts, localDb.journalEntries, localDb.syncQueue],
    async () => {
      await localDb.expenses.add(expense);
      await localDb.syncQueue.add(syncOperation);
      await postExpenseJournalInTx({
        expense,
        actorId: access.userId,
        queueSync: true,
      });
    }
  );

  return expense;
}

export async function updateExpense(
  tenantId: string,
  expenseId: string,
  changes: UpdateExpenseInput
): Promise<ExpenseRecord> {
  const access = assertTenantAccess(tenantId, "Expenses", "manage");

  validateExpense(changes);

  const existing = await localDb.expenses.get(expenseId);

  if (!existing || existing.tenantId !== tenantId) {
    throw new Error("Expense not found.");
  }

  const now = Date.now();
  const updated: ExpenseRecord = {
    ...existing,
    ...changes,
    title: changes.title?.trim() ?? existing.title,
    description:
      changes.description !== undefined
        ? normalize(changes.description)
        : existing.description,
    referenceNumber:
      changes.referenceNumber !== undefined
        ? normalize(changes.referenceNumber)
        : existing.referenceNumber,
    updatedAt: now,
  };

  const syncOperation = createSyncOperation(
    tenantId,
    expenseId,
    "update",
    updated
  );

  await localDb.transaction(
    "rw",
    [localDb.expenses, localDb.accounts, localDb.journalEntries, localDb.syncQueue],
    async () => {
      await localDb.expenses.put(updated);
      await localDb.syncQueue.add(syncOperation);
      const existingExpenseJournals = await localDb.journalEntries
        .where("[tenantId+sourceType+sourceId]")
        .equals([tenantId, "expense", expenseId])
        .count();
      await reverseExpenseJournalInTx({
        tenantId,
        expenseId,
        reason: `Expense updated (${updated.title})`,
        actorId: access.userId,
        now,
        queueSync: true,
        originalExpenseDate: existing.expenseDate,
      });
      await postExpenseJournalInTx({
        expense: updated,
        actorId: access.userId,
        queueSync: true,
        operationSuffix: existingExpenseJournals > 0 ? String(now) : undefined,
      });
    }
  );

  return updated;
}

export async function deleteExpense(
  tenantId: string,
  expenseId: string
): Promise<void> {
  const access = assertTenantAccess(tenantId, "Expenses", "manage");
  assertPermission(
    canDeleteStoreRecord(access.role),
    "Only the store owner or manager can delete expenses.",
  );

  const existing = await localDb.expenses.get(expenseId);

  if (!existing || existing.tenantId !== tenantId) {
    throw new Error("Expense not found.");
  }

  const now = Date.now();
  const syncOperation = createSyncOperation(
    tenantId,
    expenseId,
    "delete",
    {
      id: expenseId,
      tenantId,
    }
  );

  await localDb.transaction(
    "rw",
    [localDb.expenses, localDb.journalEntries, localDb.syncQueue],
    async () => {
      await localDb.expenses.delete(expenseId);
      await localDb.syncQueue.add(syncOperation);
      await reverseExpenseJournalInTx({
        tenantId,
        expenseId,
        reason: `Expense deleted (${existing.title})`,
        actorId: access.userId,
        now,
        queueSync: true,
        originalExpenseDate: existing.expenseDate,
      });
    }
  );
}

export async function getExpenseSummary(
  tenantId: string,
  startDate?: number,
  endDate?: number
): Promise<ExpenseSummary> {
  const expenses = await getExpenses(tenantId);

  const filtered = expenses.filter((expense) => {
    if (startDate !== undefined && expense.expenseDate < startDate) {
      return false;
    }

    if (endDate !== undefined && expense.expenseDate > endDate) {
      return false;
    }

    return true;
  });

  const categoryTotals: Record<ExpenseCategory, number> = {
    rent: 0,
    salary: 0,
    electricity: 0,
    transport: 0,
    maintenance: 0,
    office_supplies: 0,
    other: 0,
  };

  const paymentTotals: Record<PaymentMethod, number> = {
    cash: 0,
    upi: 0,
    card: 0,
    bank_transfer: 0,
    credit: 0,
    other: 0,
  };

  let totalExpensesPaise = 0;

  for (const expense of filtered) {
    totalExpensesPaise += expense.amountPaise;
    categoryTotals[expense.category] += expense.amountPaise;
    paymentTotals[expense.paymentMethod] += expense.amountPaise;
  }

  return {
    totalExpensesPaise,
    totalCount: filtered.length,
    categoryTotals,
    paymentTotals,
  };
}
