import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useAccessibleDialog } from "./useAccessibleDialog";
import {
  AlertTriangle,
  BookOpenCheck,
  CheckCircle2,
  FilePlus2,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";

import { useStoreAccess } from "./AccessGate";
import {
  canManageChartOfAccounts,
  canManagePage,
  canPostJournalEntry,
  canReverseJournalEntry,
} from "./permissions";
import {
  adjustAccountOpeningBalance,
  backfillAccountingLedger,
  createAccount,
  createManualJournalEntry,
  deleteDraftJournalEntry,
  ensureDefaultChartOfAccounts,
  getChartOfAccounts,
  getJournalEntries,
  postDraftJournalEntry,
  reverseJournalEntry,
  updateAccountDetails,
  updateDraftJournalEntry,
} from "../database/local/accountingEngine";
import {
  verifyLedgerIntegrity,
  type LedgerIntegritySummary,
} from "../database/local/financialReportsService";
import { formatLocalDateKey } from "../utils/format";
import { parseRupeesToPaise } from "../utils/gst";
import type {
  AccountGroup,
  AccountRecord,
  AccountSubType,
  JournalEntryRecord,
  JournalEntryStatus,
} from "../types/accountingTypes";

import "./AccountingPage.css";

type AccountingTab = "coa" | "journals" | "integrity";

interface DraftLineInput {
  key: string;
  accountId: string;
  debitRupees: string;
  creditRupees: string;
  description: string;
}

const SUBTYPE_OPTIONS: { group: AccountGroup; subType: AccountSubType; label: string }[] = [
  { group: "asset", subType: "cash", label: "Cash Drawer" },
  { group: "asset", subType: "bank", label: "Bank Account" },
  { group: "asset", subType: "receivable", label: "Receivable" },
  { group: "asset", subType: "inventory", label: "Inventory" },
  { group: "asset", subType: "fixed_asset", label: "Fixed Asset / Equipment" },
  { group: "asset", subType: "supplier_advance", label: "Supplier Advance" },
  { group: "liability", subType: "payable", label: "Accounts Payable" },
  { group: "liability", subType: "accrued_liability", label: "Accrued Liability / Loan" },
  { group: "liability", subType: "customer_advance", label: "Customer Advance" },
  { group: "equity", subType: "capital", label: "Capital" },
  { group: "equity", subType: "retained_earnings", label: "Retained Earnings" },
  { group: "income", subType: "sales_revenue", label: "Sales Revenue" },
  { group: "income", subType: "other_income", label: "Other Income" },
  { group: "expense", subType: "operating_expense", label: "Operating Expense" },
  { group: "expense", subType: "cogs", label: "Cost of Goods Sold" },
  { group: "expense", subType: "round_off", label: "Round Off / Misc Expense" },
];

function money(paise: number): string {
  return (paise / 100).toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  });
}

function emptyDraftLines(): DraftLineInput[] {
  return [
    { key: crypto.randomUUID(), accountId: "", debitRupees: "", creditRupees: "", description: "" },
    { key: crypto.randomUUID(), accountId: "", debitRupees: "", creditRupees: "", description: "" },
  ];
}

