
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  writeBatch,
} from "firebase/firestore";

import { auth, firestore } from "./firebase";
import type { StoreRole } from "../../types/domain";

export type InvitationRole = Exclude<
  StoreRole,
  "owner" | "super_admin"
>;

export interface StaffInvitation {
  id: string;
  tenantId: string;
  email: string;
  role: InvitationRole;
  status: "pending" | "accepted" | "cancelled";
  createdBy: string;
  createdAt: number;
  acceptedBy?: string;
  acceptedAt?: number;
}

const validRoles: InvitationRole[] = [
  "manager",
  "pharmacist",
  "cashier",
  "accountant",
  "staff",
];

function requireDatabase() {
  if (!firestore || !auth) {
    throw new Error("Firebase is not configured.");
  }

  const user = auth.currentUser;

  if (!user) {
    throw new Error("Please sign in first.");
  }

  return { db: firestore, user };
}

function validateTenantId(tenantId: string): string {
  const value = tenantId.trim();

  if (!value) {
    throw new Error("Invalid store ID.");
  }

  return value;
}

function validateInvitationId(invitationId: string): string {
  const value = invitationId.trim();

  if (!value) {
    throw new Error("Invalid invitation ID.");
  }

  return value;
}

function validateRole(role: unknown): asserts role is InvitationRole {
  if (
    typeof role !== "string" ||
    !validRoles.includes(role as InvitationRole)
  ) {
    throw new Error("Invalid employee role.");
  }
}

export async function createStaffInvitation(
  tenantId: string,
  email: string,
  role: InvitationRole
): Promise<string> {
  const { db, user } = requireDatabase();

  const cleanTenantId = validateTenantId(tenantId);
  const cleanEmail = email.trim().toLowerCase();

  validateRole(role);

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error("Enter a valid employee email.");
  }

  if (cleanEmail === user.email?.trim().toLowerCase()) {
    throw new Error("You cannot invite your own account.");
  }

  const existingPendingQuery = query(
    collection(db, "tenants", cleanTenantId, "staffInvitations"),
    where("status", "==", "pending"),
    where("email", "==", cleanEmail),
  );
  const existingPending = await getDocs(existingPendingQuery);
  if (!existingPending.empty) {
    throw new Error("A pending invitation already exists for this email address.");
  }

  const invitationRef = doc(
    collection(db, "tenants", cleanTenantId, "staffInvitations")
  );

  const now = Date.now();
  const batch = writeBatch(db);

  batch.set(invitationRef, {
    tenantId: cleanTenantId,
    email: cleanEmail,
    role,
    status: "pending",
    createdBy: user.uid,
    createdAt: now,
  });

  await batch.commit();

  return invitationRef.id;
}

export async function getStaffInvitations(
  tenantId: string
): Promise<StaffInvitation[]> {
  const { db } = requireDatabase();

  const cleanTenantId = validateTenantId(tenantId);

  const invitationsQuery = query(
    collection(db, "tenants", cleanTenantId, "staffInvitations"),
    where("status", "==", "pending")
  );

  const snapshot = await getDocs(invitationsQuery);

  return snapshot.docs.flatMap((item) => {
    const data = item.data();

    if (
      typeof data.email !== "string" ||
      typeof data.createdBy !== "string" ||
      typeof data.createdAt !== "number" ||
      data.tenantId !== cleanTenantId ||
      data.status !== "pending"
    ) {
      return [];
    }

    try {
      validateRole(data.role);
    } catch {
      return [];
    }

    return [
      {
        id: item.id,
        tenantId: cleanTenantId,
        email: data.email,
        role: data.role,
        status: "pending",
        createdBy: data.createdBy,
        createdAt: data.createdAt,
      },
    ];
  });
}

export async function cancelStaffInvitation(
  tenantId: string,
  invitationId: string
): Promise<void> {
  const { db } = requireDatabase();

  const cleanTenantId = validateTenantId(tenantId);
  const cleanInvitationId = validateInvitationId(invitationId);

  const invitationRef = doc(
    db,
    "tenants",
    cleanTenantId,
    "staffInvitations",
    cleanInvitationId
  );

  const snapshot = await getDoc(invitationRef);

  if (!snapshot.exists()) {
    throw new Error("Invitation not found.");
  }

  if (snapshot.data().status !== "pending") {
    throw new Error("Only pending invitations can be cancelled.");
  }

  const batch = writeBatch(db);

  batch.update(invitationRef, {
    status: "cancelled",
  });

  await batch.commit();
}

export async function acceptStaffInvitation(
  tenantId: string,
  invitationId: string
): Promise<void> {
  const { db, user } = requireDatabase();

  const cleanTenantId = validateTenantId(tenantId);
  const cleanInvitationId = validateInvitationId(invitationId);

  const email = user.email?.trim().toLowerCase();

  if (!email) {
    throw new Error("Your account must have an email address.");
  }

  if (!user.emailVerified) {
    throw new Error(
      "Please verify your email address before accepting a staff invitation."
    );
  }

  const invitationRef = doc(
    db,
    "tenants",
    cleanTenantId,
    "staffInvitations",
    cleanInvitationId
  );

  const userRef = doc(db, "users", user.uid);

  const membershipRef = doc(
    db,
    "tenants",
    cleanTenantId,
    "members",
    user.uid
  );

  const [invitationSnapshot, profileSnapshot, membershipSnapshot] =
    await Promise.all([
      getDoc(invitationRef),
      getDoc(userRef),
      getDoc(membershipRef),
    ]);

  if (!invitationSnapshot.exists()) {
    throw new Error("Invitation not found.");
  }

  if (profileSnapshot.exists()) {
    throw new Error(
      "This account already has a profile. Contact the store owner."
    );
  }

  if (membershipSnapshot.exists()) {
    throw new Error("This account is already a store member.");
  }

  const invitation = invitationSnapshot.data();

  if (invitation.status !== "pending") {
    throw new Error("This invitation is no longer available.");
  }

  if (
    typeof invitation.email !== "string" ||
    invitation.email.trim().toLowerCase() !== email
  ) {
    throw new Error(
      "This invitation was created for a different email address."
    );
  }

  if (invitation.tenantId !== cleanTenantId) {
    throw new Error("Invitation store does not match.");
  }

  validateRole(invitation.role);

  if (
    typeof invitation.createdBy !== "string" ||
    typeof invitation.createdAt !== "number"
  ) {
    throw new Error("Invitation data is invalid.");
  }

  const now = Date.now();
  const role = invitation.role;

  const batch = writeBatch(db);

  batch.set(userRef, {
    uid: user.uid,
    name: user.displayName?.trim() || email.split("@")[0],
    email,
    tenantId: cleanTenantId,
    role,
    status: "active",
    createdAt: now,
    updatedAt: now,
  });

  batch.set(membershipRef, {
    userId: user.uid,
    role,
    status: "active",
    invitationId: cleanInvitationId,
    createdAt: now,
  });

  batch.update(invitationRef, {
    status: "accepted",
    acceptedBy: user.uid,
    acceptedAt: now,
  });

  await batch.commit();
}
