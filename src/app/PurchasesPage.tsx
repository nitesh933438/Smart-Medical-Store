
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useAccessibleDialog } from "./useAccessibleDialog";
import {
  Plus,
  Search,
  ShoppingBag,
  Receipt,
  IndianRupee,
  X,
  Eye,
  Printer,
} from "lucide-react";

import { useStoreAccess } from "./storeAccessContext";
import { canManagePage } from "./permissions";
import { getMedicines } from "../database/local/medicineService";
import { getSuppliers } from "../database/local/supplierService";
import {
  computeEffectiveLicenceStatus,
  getDrugLicences,
} from "../database/local/drugLicenceService";
import {
  getStoreSettings,
  type StoreSettings,
} from "../database/cloud/storeSettings";
import { addAuditLog } from "../database/local/auditService";
import {
  createPurchase,
  getPurchases,
  type CreatePurchaseItemInput,
} from "../database/local/purchaseService";
import {
  calculateLineGst,
  calculateSection170RoundOff,
  COMMON_GST_RATE_BPS,
  parseRupeesToPaise,
} from "../utils/gst";
import GstInvoiceModal from "./GstInvoiceModal";
import { buildStoreHeaderInfo, readStoreBranding } from "../utils/storeBranding";
import type {
  MedicineRecord,
  PaymentMethod,
  PurchaseRecord,
  SupplierRecord,
} from "../types/domain";
import type { DrugLicenceRecord, GstSupplyType } from "../types/complianceTypes";

import {
  formatIstDateKey,
  getIstDayBoundsMs,
  istDateKeyToNoonMs,
} from "../utils/format";
import { useModuleT } from "../utils/useAppLang";
import { logAndLocalizeError } from "../utils/errorLocalization";
import { PURCHASES_DICT } from "../utils/i18nOps";

import "./PurchasesPage.css";

interface DraftItem {
  medicineId: string;
  batchNumber: string;
  batchBarcode: string;
  expiryMonth: string;
  expiryYear: string;
  quantity: string;
  purchasePrice: string;
  mrp: string;
  discount: string;
  tax: string; // blank = auto-calculate GST
  gstRateBps: string;
  gstInclusive: boolean;
  hsnCode: string;
}

const emptyItem: DraftItem = {
  medicineId: "",
  batchNumber: "",
  batchBarcode: "",
  expiryMonth: "",
  expiryYear: "",
  quantity: "1",
  purchasePrice: "",
  mrp: "",
  discount: "0",
  tax: "",
  gstRateBps: "",
  gstInclusive: false,
  hsnCode: "",
};

function toPaise(value: string, errMsg: string): number {
  const parsed = parseRupeesToPaise(value);
  if (parsed === null) {
    throw new Error(errMsg);
  }
  return parsed;
}

