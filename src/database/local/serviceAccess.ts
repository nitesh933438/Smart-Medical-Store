
import type { StoreRole } from "../../types/domain";
import {
  canAccessPage,
  canManagePage,
  type StorePage,
} from "../../app/permissions";

export interface ServiceAccess {
  userId: string;
  tenantId: string;
  role: Exclude<StoreRole, "super_admin">;
}

let currentAccess: ServiceAccess | null = null;

export function setServiceAccess(access: {
  userId: string;
  tenantId: string;
  role: StoreRole;
}): void {
  const userId = access.userId.trim();
  const tenantId = access.tenantId.trim();

  if (!userId || !tenantId) {
    clearServiceAccess();
    throw new Error("A verified user and store are required.");
  }

  if (access.role === "super_admin") {
    clearServiceAccess();
    throw new Error("Platform administrators do not use store services.");
  }

  currentAccess = {
    userId,
    tenantId,
    role: access.role,
  };
}

export function clearServiceAccess(): void {
  currentAccess = null;
}

export function getServiceAccess(): ServiceAccess {
  if (!currentAccess) {
    throw new Error(
      "Your store session is not active. Please sign in again.",
    );
  }

  return currentAccess;
}

/**
 * All operations require an active session, matching tenant, and page access.
 * View operations require at least "view" permission.
 * Write operations require "manage" permission.
 *
 * Local IndexedDB is not a security boundary. Firestore rules enforce
 * authoritative server-side permissions for cloud data.
 */
export function assertTenantAccess(
  tenantId: string,
  page: StorePage,
  mode: "view" | "manage" = "view",
): ServiceAccess {
  const access = getServiceAccess();
  const requestedTenantId = tenantId.trim();

  if (!requestedTenantId || requestedTenantId !== access.tenantId) {
    throw new Error(
      "You cannot access data belonging to another store.",
    );
  }

  if (!canAccessPage(access.role, page)) {
    throw new Error(
      "You do not have permission to view this information.",
    );
  }

  if (mode === "manage" && !canManagePage(access.role, page)) {
    throw new Error(
      "You do not have permission to modify this information.",
    );
  }

  return access;
}

export function assertActorMatchesSession(
  access: ServiceAccess,
  actorUserId: string,
  label = "action",
): void {
  if (
    typeof actorUserId !== "string" ||
    !actorUserId.trim() ||
    actorUserId !== access.userId
  ) {
    throw new Error(`The active user does not match the ${label} actor.`);
  }
}

export function assertPermission(allowed: boolean, message: string): void {
  if (!allowed) {
    throw new Error(message);
  }
}
