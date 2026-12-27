
import { useEffect, useMemo, useState } from "react";
import { RefreshCw, RotateCcw, Search } from "lucide-react";

import { useStoreAccess } from "./AccessGate";
import { canManagePage } from "./permissions";
import { getPurchases } from "../database/local/purchaseService";
import {
  createPurchaseReturn,
  getPurchaseReturns,
} from "../database/local/purchaseReturnService";

import type { PurchaseRecord } from "../types/domain";
import type { PurchaseReturnRecord } from "../types/returnsTypes";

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

export default function PurchaseReturnsPage({
  onIssueDebitNote,
}: {
  onIssueDebitNote?: (record: PurchaseReturnRecord) => void;
} = {}) {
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

  async function loadData() {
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
        err instanceof Error
          ? err.message
          : "Could not load purchase returns.",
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

    if (!selectedPurchase || !selectedItem) {
      setError("Please select a purchase and its item.");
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
        `Purchase return saved. Supplier credit: ${formatMoney(record.totalReturnPaise)}. This is recorded as supplier credit, not as a cash refund.`,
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
        err instanceof Error
          ? err.message
          : "Could not save purchase return.",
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
      record.supplierName.toLowerCase().includes(query) ||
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
          <span className="rl-eyebrow">PURCHASE MANAGEMENT</span>
          <h1>Purchase Returns</h1>
          <p>Return stock to suppliers and maintain supplier credit records.</p>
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
              <h2>Create purchase return</h2>
              <p>Select the original supplier invoice and item.</p>
            </div>
          </div>

          <form className="rl-form" onSubmit={handleSubmit}>
            <label className="rl-field">
              <span>Original purchase invoice</span>

              <select
                required
                value={purchaseId}
                onChange={(event) => {
                  setPurchaseId(event.target.value);
                  setPurchaseItemId("");
                }}
              >
                <option value="">Select completed purchase</option>

                {purchases.map((purchase) => (
                  <option key={purchase.id} value={purchase.id}>
                    {purchase.invoiceNumber} — {purchase.supplierName} —{" "}
                    {formatMoney(purchase.totalPaise)}
                  </option>
                ))}
              </select>
            </label>

            <label className="rl-field">
              <span>Medicine / purchase item</span>

              <select
                required
                value={purchaseItemId}
                disabled={!selectedPurchase}
                onChange={(event) => setPurchaseItemId(event.target.value)}
              >
                <option value="">Select item</option>

                {selectedPurchase?.items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.medicineName} — Batch {item.batchNumber} — Purchased{" "}
                    {item.quantity}
                  </option>
                ))}
              </select>
            </label>

            {selectedItem && (
              <div className="rl-info-panel">
                <span>Original purchased quantity</span>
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

            <div className="rl-info-panel rl-info-note">
              The returned quantity will be deducted from the original batch.
              The return amount is recorded as supplier credit. No cash payment
              or refund is assumed.
            </div>

            <label className="rl-field">
              <span>Return reason</span>

              <input
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="Damaged, expired, wrong item..."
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
              {saving ? "Saving return..." : "Save purchase return"}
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
                placeholder="Search invoice or supplier"
              />
            </label>
          </div>

          {loading ? (
            <div className="rl-empty">Loading purchase returns...</div>
          ) : filteredReturns.length === 0 ? (
            <div className="rl-empty">No purchase returns found.</div>
          ) : (
            <div className="rl-table-wrap">
              <table className="rl-table">
                <thead>
                  <tr>
                    <th>Invoice</th>
                    <th>Supplier</th>
                    <th>Date</th>
                    <th>Credit amount</th>
                    <th>Status</th>
                    {onIssueDebitNote && <th>GST Note</th>}
                  </tr>
                </thead>

                <tbody>
                  {filteredReturns.map((record) => (
                    <tr key={record.id}>
                      <td>{record.invoiceNumber}</td>
                      <td>{record.supplierName}</td>
                      <td>{record.returnDate}</td>
                      <td>{formatMoney(record.totalReturnPaise)}</td>
                      <td>
                        <span className="rl-status">{record.status}</span>
                      </td>
                      {onIssueDebitNote && (
                        <td>
                          {record.status === "completed" && (
                            <button
                              type="button"
                              className="rl-secondary-btn"
                              onClick={() => onIssueDebitNote(record)}
                            >
                              Issue Debit Note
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
