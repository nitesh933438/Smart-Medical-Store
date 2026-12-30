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

import { useStoreAccess } from "./storeAccessContext";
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
import { formatIstDateKey } from "../utils/format";
import { parseRupeesToPaise } from "../utils/gst";
import { ACCOUNTING_DICT } from "../utils/i18nFinanceReports";
import { useModuleT } from "../utils/useAppLang";
import { logAndLocalizeError } from "../utils/errorLocalization";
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

const SUBTYPE_OPTIONS: {
  group: AccountGroup;
  subType: AccountSubType;
  labelKey: keyof typeof ACCOUNTING_DICT;
}[] = [
  { group: "asset", subType: "cash", labelKey: "subCash" },
  { group: "asset", subType: "bank", labelKey: "subBank" },
  { group: "asset", subType: "receivable", labelKey: "subReceivable" },
  { group: "asset", subType: "inventory", labelKey: "subInventory" },
  { group: "asset", subType: "fixed_asset", labelKey: "subFixedAsset" },
  { group: "asset", subType: "supplier_advance", labelKey: "subSupplierAdvance" },
  { group: "liability", subType: "payable", labelKey: "subPayable" },
  { group: "liability", subType: "accrued_liability", labelKey: "subAccruedLiability" },
  { group: "liability", subType: "customer_advance", labelKey: "subCustomerAdvance" },
  { group: "equity", subType: "capital", labelKey: "subCapital" },
  { group: "equity", subType: "retained_earnings", labelKey: "subRetainedEarnings" },
  { group: "income", subType: "sales_revenue", labelKey: "subSalesRevenue" },
  { group: "income", subType: "other_income", labelKey: "subOtherIncome" },
  { group: "expense", subType: "operating_expense", labelKey: "subOperatingExpense" },
  { group: "expense", subType: "cogs", labelKey: "subCogs" },
  { group: "expense", subType: "round_off", labelKey: "subRoundOff" },
];

