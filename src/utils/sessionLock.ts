import type { StoreRole } from "../types/domain";
import type { AppLang } from "./i18n";

export type SessionLockMinutes = 0 | 5 | 15 | 30 | 60;

export const SESSION_LOCK_OPTIONS: ReadonlyArray<SessionLockMinutes> = [
  0, 5, 15, 30, 60,
];

export const DEFAULT_SESSION_LOCK_MINUTES: SessionLockMinutes = 15;
export const SESSION_LOCK_STORAGE_KEY = "sms-idle-lock-minutes";
export const SESSION_LOCK_STATE_STORAGE_KEY = "sms-session-lock-state";
export const SESSION_LOCK_CHANGE_EVENT = "sms-session-lock-change";

export interface SessionLockBinding {
  userId: string;
  tenantId: string | null;
  role: StoreRole | null;
}

export interface PersistedSessionLockState extends SessionLockBinding {
  locked: true;
  lockedAt: number;
}

export interface SessionLockEvaluation {
  locked: boolean;
  reason:
    | "none"
    | "matched"
    | "pending_binding_matched"
    | "user_mismatch"
    | "tenant_mismatch"
    | "role_mismatch";
}

const VALID_LOCK_ROLES = new Set<string>([
  "owner",
  "manager",
  "pharmacist",
  "cashier",
  "accountant",
  "staff",
  "super_admin",
]);

function normalizeOptionalId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeOptionalRole(value: unknown): StoreRole | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return VALID_LOCK_ROLES.has(trimmed) ? (trimmed as StoreRole) : null;
}

export function normalizeSessionLockMinutes(value: unknown): SessionLockMinutes {
  const num = Number(value);
  if (
    num === 0 ||
    num === 5 ||
    num === 15 ||
    num === 30 ||
    num === 60
  ) {
    return num;
  }
  return DEFAULT_SESSION_LOCK_MINUTES;
}

export function readSessionLockMinutes(): SessionLockMinutes {
  try {
    const raw = localStorage.getItem(SESSION_LOCK_STORAGE_KEY);
    if (raw === null) return DEFAULT_SESSION_LOCK_MINUTES;
    return normalizeSessionLockMinutes(raw);
  } catch {
    return DEFAULT_SESSION_LOCK_MINUTES;
  }
}

export function saveSessionLockMinutes(minutes: SessionLockMinutes): void {
  const normalized = normalizeSessionLockMinutes(minutes);
  try {
    localStorage.setItem(SESSION_LOCK_STORAGE_KEY, String(normalized));
  } catch {
    // Non-fatal in restricted storage environments.
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<SessionLockMinutes>(SESSION_LOCK_CHANGE_EVENT, {
        detail: normalized,
      }),
    );
  }
}

/**
 * Reads persisted non-secret lock state. Only non-sensitive metadata
 * (`locked`, `userId`, `tenantId`, `role`, `lockedAt`) is ever stored.
 */
