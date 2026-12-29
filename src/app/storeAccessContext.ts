import { createContext, useContext } from "react";
import type { StoreRole } from "../types/domain";
import type { SessionLockBinding } from "../utils/sessionLock";

export interface StoreAccess {
  userId: string;
  isSuperAdmin: boolean;
  tenantId: string | null;
  tenantName: string | null;
  role: StoreRole | null;
}

export interface AccessContextValue {
  access: StoreAccess;
}

export const AccessContext = createContext<AccessContextValue | null>(null);

export function useStoreAccess() {
  const context = useContext(AccessContext);

  if (!context) {
    throw new Error("useStoreAccess must be used inside AccessGate");
  }

  return context;
}

let activeSessionBinding: SessionLockBinding | null = null;
const sessionBindingListeners = new Set<
  (binding: SessionLockBinding | null) => void
>();

export function getActiveSessionBinding(): SessionLockBinding | null {
  return activeSessionBinding;
}

export function setActiveSessionBinding(
  binding: SessionLockBinding | null,
): void {
  activeSessionBinding = binding
    ? {
        userId: binding.userId,
        tenantId: binding.tenantId ?? null,
        role: binding.role ?? null,
      }
    : null;
  for (const listener of sessionBindingListeners) {
    listener(activeSessionBinding);
  }
}

export function subscribeActiveSessionBinding(
  listener: (binding: SessionLockBinding | null) => void,
): () => void {
  sessionBindingListeners.add(listener);
  return () => {
    sessionBindingListeners.delete(listener);
  };
}
