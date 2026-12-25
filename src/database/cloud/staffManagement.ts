
import {
  collection,
  doc,
  getDoc,
  getDocs,
  updateDoc,
} from "firebase/firestore";

import { auth, firestore } from "./firebase";
import type { StoreRole } from "../../types/domain";

export type StaffStatus = "active" | "suspended";

export type StaffRole = Exclude<
  StoreRole,
  "owner" | "super_admin"
>;

export interface StaffMember {
  userId: string;
  name: string;
  email: string;
  role: StaffRole;
  status: StaffStatus;
  createdAt: number;
}

const allowedStaffRoles: StaffRole[] = [
  "manager",
  "pharmacist",
  "cashier",
  "accountant",
  "staff",
];

function requireDatabase() {
  if (!firestore) {
    throw new Error("Firebase database is not configured.");
  }

  return firestore;
}

function validateTenantId(tenantId: string): string {
  const value = tenantId.trim();

  if (!value) {
    throw new Error("Invalid store ID.");
  }

  return value;
}

function validateUserId(userId: string): string {
  const value = userId.trim();

  if (!value) {
    throw new Error("Employee User ID is required.");
  }

  return value;
}

function validateRole(role: StaffRole): void {
  if (!allowedStaffRoles.includes(role)) {
    throw new Error("Invalid staff role.");
  }
}

function validateStatus(status: StaffStatus): void {
  if (status !== "active" && status !== "suspended") {
    throw new Error("Invalid staff status.");
  }
}

export async function getStaffMembers(
  tenantId: string
): Promise<StaffMember[]> {
  const db = requireDatabase();
  const cleanTenantId = validateTenantId(tenantId);

  const snapshot = await getDocs(
    collection(db, "tenants", cleanTenantId, "members")
  );

  const staffDocuments = snapshot.docs.filter((item) => {
    const data = item.data();

    return (
      data.userId === item.id &&
      allowedStaffRoles.includes(data.role as StaffRole) &&
      (data.status === "active" || data.status === "suspended")
    );
  });

  const staffMembers = await Promise.all(
    staffDocuments.map(async (item) => {
      const data = item.data();
      const userId = item.id;

      const profileSnapshot = await getDoc(
        doc(db, "users", userId)
      );

      const profile = profileSnapshot.exists()
        ? profileSnapshot.data()
        : {};

      return {
        userId,
        name:
          typeof profile.name === "string" && profile.name.trim()
            ? profile.name
            : "Unknown employee",
        email:
          typeof profile.email === "string"
            ? profile.email
            : "",
        role: data.role as StaffRole,
        status: data.status as StaffStatus,
        createdAt:
          typeof data.createdAt === "number"
            ? data.createdAt
            : 0,
      };
    })
  );

  return staffMembers.sort((a, b) => a.name.localeCompare(b.name));
}

// Direct staff creation is disabled.
// Employees must join using a valid invitation.
export async function addStaffMember(
  _tenantId: string,
  _userId: string,
  _role: StaffRole
): Promise<void> {
  throw new Error(
    "Direct staff creation is disabled. Create a staff invitation instead."
  );
}

export async function updateStaffRole(
  tenantId: string,
  userId: string,
  role: StaffRole
): Promise<void> {
  const db = requireDatabase();

  const cleanTenantId = validateTenantId(tenantId);
  const cleanUserId = validateUserId(userId);

  if (!auth?.currentUser) {
    throw new Error("Please sign in first.");
  }
  if (auth.currentUser.uid === cleanUserId) {
    throw new Error("You cannot modify your own staff role.");
  }

  validateRole(role);

  const memberRef = doc(
    db,
    "tenants",
    cleanTenantId,
    "members",
    cleanUserId
  );

  const snapshot = await getDoc(memberRef);

  if (!snapshot.exists()) {
    throw new Error("Staff member not found.");
  }

  const currentRole = snapshot.data().role;

  if (!allowedStaffRoles.includes(currentRole as StaffRole)) {
    throw new Error("This account cannot be modified as staff.");
  }

  await updateDoc(memberRef, { role });
}

export async function updateStaffStatus(
  tenantId: string,
  userId: string,
  status: StaffStatus
): Promise<void> {
  const db = requireDatabase();

  const cleanTenantId = validateTenantId(tenantId);
  const cleanUserId = validateUserId(userId);

  if (!auth?.currentUser) {
    throw new Error("Please sign in first.");
  }
  if (auth.currentUser.uid === cleanUserId) {
    throw new Error("You cannot modify your own account status.");
  }

  validateStatus(status);

  const memberRef = doc(
    db,
    "tenants",
    cleanTenantId,
    "members",
    cleanUserId
  );

  const snapshot = await getDoc(memberRef);

  if (!snapshot.exists()) {
    throw new Error("Staff member not found.");
  }

  const currentRole = snapshot.data().role;

  if (!allowedStaffRoles.includes(currentRole as StaffRole)) {
    throw new Error("This account cannot be modified as staff.");
  }

  await updateDoc(memberRef, { status });
}
