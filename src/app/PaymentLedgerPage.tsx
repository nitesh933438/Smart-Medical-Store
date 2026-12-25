
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  BookOpen,
  RefreshCw,
  Search,
  Wallet,
  Landmark,
} from "lucide-react";

import { useStoreAccess } from "./AccessGate";
import {
  canRecordCustomerPayment,
  canRecordSupplierPayment,
  canViewSupplierLedger,
} from "./permissions";

import { getCustomers } from "../database/local/customerService";
import { getSuppliers } from "../database/local/supplierService";

import {
  getPaymentLedger,
  getPaymentLedgerSummary,
  receiveCustomerPayment,
  recordSupplierPayment,
} from "../database/local/paymentLedgerService";

import type {
  CustomerRecord,
  SupplierRecord,
  PaymentMethod,
} from "../types/domain";

import type {
  LedgerPartyType,
  LedgerSummary,
  PaymentLedgerRecord,
} from "../types/paymentLedgerTypes";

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

function getEntryLabel(entry: PaymentLedgerRecord): string {
  switch (entry.entryType) {
    case "customer_receipt":
      return "Customer receipt";
    case "supplier_payment":
      return "Supplier payment";
    case "sales_return_credit":
      return "Sales return credit";
    case "sales_return_refund":
      return "Sales return refund";
    case "purchase_return_credit":
      return "Purchase return credit";
    case "customer_opening_balance":
      return "Customer opening balance";
    case "supplier_opening_balance":
      return "Supplier opening balance";
    default:
      return entry.entryType;
  }
}

function getPaymentMethodLabel(method: PaymentMethod): string {
  switch (method) {
    case "cash":
      return "Cash";
    case "upi":
      return "UPI";
    case "card":
      return "Card";
    case "bank_transfer":
      return "Bank transfer";
    case "credit":
      return "Credit";
    case "other":
      return "Other";
    default:
      return method;
  }
}

