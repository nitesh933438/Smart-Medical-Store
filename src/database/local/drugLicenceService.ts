import { localDb } from "./db";
import {
  assertActorMatchesSession,
  assertPermission,
  assertTenantAccess,
} from "./serviceAccess";
import { buildSyncOperation } from "./syncQueueService";
import { canManageDrugLicences } from "../../app/permissions";
import { IST_OFFSET_MS, tryIstDateKeyToNoonMs } from "../../utils/format";
import type { AuditLogRecord } from "../../types/domain";
import type {
  DrugLicenceCategory,
  DrugLicencePermittedActivity,
  DrugLicenceRecord,
  DrugLicenceStatus,
  DrugLicenceType,
  DrugSchedule,
  PharmacistVerificationStatus,
} from "../../types/complianceTypes";

export interface CreateDrugLicenceInput {
  tenantId: string;
  licenceNumber: string;
  category: DrugLicenceCategory;
  licenceType?: DrugLicenceType;
  permittedActivities?: DrugLicencePermittedActivity[];
  issuingAuthority: string;
  state: string;
  issueDate: string; // YYYY-MM-DD
  validUntil?: string;
  retentionFeeDueDate?: string;
  documentRef?: string;
  pharmacistName?: string;
  pharmacistRegNo?: string;
  pharmacistQualification?: string;
  pharmacistUserId?: string;
  authorizedDispenserIds?: string[];
  status?: DrugLicenceStatus;
  notes?: string;
  createdBy: string;
}

export interface UpdateDrugLicenceInput {
  licenceNumber?: string;
  category?: DrugLicenceCategory;
  licenceType?: DrugLicenceType;
  permittedActivities?: DrugLicencePermittedActivity[];
  issuingAuthority?: string;
  state?: string;
  issueDate?: string;
  validUntil?: string;
  retentionFeeDueDate?: string;
  documentRef?: string;
  pharmacistName?: string;
  pharmacistRegNo?: string;
  pharmacistQualification?: string;
  pharmacistUserId?: string;
  authorizedDispenserIds?: string[];
  status?: DrugLicenceStatus;
  notes?: string;
  updatedBy: string;
}

export const DRUG_LICENCE_CATEGORY_LABELS: Record<DrugLicenceCategory, string> = {
  form_20: "Form 20 (Retail — General)",
  form_21: "Form 21 (Retail — Sch. C & C1)",
  form_20B: "Form 20B (Wholesale — General)",
  form_21B: "Form 21B (Wholesale — Sch. C & C1)",
  form_20F: "Form 20F (Retail — Sch. X)",
  form_20G: "Form 20G (Wholesale — Sch. X)",
  other: "Other State Drug Licence",
};

function inferLicenceType(category: DrugLicenceCategory): DrugLicenceType {
  if (category === "form_20F" || category === "form_20G") return "restricted";
  if (category === "form_20B" || category === "form_21B") return "wholesale";
  return "retail";
}

function inferPermittedActivities(
  category: DrugLicenceCategory,
): DrugLicencePermittedActivity[] {
  switch (category) {
    case "form_20":
      return ["retail_general"];
    case "form_21":
      return ["retail_c_c1"];
    case "form_20B":
      return ["wholesale_general"];
    case "form_21B":
      return ["wholesale_c_c1"];
    case "form_20F":
      return ["retail_schedule_x"];
    case "form_20G":
      return ["wholesale_schedule_x"];
    default:
      return [];
  }
}

export function licenceCoversRetailSchedule(
  licence: DrugLicenceRecord,
  schedule: DrugSchedule,
): boolean {
  const activities =
    licence.permittedActivities && licence.permittedActivities.length > 0
      ? licence.permittedActivities
      : inferPermittedActivities(licence.category);

  if (schedule === "X") {
    return (
      licence.category === "form_20F" ||
      activities.includes("retail_schedule_x")
    );
  }
  if (schedule === "C" || schedule === "C1") {
    return (
      licence.category === "form_21" ||
      activities.includes("retail_c_c1")
    );
  }
  // Schedule H, H1 (and general retail) strictly require Form 20 or explicit retail_general activity.
  // Form 21 alone covers biologicals (Schedule C/C1) and MUST NOT qualify for Schedule H/H1.
  return (
    licence.category === "form_20" ||
    activities.includes("retail_general")
  );
}

