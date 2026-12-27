
import { useEffect, useMemo, useState } from "react";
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

import { useStoreAccess } from "./AccessGate";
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
import { COMMON_GST_RATE_BPS, formatGstRatePercent } from "../utils/gst";
import type { MedicineRecord } from "../types/domain";
import type { DrugSchedule } from "../types/complianceTypes";
import "./MedicinesPage.css";

const SCHEDULE_OPTIONS: Array<{ value: DrugSchedule; label: string }> = [
  { value: "OTC", label: "OTC / Non-scheduled" },
  { value: "G", label: "Schedule G (Medical supervision)" },
  { value: "C", label: "Schedule C (Biological / Special)" },
  { value: "C1", label: "Schedule C1 (Special products)" },
  { value: "H", label: "Schedule H (Rx only, 2-yr register)" },
  { value: "H1", label: "Schedule H1 (Restricted, 3-yr register)" },
  { value: "X", label: "Schedule X (Controlled, duplicate Rx)" },
];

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
  const tenantId = access.tenantId;

  const [medicines, setMedicines] = useState<MedicineRecord[]>([]);
  const [search, setSearch] = useState("");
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

  async function loadMedicines(term = "") {
    if (!tenantId) return;

    setLoading(true);
    setError("");

    try {
      const result = term.trim()
        ? await searchMedicines(tenantId, term)
        : await getMedicines(tenantId);

      setMedicines(result.sort((a, b) => a.name.localeCompare(b.name)));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load medicines.",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadMedicines();
  }, [tenantId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadMedicines(search);
    }, 250);

    return () => window.clearTimeout(timer);
  }, [search, tenantId]);

  const activeCount = useMemo(
    () => medicines.filter((item) => item.status !== "inactive").length,
    [medicines],
  );

  const inactiveCount = medicines.length - activeCount;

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

          setNotice("Medicine updated and activity recorded.");
        } catch {
          setNotice(
            "Medicine updated, but audit logging failed. Please review later.",
          );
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

          setNotice("Medicine added and activity recorded.");
        } catch {
          setNotice(
            "Medicine added, but audit logging failed. Please review later.",
          );
        }
      }

      setShowForm(false);
      setForm(emptyForm);
      setEditingId(null);
      await loadMedicines(search);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to save medicine.",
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

        setNotice("Medicine deleted and activity recorded.");
      } catch {
        setNotice(
          "Medicine deleted, but audit logging failed. Please review later.",
        );
      }

      await loadMedicines(search);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to delete medicine.",
      );
    } finally {
      setDeleting(false);
      setPendingDeleteMedicine(null);
    }
  }

  if (!tenantId) {
    return (
      <div className="panel">
        <h2>Store access unavailable</h2>
        <p>A verified store membership is required.</p>
      </div>
    );
  }

  return (
    <div className="medicines-page">
      <section className="medicines-heading">
        <div>
          <div className="medicines-eyebrow">INVENTORY MANAGEMENT</div>
          <h1>Medicines</h1>
          <p>Manage your pharmacy medicine catalog.</p>
        </div>

        {canManage && (
          <button className="primary-btn" onClick={openAddForm}>
            <Plus size={17} /> Add medicine
          </button>
        )}
      </section>

      <section className="medicine-summary">
        <article className="medicine-summary-card">
          <div className="medicine-summary-icon teal"><Pill /></div>
          <div>
            <small>Total medicines</small>
            <strong>{medicines.length}</strong>
          </div>
        </article>

        <article className="medicine-summary-card">
          <div className="medicine-summary-icon green"><Activity /></div>
          <div>
            <small>Active medicines</small>
            <strong>{activeCount}</strong>
          </div>
        </article>

        <article className="medicine-summary-card">
          <div className="medicine-summary-icon amber"><PackagePlus /></div>
          <div>
            <small>Inactive medicines</small>
            <strong>{inactiveCount}</strong>
          </div>
        </article>
      </section>

      {notice && <div className="medicine-notice">{notice}</div>}
      {error && <div className="medicine-error">{error}</div>}

      <section className="panel medicine-list-panel">
        <div className="medicine-toolbar">
          <div>
            <h2>Medicine catalog</h2>
            <p>Search and manage your registered medicines.</p>
          </div>

          <div className="medicine-search">
            <Search size={17} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search medicine, SKU, barcode..."
            />
          </div>
        </div>

        {loading ? (
          <div className="medicine-empty">Loading medicines...</div>
        ) : medicines.length === 0 ? (
          <div className="medicine-empty">
            <div><Pill size={27} /></div>
            <b>No medicines found</b>
            <p>
              {search
                ? "Try another search term."
                : "Add your first medicine to build the catalog."}
            </p>
            {canManage && !search && (
              <button className="primary-btn" onClick={openAddForm}>
                <Plus size={16} /> Add first medicine
              </button>
            )}
          </div>
        ) : (
          <div className="medicine-table-wrap">
            <table className="medicine-table">
              <thead>
                <tr>
                  <th>Medicine</th>
                  <th>Manufacturer</th>
                  <th>Category</th>
                  <th>SKU</th>
                  <th>Status</th>
                  {canManage && <th>Actions</th>}
                </tr>
              </thead>

              <tbody>
                {medicines.map((medicine) => (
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
                                ? "Rx Required"
                                : medicine.schedule &&
                                    requiresExplicitScheduleClassification(
                                      medicine.schedule,
                                    )
                                  ? "Non-Rx Approved"
                                  : "",
                              medicine.hsnCode ? `HSN ${medicine.hsnCode}` : "",
                              medicine.gstRateBps !== undefined
                                ? `GST ${formatGstRatePercent(medicine.gstRateBps)}${medicine.gstInclusive ? " incl." : " excl."}`
                                : "",
                            ]
                              .filter(Boolean)
                              .join(" · ") || "No additional details"}
                          </small>
                        </div>
                      </div>
                    </td>
                    <td>{medicine.manufacturer || "—"}</td>
                    <td>{medicine.category || "—"}</td>
                    <td>{medicine.sku || "—"}</td>
                    <td>
                      <span className={`medicine-status ${medicine.status === "inactive" ? "inactive" : "active"}`}>
                        {medicine.status === "inactive" ? "Inactive" : "Active"}
                      </span>
                    </td>
                    {canManage && (
                      <td>
                        <div className="medicine-actions">
                          <button
                            title="Edit medicine"
                            aria-label={`Edit ${medicine.name}`}
                            onClick={() => openEditForm(medicine)}
                          >
                            <Edit3 size={16} />
                          </button>
                          {canDelete && (
                            <button
                              title="Delete medicine"
                              aria-label={`Delete ${medicine.name}`}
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
                  {editingId ? "Edit medicine" : "Add new medicine"}
                </h2>
                <p>Enter the medicine details below.</p>
              </div>

              <button
                className="medicine-close"
                aria-label="Close form"
                onClick={() => setShowForm(false)}
              >
                <X size={19} />
              </button>
            </div>

            <form onSubmit={handleSave}>
              <div className="medicine-form-grid">
                <label>
                  Medicine name *
                  <input
                    required
                    value={form.name}
                    onChange={(e) => changeField("name", e.target.value)}
                    placeholder="e.g. Paracetamol"
                  />
                </label>

                <label>
                  Generic name
                  <input
                    value={form.genericName}
                    onChange={(e) => changeField("genericName", e.target.value)}
                    placeholder="e.g. Acetaminophen"
                  />
                </label>

                <label>
                  Manufacturer
                  <input
                    value={form.manufacturer}
                    onChange={(e) => changeField("manufacturer", e.target.value)}
                    placeholder="Manufacturer name"
                  />
                </label>

                <label>
                  Category
                  <input
                    value={form.category}
                    onChange={(e) => changeField("category", e.target.value)}
                    placeholder="e.g. Analgesic"
                  />
                </label>

                <label>
                  Dosage form
                  <input
                    value={form.dosageForm}
                    onChange={(e) => changeField("dosageForm", e.target.value)}
                    placeholder="Tablet, syrup, capsule..."
                  />
                </label>

                <label>
                  Strength
                  <input
                    value={form.strength}
                    onChange={(e) => changeField("strength", e.target.value)}
                    placeholder="e.g. 500 mg"
                  />
                </label>

                <label>
                  Pack size
                  <input
                    value={form.packSize}
                    onChange={(e) => changeField("packSize", e.target.value)}
                    placeholder="e.g. 10 tablets"
                  />
                </label>

                <label>
                  SKU / Medicine code
                  <input
                    value={form.sku}
                    onChange={(e) => changeField("sku", e.target.value)}
                    placeholder="Unique medicine code"
                  />
                </label>

                <label>
                  Barcode
                  <input
                    value={form.barcode}
                    onChange={(e) => changeField("barcode", e.target.value)}
                    placeholder="Barcode number"
                  />
                </label>

                <label>
                  Status
                  <select
                    value={form.status}
                    onChange={(e) =>
                      changeField("status", e.target.value as "active" | "inactive")
                    }
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </label>

                <label>
                  Drug Schedule
                  <select
                    value={form.schedule}
                    onChange={(e) =>
                      changeField("schedule", e.target.value as DrugSchedule)
                    }
                  >
                    {SCHEDULE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  HSN Code
                  <input
                    value={form.hsnCode}
                    onChange={(e) => changeField("hsnCode", e.target.value)}
                    placeholder="e.g. 3004 or 300490"
                    maxLength={8}
                  />
                </label>

                <label>
                  GST Rate
                  <select
                    value={form.gstRateBps}
                    onChange={(e) => changeField("gstRateBps", e.target.value)}
                  >
                    <option value="">Not configured</option>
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
                  Price / MRP is GST-inclusive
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
                  Prescription required
                  {isMandatoryPrescriptionSchedule(form.schedule) &&
                    ` (mandatory for Schedule ${form.schedule})`}
                  {requiresExplicitScheduleClassification(form.schedule) &&
                    form.prescriptionRequired &&
                    !canApproveClassificationExemption &&
                    " (owner/manager review required to mark non-Rx)"}
                </label>

                {requiresExplicitScheduleClassification(form.schedule) && (
                  <div className="medicine-policy-banner">
                    <strong>Schedule {form.schedule} Fail-Closed Policy:</strong>{" "}
                    Prescription is required by default. Only a store{" "}
                    <strong>Owner or Manager</strong> can classify Schedule{" "}
                    {form.schedule} as non-prescription (OTC) with a documented
                    reason.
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
                      Classification / Downgrade Reason *
                      <input
                        required
                        value={form.classificationDecisionReason}
                        onChange={(e) =>
                          changeField(
                            "classificationDecisionReason",
                            e.target.value,
                          )
                        }
                        placeholder="Document formulation / supervisor justification for non-Rx classification or schedule downgrade"
                      />
                    </label>
                  ) : null;
                })()}

                <label className="medicine-description">
                  Description
                  <textarea
                    rows={3}
                    value={form.description}
                    onChange={(e) => changeField("description", e.target.value)}
                    placeholder="Additional medicine information"
                  />
                </label>
              </div>

              {error && <div className="medicine-error">{error}</div>}

              <div className="medicine-form-actions">
                <button
                  type="button"
                  className="medicine-cancel"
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
                    : editingId
                      ? "Save changes"
                      : "Add medicine"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDeleteMedicine)}
        title="Delete medicine"
        message={
          pendingDeleteMedicine
            ? `Delete ${pendingDeleteMedicine.name}? This action cannot be undone.`
            : ""
        }
        confirmLabel="Delete medicine"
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
