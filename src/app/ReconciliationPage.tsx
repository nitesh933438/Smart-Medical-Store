import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useAccessibleDialog } from "./useAccessibleDialog";
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Landmark,
  Link2,
  Lock,
  Plus,
  RefreshCw,
  Unlock,
  Unlink2,
  Upload,
  X,
} from "lucide-react";

import { useStoreAccess } from "./storeAccessContext";
import {
  canCloseReconciliation,
  canReconcileBooks,
  canReopenReconciliation,
} from "./permissions";
import { getChartOfAccounts } from "../database/local/accountingEngine";
import {
  closeReconciliation,
  createReconciliationSession,
  getReconciliationDetail,
  getReconciliations,
  importBankStatementLines,
  matchStatementLine,
  reopenReconciliation,
  unmatchStatementLine,
} from "../database/local/reconciliationService";
import { formatIstDateKey } from "../utils/format";
import { parseRupeesToPaise } from "../utils/gst";
import type {
  AccountRecord,
  BankStatementLineRecord,
  JournalEntryRecord,
  ReconciliationBookType,
  ReconciliationHistoryRecord,
  ReconciliationRecord,
} from "../types/accountingTypes";

import { useModuleT } from "../utils/useAppLang";
import { logAndLocalizeError } from "../utils/errorLocalization";
import { RECONCILIATION_DICT } from "../utils/i18nFinanceAdmin";

import "./ReconciliationPage.css";