/**
 * Pure compliance gate for dispensing Schedule H, H1, or X medicines.
 * - Requires an active/expiring-soon licence whose category/activity covers the schedule.
 * - Requires a manually verified pharmacist registration number.
 * - When `actor` is supplied, binds dispensing to the verified `pharmacistUserId`
 *   (or an explicitly listed `authorizedDispenserIds` supervision entry).
 *
 * Note: pharmacistVerificationStatus === "manually_verified" reflects owner/manager
 * manual verification against the State Pharmacy Council register — not an automated
 * government API check.
 */
export function evaluateLicenceForScheduleDispensing(
  licences: DrugLicenceRecord[],
  schedule: "H" | "H1" | "X",
  atDateMs = Date.now(),
  actor?: { userId: string; role?: string },
): {
  authorized: boolean;
  licence?: DrugLicenceRecord;
  reason?: string;
} {
  const matching = licences.filter((lic) =>
    licenceCoversRetailSchedule(lic, schedule),
  );

  if (matching.length === 0) {
    const needed = schedule === "X" ? "Form 20F (Retail Schedule X)" : "Form 20 (Retail General)";
    return {
      authorized: false,
      reason: `No ${needed} drug licence is registered for this store. Form 21 alone does not cover Schedule H/H1. Add an active licence in Compliance before dispensing Schedule ${schedule} medicines.`,
    };
  }

  const active = matching.filter((lic) => {
    const eff = computeEffectiveLicenceStatus(lic, atDateMs);
    return eff === "active" || eff === "expiring_soon";
  });

  if (active.length === 0) {
    return {
      authorized: false,
      reason: `The drug licence covering Schedule ${schedule} is expired, suspended, surrendered, or pending renewal.`,
    };
  }

  const verifiedWithPharmacist = active.filter(
    (lic) =>
      Boolean(lic.pharmacistRegNo?.trim()) &&
      lic.pharmacistVerificationStatus === "manually_verified",
  );

  if (verifiedWithPharmacist.length === 0) {
    const hasRegNo = active.some((lic) => Boolean(lic.pharmacistRegNo?.trim()));
    return {
      authorized: false,
      reason: hasRegNo
        ? `Registered pharmacist credentials on the active Schedule ${schedule} licence have not been manually verified by the owner/manager yet. Verify against the State Pharmacy Council register in Compliance → Drug Licences.`
        : `No registered pharmacist registration number is recorded on the active Schedule ${schedule} drug licence (Pharmacy Act 1948, Sec. 42).`,
    };
  }

  if (actor) {
    const bound = verifiedWithPharmacist.find((lic) => {
      if (!lic.pharmacistUserId?.trim()) return false;
      if (lic.pharmacistUserId.trim() === actor.userId) return true;
      return (lic.authorizedDispenserIds ?? []).includes(actor.userId);
    });
    if (!bound) {
      return {
        authorized: false,
        reason: `Authenticated user is not bound as the verified pharmacist (or an explicitly authorized supervised dispenser) on the active Schedule ${schedule} licence. Assign pharmacistUserId or authorizedDispenserIds and re-verify in Compliance → Drug Licences.`,
      };
    }
    return { authorized: true, licence: bound };
  }

  return { authorized: true, licence: verifiedWithPharmacist[0] };
}

function validateIsoDate(value: string, label: string): string {
  const clean = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    throw new Error(`${label} must be in YYYY-MM-DD format.`);
  }
  if (tryIstDateKeyToNoonMs(clean) === null) {
    throw new Error(`${label} is not a valid calendar date.`);
  }
  return clean;
}

function daysBetween(targetIso: string, nowMs: number): number {
  const [y, m, d] = targetIso.split("-").map(Number);
  const targetIstEndMs = Date.UTC(y, m - 1, d, 23, 59, 59, 999) - IST_OFFSET_MS;
  return Math.floor((targetIstEndMs - nowMs) / 86_400_000);
}

/**
 * Evaluates effective compliance status considering both legacy expiry dates
 * and Rule 63 5-year retention fee due dates.
 */
