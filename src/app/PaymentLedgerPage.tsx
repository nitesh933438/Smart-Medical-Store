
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

import { useStoreAccess } from "./storeAccessContext";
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

import { formatIstDateKey, tryIstDateKeyToNoonMs } from "../utils/format";
import { useModuleT } from "../utils/useAppLang";
import { logAndLocalizeError } from "../utils/errorLocalization";
import { PAYMENT_LEDGER_DICT } from "../utils/i18nFinanceAdmin";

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

type PaymentLedgerTx = (key: keyof typeof PAYMENT_LEDGER_DICT) => string;

function getEntryLabel(entry: PaymentLedgerRecord, tx: PaymentLedgerTx): string {
  switch (entry.entryType) {
    case "customer_receipt":
      return tx("entryCustomerReceipt");
    case "supplier_payment":
      return tx("entrySupplierPayment");
    case "sales_return_credit":
      return tx("entrySalesReturnCredit");
    case "sales_return_refund":
      return tx("entrySalesReturnRefund");
    case "purchase_return_credit":
      return tx("entryPurchaseReturnCredit");
    case "customer_opening_balance":
      return tx("entryCustomerOpening");
    case "supplier_opening_balance":
      return tx("entrySupplierOpening");
    default:
      return entry.entryType;
  }
}

function getPaymentMethodLabel(method: PaymentMethod, tx: PaymentLedgerTx): string {
  switch (method) {
    case "cash":
      return tx("methodCash");
    case "upi":
      return tx("methodUpi");
    case "card":
      return tx("methodCard");
    case "bank_transfer":
      return tx("methodBankTransfer");
    case "credit":
      return tx("methodCredit");
    case "other":
      return tx("methodOther");
    default:
      return method;
  }
}