function formatMoney(paise: number, lang: "en" | "hi" = "en"): string {
  return (paise / 100).toLocaleString(lang === "hi" ? "hi-IN" : "en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  });
}

function formatDate(timestamp: number, lang: "en" | "hi" = "en"): string {
  return new Date(timestamp).toLocaleDateString(lang === "hi" ? "hi-IN" : "en-IN", {
    timeZone: "Asia/Kolkata",
  });
}

export default function PurchasesPage() {
  const { lang, tx } = useModuleT(PURCHASES_DICT);
  const { access } = useStoreAccess();

  const tenantId = access.tenantId;
  const userId = access.userId;
  const canManage = canManagePage(access.role, "Purchases");

  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [medicines, setMedicines] = useState<MedicineRecord[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [licences, setLicences] = useState<DrugLicenceRecord[]>([]);
  const [storeSettings, setStoreSettings] = useState<StoreSettings | null>(null);
  const [loadWarning, setLoadWarning] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [supplierFilter, setSupplierFilter] = useState("all");
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<
    "all" | "paid" | "partial" | "due"
  >("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [selectedPurchase, setSelectedPurchase] =
    useState<PurchaseRecord | null>(null);
  const [printPurchase, setPrintPurchase] = useState<PurchaseRecord | null>(null);
  const purchaseFormDialogRef = useAccessibleDialog<HTMLDivElement>({
    open: showForm,
    disabled: saving,
    onClose: () => {
      if (!saving) setShowForm(false);
    },
  });
  const purchaseDetailDialogRef = useAccessibleDialog<HTMLDivElement>({
    open: Boolean(selectedPurchase),
    onClose: () => setSelectedPurchase(null),
  });

  const [supplierId, setSupplierId] = useState("");
  const [supplyType, setSupplyType] = useState<GstSupplyType>("intra_state");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(() => formatIstDateKey());
  const [paidAmount, setPaidAmount] = useState("0");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [notes, setNotes] = useState("");
  const [draftItems, setDraftItems] = useState<DraftItem[]>([
    { ...emptyItem },
  ]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [medicinePickerQuery, setMedicinePickerQuery] = useState("");

  const activeSuppliers = useMemo(
    () => suppliers.filter((supplier) => supplier.status === "active"),
    [suppliers],
  );

  const activeMedicines = useMemo(
    () => medicines.filter((medicine) => medicine.status !== "inactive"),
    [medicines],
  );

  const medicineMap = useMemo(
    () => new Map(medicines.map((m) => [m.id, m])),
    [medicines],
  );

  const filteredPickerMedicines = useMemo(() => {
    const q = medicinePickerQuery.trim().toLowerCase();
    if (!q) return activeMedicines;
    return activeMedicines.filter((m) =>
      [m.name, m.genericName, m.manufacturer, m.barcode, m.sku, m.strength]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(q)),
    );
  }, [activeMedicines, medicinePickerQuery]);

  const selectedSupplierDuePaise = useMemo(() => {
    if (!supplierId) return 0;
    return purchases
      .filter((p) => p.supplierId === supplierId && p.status === "completed")
      .reduce((sum, p) => sum + p.duePaise, 0);
  }, [purchases, supplierId]);

  const duplicatePurchaseMatch = useMemo(() => {
    const invNorm = invoiceNumber.trim().toLowerCase();
    if (!supplierId || !invNorm) return null;
    return (
      purchases.find(
        (p) =>
          p.supplierId === supplierId &&
          p.invoiceNumber.trim().toLowerCase() === invNorm,
      ) ?? null
    );
  }, [purchases, supplierId, invoiceNumber]);

  const loadData = useCallback(async () => {
    if (!tenantId) {
      setPurchases([]);
      setMedicines([]);
      setSuppliers([]);
      setLicences([]);
      setStoreSettings(null);
      setLoadWarning("");
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setLoadWarning("");

      const [purchaseData, medicineData, supplierData, licRes, settingsRes] =
        await Promise.all([
          getPurchases(tenantId),
          getMedicines(tenantId),
          getSuppliers(tenantId),
          getDrugLicences(tenantId)
            .then((data) => ({ data, error: "" }))
            .catch((err) => ({
              data: [] as DrugLicenceRecord[],
              error: logAndLocalizeError("PurchasesPage.loadLicences", err, lang, tx("errLoadLicences")),
            })),
          getStoreSettings(tenantId)
            .then((data) => ({ data, error: "" }))
            .catch((err) => ({
              data: null as StoreSettings | null,
              error: logAndLocalizeError("PurchasesPage.loadSettings", err, lang, tx("errLoadSettings")),
            })),
        ]);

      setPurchases(purchaseData);
      setMedicines(medicineData);
      setSuppliers(supplierData);
      setLicences(licRes.data);
      setStoreSettings(settingsRes.data);
      const warnings = [licRes.error, settingsRes.error].filter(Boolean);
      if (warnings.length > 0) {
        setLoadWarning(warnings.join(" "));
      }
    } catch (err) {
      setError(
        logAndLocalizeError("PurchasesPage.loadPurchases", err, lang, tx("errLoadPurchases")),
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

  const hasActiveFilters = Boolean(
    search.trim() ||
      supplierFilter !== "all" ||
      paymentStatusFilter !== "all" ||
      fromDate ||
      toDate,
  );

  function clearFilters() {
    setSearch("");
    setSupplierFilter("all");
    setPaymentStatusFilter("all");
    setFromDate("");
    setToDate("");
  }

  const filteredPurchases = useMemo(() => {
    const query = search.trim().toLowerCase();

    return purchases.filter((purchase) => {
      if (supplierFilter !== "all" && purchase.supplierId !== supplierFilter) {
        return false;
      }
      if (paymentStatusFilter !== "all") {
        if (paymentStatusFilter === "paid" && purchase.duePaise > 0) {
          return false;
        }
        if (
          paymentStatusFilter === "partial" &&
          !(purchase.paidPaise > 0 && purchase.duePaise > 0)
        ) {
          return false;
        }
        if (paymentStatusFilter === "due" && purchase.duePaise <= 0) {
          return false;
        }
      }
      if (fromDate || toDate) {
        const key = formatIstDateKey(new Date(purchase.purchaseDate));
        if (fromDate && key < fromDate) return false;
        if (toDate && key > toDate) return false;
      }
      if (!query) return true;

      return (
        purchase.invoiceNumber.toLowerCase().includes(query) ||
        purchase.supplierName.toLowerCase().includes(query)
      );
    });
  }, [purchases, search, supplierFilter, paymentStatusFilter, fromDate, toDate]);

  const totalPurchaseValue = purchases.reduce(
    (sum, purchase) => sum + purchase.totalPaise,
    0,
  );

  const totalDue = purchases.reduce(
    (sum, purchase) => sum + purchase.duePaise,
    0,
  );

  const estimatedTotals = useMemo(() => {
    let taxablePaise = 0;
    let totalTaxPaise = 0;
    let exactTotalPaise = 0;

    for (const item of draftItems) {
      const quantity = Number(item.quantity);
      const pricePaise = parseRupeesToPaise(item.purchasePrice || "0");
      const discountPaise = parseRupeesToPaise(item.discount || "0");
      if (
        !Number.isSafeInteger(quantity) ||
        quantity <= 0 ||
        pricePaise === null ||
        discountPaise === null ||
        discountPaise > quantity * pricePaise
      ) {
        continue;
      }

      const med = medicineMap.get(item.medicineId);
      const rateBps =
        item.gstRateBps !== "" ? Number(item.gstRateBps) : med?.gstRateBps;
      const manualTax =
        item.tax.trim() !== "" ? parseRupeesToPaise(item.tax) : null;

      if (rateBps !== undefined && manualTax === null) {
        try {
          const calc = calculateLineGst({
            quantity,
            unitPricePaise: pricePaise,
            discountPaise,
            gstRateBps: rateBps,
            inclusive: item.gstInclusive,
            supplyType,
          });
          taxablePaise += calc.taxableValuePaise;
          totalTaxPaise += calc.totalTaxPaise;
          exactTotalPaise += calc.lineTotalPaise;
          continue;
        } catch {
          // ignore while editing
        }
      }

      const base = Math.max(0, quantity * pricePaise - discountPaise);
      const tx = manualTax ?? 0;
      taxablePaise += base;
      totalTaxPaise += tx;
      exactTotalPaise += base + tx;
    }

    const { roundOffPaise, roundedTotalPaise } =
      calculateSection170RoundOff(exactTotalPaise);
    return { taxablePaise, totalTaxPaise, exactTotalPaise, roundOffPaise, roundedTotalPaise };
  }, [draftItems, medicineMap, supplyType]);

  const updateItem = <K extends keyof DraftItem>(
    index: number,
    field: K,
    value: DraftItem[K],
  ) => {
    setDraftItems((current) =>
      current.map((item, itemIndex) => {
        if (itemIndex !== index) return item;
        const next: DraftItem = { ...item, [field]: value };
        if (field === "medicineId") {
          const med = medicineMap.get(String(value));
          next.gstRateBps =
            med?.gstRateBps !== undefined ? String(med.gstRateBps) : "";
          next.gstInclusive = Boolean(med?.gstInclusive ?? false);
          next.hsnCode = med?.hsnCode ?? "";
          next.tax = "";
        }
        return next;
      }),
    );
  };

  const addItem = () => {
    setDraftItems((current) => [...current, { ...emptyItem }]);
  };

  const removeItem = (index: number) => {
    setDraftItems((current) =>
      current.length <= 1
        ? current
        : current.filter((_, itemIndex) => itemIndex !== index),
    );
  };

  const resetForm = () => {
    setSupplierId("");
    setSupplyType("intra_state");
    setInvoiceNumber("");
    setPurchaseDate(formatIstDateKey());
    setPaidAmount("0");
    setPaymentMethod("cash");
    setNotes("");
    setDraftItems([{ ...emptyItem }]);
    setMedicinePickerQuery("");
    setError("");
  };

  const submitPurchase = async (
    event: FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();

    if (!tenantId || !userId) {
      setError(tx("errNoAccess"));
      return;
    }

    const selectedSupplier = activeSuppliers.find(
      (supplier) => supplier.id === supplierId,
    );

    if (!selectedSupplier) {
      setError(tx("errSelectSupplier"));
      return;
    }

    try {
      setSaving(true);
      setError("");
      setNotice("");

      const errAmt = tx("errAmount");
      const items: CreatePurchaseItemInput[] = draftItems.map(
        (item) => {
          if (
            !item.medicineId ||
            !item.batchNumber.trim() ||
            !item.expiryMonth ||
            !item.expiryYear
          ) {
            throw new Error(tx("errCompleteItem"));
          }

          const hasManualTax = item.tax.trim() !== "";
          const gstRateBps =
            item.gstRateBps === "" ? undefined : Number(item.gstRateBps);

          return {
            medicineId: item.medicineId,
            batchNumber: item.batchNumber.trim(),
            batchBarcode: item.batchBarcode.trim() || undefined,
            expiryMonth: Number(item.expiryMonth),
            expiryYear: Number(item.expiryYear),
            quantity: Number(item.quantity),
            purchasePricePaise: toPaise(item.purchasePrice, errAmt),
            mrpPaise: toPaise(item.mrp, errAmt),
            discountPaise: toPaise(item.discount || "0", errAmt),
            taxPaise: hasManualTax ? toPaise(item.tax, errAmt) : undefined,
            manualTaxOverride: hasManualTax || undefined,
            gstRateBps,
            gstInclusive: item.gstInclusive,
            hsnCode: item.hsnCode.trim() || undefined,
          };
        },
      );

      const paidPaise = toPaise(paidAmount || "0", errAmt);
      const createdPurchase = await createPurchase({
        tenantId,
        supplierId: selectedSupplier.id,
        invoiceNumber: invoiceNumber.trim(),
        purchaseDate: istDateKeyToNoonMs(purchaseDate),
        supplyType,
        items,
        paidPaise,
        paymentMethod: paidPaise > 0 ? paymentMethod : "credit",
        notes,
        createdBy: userId,
      });

      try {
        await addAuditLog({
          tenantId,
          entity: "purchase",
          entityId: createdPurchase.id,
          action: "create",
          description: `Created purchase invoice ${createdPurchase.invoiceNumber}`,
          performedBy: userId,
          performedByName: userId,
          metadata: {
            invoiceNumber: createdPurchase.invoiceNumber,
            supplierId: createdPurchase.supplierId,
            supplierName: createdPurchase.supplierName,
            totalPaise: createdPurchase.totalPaise,
            paidPaise: createdPurchase.paidPaise,
            duePaise: createdPurchase.duePaise,
            itemCount: createdPurchase.items.length,
            purchaseDate: createdPurchase.purchaseDate,
          },
        });

        setNotice(tx("noticeSaved"));
      } catch {
        setNotice(tx("noticeSavedNoAudit"));
      }

      setShowForm(false);
      resetForm();
      await loadData();
    } catch (err) {
      setError(
        logAndLocalizeError("PurchasesPage.save", err, lang, tx("errSave")),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="purchases-page">
      <div className="purchases-heading">
        <div>
          <span className="purchases-eyebrow">{tx("eyebrow")}</span>
          <h1>{tx("title")}</h1>
          <p>{tx("subtitle")}</p>
        </div>

        {canManage && (
          <button
            type="button"
            className="purchase-primary-btn"
            onClick={() => {
              resetForm();
              setShowForm(true);
            }}
          >
            <Plus size={18} />
            {tx("newPurchase")}
          </button>
        )}
      </div>

      {notice && (
        <div className="inventory-alert success">
          {notice}
          <button type="button" onClick={() => setNotice("")}>
            <X size={15} />
          </button>
        </div>
      )}

      <div className="purchase-stats">
        <article>
          <span><ShoppingBag size={19} /> {tx("totalPurchases")}</span>
          <strong>{purchases.length}</strong>
          <small>{tx("recordedInvoices")}</small>
        </article>

        <article>
          <span><IndianRupee size={19} /> {tx("purchaseValue")}</span>
          <strong>{formatMoney(totalPurchaseValue, lang)}</strong>
          <small>{tx("totalInvoiceValue")}</small>
        </article>

        <article>
          <span><Receipt size={19} /> {tx("outstandingDue")}</span>
          <strong>{formatMoney(totalDue, lang)}</strong>
          <small>{tx("pendingSupplierPayments")}</small>
        </article>
      </div>

      <div className="purchase-list-card">
        <div className="purchase-list-heading">
          <div>
            <h2>{tx("historyTitle")}</h2>
            <p>{tx("historySub")}</p>
          </div>

          <div className="purchase-search">
            <Search size={17} />
            <input
              aria-label={tx("searchPlaceholder")}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={tx("searchPlaceholder")}
            />
          </div>
        </div>

        <div className="sms-filter-bar" style={{ paddingLeft: 18, paddingRight: 18 }}>
          <select
            aria-label={tx("filterAllSuppliers")}
            value={supplierFilter}
            onChange={(e) => setSupplierFilter(e.target.value)}
          >
            <option value="all">{tx("filterAllSuppliers")}</option>
            {suppliers.map((sup) => (
              <option key={sup.id} value={sup.id}>
                {sup.name}
              </option>
            ))}
          </select>

          <select
            aria-label={tx("filterAllPayments")}
            value={paymentStatusFilter}
            onChange={(e) =>
              setPaymentStatusFilter(
                e.target.value as "all" | "paid" | "partial" | "due",
              )
            }
          >
            <option value="all">{tx("filterAllPayments")}</option>
            <option value="paid">{tx("filterPaid")}</option>
            <option value="partial">{tx("filterPartial")}</option>
            <option value="due">{tx("filterDue")}</option>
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
              shown: filteredPurchases.length,
              total: purchases.length,
            })}
          </span>
        </div>

        {loading ? (
          <div className="purchase-empty">{tx("loading")}</div>
        ) : filteredPurchases.length === 0 ? (
          <div className="purchase-empty">
            <ShoppingBag size={32} />
            <strong>{tx("noPurchases")}</strong>
            <span>{tx("createFirst")}</span>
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
          <div className="purchase-table-wrap">
            <table className="purchase-table">
              <thead>
                <tr>
                  <th>{tx("colInvoice")}</th>
                  <th>{tx("colSupplier")}</th>
                  <th>{tx("colDate")}</th>
                  <th>{tx("colItems")}</th>
                  <th>{tx("colTotal")}</th>
                  <th>{tx("colDue")}</th>
                  <th>{tx("colAction")}</th>
                </tr>
              </thead>

              <tbody>
                {filteredPurchases.map((purchase) => (
                  <tr key={purchase.id}>
                    <td><strong>{purchase.invoiceNumber}</strong></td>
                    <td>{purchase.supplierName}</td>
                    <td>{formatDate(purchase.purchaseDate, lang)}</td>
                    <td>{purchase.items.length}</td>
                    <td>{formatMoney(purchase.totalPaise, lang)}</td>
                    <td>
                      <span
                        className={
                          purchase.duePaise > 0
                            ? "purchase-due"
                            : "purchase-paid"
                        }
                      >
                        {formatMoney(purchase.duePaise, lang)}
                      </span>
                    </td>
                    <td>
                      <div className="sms-row-actions">
                        <button
                          type="button"
                          className="purchase-icon-btn"
                          title={tx("viewPurchase")}
                          aria-label={tx("viewPurchase")}
                          onClick={() => setSelectedPurchase(purchase)}
                        >
                          <Eye size={17} />
                        </button>
                        <button
                          type="button"
                          className="purchase-icon-btn"
                          title={tx("reprintInvoice")}
                          aria-label={tx("reprintInvoice")}
                          onClick={() => setPrintPurchase(purchase)}
                        >
                          <Printer size={17} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showForm && (
        <div className="purchase-modal-backdrop">
          <div
            ref={purchaseFormDialogRef}
            className="purchase-modal purchase-form-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="purchase-form-modal-title"
          >
            <div className="purchase-modal-heading">
              <div>
                <h2 id="purchase-form-modal-title">{tx("modalNewTitle")}</h2>
                <p>{tx("modalNewSub")}</p>
              </div>
              <button
                className="purchase-icon-btn"
                aria-label={tx("closeNewModal")}
                onClick={() => setShowForm(false)}
                type="button"
              >
                <X size={19} />
              </button>
            </div>

            <form onSubmit={submitPurchase}>
              <div className="purchase-form-grid">
                <label>
                  {tx("labelSupplier")}
                  <select
                    required
                    value={supplierId}
                    onChange={(event) => {
                      const nextSupplierId = event.target.value;
                      setSupplierId(nextSupplierId);
                      const supplier = activeSuppliers.find(
                        (s) => s.id === nextSupplierId,
                      );
                      if (supplier && storeSettings) {
                        const supGstPrefix = supplier.gstin
                          ?.trim()
                          .toUpperCase()
                          .slice(0, 2);
                        const storeGstPrefix = storeSettings.gstin
                          ?.trim()
                          .toUpperCase()
                          .slice(0, 2);
                        const hasGstCodes =
                          Boolean(supGstPrefix && /^\d{2}$/.test(supGstPrefix)) &&
                          Boolean(
                            storeGstPrefix && /^\d{2}$/.test(storeGstPrefix),
                          );
                        if (hasGstCodes) {
                          setSupplyType(
                            supGstPrefix === storeGstPrefix
                              ? "intra_state"
                              : "inter_state",
                          );
                        } else {
                          const supState = supplier.state?.trim().toLowerCase();
                          const storeState = storeSettings.state
                            ?.trim()
                            .toLowerCase();
                          if (supState && storeState) {
                            setSupplyType(
                              supState === storeState
                                ? "intra_state"
                                : "inter_state",
                            );
                          }
                        }
                      }
                    }}
                  >
                    <option value="">{tx("selectActiveSupplier")}</option>
                    {activeSuppliers.map((supplier) => (
                      <option key={supplier.id} value={supplier.id}>
                        {supplier.name}
                        {supplier.companyName
                          ? ` — ${supplier.companyName}`
                          : ""}
                      </option>
                    ))}
                  </select>
                  {supplierId && selectedSupplierDuePaise > 0 && (
                    <span className="sms-inline-hint tabular-nums">
                      {tx("supplierCurrentDue", {
                        amount: formatMoney(selectedSupplierDuePaise, lang),
                      })}
                    </span>
                  )}
                </label>

                <label>
                  {tx("labelInvoiceNumber")}
                  <input
                    required
                    value={invoiceNumber}
                    onChange={(event) =>
                      setInvoiceNumber(event.target.value)
                    }
                    placeholder={tx("phInvoiceNumber")}
                  />
                  {duplicatePurchaseMatch && (
                    <span className="sms-inline-warn" role="alert">
                      {tx("duplicateInvoiceWarn", {
                        invoice: duplicatePurchaseMatch.invoiceNumber,
                      })}
                    </span>
                  )}
                </label>

                <label>
                  {tx("labelPurchaseDate")}
                  <input
                    required
                    type="date"
                    value={purchaseDate}
                    onChange={(event) =>
                      setPurchaseDate(event.target.value)
                    }
                  />
                </label>

                <label>
                  {tx("labelSupplyType")}
                  <select
                    value={supplyType}
                    onChange={(event) =>
                      setSupplyType(event.target.value as GstSupplyType)
                    }
                  >
                    <option value="intra_state">{tx("intraState")}</option>
                    <option value="inter_state">{tx("interState")}</option>
                  </select>
                </label>

                <label>
                  <span className="sms-label-action">
                    <span>{tx("labelPaidAmount")}</span>
                    {estimatedTotals.roundedTotalPaise > 0 && (
                      <button
                        type="button"
                        className="sms-text-action-btn"
                        onClick={() =>
                          setPaidAmount(
                            (estimatedTotals.roundedTotalPaise / 100).toFixed(2),
                          )
                        }
                      >
                        {tx("markFullPaid")}
                      </button>
                    )}
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={paidAmount}
                    onChange={(event) =>
                      setPaidAmount(event.target.value)
                    }
                  />
                </label>

                <label>
                  {tx("labelPaymentMode")}
                  <select
                    value={paymentMethod}
                    onChange={(event) =>
                      setPaymentMethod(event.target.value as PaymentMethod)
                    }
                  >
                    <option value="cash">{tx("modeCash")}</option>
                    <option value="upi">{tx("modeUpi")}</option>
                    <option value="bank_transfer">{tx("modeBankTransfer")}</option>
                    <option value="card">{tx("modeCard")}</option>
                    <option value="other">{tx("modeOtherBank")}</option>
                  </select>
                </label>
              </div>

              {activeSuppliers.length === 0 && (
                <p className="purchase-error">{tx("noActiveSuppliers")}</p>
              )}

              <div className="purchase-items-heading">
                <h3>{tx("medicineItems")}</h3>
                <button
                  type="button"
                  className="purchase-secondary-btn"
                  onClick={addItem}
                >
                  <Plus size={16} /> {tx("addItem")}
                </button>
              </div>

              <div className="sms-filter-bar" style={{ marginBottom: 12 }}>
                <input
                  type="search"
                  aria-label={tx("quickSearchMedicine")}
                  placeholder={tx("quickSearchMedicine")}
                  value={medicinePickerQuery}
                  onChange={(e) => setMedicinePickerQuery(e.target.value)}
                  style={{ flex: 1, minWidth: 220 }}
                />
                {medicinePickerQuery.trim() && (
                  <button
                    type="button"
                    className="sms-filter-clear"
                    onClick={() => setMedicinePickerQuery("")}
                  >
                    {tx("clearFilters")}
                  </button>
                )}
              </div>

              {draftItems.map((item, index) => (
                <div className="purchase-draft-item" key={index}>
                  <div className="purchase-draft-title">
                    <strong>{tx("itemNumber", { num: index + 1 })}</strong>
                    {draftItems.length > 1 && (
                      <button
                        type="button"
                        className="purchase-remove-btn"
                        onClick={() => removeItem(index)}
                      >
                        <X size={15} /> {tx("remove")}
                      </button>
                    )}
                  </div>

                  <div className="purchase-form-grid">
                    <label className="purchase-wide-field">
                      {tx("labelMedicine")}
                      <select
                        required
                        value={item.medicineId}
                        onChange={(event) =>
                          updateItem(index, "medicineId", event.target.value)
                        }
                      >
                        <option value="">{tx("selectMedicine")}</option>
                        {activeMedicines
                          .filter(
                            (m) =>
                              m.id === item.medicineId ||
                              filteredPickerMedicines.some((f) => f.id === m.id),
                          )
                          .map((medicine) => (
                            <option key={medicine.id} value={medicine.id}>
                              {medicine.name}
                              {medicine.strength ? ` - ${medicine.strength}` : ""}
                              {medicine.genericName ? ` (${medicine.genericName})` : ""}
                            </option>
                          ))}
                      </select>
                    </label>

                    <label>
                      {tx("labelBatchNumber")}
                      <input
                        required
                        value={item.batchNumber}
                        onChange={(event) =>
                          updateItem(index, "batchNumber", event.target.value)
                        }
                        placeholder={tx("phBatchNumber")}
                      />
                    </label>

                    <label>
                      {tx("labelExpiryMonth")}
                      <select
                        required
                        value={item.expiryMonth}
                        onChange={(event) =>
                          updateItem(index, "expiryMonth", event.target.value)
                        }
                      >
                        <option value="">{tx("monthPlaceholder")}</option>
                        {Array.from({ length: 12 }, (_, i) => (
                          <option key={i + 1} value={i + 1}>
                            {new Date(2000, i).toLocaleString(lang === "hi" ? "hi-IN" : "en-IN", {
                              month: "long",
                            })}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label>
                      {tx("labelExpiryYear")}
                      <input
                        required
                        type="number"
                        min={getIstDayBoundsMs().year}
                        value={item.expiryYear}
                        onChange={(event) =>
                          updateItem(index, "expiryYear", event.target.value)
                        }
                        placeholder="2027"
                      />
                    </label>

                    <label>
                      {tx("labelQuantity")}
                      <input
                        required
                        type="number"
                        min="1"
                        step="1"
                        value={item.quantity}
                        onChange={(event) =>
                          updateItem(index, "quantity", event.target.value)
                        }
                      />
                    </label>

                    <label>
                      {tx("labelPurchasePrice")}
                      <input
                        required
                        type="number"
                        min="0"
                        step="0.01"
                        value={item.purchasePrice}
                        onChange={(event) =>
                          updateItem(index, "purchasePrice", event.target.value)
                        }
                      />
                    </label>

                    <label>
                      {tx("labelMrp")}
                      <input
                        required
                        type="number"
                        min="0"
                        step="0.01"
                        value={item.mrp}
                        onChange={(event) =>
                          updateItem(index, "mrp", event.target.value)
                        }
                      />
                      {(() => {
                        const costPaise = parseRupeesToPaise(item.purchasePrice || "");
                        const mrpPaise = parseRupeesToPaise(item.mrp || "");
                        if (
                          costPaise !== null &&
                          mrpPaise !== null &&
                          costPaise > 0 &&
                          mrpPaise > 0 &&
                          mrpPaise < costPaise
                        ) {
                          return (
                            <span className="sms-inline-warn" role="status">
                              {tx("mrpBelowCostWarn")}
                            </span>
                          );
                        }
                        return null;
                      })()}
                    </label>

                    <label>
                      {tx("labelDiscount")}
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={item.discount}
                        onChange={(event) =>
                          updateItem(index, "discount", event.target.value)
                        }
                      />
                    </label>

                    <label>
                      {tx("labelBatchBarcode")}
                      <input
                        value={item.batchBarcode}
                        onChange={(event) =>
                          updateItem(index, "batchBarcode", event.target.value)
                        }
                        placeholder={tx("phBarcode")}
                      />
                    </label>

                    <label>
                      {tx("labelHsnCode")}
                      <input
                        value={item.hsnCode}
                        onChange={(event) =>
                          updateItem(
                            index,
                            "hsnCode",
                            event.target.value.replace(/\D/g, "").slice(0, 8),
                          )
                        }
                        placeholder={tx("phHsnCode")}
                        maxLength={8}
                      />
                    </label>

                    <label>
                      {tx("labelGstRate")}
                      <select
                        value={item.gstRateBps}
                        onChange={(event) =>
                          updateItem(index, "gstRateBps", event.target.value)
                        }
                      >
                        <option value="">{tx("manualNone")}</option>
                        {COMMON_GST_RATE_BPS.map((slab) => (
                          <option key={slab.bps} value={String(slab.bps)}>
                            {slab.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label>
                      {tx("labelRateBasis")}
                      <select
                        value={item.gstInclusive ? "incl" : "excl"}
                        onChange={(event) =>
                          updateItem(
                            index,
                            "gstInclusive",
                            event.target.value === "incl",
                          )
                        }
                      >
                        <option value="excl">{tx("gstExclusive")}</option>
                        <option value="incl">{tx("gstInclusive")}</option>
                      </select>
                    </label>

                    <label>
                      {tx("labelTaxOverride")}
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={item.tax}
                        onChange={(event) =>
                          updateItem(index, "tax", event.target.value)
                        }
                        placeholder={tx("phTaxOverride")}
                      />
                    </label>
                  </div>
                </div>
              ))}

              <div className="purchase-detail-total">
                <p>
                  {tx("taxableValue")}
                  <strong>{formatMoney(estimatedTotals.taxablePaise, lang)}</strong>
                </p>
                <p>
                  GST ({supplyType === "inter_state" ? "IGST" : "CGST + SGST"})
                  <strong>{formatMoney(estimatedTotals.totalTaxPaise, lang)}</strong>
                </p>
                <p>
                  {tx("estimatedTotalExact")}
                  <strong>{formatMoney(estimatedTotals.exactTotalPaise, lang)}</strong>
                </p>
                <p>
                  {tx("roundOffSec170")}
                  <strong>{formatMoney(estimatedTotals.roundOffPaise, lang)}</strong>
                </p>
                <p>
                  {tx("roundedPayable")}
                  <strong>{formatMoney(estimatedTotals.roundedTotalPaise, lang)}</strong>
                </p>
              </div>

              <label className="purchase-notes-field">
                {tx("labelNotes")}
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder={tx("phNotes")}
                />
              </label>

              {error && <p className="purchase-error">{error}</p>}

              <div className="purchase-form-actions">
                <button
                  type="button"
                  className="purchase-secondary-btn"
                  onClick={() => setShowForm(false)}
                  disabled={saving}
                >
                  {tx("cancel")}
                </button>
                <button
                  type="submit"
                  className="purchase-primary-btn"
                  disabled={saving || activeSuppliers.length === 0}
                >
                  {saving ? tx("saving") : tx("savePurchase")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {selectedPurchase && (
        <div className="purchase-modal-backdrop">
          <div
            ref={purchaseDetailDialogRef}
            className="purchase-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="purchase-detail-modal-title"
          >
            <div className="purchase-modal-heading">
              <div>
                <h2 id="purchase-detail-modal-title">{tx("detailTitle")}</h2>
                <p>{tx("invoicePrefix", { num: selectedPurchase.invoiceNumber })}</p>
              </div>
              <button
                className="purchase-icon-btn"
                type="button"
                aria-label={tx("closeDetails")}
                onClick={() => setSelectedPurchase(null)}
              >
                <X size={19} />
              </button>
            </div>

            <div className="purchase-detail-meta">
              <p><strong>{tx("metaSupplier")}</strong> {selectedPurchase.supplierName}</p>
              <p><strong>{tx("metaDate")}</strong> {formatDate(selectedPurchase.purchaseDate, lang)}</p>
              <p>
                <strong>{tx("metaStatus")}</strong>{" "}
                {selectedPurchase.status === "cancelled" ? tx("statusCancelled") : tx("statusCompleted")}
              </p>
            </div>

            <div className="purchase-detail-items">
              {selectedPurchase.items.map((item) => (
                <article key={item.id}>
                  <div>
                    <strong>{item.medicineName}</strong>
                    <small>
                      {tx("batchExpiryMeta", {
                        batch: item.batchNumber,
                        month: item.expiryMonth,
                        year: item.expiryYear,
                      })}
                    </small>
                    <small>
                      {item.quantity} × {formatMoney(item.purchasePricePaise, lang)}
                    </small>
                  </div>
                  <strong>{formatMoney(item.lineTotalPaise, lang)}</strong>
                </article>
              ))}
            </div>

            <div className="purchase-detail-total">
              <p>{tx("subtotal")} <strong>{formatMoney(selectedPurchase.subtotalPaise, lang)}</strong></p>
              <p>{tx("discount")} <strong>{formatMoney(selectedPurchase.discountPaise, lang)}</strong></p>
              <p>{tx("tax")} <strong>{formatMoney(selectedPurchase.taxPaise, lang)}</strong></p>
              <p>{tx("totalExact")} <strong>{formatMoney(selectedPurchase.totalPaise, lang)}</strong></p>
              {selectedPurchase.roundOffPaise !== undefined && (
                <p>
                  {tx("roundOffSec170")}{" "}
                  <strong>
                    {formatMoney(
                      selectedPurchase.paidPaise + selectedPurchase.duePaise !== selectedPurchase.totalPaise
                        ? selectedPurchase.paidPaise + selectedPurchase.duePaise - selectedPurchase.totalPaise
                        : 0,
                      lang,
                    )}
                  </strong>
                </p>
              )}
              <p>{tx("paid")} <strong>{formatMoney(selectedPurchase.paidPaise, lang)}</strong></p>
              <p>{tx("due")} <strong>{formatMoney(selectedPurchase.duePaise, lang)}</strong></p>
            </div>

            <div className="purchase-form-actions">
              <button
                type="button"
                className="purchase-primary-btn"
                onClick={() => setPrintPurchase(selectedPurchase)}
              >
                <Printer size={16} /> {tx("printGstInvoice")}
              </button>
            </div>
          </div>
        </div>
      )}

      {loadWarning && (
        <p className="purchase-error" role="status">
          {loadWarning}
        </p>
      )}

      {printPurchase && (
        <GstInvoiceModal
          document={{ kind: "purchase", record: printPurchase }}
          store={buildStoreHeaderInfo({
            settings: storeSettings,
            branding: readStoreBranding(tenantId),
            fallbackStoreName: access.tenantName || "Smart Medical Store",
            drugLicenceNumbers: licences
              .filter((l) => {
                const eff = computeEffectiveLicenceStatus(l);
                return eff === "active" || eff === "expiring_soon";
              })
              .map((l) => l.licenceNumber),
          })}
          onClose={() => setPrintPurchase(null)}
        />
      )}
    </section>
  );
}
