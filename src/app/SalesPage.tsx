
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Plus,
  Search,
  ShoppingCart,
  Receipt,
  IndianRupee,
  X,
  Eye,
  Trash2,
} from "lucide-react";

import { useStoreAccess } from "./AccessGate";
import { canManagePage } from "./permissions";
import { getMedicines } from "../database/local/medicineService";
import { getCustomers } from "../database/local/customerService";
import {
  createSale,
  getSales,
} from "../database/local/salesService";
import { addAuditLog } from "../database/local/auditService";
import type {
  CustomerRecord,
  MedicineRecord,
  PaymentMethod,
  SaleRecord,
} from "../types/domain";

import { formatLocalDateKey } from "../utils/format";

import "./PurchasesPage.css";

interface DraftSaleItem {
  medicineId: string;
  quantity: string;
  unitPrice: string;
  discount: string;
  tax: string;
}

const emptyItem: DraftSaleItem = {
  medicineId: "",
  quantity: "1",
  unitPrice: "",
  discount: "0",
  tax: "0",
};

function toPaise(value: string): number {
  const amount = Number(value);

  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error("Enter a valid amount.");
  }

  return Math.round(amount * 100);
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

export default function SalesPage() {
  const { access } = useStoreAccess();

  const tenantId = access.tenantId;
  const userId = access.userId;
  const canManage = canManagePage(access.role, "New Sale");

  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [medicines, setMedicines] = useState<MedicineRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [selectedSale, setSelectedSale] = useState<SaleRecord | null>(null);
  const [notice, setNotice] = useState("");

  const [customerId, setCustomerId] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [saleDate, setSaleDate] = useState(() => formatLocalDateKey());
  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethod>("cash");
  const [paidAmount, setPaidAmount] = useState("0");
  const [notes, setNotes] = useState("");
  const [draftItems, setDraftItems] = useState<DraftSaleItem[]>([
    { ...emptyItem },
  ]);
  const [error, setError] = useState("");

  const activeCustomers = useMemo(
    () => customers.filter((customer) => customer.status === "active"),
    [customers],
  );

  const activeMedicines = useMemo(
    () => medicines.filter((medicine) => medicine.status !== "inactive"),
    [medicines],
  );

  const loadData = useCallback(async () => {
    if (!tenantId) {
      setSales([]);
      setMedicines([]);
      setCustomers([]);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);

      const [saleData, medicineData, customerData] = await Promise.all([
        getSales(tenantId),
        getMedicines(tenantId),
        getCustomers(tenantId),
      ]);

      setSales(saleData);
      setMedicines(medicineData);
      setCustomers(customerData);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load sales.",
      );
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredSales = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) return sales;

    return sales.filter(
      (sale) =>
        sale.invoiceNumber.toLowerCase().includes(query) ||
        sale.customerName.toLowerCase().includes(query) ||
        (sale.customerPhone ?? "").includes(query),
    );
  }, [sales, search]);

  const completedSales = sales.filter(
    (sale) => sale.status === "completed",
  );

  const totalSalesValue = completedSales.reduce(
    (sum, sale) => sum + sale.totalPaise,
    0,
  );

  const totalDue = completedSales.reduce(
    (sum, sale) => sum + sale.duePaise,
    0,
  );

  const estimatedTotal = useMemo(() => {
    return draftItems.reduce((sum, item) => {
      const quantity = Number(item.quantity) || 0;
      const price = Number(item.unitPrice) || 0;
      const discount = Number(item.discount) || 0;
      const tax = Number(item.tax) || 0;

      const lineTotal = Math.max(
        0,
        quantity * price - discount + tax,
      );

      return sum + lineTotal;
    }, 0);
  }, [draftItems]);

  const updateItem = (
    index: number,
    field: keyof DraftSaleItem,
    value: string,
  ) => {
    setDraftItems((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index
          ? { ...item, [field]: value }
          : item,
      ),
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
    setCustomerId("");
    setInvoiceNumber("");
    setSaleDate(formatLocalDateKey());
    setPaymentMethod("cash");
    setPaidAmount("0");
    setNotes("");
    setDraftItems([{ ...emptyItem }]);
    setError("");
  };

  const submitSale = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!tenantId || !userId) {
      setError("Store access is not available.");
      return;
    }

    const selectedCustomer = activeCustomers.find(
      (customer) => customer.id === customerId,
    );

    if (customerId && !selectedCustomer) {
      setError("Please select an active customer.");
      return;
    }

    try {
      setSaving(true);
      setError("");
      setNotice("");

      const items = draftItems.map((item) => {
        if (!item.medicineId) {
          throw new Error("Please select a medicine for every item.");
        }

        const quantity = Number(item.quantity);

        if (!Number.isSafeInteger(quantity) || quantity < 1) {
          throw new Error("Quantity must be a positive whole number.");
        }

        if (item.unitPrice.trim() === "") {
          throw new Error("Enter the selling price for every medicine.");
        }

        return {
          medicineId: item.medicineId,
          quantity,
          unitPricePaise: toPaise(item.unitPrice),
          discountPaise: toPaise(item.discount || "0"),
          taxPaise: toPaise(item.tax || "0"),
        };
      });

      const createdSale = await createSale({
        tenantId,
        invoiceNumber: invoiceNumber.trim(),
        customerId: selectedCustomer?.id,
        customerName: selectedCustomer?.name ?? "Walk-in Customer",
        customerPhone: selectedCustomer?.phone,
        saleDate: new Date(`${saleDate}T12:00:00`).getTime(),
        items,
        paymentMethod,
        paidPaise: toPaise(paidAmount || "0"),
        notes,
        createdBy: userId,
      });

      try {
        await addAuditLog({
          tenantId,
          entity: "sale",
          entityId: createdSale.id,
          action: "create",
          description: `Created sale invoice: ${createdSale.invoiceNumber}`,
          performedBy: userId,
          performedByName: userId,
          metadata: {
            invoiceNumber: createdSale.invoiceNumber,
            customerId: createdSale.customerId,
            customerName: createdSale.customerName,
            totalPaise: createdSale.totalPaise,
            paidPaise: createdSale.paidPaise,
            duePaise: createdSale.duePaise,
            paymentMethod: createdSale.paymentMethod,
            itemCount: createdSale.items.length,
            saleDate: createdSale.saleDate,
          },
        });

        setNotice("Sale completed and activity recorded.");
      } catch {
        setNotice(
          "Sale completed, but audit logging failed. Please review later.",
        );
      }

      setShowForm(false);
      resetForm();
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Sale could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="purchases-page">
      <div className="purchases-heading">
        <div>
          <span className="purchases-eyebrow">SALES MANAGEMENT</span>
          <h1>Sales & Billing</h1>
          <p>Create customer sales and manage your sales invoices.</p>
        </div>

        {canManage && (
          <button
            className="purchase-primary-btn"
            onClick={() => {
              resetForm();
              setNotice("");
              setShowForm(true);
            }}
          >
            <Plus size={18} />
            New Sale
          </button>
        )}
      </div>

      {notice && (
        <p className="purchase-notice">
          {notice}
          <button onClick={() => setNotice("")} aria-label="Dismiss notice">
            <X size={15} />
          </button>
        </p>
      )}

      <div className="purchase-stats">
        <article>
          <span><ShoppingCart size={19} /> Total Sales</span>
          <strong>{completedSales.length}</strong>
          <small>Completed invoices</small>
        </article>

        <article>
          <span><IndianRupee size={19} /> Sales Value</span>
          <strong>{formatMoney(totalSalesValue)}</strong>
          <small>Total completed sale value</small>
        </article>

        <article>
          <span><Receipt size={19} /> Outstanding Due</span>
          <strong>{formatMoney(totalDue)}</strong>
          <small>Pending customer payments</small>
        </article>
      </div>

      <div className="purchase-list-card">
        <div className="purchase-list-heading">
          <div>
            <h2>Sales History</h2>
            <p>All customer sale invoices for this store.</p>
          </div>

          <div className="purchase-search">
            <Search size={17} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search invoice or customer..."
            />
          </div>
        </div>

        {loading ? (
          <div className="purchase-empty">Loading sales...</div>
        ) : filteredSales.length === 0 ? (
          <div className="purchase-empty">
            <ShoppingCart size={32} />
            <strong>No sales found</strong>
            <span>Create your first customer sale invoice.</span>
          </div>
        ) : (
          <div className="purchase-table-wrap">
            <table className="purchase-table">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Customer</th>
                  <th>Date</th>
                  <th>Items</th>
                  <th>Total</th>
                  <th>Due</th>
                  <th>Payment</th>
                  <th>Action</th>
                </tr>
              </thead>

              <tbody>
                {filteredSales.map((sale) => (
                  <tr key={sale.id}>
                    <td><strong>{sale.invoiceNumber}</strong></td>
                    <td>{sale.customerName}</td>
                    <td>{formatDate(sale.saleDate)}</td>
                    <td>{sale.items.length}</td>
                    <td>{formatMoney(sale.totalPaise)}</td>
                    <td>
                      <span
                        className={
                          sale.duePaise > 0
                            ? "purchase-due"
                            : "purchase-paid"
                        }
                      >
                        {formatMoney(sale.duePaise)}
                      </span>
                    </td>
                    <td>{sale.paymentMethod.replace("_", " ")}</td>
                    <td>
                      <button
                        className="purchase-icon-btn"
                        title="View sale"
                        onClick={() => setSelectedSale(sale)}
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
          <div className="purchase-modal purchase-form-modal">
            <div className="purchase-modal-heading">
              <div>
                <h2>New Sale Invoice</h2>
                <p>Add medicines and customer payment details.</p>
              </div>

              <button
                className="purchase-icon-btn"
                type="button"
                onClick={() => setShowForm(false)}
                disabled={saving}
              >
                <X size={19} />
              </button>
            </div>

            <form onSubmit={submitSale}>
              <div className="purchase-form-grid">
                <label>
                  Customer
                  <select
                    value={customerId}
                    onChange={(event) => setCustomerId(event.target.value)}
                  >
                    <option value="">Walk-in Customer</option>
                    {activeCustomers.map((customer) => (
                      <option key={customer.id} value={customer.id}>
                        {customer.name} — {customer.phone}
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
                    placeholder="e.g. SALE-1001"
                  />
                </label>

                <label>
                  Sale Date *
                  <input
                    required
                    type="date"
                    value={saleDate}
                    onChange={(event) => setSaleDate(event.target.value)}
                  />
                </label>

                <label>
                  Payment Method *
                  <select
                    required
                    value={paymentMethod}
                    onChange={(event) =>
                      setPaymentMethod(event.target.value as PaymentMethod)
                    }
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="card">Card</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="credit">Credit</option>
                    <option value="other">Other</option>
                  </select>
                </label>

                <label>
                  Paid Amount (₹) *
                  <input
                    required
                    type="number"
                    min="0"
                    step="0.01"
                    value={paidAmount}
                    onChange={(event) =>
                      setPaidAmount(event.target.value)
                    }
                  />
                </label>
              </div>

              <div className="purchase-items-heading">
                <h3>Sale Items</h3>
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
                        <Trash2 size={15} /> Remove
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
                            {medicine.strength
                              ? ` - ${medicine.strength}`
                              : ""}
                          </option>
                        ))}
                      </select>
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
                      Selling Price (₹) *
                      <input
                        required
                        type="number"
                        min="0"
                        step="0.01"
                        value={item.unitPrice}
                        onChange={(event) =>
                          updateItem(index, "unitPrice", event.target.value)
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
                      Tax (₹)
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={item.tax}
                        onChange={(event) =>
                          updateItem(index, "tax", event.target.value)
                        }
                      />
                    </label>
                  </div>
                </div>
              ))}

              <div className="purchase-detail-total">
                <p>
                  Estimated Total
                  <strong>{formatMoney(Math.round(estimatedTotal * 100))}</strong>
                </p>
              </div>

              <label className="purchase-notes-field">
                Notes
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Optional sale notes"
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
                  disabled={saving || activeMedicines.length === 0}
                >
                  {saving ? "Saving..." : "Complete Sale"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {selectedSale && (
        <div className="purchase-modal-backdrop">
          <div className="purchase-modal">
            <div className="purchase-modal-heading">
              <div>
                <h2>Sale Details</h2>
                <p>Invoice: {selectedSale.invoiceNumber}</p>
              </div>

              <button
                className="purchase-icon-btn"
                onClick={() => setSelectedSale(null)}
              >
                <X size={19} />
              </button>
            </div>

            <div className="purchase-detail-meta">
              <p><strong>Customer:</strong> {selectedSale.customerName}</p>
              {selectedSale.customerPhone && (
                <p><strong>Phone:</strong> {selectedSale.customerPhone}</p>
              )}
              <p><strong>Date:</strong> {formatDate(selectedSale.saleDate)}</p>
              <p><strong>Status:</strong> {selectedSale.status}</p>
              <p>
                <strong>Payment:</strong>{" "}
                {selectedSale.paymentMethod.replace("_", " ")}
              </p>
            </div>

            <div className="purchase-detail-items">
              {selectedSale.items.map((item) => (
                <article key={item.id}>
                  <div>
                    <strong>{item.medicineName}</strong>
                    <small>
                      Batch {item.batchNumber} · Expiry{" "}
                      {item.expiryMonth}/{item.expiryYear}
                    </small>
                    <small>
                      {item.quantity} × {formatMoney(item.unitPricePaise)}
                    </small>
                  </div>
                  <strong>{formatMoney(item.lineTotalPaise)}</strong>
                </article>
              ))}
            </div>

            <div className="purchase-detail-total">
              <p>
                Subtotal
                <strong>{formatMoney(selectedSale.subtotalPaise)}</strong>
              </p>
              <p>
                Discount
                <strong>{formatMoney(selectedSale.discountPaise)}</strong>
              </p>
              <p>
                Tax
                <strong>{formatMoney(selectedSale.taxPaise)}</strong>
              </p>
              <p>
                Total
                <strong>{formatMoney(selectedSale.totalPaise)}</strong>
              </p>
              <p>
                Paid
                <strong>{formatMoney(selectedSale.paidPaise)}</strong>
              </p>
              <p>
                Due
                <strong>{formatMoney(selectedSale.duePaise)}</strong>
              </p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
