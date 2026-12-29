import Dexie, { type Table } from "dexie";
import { canManagePage } from "../../app/permissions";
import type { StoreRole } from "../../types/domain";
import type { PreparedSaleBundle, StableSaleIds } from "./salesService";

export const RESTRICTED_RECOVERY_EVENT = "sms-restricted-recovery-changed";

export interface PendingRestrictedRecoveryRecord {
  id: string;
  tenantId: string;
  userId: string;
  invoiceNumber: string;
  bundle: PreparedSaleBundle;
  stableIds: StableSaleIds;
  lastError?: string;
  recoveryAttempts: number;
  createdAt: number;
  updatedAt: number;
}

export interface VolatileRestrictedRecoveryRecord {
  id: string;
  tenantId: string;
  userId: string;
  invoiceNumber: string;
  bundle: PreparedSaleBundle;
  stableIds: StableSaleIds;
  recoveryError: string;
  localError?: string;
  recoveryAttempts: number;
  createdAt: number;
  updatedAt: number;
}

/**
 * Sanitized recovery lock summary safe to surface on a shared terminal
 * without exposing patient, doctor, or prescription PII to unauthorized users.
 */
export interface RestrictedRecoveryLockSummary {
  id: string;
  tenantId: string;
  userId: string;
  invoiceNumber: string;
  source: "durable" | "volatile";
  canCurrentUserRecover: boolean;
  isSupervisorRecovery: boolean;
  recoveryAttempts: number;
  lastError?: string;
  createdAt: number;
  updatedAt: number;
}

export interface PendingRecoveryTerminalState {
  recoverableDurable: PendingRestrictedRecoveryRecord[];
  recoverableVolatile: VolatileRestrictedRecoveryRecord[];
  summaries: RestrictedRecoveryLockSummary[];
  blockedByOtherUserCount: number;
  volatileCount: number;
  recoveryDbError?: string;
}

class SmartMedicalRecoveryDB extends Dexie {
  pendingRestrictedRecoveries!: Table<PendingRestrictedRecoveryRecord, string>;

  constructor(databaseName = "SmartMedicalRecoveryDB") {
    super(databaseName);
    this.version(1).stores({
      pendingRestrictedRecoveries:
        "id, tenantId, userId, [tenantId+userId], createdAt, updatedAt",
    });
  }
}

export const recoveryDb = new SmartMedicalRecoveryDB();

const volatileRecoveries = new Map<string, VolatileRestrictedRecoveryRecord>();

export function notifyRestrictedRecoveryChanged(): void {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") {
    return;
  }
  try {
    window.dispatchEvent(new CustomEvent(RESTRICTED_RECOVERY_EVENT));
  } catch {
    // Ignore event dispatch failures in non-browser environments.
  }
}

export function canActorRecoverRecord(
  recordTenantId: string,
  recordUserId: string,
  actorTenantId: string,
  actorUserId: string,
  actorRole: StoreRole | null,
): boolean {
  if (!actorTenantId.trim() || !actorUserId.trim() || !actorRole) return false;
  if (recordTenantId !== actorTenantId) return false;
  if (recordUserId === actorUserId && canManagePage(actorRole, "New Sale")) {
    return true;
  }
  return actorRole === "owner" || actorRole === "manager";
}

