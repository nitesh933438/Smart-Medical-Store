import type { StoreSettings } from "../database/cloud/storeSettings";

export interface StoreBrandingData {
  storeName?: string;
  ownerName?: string;
  phone?: string;
  email?: string;
  address?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  gstin?: string;
  logoDataUrl?: string;
  signatureDataUrl?: string;
  ownerPhotoDataUrl?: string;
  invoiceFooterNote?: string;
  updatedAt: number;
}

export interface MergedInvoiceStoreHeader {
  storeName: string;
  ownerName?: string;
  gstin?: string;
  drugLicenceNumbers?: string[];
  state?: string;
  address?: string;
  phone?: string;
  logoUrl?: string;
  signatureUrl?: string;
  invoiceFooterNote?: string;
}

export const STORE_BRANDING_EVENT = "sms:store-branding-change";

const MAX_RAW_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

function getBrandingKey(tenantId: string): string {
  return `sms:store-branding:${tenantId.trim()}`;
}

/**
 * Validates that an image URL is safe to embed in <img>, Canvas, HTML, and PDF exports.
 * Blocks javascript:, data:image/svg+xml, and other potentially active schemes.
 */
export function sanitizeImageDataUrl(value?: string): string | undefined {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return undefined;
  if (
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)
  ) {
    return trimmed;
  }
  return undefined;
}

