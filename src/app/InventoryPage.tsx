
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useAccessibleDialog } from "./useAccessibleDialog";
import {
  AlertTriangle,
  CalendarClock,
  Package,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
  History,
  SlidersHorizontal,
} from "lucide-react";

import { useStoreAccess } from "./AccessGate";
import { canAccessPage, canDeleteStoreRecord, canManagePage } from "./permissions";
import { getMedicines } from "../database/local/medicineService";
import {
  addBatch,
  adjustBatchStock,
  deleteBatch,
  getBatches,
  getInventorySummary,
  getStockMovements,
  updateBatch,
  type CreateBatchInput,
} from "../database/local/inventoryService";
import {
  getStockValuationReport,
  type StockValuationReport,
} from "../database/local/financialReportsService";
import { addAuditLog } from "../database/local/auditService";
import type {
  BatchRecord,
  MedicineRecord,
  StockMovementRecord,
} from "../types/domain";
import "./InventoryPage.css";

const money = (paise: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(paise / 100);

const expiryLabel = (month: number, year: number) =>
  `${String(month).padStart(2, "0")}/${year}`;

const initialForm = {
  medicineId: "",
  batchNumber: "",
  expiryMonth: String(new Date().getMonth() + 1),
  expiryYear: String(new Date().getFullYear() + 1),
  mrp: "",
  purchasePrice: "",
  quantity: "",
};

const initialAdjustment = {
  quantityChange: "",
  note: "",
};

export default function InventoryPage() {
  const { access } = useStoreAccess();
  const tenantId = access.tenantId;
  const userId = access.userId;

  const canManage = canManagePage(access.role, "Inventory & Batches");
  const canDelete = canDeleteStoreRecord(access.role);
  const canViewValuation = canAccessPage(access.role, "Reports");

  const [batches, setBatches] = useState<BatchRecord[]>([]);
  const [medicines, setMedicines] = useState<MedicineRecord[]>([]);
  const [summary, setSummary] = useState({
    totalBatches: 0,
    totalUnits: 0,
    expiredBatches: 0,
    expiringSoon: 0,
    stockValuePaise: 0,
  });
  const [valuation, setValuation] = useState<StockValuationReport | null>(null);

  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<BatchRecord | null>(null);
  const [form, setForm] = useState(initialForm);

  const [adjusting, setAdjusting] = useState<BatchRecord | null>(null);
  const [adjustment, setAdjustment] = useState(initialAdjustment);
  const [confirmDeleteBatch, setConfirmDeleteBatch] = useState<BatchRecord | null>(null);

  const [showHistory, setShowHistory] = useState(false);
  const [movements, setMovements] = useState<StockMovementRecord[]>([]);
  const [historyBatch, setHistoryBatch] = useState<BatchRecord | null>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const formDialogRef = useAccessibleDialog<HTMLElement>({
    open: showForm,
    disabled: saving,
    onClose: () => setShowForm(false),
  });
  const adjustDialogRef = useAccessibleDialog<HTMLElement>({
    open: Boolean(adjusting),
    disabled: saving,
    onClose: () => setAdjusting(null),
  });
  const historyDialogRef = useAccessibleDialog<HTMLElement>({
    open: showHistory && Boolean(historyBatch),
    onClose: () => setShowHistory(false),
  });
  const deleteDialogRef = useAccessibleDialog<HTMLElement>({
    open: Boolean(confirmDeleteBatch),
    disabled: saving,
    onClose: () => setConfirmDeleteBatch(null),
  });

  async function loadData() {
    if (!tenantId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");

    try {
      const [batchData, medicineData, summaryData, valuationData] = await Promise.all([
        getBatches(tenantId),
        getMedicines(tenantId),
        getInventorySummary(tenantId),
        canViewValuation
          ? getStockValuationReport({ tenantId })
          : Promise.resolve(null),
      ]);

      setBatches(batchData);
      setMedicines(medicineData);
      setSummary(summaryData);
      setValuation(valuationData);
    } catch {
      setError("Unable to load inventory data.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, [tenantId]);

  const medicineMap = useMemo(
    () => new Map(medicines.map((medicine) => [medicine.id, medicine.name])),
    [medicines],
  );

  const filteredBatches = useMemo(() => {
    const term = search.trim().toLowerCase();

    return [...batches]
      .filter((batch) => {
        const medicineName = medicineMap.get(batch.medicineId) || "";

        return (
          !term ||
          medicineName.toLowerCase().includes(term) ||
          batch.batchNumber.toLowerCase().includes(term)
        );
      })
      .sort(
        (a, b) =>
          a.expiryYear - b.expiryYear ||
          a.expiryMonth - b.expiryMonth,
      );
  }, [batches, medicineMap, search]);

  async function recordAudit(
    entityId: string,
    action: "create" | "update" | "delete" | "status_change",
    description: string,
    metadata: Record<string, unknown>,
  ) {
    if (!tenantId) return;

    await addAuditLog({
      tenantId,
      entity: "batch",
      entityId,
      action,
      description,
      performedBy: userId,
      performedByName: userId,
      metadata,
    });
  }

  function openAddForm() {
    setEditing(null);
    setForm({
      ...initialForm,
      medicineId: medicines[0]?.id || "",
    });
    setError("");
    setShowForm(true);
  }

  function openEditForm(batch: BatchRecord) {
    setEditing(batch);

    setForm({
      medicineId: batch.medicineId,
      batchNumber: batch.batchNumber,
      expiryMonth: String(batch.expiryMonth),
      expiryYear: String(batch.expiryYear),
      mrp: String(batch.mrpPaise / 100),
      purchasePrice: String(batch.purchasePaise / 100),
      quantity: String(batch.quantity),
    });

    setError("");
    setShowForm(true);
  }

  function openAdjustment(batch: BatchRecord) {
    setAdjusting(batch);
    setAdjustment(initialAdjustment);
    setError("");
  }

  async function openHistory(batch: BatchRecord) {
    if (!tenantId) return;

    setHistoryBatch(batch);
    setError("");

    try {
      const data = await getStockMovements(tenantId, batch.id);
      setMovements(data);
      setShowHistory(true);
    } catch {
      setError("Unable to load stock movement history.");
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!tenantId || !canManage || !form.medicineId) {
      setError("Please select a medicine.");
      return;
    }

    const mrp = Number(form.mrp);
    const purchasePrice = Number(form.purchasePrice);
    const quantity = Number(form.quantity);

    if (
      !Number.isFinite(mrp) ||
      !Number.isFinite(purchasePrice) ||
      !Number.isInteger(quantity) ||
      mrp < 0 ||
      purchasePrice < 0 ||
      quantity < 0
    ) {
      setError("Please enter valid price and stock values.");
      return;
    }

    const input: CreateBatchInput = {
      tenantId,
      medicineId: form.medicineId,
      batchNumber: form.batchNumber.trim(),
      expiryMonth: Number(form.expiryMonth),
      expiryYear: Number(form.expiryYear),
      mrpPaise: Math.round(mrp * 100),
      purchasePaise: Math.round(purchasePrice * 100),
      quantity,
    };

    setSaving(true);
    setError("");
    setNotice("");

    try {
      if (editing) {
        const batchId = editing.id;
        const oldQuantity = editing.quantity;

        await updateBatch(
          tenantId,
          batchId,
          {
            batchNumber: input.batchNumber,
            expiryMonth: input.expiryMonth,
            expiryYear: input.expiryYear,
            mrpPaise: input.mrpPaise,
            purchasePaise: input.purchasePaise,
            quantity: input.quantity,
          },
          userId,
        );

        try {
          await recordAudit(
            batchId,
            "update",
            `Updated batch: ${input.batchNumber}`,
            {
              batchNumber: input.batchNumber,
              medicineId: input.medicineId,
              previousQuantity: oldQuantity,
              newQuantity: input.quantity,
              expiryMonth: input.expiryMonth,
              expiryYear: input.expiryYear,
              mrpPaise: input.mrpPaise,
              purchasePaise: input.purchasePaise,
            },
          );

          setNotice("Batch updated and activity recorded.");
        } catch {
          setNotice(
            "Batch updated, but audit logging failed. Please review later.",
          );
        }
      } else {
        const created = await addBatch(input, userId);

        try {
          await recordAudit(
            created.id,
            "create",
            `Added batch: ${created.batchNumber}`,
            {
              batchNumber: created.batchNumber,
              medicineId: created.medicineId,
              quantity: created.quantity,
              expiryMonth: created.expiryMonth,
              expiryYear: created.expiryYear,
            },
          );

          setNotice("New batch added and activity recorded.");
        } catch {
          setNotice(
            "Batch added, but audit logging failed. Please review later.",
          );
        }
      }

      setShowForm(false);
      setEditing(null);
      setForm(initialForm);
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to save batch.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleAdjustment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!tenantId || !adjusting || !canManage) return;

    const quantityChange = Number(adjustment.quantityChange);

    if (!Number.isInteger(quantityChange) || quantityChange === 0) {
      setError("Enter a valid positive or negative quantity.");
      return;
    }

    if (!adjustment.note.trim()) {
      setError("Please enter the reason for this adjustment.");
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");

    try {
      await adjustBatchStock(
        tenantId,
        adjusting.id,
        quantityChange,
        adjustment.note,
        userId,
      );

      try {
        await recordAudit(
          adjusting.id,
          "status_change",
          `Stock adjusted for batch ${adjusting.batchNumber}`,
          {
            batchNumber: adjusting.batchNumber,
            quantityChange,
            previousQuantity: adjusting.quantity,
            newQuantity: adjusting.quantity + quantityChange,
            reason: adjustment.note.trim(),
          },
        );

        setNotice("Stock adjusted and audit activity recorded.");
      } catch {
        setNotice(
          "Stock adjusted, but audit logging failed. Please review later.",
        );
      }

      setAdjusting(null);
      setAdjustment(initialAdjustment);
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to adjust stock.",
      );
    } finally {
      setSaving(false);
    }
  }

  function handleDelete(batch: BatchRecord) {
    if (!tenantId || !canDelete) return;
    setError("");
    setConfirmDeleteBatch(batch);
  }

  async function confirmDeleteSelectedBatch() {
    if (!tenantId || !canDelete || !confirmDeleteBatch) return;
    const batch = confirmDeleteBatch;

    setSaving(true);
    setError("");
    setNotice("");

    try {
      await deleteBatch(tenantId, batch.id);

      try {
        await recordAudit(
          batch.id,
          "delete",
          `Deleted batch: ${batch.batchNumber}`,
          {
            batchNumber: batch.batchNumber,
            medicineId: batch.medicineId,
            previousQuantity: batch.quantity,
          },
        );

        setNotice("Batch deleted and activity recorded.");
      } catch {
        setNotice(
          "Batch deleted, but audit logging failed. Please review later.",
        );
      }

      setConfirmDeleteBatch(null);
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to delete batch.",
      );
    } finally {
      setSaving(false);
    }
  }

  function isExpired(batch: BatchRecord) {
    const now = new Date();

    return (
      batch.expiryYear < now.getFullYear() ||
      (batch.expiryYear === now.getFullYear() &&
        batch.expiryMonth < now.getMonth() + 1)
    );
  }

  function isExpiringSoon(batch: BatchRecord) {
    if (isExpired(batch)) return false;

    const now = new Date();
    const expiry = batch.expiryYear * 12 + batch.expiryMonth;
    const current = now.getFullYear() * 12 + now.getMonth() + 1;

    return expiry <= current + 3;
  }

  return (
    <div className="inventory-page">
      <section className="inventory-heading">
        <div>
          <span className="inventory-eyebrow">STOCK MANAGEMENT</span>
          <h1>Inventory & Batches</h1>
          <p>Manage medicine batches, expiry dates and available stock.</p>
        </div>

        <div className="inventory-heading-actions">
          <button
            type="button"
            className="inventory-secondary-btn"
            onClick={() => void loadData()}
          >
            <RefreshCw size={16} />
            Refresh
          </button>

          {canManage && (
            <button
              type="button"
              className="primary-btn"
              onClick={openAddForm}
              disabled={medicines.length === 0}
            >
              <Plus size={17} />
              Add batch
            </button>
          )}
        </div>
      </section>

      {error && (
        <div className="inventory-alert error">
          <AlertTriangle size={17} />
          {error}
          <button type="button" onClick={() => setError("")}>
            <X size={15} />
          </button>
        </div>
      )}

      {notice && (
        <div className="inventory-alert success">
          {notice}
          <button type="button" onClick={() => setNotice("")}>
            <X size={15} />
          </button>
        </div>
      )}

      <section className="inventory-stats">
        <article>
          <div className="inventory-stat-icon blue"><Package /></div>
          <span>Total batches</span>
          <strong>{summary.totalBatches}</strong>
          <small>Registered batches</small>
        </article>

        <article>
          <div className="inventory-stat-icon teal"><Package /></div>
          <span>Available units</span>
          <strong>{summary.totalUnits}</strong>
          <small>Units across active stock</small>
        </article>

        <article>
          <div className="inventory-stat-icon amber"><CalendarClock /></div>
          <span>Expiring soon</span>
          <strong>{summary.expiringSoon}</strong>
          <small>Within next 3 months</small>
        </article>

        <article>
          <div className="inventory-stat-icon red"><AlertTriangle /></div>
          <span>Expired batches</span>
          <strong>{summary.expiredBatches}</strong>
          <small>Require attention</small>
        </article>
      </section>

      <section className="inventory-panel">
        <div className="inventory-panel-heading">
          <div>
            <h2>Batch register</h2>
            <p>Medicine-wise batch and stock information</p>
          </div>

          <div className="inventory-search">
            <Search size={17} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search medicine or batch..."
            />
          </div>
        </div>

        {loading ? (
          <div className="inventory-empty">Loading inventory...</div>
        ) : filteredBatches.length === 0 ? (
          <div className="inventory-empty">
            <Package size={27} />
            <b>No batches found</b>
            <p>
              {medicines.length === 0
                ? "Add medicines first, then register their batches."
                : "Add a batch or change your search."}
            </p>
          </div>
        ) : (
          <div className="inventory-table-wrap">
            <table className="inventory-table">
              <thead>
                <tr>
                  <th>Medicine</th>
                  <th>Batch number</th>
                  <th>Expiry</th>
                  <th>Purchase price</th>
                  <th>MRP</th>
                  <th>Stock</th>
                  <th>Status</th>
                  {canManage && <th>Actions</th>}
                </tr>
              </thead>

              <tbody>
                {filteredBatches.map((batch) => {
                  const expired = isExpired(batch);
                  const soon = isExpiringSoon(batch);

                  return (
                    <tr key={batch.id}>
                      <td>
                        <b>{medicineMap.get(batch.medicineId) || "Unknown medicine"}</b>
                      </td>
                      <td>{batch.batchNumber}</td>
                      <td>{expiryLabel(batch.expiryMonth, batch.expiryYear)}</td>
                      <td>{money(batch.purchasePaise)}</td>
                      <td>{money(batch.mrpPaise)}</td>
                      <td><b>{batch.quantity}</b></td>
                      <td>
                        <span
                          className={`inventory-badge ${
                            expired ? "expired" : soon ? "soon" : batch.quantity === 0 ? "empty" : "active"
                          }`}
                        >
                          {expired
                            ? "Expired"
                            : soon
                              ? "Expiring soon"
                              : batch.quantity === 0
                                ? "Out of stock"
                                : "Available"}
                        </span>
                      </td>

                      {canManage && (
                        <td>
                          <div className="inventory-row-actions">
                            <button
                              type="button"
                              onClick={() => openEditForm(batch)}
                            >
                              Edit
                            </button>

                            <button
                              type="button"
                              onClick={() => openAdjustment(batch)}
                              title="Adjust stock"
                              aria-label={`Adjust stock for ${batch.batchNumber}`}
                            >
                              <SlidersHorizontal size={15} />
                            </button>

                            <button
                              type="button"
                              onClick={() => void openHistory(batch)}
                              title="Stock history"
                              aria-label={`Stock history for ${batch.batchNumber}`}
                            >
                              <History size={15} />
                            </button>

                            {canDelete && (
                              <button
                                type="button"
                                className="delete"
                                onClick={() => void handleDelete(batch)}
                                aria-label={`Delete batch ${batch.batchNumber}`}
                              >
                                <Trash2 size={15} />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="inventory-value-panel">
        <div className="inventory-value">
          <div>
            <span>
              {valuation
                ? "Active sellable stock purchase valuation"
                : "Estimated stock purchase value"}
            </span>
            <small>
              {valuation
                ? "Excludes expired, recalled, and quarantined batches."
                : "Calculated from available quantity × purchase price."}
            </small>
          </div>
          <strong>
            {money(
              valuation ? valuation.sellableCostPaise : summary.stockValuePaise,
            )}
          </strong>
        </div>

        {valuation && (
          <div className="inventory-valuation-grid">
            <div>
              <span>Sellable MRP Value</span>
              <strong>{money(valuation.sellableMrpPaise)}</strong>
              <small>
                Unrealized margin: {money(valuation.unrealizedMarginPaise)}
              </small>
            </div>
            <div>
              <span>Expired Stock (Excluded)</span>
              <strong>{money(valuation.expiredCostPaise)}</strong>
              <small>{valuation.expiredUnits} expired unit(s)</small>
            </div>
            <div>
              <span>Recalled / Quarantined (Excluded)</span>
              <strong>{money(valuation.recalledOrQuarantinedCostPaise)}</strong>
              <small>
                {valuation.recalledOrQuarantinedUnits} blocked unit(s)
              </small>
            </div>
            <div>
              <span>Movement Integrity</span>
              <strong>
                {valuation.mismatchedStockBatches === 0 &&
                valuation.negativeStockBatches === 0
                  ? "Balanced"
                  : `${valuation.mismatchedStockBatches} variance`}
              </strong>
              <small>
                Gross cost: {money(valuation.totalGrossCostPaise)}
              </small>
            </div>
          </div>
        )}
      </section>

      {showForm && (
        <div className="inventory-modal-backdrop">
          <section
            ref={formDialogRef}
            className="inventory-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="inventory-form-title"
          >
            <div className="inventory-modal-heading">
              <div>
                <h2 id="inventory-form-title">
                  {editing ? "Edit batch" : "Add new batch"}
                </h2>
                <p>Enter batch details and stock information.</p>
              </div>

              <button
                type="button"
                className="inventory-close-btn"
                onClick={() => setShowForm(false)}
                aria-label="Close"
              >
                <X />
              </button>
            </div>

            <form onSubmit={handleSubmit}>
              <label>
                Medicine *
                <select
                  required
                  value={form.medicineId}
                  disabled={Boolean(editing)}
                  onChange={(event) =>
                    setForm({ ...form, medicineId: event.target.value })
                  }
                >
                  <option value="">Select medicine</option>
                  {medicines.map((medicine) => (
                    <option key={medicine.id} value={medicine.id}>
                      {medicine.name}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Batch number *
                <input
                  required
                  value={form.batchNumber}
                  onChange={(event) =>
                    setForm({ ...form, batchNumber: event.target.value })
                  }
                  placeholder="Example: BTH-2026-001"
                />
              </label>

              <div className="inventory-form-grid">
                <label>
                  Expiry month *
                  <select
                    required
                    value={form.expiryMonth}
                    onChange={(event) =>
                      setForm({ ...form, expiryMonth: event.target.value })
                    }
                  >
                    {Array.from({ length: 12 }, (_, index) => index + 1).map(
                      (month) => (
                        <option key={month} value={month}>
                          {new Date(2000, month - 1).toLocaleString("en-IN", {
                            month: "long",
                          })}
                        </option>
                      ),
                    )}
                  </select>
                </label>

                <label>
                  Expiry year *
                  <input
                    required
                    type="number"
                    min={new Date().getFullYear()}
                    value={form.expiryYear}
                    onChange={(event) =>
                      setForm({ ...form, expiryYear: event.target.value })
                    }
                  />
                </label>

                <label>
                  Purchase price (₹) *
                  <input
                    required
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.purchasePrice}
                    onChange={(event) =>
                      setForm({ ...form, purchasePrice: event.target.value })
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
                    value={form.mrp}
                    onChange={(event) =>
                      setForm({ ...form, mrp: event.target.value })
                    }
                  />
                </label>

                <label>
                  {editing ? "Current stock" : "Opening stock"} *
                  <input
                    required
                    type="number"
                    min="0"
                    step="1"
                    value={form.quantity}
                    onChange={(event) =>
                      setForm({ ...form, quantity: event.target.value })
                    }
                  />
                </label>
              </div>

              {editing && (
                <small>
                  If quantity changes, the difference will be recorded in stock history.
                </small>
              )}

              {error && (
                <div className="inventory-form-error">{error}</div>
              )}

              <div className="inventory-form-actions">
                <button
                  type="button"
                  className="inventory-secondary-btn"
                  onClick={() => setShowForm(false)}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="primary-btn"
                  disabled={saving}
                >
                  {saving
                    ? "Saving..."
                    : editing
                      ? "Save changes"
                      : "Add batch"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {adjusting && (
        <div className="inventory-modal-backdrop">
          <section
            ref={adjustDialogRef}
            className="inventory-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="stock-adjustment-title"
          >
            <div className="inventory-modal-heading">
              <div>
                <h2 id="stock-adjustment-title">Adjust stock</h2>
                <p>
                  {adjusting.batchNumber} · Current stock: {adjusting.quantity}
                </p>
              </div>

              <button
                type="button"
                className="inventory-close-btn"
                onClick={() => setAdjusting(null)}
                aria-label="Close"
              >
                <X />
              </button>
            </div>

            <form onSubmit={handleAdjustment}>
              <label>
                Quantity change *
                <input
                  required
                  type="number"
                  step="1"
                  value={adjustment.quantityChange}
                  onChange={(event) =>
                    setAdjustment({
                      ...adjustment,
                      quantityChange: event.target.value,
                    })
                  }
                  placeholder="Example: 10 or -2"
                />
              </label>

              <small>Positive number adds stock; negative number removes stock.</small>

              <label>
                Reason for adjustment *
                <textarea
                  required
                  rows={3}
                  value={adjustment.note}
                  onChange={(event) =>
                    setAdjustment({
                      ...adjustment,
                      note: event.target.value,
                    })
                  }
                  placeholder="Example: Physical stock correction"
                />
              </label>

              {error && (
                <div className="inventory-form-error">{error}</div>
              )}

              <div className="inventory-form-actions">
                <button
                  type="button"
                  className="inventory-secondary-btn"
                  onClick={() => setAdjusting(null)}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="primary-btn"
                  disabled={saving}
                >
                  {saving ? "Saving..." : "Save adjustment"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {showHistory && historyBatch && (
        <div className="inventory-modal-backdrop">
          <section
            ref={historyDialogRef}
            className="inventory-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="stock-history-title"
          >
            <div className="inventory-modal-heading">
              <div>
                <h2 id="stock-history-title">Stock movement history</h2>
                <p>
                  {historyBatch.batchNumber} · {medicineMap.get(historyBatch.medicineId) || "Medicine"}
                </p>
              </div>

              <button
                type="button"
                className="inventory-close-btn"
                onClick={() => setShowHistory(false)}
                aria-label="Close"
              >
                <X />
              </button>
            </div>

            {movements.length === 0 ? (
              <div className="inventory-empty">
                No stock movement records found.
              </div>
            ) : (
              <div className="inventory-history-list">
                {movements.map((movement) => (
                  <article key={movement.id}>
                    <div>
                      <b>
                        {movement.quantityChange > 0 ? "+" : ""}
                        {movement.quantityChange} units
                      </b>
                      <p>{movement.note || "Stock movement"}</p>
                      <small>User: {movement.createdBy}</small>
                    </div>

                    <time>
                      {new Date(movement.createdAt).toLocaleString("en-IN")}
                    </time>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {confirmDeleteBatch && (
        <div className="inventory-modal-backdrop">
          <section
            ref={deleteDialogRef}
            className="inventory-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-batch-title"
          >
            <div className="inventory-modal-heading">
              <div>
                <h2 id="delete-batch-title">Delete batch?</h2>
                <p>
                  This will remove batch <b>{confirmDeleteBatch.batchNumber}</b>{" "}
                  ({confirmDeleteBatch.quantity} unit(s)) from local inventory.
                </p>
              </div>
              <button
                type="button"
                className="inventory-close-btn"
                onClick={() => setConfirmDeleteBatch(null)}
                aria-label="Close"
              >
                <X />
              </button>
            </div>

            <div className="inventory-form-actions">
              <button
                type="button"
                className="inventory-secondary-btn"
                onClick={() => setConfirmDeleteBatch(null)}
                disabled={saving}
              >
                Cancel
              </button>
              <button
                type="button"
                className="inventory-danger-btn"
                onClick={() => void confirmDeleteSelectedBatch()}
                disabled={saving}
              >
                {saving ? "Deleting..." : "Delete batch"}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