function money(paise: number, locale = "en-IN"): string {
  return (paise / 100).toLocaleString(locale, {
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
  const { lang, tx } = useModuleT(ACCOUNTING_DICT);
  const locale = lang === "hi" ? "hi-IN" : "en-IN";
  const fmtMoney = (paise: number) => money(paise, locale);

  const groupLabel = (group: AccountGroup) => {
    switch (group) {
      case "asset":
        return tx("groupAssetSingular");
      case "liability":
        return tx("groupLiabilitySingular");
      case "equity":
        return tx("groupEquitySingular");
      case "income":
        return tx("groupIncomeSingular");
      case "expense":
        return tx("groupExpenseSingular");
    }
  };

  const normalLabel = (normal: string) =>
    normal === "debit" ? tx("normalDebit") : tx("normalCredit");

  const journalStatusLabel = (status: JournalEntryStatus) => {
    switch (status) {
      case "posted":
        return tx("statusPosted");
      case "draft":
        return tx("statusDraft");
      case "reversed":
        return tx("statusReversed");
    }
  };

  const { access } = useStoreAccess();
  const tenantId = access.tenantId;
  const userId = access.userId;

  const canManage = canManagePage(access.role, "Accounting");
  const canEditCoa = canManageChartOfAccounts(access.role);
  const canPost = canPostJournalEntry(access.role);
  const canReverse = canReverseJournalEntry(access.role);

  const sourceTypeLabel = (sourceType: string): string => {
    switch (sourceType) {
      case "manual":
        return tx("srcManual");
      case "opening_balance":
        return tx("srcOpeningBalance");
      case "sale":
        return tx("srcSale");
      case "purchase":
        return tx("srcPurchase");
      case "sales_return":
        return tx("srcSalesReturn");
      case "purchase_return":
        return tx("srcPurchaseReturn");
      case "expense":
        return tx("srcExpense");
      case "payment_receipt":
        return tx("srcPaymentReceipt");
      case "payment_disbursement":
        return tx("srcPaymentDisbursement");
      case "payment_reversal":
        return tx("srcPaymentReversal");
      case "gst_credit_note":
        return tx("srcGstCreditNote");
      case "gst_debit_note":
        return tx("srcGstDebitNote");
      case "inventory_adjustment":
        return tx("srcInventoryAdjustment");
      case "reversal":
        return tx("srcReversal");
      default:
        return sourceType.replace(/_/g, " ");
    }
  };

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
  const [journalSearch, setJournalSearch] = useState("");

  // Create Account Modal
  const [showCreateAcc, setShowCreateAcc] = useState(false);
  const [accCode, setAccCode] = useState("");
  const [accName, setAccName] = useState("");
  const [accGroup, setAccGroup] = useState<AccountGroup>("expense");
  const [accSubType, setAccSubType] = useState<AccountSubType>("operating_expense");
  const [accDesc, setAccDesc] = useState("");
  const [accOpeningRupees, setAccOpeningRupees] = useState("0");
  const [accOpeningDate, setAccOpeningDate] = useState(formatIstDateKey());

  // Edit Account / Opening Balance Modal
  const [editingAcc, setEditingAcc] = useState<AccountRecord | null>(null);
  const [editAccName, setEditAccName] = useState("");
  const [editAccDesc, setEditAccDesc] = useState("");
  const [openingTarget, setOpeningTarget] = useState<AccountRecord | null>(null);
  const [openingRupees, setOpeningRupees] = useState("");
  const [openingDate, setOpeningDate] = useState(formatIstDateKey());
  const [openingReason, setOpeningReason] = useState("");

  // Manual Journal Modal
  const [showJournalModal, setShowJournalModal] = useState(false);
  const [editingDraft, setEditingDraft] = useState<JournalEntryRecord | null>(null);
  const [jeDate, setJeDate] = useState(formatIstDateKey());
  const [jeRef, setJeRef] = useState("");
  const [jeNarration, setJeNarration] = useState("");
  const [jeLines, setJeLines] = useState<DraftLineInput[]>(emptyDraftLines);

  // Reversal & Delete Confirm Modals (no window.confirm)
  const [reverseTarget, setReverseTarget] = useState<JournalEntryRecord | null>(null);
  const [reverseDate, setReverseDate] = useState(formatIstDateKey());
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
      setError(logAndLocalizeError("AccountingPage.load", err, lang, tx("errLoad")));
    } finally {
      setLoading(false);
    }
  }, [tenantId, userId, lang, tx]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        void loadData();
      }
    });
    return () => {
      cancelled = true;
    };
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

  const hasCoaFilters = Boolean(coaSearch.trim() || groupFilter !== "all");
  const hasJournalFilters = Boolean(
    journalSearch.trim() ||
      journalStatusFilter !== "all" ||
      journalAccountFilter ||
      journalStartDate ||
      journalEndDate,
  );

  function clearCoaFilters() {
    setCoaSearch("");
    setGroupFilter("all");
  }

  function clearJournalFilters() {
    setJournalSearch("");
    setJournalStatusFilter("all");
    setJournalAccountFilter("");
    setJournalStartDate("");
    setJournalEndDate("");
  }

  const filteredJournals = useMemo(() => {
    const q = journalSearch.trim().toLowerCase();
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
      if (q) {
        const match =
          entry.entryNumber.toLowerCase().includes(q) ||
          (entry.referenceNumber ?? "").toLowerCase().includes(q) ||
          entry.narration.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [
    journals,
    journalSearch,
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
        lineError = tx("errLineAmounts");
        continue;
      }
      if (dr > 0 && cr > 0) {
        lineError = tx("errLineBothSides");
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
  }, [jeLines, tx]);

  async function handleCreateAccount(e: FormEvent) {
    e.preventDefault();
    if (!tenantId || !userId || !canEditCoa) return;

    const openingPaise = accOpeningRupees.trim()
      ? parseRupeesToPaise(accOpeningRupees)
      : 0;
    if (openingPaise === null || openingPaise < 0) {
      setError(tx("errOpeningInvalid"));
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
      setNotice(tx("noticeCreatedAccount", { code: created.code, name: created.name }));
      await loadData();
    } catch (err) {
      setError(logAndLocalizeError("AccountingPage.createAccount", err, lang, tx("errCreateAccount")));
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
        tx("noticeAccountStatus", {
          code: acc.code,
          name: acc.name,
          status: acc.isActive ? tx("statusInactiveLower") : tx("statusActiveLower"),
        }),
      );
      await loadData();
    } catch (err) {
      setError(logAndLocalizeError("AccountingPage.updateAccountStatus", err, lang, tx("errUpdateAccountStatus")));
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
      setNotice(tx("noticeUpdatedAccount", { code: updated.code, name: updated.name }));
      await loadData();
    } catch (err) {
      setError(logAndLocalizeError("AccountingPage.updateAccount", err, lang, tx("errUpdateAccount")));
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveOpeningBalance(e: FormEvent) {
    e.preventDefault();
    if (!tenantId || !userId || !openingTarget || !canEditCoa) return;
    const nextPaise = parseRupeesToPaise(openingRupees);
    if (nextPaise === null || nextPaise < 0) {
      setError(tx("errValidRupeeAmount"));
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
          ? tx("noticeOpeningAdjusted", {
              code: res.account.code,
              name: res.account.name,
              entryNumber: res.journalEntry.entryNumber,
            })
          : tx("noticeOpeningUnchanged", { code: res.account.code }),
      );
      await loadData();
    } catch (err) {
      setError(logAndLocalizeError("AccountingPage.adjustOpening", err, lang, tx("errAdjustOpening")));
    } finally {
      setBusy(false);
    }
  }

  function openNewJournalModal() {
    setEditingDraft(null);
    setJeDate(formatIstDateKey());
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
        setError(tx("errLineSelectAccount"));
        return;
      }
      const dr = line.debitRupees.trim() ? parseRupeesToPaise(line.debitRupees) : 0;
      const cr = line.creditRupees.trim() ? parseRupeesToPaise(line.creditRupees) : 0;
      if (dr === null || cr === null) {
        setError(tx("errCheckLineAmounts"));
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
          setNotice(tx("noticeUpdatedPosted", { entryNumber: posted.entryNumber }));
        } else {
          setNotice(tx("noticeUpdatedDraft", { entryNumber: updated.entryNumber }));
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
            ? tx("noticePostedManual", { entryNumber: created.entryNumber })
            : tx("noticeSavedDraft", { entryNumber: created.entryNumber }),
        );
      }

      setShowJournalModal(false);
      setEditingDraft(null);
      await loadData();
    } catch (err) {
      setError(logAndLocalizeError("AccountingPage.saveJournal", err, lang, tx("errSaveJournal")));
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
      setNotice(tx("noticePostedJournal", { entryNumber: posted.entryNumber }));
      await loadData();
    } catch (err) {
      setError(logAndLocalizeError("AccountingPage.postDraft", err, lang, tx("errPostDraft")));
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
      setNotice(tx("noticeDeletedDraft", { entryNumber: deleteDraftTarget.entryNumber }));
      setDeleteDraftTarget(null);
      await loadData();
    } catch (err) {
      setError(logAndLocalizeError("AccountingPage.deleteDraft", err, lang, tx("errDeleteDraft")));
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
        tx("noticeReversed", {
          original: res.original.entryNumber,
          reversal: res.reversal.entryNumber,
        }),
      );
      await loadData();
    } catch (err) {
      setError(logAndLocalizeError("AccountingPage.reverse", err, lang, tx("errReverse")));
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
        tx("noticeBackfillComplete", {
          accounts: res.accountsSeeded,
          entries: res.journalEntriesCreated,
        }),
      );
      await loadData();
    } catch (err) {
      setError(logAndLocalizeError("AccountingPage.backfill", err, lang, tx("errBackfill")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="acc-page">
      <div className="acc-heading">
        <div>
          <span className="acc-eyebrow">{tx("eyebrow")}</span>
          <h1>{tx("title")}</h1>
          <p>{tx("subtitle")}</p>
        </div>

        <div className="acc-heading-actions">
          <button
            type="button"
            className="acc-secondary-btn"
            onClick={() => void loadData()}
            disabled={loading || busy}
          >
            <RefreshCw size={15} />
            {tx("refresh")}
          </button>

          {canPost && (
            <button
              type="button"
              className="acc-primary-btn"
              onClick={openNewJournalModal}
              disabled={busy || activeAccounts.length < 2}
            >
              <FilePlus2 size={15} />
              {tx("newJournalEntry")}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="acc-alert error" role="alert">
          <AlertTriangle size={16} />
          <span>{error}</span>
          <button type="button" onClick={() => setError("")} aria-label={tx("dismissError")}>
            <X size={15} />
          </button>
        </div>
      )}

      {notice && (
        <div className="acc-alert success" role="status">
          <CheckCircle2 size={16} />
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice("")} aria-label={tx("dismissNotice")}>
            <X size={15} />
          </button>
        </div>
      )}

      {integrity && (
        <div className="acc-kpi-grid">
          <article className="acc-kpi">
            <span>{tx("kpiAccounts")}</span>
            <strong>{accounts.length}</strong>
            <small>{tx("kpiActiveCount", { count: activeAccounts.length })}</small>
          </article>

          <article className="acc-kpi">
            <span>{tx("kpiPostedVouchers")}</span>
            <strong>{integrity.postedJournalCount}</strong>
            <small>
              {tx("kpiDraftCount", {
                count: journals.filter((j) => j.status === "draft").length,
              })}
            </small>
          </article>

          <article className="acc-kpi">
            <span>{tx("kpiTrialBalance")}</span>
            <strong>{fmtMoney(integrity.totalDebitPaise)}</strong>
            <small>{tx("kpiDiff", { amount: fmtMoney(integrity.trialBalanceDiffPaise) })}</small>
          </article>

          <article className="acc-kpi">
            <span>{tx("kpiIntegrity")}</span>
            <strong className={integrity.isHealthy ? "good" : "warn"}>
              {integrity.isHealthy ? tx("statusBalanced") : tx("statusReviewRequired")}
            </strong>
            <small>
              {integrity.unpostedRecordsCount > 0
                ? tx("kpiUnpostedRecords", { count: integrity.unpostedRecordsCount })
                : tx("kpiUnbalancedVouchers", { count: integrity.unbalancedEntries.length })}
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
          {tx("tabCoa")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "journals"}
          className={tab === "journals" ? "active" : ""}
          onClick={() => setTab("journals")}
        >
          {tx("tabJournals", { count: journals.length })}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "integrity"}
          className={tab === "integrity" ? "active" : ""}
          onClick={() => setTab("integrity")}
        >
          {tx("tabIntegrity")}
        </button>
      </div>

      {loading ? (
        <div className="acc-panel acc-empty">{tx("loadingBooks")}</div>
      ) : tab === "coa" ? (
        <section className="acc-panel">
          <div className="acc-toolbar">
            <div className="acc-filter-row">
              <input
                type="search"
                aria-label={tx("searchCoaPlaceholder")}
                value={coaSearch}
                onChange={(e) => setCoaSearch(e.target.value)}
                placeholder={tx("searchCoaPlaceholder")}
              />
              <select
                aria-label={tx("colGroup")}
                value={groupFilter}
                onChange={(e) => setGroupFilter(e.target.value as AccountGroup | "all")}
              >
                <option value="all">{tx("groupAll")}</option>
                <option value="asset">{tx("groupAssets")}</option>
                <option value="liability">{tx("groupLiabilities")}</option>
                <option value="equity">{tx("groupEquity")}</option>
                <option value="income">{tx("groupIncome")}</option>
                <option value="expense">{tx("groupExpenses")}</option>
              </select>
              {hasCoaFilters && (
                <button
                  type="button"
                  className="sms-filter-clear"
                  onClick={clearCoaFilters}
                >
                  {tx("clearFilters")}
                </button>
              )}
              <span className="sms-filter-meta">
                {tx("filteredCount", {
                  shown: filteredAccounts.length,
                  total: accounts.length,
                })}
              </span>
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
                {tx("addCustomAccount")}
              </button>
            )}
          </div>

          <div className="acc-table-wrap">
            <table className="acc-table">
              <thead>
                <tr>
                  <th>{tx("colCode")}</th>
                  <th>{tx("colAccountName")}</th>
                  <th>{tx("colGroup")}</th>
                  <th>{tx("colNormal")}</th>
                  <th>{tx("colOpeningBalance")}</th>
                  <th>{tx("colStatus")}</th>
                  {canManage && <th>{tx("colActions")}</th>}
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
                    <td className="cap">{groupLabel(acc.group)}</td>
                    <td className="cap">{normalLabel(acc.normalBalance)}</td>
                    <td className="num">{fmtMoney(acc.openingBalancePaise)}</td>
                    <td>
                      <span className={`acc-status ${acc.isActive ? "active" : "inactive"}`}>
                        {acc.isActive ? tx("statusActive") : tx("statusInactive")}
                      </span>
                      {acc.isSystem && (
                        <span className="acc-system-tag" title={tx("systemControlTitle")}>
                          <Lock size={11} /> {tx("systemTag")}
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
                                {tx("btnRename")}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setOpeningTarget(acc);
                                  setOpeningRupees((acc.openingBalancePaise / 100).toFixed(2));
                                  setOpeningDate(formatIstDateKey());
                                  setOpeningReason("");
                                }}
                              >
                                {tx("btnOpeningBal")}
                              </button>
                              {!acc.isSystem && (
                                <button
                                  type="button"
                                  onClick={() => void handleToggleActive(acc)}
                                  disabled={busy}
                                >
                                  {acc.isActive ? tx("btnDeactivate") : tx("btnActivate")}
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
              <input
                type="search"
                aria-label={tx("searchJournalsPlaceholder")}
                value={journalSearch}
                onChange={(e) => setJournalSearch(e.target.value)}
                placeholder={tx("searchJournalsPlaceholder")}
              />
              <select
                aria-label={tx("filterAllStatuses")}
                value={journalStatusFilter}
                onChange={(e) =>
                  setJournalStatusFilter(e.target.value as JournalEntryStatus | "all")
                }
              >
                <option value="all">{tx("filterAllStatuses")}</option>
                <option value="posted">{tx("statusPosted")}</option>
                <option value="draft">{tx("statusDraft")}</option>
                <option value="reversed">{tx("statusReversed")}</option>
              </select>

              <select
                aria-label={tx("filterAllAccounts")}
                value={journalAccountFilter}
                onChange={(e) => setJournalAccountFilter(e.target.value)}
              >
                <option value="">{tx("filterAllAccounts")}</option>
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.code} · {acc.name}
                  </option>
                ))}
              </select>

              <input
                type="date"
                aria-label={tx("ariaFromDate")}
                value={journalStartDate}
                onChange={(e) => setJournalStartDate(e.target.value)}
              />
              <input
                type="date"
                aria-label={tx("ariaToDate")}
                value={journalEndDate}
                onChange={(e) => setJournalEndDate(e.target.value)}
              />

              {hasJournalFilters && (
                <button
                  type="button"
                  className="sms-filter-clear"
                  onClick={clearJournalFilters}
                >
                  {tx("clearFilters")}
                </button>
              )}

              <span className="sms-filter-meta">
                {tx("filteredCount", {
                  shown: filteredJournals.length,
                  total: journals.length,
                })}
              </span>
            </div>
          </div>

          {filteredJournals.length === 0 ? (
            <div className="acc-empty">
              <BookOpenCheck size={28} />
              <strong>{tx("noJournalsTitle")}</strong>
              <p>{tx("noJournalsDesc")}</p>
              {hasJournalFilters && (
                <button
                  type="button"
                  className="sms-filter-clear"
                  onClick={clearJournalFilters}
                >
                  {tx("clearFilters")}
                </button>
              )}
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
                      <span className="cap">{sourceTypeLabel(entry.sourceType)}</span>
                      {entry.referenceNumber && (
                        <>
                          <span className="acc-dot">·</span>
                          <span className="mono">
                            {tx("refPrefix", { ref: entry.referenceNumber })}
                          </span>
                        </>
                      )}
                    </div>

                    <div className="acc-journal-badges">
                      <span className={`acc-status ${entry.status}`}>
                        {journalStatusLabel(entry.status)}
                      </span>
                      <strong className="num">{fmtMoney(entry.totalDebitPaise)}</strong>
                    </div>
                  </header>

                  <p className="acc-narration">{entry.narration}</p>

                  {entry.reversalReason && (
                    <p className="acc-reversal-note">
                      {tx("reversedPrefix", { reason: entry.reversalReason })}
                    </p>
                  )}

                  <table className="acc-lines-table">
                    <thead>
                      <tr>
                        <th>{tx("colAccount")}</th>
                        <th>{tx("colDescParty")}</th>
                        <th className="num">{tx("colDebitInr")}</th>
                        <th className="num">{tx("colCreditInr")}</th>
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
                            {line.debitPaise > 0 ? fmtMoney(line.debitPaise) : "—"}
                          </td>
                          <td className="num">
                            {line.creditPaise > 0 ? fmtMoney(line.creditPaise) : "—"}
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
                            {tx("btnEditDraft")}
                          </button>
                          <button
                            type="button"
                            className="primary"
                            onClick={() => void handlePostDraft(entry)}
                            disabled={busy}
                          >
                            {tx("btnPostVoucher")}
                          </button>
                          <button
                            type="button"
                            className="danger"
                            onClick={() => setDeleteDraftTarget(entry)}
                            disabled={busy}
                          >
                            <Trash2 size={13} /> {tx("btnDeleteDraft")}
                          </button>
                        </>
                      )}

                      {entry.status === "posted" && canReverse && (
                        <button
                          type="button"
                          onClick={() => {
                            setReverseTarget(entry);
                            setReverseDate(
                              formatIstDateKey() >= entry.entryDate
                                ? formatIstDateKey()
                                : entry.entryDate,
                            );
                            setReverseReason("");
                          }}
                          disabled={busy}
                        >
                          <RotateCcw size={13} /> {tx("btnReverseVoucher")}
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
              <h2>{tx("integrityTitle")}</h2>
              <p>{tx("integrityDesc")}</p>
            </div>
            {canEditCoa && (
              <button
                type="button"
                className="acc-primary-btn"
                onClick={() => void handleBackfillLedger()}
                disabled={busy}
              >
                <RefreshCw size={15} />
                {tx("btnBackfill")}
              </button>
            )}
          </div>

          {integrity && (
            <div className="acc-integrity-grid">
              <div>
                <span>{tx("lblTotalDebits")}</span>
                <strong className="num">{fmtMoney(integrity.totalDebitPaise)}</strong>
              </div>
              <div>
                <span>{tx("lblTotalCredits")}</span>
                <strong className="num">{fmtMoney(integrity.totalCreditPaise)}</strong>
              </div>
              <div>
                <span>{tx("lblTrialDiff")}</span>
                <strong className="num">{fmtMoney(integrity.trialBalanceDiffPaise)}</strong>
              </div>
              <div>
                <span>{tx("lblBsBalanced")}</span>
                <strong>{integrity.balanceSheetBalanced ? tx("yes") : tx("no")}</strong>
              </div>
              <div>
                <span>{tx("lblUnbalancedEntries")}</span>
                <strong>{integrity.unbalancedEntries.length}</strong>
              </div>
              <div>
                <span>{tx("lblMissingOperational")}</span>
                <strong>{integrity.unpostedRecordsCount}</strong>
              </div>
            </div>
          )}

          {integrity && integrity.warnings.length > 0 && (
            <div className="acc-warnings-box">
              <h3>
                <ShieldAlert size={16} /> {tx("diagnosticsTitle")}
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
              <h2 id="acc-create-account-title">{tx("createAccountTitle")}</h2>
              <button type="button" onClick={() => setShowCreateAcc(false)} aria-label={tx("close")}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleCreateAccount}>
              <div className="acc-form-grid">
                <label>
                  {tx("lblAccountCodeReq")}
                  <input
                    required
                    value={accCode}
                    onChange={(e) => setAccCode(e.target.value)}
                    placeholder={tx("phAccountCode")}
                  />
                </label>
                <label>
                  {tx("lblAccountNameReq")}
                  <input
                    required
                    value={accName}
                    onChange={(e) => setAccName(e.target.value)}
                    placeholder={tx("phAccountName")}
                  />
                </label>
                <label>
                  {tx("lblGroupReq")}
                  <select
                    value={accGroup}
                    onChange={(e) => {
                      const nextGroup = e.target.value as AccountGroup;
                      setAccGroup(nextGroup);
                      const firstSub = SUBTYPE_OPTIONS.find((s) => s.group === nextGroup);
                      if (firstSub) setAccSubType(firstSub.subType);
                    }}
                  >
                    <option value="asset">{tx("groupAssetSingular")}</option>
                    <option value="liability">{tx("groupLiabilitySingular")}</option>
                    <option value="equity">{tx("groupEquitySingular")}</option>
                    <option value="income">{tx("groupIncomeSingular")}</option>
                    <option value="expense">{tx("groupExpenseSingular")}</option>
                  </select>
                </label>
                <label>
                  {tx("lblSubTypeReq")}
                  <select
                    value={accSubType}
                    onChange={(e) => setAccSubType(e.target.value as AccountSubType)}
                  >
                    {SUBTYPE_OPTIONS.filter((s) => s.group === accGroup).map((s) => (
                      <option key={s.subType} value={s.subType}>
                        {tx(s.labelKey)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {tx("lblOpeningInr")}
                  <input
                    type="text"
                    value={accOpeningRupees}
                    onChange={(e) => setAccOpeningRupees(e.target.value)}
                    placeholder="0.00"
                  />
                </label>
                <label>
                  {tx("lblOpeningDate")}
                  <input
                    type="date"
                    value={accOpeningDate}
                    onChange={(e) => setAccOpeningDate(e.target.value)}
                  />
                </label>
              </div>
              <label>
                {tx("lblDescription")}
                <input
                  value={accDesc}
                  onChange={(e) => setAccDesc(e.target.value)}
                  placeholder={tx("phDescriptionOpt")}
                />
              </label>
              <div className="acc-modal-actions">
                <button
                  type="button"
                  className="acc-secondary-btn"
                  onClick={() => setShowCreateAcc(false)}
                >
                  {tx("cancel")}
                </button>
                <button type="submit" className="acc-primary-btn" disabled={busy}>
                  {tx("btnCreateAccount")}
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
              <h2 id="acc-edit-account-title">
                {tx("editAccountTitle", { code: editingAcc.code })}
              </h2>
              <button type="button" onClick={() => setEditingAcc(null)} aria-label={tx("close")}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveAccountDetails}>
              <label>
                {tx("lblAccountNameReq")}
                <input
                  required
                  value={editAccName}
                  onChange={(e) => setEditAccName(e.target.value)}
                />
              </label>
              <label>
                {tx("lblDescription")}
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
                  {tx("cancel")}
                </button>
                <button type="submit" className="acc-primary-btn" disabled={busy}>
                  {tx("btnSaveAccount")}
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
              <h2 id="acc-opening-balance-title">
                {tx("openingBalanceTitle", { code: openingTarget.code })}
              </h2>
              <button type="button" onClick={() => setOpeningTarget(null)} aria-label={tx("close")}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveOpeningBalance}>
              <label>
                {tx("lblNewOpeningInr")}
                <input
                  required
                  value={openingRupees}
                  onChange={(e) => setOpeningRupees(e.target.value)}
                />
              </label>
              <label>
                {tx("lblEffectiveDate")}
                <input
                  required
                  type="date"
                  value={openingDate}
                  onChange={(e) => setOpeningDate(e.target.value)}
                />
              </label>
              <label>
                {tx("lblAuditReason")}
                <input
                  required
                  value={openingReason}
                  onChange={(e) => setOpeningReason(e.target.value)}
                  placeholder={tx("phAuditReason")}
                />
              </label>
              <div className="acc-modal-actions">
                <button
                  type="button"
                  className="acc-secondary-btn"
                  onClick={() => setOpeningTarget(null)}
                >
                  {tx("cancel")}
                </button>
                <button type="submit" className="acc-primary-btn" disabled={busy}>
                  {tx("btnPostAdjustment")}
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
                  ? tx("editDraftTitle", { entryNumber: editingDraft.entryNumber })
                  : tx("newManualJournalTitle")}
              </h2>
              <button type="button" onClick={() => setShowJournalModal(false)} aria-label={tx("close")}>
                <X size={18} />
              </button>
            </div>

            <div className="acc-form-grid">
              <label>
                {tx("lblEntryDate")}
                <input
                  type="date"
                  value={jeDate}
                  onChange={(e) => setJeDate(e.target.value)}
                />
              </label>
              <label>
                {tx("lblRefNumber")}
                <input
                  value={jeRef}
                  onChange={(e) => setJeRef(e.target.value)}
                  placeholder={tx("phRefNumber")}
                />
              </label>
            </div>

            <label>
              {tx("lblNarration")}
              <input
                value={jeNarration}
                onChange={(e) => setJeNarration(e.target.value)}
                placeholder={tx("phNarration")}
              />
            </label>

            <div className="acc-je-lines-box">
              <div className="acc-je-lines-head">
                <strong>{tx("journalLinesTitle")}</strong>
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
                  <Plus size={14} /> {tx("btnAddLine")}
                </button>
              </div>

              {jeLines.map((line, index) => (
                <div className="acc-je-line-row" key={line.key}>
                  <select
                    aria-label={tx("ariaLineAccount", { n: index + 1 })}
                    value={line.accountId}
                    onChange={(e) =>
                      setJeLines((prev) =>
                        prev.map((l) =>
                          l.key === line.key ? { ...l, accountId: e.target.value } : l,
                        ),
                      )
                    }
                  >
                    <option value="">{tx("selectAccountOpt")}</option>
                    {activeAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.code} · {acc.name}
                      </option>
                    ))}
                  </select>

                  <input
                    aria-label={tx("ariaLineDebit", { n: index + 1 })}
                    placeholder={tx("phDebit")}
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
                    aria-label={tx("ariaLineCredit", { n: index + 1 })}
                    placeholder={tx("phCredit")}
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
                    aria-label={tx("ariaLineMemo", { n: index + 1 })}
                    placeholder={tx("phLineNote")}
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
                    aria-label={tx("ariaRemoveLine")}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}

              <div className="acc-je-totals">
                <span>{tx("lblTotalDebit")} <strong className="num">{fmtMoney(journalTotals.debitPaise)}</strong></span>
                <span>{tx("lblTotalCredit")} <strong className="num">{fmtMoney(journalTotals.creditPaise)}</strong></span>
                <span className={journalTotals.balanced ? "good" : "warn"}>
                  {journalTotals.lineError
                    ? journalTotals.lineError
                    : journalTotals.balanced
                      ? tx("statusBalanced")
                      : tx("lblDifference", {
                          amount: fmtMoney(Math.abs(journalTotals.debitPaise - journalTotals.creditPaise)),
                        })}
                </span>
              </div>
            </div>

            <div className="acc-modal-actions">
              <button
                type="button"
                className="acc-secondary-btn"
                onClick={() => setShowJournalModal(false)}
              >
                {tx("cancel")}
              </button>
              <button
                type="button"
                className="acc-secondary-btn"
                disabled={busy || !journalTotals.balanced || !jeNarration.trim()}
                onClick={() => void handleSubmitManualJournal(false)}
              >
                {tx("btnSaveAsDraft")}
              </button>
              <button
                type="button"
                className="acc-primary-btn"
                disabled={busy || !journalTotals.balanced || !jeNarration.trim()}
                onClick={() => void handleSubmitManualJournal(true)}
              >
                {tx("btnPostJournalEntry")}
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
              <h2 id="acc-reverse-modal-title">
                {tx("reverseModalTitle", { entryNumber: reverseTarget.entryNumber })}
              </h2>
              <button type="button" onClick={() => setReverseTarget(null)} aria-label={tx("close")}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleConfirmReverse}>
              <p className="acc-muted-note">
                {tx("reverseModalNote", { amount: fmtMoney(reverseTarget.totalDebitPaise) })}
              </p>
              <label>
                {tx("lblReversalDate")}
                <input
                  required
                  type="date"
                  min={reverseTarget.entryDate}
                  value={reverseDate}
                  onChange={(e) => setReverseDate(e.target.value)}
                />
              </label>
              <label>
                {tx("lblReversalReason")}
                <input
                  required
                  value={reverseReason}
                  onChange={(e) => setReverseReason(e.target.value)}
                  placeholder={tx("phReversalReason")}
                />
              </label>
              <div className="acc-modal-actions">
                <button
                  type="button"
                  className="acc-secondary-btn"
                  onClick={() => setReverseTarget(null)}
                >
                  {tx("cancel")}
                </button>
                <button type="submit" className="acc-primary-btn" disabled={busy}>
                  {tx("btnConfirmReversal")}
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
              <h2 id="acc-delete-draft-title">
                {tx("deleteDraftTitle", { entryNumber: deleteDraftTarget.entryNumber })}
              </h2>
              <button type="button" onClick={() => setDeleteDraftTarget(null)} aria-label={tx("close")}>
                <X size={18} />
              </button>
            </div>
            <p className="acc-muted-note">
              {tx("deleteDraftNote", { amount: fmtMoney(deleteDraftTarget.totalDebitPaise) })}
            </p>
            <div className="acc-modal-actions">
              <button
                type="button"
                className="acc-secondary-btn"
                onClick={() => setDeleteDraftTarget(null)}
              >
                {tx("btnKeepDraft")}
              </button>
              <button
                type="button"
                className="acc-danger-btn"
                onClick={() => void handleConfirmDeleteDraft()}
                disabled={busy}
              >
                {tx("btnDeleteDraft")}
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