export function computeEffectiveLicenceStatus(
  licence: Pick<
    DrugLicenceRecord,
    "status" | "validUntil" | "retentionFeeDueDate"
  >,
  nowMs = Date.now(),
  alertDays = 60,
): DrugLicenceStatus {
  if (
    licence.status === "suspended" ||
    licence.status === "surrendered" ||
    licence.status === "renewal_pending"
  ) {
    return licence.status;
  }

  const datesToCheck = [licence.validUntil, licence.retentionFeeDueDate].filter(
    (d): d is string => Boolean(d && /^\d{4}-\d{2}-\d{2}$/.test(d)),
  );

  if (datesToCheck.length === 0) return licence.status;

  let minDays = Infinity;
  for (const iso of datesToCheck) {
    minDays = Math.min(minDays, daysBetween(iso, nowMs));
  }

  if (minDays < 0) return "expired";
  if (minDays <= alertDays) return "expiring_soon";
  return "active";
}

export async function getDrugLicences(
  tenantId: string,
): Promise<DrugLicenceRecord[]> {
  assertTenantAccess(tenantId, "Compliance", "view");
  const rows = await localDb.drugLicences
    .where("tenantId")
    .equals(tenantId)
    .toArray();
  return rows.sort((a, b) => b.createdAt - a.createdAt);
}

export async function getDrugLicenceAlerts(
  tenantId: string,
  nowMs = Date.now(),
  alertDays = 60,
) {
  const licences = await getDrugLicences(tenantId);
  return licences
    .map((licence) => {
      const effectiveStatus = computeEffectiveLicenceStatus(
        licence,
        nowMs,
        alertDays,
      );
      const dueDate =
        licence.validUntil && licence.retentionFeeDueDate
          ? licence.validUntil < licence.retentionFeeDueDate
            ? licence.validUntil
            : licence.retentionFeeDueDate
          : licence.validUntil || licence.retentionFeeDueDate;
      const daysRemaining = dueDate ? daysBetween(dueDate, nowMs) : null;
      return {
        licence,
        effectiveStatus,
        dueDate,
        daysRemaining,
      };
    })
    .filter(
      (item) =>
        item.effectiveStatus === "expired" ||
        item.effectiveStatus === "expiring_soon" ||
        item.effectiveStatus === "renewal_pending" ||
        item.effectiveStatus === "suspended",
    )
    .sort((a, b) => (a.daysRemaining ?? 9999) - (b.daysRemaining ?? 9999));
}

export async function addDrugLicence(
  input: CreateDrugLicenceInput,
): Promise<DrugLicenceRecord> {
  const access = assertTenantAccess(input.tenantId, "Compliance", "manage");
  assertPermission(
    canManageDrugLicences(access.role),
    "Only the store owner or manager can manage drug licences.",
  );
  assertActorMatchesSession(access, input.createdBy, "drug licence creation");

  const licenceNumber = input.licenceNumber.trim().toUpperCase();
  if (!licenceNumber) throw new Error("Drug licence number is required.");
  const issuingAuthority = input.issuingAuthority.trim();
  if (!issuingAuthority) throw new Error("Issuing authority is required.");
  const state = input.state.trim();
  if (!state) throw new Error("State is required.");

  const issueDate = validateIsoDate(input.issueDate, "Issue date");
  const validUntil = input.validUntil?.trim()
    ? validateIsoDate(input.validUntil, "Valid until date")
    : undefined;
  const retentionFeeDueDate = input.retentionFeeDueDate?.trim()
    ? validateIsoDate(input.retentionFeeDueDate, "Retention fee due date")
    : undefined;

  if (validUntil && validUntil < issueDate) {
    throw new Error("Valid until date cannot be earlier than issue date.");
  }

  const now = Date.now();
  const baseStatus = input.status ?? "active";
  if (baseStatus === "active" || baseStatus === "expiring_soon") {
    const effCheck = computeEffectiveLicenceStatus(
      {
        status: baseStatus,
        validUntil,
        retentionFeeDueDate,
      },
      now,
    );
    if (effCheck === "expired") {
      throw new Error(
        "Cannot create an active drug licence whose validity or retention fee due date is already in the past.",
      );
    }
  }
  const cleanAuthorizedDispensers = input.authorizedDispenserIds
    ? [...new Set(input.authorizedDispenserIds.map((id) => id.trim()).filter(Boolean))]
    : undefined;
  const record: DrugLicenceRecord = {
    id: crypto.randomUUID(),
    tenantId: access.tenantId,
    licenceNumber,
    category: input.category,
    licenceType: input.licenceType ?? inferLicenceType(input.category),
    permittedActivities:
      input.permittedActivities && input.permittedActivities.length > 0
        ? [...new Set(input.permittedActivities)]
        : inferPermittedActivities(input.category),
    issuingAuthority,
    state,
    issueDate,
    validUntil,
    retentionFeeDueDate,
    documentRef: input.documentRef?.trim() || undefined,
    pharmacistName: input.pharmacistName?.trim() || undefined,
    pharmacistRegNo: input.pharmacistRegNo?.trim() || undefined,
    pharmacistQualification: input.pharmacistQualification?.trim() || undefined,
    pharmacistUserId: input.pharmacistUserId?.trim() || undefined,
    authorizedDispenserIds: cleanAuthorizedDispensers,
    // Always default to "unverified" — merely typing a registration number never implies council verification.
    pharmacistVerificationStatus: "unverified",
    status: baseStatus,
    notes: input.notes?.trim() || undefined,
    createdAt: now,
    updatedAt: now,
    createdBy: access.userId,
    updatedBy: access.userId,
  };

  const audit: AuditLogRecord = {
    id: crypto.randomUUID(),
    tenantId: access.tenantId,
    entity: "drug_licence",
    entityId: record.id,
    action: "create",
    description: `Added drug licence ${record.licenceNumber} (${DRUG_LICENCE_CATEGORY_LABELS[record.category]}).`,
    performedBy: access.userId,
    performedByName: access.role,
    createdAt: now,
    metadata: {
      licenceNumber: record.licenceNumber,
      category: record.category,
      status: record.status,
    },
  };

  await localDb.transaction(
    "rw",
    localDb.drugLicences,
    localDb.auditLogs,
    localDb.syncQueue,
    async () => {
      const existing = await localDb.drugLicences
        .where("tenantId")
        .equals(access.tenantId)
        .filter((l) => l.licenceNumber === licenceNumber)
        .first();
      if (existing) {
        throw new Error(`Drug licence ${licenceNumber} already exists.`);
      }

      await localDb.drugLicences.add(record);
      await localDb.auditLogs.add(audit);
      await localDb.syncQueue.bulkAdd([
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "drugLicence",
          recordId: record.id,
          operation: "create",
          payload: record,
          actorId: access.userId,
          createdAt: now,
        }),
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "auditLog",
          recordId: audit.id,
          operation: "create",
          payload: audit,
          actorId: access.userId,
          createdAt: now,
        }),
      ]);
    },
  );

  return record;
}

