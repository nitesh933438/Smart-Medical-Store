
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

import { useStoreAccess } from "./AccessGate";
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
import type {
  MedicineRecord,
  PaymentMethod,
  PurchaseRecord,
  SupplierRecord,
} from "../types/domain";
import type { DrugLicenceRecord, GstSupplyType } from "../types/complianceTypes";

import { formatLocalDateKey } from "../utils/format";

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

function toPaise(value: string): number {
  const parsed = parseRupeesToPaise(value);
  if (parsed === null) {
    throw new Error("Enter a valid non-negative rupee amount (up to 2 decimals).");
  }
  return parsed;
}

function formatMoney(paise: number): string {
  return (paise / 100).toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  });
}

function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString("en-IN");
}

export default function PurchasesPage() {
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
  const [purchaseDate, setPurchaseDate] = useState(() => formatLocalDateKey());
  const [paidAmount, setPaidAmount] = useState("0");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [notes, setNotes] = useState("");
  const [draftItems, setDraftItems] = useState<DraftItem[]>([
    { ...emptyItem },
  ]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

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
              error: err instanceof Error ? err.message : "Could not load drug licences.",
            })),
          getStoreSettings(tenantId)
            .then((data) => ({ data, error: "" }))
            .catch((err) => ({
              data: null as StoreSettings | null,
              error: err instanceof Error ? err.message : "Could not load store settings.",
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
        err instanceof Error ? err.message : "Unable to load purchases.",
      );
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredPurchases = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) return purchases;

    return purchases.filter(
      (purchase) =>
        purchase.invoiceNumber.toLowerCase().includes(query) ||
        purchase.supplierName.toLowerCase().includes(query),
    );
  }, [purchases, search]);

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
    setPurchaseDate(formatLocalDateKey());
    setPaidAmount("0");
    setPaymentMethod("cash");
    setNotes("");
    setDraftItems([{ ...emptyItem }]);
    setError("");
  };

  const submitPurchase = async (
    event: FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();

    if (!tenantId || !userId) {
      setError("Store access is not available.");
      return;
    }

    const selectedSupplier = activeSuppliers.find(
      (supplier) => supplier.id === supplierId,
    );

    if (!selectedSupplier) {
      setError("Please select an active supplier.");
      return;
    }

    try {
      setSaving(true);
      setError("");
      setNotice("");

      const items: CreatePurchaseItemInput[] = draftItems.map(
        (item) => {
          if (
            !item.medicineId ||
            !item.batchNumber.trim() ||
            !item.expiryMonth ||
            !item.expiryYear
          ) {
            throw new Error(
              "Complete all medicine and batch details.",
            );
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
            purchasePricePaise: toPaise(item.purchasePrice),
            mrpPaise: toPaise(item.mrp),
            discountPaise: toPaise(item.discount || "0"),
            taxPaise: hasManualTax ? toPaise(item.tax) : undefined,
            manualTaxOverride: hasManualTax || undefined,
            gstRateBps,
            gstInclusive: item.gstInclusive,
            hsnCode: item.hsnCode.trim() || undefined,
          };
        },
      );

      const paidPaise = toPaise(paidAmount || "0");
      const createdPurchase = await createPurchase({
        tenantId,
        supplierId: selectedSupplier.id,
        invoiceNumber: invoiceNumber.trim(),
        purchaseDate: new Date(`${purchaseDate}T12:00:00`).getTime(),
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

        setNotice("Purchase saved and activity recorded successfully.");
      } catch {
        setNotice(
          "Purchase saved, but audit logging failed. Please review later.",
        );
      }

      setShowForm(false);
      resetForm();
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Purchase could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="purchases-page">
      <div className="purchases-heading">
        <div>
          <span className="purchases-eyebrow">INVENTORY MANAGEMENT</span>
          <h1>Purchases</h1>
          <p>Manage supplier invoices and incoming medicine stock.</p>
        </div>

        {canManage && (
          <button
            className="purchase-primary-btn"
            onClick={() => {
              resetForm();
              setShowForm(true);
            }}
          >
            <Plus size={18} />
            New Purchase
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
          <span><ShoppingBag size={19} /> Total Purchases</span>
          <strong>{purchases.length}</strong>
          <small>Recorded invoices</small>
        </article>

        <article>
          <span><IndianRupee size={19} /> Purchase Value</span>
          <strong>{formatMoney(totalPurchaseValue)}</strong>
          <small>Total invoice value</small>
        </article>

        <article>
          <span><Receipt size={19} /> Outstanding Due</span>
          <strong>{formatMoney(totalDue)}</strong>
          <small>Pending supplier payments</small>
        </article>
      </div>

      <div className="purchase-list-card">
        <div className="purchase-list-heading">
          <div>
            <h2>Purchase History</h2>
            <p>All purchase invoices for this store.</p>
          </div>

          <div className="purchase-search">
            <Search size={17} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search invoice or supplier..."
            />
          </div>
        </div>

        {loading ? (
          <div className="purchase-empty">Loading purchases...</div>
        ) : filteredPurchases.length === 0 ? (
          <div className="purchase-empty">
            <ShoppingBag size={32} />
            <strong>No purchases found</strong>
            <span>Create your first supplier purchase invoice.</span>
          </div>
        ) : (
          <div className="purchase-table-wrap">
            <table className="purchase-table">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Supplier</th>
                  <th>Date</th>
                  <th>Items</th>
                  <th>Total</th>
                  <th>Due</th>
                  <th>Action</th>
                </tr>
              </thead>

              <tbody>
                {filteredPurchases.map((purchase) => (
                  <tr key={purchase.id}>
                    <td><strong>{purchase.invoiceNumber}</strong></td>
                    <td>{purchase.supplierName}</td>
                    <td>{formatDate(purchase.purchaseDate)}</td>
                    <td>{purchase.items.length}</td>
                    <td>{formatMoney(purchase.totalPaise)}</td>
                    <td>
                      <span
                        className={
                          purchase.duePaise > 0
                            ? "purchase-due"
                            : "purchase-paid"
                        }
                      >
                        {formatMoney(purchase.duePaise)}
                      </span>
                    </td>
                    <td>
                      <button
                        className="purchase-icon-btn"
                        title="View purchase"
                        onClick={() => setSelectedPurchase(purchase)}
                      >
                        <Eye size={17} />
                      </button>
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
                <h2 id="purchase-form-modal-title">New Purchase Invoice</h2>
                <p>Enter supplier invoice and batch details.</p>
              </div>
              <button
                className="purchase-icon-btn"
                aria-label="Close new purchase invoice modal"
                onClick={() => setShowForm(false)}
                type="button"
              >
                <X size={19} />
              </button>
            </div>

            <form onSubmit={submitPurchase}>
              <div className="purchase-form-grid">
                <label>
                  Supplier *
                  <select
                    required
                    value={supplierId}
                    onChange={(event) => setSupplierId(event.target.value)}
                  >
                    <option value="">Select active supplier</option>
                    {activeSuppliers.map((supplier) => (
                      <option key={supplier.id} value={supplier.id}>
                        {supplier.name}
                        {supplier.companyName
                          ? ` — ${supplier.companyName}`
                          : ""}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Invoice Number *
                  <input
                    required
                    value={invoiceNumber}
                    onChange={(event) =>
                      setInvoiceNumber(event.target.value)
                    }
                    placeholder="e.g. INV-1001"
                  />
                </label>

                <label>
                  Purchase Date *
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
                  Supply Type
                  <select
                    value={supplyType}
                    onChange={(event) =>
                      setSupplyType(event.target.value as GstSupplyType)
                    }
                  >
                    <option value="intra_state">Intra-State (CGST + SGST)</option>
                    <option value="inter_state">Inter-State (IGST)</option>
                  </select>
                </label>

                <label>
                  Paid Amount (₹)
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
                  Payment Mode
                  <select
                    value={paymentMethod}
                    onChange={(event) =>
                      setPaymentMethod(event.target.value as PaymentMethod)
                    }
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="card">Card</option>
                    <option value="other">Other (Bank)</option>
                  </select>
                </label>
              </div>

              {activeSuppliers.length === 0 && (
                <p className="purchase-error">
                  No active suppliers found. Add or activate a supplier in
                  the Suppliers section before creating a purchase.
                </p>
              )}

              <div className="purchase-items-heading">
                <h3>Medicine Items</h3>
                <button
                  type="button"
                  className="purchase-secondary-btn"
                  onClick={addItem}
                >
                  <Plus size={16} /> Add Item
                </button>
              </div>

              {draftItems.map((item, index) => (
                <div className="purchase-draft-item" key={index}>
                  <div className="purchase-draft-title">
                    <strong>Item {index + 1}</strong>
                    {draftItems.length > 1 && (
                      <button
                        type="button"
                        className="purchase-remove-btn"
                        onClick={() => removeItem(index)}
                      >
                        <X size={15} /> Remove
                      </button>
                    )}
                  </div>

                  <div className="purchase-form-grid">
                    <label className="purchase-wide-field">
                      Medicine *
                      <select
                        required
                        value={item.medicineId}
                        onChange={(event) =>
                          updateItem(index, "medicineId", event.target.value)
                        }
                      >
                        <option value="">Select medicine</option>
                        {activeMedicines.map((medicine) => (
                          <option key={medicine.id} value={medicine.id}>
                            {medicine.name}
                            {medicine.strength ? ` - ${medicine.strength}` : ""}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label>
                      Batch Number *
                      <input
                        required
                        value={item.batchNumber}
                        onChange={(event) =>
                          updateItem(index, "batchNumber", event.target.value)
                        }
                        placeholder="Batch number"
                      />
                    </label>

                    <label>
                      Expiry Month *
                      <select
                        required
                        value={item.expiryMonth}
                        onChange={(event) =>
                          updateItem(index, "expiryMonth", event.target.value)
                        }
                      >
                        <option value="">Month</option>
                        {Array.from({ length: 12 }, (_, i) => (
                          <option key={i + 1} value={i + 1}>
                            {new Date(2000, i).toLocaleString("en-IN", {
                              month: "long",
                            })}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label>
                      Expiry Year *
                      <input
                        required
                        type="number"
                        min={new Date().getFullYear()}
                        value={item.expiryYear}
                        onChange={(event) =>
                          updateItem(index, "expiryYear", event.target.value)
                        }
                        placeholder="2027"
                      />
                    </label>

                    <label>
                      Quantity *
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
                      Purchase Price (₹) *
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
                      MRP (₹) *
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
                    </label>

                    <label>
                      Discount (₹)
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
                      Batch Barcode
                      <input
                        value={item.batchBarcode}
                        onChange={(event) =>
                          updateItem(index, "batchBarcode", event.target.value)
                        }
                        placeholder="Optional scan code"
                      />
                    </label>

                    <label>
                      HSN Code
                      <input
                        value={item.hsnCode}
                        onChange={(event) =>
                          updateItem(index, "hsnCode", event.target.value)
                        }
                        placeholder="e.g. 3004"
                        maxLength={8}
                      />
                    </label>

                    <label>
                      GST Rate
                      <select
                        value={item.gstRateBps}
                        onChange={(event) =>
                          updateItem(index, "gstRateBps", event.target.value)
                        }
                      >
                        <option value="">Manual / None</option>
                        {COMMON_GST_RATE_BPS.map((slab) => (
                          <option key={slab.bps} value={String(slab.bps)}>
                            {slab.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label>
                      Rate Basis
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
                        <option value="excl">GST-Exclusive (Rate + GST)</option>
                        <option value="incl">GST-Inclusive</option>
                      </select>
                    </label>

                    <label>
                      Tax Override (₹)
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={item.tax}
                        onChange={(event) =>
                          updateItem(index, "tax", event.target.value)
                        }
                        placeholder="Auto from GST %"
                      />
                    </label>
                  </div>
                </div>
              ))}

              <div className="purchase-detail-total">
                <p>
                  Taxable Value
                  <strong>{formatMoney(estimatedTotals.taxablePaise)}</strong>
                </p>
                <p>
                  GST ({supplyType === "inter_state" ? "IGST" : "CGST + SGST"})
                  <strong>{formatMoney(estimatedTotals.totalTaxPaise)}</strong>
                </p>
                <p>
                  Estimated Total (Exact)
                  <strong>{formatMoney(estimatedTotals.exactTotalPaise)}</strong>
                </p>
                <p>
                  Round Off (Sec. 170)
                  <strong>{formatMoney(estimatedTotals.roundOffPaise)}</strong>
                </p>
              </div>

              <label className="purchase-notes-field">
                Notes
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Optional purchase notes"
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
                  Cancel
                </button>
                <button
                  type="submit"
                  className="purchase-primary-btn"
                  disabled={saving || activeSuppliers.length === 0}
                >
                  {saving ? "Saving..." : "Save Purchase"}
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
                <h2 id="purchase-detail-modal-title">Purchase Details</h2>
                <p>Invoice: {selectedPurchase.invoiceNumber}</p>
              </div>
              <button
                className="purchase-icon-btn"
                type="button"
                aria-label="Close purchase details"
                onClick={() => setSelectedPurchase(null)}
              >
                <X size={19} />
              </button>
            </div>

            <div className="purchase-detail-meta">
              <p><strong>Supplier:</strong> {selectedPurchase.supplierName}</p>
              <p><strong>Date:</strong> {formatDate(selectedPurchase.purchaseDate)}</p>
              <p><strong>Status:</strong> {selectedPurchase.status}</p>
            </div>

            <div className="purchase-detail-items">
              {selectedPurchase.items.map((item) => (
                <article key={item.id}>
                  <div>
                    <strong>{item.medicineName}</strong>
                    <small>
                      Batch {item.batchNumber} · Expiry {item.expiryMonth}/{item.expiryYear}
                    </small>
                    <small>
                      {item.quantity} × {formatMoney(item.purchasePricePaise)}
                    </small>
                  </div>
                  <strong>{formatMoney(item.lineTotalPaise)}</strong>
                </article>
              ))}
            </div>

            <div className="purchase-detail-total">
              <p>Subtotal <strong>{formatMoney(selectedPurchase.subtotalPaise)}</strong></p>
              <p>Discount <strong>{formatMoney(selectedPurchase.discountPaise)}</strong></p>
              <p>Tax <strong>{formatMoney(selectedPurchase.taxPaise)}</strong></p>
              <p>Total (Exact) <strong>{formatMoney(selectedPurchase.totalPaise)}</strong></p>
              {selectedPurchase.roundOffPaise !== undefined && (
                <p>Round Off (Sec. 170) <strong>{formatMoney(selectedPurchase.roundOffPaise)}</strong></p>
              )}
              <p>Paid <strong>{formatMoney(selectedPurchase.paidPaise)}</strong></p>
              <p>Due <strong>{formatMoney(selectedPurchase.duePaise)}</strong></p>
            </div>

            <div className="purchase-form-actions">
              <button
                type="button"
                className="purchase-primary-btn"
                onClick={() => setPrintPurchase(selectedPurchase)}
              >
                <Printer size={16} /> GST Invoice / Print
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
          store={{
            storeName: storeSettings?.storeName || access.tenantName || "Smart Medical Store",
            gstin: storeSettings?.gstin || undefined,
            address: storeSettings?.address || undefined,
            phone: storeSettings?.phone || undefined,
            state: storeSettings?.state || undefined,
            drugLicenceNumbers: licences
              .filter((l) => {
                const eff = computeEffectiveLicenceStatus(l);
                return eff === "active" || eff === "expiring_soon";
              })
              .map((l) => l.licenceNumber),
          }}
          onClose={() => setPrintPurchase(null)}
        />
      )}
    </section>
  );
}