function money(paise: number, lang: "en" | "hi" = "en"): string {
  return (paise / 100).toLocaleString(lang === "hi" ? "hi-IN" : "en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  });
}

function parseSignedRupees(raw: string): number | null {
  const clean = raw.trim();
  if (!clean) return null;
  const negative = clean.startsWith("-");
  const unsigned = negative || clean.startsWith("+") ? clean.slice(1) : clean;
  const paise = parseRupeesToPaise(unsigned);
  if (paise === null) return null;
  return negative ? -paise : paise;
}

export default function ReconciliationPage() {
  const { lang, tx } = useModuleT(RECONCILIATION_DICT);
  const { access } = useStoreAccess();
  const tenantId = access.tenantId;
  const userId = access.userId;

  const canManage = canReconcileBooks(access.role);
  const canClose = canCloseReconciliation(access.role);
  const canReopen = canReopenReconciliation(access.role);

  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [sessions, setSessions] = useState<ReconciliationRecord[]>([]);
  const [sessionSearch, setSessionSearch] = useState("");
  const [sessionStatusFilter, setSessionStatusFilter] = useState<"all" | "open" | "closed">("all");
  const [selectedId, setSelectedId] = useState<string>("");
  const [detail, setDetail] = useState<{
    reconciliation: ReconciliationRecord;
    lines: BankStatementLineRecord[];
    history: ReconciliationHistoryRecord[];
    candidateEntries: JournalEntryRecord[];
  } | null>(null);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Create Session Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newAccountId, setNewAccountId] = useState("");
  const [newBookType, setNewBookType] = useState<ReconciliationBookType>("bank");
  const [newStart, setNewStart] = useState(formatIstDateKey());
  const [newEnd, setNewEnd] = useState(formatIstDateKey());
  const [newStmtOpen, setNewStmtOpen] = useState("0");
  const [newStmtClose, setNewStmtClose] = useState("0");
  const [newNotes, setNewNotes] = useState("");

  // Statement Import
  const [csvText, setCsvText] = useState("");
  const [showImportPanel, setShowImportPanel] = useState(false);

  // Split-pane Matching selection
  const [selectedLineId, setSelectedLineId] = useState("");
  const [selectedJournalIds, setSelectedJournalIds] = useState<string[]>([]);
  const [matchAmountRupees, setMatchAmountRupees] = useState("");
  const [matchNote, setMatchNote] = useState("");

  // Inline action modals (no window.confirm)
  const [unmatchLine, setUnmatchLine] = useState<BankStatementLineRecord | null>(null);
  const [unmatchReason, setUnmatchReason] = useState("");
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [closeNotes, setCloseNotes] = useState("");
  const [showReopenModal, setShowReopenModal] = useState(false);
  const [reopenReason, setReopenReason] = useState("");

  const matchStatusLabel = (status: BankStatementLineRecord["matchStatus"]): string => {
    switch (status) {
      case "matched":
        return tx("matchMatched");
      case "partially_matched":
        return tx("matchPartial");
      default:
        return tx("matchUnmatched");
    }
  };

  const historyActionLabel = (action: string): string => {
    switch (action) {
      case "create":
        return tx("actCreate");
      case "import":
        return tx("actImport");
      case "match":
        return tx("actMatch");
      case "partial_match":
        return tx("actPartialMatch");
      case "unmatch":
        return tx("actUnmatch");
      case "close":
        return tx("actClose");
      case "reopen":
        return tx("actReopen");
      default:
        return action.replace("_", " ");
    }
  };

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

  const createModalRef = useAccessibleDialog<HTMLElement>({
    open: showCreateModal,
    disabled: busy,
    onClose: () => setShowCreateModal(false),
  });
  const unmatchModalRef = useAccessibleDialog<HTMLElement>({
    open: Boolean(unmatchLine),
    disabled: busy,
    onClose: () => setUnmatchLine(null),
  });
  const closeModalRef = useAccessibleDialog<HTMLElement>({
    open: showCloseModal && Boolean(detail?.reconciliation),
    disabled: busy,
    onClose: () => setShowCloseModal(false),
  });
  const reopenModalRef = useAccessibleDialog<HTMLElement>({
    open: showReopenModal,
    disabled: busy,
    onClose: () => setShowReopenModal(false),
  });

  const cashBankAccounts = useMemo(
    () =>
      accounts.filter(
        (a) =>
          a.isActive &&
          (a.subType === "bank" || a.subType === "cash" || a.group === "asset"),
      ),
    [accounts],
  );

  const loadListAndDetail = useCallback(
    async (preferId?: string) => {
      if (!tenantId) {
        setLoading(false);
        return;
      }

      setLoading(true);
      setError("");
      try {
        const [coaRows, sessionRows] = await Promise.all([
          getChartOfAccounts(tenantId),
          getReconciliations(tenantId),
        ]);
        setAccounts(coaRows);
        setSessions(sessionRows);

        const defaultCashBank =
          coaRows.find((a) => a.code === "1020") ??
          coaRows.find((a) => a.code === "1010") ??
          coaRows[0];
        if (defaultCashBank && !newAccountId) {
          setNewAccountId(defaultCashBank.id);
        }

        const targetId =
          preferId ||
          (selectedId && sessionRows.some((s) => s.id === selectedId)
            ? selectedId
            : sessionRows[0]?.id || "");
        setSelectedId(targetId);

        if (targetId) {
          const d = await getReconciliationDetail(tenantId, targetId);
          setDetail(d);
        } else {
          setDetail(null);
        }
      } catch (err) {
        setError(logAndLocalizeError("ReconciliationPage.load", err, lang, tx("errLoad")));
      } finally {
        setLoading(false);
      }
    },
    [tenantId, selectedId, newAccountId, lang, tx],
  );

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        void loadListAndDetail();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [loadListAndDetail]);

  async function selectSession(id: string) {
    if (!tenantId) return;
    setSelectedId(id);
    setSelectedLineId("");
    setSelectedJournalIds([]);
    setMatchAmountRupees("");
    setError("");
    try {
      const d = await getReconciliationDetail(tenantId, id);
      setDetail(d);
    } catch (err) {
      setError(logAndLocalizeError("ReconciliationPage.loadSession", err, lang, tx("errLoadSession")));
    }
  }

  async function handleCreateSession(e: FormEvent) {
    e.preventDefault();
    if (!tenantId || !userId || !canManage) return;
    const openPaise = parseSignedRupees(newStmtOpen);
    const closePaise = parseSignedRupees(newStmtClose);
    if (openPaise === null || closePaise === null) {
      setError(tx("errBalances"));
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");
    try {
      const created = await createReconciliationSession({
        tenantId,
        accountId: newAccountId,
        bookType: newBookType,
        periodStart: newStart,
        periodEnd: newEnd,
        statementOpeningBalancePaise: openPaise,
        statementClosingBalancePaise: closePaise,
        notes: newNotes,
        createdBy: userId,
      });
      setShowCreateModal(false);
      setNewNotes("");
      setNotice(
        tx("noticeOpened", {
          bookType: created.bookType,
          start: created.periodStart,
          end: created.periodEnd,
        }),
      );
      await loadListAndDetail(created.id);
    } catch (err) {
      setError(logAndLocalizeError("ReconciliationPage.create", err, lang, tx("errCreate")));
    } finally {
      setBusy(false);
    }
  }

  async function handleImportCsv(e: FormEvent) {
    e.preventDefault();
    if (!tenantId || !userId || !detail || !canManage) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await importBankStatementLines({
        tenantId,
        reconciliationId: detail.reconciliation.id,
        csvText,
        importedBy: userId,
      });
      setCsvText("");
      setShowImportPanel(false);
      setNotice(
        tx("noticeImported", {
          imported: res.importedCount,
          dup: res.duplicateCount,
        }),
      );
      await loadListAndDetail(detail.reconciliation.id);
    } catch (err) {
      setError(logAndLocalizeError("ReconciliationPage.import", err, lang, tx("errImport")));
    } finally {
      setBusy(false);
    }
  }

  async function handleStatementFile(file: File | undefined) {
    if (!file) return;
    try {
      const text = await file.text();
      setCsvText(text);
    } catch {
      setError(tx("errReadFile"));
    }
  }

  async function handleMatchSelected() {
    if (!tenantId || !userId || !detail || !selectedLineId || !canManage) return;
    let amountPaise: number | undefined;
    if (matchAmountRupees.trim()) {
      const parsed = parseRupeesToPaise(matchAmountRupees);
      if (parsed === null || parsed <= 0) {
        setError(tx("errMatchAmount"));
        return;
      }
      amountPaise = parsed;
    }

    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await matchStatementLine({
        tenantId,
        reconciliationId: detail.reconciliation.id,
        statementLineId: selectedLineId,
        journalEntryIds: selectedJournalIds,
        matchedAmountPaise: amountPaise,
        notes: matchNote,
        performedBy: userId,
      });
      setSelectedLineId("");
      setSelectedJournalIds([]);
      setMatchAmountRupees("");
      setMatchNote("");
      setNotice(
        tx("noticeMatched", {
          status: matchStatusLabel(res.line.matchStatus),
          amount: money(res.line.matchedAmountPaise, lang),
        }),
      );
      await loadListAndDetail(detail.reconciliation.id);
    } catch (err) {
      setError(logAndLocalizeError("ReconciliationPage.match", err, lang, tx("errMatch")));
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmUnmatch(e: FormEvent) {
    e.preventDefault();
    if (!tenantId || !userId || !detail || !unmatchLine || !canManage) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await unmatchStatementLine({
        tenantId,
        reconciliationId: detail.reconciliation.id,
        statementLineId: unmatchLine.id,
        reason: unmatchReason,
        performedBy: userId,
      });
      setUnmatchLine(null);
      setUnmatchReason("");
      setNotice(tx("noticeUnmatched"));
      await loadListAndDetail(detail.reconciliation.id);
    } catch (err) {
      setError(logAndLocalizeError("ReconciliationPage.unmatch", err, lang, tx("errUnmatch")));
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmClose(e: FormEvent) {
    e.preventDefault();
    if (!tenantId || !userId || !detail || !canClose) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await closeReconciliation({
        tenantId,
        reconciliationId: detail.reconciliation.id,
        closedBy: userId,
        notes: closeNotes,
      });
      setShowCloseModal(false);
      setCloseNotes("");
      setNotice(tx("noticeClosed"));
      await loadListAndDetail(detail.reconciliation.id);
    } catch (err) {
      setError(logAndLocalizeError("ReconciliationPage.close", err, lang, tx("errClose")));
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmReopen(e: FormEvent) {
    e.preventDefault();
    if (!tenantId || !userId || !detail || !canReopen) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await reopenReconciliation({
        tenantId,
        reconciliationId: detail.reconciliation.id,
        reason: reopenReason,
        reopenedBy: userId,
      });
      setShowReopenModal(false);
      setReopenReason("");
      setNotice(tx("noticeReopened"));
      await loadListAndDetail(detail.reconciliation.id);
    } catch (err) {
      setError(logAndLocalizeError("ReconciliationPage.reopen", err, lang, tx("errReopen")));
    } finally {
      setBusy(false);
    }
  }

  const hasSessionFilters = Boolean(
    sessionSearch.trim() || sessionStatusFilter !== "all",
  );

  function clearSessionFilters() {
    setSessionSearch("");
    setSessionStatusFilter("all");
  }

  const filteredSessions = useMemo(() => {
    const q = sessionSearch.trim().toLowerCase();
    return sessions.filter((s) => {
      if (sessionStatusFilter !== "all" && s.status !== sessionStatusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        s.accountName.toLowerCase().includes(q) ||
        s.periodStart.includes(q) ||
        s.periodEnd.includes(q) ||
        s.bookType.toLowerCase().includes(q)
      );
    });
  }, [sessions, sessionSearch, sessionStatusFilter]);

  const activeRecon = detail?.reconciliation;
  const isClosed = activeRecon?.status === "closed";

  return (
    <section className="rec-page">
      <div className="rec-heading">
        <div>
          <span className="rec-eyebrow">{tx("eyebrow")}</span>
          <h1>{tx("title")}</h1>
          <p>{tx("subtitle")}</p>
        </div>

        <div className="rec-actions">
          <button
            type="button"
            className="rec-secondary-btn"
            onClick={() => void loadListAndDetail(selectedId)}
            disabled={loading || busy}
          >
            <RefreshCw size={15} /> {tx("refresh")}
          </button>
          {canManage && (
            <button
              type="button"
              className="rec-primary-btn"
              onClick={() => {
                setError("");
                setShowCreateModal(true);
              }}
              disabled={busy || cashBankAccounts.length === 0}
            >
              <Plus size={15} /> {tx("newReconciliation")}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rec-alert error" role="alert">
          <AlertTriangle size={16} />
          <span>{error}</span>
          <button type="button" onClick={() => setError("")} aria-label={tx("dismissError")}>
            <X size={15} />
          </button>
        </div>
      )}

      {notice && (
        <div className="rec-alert success" role="status">
          <CheckCircle2 size={16} />
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice("")} aria-label={tx("dismissNotice")}>
            <X size={15} />
          </button>
        </div>
      )}

      {loading ? (
        <div className="rec-panel rec-empty">{tx("loading")}</div>
      ) : sessions.length === 0 ? (
        <div className="rec-panel rec-empty">
          <Landmark size={30} />
          <strong>{tx("emptyTitle")}</strong>
          <p>{tx("emptyDesc")}</p>
        </div>
      ) : (
        <div className="rec-layout">
          <aside className="rec-sidebar-panel">
            <h2>{tx("sessionsCount", { count: filteredSessions.length })}</h2>
            <div className="sms-filter-bar" style={{ paddingTop: 4, paddingBottom: 8 }}>
              <input
                type="search"
                aria-label={tx("searchSessionsPlaceholder")}
                value={sessionSearch}
                onChange={(e) => setSessionSearch(e.target.value)}
                placeholder={tx("searchSessionsPlaceholder")}
                style={{ width: "100%" }}
              />
              <select
                aria-label={tx("filterAllStatuses")}
                value={sessionStatusFilter}
                onChange={(e) =>
                  setSessionStatusFilter(e.target.value as "all" | "open" | "closed")
                }
                style={{ flex: 1 }}
              >
                <option value="all">{tx("filterAllStatuses")}</option>
                <option value="open">{tx("filterStatusOpen")}</option>
                <option value="closed">{tx("filterStatusClosed")}</option>
              </select>
              {hasSessionFilters && (
                <button
                  type="button"
                  className="sms-filter-clear"
                  onClick={clearSessionFilters}
                >
                  {tx("clearFilters")}
                </button>
              )}
              <span className="sms-filter-meta">
                {tx("filteredCount", {
                  shown: filteredSessions.length,
                  total: sessions.length,
                })}
              </span>
            </div>
            <div className="rec-session-list">
              {filteredSessions.map((session) => (
                <button
                  key={session.id}
                  type="button"
                  className={`rec-session-item ${session.id === selectedId ? "active" : ""}`}
                  onClick={() => void selectSession(session.id)}
                >
                  <div className="rec-session-top">
                    <strong>{session.accountName}</strong>
                    <span className={`rec-badge ${session.status}`}>
                      {session.status}
                    </span>
                  </div>
                  <small>
                    {session.periodStart} → {session.periodEnd}
                  </small>
                  <small className="num">
                    {tx("sessionMeta", {
                      diff: money(session.unreconciledDifferencePaise, lang),
                      matched: session.matchedCount,
                      open: session.unmatchedCount,
                    })}
                  </small>
                </button>
              ))}
            </div>
          </aside>

          {detail && activeRecon && (
            <div className="rec-workspace">
              <section className="rec-panel">
                <div className="rec-detail-head">
                  <div>
                    <h2>
                      {activeRecon.accountName} ({activeRecon.bookType.toUpperCase()})
                    </h2>
                    <p>
                      {tx("periodMeta", {
                        start: activeRecon.periodStart,
                        end: activeRecon.periodEnd,
                      })}
                    </p>
                  </div>

                  <div className="rec-actions">
                    {canManage && !isClosed && (
                      <button
                        type="button"
                        className="rec-secondary-btn"
                        onClick={() => setShowImportPanel((v) => !v)}
                      >
                        <Upload size={15} /> {tx("importCsvBtn")}
                      </button>
                    )}

                    {canClose && !isClosed && (
                      <button
                        type="button"
                        className="rec-primary-btn"
                        onClick={() => setShowCloseModal(true)}
                      >
                        <Lock size={15} /> {tx("closeBtn")}
                      </button>
                    )}

                    {isClosed && canReopen && (
                      <button
                        type="button"
                        className="rec-secondary-btn"
                        onClick={() => setShowReopenModal(true)}
                      >
                        <Unlock size={15} /> {tx("reopenBtn")}
                      </button>
                    )}
                  </div>
                </div>

                <div className="rec-summary-grid">
                  <div>
                    <span>{tx("stmtOpenClose")}</span>
                    <strong className="num">
                      {money(activeRecon.statementOpeningBalancePaise, lang)} → {money(activeRecon.statementClosingBalancePaise, lang)}
                    </strong>
                  </div>
                  <div>
                    <span>{tx("bookOpenClose")}</span>
                    <strong className="num">
                      {money(activeRecon.bookOpeningBalancePaise, lang)} → {money(activeRecon.bookClosingBalancePaise, lang)}
                    </strong>
                  </div>
                  <div>
                    <span>{tx("clearedBalance")}</span>
                    <strong className="num">{money(activeRecon.clearedBalancePaise, lang)}</strong>
                  </div>
                  <div>
                    <span>{tx("unreconciledDiff")}</span>
                    <strong
                      className={`num ${activeRecon.unreconciledDifferencePaise === 0 ? "good" : "warn"}`}
                    >
                      {money(activeRecon.unreconciledDifferencePaise, lang)}
                    </strong>
                  </div>
                </div>

                {showImportPanel && !isClosed && (
                  <form className="rec-import-box" onSubmit={handleImportCsv}>
                    <div className="rec-import-head">
                      <strong>
                        <FileSpreadsheet size={15} /> {tx("importCsvBtn")}
                      </strong>
                      <small>{tx("csvFormatHint")}</small>
                    </div>
                    <input
                      aria-label={tx("importCsvBtn")}
                      type="file"
                      accept=".csv,text/csv"
                      onChange={(e) => void handleStatementFile(e.target.files?.[0])}
                    />
                    <textarea
                      aria-label={tx("csvFormatHint")}
                      rows={5}
                      value={csvText}
                      onChange={(e) => setCsvText(e.target.value)}
                      placeholder={"Date,Description,Reference,Debit,Credit,Balance\n2026-12-01,UPI Settlement,UTR1001,0,2500.00,52500.00"}
                    />
                    <div className="rec-actions">
                      <button
                        type="button"
                        className="rec-secondary-btn"
                        onClick={() => setShowImportPanel(false)}
                      >
                        {tx("cancel")}
                      </button>
                      <button
                        type="submit"
                        className="rec-primary-btn"
                        disabled={busy || !csvText.trim()}
                      >
                        {tx("importLinesBtn")}
                      </button>
                    </div>
                  </form>
                )}
              </section>

              <section className="rec-split-grid">
                <article className="rec-panel">
                  <div className="rec-pane-head">
                    <h3>{tx("statementLinesCount", { count: detail.lines.length })}</h3>
                    <small>{tx("selectLineHint")}</small>
                  </div>

                  {detail.lines.length === 0 ? (
                    <div className="rec-empty">{tx("noLines")}</div>
                  ) : (
                    <div className="rec-pane-list">
                      {detail.lines.map((line) => {
                        const selected = line.id === selectedLineId;
                        return (
                          <div
                            key={line.id}
                            className={`rec-row-card ${selected ? "selected" : ""}`}
                          >
                            <div className="rec-row-top">
                              <span className="mono">{line.lineDate}</span>
                              <span className={`rec-badge ${line.matchStatus}`}>
                                {matchStatusLabel(line.matchStatus)}
                              </span>
                            </div>
                            <strong>{line.description}</strong>
                            <div className="rec-row-meta">
                              <span>{line.referenceNumber || tx("noRef")}</span>
                              <strong className="num">
                                {line.creditPaise > 0
                                  ? `+${money(line.creditPaise, lang)} Cr`
                                  : `-${money(line.debitPaise, lang)} Dr`}
                              </strong>
                            </div>
                            <div className="rec-row-actions">
                              {!isClosed && canManage && line.matchStatus !== "matched" && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedLineId(line.id);
                                    setMatchAmountRupees(
                                      (Math.abs(line.signedAmountPaise) / 100).toFixed(2),
                                    );
                                  }}
                                >
                                  {tx("selectForMatch")}
                                </button>
                              )}
                              {!isClosed && canManage && line.matchStatus !== "unmatched" && (
                                <button
                                  type="button"
                                  className="danger"
                                  onClick={() => {
                                    setUnmatchLine(line);
                                    setUnmatchReason("");
                                  }}
                                >
                                  <Unlink2 size={13} /> {tx("unmatch")}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </article>

                <article className="rec-panel">
                  <div className="rec-pane-head">
                    <h3>{tx("bookVouchersCount", { count: detail.candidateEntries.length })}</h3>
                    <small>{tx("postedEntriesHint", { account: activeRecon.accountName })}</small>
                  </div>

                  {detail.candidateEntries.length === 0 ? (
                    <div className="rec-empty">{tx("noVouchers")}</div>
                  ) : (
                    <div className="rec-pane-list">
                      {detail.candidateEntries.map((entry) => {
                        const checked = selectedJournalIds.includes(entry.id);
                        const accDelta = entry.lines
                          .filter((l) => l.accountId === activeRecon.accountId)
                          .reduce((s, l) => s + (l.debitPaise - l.creditPaise), 0);

                        return (
                          <label
                            key={entry.id}
                            className={`rec-row-card ${checked ? "selected" : ""}`}
                          >
                            <div className="rec-row-top">
                              <span className="rec-check-wrap">
                                <input
                                  type="checkbox"
                                  disabled={isClosed || !canManage}
                                  checked={checked}
                                  onChange={() =>
                                    setSelectedJournalIds((prev) =>
                                      prev.includes(entry.id)
                                        ? prev.filter((id) => id !== entry.id)
                                        : [...prev, entry.id],
                                    )
                                  }
                                />
                                <span className="mono">{entry.entryNumber}</span>
                              </span>
                              <span>{entry.entryDate}</span>
                            </div>
                            <strong>{entry.narration}</strong>
                            <div className="rec-row-meta">
                              <span>{entry.referenceNumber || sourceTypeLabel(entry.sourceType)}</span>
                              <strong className="num">
                                {accDelta >= 0 ? "+" : "-"}
                                {money(Math.abs(accDelta), lang)}
                              </strong>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}

                  {!isClosed && canManage && (
                    <div className="rec-match-bar">
                      <input
                        aria-label={tx("phMatchAmount")}
                        placeholder={tx("phMatchAmount")}
                        value={matchAmountRupees}
                        onChange={(e) => setMatchAmountRupees(e.target.value)}
                      />
                      <input
                        aria-label={tx("phMatchNote")}
                        placeholder={tx("phMatchNote")}
                        value={matchNote}
                        onChange={(e) => setMatchNote(e.target.value)}
                      />
                      <button
                        type="button"
                        className="rec-primary-btn"
                        disabled={busy || !selectedLineId || selectedJournalIds.length === 0}
                        onClick={() => void handleMatchSelected()}
                      >
                        <Link2 size={15} /> {tx("matchSelectedBtn")}
                      </button>
                    </div>
                  )}
                </article>
              </section>

              <section className="rec-panel">
                <h3>{tx("auditHistoryCount", { count: detail.history.length })}</h3>
                {detail.history.length === 0 ? (
                  <p className="rec-muted">{tx("noHistory")}</p>
                ) : (
                  <ul className="rec-history-list">
                    {detail.history.map((item) => (
                      <li key={item.id}>
                        <strong className="cap">{historyActionLabel(item.action)}</strong>
                        <span>{item.reason || tx("actionLoggedFallback")}</span>
                        {typeof item.amountPaise === "number" && (
                          <span className="num">{money(item.amountPaise, lang)}</span>
                        )}
                        <small>
                          {item.performedByName} · {new Date(item.createdAt).toLocaleString(lang === "hi" ? "hi-IN" : "en-IN", { timeZone: "Asia/Kolkata" })}
                        </small>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}
        </div>
      )}

      {/* Create Reconciliation Modal */}
      {showCreateModal && (
        <div className="rec-modal-backdrop">
          <section ref={createModalRef} className="rec-modal" role="dialog" aria-modal="true" aria-labelledby="rec-create-modal-title">
            <div className="rec-modal-head">
              <h2 id="rec-create-modal-title">{tx("createModalTitle")}</h2>
              <button type="button" onClick={() => setShowCreateModal(false)} aria-label={tx("close")}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleCreateSession}>
              <label>
                {tx("labelAccount")}
                <select
                  required
                  value={newAccountId}
                  onChange={(e) => {
                    const accId = e.target.value;
                    setNewAccountId(accId);
                    const acc = accounts.find((a) => a.id === accId);
                    if (acc?.subType === "cash") setNewBookType("cash");
                    else if (acc?.subType === "bank") setNewBookType("bank");
                  }}
                >
                  {cashBankAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.code} · {acc.name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="rec-form-grid">
                <label>
                  {tx("labelBookType")}
                  <select
                    value={newBookType}
                    onChange={(e) => setNewBookType(e.target.value as ReconciliationBookType)}
                  >
                    <option value="bank">{tx("bookBank")}</option>
                    <option value="cash">{tx("bookCash")}</option>
                  </select>
                </label>
                <div />
                <label>
                  {tx("labelPeriodStart")}
                  <input
                    required
                    type="date"
                    value={newStart}
                    onChange={(e) => setNewStart(e.target.value)}
                  />
                </label>
                <label>
                  {tx("labelPeriodEnd")}
                  <input
                    required
                    type="date"
                    value={newEnd}
                    onChange={(e) => setNewEnd(e.target.value)}
                  />
                </label>
                <label>
                  {tx("labelStmtOpen")}
                  <input
                    required
                    value={newStmtOpen}
                    onChange={(e) => setNewStmtOpen(e.target.value)}
                  />
                </label>
                <label>
                  {tx("labelStmtClose")}
                  <input
                    required
                    value={newStmtClose}
                    onChange={(e) => setNewStmtClose(e.target.value)}
                  />
                </label>
              </div>

              <label>
                {tx("labelNotes")}
                <input
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder={tx("phNotes")}
                />
              </label>

              <div className="rec-modal-actions">
                <button
                  type="button"
                  className="rec-secondary-btn"
                  onClick={() => setShowCreateModal(false)}
                >
                  {tx("cancel")}
                </button>
                <button type="submit" className="rec-primary-btn" disabled={busy}>
                  {tx("createSessionBtn")}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* Unmatch Modal */}
      {unmatchLine && (
        <div className="rec-modal-backdrop">
          <section ref={unmatchModalRef} className="rec-modal" role="dialog" aria-modal="true" aria-labelledby="rec-unmatch-modal-title">
            <div className="rec-modal-head">
              <h2 id="rec-unmatch-modal-title">{tx("unmatchModalTitle")}</h2>
              <button type="button" onClick={() => setUnmatchLine(null)} aria-label={tx("close")}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleConfirmUnmatch}>
              <p className="rec-muted">
                {tx("unmatchDesc", {
                  desc: unmatchLine.description,
                  date: unmatchLine.lineDate,
                })}
              </p>
              <label>
                {tx("labelReason")}
                <input
                  required
                  value={unmatchReason}
                  onChange={(e) => setUnmatchReason(e.target.value)}
                  placeholder={tx("phUnmatchReason")}
                />
              </label>
              <div className="rec-modal-actions">
                <button
                  type="button"
                  className="rec-secondary-btn"
                  onClick={() => setUnmatchLine(null)}
                >
                  {tx("cancel")}
                </button>
                <button type="submit" className="rec-primary-btn" disabled={busy}>
                  {tx("confirmUnmatchBtn")}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* Close Modal */}
      {showCloseModal && activeRecon && (
        <div className="rec-modal-backdrop">
          <section ref={closeModalRef} className="rec-modal" role="dialog" aria-modal="true" aria-labelledby="rec-close-modal-title">
            <div className="rec-modal-head">
              <h2 id="rec-close-modal-title">{tx("closeModalTitle")}</h2>
              <button type="button" onClick={() => setShowCloseModal(false)} aria-label={tx("close")}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleConfirmClose}>
              <p className="rec-muted">
                {tx("closeDescStart")}{" "}
                <strong>{money(activeRecon.unreconciledDifferencePaise, lang)}</strong>
                {tx("closeDescEnd")}
              </p>
              <label>
                {tx("labelClosingNotes")}
                <input
                  value={closeNotes}
                  onChange={(e) => setCloseNotes(e.target.value)}
                  placeholder={tx("phClosingNotes")}
                />
              </label>
              <div className="rec-modal-actions">
                <button
                  type="button"
                  className="rec-secondary-btn"
                  onClick={() => setShowCloseModal(false)}
                >
                  {tx("cancel")}
                </button>
                <button type="submit" className="rec-primary-btn" disabled={busy}>
                  {tx("closeAndLockBtn")}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* Reopen Modal */}
      {showReopenModal && (
        <div className="rec-modal-backdrop">
          <section ref={reopenModalRef} className="rec-modal" role="dialog" aria-modal="true" aria-labelledby="rec-reopen-modal-title">
            <div className="rec-modal-head">
              <h2 id="rec-reopen-modal-title">{tx("reopenModalTitle")}</h2>
              <button type="button" onClick={() => setShowReopenModal(false)} aria-label={tx("close")}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleConfirmReopen}>
              <label>
                {tx("labelReopenReason")}
                <input
                  required
                  value={reopenReason}
                  onChange={(e) => setReopenReason(e.target.value)}
                  placeholder={tx("phReopenReason")}
                />
              </label>
              <div className="rec-modal-actions">
                <button
                  type="button"
                  className="rec-secondary-btn"
                  onClick={() => setShowReopenModal(false)}
                >
                  {tx("cancel")}
                </button>
                <button type="submit" className="rec-primary-btn" disabled={busy}>
                  {tx("reopenConfirmBtn")}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
