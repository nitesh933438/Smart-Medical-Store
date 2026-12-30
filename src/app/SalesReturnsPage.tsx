
import { useCallback, useEffect, useMemo, useState } from "react";
import { RotateCcw, RefreshCw, Search } from "lucide-react";

import { useStoreAccess } from "./storeAccessContext";
import { canManagePage } from "./permissions";
import { getSales } from "../database/local/salesService";
import {
  createSalesReturn,
  getSalesReturns,
} from "../database/local/salesReturnService";

import type { SaleRecord, PaymentMethod } from "../types/domain";
import type {
  CreateSalesReturnItemInput,
  SalesReturnRecord,
} from "../types/returnsTypes";

import { formatIstDateKey } from "../utils/format";
import { useModuleT } from "../utils/useAppLang";
import { logAndLocalizeError } from "../utils/errorLocalization";
import { SALES_RETURNS_DICT } from "../utils/i18nOps";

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

export default function SalesReturnsPage({
  onIssueCreditNote,
}: {
  onIssueCreditNote?: (record: SalesReturnRecord) => void;
} = {}) {
  const { lang, tx } = useModuleT(SALES_RETURNS_DICT);
  const { access } = useStoreAccess();
  const tenantId = access?.tenantId;
  const canManage = canManagePage(access.role, "Sales Returns");

  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [returns, setReturns] = useState<SalesReturnRecord[]>([]);

  const [saleId, setSaleId] = useState("");
  const [saleItemId, setSaleItemId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [restockable, setRestockable] = useState(true);
  const [returnDate, setReturnDate] = useState(today());

  const [refundMethod, setRefundMethod] = useState<PaymentMethod>("cash");
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [search, setSearch] = useState("");
  const [refundFilter, setRefundFilter] = useState<"all" | PaymentMethod>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "completed" | "cancelled">("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const selectedSale = useMemo(
    () => sales.find((sale) => sale.id === saleId),
    [sales, saleId],
  );

  const selectedItem = useMemo(
    () => selectedSale?.items.find((item) => item.id === saleItemId),
    [selectedSale, saleItemId],
  );

  const loadData = useCallback(async () => {
    if (!tenantId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");

    try {
      const [salesData, returnData] = await Promise.all([
        getSales(tenantId),
        getSalesReturns(tenantId),
      ]);

      setSales(salesData.filter((sale) => sale.status === "completed"));
      setReturns(returnData);
    } catch (err) {
      setError(
        logAndLocalizeError("SalesReturnsPage.load", err, lang, tx("errLoad")),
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

    if (!selectedSale || !selectedItem) {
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

    const items: CreateSalesReturnItemInput[] = [
      {
        saleItemId: selectedItem.id,
        quantity: parsedQuantity,
        restockable,
      },
    ];

    setSaving(true);
    setError("");
    setSuccess("");

    try {
      const record = await createSalesReturn({
        tenantId,
        saleId: selectedSale.id,
        returnDate,
        items,
        refundMethod,
        reason: reason.trim(),
        notes: notes.trim(),
        createdBy: access.userId,
      });

      setSuccess(
        tx("successSaved", {
          amount: formatMoney(record.totalReturnPaise, lang),
        }),
      );

      setSaleId("");
      setSaleItemId("");
      setQuantity("1");
      setRestockable(true);
      setReturnDate(today());
      setRefundMethod("cash");
      setReason("");
      setNotes("");

      await loadData();
    } catch (err) {
      setError(
        logAndLocalizeError("SalesReturnsPage.save", err, lang, tx("errSave")),
      );
    } finally {
      setSaving(false);
    }
  }

  const hasActiveFilters = Boolean(
    search.trim() || refundFilter !== "all" || statusFilter !== "all" || fromDate || toDate,
  );

  function clearFilters() {
    setSearch("");
    setRefundFilter("all");
    setStatusFilter("all");
    setFromDate("");
    setToDate("");
  }

  const filteredReturns = useMemo(() => {
    const query = search.trim().toLowerCase();

    return returns.filter((record) => {
      if (refundFilter !== "all" && record.refundMethod !== refundFilter) {
        return false;
      }
      if (statusFilter !== "all" && record.status !== statusFilter) {
        return false;
      }
      if (fromDate && record.returnDate < fromDate) return false;
      if (toDate && record.returnDate > toDate) return false;
      if (!query) return true;

      return (
        record.invoiceNumber.toLowerCase().includes(query) ||
        record.customerName.toLowerCase().includes(query) ||
        record.id.toLowerCase().includes(query)
      );
    });
  }, [returns, search, refundFilter, statusFilter, fromDate, toDate]);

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
                value={saleId}
                onChange={(event) => {
                  setSaleId(event.target.value);
                  setSaleItemId("");
                }}
              >
                <option value="">{tx("selectCompletedSale")}</option>

                {sales.map((sale) => (
                  <option key={sale.id} value={sale.id}>
                    {sale.invoiceNumber} — {sale.customerName} —{" "}
                    {formatMoney(sale.totalPaise, lang)}
                  </option>
                ))}
              </select>
            </label>

            <label className="rl-field">
              <span>{tx("labelItem")}</span>

              <select
                required
                value={saleItemId}
                disabled={!selectedSale}
                onChange={(event) => setSaleItemId(event.target.value)}
              >
                <option value="">{tx("selectItem")}</option>

                {selectedSale?.items.map((item) => (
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

            <label className="rl-field">
              <span>{tx("labelRefundMethod")}</span>

              <select
                required
                value={refundMethod}
                onChange={(event) =>
                  setRefundMethod(event.target.value as PaymentMethod)
                }
              >
                <option value="cash">{tx("refundCash")}</option>
                <option value="upi">{tx("refundUpi")}</option>
                <option value="card">{tx("refundCard")}</option>
                <option value="bank_transfer">{tx("refundBank")}</option>
                <option value="other">{tx("refundOther")}</option>
                <option value="credit">{tx("refundCredit")}</option>
              </select>
            </label>

            <label className="rl-check">
              <input
                type="checkbox"
                checked={restockable}
                onChange={(event) => setRestockable(event.target.checked)}
              />

              <span>{tx("restockableCheck")}</span>
            </label>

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
              aria-label={tx("filterAllRefunds")}
              value={refundFilter}
              onChange={(e) => setRefundFilter(e.target.value as "all" | PaymentMethod)}
            >
              <option value="all">{tx("filterAllRefunds")}</option>
              <option value="cash">{tx("refundCash")}</option>
              <option value="upi">{tx("refundUpi")}</option>
              <option value="card">{tx("refundCard")}</option>
              <option value="bank_transfer">{tx("refundBank")}</option>
              <option value="credit">{tx("refundCredit")}</option>
              <option value="other">{tx("refundOther")}</option>
            </select>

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
                    <th>{tx("colCustomer")}</th>
                    <th>{tx("colDate")}</th>
                    <th>{tx("colAmount")}</th>
                    <th>{tx("colSettlement")}</th>
                    <th>{tx("colStatus")}</th>
                    {onIssueCreditNote && <th>{tx("colGstNote")}</th>}
                  </tr>
                </thead>

                <tbody>
                  {filteredReturns.map((record) => (
                    <tr key={record.id}>
                      <td>{record.invoiceNumber}</td>
                      <td>{record.customerName}</td>
                      <td>{record.returnDate}</td>
                      <td>{formatMoney(record.totalReturnPaise, lang)}</td>
                      <td>
                        {record.refundMethod === "credit"
                          ? tx("customerCreditLabel")
                          : record.refundMethod.toUpperCase()}
                      </td>
                      <td>
                        <span className="rl-status">
                          {record.status === "cancelled"
                            ? tx("statusCancelled")
                            : tx("statusCompleted")}
                        </span>
                      </td>
                      {onIssueCreditNote && (
                        <td>
                          {record.status === "completed" && (
                            <button
                              type="button"
                              className="rl-secondary-btn"
                              onClick={() => onIssueCreditNote(record)}
                            >
                              {tx("issueCreditNote")}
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
