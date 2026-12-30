
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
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

import { useStoreAccess } from "./storeAccessContext";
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
import {
  getIstDateParts,
  isBatchExpired,
} from "../database/local/complianceService";
import type {
  BatchRecord,
  MedicineRecord,
  StockMovementRecord,
} from "../types/domain";
import { useModuleT } from "../utils/useAppLang";
import { logAndLocalizeError } from "../utils/errorLocalization";
import { INVENTORY_DICT } from "../utils/i18nOps";
import "./InventoryPage.css";

const money = (paise: number, lang: "en" | "hi" = "en") =>
  new Intl.NumberFormat(lang === "hi" ? "hi-IN" : "en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(paise / 100);

const expiryLabel = (month: number, year: number) =>
  `${String(month).padStart(2, "0")}/${year}`;

function isExpired(batch: BatchRecord) {
  return isBatchExpired(batch);
}

function isExpiringSoon(batch: BatchRecord) {
  if (isExpired(batch)) return false;

  const ist = getIstDateParts();
  const expiry = batch.expiryYear * 12 + batch.expiryMonth;
  const current = ist.year * 12 + ist.month;

  return expiry <= current + 3;
}

function createInitialForm() {
  const ist = getIstDateParts();
  return {
    medicineId: "",
    batchNumber: "",
    expiryMonth: String(ist.month),
    expiryYear: String(ist.year + 1),
    mrp: "",
    purchasePrice: "",
    quantity: "",
  };
}

const initialAdjustment = {
  quantityChange: "",
  note: "",
};

export default function InventoryPage() {
  const { lang, tx } = useModuleT(INVENTORY_DICT);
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
  const [statusFilter, setStatusFilter] = useState<
    | "all"
    | "available"
    | "expiring_soon"
    | "expired"
    | "low_stock"
    | "out_of_stock"
    | "recalled"
    | "quarantined"
  >("all");
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<BatchRecord | null>(null);
  const [form, setForm] = useState(createInitialForm);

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

  const loadData = useCallback(async () => {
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
      setError(tx("errLoad"));
    } finally {
      setLoading(false);
    }
  }, [tenantId, canViewValuation, tx]);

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

  const medicineMap = useMemo(
    () => new Map(medicines.map((medicine) => [medicine.id, medicine.name])),
    [medicines],
  );

  const hasActiveFilters = Boolean(search.trim() || statusFilter !== "all");

  function clearFilters() {
    setSearch("");
    setStatusFilter("all");
  }

  const filteredBatches = useMemo(() => {
    const term = search.trim().toLowerCase();

    return [...batches]
      .filter((batch) => {
        const medicineName = medicineMap.get(batch.medicineId) || "";
        const matchesSearch =
          !term ||
          medicineName.toLowerCase().includes(term) ||
          batch.batchNumber.toLowerCase().includes(term);
        if (!matchesSearch) return false;

        if (statusFilter === "all") return true;
        if (statusFilter === "recalled") return batch.status === "recalled";
        if (statusFilter === "quarantined") return batch.status === "quarantined";

        const expired = isExpired(batch);
        const soon = isExpiringSoon(batch);
        const isComplianceHeld =
          batch.status === "recalled" || batch.status === "quarantined";

        if (statusFilter === "expired") return expired;
        if (statusFilter === "expiring_soon") return !expired && soon;
        if (statusFilter === "out_of_stock") return batch.quantity === 0;
        if (statusFilter === "low_stock") {
          return !expired && !isComplianceHeld && batch.quantity > 0 && batch.quantity <= 10;
        }
        return !expired && !soon && !isComplianceHeld && batch.quantity > 0;
      })
      .sort(
        (a, b) =>
          a.expiryYear - b.expiryYear ||
          a.expiryMonth - b.expiryMonth,
      );
  }, [batches, medicineMap, search, statusFilter]);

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
      ...createInitialForm(),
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
      setError(tx("errLoadHistory"));
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!tenantId || !canManage || !form.medicineId) {
      setError(tx("errSelectMedicine"));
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
      setError(tx("errValidValues"));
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

          setNotice(tx("noticeUpdated"));
        } catch {
          setNotice(tx("noticeUpdatedNoAudit"));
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

          setNotice(tx("noticeAdded"));
        } catch {
          setNotice(tx("noticeAddedNoAudit"));
        }
      }

      setShowForm(false);
      setEditing(null);
      setForm(createInitialForm());
      await loadData();
    } catch (err) {
      setError(
        logAndLocalizeError("InventoryPage.saveBatch", err, lang, tx("errSaveBatch")),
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
      setError(tx("errValidQtyChange"));
      return;
    }

    if (!adjustment.note.trim()) {
      setError(tx("errAdjustReason"));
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

        setNotice(tx("noticeAdjusted"));
      } catch {
        setNotice(tx("noticeAdjustedNoAudit"));
      }

      setAdjusting(null);
      setAdjustment(initialAdjustment);
      await loadData();
    } catch (err) {
      setError(
        logAndLocalizeError("InventoryPage.adjustStock", err, lang, tx("errAdjustStock")),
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

        setNotice(tx("noticeDeleted"));
      } catch {
        setNotice(tx("noticeDeletedNoAudit"));
      }

      setConfirmDeleteBatch(null);
      await loadData();
    } catch (err) {
      setError(
        logAndLocalizeError("InventoryPage.deleteBatch", err, lang, tx("errDeleteBatch")),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="inventory-page">
      <section className="inventory-heading">
        <div>
          <span className="inventory-eyebrow">{tx("eyebrow")}</span>
          <h1>{tx("title")}</h1>
          <p>{tx("subtitle")}</p>
        </div>

        <div className="inventory-heading-actions">
          <button
            type="button"
            className="inventory-secondary-btn"
            onClick={() => void loadData()}
          >
            <RefreshCw size={16} />
            {tx("refresh")}
          </button>

          {canManage && (
            <button
              type="button"
              className="primary-btn"
              onClick={openAddForm}
              disabled={medicines.length === 0}
            >
              <Plus size={17} />
              {tx("addBatch")}
            </button>
          )}
        </div>
      </section>

      {error && !showForm && !adjusting && !confirmDeleteBatch && (
        <div className="inventory-alert error" role="alert">
          <AlertTriangle size={17} />
          {error}
          <button type="button" onClick={() => setError("")} aria-label={tx("close")}>
            <X size={15} />
          </button>
        </div>
      )}

      {notice && (
        <div className="inventory-alert success" role="status">
          {notice}
          <button type="button" onClick={() => setNotice("")} aria-label={tx("close")}>
            <X size={15} />
          </button>
        </div>
      )}

      <section className="inventory-stats">
        <article>
          <div className="inventory-stat-icon blue"><Package /></div>
          <span>{tx("totalBatches")}</span>
          <strong>{summary.totalBatches}</strong>
          <small>{tx("registeredBatches")}</small>
        </article>

        <article>
          <div className="inventory-stat-icon teal"><Package /></div>
          <span>{tx("availableUnits")}</span>
          <strong>{summary.totalUnits}</strong>
          <small>{tx("unitsAcrossActive")}</small>
        </article>

        <article>
          <div className="inventory-stat-icon amber"><CalendarClock /></div>
          <span>{tx("expiringSoon")}</span>
          <strong>{summary.expiringSoon}</strong>
          <small>{tx("within3Months")}</small>
        </article>

        <article>
          <div className="inventory-stat-icon red"><AlertTriangle /></div>
          <span>{tx("expiredBatches")}</span>
          <strong>{summary.expiredBatches}</strong>
          <small>{tx("requireAttention")}</small>
        </article>
      </section>

      <section className="inventory-panel">
        <div className="inventory-panel-heading">
          <div>
            <h2>{tx("batchRegister")}</h2>
            <p>{tx("batchRegisterSub")}</p>
          </div>

          <div className="inventory-search">
            <Search size={17} />
            <input
              aria-label={tx("searchPlaceholder")}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={tx("searchPlaceholder")}
            />
          </div>
        </div>

        <div className="sms-filter-bar">
          <select
            aria-label={tx("filterAllBatches")}
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(
                e.target.value as
                  | "all"
                  | "available"
                  | "expiring_soon"
                  | "expired"
                  | "low_stock"
                  | "out_of_stock"
                  | "recalled"
                  | "quarantined",
              )
            }
          >
            <option value="all">{tx("filterAllBatches")}</option>
            <option value="available">{tx("filterAvailable")}</option>
            <option value="expiring_soon">{tx("filterExpiringSoon")}</option>
            <option value="expired">{tx("filterExpired")}</option>
            <option value="low_stock">{tx("filterLowStock")}</option>
            <option value="out_of_stock">{tx("filterOutOfStock")}</option>
            <option value="recalled">{tx("filterRecalled")}</option>
            <option value="quarantined">{tx("filterQuarantined")}</option>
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
              shown: filteredBatches.length,
              total: batches.length,
            })}
          </span>
        </div>

        {loading ? (
          <div className="inventory-empty">{tx("loading")}</div>
        ) : filteredBatches.length === 0 ? (
          <div className="inventory-empty">
            <Package size={27} />
            <b>{tx("noBatches")}</b>
            <p>
              {medicines.length === 0
                ? tx("addMedicinesFirst")
                : tx("changeSearch")}
            </p>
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
          <div className="inventory-table-wrap">
            <table className="inventory-table">
              <thead>
                <tr>
                  <th>{tx("colMedicine")}</th>
                  <th>{tx("colBatchNo")}</th>
                  <th>{tx("colExpiry")}</th>
                  <th>{tx("colPurchasePrice")}</th>
                  <th>{tx("colMrp")}</th>
                  <th>{tx("colStock")}</th>
                  <th>{tx("colStatus")}</th>
                  {canManage && <th>{tx("colActions")}</th>}
                </tr>
              </thead>

              <tbody>
                {filteredBatches.map((batch) => {
                  const recalled = batch.status === "recalled";
                  const quarantined = batch.status === "quarantined";
                  const expired = isExpired(batch);
                  const soon = isExpiringSoon(batch);

                  return (
                    <tr key={batch.id}>
                      <td>
                        <b>{medicineMap.get(batch.medicineId) || tx("unknownMedicine")}</b>
                      </td>
                      <td>{batch.batchNumber}</td>
                      <td>{expiryLabel(batch.expiryMonth, batch.expiryYear)}</td>
                      <td>{money(batch.purchasePaise, lang)}</td>
                      <td>{money(batch.mrpPaise, lang)}</td>
                      <td><b>{batch.quantity}</b></td>
                      <td>
                        <span
                          className={`inventory-badge ${
                            recalled
                              ? "expired"
                              : quarantined
                                ? "soon"
                                : expired
                                  ? "expired"
                                  : soon
                                    ? "soon"
                                    : batch.quantity === 0
                                      ? "empty"
                                      : "active"
                          }`}
                        >
                          {recalled
                            ? tx("statusRecalled")
                            : quarantined
                              ? tx("statusQuarantined")
                              : expired
                                ? tx("statusExpired")
                                : soon
                                  ? tx("statusSoon")
                                  : batch.quantity === 0
                                    ? tx("statusOut")
                                    : tx("statusAvailable")}
                        </span>
                      </td>

                      {canManage && (
                        <td>
                          <div className="inventory-row-actions">
                            <button
                              type="button"
                              onClick={() => openEditForm(batch)}
                            >
                              {tx("edit")}
                            </button>

                            <button
                              type="button"
                              onClick={() => openAdjustment(batch)}
                              title={tx("adjustStock")}
                              aria-label={tx("adjustStockFor", { batch: batch.batchNumber })}
                            >
                              <SlidersHorizontal size={15} />
                            </button>

                            <button
                              type="button"
                              onClick={() => void openHistory(batch)}
                              title={tx("stockHistory")}
                              aria-label={tx("stockHistoryFor", { batch: batch.batchNumber })}
                            >
                              <History size={15} />
                            </button>

                            {canDelete && (
                              <button
                                type="button"
                                className="delete"
                                onClick={() => void handleDelete(batch)}
                                aria-label={tx("deleteBatchAria", { batch: batch.batchNumber })}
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
                ? tx("valActiveTitle")
                : tx("valEstTitle")}
            </span>
            <small>
              {valuation
                ? tx("valActiveSub")
                : tx("valEstSub")}
            </small>
          </div>
          <strong>
            {money(
              valuation ? valuation.sellableCostPaise : summary.stockValuePaise,
              lang,
            )}
          </strong>
        </div>

        {valuation && (
          <div className="inventory-valuation-grid">
            <div>
              <span>{tx("sellableMrpValue")}</span>
              <strong>{money(valuation.sellableMrpPaise, lang)}</strong>
              <small>
                {tx("unrealizedMargin", { amount: money(valuation.unrealizedMarginPaise, lang) })}
              </small>
            </div>
            <div>
              <span>{tx("expiredStockExcluded")}</span>
              <strong>{money(valuation.expiredCostPaise, lang)}</strong>
              <small>{tx("expiredUnits", { count: valuation.expiredUnits })}</small>
            </div>
            <div>
              <span>{tx("recalledQuarantined")}</span>
              <strong>{money(valuation.recalledOrQuarantinedCostPaise, lang)}</strong>
              <small>
                {tx("blockedUnits", { count: valuation.recalledOrQuarantinedUnits })}
              </small>
            </div>
            <div>
              <span>{tx("movementIntegrity")}</span>
              <strong>
                {valuation.mismatchedStockBatches === 0 &&
                valuation.negativeStockBatches === 0
                  ? tx("balanced")
                  : tx("variance", { count: valuation.mismatchedStockBatches })}
              </strong>
              <small>
                {tx("grossCost", { amount: money(valuation.totalGrossCostPaise, lang) })}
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
                  {editing ? tx("editBatch") : tx("addNewBatch")}
                </h2>
                <p>{tx("modalSubtitle")}</p>
              </div>

              <button
                type="button"
                className="inventory-close-btn"
                onClick={() => setShowForm(false)}
                aria-label={tx("close")}
              >
                <X />
              </button>
            </div>

            <form onSubmit={handleSubmit}>
              <label>
                {tx("labelMedicine")}
                <select
                  required
                  value={form.medicineId}
                  disabled={Boolean(editing)}
                  onChange={(event) =>
                    setForm({ ...form, medicineId: event.target.value })
                  }
                >
                  <option value="">{tx("selectMedicine")}</option>
                  {medicines.map((medicine) => (
                    <option key={medicine.id} value={medicine.id}>
                      {medicine.name}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                {tx("labelBatchNo")}
                <input
                  required
                  value={form.batchNumber}
                  onChange={(event) =>
                    setForm({ ...form, batchNumber: event.target.value })
                  }
                  placeholder={tx("phBatchNo")}
                />
              </label>

              <div className="inventory-form-grid">
                <label>
                  {tx("labelExpiryMonth")}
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
                          {new Date(Date.UTC(2000, month - 1, 15)).toLocaleString(
                            lang === "hi" ? "hi-IN" : "en-IN",
                            {
                              month: "long",
                              timeZone: "Asia/Kolkata",
                            },
                          )}
                        </option>
                      ),
                    )}
                  </select>
                </label>

                <label>
                  {tx("labelExpiryYear")}
                  <input
                    required
                    type="number"
                    min={getIstDateParts().year}
                    value={form.expiryYear}
                    onChange={(event) =>
                      setForm({ ...form, expiryYear: event.target.value })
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
                    value={form.purchasePrice}
                    onChange={(event) =>
                      setForm({ ...form, purchasePrice: event.target.value })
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
                    value={form.mrp}
                    onChange={(event) =>
                      setForm({ ...form, mrp: event.target.value })
                    }
                  />
                </label>

                <label>
                  {editing ? tx("labelCurrentStock") : tx("labelOpeningStock")} *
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
                <small>{tx("editStockHint")}</small>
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
                  {tx("cancel")}
                </button>

                <button
                  type="submit"
                  className="primary-btn"
                  disabled={saving}
                >
                  {saving
                    ? tx("saving")
                    : editing
                      ? tx("saveChanges")
                      : tx("addBatch")}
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
                <h2 id="stock-adjustment-title">{tx("adjustStock")}</h2>
                <p>
                  {tx("adjustMeta", { batch: adjusting.batchNumber, qty: adjusting.quantity })}
                </p>
              </div>

              <button
                type="button"
                className="inventory-close-btn"
                onClick={() => setAdjusting(null)}
                aria-label={tx("close")}
              >
                <X />
              </button>
            </div>

            <form onSubmit={handleAdjustment}>
              <label>
                {tx("labelQtyChange")}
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
                  placeholder={tx("phQtyChange")}
                />
              </label>

              <small>{tx("qtyChangeHint")}</small>

              <label>
                {tx("labelAdjustReason")}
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
                  placeholder={tx("phAdjustReason")}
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
                  {tx("cancel")}
                </button>

                <button
                  type="submit"
                  className="primary-btn"
                  disabled={saving}
                >
                  {saving ? tx("saving") : tx("saveAdjustment")}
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
                <h2 id="stock-history-title">{tx("historyTitle")}</h2>
                <p>
                  {historyBatch.batchNumber} · {medicineMap.get(historyBatch.medicineId) || tx("medicineFallback")}
                </p>
              </div>

              <button
                type="button"
                className="inventory-close-btn"
                onClick={() => setShowHistory(false)}
                aria-label={tx("close")}
              >
                <X />
              </button>
            </div>

            {movements.length === 0 ? (
              <div className="inventory-empty">{tx("noMovements")}</div>
            ) : (
              <div className="inventory-history-list">
                {movements.map((movement) => (
                  <article key={movement.id}>
                    <div>
                      <b>
                        {movement.quantityChange > 0 ? "+" : ""}
                        {movement.quantityChange} {tx("unitsSuffix")}
                      </b>
                      <p>{movement.note || tx("stockMovementFallback")}</p>
                      <small>{tx("userPrefix", { user: movement.createdBy })}</small>
                    </div>

                    <time>
                      {new Date(movement.createdAt).toLocaleString(
                        lang === "hi" ? "hi-IN" : "en-IN",
                        { timeZone: "Asia/Kolkata" },
                      )}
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
                <h2 id="delete-batch-title">{tx("deleteTitle")}</h2>
                <p>
                  {tx("deleteDescStart")} <b>{confirmDeleteBatch.batchNumber}</b>{" "}
                  {tx("deleteDescEnd", { qty: confirmDeleteBatch.quantity })}
                </p>
              </div>
              <button
                type="button"
                className="inventory-close-btn"
                onClick={() => setConfirmDeleteBatch(null)}
                aria-label={tx("close")}
              >
                <X />
              </button>
            </div>

            {error && (
              <div className="inventory-alert error" role="alert">
                <AlertTriangle size={17} />
                {error}
              </div>
            )}

            <div className="inventory-form-actions">
              <button
                type="button"
                className="inventory-secondary-btn"
                onClick={() => {
                  setError("");
                  setConfirmDeleteBatch(null);
                }}
                disabled={saving}
              >
                {tx("cancel")}
              </button>
              <button
                type="button"
                className="inventory-danger-btn"
                onClick={() => void confirmDeleteSelectedBatch()}
                disabled={saving}
              >
                {saving ? tx("deleting") : tx("deleteBatchBtn")}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
