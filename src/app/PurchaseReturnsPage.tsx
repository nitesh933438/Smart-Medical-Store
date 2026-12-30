
import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw, RotateCcw, Search } from "lucide-react";

import { useStoreAccess } from "./storeAccessContext";
import { canManagePage } from "./permissions";
import { getPurchases } from "../database/local/purchaseService";
import {
  createPurchaseReturn,
  getPurchaseReturns,
} from "../database/local/purchaseReturnService";

import type { PurchaseRecord } from "../types/domain";
import type { PurchaseReturnRecord } from "../types/returnsTypes";

import { formatIstDateKey } from "../utils/format";
import { useModuleT } from "../utils/useAppLang";
import { logAndLocalizeError } from "../utils/errorLocalization";
import { PURCHASE_RETURNS_DICT } from "../utils/i18nOps";

import "./ReturnsLedgerPage.css";

function today(): string {
  return formatIstDateKey();
}

function formatMoney(paise: number, lang: "en" | "hi" = "en"): string {
  return new Intl.NumberFormat(lang === "hi" ? "hi-IN" : "en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

export default function PurchaseReturnsPage({
  onIssueDebitNote,
}: {
  onIssueDebitNote?: (record: PurchaseReturnRecord) => void;
} = {}) {
  const { lang, tx } = useModuleT(PURCHASE_RETURNS_DICT);
  const { access } = useStoreAccess();
  const tenantId = access?.tenantId;
  const canManage = canManagePage(access.role, "Purchase Returns");

  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [returns, setReturns] = useState<PurchaseReturnRecord[]>([]);

  const [purchaseId, setPurchaseId] = useState("");
  const [purchaseItemId, setPurchaseItemId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [returnDate, setReturnDate] = useState(today());

  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "completed" | "cancelled">("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const selectedPurchase = useMemo(
    () => purchases.find((purchase) => purchase.id === purchaseId),
    [purchases, purchaseId],
  );

  const selectedItem = useMemo(
    () =>
      selectedPurchase?.items.find((item) => item.id === purchaseItemId),
    [selectedPurchase, purchaseItemId],
  );

  const loadData = useCallback(async () => {
    if (!tenantId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");

    try {
      const [purchaseData, returnData] = await Promise.all([
        getPurchases(tenantId),
        getPurchaseReturns(tenantId),
      ]);

      setPurchases(
        purchaseData.filter((purchase) => purchase.status === "completed"),
      );
      setReturns(returnData);
    } catch (err) {
      setError(
        logAndLocalizeError("PurchaseReturnsPage.load", err, lang, tx("errLoad")),
      );
    } finally {
      setLoading(false);
    }
  }, [tenantId, lang, tx]);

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

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!tenantId || !access?.userId) {
      setError(tx("errSignIn"));
      return;
    }

    if (!selectedPurchase || !selectedItem) {
      setError(tx("errSelectItem"));
      return;
    }

    const parsedQuantity = Number(quantity);

    if (
      !Number.isSafeInteger(parsedQuantity) ||
      parsedQuantity <= 0
    ) {
      setError(tx("errValidQty"));
      return;
    }

    if (!returnDate) {
      setError(tx("errSelectDate"));
      return;
    }

    setSaving(true);
    setError("");
    setSuccess("");

    try {
      const record = await createPurchaseReturn({
        tenantId,
        purchaseId: selectedPurchase.id,
        returnDate,
        items: [
          {
            purchaseItemId: selectedItem.id,
            quantity: parsedQuantity,
          },
        ],
        reason: reason.trim(),
        notes: notes.trim(),
        createdBy: access.userId,
      });

      setSuccess(
        tx("successSaved", {
          amount: formatMoney(record.totalReturnPaise, lang),
        }),
      );

      setPurchaseId("");
      setPurchaseItemId("");
      setQuantity("1");
      setReturnDate(today());
      setReason("");
      setNotes("");

      await loadData();
    } catch (err) {
      setError(
        logAndLocalizeError("PurchaseReturnsPage.save", err, lang, tx("errSave")),
      );
    } finally {
      setSaving(false);
    }
  }

  const hasActiveFilters = Boolean(
    search.trim() || statusFilter !== "all" || fromDate || toDate,
  );

  function clearFilters() {
    setSearch("");
    setStatusFilter("all");
    setFromDate("");
    setToDate("");
  }

  const filteredReturns = useMemo(() => {
    const query = search.trim().toLowerCase();

    return returns.filter((record) => {
      if (statusFilter !== "all" && record.status !== statusFilter) {
        return false;
      }
      if (fromDate && record.returnDate < fromDate) return false;
      if (toDate && record.returnDate > toDate) return false;
      if (!query) return true;

      return (
        record.invoiceNumber.toLowerCase().includes(query) ||
        record.supplierName.toLowerCase().includes(query) ||
        record.id.toLowerCase().includes(query)
      );
    });
  }, [returns, search, statusFilter, fromDate, toDate]);

  if (!tenantId) {
    return <div className="rl-page">{tx("noAccess")}</div>;
  }

  return (
    <div className="rl-page">
      <div className="rl-heading">
        <div>
          <span className="rl-eyebrow">{tx("eyebrow")}</span>
          <h1>{tx("title")}</h1>
          <p>{tx("subtitle")}</p>
        </div>

        <button
          className="rl-button rl-button-secondary"
          type="button"
          onClick={() => void loadData()}
          disabled={loading || saving}
        >
          <RefreshCw size={16} />
          {tx("refresh")}
        </button>
      </div>

      {error && (
        <div className="rl-alert rl-alert-error" role="alert">
          {error}
        </div>
      )}
      {success && (
        <div className="rl-alert rl-alert-success" role="status">
          {success}
        </div>
      )}

      <div className="rl-layout">
        {canManage && (
        <section className="rl-card">
          <div className="rl-card-heading">
            <div className="rl-icon-box">
              <RotateCcw size={19} />
            </div>

            <div>
              <h2>{tx("createTitle")}</h2>
              <p>{tx("createSub")}</p>
            </div>
          </div>

          <form className="rl-form" onSubmit={handleSubmit}>
            <label className="rl-field">
              <span>{tx("labelInvoice")}</span>

              <select
                required
                value={purchaseId}
                onChange={(event) => {
                  setPurchaseId(event.target.value);
                  setPurchaseItemId("");
                }}
              >
                <option value="">{tx("selectCompletedPurchase")}</option>

                {purchases.map((purchase) => (
                  <option key={purchase.id} value={purchase.id}>
                    {purchase.invoiceNumber} — {purchase.supplierName} —{" "}
                    {formatMoney(purchase.totalPaise, lang)}
                  </option>
                ))}
              </select>
            </label>

            <label className="rl-field">
              <span>{tx("labelItem")}</span>

              <select
                required
                value={purchaseItemId}
                disabled={!selectedPurchase}
                onChange={(event) => setPurchaseItemId(event.target.value)}
              >
                <option value="">{tx("selectItem")}</option>

                {selectedPurchase?.items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {tx("itemOptionMeta", {
                      name: item.medicineName,
                      batch: item.batchNumber,
                      qty: item.quantity,
                    })}
                  </option>
                ))}
              </select>
            </label>

            {selectedItem && (
              <div className="rl-info-panel">
                <span>{tx("originalQty")}</span>
                <strong>{selectedItem.quantity}</strong>

                <span>{tx("originalTotal")}</span>
                <strong>{formatMoney(selectedItem.lineTotalPaise, lang)}</strong>
              </div>
            )}

            <div className="rl-two-columns">
              <label className="rl-field">
                <span>{tx("labelReturnQty")}</span>

                <input
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={quantity}
                  onChange={(event) => setQuantity(event.target.value)}
                />
              </label>

              <label className="rl-field">
                <span>{tx("labelReturnDate")}</span>

                <input
                  type="date"
                  required
                  value={returnDate}
                  onChange={(event) => setReturnDate(event.target.value)}
                />
              </label>
            </div>

            <div className="rl-info-panel rl-info-note">
              {tx("infoNote")}
            </div>

            <label className="rl-field">
              <span>{tx("labelReason")}</span>

              <input
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder={tx("phReason")}
              />
            </label>

            <label className="rl-field">
              <span>{tx("labelNotes")}</span>

              <textarea
                rows={3}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder={tx("phNotes")}
              />
            </label>

            <button
              className="rl-button rl-button-primary rl-full-button"
              type="submit"
              disabled={saving || loading}
            >
              {saving ? tx("saving") : tx("saveReturn")}
            </button>
          </form>
        </section>
        )}

        <section className="rl-card">
          <div className="rl-card-heading rl-history-heading">
            <div>
              <h2>{tx("historyTitle")}</h2>
              <p>{tx("recordedCount", { count: returns.length })}</p>
            </div>

            <label className="rl-search">
              <Search size={16} />

              <input
                aria-label={tx("searchPlaceholder")}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={tx("searchPlaceholder")}
              />
            </label>
          </div>

          <div className="sms-filter-bar">
            <select
              aria-label={tx("filterAllStatuses")}
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as "all" | "completed" | "cancelled")
              }
            >
              <option value="all">{tx("filterAllStatuses")}</option>
              <option value="completed">{tx("statusCompleted")}</option>
              <option value="cancelled">{tx("statusCancelled")}</option>
            </select>

            <input
              type="date"
              aria-label={tx("filterFromDate")}
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
            <input
              type="date"
              aria-label={tx("filterToDate")}
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />

            {hasActiveFilters && (
              <button
                type="button"
                className="sms-filter-clear"
                onClick={clearFilters}
              >
                {tx("clearFilters")}
              </button>
            )}

            <span className="sms-filter-meta">
              {tx("filteredCount", {
                shown: filteredReturns.length,
                total: returns.length,
              })}
            </span>
          </div>

          {loading ? (
            <div className="rl-empty">{tx("loading")}</div>
          ) : filteredReturns.length === 0 ? (
            <div className="rl-empty">
              <p>{tx("empty")}</p>
              {hasActiveFilters && (
                <button
                  type="button"
                  className="sms-filter-clear"
                  onClick={clearFilters}
                >
                  {tx("clearFilters")}
                </button>
              )}
            </div>
          ) : (
            <div className="rl-table-wrap">
              <table className="rl-table">
                <thead>
                  <tr>
                    <th>{tx("colInvoice")}</th>
                    <th>{tx("colSupplier")}</th>
                    <th>{tx("colDate")}</th>
                    <th>{tx("colCreditAmount")}</th>
                    <th>{tx("colStatus")}</th>
                    {onIssueDebitNote && <th>{tx("colGstNote")}</th>}
                  </tr>
                </thead>

                <tbody>
                  {filteredReturns.map((record) => (
                    <tr key={record.id}>
                      <td>{record.invoiceNumber}</td>
                      <td>{record.supplierName}</td>
                      <td>{record.returnDate}</td>
                      <td>{formatMoney(record.totalReturnPaise, lang)}</td>
                      <td>
                        <span className="rl-status">
                          {record.status === "cancelled"
                            ? tx("statusCancelled")
                            : tx("statusCompleted")}
                        </span>
                      </td>
                      {onIssueDebitNote && (
                        <td>
                          {record.status === "completed" && (
                            <button
                              type="button"
                              className="rl-secondary-btn"
                              onClick={() => onIssueDebitNote(record)}
                            >
                              {tx("issueDebitNote")}
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