export async function updateDrugLicence(
  tenantId: string,
  licenceId: string,
  changes: UpdateDrugLicenceInput,
): Promise<DrugLicenceRecord> {
  const access = assertTenantAccess(tenantId, "Compliance", "manage");
  assertPermission(
    canManageDrugLicences(access.role),
    "Only the store owner or manager can update drug licences.",
  );
  assertActorMatchesSession(access, changes.updatedBy, "drug licence update");

  const now = Date.now();
  let updated!: DrugLicenceRecord;

  await localDb.transaction(
    "rw",
    localDb.drugLicences,
    localDb.auditLogs,
    localDb.syncQueue,
    async () => {
      const existing = await localDb.drugLicences.get(licenceId);
      if (!existing || existing.tenantId !== access.tenantId) {
        throw new Error("Drug licence not found in this store.");
      }

      const nextIssue = changes.issueDate
        ? validateIsoDate(changes.issueDate, "Issue date")
        : existing.issueDate;
      const nextValidUntil =
        changes.validUntil !== undefined
          ? changes.validUntil.trim()
            ? validateIsoDate(changes.validUntil, "Valid until date")
            : undefined
          : existing.validUntil;
      const nextRetention =
        changes.retentionFeeDueDate !== undefined
          ? changes.retentionFeeDueDate.trim()
            ? validateIsoDate(
                changes.retentionFeeDueDate,
                "Retention fee due date",
              )
            : undefined
          : existing.retentionFeeDueDate;

      if (nextValidUntil && nextValidUntil < nextIssue) {
        throw new Error("Valid until date cannot be earlier than issue date.");
      }

      const nextCategory = changes.category ?? existing.category;
      const statusChanged =
        changes.status !== undefined && changes.status !== existing.status;

      // Prevent silently reactivating a licence whose expiry or retention fee due date is already in the past.
      if (changes.status === "active" || changes.status === "expiring_soon") {
        const effCheck = computeEffectiveLicenceStatus(
          {
            status: changes.status,
            validUntil: nextValidUntil,
            retentionFeeDueDate: nextRetention,
          },
          now,
        );
        if (effCheck === "expired") {
          throw new Error(
            "Cannot mark this drug licence as active while its validity or retention fee due date is in the past. Update the validity/retention date first.",
          );
        }
      }

      const nextRegNo =
        changes.pharmacistRegNo !== undefined
          ? changes.pharmacistRegNo.trim() || undefined
          : existing.pharmacistRegNo;
      const nextQualification =
        changes.pharmacistQualification !== undefined
          ? changes.pharmacistQualification.trim() || undefined
          : existing.pharmacistQualification;
      const nextPharmacistUserId =
        changes.pharmacistUserId !== undefined
          ? changes.pharmacistUserId.trim() || undefined
          : existing.pharmacistUserId;
      const nextAuthorizedDispensers =
        changes.authorizedDispenserIds !== undefined
          ? [
              ...new Set(
                changes.authorizedDispenserIds
                  .map((id) => id.trim())
                  .filter(Boolean),
              ),
            ]
          : existing.authorizedDispenserIds;
      const credentialsChanged =
        nextRegNo !== existing.pharmacistRegNo ||
        nextQualification !== existing.pharmacistQualification ||
        nextPharmacistUserId !== existing.pharmacistUserId;

      const nextLicenceNumber =
        changes.licenceNumber?.trim().toUpperCase() || existing.licenceNumber;
      if (nextLicenceNumber !== existing.licenceNumber) {
        const duplicateLicence = await localDb.drugLicences
          .where("tenantId")
          .equals(access.tenantId)
          .filter(
            (item) =>
              item.id !== licenceId &&
              item.licenceNumber.trim().toUpperCase() === nextLicenceNumber,
          )
          .first();
        if (duplicateLicence) {
          throw new Error(`Drug licence ${nextLicenceNumber} already exists.`);
        }
      }

      updated = {
        ...existing,
        licenceNumber: nextLicenceNumber,
        category: nextCategory,
        licenceType: changes.licenceType ?? inferLicenceType(nextCategory),
        permittedActivities:
          changes.permittedActivities && changes.permittedActivities.length > 0
            ? [...new Set(changes.permittedActivities)]
            : changes.category
              ? inferPermittedActivities(nextCategory)
              : existing.permittedActivities ??
                inferPermittedActivities(nextCategory),
        issuingAuthority:
          changes.issuingAuthority?.trim() || existing.issuingAuthority,
        state: changes.state?.trim() || existing.state,
        issueDate: nextIssue,
        validUntil: nextValidUntil,
        retentionFeeDueDate: nextRetention,
        documentRef:
          changes.documentRef !== undefined
            ? changes.documentRef.trim() || undefined
            : existing.documentRef,
        pharmacistName:
          changes.pharmacistName !== undefined
            ? changes.pharmacistName.trim() || undefined
            : existing.pharmacistName,
        pharmacistRegNo: nextRegNo,
        pharmacistQualification: nextQualification,
        pharmacistUserId: nextPharmacistUserId,
        authorizedDispenserIds: nextAuthorizedDispensers,
        // Changing registration number, qualification, or bound user ID resets manual verification status.
        pharmacistVerificationStatus: credentialsChanged
          ? "unverified"
          : existing.pharmacistVerificationStatus ?? "unverified",
        pharmacistVerifiedAt: credentialsChanged
          ? undefined
          : existing.pharmacistVerifiedAt,
        pharmacistVerifiedBy: credentialsChanged
          ? undefined
          : existing.pharmacistVerifiedBy,
        pharmacistVerificationNote: credentialsChanged
          ? undefined
          : existing.pharmacistVerificationNote,
        status: changes.status ?? existing.status,
        notes:
          changes.notes !== undefined
            ? changes.notes.trim() || undefined
            : existing.notes,
        updatedAt: now,
        updatedBy: access.userId,
      };

      const audit: AuditLogRecord = {
        id: crypto.randomUUID(),
        tenantId: access.tenantId,
        entity: "drug_licence",
        entityId: updated.id,
        action: statusChanged ? "licence_status" : "update",
        description: statusChanged
          ? `Drug licence ${updated.licenceNumber} status changed from ${existing.status} to ${updated.status}.`
          : `Updated drug licence ${updated.licenceNumber}.`,
        performedBy: access.userId,
        performedByName: access.role,
        createdAt: now,
        metadata: {
          licenceNumber: updated.licenceNumber,
          previousStatus: existing.status,
          newStatus: updated.status,
          validUntil: updated.validUntil,
          retentionFeeDueDate: updated.retentionFeeDueDate,
        },
      };

      await localDb.drugLicences.put(updated);
      await localDb.auditLogs.add(audit);
      await localDb.syncQueue.bulkAdd([
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "drugLicence",
          recordId: updated.id,
          operation: "update",
          payload: updated,
          actorId: access.userId,
          createdAt: now,
        }),
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "auditLog",
          recordId: audit.id,
          operation: "create",
          payload: audit,
          actorId: access.userId,
          createdAt: now,
        }),
      ]);
    },
  );

  return updated;
}