export function readStoreBranding(tenantId?: string | null): StoreBrandingData | null {
  if (!tenantId?.trim() || typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(getBrandingKey(tenantId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoreBrandingData>;
    if (!parsed || typeof parsed !== "object") return null;
    return {
      storeName: typeof parsed.storeName === "string" ? parsed.storeName : undefined,
      ownerName: typeof parsed.ownerName === "string" ? parsed.ownerName : undefined,
      phone: typeof parsed.phone === "string" ? parsed.phone : undefined,
      email: typeof parsed.email === "string" ? parsed.email : undefined,
      address: typeof parsed.address === "string" ? parsed.address : undefined,
      city: typeof parsed.city === "string" ? parsed.city : undefined,
      state: typeof parsed.state === "string" ? parsed.state : undefined,
      postalCode: typeof parsed.postalCode === "string" ? parsed.postalCode : undefined,
      gstin: typeof parsed.gstin === "string" ? parsed.gstin : undefined,
      logoDataUrl: sanitizeImageDataUrl(parsed.logoDataUrl),
      signatureDataUrl: sanitizeImageDataUrl(parsed.signatureDataUrl),
      ownerPhotoDataUrl: sanitizeImageDataUrl(parsed.ownerPhotoDataUrl),
      invoiceFooterNote:
        typeof parsed.invoiceFooterNote === "string"
          ? parsed.invoiceFooterNote.slice(0, 180)
          : undefined,
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveStoreBranding(
  tenantId: string,
  next: Partial<StoreBrandingData>,
): StoreBrandingData {
  const existing = readStoreBranding(tenantId);
  const merged: StoreBrandingData = {
    ...existing,
    ...next,
    logoDataUrl:
      "logoDataUrl" in next
        ? sanitizeImageDataUrl(next.logoDataUrl)
        : existing?.logoDataUrl,
    signatureDataUrl:
      "signatureDataUrl" in next
        ? sanitizeImageDataUrl(next.signatureDataUrl)
        : existing?.signatureDataUrl,
    ownerPhotoDataUrl:
      "ownerPhotoDataUrl" in next
        ? sanitizeImageDataUrl(next.ownerPhotoDataUrl)
        : existing?.ownerPhotoDataUrl,
    invoiceFooterNote:
      "invoiceFooterNote" in next
        ? (next.invoiceFooterNote ?? "").trim().slice(0, 180) || undefined
        : existing?.invoiceFooterNote,
    updatedAt: Date.now(),
  };

  if (typeof window !== "undefined" && tenantId.trim()) {
    window.localStorage.setItem(getBrandingKey(tenantId), JSON.stringify(merged));
    window.dispatchEvent(
      new CustomEvent(STORE_BRANDING_EVENT, {
        detail: { tenantId: tenantId.trim(), branding: merged },
      }),
    );
  }
  return merged;
}

export function syncBrandingProfileCache(
  tenantId: string,
  settings: Partial<StoreSettings>,
): StoreBrandingData {
  return saveStoreBranding(tenantId, {
    storeName: settings.storeName?.trim() || undefined,
    ownerName: settings.ownerName?.trim() || undefined,
    phone: settings.phone?.trim() || undefined,
    email: settings.email?.trim() || undefined,
    address: settings.address?.trim() || undefined,
    city: settings.city?.trim() || undefined,
    state: settings.state?.trim() || undefined,
    postalCode: settings.postalCode?.trim() || undefined,
    gstin: settings.gstin?.trim().toUpperCase() || undefined,
  });
}

export function subscribeStoreBranding(
  tenantId: string | undefined | null,
  listener: (branding: StoreBrandingData | null) => void,
): () => void {
  if (!tenantId?.trim() || typeof window === "undefined") {
    return () => {};
  }
  const key = getBrandingKey(tenantId);
  const onCustom = (event: Event) => {
    const detail = (event as CustomEvent<{ tenantId?: string }>).detail;
    if (detail?.tenantId === tenantId.trim()) {
      listener(readStoreBranding(tenantId));
    }
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === key) {
      listener(readStoreBranding(tenantId));
    }
  };
  window.addEventListener(STORE_BRANDING_EVENT, onCustom);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(STORE_BRANDING_EVENT, onCustom);
    window.removeEventListener("storage", onStorage);
  };
}

export function formatFullStoreAddress(input: {
  address?: string;
  city?: string;
  postalCode?: string;
}): string | undefined {
  const parts: string[] = [];
  if (input.address?.trim()) parts.push(input.address.trim());
  const cityPin = [input.city?.trim(), input.postalCode?.trim()]
    .filter(Boolean)
    .join(" - ");
  if (cityPin) parts.push(cityPin);
  return parts.length > 0 ? parts.join(", ") : undefined;
}

export function getStoreInitials(storeName: string): string {
  const words = storeName
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "SM";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export function getUserInitials(nameOrEmail?: string, fallback?: string): string {
  const raw = (nameOrEmail ?? "").trim();
  const base = raw.includes("@") ? raw.split("@")[0].replace(/[._-]+/g, " ").trim() : raw;
  const words = base.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  if (words.length === 1) {
    return words[0].slice(0, 1).toUpperCase();
  }
  const fb = (fallback ?? "").trim();
  return fb ? fb.slice(0, 1).toUpperCase() : "U";
}

export function buildStoreHeaderInfo(params: {
  settings?: Partial<StoreSettings> | null;
  branding?: StoreBrandingData | null;
  fallbackStoreName?: string;
  drugLicenceNumbers?: string[];
}): MergedInvoiceStoreHeader {
  const { settings, branding, fallbackStoreName, drugLicenceNumbers } = params;
  const storeName =
    settings?.storeName?.trim() ||
    branding?.storeName?.trim() ||
    fallbackStoreName?.trim() ||
    "Smart Medical Store";
  const ownerName =
    settings?.ownerName?.trim() || branding?.ownerName?.trim() || undefined;
  const phone = settings?.phone?.trim() || branding?.phone?.trim() || undefined;
  const gstin =
    settings?.gstin?.trim().toUpperCase() ||
    branding?.gstin?.trim().toUpperCase() ||
    undefined;
  const state = settings?.state?.trim() || branding?.state?.trim() || undefined;
  const address = formatFullStoreAddress({
    address: settings?.address || branding?.address,
    city: settings?.city || branding?.city,
    postalCode: settings?.postalCode || branding?.postalCode,
  });

  return {
    storeName,
    ownerName,
    gstin,
    state,
    address,
    phone,
    drugLicenceNumbers: drugLicenceNumbers?.length ? drugLicenceNumbers : undefined,
    logoUrl: sanitizeImageDataUrl(branding?.logoDataUrl),
    signatureUrl: sanitizeImageDataUrl(branding?.signatureDataUrl),
    invoiceFooterNote: branding?.invoiceFooterNote?.trim() || undefined,
  };
}

export async function resizeImageFileToDataUrl(
  file: File,
  options: { maxWidth: number; maxHeight: number; preserveTransparency?: boolean },
): Promise<string> {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    throw new Error("Please select a PNG, JPG, or WebP image file.");
  }
  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error("Image is too large. Please choose a file under 5 MB.");
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Invalid image file."));
    el.src = rawDataUrl;
  });

  const scale = Math.min(
    1,
    options.maxWidth / Math.max(1, img.width),
    options.maxHeight / Math.max(1, img.height),
  );
  const targetWidth = Math.max(1, Math.round(img.width * scale));
  const targetHeight = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Unable to process image in this browser.");
  }

  if (!options.preserveTransparency) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetWidth, targetHeight);
  }
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  const output = options.preserveTransparency
    ? canvas.toDataURL("image/png")
    : canvas.toDataURL("image/jpeg", 0.86);

  if (!sanitizeImageDataUrl(output)) {
    throw new Error("Could not generate a safe image preview.");
  }
  return output;
}
