
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAccessibleDialog } from "./useAccessibleDialog";
import {
  Activity,
  Edit3,
  PackagePlus,
  Pill,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";

import { useStoreAccess } from "./storeAccessContext";
import { ConfirmDialog } from "./ConfirmDialog";
import {
  canDeleteStoreRecord,
  canManagePage,
  canReviewScheduleClassification,
  isMandatoryPrescriptionSchedule,
  isMedicinePrescriptionRequired,
  requiresExplicitScheduleClassification,
} from "./permissions";
import {
  addMedicine,
  deleteMedicine,
  getDrugScheduleRank,
  getMedicines,
  searchMedicines,
  updateMedicine,
  type CreateMedicineInput,
} from "../database/local/medicineService";
import { addAuditLog } from "../database/local/auditService";
import { getBatches } from "../database/local/inventoryService";
import { isBatchExpired } from "../database/local/complianceService";
import { COMMON_GST_RATE_BPS, formatGstRatePercent } from "../utils/gst";
import type { MedicineRecord } from "../types/domain";
import type { DrugSchedule } from "../types/complianceTypes";
import { MEDICINES_DICT } from "../utils/i18nMaster";
import { useModuleT } from "../utils/useAppLang";
import { logAndLocalizeError } from "../utils/errorLocalization";
import "./MedicinesPage.css";

const SCHEDULE_KEY_MAP: Record<DrugSchedule, keyof typeof MEDICINES_DICT> = {
  OTC: "schOtc",
  G: "schG",
  C: "schC",
  C1: "schC1",
  H: "schH",
  H1: "schH1",
  X: "schX",
};

const SCHEDULE_VALUES: DrugSchedule[] = ["OTC", "G", "C", "C1", "H", "H1", "X"];

const emptyForm = {
  name: "",
  genericName: "",
  manufacturer: "",
  sku: "",
  barcode: "",
  category: "",
  dosageForm: "",
  strength: "",
  packSize: "",
  description: "",
  hsnCode: "",
  gstRateBps: "500",
  gstInclusive: true,
  schedule: "OTC" as DrugSchedule,
  prescriptionRequired: false,
  classificationDecisionReason: "",
  status: "active" as "active" | "inactive",
};

type MedicineForm = typeof emptyForm;

export default function MedicinesPage() {
  const { access } = useStoreAccess();
  const { lang, tx } = useModuleT(MEDICINES_DICT);
  const tenantId = access.tenantId;

  const [medicines, setMedicines] = useState<MedicineRecord[]>([]);
  const [stockByMedicine, setStockByMedicine] = useState<Map<string, number>>(
    () => new Map(),
  );
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [manufacturerFilter, setManufacturerFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [stockFilter, setStockFilter] = useState<
    "all" | "in_stock" | "low_stock" | "out_of_stock"
  >("all");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [pendingDeleteMedicine, setPendingDeleteMedicine] =
    useState<MedicineRecord | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const formDialogRef = useAccessibleDialog<HTMLElement>({
    open: showForm,
    disabled: saving,
    onClose: () => setShowForm(false),
  });
  const [form, setForm] = useState<MedicineForm>(emptyForm);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const canManage = canManagePage(access.role, "Medicines");
  const canDelete = canDeleteStoreRecord(access.role);
  const canApproveClassificationExemption = canReviewScheduleClassification(
    access.role,
  );

  const loadMedicines = useCallback(
    async (term = "") => {
      if (!tenantId) return;

      setLoading(true);
      setError("");

      try {
        const [result, batches] = await Promise.all([
          term.trim()
            ? searchMedicines(tenantId, term)
            : getMedicines(tenantId),
          getBatches(tenantId).catch(() => []),
        ]);

        const nowMs = Date.now();
        const nextStock = new Map<string, number>();
        for (const batch of batches) {
          if (batch.quantity > 0 && !isBatchExpired(batch, nowMs) && batch.status !== "recalled" && batch.status !== "quarantined") {
            nextStock.set(
              batch.medicineId,
              (nextStock.get(batch.medicineId) ?? 0) + batch.quantity,
            );
          }
        }
        setStockByMedicine(nextStock);
        setMedicines(result.sort((a, b) => a.name.localeCompare(b.name)));
      } catch (err) {
        setError(
          logAndLocalizeError("MedicinesPage.load", err, lang, tx("errLoad")),
        );
      } finally {
        setLoading(false);
      }
    },
    [tenantId, lang, tx],
  );

  // Single load path: immediate on mount/tenant change, debounced when typing search.
  useEffect(() => {
    const delay = search.trim() ? 250 : 0;
    const timer = window.setTimeout(() => {
      void loadMedicines(search);
    }, delay);

    return () => window.clearTimeout(timer);
  }, [loadMedicines, search]);

  const categoryOptions = useMemo(
    () =>
      Array.from(
        new Set(
          medicines
            .map((m) => m.category?.trim())
            .filter((v): v is string => Boolean(v)),
        ),
      ).sort((a, b) => a.localeCompare(b)),
    [medicines],
  );

  const manufacturerOptions = useMemo(
    () =>
      Array.from(
        new Set(
          medicines
            .map((m) => m.manufacturer?.trim())
            .filter((v): v is string => Boolean(v)),
        ),
      ).sort((a, b) => a.localeCompare(b)),
    [medicines],
  );

  const hasActiveFilters = Boolean(
    search.trim() ||
      categoryFilter !== "all" ||
      manufacturerFilter !== "all" ||
      statusFilter !== "all" ||
      stockFilter !== "all",
  );

  function clearFilters() {
    setSearch("");
    setCategoryFilter("all");
    setManufacturerFilter("all");
    setStatusFilter("all");
    setStockFilter("all");
  }

  const filteredMedicines = useMemo(
    () =>
      medicines.filter((item) => {
        if (
          categoryFilter !== "all" &&
          (item.category?.trim() ?? "") !== categoryFilter
        ) {
          return false;
        }
        if (
          manufacturerFilter !== "all" &&
          (item.manufacturer?.trim() ?? "") !== manufacturerFilter
        ) {
          return false;
        }
        const itemStatus = item.status === "inactive" ? "inactive" : "active";
        if (statusFilter !== "all" && itemStatus !== statusFilter) {
          return false;
        }
        if (stockFilter !== "all") {
          const qty = stockByMedicine.get(item.id) ?? 0;
          if (stockFilter === "out_of_stock" && qty !== 0) return false;
          if (stockFilter === "low_stock" && (qty <= 0 || qty > 10)) return false;
          if (stockFilter === "in_stock" && qty <= 0) return false;
        }
        return true;
      }),
    [medicines, categoryFilter, manufacturerFilter, statusFilter, stockFilter, stockByMedicine],
  );

  const activeCount = useMemo(
    () => medicines.filter((item) => item.status !== "inactive").length,
    [medicines],
  );

  const inactiveCount = medicines.length - activeCount;

  const duplicateMatches = useMemo(() => {
    if (!showForm) return [];
    const nameNorm = form.name.trim().toLowerCase();
    const genericNorm = form.genericName.trim().toLowerCase();
    const barcodeNorm = form.barcode.trim().toLowerCase();
    if (nameNorm.length < 3 && genericNorm.length < 3 && barcodeNorm.length < 4) {
      return [];
    }
    return medicines
      .filter((m) => m.id !== editingId)
      .map((m) => {
        const mBarcode = (m.barcode ?? "").trim().toLowerCase();
        const mName = m.name.trim().toLowerCase();
        const mGeneric = (m.genericName ?? "").trim().toLowerCase();
        if (barcodeNorm && mBarcode && mBarcode === barcodeNorm) {
          return { medicine: m, reason: "barcode" as const };
        }
        const nameHit = nameNorm.length >= 3 && mName === nameNorm;
        const genericHit =
          genericNorm.length >= 3 &&
          mGeneric.length >= 3 &&
          mGeneric === genericNorm &&
          (!form.strength.trim() ||
            (m.strength ?? "").trim().toLowerCase() ===
              form.strength.trim().toLowerCase());
        if (nameHit || genericHit) {
          return { medicine: m, reason: "name" as const };
        }
        return null;
      })
      .filter(
        (entry): entry is { medicine: MedicineRecord; reason: "barcode" | "name" } =>
          entry !== null,
      )
      .slice(0, 3);
  }, [showForm, medicines, editingId, form.name, form.genericName, form.barcode, form.strength]);

  function openAddForm() {
    setEditingId(null);
    setForm(emptyForm);
    setError("");
    setShowForm(true);
  }

  function openEditForm(medicine: MedicineRecord) {
    const sched: DrugSchedule = medicine.schedule || "OTC";
    setEditingId(medicine.id);
    setForm({
      name: medicine.name,
      genericName: medicine.genericName || "",
      manufacturer: medicine.manufacturer || "",
      sku: medicine.sku || "",
      barcode: medicine.barcode || "",
      category: medicine.category || "",
      dosageForm: medicine.dosageForm || "",
      strength: medicine.strength || "",
      packSize: medicine.packSize || "",
      description: medicine.description || "",
      hsnCode: medicine.hsnCode || "",
      gstRateBps:
        medicine.gstRateBps !== undefined ? String(medicine.gstRateBps) : "",
      gstInclusive: medicine.gstInclusive ?? true,
      schedule: sched,
      prescriptionRequired: isMedicinePrescriptionRequired({
        schedule: sched,
        prescriptionRequired: medicine.prescriptionRequired,
      }),
      classificationDecisionReason: medicine.classificationDecisionReason || "",
      status: medicine.status || "active",
    });
    setError("");
    setShowForm(true);
  }

  function changeField<K extends keyof MedicineForm>(
    key: K,
    value: MedicineForm[K],
  ) {
    setForm((current) => {
      const next = { ...current, [key]: value };
      if (key === "schedule") {
        const s = value as DrugSchedule;
        if (
          isMandatoryPrescriptionSchedule(s) ||
          requiresExplicitScheduleClassification(s)
        ) {
          // Fail closed whenever selecting H/H1/X or switching into Schedule G/C/C1.
          next.prescriptionRequired = true;
        }
      }
      return next;
    });
  }

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!tenantId || !canManage) return;

    setSaving(true);
    setError("");
    setNotice("");

    try {
      const parsedGstRate =
        form.gstRateBps === "" ? undefined : Number(form.gstRateBps);
      const isMandatoryRx = isMandatoryPrescriptionSchedule(form.schedule);
      const cleanDecisionReason = form.classificationDecisionReason.trim();
      const payload = {
        ...form,
        hsnCode: form.hsnCode.trim(),
        gstRateBps: parsedGstRate,
        gstInclusive: form.gstInclusive,
        schedule: form.schedule,
        prescriptionRequired: isMandatoryRx ? true : form.prescriptionRequired,
        classificationDecisionReason: cleanDecisionReason || undefined,
      };

      if (editingId) {
        const medicineId = editingId;

        await updateMedicine(tenantId, medicineId, {
          ...payload,
          scheduleChangeReason: cleanDecisionReason || undefined,
        });

        try {
          await addAuditLog({
            tenantId,
            entity: "medicine",
            entityId: medicineId,
            action: "update",
            description: `Updated medicine: ${form.name}`,
            performedBy: access.userId,
            performedByName: access.userId,
            metadata: {
              name: form.name,
              category: form.category,
              manufacturer: form.manufacturer,
              schedule: form.schedule,
              hsnCode: form.hsnCode,
              gstRateBps: parsedGstRate,
              status: form.status,
            },
          });

          setNotice(tx("updatedOk"));
        } catch {
          setNotice(tx("updatedNoAudit"));
        }
      } else {
        const input: CreateMedicineInput = {
          ...payload,
          tenantId,
        };

        const created = await addMedicine(input);

        try {
          await addAuditLog({
            tenantId,
            entity: "medicine",
            entityId: created.id,
            action: "create",
            description: `Added medicine: ${created.name}`,
            performedBy: access.userId,
            performedByName: access.userId,
            metadata: {
              name: created.name,
              category: created.category,
              manufacturer: created.manufacturer,
              status: created.status,
            },
          });

          setNotice(tx("addedOk"));
        } catch {
          setNotice(tx("addedNoAudit"));
        }
      }

      setShowForm(false);
      setForm(emptyForm);
      setEditingId(null);
      await loadMedicines(search);
    } catch (err) {
      setError(
        logAndLocalizeError("MedicinesPage.save", err, lang, tx("errSave")),
      );
    } finally {
      setSaving(false);
    }
  }

  function handleDelete(medicine: MedicineRecord) {
    if (!tenantId || !canDelete || deleting) return;
    setPendingDeleteMedicine(medicine);
  }

  async function confirmDeleteMedicine() {
    if (!tenantId || !canDelete || !pendingDeleteMedicine || deleting) return;

    const medicine = pendingDeleteMedicine;
    setDeleting(true);
    setError("");
    setNotice("");

    try {
      await deleteMedicine(tenantId, medicine.id);

      try {
        await addAuditLog({
          tenantId,
          entity: "medicine",
          entityId: medicine.id,
          action: "delete",
          description: `Deleted medicine: ${medicine.name}`,
          performedBy: access.userId,
          performedByName: access.userId,
          metadata: {
            name: medicine.name,
            category: medicine.category,
            manufacturer: medicine.manufacturer,
            sku: medicine.sku,
          },
        });

        setNotice(tx("deletedOk"));
      } catch {
        setNotice(tx("deletedNoAudit"));
      }

      await loadMedicines(search);
    } catch (err) {
      setError(
        logAndLocalizeError("MedicinesPage.delete", err, lang, tx("errDelete")),
      );
    } finally {
      setDeleting(false);
      setPendingDeleteMedicine(null);
    }
  }

  if (!tenantId) {
    return (
      <div className="panel">
        <h2>{tx("noAccessTitle")}</h2>
        <p>{tx("noAccessDesc")}</p>
      </div>
    );
  }

  return (
    <div className="medicines-page">
      <section className="medicines-heading">
        <div>
          <div className="medicines-eyebrow">{tx("eyebrow")}</div>
          <h1>{tx("title")}</h1>
          <p>{tx("subtitle")}</p>
        </div>

        {canManage && (
          <button type="button" className="primary-btn" onClick={openAddForm}>
            <Plus size={17} /> {tx("addMedicine")}
          </button>
        )}
      </section>

      <section className="medicine-summary">
        <article className="medicine-summary-card">
          <div className="medicine-summary-icon teal"><Pill /></div>
          <div>
            <small>{tx("totalMedicines")}</small>
            <strong>{medicines.length}</strong>
          </div>
        </article>

        <article className="medicine-summary-card">
          <div className="medicine-summary-icon green"><Activity /></div>
          <div>
            <small>{tx("activeMedicines")}</small>
            <strong>{activeCount}</strong>
          </div>
        </article>

        <article className="medicine-summary-card">
          <div className="medicine-summary-icon amber"><PackagePlus /></div>
          <div>
            <small>{tx("inactiveMedicines")}</small>
            <strong>{inactiveCount}</strong>
          </div>
        </article>
      </section>

      {notice && (
        <div className="medicine-notice sms-banner-row" role="status">
          <span>{notice}</span>
          <button
            type="button"
            className="sms-inline-dismiss"
            onClick={() => setNotice("")}
            aria-label={tx("dismissMessage")}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {error && !showForm && (
        <div className="medicine-error sms-banner-row" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="sms-inline-dismiss"
            onClick={() => setError("")}
            aria-label={tx("dismissMessage")}
          >
            <X size={15} />
          </button>
        </div>
      )}

      <section className="panel medicine-list-panel">
        <div className="medicine-toolbar">
          <div>
            <h2>{tx("catalogTitle")}</h2>
            <p>{tx("catalogSub")}</p>
          </div>

          <div className="medicine-search">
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
            aria-label={tx("filterAllCategories")}
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="all">{tx("filterAllCategories")}</option>
            {categoryOptions.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            aria-label={tx("filterAllManufacturers")}
            value={manufacturerFilter}
            onChange={(e) => setManufacturerFilter(e.target.value)}
          >
            <option value="all">{tx("filterAllManufacturers")}</option>
            {manufacturerOptions.map((mfg) => (
              <option key={mfg} value={mfg}>
                {mfg}
              </option>
            ))}
          </select>

          <select
            aria-label={tx("filterAllStatuses")}
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as "all" | "active" | "inactive")
            }
          >
            <option value="all">{tx("filterAllStatuses")}</option>
            <option value="active">{tx("active")}</option>
            <option value="inactive">{tx("inactive")}</option>
          </select>

          <select
            aria-label={tx("filterAllStock")}
            value={stockFilter}
            onChange={(e) =>
              setStockFilter(
                e.target.value as
                  | "all"
                  | "in_stock"
                  | "low_stock"
                  | "out_of_stock",
              )
            }
          >
            <option value="all">{tx("filterAllStock")}</option>
            <option value="in_stock">{tx("filterInStock")}</option>
            <option value="low_stock">{tx("filterLowStock")}</option>
            <option value="out_of_stock">{tx("filterOutOfStock")}</option>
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
              shown: filteredMedicines.length,
              total: medicines.length,
            })}
          </span>
        </div>

        {loading ? (
          <div className="medicine-empty">{tx("loading")}</div>
        ) : filteredMedicines.length === 0 ? (
          <div className="medicine-empty">
            <div><Pill size={27} /></div>
            <b>{tx("emptyTitle")}</b>
            <p>
              {hasActiveFilters
                ? tx("emptySearch")
                : tx("emptyDefault")}
            </p>
            {hasActiveFilters ? (
              <button
                type="button"
                className="sms-filter-clear"
                onClick={clearFilters}
              >
                {tx("clearFilters")}
              </button>
            ) : (
              canManage && (
                <button type="button" className="primary-btn" onClick={openAddForm}>
                  <Plus size={16} /> {tx("addFirst")}
                </button>
              )
            )}
          </div>
        ) : (
          <div className="medicine-table-wrap">
            <table className="medicine-table">
              <thead>
                <tr>
                  <th>{tx("colMedicine")}</th>
                  <th>{tx("colManufacturer")}</th>
                  <th>{tx("colCategory")}</th>
                  <th>{tx("colStock")}</th>
                  <th>{tx("colSku")}</th>
                  <th>{tx("colStatus")}</th>
                  {canManage && <th>{tx("colActions")}</th>}
                </tr>
              </thead>

              <tbody>
                {filteredMedicines.map((medicine) => (
                  <tr key={medicine.id}>
                    <td>
                      <div className="medicine-name-cell">
                        <div className="medicine-pill-icon"><Pill size={17} /></div>
                        <div>
                          <b>{medicine.name}</b>
                          <small>
                            {[
                              medicine.genericName,
                              medicine.strength,
                              medicine.schedule && medicine.schedule !== "OTC"
                                ? `Sch. ${medicine.schedule}`
                                : "",
                              isMedicinePrescriptionRequired(medicine)
                                ? tx("rxRequired")
                                : medicine.schedule &&
                                    requiresExplicitScheduleClassification(
                                      medicine.schedule,
                                    )
                                  ? tx("nonRxApproved")
                                  : "",
                              medicine.hsnCode ? `HSN ${medicine.hsnCode}` : "",
                              medicine.gstRateBps !== undefined
                                ? `GST ${formatGstRatePercent(medicine.gstRateBps)} ${medicine.gstInclusive ? tx("gstIncl") : tx("gstExcl")}`
                                : "",
                            ]
                              .filter(Boolean)
                              .join(" · ") || tx("noExtraDetails")}
                          </small>
                        </div>
                      </div>
                    </td>
                    <td>{medicine.manufacturer || "—"}</td>
                    <td>{medicine.category || "—"}</td>
                    <td className="tabular-nums">
                      {stockByMedicine.get(medicine.id) ?? 0} {tx("unitsShort")}
                    </td>
                    <td>{medicine.sku || "—"}</td>
                    <td>
                      <span className={`medicine-status ${medicine.status === "inactive" ? "inactive" : "active"}`}>
                        {medicine.status === "inactive" ? tx("inactive") : tx("active")}
                      </span>
                    </td>
                    {canManage && (
                      <td>
                        <div className="medicine-actions">
                          <button
                            type="button"
                            title={tx("editMedicine")}
                            aria-label={`${tx("editMedicine")}: ${medicine.name}`}
                            onClick={() => openEditForm(medicine)}
                          >
                            <Edit3 size={16} />
                          </button>
                          {canDelete && (
                            <button
                              type="button"
                              title={tx("deleteMedicine")}
                              aria-label={`${tx("deleteMedicine")}: ${medicine.name}`}
                              onClick={() => void handleDelete(medicine)}
                            >
                              <Trash2 size={16} />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {showForm && (
        <div className="medicine-modal-backdrop">
          <section
            ref={formDialogRef}
            className="medicine-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="medicine-form-title"
          >
            <div className="medicine-modal-heading">
              <div>
                <h2 id="medicine-form-title">
                  {editingId ? tx("editMedicine") : tx("addNewTitle")}
                </h2>
                <p>{tx("modalSubtitle")}</p>
              </div>

              <button
                type="button"
                className="medicine-close"
                aria-label={tx("closeForm")}
                onClick={() => setShowForm(false)}
              >
                <X size={19} />
              </button>
            </div>

            <form onSubmit={handleSave}>
              {duplicateMatches.length > 0 && (
                <div className="sms-dup-alert" role="status">
                  <strong>{tx("duplicateWarningTitle")}</strong>
                  {duplicateMatches.map(({ medicine: match, reason }) => (
                    <div className="sms-dup-alert-row" key={match.id}>
                      <span>
                        <b>{match.name}</b>
                        {match.strength ? ` ${match.strength}` : ""} ·{" "}
                        {reason === "barcode"
                          ? tx("duplicateMatchBarcode")
                          : tx("duplicateMatchName")}
                        {match.barcode ? ` (${match.barcode})` : ""}
                      </span>
                      <button
                        type="button"
                        className="sms-dup-edit-btn"
                        onClick={() => openEditForm(match)}
                      >
                        {tx("editExisting")}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <datalist id="sms-medicine-manufacturers">
                {manufacturerOptions.map((item) => (
                  <option key={item} value={item} />
                ))}
              </datalist>
              <datalist id="sms-medicine-categories">
                {categoryOptions.map((item) => (
                  <option key={item} value={item} />
                ))}
              </datalist>

              <div className="medicine-form-grid">
                <label>
                  {tx("fieldName")}
                  <input
                    required
                    value={form.name}
                    onChange={(e) => changeField("name", e.target.value)}
                    placeholder={tx("phName")}
                  />
                </label>

                <label>
                  {tx("fieldGeneric")}
                  <input
                    value={form.genericName}
                    onChange={(e) => changeField("genericName", e.target.value)}
                    placeholder={tx("phGeneric")}
                  />
                </label>

                <label>
                  {tx("fieldManufacturer")}
                  <input
                    list="sms-medicine-manufacturers"
                    value={form.manufacturer}
                    onChange={(e) => changeField("manufacturer", e.target.value)}
                    placeholder={tx("phManufacturer")}
                  />
                </label>

                <label>
                  {tx("fieldCategory")}
                  <input
                    list="sms-medicine-categories"
                    value={form.category}
                    onChange={(e) => changeField("category", e.target.value)}
                    placeholder={tx("phCategory")}
                  />
                </label>

                <label>
                  {tx("fieldDosage")}
                  <input
                    value={form.dosageForm}
                    onChange={(e) => changeField("dosageForm", e.target.value)}
                    placeholder={tx("phDosage")}
                  />
                </label>

                <label>
                  {tx("fieldStrength")}
                  <input
                    value={form.strength}
                    onChange={(e) => changeField("strength", e.target.value)}
                    placeholder={tx("phStrength")}
                  />
                </label>

                <label>
                  {tx("fieldPackSize")}
                  <input
                    value={form.packSize}
                    onChange={(e) => changeField("packSize", e.target.value)}
                    placeholder={tx("phPackSize")}
                  />
                </label>

                <label>
                  {tx("fieldSku")}
                  <input
                    value={form.sku}
                    onChange={(e) => changeField("sku", e.target.value)}
                    placeholder={tx("phSku")}
                  />
                </label>

                <label>
                  {tx("fieldBarcode")}
                  <input
                    value={form.barcode}
                    onChange={(e) => changeField("barcode", e.target.value)}
                    placeholder={tx("phBarcode")}
                  />
                </label>

                <label>
                  {tx("fieldStatus")}
                  <select
                    value={form.status}
                    onChange={(e) =>
                      changeField("status", e.target.value as "active" | "inactive")
                    }
                  >
                    <option value="active">{tx("active")}</option>
                    <option value="inactive">{tx("inactive")}</option>
                  </select>
                </label>

                <label>
                  {tx("fieldSchedule")}
                  <select
                    value={form.schedule}
                    onChange={(e) =>
                      changeField("schedule", e.target.value as DrugSchedule)
                    }
                  >
                    {SCHEDULE_VALUES.map((value) => (
                      <option key={value} value={value}>
                        {tx(SCHEDULE_KEY_MAP[value])}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  {tx("fieldHsn")}
                  <input
                    inputMode="numeric"
                    value={form.hsnCode}
                    onChange={(e) =>
                      changeField(
                        "hsnCode",
                        e.target.value.replace(/\D/g, "").slice(0, 8),
                      )
                    }
                    placeholder={tx("phHsn")}
                    maxLength={8}
                  />
                </label>

                <label>
                  {tx("fieldGstRate")}
                  <select
                    value={form.gstRateBps}
                    onChange={(e) => changeField("gstRateBps", e.target.value)}
                  >
                    <option value="">{tx("notConfigured")}</option>
                    {COMMON_GST_RATE_BPS.map((slab) => (
                      <option key={slab.bps} value={String(slab.bps)}>
                        {slab.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="medicine-checkbox">
                  <input
                    type="checkbox"
                    checked={form.gstInclusive}
                    onChange={(e) =>
                      changeField("gstInclusive", e.target.checked)
                    }
                  />
                  {tx("gstInclusiveLabel")}
                </label>

                <label className="medicine-checkbox">
                  <input
                    type="checkbox"
                    checked={
                      form.prescriptionRequired ||
                      isMandatoryPrescriptionSchedule(form.schedule)
                    }
                    disabled={
                      isMandatoryPrescriptionSchedule(form.schedule) ||
                      (requiresExplicitScheduleClassification(form.schedule) &&
                        form.prescriptionRequired &&
                        !canApproveClassificationExemption)
                    }
                    onChange={(e) =>
                      changeField("prescriptionRequired", e.target.checked)
                    }
                  />
                  {tx("rxRequiredLabel")}
                  {isMandatoryPrescriptionSchedule(form.schedule) &&
                    tx("rxMandatoryNote", { schedule: form.schedule })}
                  {requiresExplicitScheduleClassification(form.schedule) &&
                    form.prescriptionRequired &&
                    !canApproveClassificationExemption &&
                    tx("rxReviewNote")}
                </label>

                {requiresExplicitScheduleClassification(form.schedule) && (
                  <div className="medicine-policy-banner">
                    <strong>{tx("policyTitle", { schedule: form.schedule })}</strong>
                    {tx("policyBody", { schedule: form.schedule })}
                  </div>
                )}

                {(() => {
                  const editingExisting = editingId
                    ? medicines.find((m) => m.id === editingId)
                    : undefined;
                  const isDowngrade =
                    Boolean(editingExisting) &&
                    (getDrugScheduleRank(form.schedule) <
                      getDrugScheduleRank(editingExisting?.schedule) ||
                      (editingExisting
                        ? isMedicinePrescriptionRequired(editingExisting) &&
                          !form.prescriptionRequired
                        : false));
                  const needsReason =
                    (requiresExplicitScheduleClassification(form.schedule) &&
                      !form.prescriptionRequired) ||
                    isDowngrade;

                  return needsReason ? (
                    <label className="medicine-description">
                      {tx("fieldClassificationReason")}
                      <input
                        required
                        value={form.classificationDecisionReason}
                        onChange={(e) =>
                          changeField(
                            "classificationDecisionReason",
                            e.target.value,
                          )
                        }
                        placeholder={tx("phClassificationReason")}
                      />
                    </label>
                  ) : null;
                })()}

                <label className="medicine-description">
                  {tx("fieldDesc")}
                  <textarea
                    rows={3}
                    value={form.description}
                    onChange={(e) => changeField("description", e.target.value)}
                    placeholder={tx("phDesc")}
                  />
                </label>
              </div>

              {error && <div className="medicine-error" role="alert">{error}</div>}

              <div className="medicine-form-actions">
                <button
                  type="button"
                  className="medicine-cancel"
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
                    : editingId
                      ? tx("saveChanges")
                      : tx("addMedicine")}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDeleteMedicine)}
        title={tx("deleteMedicine")}
        message={
          pendingDeleteMedicine
            ? tx("confirmDeleteMsg", { name: pendingDeleteMedicine.name })
            : ""
        }
        confirmLabel={tx("deleteMedicine")}
        tone="danger"
        busy={deleting}
        onCancel={() => {
          if (!deleting) setPendingDeleteMedicine(null);
        }}
        onConfirm={() => {
          void confirmDeleteMedicine();
        }}
      />
    </div>
  );
}
