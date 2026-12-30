import { createContext, useContext } from "react";
import type { StoreRole } from "../types/domain";

export interface SignOutContextOverride {
  tenantId?: string;
  userId?: string;
  role?: StoreRole | null;
  onBeforeSignOut?: () => void;
}

export interface AuthActionsContextValue {
  signOutSafely: (override?: SignOutContextOverride) => Promise<void>;
  userLabel: string;
  userPhotoUrl?: string;
}

export const AuthActionsContext =
  createContext<AuthActionsContextValue | null>(null);

export function useAuthActions(): AuthActionsContextValue | null {
  return useContext(AuthActionsContext);
}