export default function PaymentLedgerPage() {
  const { lang, tx } = useModuleT(PAYMENT_LEDGER_DICT);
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
  const [partyFilter, setPartyFilter] = useState<"all" | "customer" | "supplier">("all");
  const [methodFilter, setMethodFilter] = useState<"all" | PaymentMethod>("all");
  const [entryTypeFilter, setEntryTypeFilter] = useState("all");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const parties = partyType === "customer" ? customers : suppliers;

  const entryTypeOptions = useMemo(
    () => Array.from(new Set(ledger.map((e) => e.entryType))).sort(),
    [ledger],
  );

  const hasActiveFilters = Boolean(
    search.trim() ||
      partyFilter !== "all" ||
      methodFilter !== "all" ||
      entryTypeFilter !== "all",
  );

  function clearFilters() {
    setSearch("");
    setPartyFilter("all");
    setMethodFilter("all");
    setEntryTypeFilter("all");
  }

  const filteredLedger = useMemo(() => {
    const query = search.trim().toLowerCase();

    return ledger.filter((entry) => {
      if (partyFilter !== "all" && entry.partyType !== partyFilter) {
        return false;
      }
      if (methodFilter !== "all" && entry.paymentMethod !== methodFilter) {
        return false;
      }
      if (entryTypeFilter !== "all" && entry.entryType !== entryTypeFilter) {
        return false;
      }
      if (!query) return true;

      return (
        entry.partyName.toLowerCase().includes(query) ||
        getEntryLabel(entry, tx).toLowerCase().includes(query) ||
        (entry.referenceNumber ?? "").toLowerCase().includes(query) ||
        entry.notes.toLowerCase().includes(query) ||
        getPaymentMethodLabel(entry.paymentMethod, tx)
          .toLowerCase()
          .includes(query) ||
        entry.transactionDate.includes(query)
      );
    });
  }, [ledger, search, partyFilter, methodFilter, entryTypeFilter, tx]);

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
        logAndLocalizeError("PaymentLedgerPage.load", err, lang, tx("errLoad")),
      );
    } finally {
      setLoading(false);
    }
  }, [tenantId, canViewSuppliers, lang, tx]);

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

  async function handleSubmit(
    event: React.FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (!tenantId || !access?.userId) {
      setError(tx("errSignIn"));
      return;
    }

    if (
      (partyType === "customer" && !canRecordCustomer) ||
      (partyType === "supplier" && !canRecordSupplier)
    ) {
      setError(tx("errPermission"));
      return;
    }

    if (!partyId) {
      setError(
        partyType === "customer"
          ? tx("errSelectCustomer")
          : tx("errSelectSupplier"),
      );
      return;
    }

    const normalizedAmount = amount.trim();

    if (!/^\d+(\.\d{1,2})?$/.test(normalizedAmount)) {
      setError(tx("errAmountFormat"));
      return;
    }

    const parsedAmount = Number(normalizedAmount);
    const amountPaise = Math.round(parsedAmount * 100);

    if (
      !Number.isFinite(parsedAmount) ||
      !Number.isSafeInteger(amountPaise) ||
      amountPaise <= 0
    ) {
      setError(tx("errAmountPositive"));
      return;
    }

    if (!transactionDate || tryIstDateKeyToNoonMs(transactionDate) === null) {
      setError(tx("errValidDate"));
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
        tx("successSaved", {
          amount: formatMoney(entry.amountPaise, lang),
          allocated: formatMoney(entry.allocatedPaise, lang),
          advance: formatMoney(entry.advancePaise, lang),
        }),
      );

      setPartyId("");
      setAmount("");
      setNotes("");
      setTransactionDate(today());
      setPaymentMethod("cash");

      await loadData();
    } catch (err) {
      setError(
        logAndLocalizeError("PaymentLedgerPage.save", err, lang, tx("errSave")),
      );
    } finally {
      setSaving(false);
    }
  }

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

      <div className="rl-stat-grid">
        <div className="rl-stat-card">
          <span className="rl-stat-icon rl-stat-green">
            <ArrowDownLeft size={19} />
          </span>
          <span className="rl-stat-label">{tx("statCustomerReceipts")}</span>
          <strong>
            {formatMoney(summary?.totalCustomerReceiptsPaise ?? 0, lang)}
          </strong>
        </div>

        {canViewSuppliers && (
          <div className="rl-stat-card">
            <span className="rl-stat-icon rl-stat-blue">
              <ArrowUpRight size={19} />
            </span>
            <span className="rl-stat-label">{tx("statSupplierPayments")}</span>
            <strong>
              {formatMoney(summary?.totalSupplierPaymentsPaise ?? 0, lang)}
            </strong>
          </div>
        )}

        <div className="rl-stat-card">
          <span className="rl-stat-icon rl-stat-purple">
            <Wallet size={19} />
          </span>
          <span className="rl-stat-label">{tx("statCustomerOutstanding")}</span>
          <strong>
            {formatMoney(summary?.customerOutstandingPaise ?? 0, lang)}
          </strong>
        </div>

        {canViewSuppliers && (
          <div className="rl-stat-card">
            <span className="rl-stat-icon rl-stat-orange">
              <Landmark size={19} />
            </span>
            <span className="rl-stat-label">{tx("statSupplierPayable")}</span>
            <strong>
              {formatMoney(summary?.supplierPayablePaise ?? 0, lang)}
            </strong>
          </div>
        )}

        <div className="rl-stat-card">
          <span className="rl-stat-icon rl-stat-purple">
            <BookOpen size={19} />
          </span>
          <span className="rl-stat-label">{tx("statCustomerAdvances")}</span>
          <strong>
            {formatMoney(summary?.totalCustomerAdvancePaise ?? 0, lang)}
          </strong>
        </div>

        {canViewSuppliers && (
          <div className="rl-stat-card">
            <span className="rl-stat-icon rl-stat-orange">
              <BookOpen size={19} />
            </span>
            <span className="rl-stat-label">{tx("statSupplierAdvances")}</span>
            <strong>
              {formatMoney(summary?.totalSupplierAdvancePaise ?? 0, lang)}
            </strong>
          </div>
        )}

        <div className="rl-stat-card">
          <span className="rl-stat-icon rl-stat-blue">
            <BookOpen size={19} />
          </span>
          <span className="rl-stat-label">{tx("statCustomerOpening")}</span>
          <strong>
            {formatMoney(summary?.customerOpeningBalancePaise ?? 0, lang)}
          </strong>
        </div>

        {canViewSuppliers && (
          <div className="rl-stat-card">
            <span className="rl-stat-icon rl-stat-orange">
              <BookOpen size={19} />
            </span>
            <span className="rl-stat-label">{tx("statSupplierOpening")}</span>
            <strong>
              {formatMoney(summary?.supplierOpeningBalancePaise ?? 0, lang)}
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
              <h2>{tx("recordTitle")}</h2>
              <p>{tx("recordSub")}</p>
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
                  {tx("entryCustomerReceipt")}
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
                  {tx("entrySupplierPayment")}
                </button>
              )}
            </div>

            <label className="rl-field">
              <span>
                {partyType === "customer" ? tx("labelCustomer") : tx("labelSupplier")}
              </span>

              <select
                required
                value={partyId}
                onChange={(event) => setPartyId(event.target.value)}
                disabled={loading || saving}
              >
                <option value="">
                  {partyType === "customer" ? tx("selectCustomer") : tx("selectSupplier")}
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
              <span>{tx("labelAmount")}</span>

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
                <span>{tx("labelMethod")}</span>

                <select
                  value={paymentMethod}
                  onChange={(event) =>
                    setPaymentMethod(
                      event.target.value as Exclude<PaymentMethod, "credit">,
                    )
                  }
                  disabled={saving}
                >
                  <option value="cash">{tx("methodCash")}</option>
                  <option value="upi">{tx("methodUpi")}</option>
                  <option value="card">{tx("methodCard")}</option>
                  <option value="bank_transfer">{tx("methodBankTransfer")}</option>
                  <option value="other">{tx("methodOther")}</option>
                </select>
              </label>

              <label className="rl-field">
                <span>{tx("labelDate")}</span>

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
              <span>{tx("labelNotes")}</span>

              <textarea
                rows={3}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder={tx("phNotes")}
                disabled={saving}
              />
            </label>

            <div className="rl-info-panel rl-info-note">
              {tx("infoNote")}
            </div>

            <button
              className="rl-button rl-button-primary rl-full-button"
              type="submit"
              disabled={saving || loading}
            >
              {saving ? tx("saving") : tx("savePayment")}
            </button>
          </form>
        </section>
        )}

        <section className="rl-card">
          <div className="rl-card-heading rl-history-heading">
            <div>
              <h2>{tx("historyTitle")}</h2>
              <p>{tx("entriesCount", { count: ledger.length })}</p>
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
            {canViewSuppliers && (
              <select
                aria-label={tx("filterAllParties")}
                value={partyFilter}
                onChange={(e) =>
                  setPartyFilter(e.target.value as "all" | "customer" | "supplier")
                }
              >
                <option value="all">{tx("filterAllParties")}</option>
                <option value="customer">{tx("filterCustomerOnly")}</option>
                <option value="supplier">{tx("filterSupplierOnly")}</option>
              </select>
            )}

            <select
              aria-label={tx("filterAllMethods")}
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value as "all" | PaymentMethod)}
            >
              <option value="all">{tx("filterAllMethods")}</option>
              <option value="cash">{tx("methodCash")}</option>
              <option value="upi">{tx("methodUpi")}</option>
              <option value="card">{tx("methodCard")}</option>
              <option value="bank_transfer">{tx("methodBankTransfer")}</option>
              <option value="credit">{tx("methodCredit")}</option>
              <option value="other">{tx("methodOther")}</option>
            </select>

            <select
              aria-label={tx("filterAllTypes")}
              value={entryTypeFilter}
              onChange={(e) => setEntryTypeFilter(e.target.value)}
            >
              <option value="all">{tx("filterAllTypes")}</option>
              {entryTypeOptions.map((type) => (
                <option key={type} value={type}>
                  {type.replaceAll("_", " ")}
                </option>
              ))}
            </select>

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
                shown: filteredLedger.length,
                total: ledger.length,
              })}
            </span>
          </div>

          {loading ? (
            <div className="rl-empty">{tx("loading")}</div>
          ) : filteredLedger.length === 0 ? (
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
                    <th>{tx("colDate")}</th>
                    <th>{tx("colParty")}</th>
                    <th>{tx("colType")}</th>
                    <th>{tx("colReference")}</th>
                    <th>{tx("colMethod")}</th>
                    <th>{tx("colAmount")}</th>
                    <th>{tx("colAllocated")}</th>
                    <th>{tx("colAdvance")}</th>
                  </tr>
                </thead>

                <tbody>
                  {filteredLedger.map((entry) => (
                    <tr key={entry.id}>
                      <td>{entry.transactionDate}</td>
                      <td>{entry.partyName}</td>
                      <td>{getEntryLabel(entry, tx)}</td>
                      <td>{entry.referenceNumber || "—"}</td>
                      <td>{getPaymentMethodLabel(entry.paymentMethod, tx)}</td>
                      <td>{formatMoney(entry.amountPaise, lang)}</td>
                      <td>{formatMoney(entry.allocatedPaise, lang)}</td>
                      <td>{formatMoney(entry.advancePaise, lang)}</td>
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
