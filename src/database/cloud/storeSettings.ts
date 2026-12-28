
import {
  deleteField,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  type FieldValue,
} from "firebase/firestore";

import { validateGstin } from "../../utils/gst";
import { auth, firestore } from "./firebase";

export type StoreTheme = "light" | "dark" | "system";

export interface StoreSettings {
  storeName: string;
  ownerName: string;
  phone: string;
  email: string;
  gstin?: string;
  address: string;
  city: string;
  state: string;
  postalCode: string;
  theme: StoreTheme;
}

export type SaveStoreSettingsInput = StoreSettings;

const DEFAULT_SETTINGS: StoreSettings = {
  storeName: "",
  ownerName: "",
  phone: "",
  email: "",
  gstin: "",
  address: "",
  city: "",
  state: "",
  postalCode: "",
  theme: "system",
};

function getSettingsRef(tenantId: string) {
  if (!firestore) {
    throw new Error("Cloud database is not configured.");
  }

  if (!tenantId.trim()) {
    throw new Error("Store information is missing.");
  }

  return doc(firestore, "tenants", tenantId, "settings", "general");
}

function validateSettings(settings: SaveStoreSettingsInput): void {
  if (!settings.storeName.trim()) {
    throw new Error("Store name is required.");
  }

  if (!["light", "dark", "system"].includes(settings.theme)) {
    throw new Error("Invalid theme preference.");
  }

  const fields = [
    settings.storeName,
    settings.ownerName,
    settings.phone,
    settings.email,
    settings.address,
    settings.city,
    settings.state,
    settings.postalCode,
  ];

  if (fields.some((field) => typeof field !== "string")) {
    throw new Error("Invalid store settings.");
  }

  if (settings.gstin !== undefined && typeof settings.gstin !== "string") {
    throw new Error("Invalid store settings.");
  }

  const normalizedGstin = (settings.gstin ?? "").trim().toUpperCase();
  if (normalizedGstin) {
    const gstinCheck = validateGstin(normalizedGstin);
    if (!gstinCheck.valid) {
      throw new Error(
        gstinCheck.error ||
          "GSTIN must be 15 characters matching Indian format (e.g. 27ABCDE1234F1Z5).",
      );
    }
  }
}

export function buildStoreSettingsWriteData(
  settings: SaveStoreSettingsInput,
  userId: string,
  updatedAt: FieldValue = serverTimestamp(),
  clearFieldValue: FieldValue = deleteField(),
): Record<string, string | StoreTheme | FieldValue> {
  const normalizedGstin = (settings.gstin ?? "").trim().toUpperCase();
  const payload: Record<string, string | StoreTheme | FieldValue> = {
    storeName: settings.storeName.trim(),
    ownerName: settings.ownerName.trim(),
    phone: settings.phone.trim(),
    email: settings.email.trim(),
    address: settings.address.trim(),
    city: settings.city.trim(),
    state: settings.state.trim(),
    postalCode: settings.postalCode.trim(),
    theme: settings.theme,
    updatedAt,
    updatedBy: userId,
  };

  if (normalizedGstin) {
    payload.gstin = normalizedGstin;
  } else {
    // Remove previously stored GSTIN without persisting an empty string field.
    payload.gstin = clearFieldValue;
  }

  return payload;
}

export async function getStoreSettings(
  tenantId: string,
): Promise<StoreSettings | null> {
  const settingsRef = getSettingsRef(tenantId);
  const snapshot = await getDoc(settingsRef);

  if (!snapshot.exists()) {
    return null;
  }

  const data = snapshot.data();

  return {
    storeName:
      typeof data.storeName === "string"
        ? data.storeName
        : DEFAULT_SETTINGS.storeName,
    ownerName:
      typeof data.ownerName === "string"
        ? data.ownerName
        : DEFAULT_SETTINGS.ownerName,
    phone:
      typeof data.phone === "string"
        ? data.phone
        : DEFAULT_SETTINGS.phone,
    email:
      typeof data.email === "string"
        ? data.email
        : DEFAULT_SETTINGS.email,
    gstin:
      typeof data.gstin === "string"
        ? data.gstin
        : DEFAULT_SETTINGS.gstin,
    address:
      typeof data.address === "string"
        ? data.address
        : DEFAULT_SETTINGS.address,
    city:
      typeof data.city === "string"
        ? data.city
        : DEFAULT_SETTINGS.city,
    state:
      typeof data.state === "string"
        ? data.state
        : DEFAULT_SETTINGS.state,
    postalCode:
      typeof data.postalCode === "string"
        ? data.postalCode
        : DEFAULT_SETTINGS.postalCode,
    theme:
      data.theme === "light" || data.theme === "dark"
        ? data.theme
        : "system",
  };
}

export async function saveStoreSettings(
  tenantId: string,
  settings: SaveStoreSettingsInput,
  userId: string,
): Promise<void> {
  const currentUser = auth?.currentUser;

  if (!currentUser || currentUser.uid !== userId) {
    throw new Error("Authentication required. Please sign in again.");
  }

  validateSettings(settings);

  const settingsRef = getSettingsRef(tenantId);

  await setDoc(
    settingsRef,
    buildStoreSettingsWriteData(settings, currentUser.uid),
    { merge: true },
  );
}
