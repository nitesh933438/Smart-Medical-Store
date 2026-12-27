
import { doc, updateDoc } from "firebase/firestore";
import { firestore } from "./firebase";

export type ManagedStoreStatus = "active" | "suspended";

/**
 * Updates the operational status of a registered store.
 * Only Super Admin should be authorized by Firestore Security Rules.
 */
export async function updateStoreStatus(
  tenantId: string,
  status: ManagedStoreStatus
): Promise<void> {
  if (!firestore) {
    throw new Error("Firebase database is not configured.");
  }

  const cleanTenantId = tenantId.trim();

  if (!cleanTenantId) {
    throw new Error("Invalid store ID.");
  }

  if (status !== "active" && status !== "suspended") {
    throw new Error("Invalid store status.");
  }

  await updateDoc(doc(firestore, "tenants", cleanTenantId), {
    status,
    updatedAt: Date.now(),
  });
}