/**
 * Records an explicit owner/manager manual verification decision for the
 * registered pharmacist listed on a drug licence. Does NOT claim automated
 * State Pharmacy Council verification.
 */
export async function verifyDrugLicencePharmacist(
  tenantId: string,
  licenceId: string,
  verificationStatus: PharmacistVerificationStatus,
  note: string,
  actorId: string,
  options?: {
    pharmacistUserId?: string;
    authorizedDispenserIds?: string[];
  },
): Promise<DrugLicenceRecord> {
  const access = assertTenantAccess(tenantId, "Compliance", "manage");
  assertPermission(
    canManageDrugLicences(access.role),
    "Only the store owner or manager can verify pharmacist credentials.",
  );
  assertActorMatchesSession(access, actorId, "pharmacist verification");

  const cleanNote = note.trim();
  if (!cleanNote) {
    throw new Error(
      "Record a brief verification note (e.g., checked State Pharmacy Council register / certificate copy).",
    );
  }

  const now = Date.now();
  let updated!: DrugLicenceRecord;

  await localDb.transaction(
    "rw",
    localDb.drugLicences,
    localDb.auditLogs,
    localDb.syncQueue,
    async () => {
      const existing = await localDb.drugLicences.get(licenceId);
      if (!existing || existing.tenantId !== access.tenantId) {
        throw new Error("Drug licence not found in this store.");
      }
      if (!existing.pharmacistRegNo?.trim()) {
        throw new Error(
          "Add a pharmacist registration number before verifying credentials.",
        );
      }

      const nextPharmacistUserId =
        options?.pharmacistUserId?.trim() || existing.pharmacistUserId;
      const nextAuthorizedDispensers =
        options?.authorizedDispenserIds !== undefined
          ? [
              ...new Set(
                options.authorizedDispenserIds
                  .map((id) => id.trim())
                  .filter(Boolean),
              ),
            ]
          : existing.authorizedDispenserIds;

      updated = {
        ...existing,
        pharmacistUserId: nextPharmacistUserId,
        authorizedDispenserIds: nextAuthorizedDispensers,
        pharmacistVerificationStatus: verificationStatus,
        pharmacistVerifiedAt:
          verificationStatus === "manually_verified" ||
          verificationStatus === "rejected"
            ? now
            : undefined,
        pharmacistVerifiedBy:
          verificationStatus === "manually_verified" ||
          verificationStatus === "rejected"
            ? access.userId
            : undefined,
        pharmacistVerificationNote: cleanNote,
        updatedAt: now,
        updatedBy: access.userId,
      };

      const audit: AuditLogRecord = {
        id: crypto.randomUUID(),
        tenantId: access.tenantId,
        entity: "drug_licence",
        entityId: updated.id,
        action: "approve",
        description: `Manual pharmacist verification for ${updated.licenceNumber} (${updated.pharmacistRegNo}): ${verificationStatus}. ${cleanNote}`,
        performedBy: access.userId,
        performedByName: access.role,
        createdAt: now,
        metadata: {
          licenceNumber: updated.licenceNumber,
          pharmacistRegNo: updated.pharmacistRegNo,
          verificationStatus,
          note: cleanNote,
          manualVerificationOnly: true,
        },
      };

      await localDb.drugLicences.put(updated);
      await localDb.auditLogs.add(audit);
      await localDb.syncQueue.bulkAdd([
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "drugLicence",
          recordId: updated.id,
          operation: "update",
          payload: updated,
          actorId: access.userId,
          createdAt: now,
        }),
        buildSyncOperation({
          tenantId: access.tenantId,
          entity: "auditLog",
          recordId: audit.id,
          operation: "create",
          payload: audit,
          actorId: access.userId,
          createdAt: now,
        }),
      ]);
    },
  );

  return updated;
}