export function readPersistedSessionLockState(): PersistedSessionLockState | null {
  try {
    const raw = localStorage.getItem(SESSION_LOCK_STATE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    const obj = parsed as Record<string, unknown>;
    const userId = normalizeOptionalId(obj.userId);
    const lockedAt =
      typeof obj.lockedAt === "number" && Number.isFinite(obj.lockedAt)
        ? obj.lockedAt
        : null;
    if (obj.locked !== true || !userId || lockedAt === null || lockedAt <= 0) {
      return null;
    }
    return {
      locked: true,
      userId,
      tenantId: normalizeOptionalId(obj.tenantId),
      role: normalizeOptionalRole(obj.role),
      lockedAt,
    };
  } catch {
    return null;
  }
}

/**
 * Persists session lock state bound strictly to user, tenant, and role identity.
 * Never persists passwords, tokens, emails, or sensitive pharmacy records.
 */
export function persistSessionLockState(binding: {
  userId: string;
  tenantId?: string | null;
  role?: StoreRole | null;
  lockedAt?: number;
}): PersistedSessionLockState | null {
  const userId = normalizeOptionalId(binding.userId);
  if (!userId) return null;
  const record: PersistedSessionLockState = {
    locked: true,
    userId,
    tenantId: normalizeOptionalId(binding.tenantId),
    role: normalizeOptionalRole(binding.role),
    lockedAt:
      typeof binding.lockedAt === "number" &&
      Number.isFinite(binding.lockedAt) &&
      binding.lockedAt > 0
        ? binding.lockedAt
        : Date.now(),
  };
  try {
    localStorage.setItem(SESSION_LOCK_STATE_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Non-fatal in restricted storage environments.
  }
  return record;
}

export function clearPersistedSessionLockState(): void {
  try {
    localStorage.removeItem(SESSION_LOCK_STATE_STORAGE_KEY);
  } catch {
    // Non-fatal in restricted storage environments.
  }
}

/**
 * Evaluates whether a persisted lock applies to a given active auth/tenant/role
 * session, isolating stale lock records across account switches and detecting
 * tenant/role shifts cleanly.
 */
export function evaluatePersistedSessionLock(
  persisted: PersistedSessionLockState | null,
  active: {
    userId?: string | null;
    tenantId?: string | null;
    role?: StoreRole | null;
    tenantResolved?: boolean;
  },
): SessionLockEvaluation {
  if (!persisted || persisted.locked !== true) {
    return { locked: false, reason: "none" };
  }
  const activeUserId = normalizeOptionalId(active.userId);
  if (!activeUserId || persisted.userId !== activeUserId) {
    return { locked: false, reason: "user_mismatch" };
  }

  // Prior to AccessGate resolving tenant/role after page reload, the Firebase
  // user match alone must lock immediately so protected routes never flash.
  if (!active.tenantResolved) {
    return { locked: true, reason: "pending_binding_matched" };
  }

  const activeTenantId = normalizeOptionalId(active.tenantId);
  const activeRole = normalizeOptionalRole(active.role);

  if (persisted.tenantId !== activeTenantId) {
    return { locked: false, reason: "tenant_mismatch" };
  }
  if (persisted.role !== activeRole) {
    return { locked: false, reason: "role_mismatch" };
  }
  return { locked: true, reason: "matched" };
}

export function isSessionLockedForUser(userId?: string | null): boolean {
  const persisted = readPersistedSessionLockState();
  return evaluatePersistedSessionLock(persisted, {
    userId,
    tenantResolved: false,
  }).locked;
}

export interface SessionLockStorageReconciliation {
  nextLocked: boolean;
  shouldStopSync: boolean;
  shouldClearPersisted: boolean;
  reason:
    | SessionLockEvaluation["reason"]
    | "ignored_foreign_user"
    | "preserved_active_lock";
}

/**
 * Reconciles an active tab's lock state against a persisted localStorage lock event.
 * Storage events may ONLY propagate a matching lock; they must NEVER unlock an
 * already locked session (whether via key removal, foreign user lock writes, or
 * tenant_mismatch / role_mismatch events). Mismatched stale state for the current
 * user is cleared safely without unlocking.
 */
export function reconcileSessionLockFromStorage(
  currentlyLocked: boolean,
  persisted: PersistedSessionLockState | null,
  active: {
    userId?: string | null;
    tenantId?: string | null;
    role?: StoreRole | null;
    tenantResolved?: boolean;
  },
): SessionLockStorageReconciliation {
  if (!persisted) {
    return {
      nextLocked: currentlyLocked,
      shouldStopSync: false,
      shouldClearPersisted: false,
      reason: currentlyLocked ? "preserved_active_lock" : "none",
    };
  }

  const activeUserId = normalizeOptionalId(active.userId);
  if (!activeUserId || persisted.userId !== activeUserId) {
    return {
      nextLocked: currentlyLocked,
      shouldStopSync: false,
      shouldClearPersisted: false,
      reason: "ignored_foreign_user",
    };
  }

  const evalResult = evaluatePersistedSessionLock(persisted, active);
  if (evalResult.locked) {
    return {
      nextLocked: true,
      shouldStopSync: true,
      shouldClearPersisted: false,
      reason: evalResult.reason,
    };
  }

  if (
    evalResult.reason === "tenant_mismatch" ||
    evalResult.reason === "role_mismatch"
  ) {
    return {
      nextLocked: currentlyLocked,
      shouldStopSync: false,
      shouldClearPersisted: true,
      reason: evalResult.reason,
    };
  }

  return {
    nextLocked: currentlyLocked,
    shouldStopSync: false,
    shouldClearPersisted: false,
    reason: evalResult.reason,
  };
}

export function formatSessionLockOption(
  minutes: SessionLockMinutes,
  lang: AppLang = "en",
): string {
  if (minutes === 0) {
    return lang === "hi" ? "बंद (केवल मैन्युअल साइन आउट)" : "Off (manual sign-out only)";
  }
  return lang === "hi" ? `${minutes} मिनट की निष्क्रियता के बाद` : `After ${minutes} minutes idle`;
}
