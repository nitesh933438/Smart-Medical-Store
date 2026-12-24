
import {
  collection,
  doc,
  getDocs,
  writeBatch,
} from "firebase/firestore";

import { firestore } from "./firebase";
import type { StoreApplication } from "../../types/domain";

function validateApplication(application: StoreApplication): void {
  if (!firestore) {
    throw new Error("Firebase database is not configured.");
  }

  if (!application || typeof application !== "object") {
    throw new Error("Invalid store application.");
  }

  if (
    !application.id ||
    !application.userId ||
    application.id !== application.userId
  ) {
    throw new Error("Application ID and owner ID do not match.");
  }

  if (
    typeof application.storeName !== "string" ||
    !application.storeName.trim()
  ) {
    throw new Error("Store name is missing.");
  }

  if (
    typeof application.ownerName !== "string" ||
    !application.ownerName.trim()
  ) {
    throw new Error("Owner name is missing.");
  }

  if (
    typeof application.ownerEmail !== "string" ||
    !application.ownerEmail.trim()
  ) {
    throw new Error("Owner email is missing.");
  }

  if (application.status !== "pending") {
    throw new Error("Only pending applications can be processed.");
  }
}

/**
 * Retrieve all store registration applications.
 */
export async function getStoreApplications(): Promise<StoreApplication[]> {
  if (!firestore) {
    throw new Error("Firebase database is not configured.");
  }

  const snapshot = await getDocs(
    collection(firestore, "storeApplications")
  );

  const applications: StoreApplication[] = snapshot.docs.map((item) => {
    const data = item.data();

    return {
      id: item.id,
      storeName:
        typeof data.storeName === "string" ? data.storeName : "",
      ownerName:
        typeof data.ownerName === "string" ? data.ownerName : "",
      ownerEmail:
        typeof data.ownerEmail === "string" ? data.ownerEmail : "",
      phone: typeof data.phone === "string" ? data.phone : "",
      address: typeof data.address === "string" ? data.address : "",
      city: typeof data.city === "string" ? data.city : "",
      state: typeof data.state === "string" ? data.state : "",
      postalCode:
        typeof data.postalCode === "string" ? data.postalCode : "",
      userId:
        typeof data.userId === "string" ? data.userId : "",
      status:
        data.status === "approved" || data.status === "rejected"
          ? data.status
          : "pending",
      createdAt:
        typeof data.createdAt === "number" ? data.createdAt : 0,
      updatedAt:
        typeof data.updatedAt === "number" ? data.updatedAt : 0,
      tenantId:
        typeof data.tenantId === "string" ? data.tenantId : undefined,
      submittedAt: data.submittedAt,
    };
  });

  return applications.sort(
    (a, b) => b.createdAt - a.createdAt
  );
}

/**
 * Approve a store application and create its tenant.
 *
 * All related Firestore writes are committed atomically.
 */
export async function approveStoreApplication(
  application: StoreApplication
): Promise<void> {
  validateApplication(application);

  if (!firestore) {
    throw new Error("Firebase database is not configured.");
  }

  const now = Date.now();
  const tenantId = `store_${application.userId}`;

  const batch = writeBatch(firestore);

  const applicationRef = doc(
    firestore,
    "storeApplications",
    application.id
  );

  const userRef = doc(
    firestore,
    "users",
    application.userId
  );

  const tenantRef = doc(
    firestore,
    "tenants",
    tenantId
  );

  const membershipRef = doc(
    firestore,
    "tenants",
    tenantId,
    "members",
    application.userId
  );

  // Create the store tenant.
  batch.set(tenantRef, {
    name: application.storeName.trim(),
    status: "active",
    ownerId: application.userId,
    createdAt: now,
  });

  // Create the store owner's membership.
  batch.set(membershipRef, {
    userId: application.userId,
    role: "owner",
    status: "active",
    createdAt: now,
  });

  // Activate the registered user.
  batch.update(userRef, {
    tenantId,
    role: "owner",
    status: "active",
    updatedAt: now,
  });

  // Mark the application as approved.
  batch.update(applicationRef, {
    status: "approved",
    tenantId,
    updatedAt: now,
  });

  await batch.commit();
}

/**
 * Reject a pending store application.
 */
export async function rejectStoreApplication(
  application: StoreApplication
): Promise<void> {
  validateApplication(application);

  if (!firestore) {
    throw new Error("Firebase database is not configured.");
  }

  const now = Date.now();

  const batch = writeBatch(firestore);

  const applicationRef = doc(
    firestore,
    "storeApplications",
    application.id
  );

  const userRef = doc(
    firestore,
    "users",
    application.userId
  );

  // Reject the application.
  batch.update(applicationRef, {
    status: "rejected",
    updatedAt: now,
  });

  // Block the user's pending account.
  batch.update(userRef, {
    status: "rejected",
    updatedAt: now,
  });

  await batch.commit();
}
