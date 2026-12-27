import {
  doc,
  serverTimestamp,
  writeBatch,
} from "firebase/firestore";
import { auth, firestore } from "./firebase";
export interface StoreRegistrationInput {
  storeName: string;
  ownerName: string;
  ownerEmail: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  postalCode: string;
}
export async function registerStoreApplication(
  input: StoreRegistrationInput
): Promise<string> {
  if (!firestore || !auth) {
    throw new Error("Firebase database is not configured.");
  }
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error("Please sign in before registering your store.");
  }
  const uid = currentUser.uid;
  const authenticatedEmail = (currentUser.email || "").trim().toLowerCase();
  const ownerEmail = input.ownerEmail.trim().toLowerCase();
  if (!authenticatedEmail || ownerEmail !== authenticatedEmail) {
    throw new Error("Owner email must match your signed-in account.");
  }
  if (!currentUser.emailVerified) {
    throw new Error(
      "Please verify your email address before registering a store."
    );
  }
  const fields = {
    storeName: input.storeName.trim(),
    ownerName: input.ownerName.trim(),
    ownerEmail,
    phone: input.phone.trim(),
    address: input.address.trim(),
    city: input.city.trim(),
    state: input.state.trim(),
    postalCode: input.postalCode.trim(),
  };
  if (Object.values(fields).some((value) => !value)) {
    throw new Error("Please fill in all store registration fields.");
  }
  const now = Date.now();
  const applicationRef = doc(firestore, "storeApplications", uid);
  const userRef = doc(firestore, "users", uid);
  const batch = writeBatch(firestore);
  batch.set(applicationRef, {
    ...fields,
    userId: uid,
    status: "pending",
    createdAt: now,
    updatedAt: now,
    submittedAt: serverTimestamp(),
  });
  batch.set(userRef, {
    uid,
    name: fields.ownerName,
    email: ownerEmail,
    phone: fields.phone,
    status: "pending",
    applicationId: uid,
    createdAt: now,
    updatedAt: now,
  });
  await batch.commit();
  return uid;
}
