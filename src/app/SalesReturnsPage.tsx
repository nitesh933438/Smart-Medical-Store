
import { useEffect, useMemo, useState } from "react";
import { RotateCcw, RefreshCw, Search } from "lucide-react";

import { useStoreAccess } from "./AccessGate";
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

import "./ReturnsLedgerPage.css";

function today(): string {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function formatMoney(paise: number): string {
  return new Intl.NumberFormat("en-IN", {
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

  async function loadData() {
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
        err instanceof Error
          ? err.message
          : "Could not load sales returns.",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, [tenantId]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!tenantId || !access?.userId) {
      setError("Store access is not available. Please sign in again.");
      return;
    }

    if (!selectedSale || !selectedItem) {
      setError("Please select a sale and its item.");
      return;
    }

    const parsedQuantity = Number(quantity);

    if (
      !Number.isSafeInteger(parsedQuantity) ||
      parsedQuantity <= 0
    ) {
      setError("Please enter a valid whole-number return quantity.");
      return;
    }

    if (!returnDate) {
      setError("Please select the return date.");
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
        `Return saved successfully. Amount: ${formatMoney(record.totalReturnPaise)}`,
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
        err instanceof Error
          ? err.message
          : "Could not save sales return.",
      );
    } finally {
      setSaving(false);
    }
  }

  const filteredReturns = returns.filter((record) => {
    const query = search.trim().toLowerCase();

    if (!query) return true;

    return (
      record.invoiceNumber.toLowerCase().includes(query) ||
      record.customerName.toLowerCase().includes(query) ||
      record.id.toLowerCase().includes(query)
    );
  });

  if (!tenantId) {
    return <div className="rl-page">Store access is not available.</div>;
  }

  return (
    <div className="rl-page">
      <div className="rl-heading">
        <div>
          <span className="rl-eyebrow">SALES MANAGEMENT</span>
          <h1>Sales Returns</h1>
          <p>Record returned medicines and track customer refunds or credits.</p>
        </div>

        <button
          className="rl-button rl-button-secondary"
          type="button"
          onClick={() => void loadData()}
          disabled={loading || saving}
        >
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>

      {error && <div className="rl-alert rl-alert-error">{error}</div>}
      {success && <div className="rl-alert rl-alert-success">{success}</div>}

      <div className="rl-layout">
        {canManage && (
        <section className="rl-card">
          <div className="rl-card-heading">
            <div className="rl-icon-box">
              <RotateCcw size={19} />
            </div>

            <div>
              <h2>Create sales return</h2>
              <p>Select the original invoice and returned item.</p>
            </div>
          </div>

          <form className="rl-form" onSubmit={handleSubmit}>
            <label className="rl-field">
              <span>Original sale invoice</span>

              <select
                required
                value={saleId}
                onChange={(event) => {
                  setSaleId(event.target.value);
                  setSaleItemId("");
                }}
              >
                <option value="">Select completed sale</option>

                {sales.map((sale) => (
                  <option key={sale.id} value={sale.id}>
                    {sale.invoiceNumber} — {sale.customerName} —{" "}
                    {formatMoney(sale.totalPaise)}
                  </option>
                ))}
              </select>
            </label>

            <label className="rl-field">
              <span>Medicine / sale item</span>

              <select
                required
                value={saleItemId}
                disabled={!selectedSale}
                onChange={(event) => setSaleItemId(event.target.value)}
              >
                <option value="">Select item</option>

                {selectedSale?.items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.medicineName} — Batch {item.batchNumber} — Sold{" "}
                    {item.quantity}
                  </option>
                ))}
              </select>
            </label>

            {selectedItem && (
              <div className="rl-info-panel">
                <span>Original sold quantity</span>
                <strong>{selectedItem.quantity}</strong>

                <span>Original item total</span>
                <strong>{formatMoney(selectedItem.lineTotalPaise)}</strong>
              </div>
            )}

            <div className="rl-two-columns">
              <label className="rl-field">
                <span>Return quantity</span>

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
                <span>Return date</span>

                <input
                  type="date"
                  required
                  value={returnDate}
                  onChange={(event) => setReturnDate(event.target.value)}
                />
              </label>
            </div>

            <label className="rl-field">
              <span>Refund / settlement method</span>

              <select
                required
                value={refundMethod}
                onChange={(event) =>
                  setRefundMethod(event.target.value as PaymentMethod)
                }
              >
                <option value="cash">Cash refund</option>
                <option value="upi">UPI refund</option>
                <option value="card">Card refund</option>
                <option value="bank_transfer">Bank transfer refund</option>
                <option value="other">Other refund</option>
                <option value="credit">Keep as customer credit</option>
              </select>
            </label>

            <label className="rl-check">
              <input
                type="checkbox"
                checked={restockable}
                onChange={(event) => setRestockable(event.target.checked)}
              />

              <span>Medicine is suitable to add back to stock</span>
            </label>

            <label className="rl-field">
              <span>Return reason</span>

              <input
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="Reason for return"
              />
            </label>

            <label className="rl-field">
              <span>Notes</span>

              <textarea
                rows={3}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Additional details (optional)"
              />
            </label>

            <button
              className="rl-button rl-button-primary rl-full-button"
              type="submit"
              disabled={saving || loading}
            >
              {saving ? "Saving return..." : "Save sales return"}
            </button>
          </form>
        </section>
        )}

        <section className="rl-card">
          <div className="rl-card-heading rl-history-heading">
            <div>
              <h2>Return history</h2>
              <p>{returns.length} recorded returns</p>
            </div>

            <label className="rl-search">
              <Search size={16} />

              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search invoice or customer"
              />
            </label>
          </div>

          {loading ? (
            <div className="rl-empty">Loading sales returns...</div>
          ) : filteredReturns.length === 0 ? (
            <div className="rl-empty">No sales returns found.</div>
          ) : (
            <div className="rl-table-wrap">
              <table className="rl-table">
                <thead>
                  <tr>
                    <th>Invoice</th>
                    <th>Customer</th>
                    <th>Date</th>
                    <th>Amount</th>
                    <th>Settlement</th>
                    <th>Status</th>
                    {onIssueCreditNote && <th>GST Note</th>}
                  </tr>
                </thead>

                <tbody>
                  {filteredReturns.map((record) => (
                    <tr key={record.id}>
                      <td>{record.invoiceNumber}</td>
                      <td>{record.customerName}</td>
                      <td>{record.returnDate}</td>
                      <td>{formatMoney(record.totalReturnPaise)}</td>
                      <td>
                        {record.refundMethod === "credit"
                          ? "Customer credit"
                          : record.refundMethod.toUpperCase()}
                      </td>
                      <td>
                        <span className="rl-status">{record.status}</span>
                      </td>
                      {onIssueCreditNote && (
                        <td>
                          {record.status === "completed" && (
                            <button
                              type="button"
                              className="rl-secondary-btn"
                              onClick={() => onIssueCreditNote(record)}
                            >
                              Issue Credit Note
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
