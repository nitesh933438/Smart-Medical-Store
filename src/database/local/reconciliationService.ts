import { localDb } from "./db";
import {
  assertActorMatchesSession,
  assertPermission,
  assertTenantAccess,
} from "./serviceAccess";
import { buildSyncOperation } from "./syncQueueService";
import {
  canCloseReconciliation,
  canReconcileBooks,
  canReopenReconciliation,
} from "../../app/permissions";
import { ensureDefaultChartOfAccounts } from "./accountingEngine";
import { isValidIsoDateKey, parseRupeesToPaise } from "../../utils/gst";
import type { AuditLogRecord } from "../../types/domain";
import type {
  BankStatementLineRecord,
  JournalEntryRecord,
  ReconciliationBookType,
  ReconciliationHistoryAction,
  ReconciliationHistoryRecord,
  ReconciliationRecord,
} from "../../types/accountingTypes";

const MAX_STATEMENT_CSV_BYTES = 2 * 1024 * 1024; // 2 MB CSV safety limit

export interface ParsedBankStatementRow {
  lineDate: string;
  description: string;
  referenceNumber?: string;
  debitPaise: number;
  creditPaise: number;
  signedAmountPaise: number;
  balancePaise?: number;
  fingerprint: string;
}

function normalizeDateToken(raw: string): string | null {
  const clean = raw.trim();
  if (isValidIsoDateKey(clean)) return clean;

  // Support DD/MM/YYYY or DD-MM-YYYY (common Indian bank statement CSV format)
  const dmy = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(clean);
  if (dmy) {
    const candidate = `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
    if (isValidIsoDateKey(candidate)) return candidate;
  }
  return null;
}

function parseSignedCurrencyPaise(raw: string): number | null {
  const trimmed = raw.trim().replace(/[₹,\s]/g, "");
  if (!trimmed || trimmed === "-") return 0;
  const negative = trimmed.startsWith("-");
  const unsigned = negative || trimmed.startsWith("+") ? trimmed.slice(1) : trimmed;
  const parsed = parseRupeesToPaise(unsigned);
  if (parsed === null) return null;
  return negative ? -parsed : parsed;
}

function splitCsvRow(line: string): string[] {
  const out: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      out.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  out.push(current);
  return out;
}

export function buildStatementLineFingerprint(
  accountId: string,
  row: Pick<
    ParsedBankStatementRow,
    "lineDate" | "debitPaise" | "creditPaise" | "referenceNumber" | "description"
  >,
): string {
  const normDesc = row.description.trim().toLowerCase().replace(/\s+/g, " ");
  const normRef = (row.referenceNumber ?? "").trim().toLowerCase();
  const base = `${accountId}|${row.lineDate}|${row.debitPaise}|${row.creditPaise}|${normRef}|${normDesc}`;
  // Deterministic 53-bit FNV-1a-style hash paired with date & amount prefix
  let hash = 2166136261;
  for (let i = 0; i < base.length; i += 1) {
    hash ^= base.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `stmt:${row.lineDate}:${row.debitPaise}:${row.creditPaise}:${(hash >>> 0).toString(16)}`;
}

/**
 * Documented Bank Statement CSV format:
 * Header columns (case-insensitive):
 *   Date, Description, Reference, Debit, Credit, Balance
 * Also accepts aliases:
 *   - Particulars / Narration for Description
 *   - Ref / Cheque / UTR for Reference
 *   - Withdrawal / DR for Debit; Deposit / CR for Credit
 *   - Amount (signed positive = deposit/credit, negative = withdrawal/debit)
 */
export function parseBankStatementCsv(
  csvText: string,
  accountId: string,
): ParsedBankStatementRow[] {
  if (typeof csvText !== "string" || !csvText.trim()) {
    throw new Error("Bank statement CSV is empty.");
  }
  if (csvText.length > MAX_STATEMENT_CSV_BYTES) {
    throw new Error("Bank statement CSV exceeds the 2 MB file size limit.");
  }

  const rawLines = csvText
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .filter((l) => l.trim().length > 0);

  if (rawLines.length < 2) {
    throw new Error(
      "Bank statement CSV must include a header row and at least one transaction row.",
    );
  }

  const headers = splitCsvRow(rawLines[0]).map((h) => h.trim().toLowerCase());
  const findCol = (candidates: string[]) => {
    const exactIdx = headers.findIndex((h) => candidates.includes(h));
    if (exactIdx >= 0) return exactIdx;
    return headers.findIndex((h) =>
      candidates.some((c) => c.length >= 3 && h.includes(c)),
    );
  };

  const dateCol = findCol(["date", "txn date", "value date"]);
  const descCol = findCol(["description", "particulars", "narration", "memo"]);
  const refCol = findCol(["reference", "ref", "utr", "cheque"]);
  const debitCol = findCol(["debit", "withdrawal", "dr", "debit amount"]);
  const creditCol = findCol(["credit", "deposit", "cr", "credit amount"]);
  const amountCol = findCol(["amount"]);
  const balCol = findCol(["balance"]);

  if (dateCol < 0 || descCol < 0) {
    throw new Error(
      "Bank CSV header must contain Date and Description/Narration columns.",
    );
  }
  if (debitCol < 0 && creditCol < 0 && amountCol < 0) {
    throw new Error(
      "Bank CSV header must contain Debit/Credit columns or a signed Amount column.",
    );
  }

  const rows: ParsedBankStatementRow[] = [];

  for (let idx = 1; idx < rawLines.length; idx += 1) {
    const lineNo = idx + 1;
    const cells = splitCsvRow(rawLines[idx]);
    const rawDate = cells[dateCol] ?? "";
    const lineDate = normalizeDateToken(rawDate);
    if (!lineDate) {
      throw new Error(
        `Row ${lineNo}: invalid date "${rawDate}". Expected YYYY-MM-DD or DD/MM/YYYY.`,
      );
    }

    const description = (cells[descCol] ?? "").trim();
    if (!description) {
      throw new Error(`Row ${lineNo}: transaction description is required.`);
    }

    const referenceNumber =
      refCol >= 0 ? (cells[refCol] ?? "").trim() || undefined : undefined;

    let debitPaise = 0;
    let creditPaise = 0;

    if (debitCol >= 0 || creditCol >= 0) {
      const drParsed =
        debitCol >= 0 ? parseSignedCurrencyPaise(cells[debitCol] ?? "") : 0;
      const crParsed =
        creditCol >= 0 ? parseSignedCurrencyPaise(cells[creditCol] ?? "") : 0;
      if (drParsed === null || crParsed === null || drParsed < 0 || crParsed < 0) {
        throw new Error(
          `Row ${lineNo}: invalid Debit/Credit amount.`,
        );
      }
      debitPaise = drParsed;
      creditPaise = crParsed;
    } else if (amountCol >= 0) {
      const amt = parseSignedCurrencyPaise(cells[amountCol] ?? "");
      if (amt === null) {
        throw new Error(`Row ${lineNo}: invalid Amount value.`);
      }
      if (amt >= 0) creditPaise = amt;
      else debitPaise = Math.abs(amt);
    }

    if ((debitPaise > 0 && creditPaise > 0) || (debitPaise === 0 && creditPaise === 0)) {
      throw new Error(
        `Row ${lineNo}: statement line must have either a positive Debit or a positive Credit (not both or zero).`,
      );
    }

    let balancePaise: number | undefined;
    if (balCol >= 0 && (cells[balCol] ?? "").trim()) {
      const parsedBal = parseSignedCurrencyPaise(cells[balCol] ?? "");
      if (parsedBal === null) {
        throw new Error(`Row ${lineNo}: invalid Balance value.`);
      }
      balancePaise = parsedBal;
    }

    const baseRow = {
      lineDate,
      description,
      referenceNumber,
      debitPaise,
      creditPaise,
      signedAmountPaise: creditPaise - debitPaise,
      balancePaise,
    };

    rows.push({
      ...baseRow,
      fingerprint: buildStatementLineFingerprint(accountId, baseRow),
    });
  }

  return rows;
}

async function computeBookBalancesForPeriod(
  tenantId: string,
  accountId: string,
  normalBalance: "debit" | "credit",
  periodStart: string,
  periodEnd: string,
): Promise<{
  bookOpeningBalancePaise: number;
  bookClosingBalancePaise: number;
  candidateEntries: JournalEntryRecord[];
}> {
  const allEntries = await localDb.journalEntries
    .where("tenantId")
    .equals(tenantId)
    .toArray();
  const posted = allEntries.filter(
    (e) => e.status === "posted" || e.status === "reversed",
  );

  let openDelta = 0;
  let periodDelta = 0;
  const candidateEntries: JournalEntryRecord[] = [];

  for (const entry of posted) {
    if (entry.entryDate > periodEnd) continue;
    let entryNet = 0;
    let touchesAccount = false;
    for (const line of entry.lines) {
      if (line.accountId !== accountId) continue;
      touchesAccount = true;
      entryNet +=
        normalBalance === "debit"
          ? line.debitPaise - line.creditPaise
          : line.creditPaise - line.debitPaise;
    }
    if (!touchesAccount) continue;
    if (entry.entryDate < periodStart) {
      openDelta += entryNet;
    } else {
      periodDelta += entryNet;
      candidateEntries.push(entry);
    }
  }

  candidateEntries.sort(
    (a, b) => b.entryDate.localeCompare(a.entryDate) || b.createdAt - a.createdAt,
  );

  return {
    bookOpeningBalancePaise: openDelta,
    bookClosingBalancePaise: openDelta + periodDelta,
    candidateEntries,
  };
}

async function recomputeReconciliationSummaryInTx(
  reconciliation: ReconciliationRecord,
): Promise<ReconciliationRecord> {
  const lines = await localDb.bankStatementLines
    .where("[tenantId+reconciliationId]")
    .equals([reconciliation.tenantId, reconciliation.id])
    .toArray();

  let matchedSignedDelta = 0;
  let matchedCount = 0;
  let unmatchedCount = 0;

  for (const line of lines) {
    if (line.matchStatus === "matched") {
      matchedSignedDelta += line.signedAmountPaise;
      matchedCount += 1;
    } else if (line.matchStatus === "partially_matched") {
      const sign = line.signedAmountPaise >= 0 ? 1 : -1;
      matchedSignedDelta += sign * line.matchedAmountPaise;
      matchedCount += 1;
    } else {
      unmatchedCount += 1;
    }
  }

  const clearedBalancePaise =
    reconciliation.statementOpeningBalancePaise + matchedSignedDelta;
  const unreconciledDifferencePaise =
    reconciliation.statementClosingBalancePaise - clearedBalancePaise;

  const updated: ReconciliationRecord = {
    ...reconciliation,
    clearedBalancePaise,
    unreconciledDifferencePaise,
    matchedCount,
    unmatchedCount,
    updatedAt: Date.now(),
  };
  await localDb.reconciliations.put(updated);
  return updated;
}

async function appendReconciliationHistoryInTx(params: {
  tenantId: string;
  reconciliationId: string;
  action: ReconciliationHistoryAction;
  statementLineId?: string;
  journalEntryIds?: string[];
  amountPaise?: number;
  reason?: string;
  actorId: string;
  actorRole: string;
  now: number;
}): Promise<ReconciliationHistoryRecord> {
  const rec: ReconciliationHistoryRecord = {
    id: crypto.randomUUID(),
    tenantId: params.tenantId,
    reconciliationId: params.reconciliationId,
    action: params.action,
    statementLineId: params.statementLineId,
    journalEntryIds: params.journalEntryIds,
    amountPaise: params.amountPaise,
    reason: params.reason,
    performedBy: params.actorId,
    performedByName: params.actorRole,
    createdAt: params.now,
  };
  await localDb.reconciliationHistory.add(rec);
  await localDb.syncQueue.add(
    buildSyncOperation({
      tenantId: params.tenantId,
      entity: "reconciliationHistory",
      recordId: rec.id,
      operation: "create",
      payload: rec,
      actorId: params.actorId,
      createdAt: params.now,
    }),
  );
  return rec;
}

export async function getReconciliations(
  tenantId: string,
): Promise<ReconciliationRecord[]> {
  assertTenantAccess(tenantId, "Bank Reconciliation", "view");
  const rows = await localDb.reconciliations
    .where("tenantId")
    .equals(tenantId)
    .toArray();
  return rows.sort(
    (a, b) => b.periodEnd.localeCompare(a.periodEnd) || b.createdAt - a.createdAt,
  );
}

export async function getReconciliationDetail(
  tenantId: string,
  reconciliationId: string,
): Promise<{
  reconciliation: ReconciliationRecord;
  lines: BankStatementLineRecord[];
  history: ReconciliationHistoryRecord[];
  candidateEntries: JournalEntryRecord[];
}> {
  assertTenantAccess(tenantId, "Bank Reconciliation", "view");
  const recon = await localDb.reconciliations.get(reconciliationId);
  if (!recon || recon.tenantId !== tenantId) {
    throw new Error("Reconciliation record not found.");
  }

  const [lines, history, account] = await Promise.all([
    localDb.bankStatementLines
      .where("[tenantId+reconciliationId]")
      .equals([tenantId, reconciliationId])
      .toArray(),
    localDb.reconciliationHistory
      .where("[tenantId+reconciliationId]")
      .equals([tenantId, reconciliationId])
      .toArray(),
    localDb.accounts.get(recon.accountId),
  ]);

  const { candidateEntries } = await computeBookBalancesForPeriod(
    tenantId,
    recon.accountId,
    account?.normalBalance ?? "debit",
    recon.periodStart,
    recon.periodEnd,
  );

  return {
    reconciliation: recon,
    lines: lines.sort((a, b) => a.lineDate.localeCompare(b.lineDate)),
    history: history.sort((a, b) => b.createdAt - a.createdAt),
    candidateEntries,
  };
}

export async function createReconciliationSession(input: {
  tenantId: string;
  accountId: string;
  bookType: ReconciliationBookType;
  periodStart: string;
  periodEnd: string;
  statementOpeningBalancePaise: number;
  statementClosingBalancePaise: number;
  notes?: string;
  createdBy: string;
}): Promise<ReconciliationRecord> {
  const access = assertTenantAccess(
    input.tenantId,
    "Bank Reconciliation",
    "manage",
  );
  assertPermission(
    canReconcileBooks(access.role),
    "Only owner, manager, or accountant can manage reconciliations.",
  );
  assertActorMatchesSession(access, input.createdBy, "create reconciliation");

  if (!isValidIsoDateKey(input.periodStart) || !isValidIsoDateKey(input.periodEnd)) {
    throw new Error("Period start and end dates must be valid YYYY-MM-DD dates.");
  }
  if (input.periodStart > input.periodEnd) {
    throw new Error("Reconciliation period start cannot exceed end date.");
  }
  if (
    !Number.isSafeInteger(input.statementOpeningBalancePaise) ||
    !Number.isSafeInteger(input.statementClosingBalancePaise)
  ) {
    throw new Error("Statement balances must be valid integer paise amounts.");
  }

  await ensureDefaultChartOfAccounts(access.tenantId, access.userId);
  const account = await localDb.accounts.get(input.accountId);
  if (!account || account.tenantId !== access.tenantId) {
    throw new Error("Selected cash/bank account not found.");
  }

  const { bookOpeningBalancePaise, bookClosingBalancePaise } =
    await computeBookBalancesForPeriod(
      access.tenantId,
      account.id,
      account.normalBalance,
      input.periodStart,
      input.periodEnd,
    );

  const now = Date.now();
  const recon: ReconciliationRecord = {
    id: crypto.randomUUID(),
    tenantId: access.tenantId,
    operationId: crypto.randomUUID(),
    accountId: account.id,
    accountName: `${account.code} ${account.name}`,
    bookType: input.bookType,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    statementOpeningBalancePaise: input.statementOpeningBalancePaise,
    statementClosingBalancePaise: input.statementClosingBalancePaise,
    bookOpeningBalancePaise,
    bookClosingBalancePaise,
    clearedBalancePaise: input.statementOpeningBalancePaise,
    unreconciledDifferencePaise:
      input.statementClosingBalancePaise - input.statementOpeningBalancePaise,
    matchedCount: 0,
    unmatchedCount: 0,
    status: "open",
    notes: input.notes?.trim() || undefined,
    createdAt: now,
    updatedAt: now,
    createdBy: access.userId,
  };

  await localDb.transaction(
    "rw",
    [
      localDb.reconciliations,
      localDb.reconciliationHistory,
      localDb.auditLogs,
      localDb.syncQueue,
    ],
    async () => {
      await localDb.reconciliations.add(recon);
      await localDb.syncQueue.add(
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "reconciliation",
          recordId: recon.id,
          operation: "create",
          operationId: recon.operationId,
          payload: recon,
          actorId: access.userId,
          createdAt: now,
        }),
      );
      await appendReconciliationHistoryInTx({
        tenantId: access.tenantId,
        reconciliationId: recon.id,
        action: "create",
        reason: `Opened ${input.bookType} reconciliation for ${input.periodStart} to ${input.periodEnd}`,
        actorId: access.userId,
        actorRole: access.role,
        now,
      });

      const audit: AuditLogRecord = {
        id: crypto.randomUUID(),
        tenantId: access.tenantId,
        entity: "reconciliation",
        entityId: recon.id,
        action: "reconcile",
        description: `Created ${input.bookType} reconciliation (${account.code} ${account.name}) for ${input.periodStart}..${input.periodEnd}.`,
        performedBy: access.userId,
        performedByName: access.role,
        createdAt: now,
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

  return recon;
}

export async function importBankStatementLines(input: {
  tenantId: string;
  reconciliationId: string;
  csvText: string;
  importedBy: string;
}): Promise<{
  importedCount: number;
  duplicateCount: number;
  reconciliation: ReconciliationRecord;
}> {
  const access = assertTenantAccess(
    input.tenantId,
    "Bank Reconciliation",
    "manage",
  );
  assertPermission(
    canReconcileBooks(access.role),
    "Only owner, manager, or accountant can import bank statements.",
  );
  assertActorMatchesSession(access, input.importedBy, "bank statement import");

  const now = Date.now();
  let importedCount = 0;
  let duplicateCount = 0;
  let updatedRecon!: ReconciliationRecord;

  await localDb.transaction(
    "rw",
    [
      localDb.reconciliations,
      localDb.bankStatementLines,
      localDb.reconciliationHistory,
      localDb.auditLogs,
      localDb.syncQueue,
    ],
    async () => {
      const recon = await localDb.reconciliations.get(input.reconciliationId);
      if (!recon || recon.tenantId !== access.tenantId) {
        throw new Error("Reconciliation session not found.");
      }
      if (recon.status !== "open") {
        throw new Error("Cannot import statement lines into a closed reconciliation.");
      }

      const parsed = parseBankStatementCsv(input.csvText, recon.accountId);
      const existingAll = await localDb.bankStatementLines
        .where("tenantId")
        .equals(access.tenantId)
        .toArray();
      const existingFingerprints = new Set(existingAll.map((l) => l.fingerprint));

      const toAdd: BankStatementLineRecord[] = [];
      for (const row of parsed) {
        if (existingFingerprints.has(row.fingerprint)) {
          duplicateCount += 1;
          continue;
        }
        existingFingerprints.add(row.fingerprint);
        toAdd.push({
          id: crypto.randomUUID(),
          tenantId: access.tenantId,
          reconciliationId: recon.id,
          accountId: recon.accountId,
          lineDate: row.lineDate,
          description: row.description,
          referenceNumber: row.referenceNumber,
          debitPaise: row.debitPaise,
          creditPaise: row.creditPaise,
          signedAmountPaise: row.signedAmountPaise,
          balancePaise: row.balancePaise,
          fingerprint: row.fingerprint,
          matchStatus: "unmatched",
          matchedJournalEntryIds: [],
          matchedAmountPaise: 0,
          importedAt: now,
          importedBy: access.userId,
          updatedAt: now,
        });
      }

      importedCount = toAdd.length;
      if (toAdd.length > 0) {
        await localDb.bankStatementLines.bulkAdd(toAdd);
        await localDb.syncQueue.bulkAdd(
          toAdd.map((line) =>
            buildSyncOperation({
              tenantId: access.tenantId,
              entity: "bankStatementLine",
              recordId: line.id,
              operation: "create",
              payload: line,
              actorId: access.userId,
              createdAt: now,
            }),
          ),
        );
      }

      updatedRecon = await recomputeReconciliationSummaryInTx(recon);
      await localDb.syncQueue.add(
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "reconciliation",
          recordId: updatedRecon.id,
          operation: "update",
          payload: updatedRecon,
          actorId: access.userId,
          createdAt: now,
        }),
      );

      await appendReconciliationHistoryInTx({
        tenantId: access.tenantId,
        reconciliationId: recon.id,
        action: "import",
        reason: `Imported ${importedCount} statement line(s); skipped ${duplicateCount} duplicate(s).`,
        actorId: access.userId,
        actorRole: access.role,
        now,
      });

      const audit: AuditLogRecord = {
        id: crypto.randomUUID(),
        tenantId: access.tenantId,
        entity: "reconciliation",
        entityId: recon.id,
        action: "reconcile",
        description: `Imported ${importedCount} bank statement lines (${duplicateCount} duplicates skipped).`,
        performedBy: access.userId,
        performedByName: access.role,
        createdAt: now,
        metadata: { importedCount, duplicateCount },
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

  return { importedCount, duplicateCount, reconciliation: updatedRecon };
}

export async function matchStatementLine(input: {
  tenantId: string;
  reconciliationId: string;
  statementLineId: string;
  journalEntryIds: string[];
  matchedAmountPaise?: number;
  notes?: string;
  performedBy: string;
}): Promise<{
  line: BankStatementLineRecord;
  reconciliation: ReconciliationRecord;
}> {
  const access = assertTenantAccess(
    input.tenantId,
    "Bank Reconciliation",
    "manage",
  );
  assertPermission(
    canReconcileBooks(access.role),
    "Only owner, manager, or accountant can match reconciliation items.",
  );
  assertActorMatchesSession(access, input.performedBy, "reconciliation match");

  if (!input.journalEntryIds.length) {
    throw new Error("Select at least one book journal entry to match.");
  }

  const now = Date.now();
  let updatedLine!: BankStatementLineRecord;
  let updatedRecon!: ReconciliationRecord;

  await localDb.transaction(
    "rw",
    [
      localDb.reconciliations,
      localDb.bankStatementLines,
      localDb.journalEntries,
      localDb.reconciliationHistory,
      localDb.auditLogs,
      localDb.syncQueue,
    ],
    async () => {
      const recon = await localDb.reconciliations.get(input.reconciliationId);
      if (!recon || recon.tenantId !== access.tenantId) {
        throw new Error("Reconciliation record not found.");
      }
      if (recon.status !== "open") {
        throw new Error("Reconciliation is closed. Owner or manager must reopen before editing matches.");
      }

      const line = await localDb.bankStatementLines.get(input.statementLineId);
      if (
        !line ||
        line.tenantId !== access.tenantId ||
        line.reconciliationId !== recon.id
      ) {
        throw new Error("Statement line not found in this reconciliation.");
      }

      const uniqueEntryIds = Array.from(new Set(input.journalEntryIds));
      let bookMatchCapacity = 0;
      for (const jeId of uniqueEntryIds) {
        const entry = await localDb.journalEntries.get(jeId);
        if (
          !entry ||
          entry.tenantId !== access.tenantId ||
          (entry.status !== "posted" && entry.status !== "reversed")
        ) {
          throw new Error("All matched journal entries must belong to this store and be posted.");
        }
        const accDelta = entry.lines
          .filter((l) => l.accountId === recon.accountId)
          .reduce((s, l) => s + (l.debitPaise - l.creditPaise), 0);
        if (accDelta === 0) {
          throw new Error(
            `Journal entry ${entry.entryNumber} does not affect the reconciled account.`,
          );
        }
        bookMatchCapacity += Math.abs(accDelta);
      }

      const lineAbs = Math.abs(line.signedAmountPaise);
      const requestedMatch =
        input.matchedAmountPaise ?? Math.min(lineAbs, bookMatchCapacity);
      if (
        !Number.isSafeInteger(requestedMatch) ||
        requestedMatch <= 0 ||
        requestedMatch > lineAbs
      ) {
        throw new Error(
          "Matched amount must be between 1 paisa and the statement line amount.",
        );
      }

      const nextStatus: BankStatementLineRecord["matchStatus"] =
        requestedMatch === lineAbs ? "matched" : "partially_matched";

      updatedLine = {
        ...line,
        matchStatus: nextStatus,
        matchedJournalEntryIds: uniqueEntryIds,
        matchedAmountPaise: requestedMatch,
        notes: input.notes?.trim() || line.notes,
        updatedAt: now,
      };
      await localDb.bankStatementLines.put(updatedLine);
      await localDb.syncQueue.add(
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "bankStatementLine",
          recordId: updatedLine.id,
          operation: "update",
          payload: updatedLine,
          actorId: access.userId,
          createdAt: now,
        }),
      );

      updatedRecon = await recomputeReconciliationSummaryInTx(recon);
      await localDb.syncQueue.add(
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "reconciliation",
          recordId: updatedRecon.id,
          operation: "update",
          payload: updatedRecon,
          actorId: access.userId,
          createdAt: now,
        }),
      );

      await appendReconciliationHistoryInTx({
        tenantId: access.tenantId,
        reconciliationId: recon.id,
        action: nextStatus === "matched" ? "match" : "partial_match",
        statementLineId: updatedLine.id,
        journalEntryIds: uniqueEntryIds,
        amountPaise: requestedMatch,
        reason: input.notes?.trim() || `${nextStatus} with ${uniqueEntryIds.length} journal entry/entries`,
        actorId: access.userId,
        actorRole: access.role,
        now,
      });
    },
  );

  return { line: updatedLine, reconciliation: updatedRecon };
}

export async function unmatchStatementLine(input: {
  tenantId: string;
  reconciliationId: string;
  statementLineId: string;
  reason: string;
  performedBy: string;
}): Promise<{
  line: BankStatementLineRecord;
  reconciliation: ReconciliationRecord;
}> {
  const access = assertTenantAccess(
    input.tenantId,
    "Bank Reconciliation",
    "manage",
  );
  assertPermission(
    canReconcileBooks(access.role),
    "Only owner, manager, or accountant can unmatch reconciliation items.",
  );
  assertActorMatchesSession(access, input.performedBy, "reconciliation unmatch");

  const cleanReason = input.reason.trim();
  if (!cleanReason) {
    throw new Error("A reason is required to unmatch a reconciled statement line.");
  }

  const now = Date.now();
  let updatedLine!: BankStatementLineRecord;
  let updatedRecon!: ReconciliationRecord;

  await localDb.transaction(
    "rw",
    [
      localDb.reconciliations,
      localDb.bankStatementLines,
      localDb.reconciliationHistory,
      localDb.auditLogs,
      localDb.syncQueue,
    ],
    async () => {
      const recon = await localDb.reconciliations.get(input.reconciliationId);
      if (!recon || recon.tenantId !== access.tenantId) {
        throw new Error("Reconciliation record not found.");
      }
      if (recon.status !== "open") {
        throw new Error("Cannot unmatch items on a closed reconciliation.");
      }

      const line = await localDb.bankStatementLines.get(input.statementLineId);
      if (!line || line.reconciliationId !== recon.id || line.tenantId !== access.tenantId) {
        throw new Error("Statement line not found.");
      }

      const priorEntries = line.matchedJournalEntryIds;
      const priorAmount = line.matchedAmountPaise;
      updatedLine = {
        ...line,
        matchStatus: "unmatched",
        matchedJournalEntryIds: [],
        matchedAmountPaise: 0,
        updatedAt: now,
      };
      await localDb.bankStatementLines.put(updatedLine);
      await localDb.syncQueue.add(
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "bankStatementLine",
          recordId: updatedLine.id,
          operation: "update",
          payload: updatedLine,
          actorId: access.userId,
          createdAt: now,
        }),
      );

      updatedRecon = await recomputeReconciliationSummaryInTx(recon);
      await localDb.syncQueue.add(
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "reconciliation",
          recordId: updatedRecon.id,
          operation: "update",
          payload: updatedRecon,
          actorId: access.userId,
          createdAt: now,
        }),
      );

      await appendReconciliationHistoryInTx({
        tenantId: access.tenantId,
        reconciliationId: recon.id,
        action: "unmatch",
        statementLineId: updatedLine.id,
        journalEntryIds: priorEntries,
        amountPaise: priorAmount,
        reason: cleanReason,
        actorId: access.userId,
        actorRole: access.role,
        now,
      });
    },
  );

  return { line: updatedLine, reconciliation: updatedRecon };
}

export async function closeReconciliation(input: {
  tenantId: string;
  reconciliationId: string;
  closedBy: string;
  notes?: string;
}): Promise<ReconciliationRecord> {
  const access = assertTenantAccess(
    input.tenantId,
    "Bank Reconciliation",
    "manage",
  );
  assertPermission(
    canCloseReconciliation(access.role),
    "Only owner, manager, or accountant can close reconciliations.",
  );
  assertActorMatchesSession(access, input.closedBy, "close reconciliation");

  const now = Date.now();
  let updated!: ReconciliationRecord;

  await localDb.transaction(
    "rw",
    [
      localDb.reconciliations,
      localDb.reconciliationHistory,
      localDb.auditLogs,
      localDb.syncQueue,
    ],
    async () => {
      const existing = await localDb.reconciliations.get(input.reconciliationId);
      if (!existing || existing.tenantId !== access.tenantId) {
        throw new Error("Reconciliation record not found.");
      }
      if (existing.status === "closed") {
        throw new Error("This reconciliation is already closed.");
      }

      updated = {
        ...existing,
        status: "closed",
        closedAt: now,
        closedBy: access.userId,
        notes: input.notes?.trim() || existing.notes,
        updatedAt: now,
      };
      await localDb.reconciliations.put(updated);
      await localDb.syncQueue.add(
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "reconciliation",
          recordId: updated.id,
          operation: "update",
          payload: updated,
          actorId: access.userId,
          createdAt: now,
        }),
      );

      await appendReconciliationHistoryInTx({
        tenantId: access.tenantId,
        reconciliationId: updated.id,
        action: "close",
        amountPaise: updated.unreconciledDifferencePaise,
        reason: input.notes?.trim() || "Reconciliation closed",
        actorId: access.userId,
        actorRole: access.role,
        now,
      });

      const audit: AuditLogRecord = {
        id: crypto.randomUUID(),
        tenantId: access.tenantId,
        entity: "reconciliation",
        entityId: updated.id,
        action: "close",
        description: `Closed reconciliation ${updated.accountName} (${updated.periodStart}..${updated.periodEnd}).`,
        performedBy: access.userId,
        performedByName: access.role,
        createdAt: now,
        metadata: {
          unreconciledDifferencePaise: updated.unreconciledDifferencePaise,
          matchedCount: updated.matchedCount,
          unmatchedCount: updated.unmatchedCount,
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

export async function reopenReconciliation(input: {
  tenantId: string;
  reconciliationId: string;
  reason: string;
  reopenedBy: string;
}): Promise<ReconciliationRecord> {
  const access = assertTenantAccess(
    input.tenantId,
    "Bank Reconciliation",
    "manage",
  );
  assertPermission(
    canReopenReconciliation(access.role),
    "Only a store owner or manager can reopen a closed reconciliation.",
  );
  assertActorMatchesSession(access, input.reopenedBy, "reopen reconciliation");

  const cleanReason = input.reason.trim();
  if (!cleanReason) {
    throw new Error("A reason is required to reopen a closed reconciliation.");
  }

  const now = Date.now();
  let updated!: ReconciliationRecord;

  await localDb.transaction(
    "rw",
    [
      localDb.reconciliations,
      localDb.reconciliationHistory,
      localDb.auditLogs,
      localDb.syncQueue,
    ],
    async () => {
      const existing = await localDb.reconciliations.get(input.reconciliationId);
      if (!existing || existing.tenantId !== access.tenantId) {
        throw new Error("Reconciliation record not found.");
      }
      if (existing.status !== "closed") {
        throw new Error("Only closed reconciliations can be reopened.");
      }

      updated = {
        ...existing,
        status: "open",
        reopenedAt: now,
        reopenedBy: access.userId,
        reopenReason: cleanReason,
        updatedAt: now,
      };
      await localDb.reconciliations.put(updated);
      await localDb.syncQueue.add(
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "reconciliation",
          recordId: updated.id,
          operation: "update",
          payload: updated,
          actorId: access.userId,
          createdAt: now,
        }),
      );

      await appendReconciliationHistoryInTx({
        tenantId: access.tenantId,
        reconciliationId: updated.id,
        action: "reopen",
        reason: cleanReason,
        actorId: access.userId,
        actorRole: access.role,
        now,
      });

      const audit: AuditLogRecord = {
        id: crypto.randomUUID(),
        tenantId: access.tenantId,
        entity: "reconciliation",
        entityId: updated.id,
        action: "reopen",
        description: `Reopened reconciliation ${updated.accountName} (${updated.periodStart}..${updated.periodEnd}): ${cleanReason}`,
        performedBy: access.userId,
        performedByName: access.role,
        createdAt: now,
        metadata: { reason: cleanReason },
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