export default function AccountingPage() {
  const { access } = useStoreAccess();
  const tenantId = access.tenantId;
  const userId = access.userId;

  const canManage = canManagePage(access.role, "Accounting");
  const canEditCoa = canManageChartOfAccounts(access.role);
  const canPost = canPostJournalEntry(access.role);
  const canReverse = canReverseJournalEntry(access.role);

  const [tab, setTab] = useState<AccountingTab>("coa");
  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [journals, setJournals] = useState<JournalEntryRecord[]>([]);
  const [integrity, setIntegrity] = useState<LedgerIntegritySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Filters
  const [groupFilter, setGroupFilter] = useState<AccountGroup | "all">("all");
  const [coaSearch, setCoaSearch] = useState("");
  const [journalStatusFilter, setJournalStatusFilter] = useState<JournalEntryStatus | "all">("all");
  const [journalAccountFilter, setJournalAccountFilter] = useState("");
  const [journalStartDate, setJournalStartDate] = useState("");
  const [journalEndDate, setJournalEndDate] = useState("");

  // Create Account Modal
  const [showCreateAcc, setShowCreateAcc] = useState(false);
  const [accCode, setAccCode] = useState("");
  const [accName, setAccName] = useState("");
  const [accGroup, setAccGroup] = useState<AccountGroup>("expense");
  const [accSubType, setAccSubType] = useState<AccountSubType>("operating_expense");
  const [accDesc, setAccDesc] = useState("");
  const [accOpeningRupees, setAccOpeningRupees] = useState("0");
  const [accOpeningDate, setAccOpeningDate] = useState(formatLocalDateKey());

  // Edit Account / Opening Balance Modal
  const [editingAcc, setEditingAcc] = useState<AccountRecord | null>(null);
  const [editAccName, setEditAccName] = useState("");
  const [editAccDesc, setEditAccDesc] = useState("");
  const [openingTarget, setOpeningTarget] = useState<AccountRecord | null>(null);
  const [openingRupees, setOpeningRupees] = useState("");
  const [openingDate, setOpeningDate] = useState(formatLocalDateKey());
  const [openingReason, setOpeningReason] = useState("");

  // Manual Journal Modal
  const [showJournalModal, setShowJournalModal] = useState(false);
  const [editingDraft, setEditingDraft] = useState<JournalEntryRecord | null>(null);
  const [jeDate, setJeDate] = useState(formatLocalDateKey());
  const [jeRef, setJeRef] = useState("");
  const [jeNarration, setJeNarration] = useState("");
  const [jeLines, setJeLines] = useState<DraftLineInput[]>(emptyDraftLines);

  // Reversal & Delete Confirm Modals (no window.confirm)
  const [reverseTarget, setReverseTarget] = useState<JournalEntryRecord | null>(null);
  const [reverseDate, setReverseDate] = useState(formatLocalDateKey());
  const [reverseReason, setReverseReason] = useState("");
  const [deleteDraftTarget, setDeleteDraftTarget] = useState<JournalEntryRecord | null>(null);

  const createAccDialogRef = useAccessibleDialog<HTMLElement>({
    open: showCreateAcc,
    disabled: busy,
    onClose: () => setShowCreateAcc(false),
  });
  const editAccDialogRef = useAccessibleDialog<HTMLElement>({
    open: Boolean(editingAcc),
    disabled: busy,
    onClose: () => setEditingAcc(null),
  });
  const openingBalanceDialogRef = useAccessibleDialog<HTMLElement>({
    open: Boolean(openingTarget),
    disabled: busy,
    onClose: () => setOpeningTarget(null),
  });
  const journalDialogRef = useAccessibleDialog<HTMLElement>({
    open: showJournalModal,
    disabled: busy,
    onClose: () => setShowJournalModal(false),
  });
  const reverseDialogRef = useAccessibleDialog<HTMLElement>({
    open: Boolean(reverseTarget),
    disabled: busy,
    onClose: () => setReverseTarget(null),
  });
  const deleteDraftDialogRef = useAccessibleDialog<HTMLElement>({
    open: Boolean(deleteDraftTarget),
    disabled: busy,
    onClose: () => setDeleteDraftTarget(null),
  });

  const loadData = useCallback(async () => {
    if (!tenantId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");
    try {
      await ensureDefaultChartOfAccounts(tenantId, userId);
      const [coaRows, journalRows, integrityReport] = await Promise.all([
        getChartOfAccounts(tenantId),
        getJournalEntries(tenantId),
        verifyLedgerIntegrity(tenantId),
      ]);
      setAccounts(coaRows);
      setJournals(journalRows);
      setIntegrity(integrityReport);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load accounting ledger.");
    } finally {
      setLoading(false);
    }
  }, [tenantId, userId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredAccounts = useMemo(() => {
    const q = coaSearch.trim().toLowerCase();
    return accounts.filter((acc) => {
      if (groupFilter !== "all" && acc.group !== groupFilter) return false;
      if (!q) return true;
      return (
        acc.code.toLowerCase().includes(q) ||
        acc.name.toLowerCase().includes(q) ||
        acc.subType.toLowerCase().includes(q)
      );
    });
  }, [accounts, groupFilter, coaSearch]);

  const filteredJournals = useMemo(() => {
    return journals.filter((entry) => {
      if (journalStatusFilter !== "all" && entry.status !== journalStatusFilter) {
        return false;
      }
      if (journalStartDate && entry.entryDate < journalStartDate) return false;
      if (journalEndDate && entry.entryDate > journalEndDate) return false;
      if (
        journalAccountFilter &&
        !entry.lines.some((line) => line.accountId === journalAccountFilter)
      ) {
        return false;
      }
      return true;
    });
  }, [
    journals,
    journalStatusFilter,
    journalAccountFilter,
    journalStartDate,
    journalEndDate,
  ]);

  const activeAccounts = useMemo(
    () => accounts.filter((a) => a.isActive),
    [accounts],
  );

  const journalTotals = useMemo(() => {
    let debitPaise = 0;
    let creditPaise = 0;
    let lineError = "";

    for (const line of jeLines) {
      const dr = line.debitRupees.trim() ? parseRupeesToPaise(line.debitRupees) : 0;
      const cr = line.creditRupees.trim() ? parseRupeesToPaise(line.creditRupees) : 0;
      if (dr === null || cr === null || dr < 0 || cr < 0) {
        lineError = "Amounts must be non-negative values up to 2 decimal places.";
        continue;
      }
      if (dr > 0 && cr > 0) {
        lineError = "Each line may have either a Debit or a Credit, never both.";
      }
      debitPaise += dr;
      creditPaise += cr;
    }

    const balanced =
      !lineError &&
      jeLines.length >= 2 &&
      debitPaise > 0 &&
      debitPaise === creditPaise &&
      jeLines.every((l) => Boolean(l.accountId) && ((parseRupeesToPaise(l.debitRupees || "0") ?? 0) > 0) !== ((parseRupeesToPaise(l.creditRupees || "0") ?? 0) > 0));

    return { debitPaise, creditPaise, balanced, lineError };
  }, [jeLines]);

  async function handleCreateAccount(e: FormEvent) {
    e.preventDefault();
    if (!tenantId || !userId || !canEditCoa) return;

    const openingPaise = accOpeningRupees.trim()
      ? parseRupeesToPaise(accOpeningRupees)
      : 0;
    if (openingPaise === null || openingPaise < 0) {
      setError("Opening balance must be a valid non-negative rupee amount.");
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");
    try {
      const created = await createAccount({
        tenantId,
        code: accCode,
        name: accName,
        group: accGroup,
        subType: accSubType,
        description: accDesc,
        openingBalancePaise: openingPaise,
        openingDate: accOpeningDate,
        createdBy: userId,
      });
      setShowCreateAcc(false);
      setAccCode("");
      setAccName("");
      setAccDesc("");
      setAccOpeningRupees("0");
      setNotice(`Created account ${created.code} ${created.name}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create account.");
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleActive(acc: AccountRecord) {
    if (!tenantId || !userId || !canEditCoa) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await updateAccountDetails(
        tenantId,
        acc.id,
        { isActive: !acc.isActive },
        userId,
      );
      setNotice(
        `${acc.code} ${acc.name} marked ${acc.isActive ? "inactive" : "active"}.`,
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update account status.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveAccountDetails(e: FormEvent) {
    e.preventDefault();
    if (!tenantId || !userId || !editingAcc || !canEditCoa) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const updated = await updateAccountDetails(
        tenantId,
        editingAcc.id,
        { name: editAccName, description: editAccDesc },
        userId,
      );
      setEditingAcc(null);
      setNotice(`Updated account ${updated.code} ${updated.name}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update account.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveOpeningBalance(e: FormEvent) {
    e.preventDefault();
    if (!tenantId || !userId || !openingTarget || !canEditCoa) return;
    const nextPaise = parseRupeesToPaise(openingRupees);
    if (nextPaise === null || nextPaise < 0) {
      setError("Enter a valid non-negative rupee amount.");
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await adjustAccountOpeningBalance(
        tenantId,
        openingTarget.id,
        nextPaise,
        openingDate,
        openingReason,
        userId,
      );
      setOpeningTarget(null);
      setNotice(
        res.journalEntry
          ? `Adjusted opening balance for ${res.account.code} ${res.account.name} via ${res.journalEntry.entryNumber}.`
          : `Opening balance for ${res.account.code} unchanged.`,
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to adjust opening balance.");
    } finally {
      setBusy(false);
    }
  }

  function openNewJournalModal() {
    setEditingDraft(null);
    setJeDate(formatLocalDateKey());
    setJeRef("");
    setJeNarration("");
    setJeLines(emptyDraftLines());
    setError("");
    setShowJournalModal(true);
  }

  function openEditDraftModal(entry: JournalEntryRecord) {
    setEditingDraft(entry);
    setJeDate(entry.entryDate);
    setJeRef(entry.referenceNumber ?? "");
    setJeNarration(entry.narration);
    setJeLines(
      entry.lines.map((l) => ({
        key: l.id,
        accountId: l.accountId,
        debitRupees: l.debitPaise > 0 ? (l.debitPaise / 100).toFixed(2) : "",
        creditRupees: l.creditPaise > 0 ? (l.creditPaise / 100).toFixed(2) : "",
        description: l.description ?? "",
      })),
    );
    setError("");
    setShowJournalModal(true);
  }

  async function handleSubmitManualJournal(postImmediately: boolean) {
    if (!tenantId || !userId || !canPost) return;

    const linesPayload = [];
    for (const line of jeLines) {
      if (!line.accountId) {
        setError("Every journal line must have an account selected.");
        return;
      }
      const dr = line.debitRupees.trim() ? parseRupeesToPaise(line.debitRupees) : 0;
      const cr = line.creditRupees.trim() ? parseRupeesToPaise(line.creditRupees) : 0;
      if (dr === null || cr === null) {
        setError("Check line amounts — enter valid rupee values.");
        return;
      }
      linesPayload.push({
        accountId: line.accountId,
        debitPaise: dr,
        creditPaise: cr,
        description: line.description.trim() || undefined,
      });
    }

    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (editingDraft) {
        const updated = await updateDraftJournalEntry(
          tenantId,
          editingDraft.id,
          {
            entryDate: jeDate,
            referenceNumber: jeRef,
            narration: jeNarration,
            lines: linesPayload,
          },
          userId,
        );
        if (postImmediately) {
          const posted = await postDraftJournalEntry(tenantId, updated.id, userId);
          setNotice(`Updated and posted journal ${posted.entryNumber}.`);
        } else {
          setNotice(`Updated draft journal ${updated.entryNumber}.`);
        }
      } else {
        const created = await createManualJournalEntry({
          tenantId,
          entryDate: jeDate,
          referenceNumber: jeRef,
          narration: jeNarration,
          lines: linesPayload,
          postImmediately,
          createdBy: userId,
        });
        setNotice(
          created.status === "posted"
            ? `Posted manual journal ${created.entryNumber}.`
            : `Saved draft journal ${created.entryNumber}.`,
        );
      }

      setShowJournalModal(false);
      setEditingDraft(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save journal entry.");
    } finally {
      setBusy(false);
    }
  }

  async function handlePostDraft(entry: JournalEntryRecord) {
    if (!tenantId || !userId || !canPost) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const posted = await postDraftJournalEntry(tenantId, entry.id, userId);
      setNotice(`Posted journal ${posted.entryNumber}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to post draft journal.");
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDeleteDraft() {
    if (!tenantId || !userId || !deleteDraftTarget || !canPost) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await deleteDraftJournalEntry(tenantId, deleteDraftTarget.id, userId);
      setNotice(`Deleted draft ${deleteDraftTarget.entryNumber}.`);
      setDeleteDraftTarget(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete draft.");
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmReverse(e: FormEvent) {
    e.preventDefault();
    if (!tenantId || !userId || !reverseTarget || !canReverse) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await reverseJournalEntry({
        tenantId,
        entryId: reverseTarget.id,
        reversalDate: reverseDate,
        reason: reverseReason,
        reversedBy: userId,
      });
      setReverseTarget(null);
      setReverseReason("");
      setNotice(
        `Reversed ${res.original.entryNumber} with compensating voucher ${res.reversal.entryNumber}.`,
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to reverse journal entry.");
    } finally {
      setBusy(false);
    }
  }

  async function handleBackfillLedger() {
    if (!tenantId || !userId || !canEditCoa) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await backfillAccountingLedger(tenantId, userId, { queueSync: true });
      setNotice(
        `Backfill complete: ${res.accountsSeeded} account(s) seeded and ${res.journalEntriesCreated} historical journal voucher(s) posted.`,
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ledger backfill failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="acc-page">
      <div className="acc-heading">
        <div>
          <span className="acc-eyebrow">DOUBLE-ENTRY ACCOUNTING</span>
          <h1>Accounting & General Ledger</h1>
          <p>
            Immutable double-entry vouchers, Chart of Accounts, and live ledger balance checks in integer paise.
          </p>
        </div>

        <div className="acc-heading-actions">
          <button
            type="button"
            className="acc-secondary-btn"
            onClick={() => void loadData()}
            disabled={loading || busy}
          >
            <RefreshCw size={15} />
            Refresh
          </button>

          {canPost && (
            <button
              type="button"
              className="acc-primary-btn"
              onClick={openNewJournalModal}
              disabled={busy || activeAccounts.length < 2}
            >
              <FilePlus2 size={15} />
              New Journal Entry
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="acc-alert error" role="alert">
          <AlertTriangle size={16} />
          <span>{error}</span>
          <button type="button" onClick={() => setError("")} aria-label="Dismiss error">
            <X size={15} />
          </button>
        </div>
      )}

      {notice && (
        <div className="acc-alert success" role="status">
          <CheckCircle2 size={16} />
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice("")} aria-label="Dismiss notice">
            <X size={15} />
          </button>
        </div>
      )}

      {integrity && (
        <div className="acc-kpi-grid">
          <article className="acc-kpi">
            <span>Ledger Accounts</span>
            <strong>{accounts.length}</strong>
            <small>{activeAccounts.length} active</small>
          </article>

          <article className="acc-kpi">
            <span>Posted Vouchers</span>
            <strong>{integrity.postedJournalCount}</strong>
            <small>{journals.filter((j) => j.status === "draft").length} drafts</small>
          </article>

          <article className="acc-kpi">
            <span>Trial Balance Total</span>
            <strong>{money(integrity.totalDebitPaise)}</strong>
            <small>Diff: {money(integrity.trialBalanceDiffPaise)}</small>
          </article>

          <article className="acc-kpi">
            <span>Accounting Integrity</span>
            <strong className={integrity.isHealthy ? "good" : "warn"}>
              {integrity.isHealthy ? "Balanced" : "Review Required"}
            </strong>
            <small>
              {integrity.unpostedRecordsCount > 0
                ? `${integrity.unpostedRecordsCount} legacy operational record(s) unposted`
                : `${integrity.unbalancedEntries.length} unbalanced voucher(s)`}
            </small>
          </article>
        </div>
      )}

      <div className="acc-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "coa"}
          className={tab === "coa" ? "active" : ""}
          onClick={() => setTab("coa")}
        >
          Chart of Accounts
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "journals"}
          className={tab === "journals" ? "active" : ""}
          onClick={() => setTab("journals")}
        >
          Journal Entries ({journals.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "integrity"}
          className={tab === "integrity" ? "active" : ""}
          onClick={() => setTab("integrity")}
        >
          Integrity & Backfill
        </button>
      </div>

      {loading ? (
        <div className="acc-panel acc-empty">Loading accounting books...</div>
      ) : tab === "coa" ? (
        <section className="acc-panel">
          <div className="acc-toolbar">
            <div className="acc-filter-row">
              <input
                type="search"
                value={coaSearch}
                onChange={(e) => setCoaSearch(e.target.value)}
                placeholder="Search account code or name..."
              />
              <select
                value={groupFilter}
                onChange={(e) => setGroupFilter(e.target.value as AccountGroup | "all")}
              >
                <option value="all">All groups</option>
                <option value="asset">Assets</option>
                <option value="liability">Liabilities</option>
                <option value="equity">Equity</option>
                <option value="income">Income</option>
                <option value="expense">Expenses</option>
              </select>
            </div>

            {canEditCoa && (
              <button
                type="button"
                className="acc-primary-btn"
                onClick={() => {
                  setError("");
                  setShowCreateAcc(true);
                }}
              >
                <Plus size={15} />
                Add Custom Account
              </button>
            )}
          </div>

          <div className="acc-table-wrap">
            <table className="acc-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Account Name</th>
                  <th>Group</th>
                  <th>Normal</th>
                  <th>Opening Balance</th>
                  <th>Status</th>
                  {canManage && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {filteredAccounts.map((acc) => (
                  <tr key={acc.id}>
                    <td className="mono">{acc.code}</td>
                    <td>
                      <strong>{acc.name}</strong>
                      {acc.description && <small className="acc-sub">{acc.description}</small>}
                    </td>
                    <td className="cap">{acc.group}</td>
                    <td className="cap">{acc.normalBalance}</td>
                    <td className="num">{money(acc.openingBalancePaise)}</td>
                    <td>
                      <span className={`acc-status ${acc.isActive ? "active" : "inactive"}`}>
                        {acc.isActive ? "Active" : "Inactive"}
                      </span>
                      {acc.isSystem && (
                        <span className="acc-system-tag" title="System control account">
                          <Lock size={11} /> System
                        </span>
                      )}
                    </td>
                    {canManage && (
                      <td>
                        <div className="acc-row-actions">
                          {canEditCoa && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingAcc(acc);
                                  setEditAccName(acc.name);
                                  setEditAccDesc(acc.description ?? "");
                                }}
                              >
                                Rename
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setOpeningTarget(acc);
                                  setOpeningRupees((acc.openingBalancePaise / 100).toFixed(2));
                                  setOpeningDate(formatLocalDateKey());
                                  setOpeningReason("");
                                }}
                              >
                                Opening Bal
                              </button>
                              {!acc.isSystem && (
                                <button
                                  type="button"
                                  onClick={() => void handleToggleActive(acc)}
                                  disabled={busy}
                                >
                                  {acc.isActive ? "Deactivate" : "Activate"}
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : tab === "journals" ? (
        <section className="acc-panel">
          <div className="acc-toolbar">
            <div className="acc-filter-row">
              <select
                value={journalStatusFilter}
                onChange={(e) =>
                  setJournalStatusFilter(e.target.value as JournalEntryStatus | "all")
                }
              >
                <option value="all">All statuses</option>
                <option value="posted">Posted</option>
                <option value="draft">Draft</option>
                <option value="reversed">Reversed</option>
              </select>

              <select
                value={journalAccountFilter}
                onChange={(e) => setJournalAccountFilter(e.target.value)}
              >
                <option value="">All accounts</option>
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.code} · {acc.name}
                  </option>
                ))}
              </select>

              <input
                type="date"
                aria-label="From date"
                value={journalStartDate}
                onChange={(e) => setJournalStartDate(e.target.value)}
              />
              <input
                type="date"
                aria-label="To date"
                value={journalEndDate}
                onChange={(e) => setJournalEndDate(e.target.value)}
              />
            </div>
          </div>

          {filteredJournals.length === 0 ? (
            <div className="acc-empty">
              <BookOpenCheck size={28} />
              <strong>No journal entries match these filters</strong>
              <p>Sales, purchases, returns, expenses, payments, and manual vouchers appear here.</p>
            </div>
          ) : (
            <div className="acc-journal-list">
              {filteredJournals.map((entry) => (
                <article className="acc-journal-card" key={entry.id}>
                  <header className="acc-journal-head">
                    <div>
                      <strong className="mono">{entry.entryNumber}</strong>
                      <span className="acc-dot">·</span>
                      <span>{entry.entryDate}</span>
                      <span className="acc-dot">·</span>
                      <span className="cap">{entry.sourceType.replace(/_/g, " ")}</span>
                      {entry.referenceNumber && (
                        <>
                          <span className="acc-dot">·</span>
                          <span className="mono">Ref: {entry.referenceNumber}</span>
                        </>
                      )}
                    </div>

                    <div className="acc-journal-badges">
                      <span className={`acc-status ${entry.status}`}>{entry.status}</span>
                      <strong className="num">{money(entry.totalDebitPaise)}</strong>
                    </div>
                  </header>

                  <p className="acc-narration">{entry.narration}</p>

                  {entry.reversalReason && (
                    <p className="acc-reversal-note">
                      Reversed: {entry.reversalReason}
                    </p>
                  )}

                  <table className="acc-lines-table">
                    <thead>
                      <tr>
                        <th>Account</th>
                        <th>Description / Party</th>
                        <th className="num">Debit (₹)</th>
                        <th className="num">Credit (₹)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {entry.lines.map((line) => (
                        <tr key={line.id}>
                          <td>
                            <span className="mono">{line.accountCode}</span> {line.accountName}
                          </td>
                          <td>
                            {line.partyName ? `${line.partyName} — ` : ""}
                            {line.description || "—"}
                          </td>
                          <td className="num">
                            {line.debitPaise > 0 ? money(line.debitPaise) : "—"}
                          </td>
                          <td className="num">
                            {line.creditPaise > 0 ? money(line.creditPaise) : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  {canManage && (entry.status === "draft" || entry.status === "posted") && (
                    <footer className="acc-journal-actions">
                      {entry.status === "draft" && canPost && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditDraftModal(entry)}
                            disabled={busy}
                          >
                            Edit Draft
                          </button>
                          <button
                            type="button"
                            className="primary"
                            onClick={() => void handlePostDraft(entry)}
                            disabled={busy}
                          >
                            Post Voucher
                          </button>
                          <button
                            type="button"
                            className="danger"
                            onClick={() => setDeleteDraftTarget(entry)}
                            disabled={busy}
                          >
                            <Trash2 size={13} /> Delete Draft
                          </button>
                        </>
                      )}

                      {entry.status === "posted" && canReverse && (
                        <button
                          type="button"
                          onClick={() => {
                            setReverseTarget(entry);
                            setReverseDate(
                              formatLocalDateKey() >= entry.entryDate
                                ? formatLocalDateKey()
                                : entry.entryDate,
                            );
                            setReverseReason("");
                          }}
                          disabled={busy}
                        >
                          <RotateCcw size={13} /> Reverse Voucher
                        </button>
                      )}
                    </footer>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      ) : (
        <section className="acc-panel">
          <div className="acc-toolbar">
            <div>
              <h2>Ledger Integrity & Historical Backfill</h2>
              <p>
                Checks posted voucher balance equality, Trial Balance equality, Balance Sheet equilibrium, and legacy operational coverage.
              </p>
            </div>
            {canEditCoa && (
              <button
                type="button"
                className="acc-primary-btn"
                onClick={() => void handleBackfillLedger()}
                disabled={busy}
              >
                <RefreshCw size={15} />
                Backfill Historical Ledger
              </button>
            )}
          </div>

          {integrity && (
            <div className="acc-integrity-grid">
              <div>
                <span>Total Posted Debits</span>
                <strong className="num">{money(integrity.totalDebitPaise)}</strong>
              </div>
              <div>
                <span>Total Posted Credits</span>
                <strong className="num">{money(integrity.totalCreditPaise)}</strong>
              </div>
              <div>
                <span>Trial Balance Difference</span>
                <strong className="num">{money(integrity.trialBalanceDiffPaise)}</strong>
              </div>
              <div>
                <span>Balance Sheet Balanced</span>
                <strong>{integrity.balanceSheetBalanced ? "Yes" : "No"}</strong>
              </div>
              <div>
                <span>Unbalanced Entries</span>
                <strong>{integrity.unbalancedEntries.length}</strong>
              </div>
              <div>
                <span>Missing Operational Journals</span>
                <strong>{integrity.unpostedRecordsCount}</strong>
              </div>
            </div>
          )}

          {integrity && integrity.warnings.length > 0 && (
            <div className="acc-warnings-box">
              <h3>
                <ShieldAlert size={16} /> Integrity Diagnostics
              </h3>
              <ul>
                {integrity.warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* Create Custom Account Modal */}
      {showCreateAcc && (
        <div className="acc-modal-backdrop">
          <section ref={createAccDialogRef} className="acc-modal" role="dialog" aria-modal="true" aria-labelledby="acc-create-account-title">
            <div className="acc-modal-head">
              <h2 id="acc-create-account-title">Add Custom Account</h2>
              <button type="button" onClick={() => setShowCreateAcc(false)} aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleCreateAccount}>
              <div className="acc-form-grid">
                <label>
                  Account Code *
                  <input
                    required
                    value={accCode}
                    onChange={(e) => setAccCode(e.target.value)}
                    placeholder="e.g. 1030"
                  />
                </label>
                <label>
                  Account Name *
                  <input
                    required
                    value={accName}
                    onChange={(e) => setAccName(e.target.value)}
                    placeholder="e.g. HDFC Current Account"
                  />
                </label>
                <label>
                  Group *
                  <select
                    value={accGroup}
                    onChange={(e) => {
                      const nextGroup = e.target.value as AccountGroup;
                      setAccGroup(nextGroup);
                      const firstSub = SUBTYPE_OPTIONS.find((s) => s.group === nextGroup);
                      if (firstSub) setAccSubType(firstSub.subType);
                    }}
                  >
                    <option value="asset">Asset</option>
                    <option value="liability">Liability</option>
                    <option value="equity">Equity</option>
                    <option value="income">Income</option>
                    <option value="expense">Expense</option>
                  </select>
                </label>
                <label>
                  Sub-Type *
                  <select
                    value={accSubType}
                    onChange={(e) => setAccSubType(e.target.value as AccountSubType)}
                  >
                    {SUBTYPE_OPTIONS.filter((s) => s.group === accGroup).map((s) => (
                      <option key={s.subType} value={s.subType}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Opening Balance (₹)
                  <input
                    type="text"
                    value={accOpeningRupees}
                    onChange={(e) => setAccOpeningRupees(e.target.value)}
                    placeholder="0.00"
                  />
                </label>
                <label>
                  Opening Date
                  <input
                    type="date"
                    value={accOpeningDate}
                    onChange={(e) => setAccOpeningDate(e.target.value)}
                  />
                </label>
              </div>
              <label>
                Description
                <input
                  value={accDesc}
                  onChange={(e) => setAccDesc(e.target.value)}
                  placeholder="Optional account description"
                />
              </label>
              <div className="acc-modal-actions">
                <button
                  type="button"
                  className="acc-secondary-btn"
                  onClick={() => setShowCreateAcc(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="acc-primary-btn" disabled={busy}>
                  Create Account
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* Rename Account Modal */}
      {editingAcc && (
        <div className="acc-modal-backdrop">
          <section ref={editAccDialogRef} className="acc-modal" role="dialog" aria-modal="true" aria-labelledby="acc-edit-account-title">
            <div className="acc-modal-head">
              <h2 id="acc-edit-account-title">Edit Account {editingAcc.code}</h2>
              <button type="button" onClick={() => setEditingAcc(null)} aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveAccountDetails}>
              <label>
                Account Name *
                <input
                  required
                  value={editAccName}
                  onChange={(e) => setEditAccName(e.target.value)}
                />
              </label>
              <label>
                Description
                <input
                  value={editAccDesc}
                  onChange={(e) => setEditAccDesc(e.target.value)}
                />
              </label>
              <div className="acc-modal-actions">
                <button
                  type="button"
                  className="acc-secondary-btn"
                  onClick={() => setEditingAcc(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="acc-primary-btn" disabled={busy}>
                  Save Account
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* Adjust Opening Balance Modal */}
      {openingTarget && (
        <div className="acc-modal-backdrop">
          <section ref={openingBalanceDialogRef} className="acc-modal" role="dialog" aria-modal="true" aria-labelledby="acc-opening-balance-title">
            <div className="acc-modal-head">
              <h2 id="acc-opening-balance-title">Adjust Opening Balance · {openingTarget.code}</h2>
              <button type="button" onClick={() => setOpeningTarget(null)} aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveOpeningBalance}>
              <label>
                New Opening Balance (₹) *
                <input
                  required
                  value={openingRupees}
                  onChange={(e) => setOpeningRupees(e.target.value)}
                />
              </label>
              <label>
                Effective Date *
                <input
                  required
                  type="date"
                  value={openingDate}
                  onChange={(e) => setOpeningDate(e.target.value)}
                />
              </label>
              <label>
                Audit Reason *
                <input
                  required
                  value={openingReason}
                  onChange={(e) => setOpeningReason(e.target.value)}
                  placeholder="e.g. Verified bank passbook opening balance"
                />
              </label>
              <div className="acc-modal-actions">
                <button
                  type="button"
                  className="acc-secondary-btn"
                  onClick={() => setOpeningTarget(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="acc-primary-btn" disabled={busy}>
                  Post Adjustment Voucher
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* Manual Journal Voucher Modal */}
      {showJournalModal && (
        <div className="acc-modal-backdrop">
          <section ref={journalDialogRef} className="acc-modal wide" role="dialog" aria-modal="true" aria-labelledby="acc-journal-modal-title">
            <div className="acc-modal-head">
              <h2 id="acc-journal-modal-title">
                {editingDraft
                  ? `Edit Draft ${editingDraft.entryNumber}`
                  : "New Manual Journal Voucher"}
              </h2>
              <button type="button" onClick={() => setShowJournalModal(false)} aria-label="Close">
                <X size={18} />
              </button>
            </div>

            <div className="acc-form-grid">
              <label>
                Entry Date *
                <input
                  type="date"
                  value={jeDate}
                  onChange={(e) => setJeDate(e.target.value)}
                />
              </label>
              <label>
                Reference Number
                <input
                  value={jeRef}
                  onChange={(e) => setJeRef(e.target.value)}
                  placeholder="Optional ref / voucher no"
                />
              </label>
            </div>

            <label>
              Narration *
              <input
                value={jeNarration}
                onChange={(e) => setJeNarration(e.target.value)}
                placeholder="Describe the accounting adjustment clearly..."
              />
            </label>

            <div className="acc-je-lines-box">
              <div className="acc-je-lines-head">
                <strong>Journal Lines (Debit must equal Credit)</strong>
                <button
                  type="button"
                  className="acc-secondary-btn"
                  onClick={() =>
                    setJeLines((prev) => [
                      ...prev,
                      {
                        key: crypto.randomUUID(),
                        accountId: "",
                        debitRupees: "",
                        creditRupees: "",
                        description: "",
                      },
                    ])
                  }
                >
                  <Plus size={14} /> Add Line
                </button>
              </div>

              {jeLines.map((line, index) => (
                <div className="acc-je-line-row" key={line.key}>
                  <select
                    aria-label={`Line ${index + 1} account`}
                    value={line.accountId}
                    onChange={(e) =>
                      setJeLines((prev) =>
                        prev.map((l) =>
                          l.key === line.key ? { ...l, accountId: e.target.value } : l,
                        ),
                      )
                    }
                  >
                    <option value="">Select account...</option>
                    {activeAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.code} · {acc.name}
                      </option>
                    ))}
                  </select>

                  <input
                    aria-label={`Line ${index + 1} debit`}
                    placeholder="Debit ₹"
                    value={line.debitRupees}
                    onChange={(e) =>
                      setJeLines((prev) =>
                        prev.map((l) =>
                          l.key === line.key
                            ? { ...l, debitRupees: e.target.value, creditRupees: e.target.value ? "" : l.creditRupees }
                            : l,
                        ),
                      )
                    }
                  />

                  <input
                    aria-label={`Line ${index + 1} credit`}
                    placeholder="Credit ₹"
                    value={line.creditRupees}
                    onChange={(e) =>
                      setJeLines((prev) =>
                        prev.map((l) =>
                          l.key === line.key
                            ? { ...l, creditRupees: e.target.value, debitRupees: e.target.value ? "" : l.debitRupees }
                            : l,
                        ),
                      )
                    }
                  />

                  <input
                    aria-label={`Line ${index + 1} memo`}
                    placeholder="Line note"
                    value={line.description}
                    onChange={(e) =>
                      setJeLines((prev) =>
                        prev.map((l) =>
                          l.key === line.key ? { ...l, description: e.target.value } : l,
                        ),
                      )
                    }
                  />

                  <button
                    type="button"
                    className="acc-icon-del"
                    disabled={jeLines.length <= 2}
                    onClick={() =>
                      setJeLines((prev) => prev.filter((l) => l.key !== line.key))
                    }
                    aria-label="Remove line"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}

              <div className="acc-je-totals">
                <span>Total Debit: <strong className="num">{money(journalTotals.debitPaise)}</strong></span>
                <span>Total Credit: <strong className="num">{money(journalTotals.creditPaise)}</strong></span>
                <span className={journalTotals.balanced ? "good" : "warn"}>
                  {journalTotals.lineError
                    ? journalTotals.lineError
                    : journalTotals.balanced
                      ? "Balanced"
                      : `Difference: ${money(Math.abs(journalTotals.debitPaise - journalTotals.creditPaise))}`}
                </span>
              </div>
            </div>

            <div className="acc-modal-actions">
              <button
                type="button"
                className="acc-secondary-btn"
                onClick={() => setShowJournalModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="acc-secondary-btn"
                disabled={busy || !journalTotals.balanced || !jeNarration.trim()}
                onClick={() => void handleSubmitManualJournal(false)}
              >
                Save as Draft
              </button>
              <button
                type="button"
                className="acc-primary-btn"
                disabled={busy || !journalTotals.balanced || !jeNarration.trim()}
                onClick={() => void handleSubmitManualJournal(true)}
              >
                Post Journal Entry
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Reverse Posted Voucher Modal */}
      {reverseTarget && (
        <div className="acc-modal-backdrop">
          <section ref={reverseDialogRef} className="acc-modal" role="dialog" aria-modal="true" aria-labelledby="acc-reverse-modal-title">
            <div className="acc-modal-head">
              <h2 id="acc-reverse-modal-title">Reverse Posted Voucher {reverseTarget.entryNumber}</h2>
              <button type="button" onClick={() => setReverseTarget(null)} aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleConfirmReverse}>
              <p className="acc-muted-note">
                Posted vouchers are immutable. Reversing creates an equal and opposite compensating entry for {money(reverseTarget.totalDebitPaise)}.
              </p>
              <label>
                Reversal Date *
                <input
                  required
                  type="date"
                  min={reverseTarget.entryDate}
                  value={reverseDate}
                  onChange={(e) => setReverseDate(e.target.value)}
                />
              </label>
              <label>
                Reversal Reason *
                <input
                  required
                  value={reverseReason}
                  onChange={(e) => setReverseReason(e.target.value)}
                  placeholder="e.g. Entered against wrong expense account"
                />
              </label>
              <div className="acc-modal-actions">
                <button
                  type="button"
                  className="acc-secondary-btn"
                  onClick={() => setReverseTarget(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="acc-primary-btn" disabled={busy}>
                  Confirm Reversal
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* Delete Draft Confirm Modal */}
      {deleteDraftTarget && (
        <div className="acc-modal-backdrop">
          <section ref={deleteDraftDialogRef} className="acc-modal" role="dialog" aria-modal="true" aria-labelledby="acc-delete-draft-title">
            <div className="acc-modal-head">
              <h2 id="acc-delete-draft-title">Delete Draft {deleteDraftTarget.entryNumber}?</h2>
              <button type="button" onClick={() => setDeleteDraftTarget(null)} aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <p className="acc-muted-note">
              This unposted draft voucher ({money(deleteDraftTarget.totalDebitPaise)}) will be permanently removed.
            </p>
            <div className="acc-modal-actions">
              <button
                type="button"
                className="acc-secondary-btn"
                onClick={() => setDeleteDraftTarget(null)}
              >
                Keep Draft
              </button>
              <button
                type="button"
                className="acc-danger-btn"
                onClick={() => void handleConfirmDeleteDraft()}
                disabled={busy}
              >
                Delete Draft
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