export function registerVolatileRestrictedRecovery(input: {
  tenantId: string;
  userId: string;
  bundle: PreparedSaleBundle;
  stableIds: StableSaleIds;
  recoveryError: string;
  localError?: string;
}): VolatileRestrictedRecoveryRecord {
  const now = Date.now();
  const saleId = input.bundle.sale.id;
  const existing = volatileRecoveries.get(saleId);
  const record: VolatileRestrictedRecoveryRecord = {
    id: saleId,
    tenantId: input.tenantId,
    userId: input.userId,
    invoiceNumber: input.bundle.sale.invoiceNumber,
    bundle: input.bundle,
    stableIds: input.stableIds,
    recoveryError: input.recoveryError,
    localError: input.localError ?? existing?.localError,
    recoveryAttempts: existing?.recoveryAttempts ?? 0,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  volatileRecoveries.set(saleId, record);
  notifyRestrictedRecoveryChanged();
  return record;
}

export function markVolatileRestrictedRecoveryAttemptFailed(
  saleId: string,
  localError: string,
): void {
  const existing = volatileRecoveries.get(saleId);
  if (!existing) return;
  volatileRecoveries.set(saleId, {
    ...existing,
    localError,
    recoveryAttempts: (existing.recoveryAttempts ?? 0) + 1,
    updatedAt: Date.now(),
  });
  notifyRestrictedRecoveryChanged();
}

export function getVolatileRestrictedRecoveries(
  tenantId?: string,
  userId?: string,
): VolatileRestrictedRecoveryRecord[] {
  const rows = Array.from(volatileRecoveries.values()).filter((row) => {
    if (tenantId?.trim() && row.tenantId !== tenantId) return false;
    if (userId?.trim() && row.userId !== userId) return false;
    return true;
  });
  return rows.sort((a, b) => a.createdAt - b.createdAt);
}

export function getVolatileRestrictedRecoveryById(
  saleId: string,
): VolatileRestrictedRecoveryRecord | undefined {
  if (!saleId.trim()) return undefined;
  return volatileRecoveries.get(saleId);
}

export function clearVolatileRestrictedRecovery(saleId: string): void {
  if (!saleId.trim()) return;
  if (volatileRecoveries.delete(saleId)) {
    notifyRestrictedRecoveryChanged();
  }
}

export function clearAllVolatileRestrictedRecoveries(): void {
  if (volatileRecoveries.size === 0) return;
  volatileRecoveries.clear();
  notifyRestrictedRecoveryChanged();
}

export async function savePendingRestrictedRecovery(input: {
  tenantId: string;
  userId: string;
  bundle: PreparedSaleBundle;
  stableIds: StableSaleIds;
  lastError?: string;
}): Promise<PendingRestrictedRecoveryRecord> {
  const now = Date.now();
  const saleId = input.bundle.sale.id;
  const existing = await recoveryDb.pendingRestrictedRecoveries.get(saleId);
  const record: PendingRestrictedRecoveryRecord = {
    id: saleId,
    tenantId: input.tenantId,
    userId: input.userId,
    invoiceNumber: input.bundle.sale.invoiceNumber,
    bundle: input.bundle,
    stableIds: input.stableIds,
    lastError: input.lastError ?? existing?.lastError,
    recoveryAttempts: existing?.recoveryAttempts ?? 0,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  await recoveryDb.pendingRestrictedRecoveries.put(record);
  notifyRestrictedRecoveryChanged();
  return record;
}

export async function markRestrictedRecoveryAttemptFailed(
  saleId: string,
  errorMessage: string,
): Promise<void> {
  const existing = await recoveryDb.pendingRestrictedRecoveries.get(saleId);
  if (!existing) return;
  await recoveryDb.pendingRestrictedRecoveries.put({
    ...existing,
    lastError: errorMessage,
    recoveryAttempts: (existing.recoveryAttempts ?? 0) + 1,
    updatedAt: Date.now(),
  });
  notifyRestrictedRecoveryChanged();
}

export async function getPendingRestrictedRecoveries(
  tenantId: string,
  userId?: string,
): Promise<PendingRestrictedRecoveryRecord[]> {
  if (!tenantId.trim()) return [];
  const rows = userId?.trim()
    ? await recoveryDb.pendingRestrictedRecoveries
        .where("[tenantId+userId]")
        .equals([tenantId, userId])
        .toArray()
    : await recoveryDb.pendingRestrictedRecoveries
        .where("tenantId")
        .equals(tenantId)
        .toArray();
  return rows.sort((a, b) => a.createdAt - b.createdAt);
}

export async function getPendingRestrictedRecoveryById(
  saleId: string,
): Promise<PendingRestrictedRecoveryRecord | undefined> {
  if (!saleId.trim()) return undefined;
  return recoveryDb.pendingRestrictedRecoveries.get(saleId);
}

export async function deletePendingRestrictedRecovery(saleId: string): Promise<void> {
  if (!saleId.trim()) return;
  await recoveryDb.pendingRestrictedRecoveries.delete(saleId);
  notifyRestrictedRecoveryChanged();
}

export async function getPendingRecoveryTerminalState(
  tenantId: string,
  actorUserId: string,
  actorRole: StoreRole | null,
): Promise<PendingRecoveryTerminalState> {
  let durableRows: PendingRestrictedRecoveryRecord[] = [];
  let recoveryDbError: string | undefined;

  if (tenantId.trim()) {
    try {
      durableRows = await getPendingRestrictedRecoveries(tenantId);
    } catch (err) {
      recoveryDbError =
        err instanceof Error
          ? err.message
          : "Unable to read durable recovery database.";
    }
  }

  const volatileRows = getVolatileRestrictedRecoveries(tenantId);
  const volatileIds = new Set(volatileRows.map((v) => v.id));

  const recoverableDurable: PendingRestrictedRecoveryRecord[] = [];
  const recoverableVolatile: VolatileRestrictedRecoveryRecord[] = [];
  const summaries: RestrictedRecoveryLockSummary[] = [];
  let blockedByOtherUserCount = 0;

  for (const vol of volatileRows) {
    const canRecover = canActorRecoverRecord(
      vol.tenantId,
      vol.userId,
      tenantId,
      actorUserId,
      actorRole,
    );
    if (canRecover) {
      recoverableVolatile.push(vol);
    } else {
      blockedByOtherUserCount += 1;
    }
    summaries.push({
      id: vol.id,
      tenantId: vol.tenantId,
      userId: vol.userId,
      invoiceNumber: vol.invoiceNumber,
      source: "volatile",
      canCurrentUserRecover: canRecover,
      isSupervisorRecovery: canRecover && vol.userId !== actorUserId,
      recoveryAttempts: vol.recoveryAttempts,
      lastError: vol.localError || vol.recoveryError,
      createdAt: vol.createdAt,
      updatedAt: vol.updatedAt,
    });
  }

  for (const rec of durableRows) {
    if (volatileIds.has(rec.id)) continue;
    const canRecover = canActorRecoverRecord(
      rec.tenantId,
      rec.userId,
      tenantId,
      actorUserId,
      actorRole,
    );
    if (canRecover) {
      recoverableDurable.push(rec);
    } else {
      blockedByOtherUserCount += 1;
    }
    summaries.push({
      id: rec.id,
      tenantId: rec.tenantId,
      userId: rec.userId,
      invoiceNumber: rec.invoiceNumber,
      source: "durable",
      canCurrentUserRecover: canRecover,
      isSupervisorRecovery: canRecover && rec.userId !== actorUserId,
      recoveryAttempts: rec.recoveryAttempts,
      lastError: rec.lastError,
      createdAt: rec.createdAt,
      updatedAt: rec.updatedAt,
    });
  }

  return {
    recoverableDurable,
    recoverableVolatile,
    summaries: summaries.sort((a, b) => a.createdAt - b.createdAt),
    blockedByOtherUserCount,
    volatileCount: volatileRows.length,
    recoveryDbError,
  };
}

export type SignOutRecoveryReasonCode =
  | "RECOVERY_VOLATILE_BLOCKED"
  | "RECOVERY_STORE_UNAVAILABLE"
  | "RECOVERY_LOCAL_PENDING"
  | "RECOVERY_OTHER_USER_PENDING"
  | "RECOVERY_CONTEXT_MISSING_PENDING";

export interface SignOutRecoveryCheckResult {
  blocked: boolean;
  warningOnly: boolean;
  reason?: string;
  reasonCode?: SignOutRecoveryReasonCode;
  reasonParams?: Record<string, string | number>;
  volatileCount: number;
  recoverableCount: number;
  otherUserCount: number;
}

export async function hasBlockingPendingRecoveryForSignOut(opts?: {
  tenantId?: string;
  userId?: string;
  role?: StoreRole | null;
}): Promise<SignOutRecoveryCheckResult> {
  const allVolatile = getVolatileRestrictedRecoveries();
  if (allVolatile.length > 0) {
    const invoices = allVolatile.map((v) => v.invoiceNumber).join(", ");
    return {
      blocked: true,
      warningOnly: false,
      reason: `CLOUD COMMITTED — LOCAL RECOVERY REQUIRED: ${allVolatile.length} restricted sale(s) (${invoices}) exist only in memory because IndexedDB recovery storage failed. Recover locally before signing out or closing this tab.`,
      reasonCode: "RECOVERY_VOLATILE_BLOCKED",
      reasonParams: { count: allVolatile.length, invoices },
      volatileCount: allVolatile.length,
      recoverableCount: allVolatile.length,
      otherUserCount: 0,
    };
  }

  let allDurable: PendingRestrictedRecoveryRecord[];
  try {
    allDurable = opts?.tenantId?.trim()
      ? await getPendingRestrictedRecoveries(opts.tenantId)
      : await recoveryDb.pendingRestrictedRecoveries.toArray();
  } catch (err) {
    console.error("[restrictedRecoveryStore.signOutCheck]", err);
    const msg = err instanceof Error ? err.message : "Recovery store unavailable";
    return {
      blocked: true,
      warningOnly: false,
      reason: `Unable to verify local recovery queue (${msg}). Resolve recovery status before signing out.`,
      reasonCode: "RECOVERY_STORE_UNAVAILABLE",
      volatileCount: 0,
      recoverableCount: 0,
      otherUserCount: 0,
    };
  }

  if (allDurable.length === 0) {
    return {
      blocked: false,
      warningOnly: false,
      volatileCount: 0,
      recoverableCount: 0,
      otherUserCount: 0,
    };
  }

  if (opts?.tenantId?.trim() && opts?.userId?.trim()) {
    const cleanTenantId = opts.tenantId.trim();
    const cleanUserId = opts.userId.trim();
    const hasVerifiedRole = Boolean(opts.role);
    const ownedByActor = allDurable.filter(
      (r) => r.tenantId === cleanTenantId && r.userId === cleanUserId,
    );

    if (!hasVerifiedRole) {
      if (ownedByActor.length > 0) {
        return {
          blocked: true,
          warningOnly: false,
          reason: `Complete local save recovery for cloud-committed invoice ${ownedByActor[0].invoiceNumber} before signing out.`,
          reasonCode: "RECOVERY_LOCAL_PENDING",
          reasonParams: { invoice: ownedByActor[0].invoiceNumber },
          volatileCount: 0,
          recoverableCount: ownedByActor.length,
          otherUserCount: allDurable.length - ownedByActor.length,
        };
      }
      return {
        blocked: true,
        warningOnly: false,
        reason: `${allDurable.length} pending cloud-committed sale recovery record(s) exist on this device and your role context could not be verified. Unlock and restore store access before signing out.`,
        reasonCode: "RECOVERY_CONTEXT_MISSING_PENDING",
        reasonParams: { count: allDurable.length },
        volatileCount: 0,
        recoverableCount: allDurable.length,
        otherUserCount: 0,
      };
    }

    const recoverable = allDurable.filter((r) =>
      canActorRecoverRecord(
        r.tenantId,
        r.userId,
        cleanTenantId,
        cleanUserId,
        opts.role ?? null,
      ),
    );
    const otherUserCount = allDurable.length - recoverable.length;
    if (recoverable.length > 0) {
      return {
        blocked: true,
        warningOnly: false,
        reason: `Complete local save recovery for cloud-committed invoice ${recoverable[0].invoiceNumber} before signing out.`,
        reasonCode: "RECOVERY_LOCAL_PENDING",
        reasonParams: { invoice: recoverable[0].invoiceNumber },
        volatileCount: 0,
        recoverableCount: recoverable.length,
        otherUserCount,
      };
    }
    return {
      blocked: false,
      warningOnly: true,
      reason: `${otherUserCount} unresolved cloud-committed sale recovery record(s) belong to another user on this terminal. Sign out to let the original pharmacist or an owner/manager sign in and recover them?`,
      reasonCode: "RECOVERY_OTHER_USER_PENDING",
      reasonParams: { count: otherUserCount },
      volatileCount: 0,
      recoverableCount: 0,
      otherUserCount,
    };
  }

  if (opts?.userId?.trim()) {
    const cleanUserId = opts.userId.trim();
    const ownedByUser = allDurable.filter((r) => r.userId === cleanUserId);
    if (ownedByUser.length > 0) {
      return {
        blocked: true,
        warningOnly: false,
        reason: `Complete local save recovery for cloud-committed invoice ${ownedByUser[0].invoiceNumber} before signing out.`,
        reasonCode: "RECOVERY_LOCAL_PENDING",
        reasonParams: { invoice: ownedByUser[0].invoiceNumber },
        volatileCount: 0,
        recoverableCount: ownedByUser.length,
        otherUserCount: allDurable.length - ownedByUser.length,
      };
    }
  }

  // Fail closed when active tenant/user/role recovery context cannot be established.
  return {
    blocked: true,
    warningOnly: false,
    reason: `${allDurable.length} pending cloud-committed sale recovery record(s) exist on this device and your recovery context could not be verified. Unlock and restore store access before signing out.`,
    reasonCode: "RECOVERY_CONTEXT_MISSING_PENDING",
    reasonParams: { count: allDurable.length },
    volatileCount: 0,
    recoverableCount: allDurable.length,
    otherUserCount: 0,
  };
}