export default function PaymentLedgerPage() {
  const { access } = useStoreAccess();
  const tenantId = access?.tenantId;
  const canViewSuppliers = canViewSupplierLedger(access.role);
  const canRecordCustomer = canRecordCustomerPayment(access.role);
  const canRecordSupplier = canRecordSupplierPayment(access.role);
  const canRecordAny = canRecordCustomer || canRecordSupplier;

  const [partyType, setPartyType] =
    useState<LedgerPartyType>("customer");

  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [ledger, setLedger] = useState<PaymentLedgerRecord[]>([]);
  const [summary, setSummary] = useState<LedgerSummary | null>(null);

  const [partyId, setPartyId] = useState("");
  const [amount, setAmount] = useState("");

  const [paymentMethod, setPaymentMethod] = useState<
    Exclude<PaymentMethod, "credit">
  >("cash");

  const [transactionDate, setTransactionDate] = useState(today());
  const [notes, setNotes] = useState("");
  const [search, setSearch] = useState("");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const parties = partyType === "customer" ? customers : suppliers;

  const filteredLedger = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) return ledger;

    return ledger.filter(
      (entry) =>
        entry.partyName.toLowerCase().includes(query) ||
        getEntryLabel(entry).toLowerCase().includes(query) ||
        (entry.referenceNumber ?? "").toLowerCase().includes(query) ||
        entry.notes.toLowerCase().includes(query) ||
        getPaymentMethodLabel(entry.paymentMethod)
          .toLowerCase()
          .includes(query) ||
        entry.transactionDate.includes(query),
    );
  }, [ledger, search]);

  const loadData = useCallback(async () => {
    if (!tenantId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");

    try {
      const [
        customerData,
        supplierData,
        ledgerData,
        summaryData,
      ] = await Promise.all([
        getCustomers(tenantId),
        canViewSuppliers ? getSuppliers(tenantId) : Promise.resolve([]),
        getPaymentLedger(tenantId),
        getPaymentLedgerSummary(tenantId),
      ]);

      setCustomers(customerData);
      setSuppliers(supplierData);
      setLedger(ledgerData);
      setSummary(summaryData);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not load payment ledger.",
      );
    } finally {
      setLoading(false);
    }
  }, [tenantId, canViewSuppliers]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleSubmit(
    event: React.FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (!tenantId || !access?.userId) {
      setError("Store access is not available. Please sign in again.");
      return;
    }

    if (
      (partyType === "customer" && !canRecordCustomer) ||
      (partyType === "supplier" && !canRecordSupplier)
    ) {
      setError("You do not have permission to record this payment.");
      return;
    }

    if (!partyId) {
      setError(
        partyType === "customer"
          ? "Please select a customer."
          : "Please select a supplier.",
      );
      return;
    }

    const normalizedAmount = amount.trim();

    if (!/^\d+(\.\d{1,2})?$/.test(normalizedAmount)) {
      setError("Enter a valid amount with up to 2 decimal places.");
      return;
    }

    const parsedAmount = Number(normalizedAmount);
    const amountPaise = Math.round(parsedAmount * 100);

    if (
      !Number.isFinite(parsedAmount) ||
      !Number.isSafeInteger(amountPaise) ||
      amountPaise <= 0
    ) {
      setError("Enter a valid payment amount greater than zero.");
      return;
    }

    if (!transactionDate || Number.isNaN(new Date(`${transactionDate}T00:00:00`).getTime())) {
      setError("Please select a valid payment date.");
      return;
    }

    setSaving(true);
    setError("");
    setSuccess("");

    try {
      let entry: PaymentLedgerRecord;

      if (partyType === "customer") {
        entry = await receiveCustomerPayment({
          tenantId,
          customerId: partyId,
          amountPaise,
          paymentMethod,
          transactionDate,
          notes: notes.trim(),
          createdBy: access.userId,
        });
      } else {
        entry = await recordSupplierPayment({
          tenantId,
          supplierId: partyId,
          amountPaise,
          paymentMethod,
          transactionDate,
          notes: notes.trim(),
          createdBy: access.userId,
        });
      }

      setSuccess(
        `Payment saved: ${formatMoney(entry.amountPaise)}. ` +
          `Allocated: ${formatMoney(entry.allocatedPaise)}. ` +
          `Advance: ${formatMoney(entry.advancePaise)}.`,
      );

      setPartyId("");
      setAmount("");
      setNotes("");
      setTransactionDate(today());
      setPaymentMethod("cash");

      await loadData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not save the payment.",
      );
    } finally {
      setSaving(false);
    }
  }

  if (!tenantId) {
    return <div className="rl-page">Store access is not available.</div>;
  }

  return (
    <div className="rl-page">
      <div className="rl-heading">
        <div>
          <span className="rl-eyebrow">ACCOUNTS MANAGEMENT</span>
          <h1>Payment Ledger</h1>
          <p>
            Track receipts, supplier payments, returns, opening balances
            and outstanding amounts.
          </p>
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

      <div className="rl-stat-grid">
        <div className="rl-stat-card">
          <span className="rl-stat-icon rl-stat-green">
            <ArrowDownLeft size={19} />
          </span>
          <span className="rl-stat-label">Customer receipts</span>
          <strong>
            {formatMoney(summary?.totalCustomerReceiptsPaise ?? 0)}
          </strong>
        </div>

        {canViewSuppliers && (
          <div className="rl-stat-card">
            <span className="rl-stat-icon rl-stat-blue">
              <ArrowUpRight size={19} />
            </span>
            <span className="rl-stat-label">Supplier payments</span>
            <strong>
              {formatMoney(summary?.totalSupplierPaymentsPaise ?? 0)}
            </strong>
          </div>
        )}

        <div className="rl-stat-card">
          <span className="rl-stat-icon rl-stat-purple">
            <Wallet size={19} />
          </span>
          <span className="rl-stat-label">Customer outstanding</span>
          <strong>
            {formatMoney(summary?.customerOutstandingPaise ?? 0)}
          </strong>
        </div>

        {canViewSuppliers && (
          <div className="rl-stat-card">
            <span className="rl-stat-icon rl-stat-orange">
              <Landmark size={19} />
            </span>
            <span className="rl-stat-label">Supplier payable</span>
            <strong>
              {formatMoney(summary?.supplierPayablePaise ?? 0)}
            </strong>
          </div>
        )}

        <div className="rl-stat-card">
          <span className="rl-stat-icon rl-stat-purple">
            <BookOpen size={19} />
          </span>
          <span className="rl-stat-label">Customer advances</span>
          <strong>
            {formatMoney(summary?.totalCustomerAdvancePaise ?? 0)}
          </strong>
        </div>

        {canViewSuppliers && (
          <div className="rl-stat-card">
            <span className="rl-stat-icon rl-stat-orange">
              <BookOpen size={19} />
            </span>
            <span className="rl-stat-label">Supplier advances</span>
            <strong>
              {formatMoney(summary?.totalSupplierAdvancePaise ?? 0)}
            </strong>
          </div>
        )}

        <div className="rl-stat-card">
          <span className="rl-stat-icon rl-stat-blue">
            <BookOpen size={19} />
          </span>
          <span className="rl-stat-label">Customer opening balance</span>
          <strong>
            {formatMoney(summary?.customerOpeningBalancePaise ?? 0)}
          </strong>
        </div>

        {canViewSuppliers && (
          <div className="rl-stat-card">
            <span className="rl-stat-icon rl-stat-orange">
              <BookOpen size={19} />
            </span>
            <span className="rl-stat-label">Supplier opening balance</span>
            <strong>
              {formatMoney(summary?.supplierOpeningBalancePaise ?? 0)}
            </strong>
          </div>
        )}
      </div>

      <div className="rl-layout">
        {canRecordAny && (
        <section className="rl-card">
          <div className="rl-card-heading">
            <div className="rl-icon-box">
              <BookOpen size={19} />
            </div>

            <div>
              <h2>Record payment</h2>
              <p>Record money received or paid.</p>
            </div>
          </div>

          <form className="rl-form" onSubmit={handleSubmit}>
            <div className="rl-toggle-group">
              {canRecordCustomer && (
                <button
                  type="button"
                  className={
                    partyType === "customer"
                      ? "rl-toggle active"
                      : "rl-toggle"
                  }
                  onClick={() => {
                    setPartyType("customer");
                    setPartyId("");
                    setError("");
                    setSuccess("");
                  }}
                  disabled={saving}
                >
                  Customer receipt
                </button>
              )}

              {canRecordSupplier && (
                <button
                  type="button"
                  className={
                    partyType === "supplier"
                      ? "rl-toggle active"
                      : "rl-toggle"
                  }
                  onClick={() => {
                    setPartyType("supplier");
                    setPartyId("");
                    setError("");
                    setSuccess("");
                  }}
                  disabled={saving}
                >
                  Supplier payment
                </button>
              )}
            </div>

            <label className="rl-field">
              <span>
                {partyType === "customer" ? "Customer" : "Supplier"}
              </span>

              <select
                required
                value={partyId}
                onChange={(event) => setPartyId(event.target.value)}
                disabled={loading || saving}
              >
                <option value="">
                  Select {partyType === "customer" ? "customer" : "supplier"}
                </option>

                {parties
                  .filter((party) => party.status === "active")
                  .map((party) => (
                    <option key={party.id} value={party.id}>
                      {party.name}
                    </option>
                  ))}
              </select>
            </label>

            <label className="rl-field">
              <span>Amount (₹)</span>

              <input
                type="number"
                min="0.01"
                step="0.01"
                required
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="0.00"
                disabled={saving}
              />
            </label>

            <div className="rl-two-columns">
              <label className="rl-field">
                <span>Payment method</span>

                <select
                  value={paymentMethod}
                  onChange={(event) =>
                    setPaymentMethod(
                      event.target.value as Exclude<PaymentMethod, "credit">,
                    )
                  }
                  disabled={saving}
                >
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="card">Card</option>
                  <option value="bank_transfer">Bank transfer</option>
                  <option value="other">Other</option>
                </select>
              </label>

              <label className="rl-field">
                <span>Payment date</span>

                <input
                  type="date"
                  required
                  value={transactionDate}
                  onChange={(event) =>
                    setTransactionDate(event.target.value)
                  }
                  disabled={saving}
                />
              </label>
            </div>

            <label className="rl-field">
              <span>Notes</span>

              <textarea
                rows={3}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Payment details (optional)"
                disabled={saving}
              />
            </label>

            <div className="rl-info-panel rl-info-note">
              Payment is first adjusted against the party's opening
              balance, then against the oldest outstanding invoices.
              Any remaining amount is recorded as an advance.
            </div>

            <button
              className="rl-button rl-button-primary rl-full-button"
              type="submit"
              disabled={saving || loading}
            >
              {saving ? "Saving payment..." : "Save payment"}
            </button>
          </form>
        </section>
        )}

        <section className="rl-card">
          <div className="rl-card-heading rl-history-heading">
            <div>
              <h2>Transaction history</h2>
              <p>{ledger.length} ledger entries</p>
            </div>

            <label className="rl-search">
              <Search size={16} />

              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search ledger"
              />
            </label>
          </div>

          {loading ? (
            <div className="rl-empty">Loading payment ledger...</div>
          ) : filteredLedger.length === 0 ? (
            <div className="rl-empty">No payment entries found.</div>
          ) : (
            <div className="rl-table-wrap">
              <table className="rl-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Party</th>
                    <th>Type</th>
                    <th>Reference</th>
                    <th>Method</th>
                    <th>Amount</th>
                    <th>Allocated</th>
                    <th>Advance</th>
                  </tr>
                </thead>

                <tbody>
                  {filteredLedger.map((entry) => (
                    <tr key={entry.id}>
                      <td>{entry.transactionDate}</td>
                      <td>{entry.partyName}</td>
                      <td>{getEntryLabel(entry)}</td>
                      <td>{entry.referenceNumber || "—"}</td>
                      <td>{getPaymentMethodLabel(entry.paymentMethod)}</td>
                      <td>{formatMoney(entry.amountPaise)}</td>
                      <td>{formatMoney(entry.allocatedPaise)}</td>
                      <td>{formatMoney(entry.advancePaise)}</td>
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
