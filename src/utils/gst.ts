import type { GstSupplyType } from "../types/complianceTypes";

/**
 * Common Indian GST slab options stored as integer basis points (bps).
 * 1% = 100 bps. Never assume a single GST rate applies to all medicines.
 *
 * Regulatory note: Effective 22 Sep 2025 (GST 2.0 rationalization), most
 * finished pharmaceutical formulations under HSN 3003/3004 moved from 12%
 * to 5%, and notified life-saving drugs moved to 0%. Historical slabs (12%,
 * 28%) and 18% (e.g., APIs/consumables/nicotine polacrilex gum) remain
 * selectable for full product configurability and historical records.
 */
export const COMMON_GST_RATE_BPS = [
  { bps: 0, label: "0% (Exempt / Nil)" },
  { bps: 500, label: "5% (2.5% + 2.5%)" },
  { bps: 1200, label: "12% (6% + 6% — Legacy / Select)" },
  { bps: 1800, label: "18% (9% + 9%)" },
  { bps: 2800, label: "28% (14% + 14%)" },
] as const;

export const INDIAN_STATE_CODES: Record<string, string> = {
  "01": "Jammu & Kashmir",
  "02": "Himachal Pradesh",
  "03": "Punjab",
  "04": "Chandigarh",
  "05": "Uttarakhand",
  "06": "Haryana",
  "07": "Delhi",
  "08": "Rajasthan",
  "09": "Uttar Pradesh",
  "10": "Bihar",
  "11": "Sikkim",
  "12": "Arunachal Pradesh",
  "13": "Nagaland",
  "14": "Manipur",
  "15": "Mizoram",
  "16": "Tripura",
  "17": "Meghalaya",
  "18": "Assam",
  "19": "West Bengal",
  "20": "Jharkhand",
  "21": "Odisha",
  "22": "Chhattisgarh",
  "23": "Madhya Pradesh",
  "24": "Gujarat",
  "26": "Dadra & Nagar Haveli and Daman & Diu",
  "27": "Maharashtra",
  "29": "Karnataka",
  "30": "Goa",
  "31": "Lakshadweep",
  "32": "Kerala",
  "33": "Tamil Nadu",
  "34": "Puducherry",
  "35": "Andaman & Nicobar Islands",
  "36": "Telangana",
  "37": "Andhra Pradesh",
  "38": "Ladakh",
  "97": "Other Territory",
};

const GSTIN_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const GSTIN_FORMAT_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const HSN_REGEX = /^[0-9]{4}$|^[0-9]{6}$|^[0-9]{8}$/;
const RULE46_INVOICE_REGEX = /^[A-Za-z0-9\-/]{1,16}$/;

export interface GstinValidationResult {
  valid: boolean;
  normalized: string;
  stateCode?: string;
  stateName?: string;
  pan?: string;
  error?: string;
}

/**
 * Computes the statutory 15th check digit for a 14-character Indian GSTIN prefix
 * using the GSTN base-36 weighted mod-36 algorithm.
 */
export function computeGstinCheckChar(first14: string): string {
  const clean = first14.trim().toUpperCase();
  let sum = 0;
  for (let i = 0; i < 14; i += 1) {
    const codePoint = GSTIN_CHARS.indexOf(clean[i]);
    if (codePoint < 0) {
      throw new Error("Invalid character in GSTIN prefix.");
    }
    const factor = i % 2 === 0 ? 1 : 2;
    const product = codePoint * factor;
    const quotient = Math.floor(product / 36);
    const remainder = product % 36;
    sum += quotient + remainder;
  }
  const checkCode = (36 - (sum % 36)) % 36;
  return GSTIN_CHARS[checkCode];
}

export function validateGstin(raw: string): GstinValidationResult {
  const normalized = raw.trim().toUpperCase();
  if (!normalized) {
    return { valid: false, normalized, error: "GSTIN is required." };
  }
  if (!GSTIN_FORMAT_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: "GSTIN must be 15 characters matching Indian format (e.g. 27ABCDE1234F1Z5).",
    };
  }
  const stateCode = normalized.slice(0, 2);
  const stateName = INDIAN_STATE_CODES[stateCode];
  if (!stateName) {
    return {
      valid: false,
      normalized,
      stateCode,
      error: `Invalid Indian state code "${stateCode}" in GSTIN.`,
    };
  }
  const expectedCheck = computeGstinCheckChar(normalized.slice(0, 14));
  if (normalized[14] !== expectedCheck) {
    return {
      valid: false,
      normalized,
      stateCode,
      stateName,
      pan: normalized.slice(2, 12),
      error: `GSTIN checksum mismatch (expected final character "${expectedCheck}").`,
    };
  }
  return {
    valid: true,
    normalized,
    stateCode,
    stateName,
    pan: normalized.slice(2, 12),
  };
}

export function validateHsnCode(
  raw: string,
  options?: { minDigits?: 4 | 6 | 8 },
): { valid: boolean; normalized: string; error?: string } {
  const normalized = raw.replace(/\s+/g, "").trim();
  if (!normalized) {
    return { valid: false, normalized, error: "HSN code is required." };
  }
  if (!HSN_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: "HSN code must be 4, 6, or 8 digits (e.g. 3004 or 300490).",
    };
  }
  const minDigits = options?.minDigits ?? 4;
  if (normalized.length < minDigits) {
    return {
      valid: false,
      normalized,
      error: `HSN code must have at least ${minDigits} digits.`,
    };
  }
  return { valid: true, normalized };
}

/**
 * CGST Rule 46(b): Consecutive invoice serial number must be unique per FY,
 * max 16 characters, containing only A-Z, a-z, 0-9, hyphen (-), or slash (/).
 */
export function validateRule46InvoiceNumber(raw: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = raw.trim();
  if (!RULE46_INVOICE_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      error:
        "Invoice number must be 1–16 characters using only letters, digits, '-' or '/' (CGST Rule 46(b)).",
    };
  }
  return { valid: true, normalized };
}

/**
 * Strict YYYY-MM-DD calendar date validation (rejects malformed dates like 2026-7-5 or 2026-02-30).
 */
export function isValidIsoDateKey(raw: string): boolean {
  const clean = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return false;
  const [y, m, d] = clean.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * Incoming supplier invoice number validation (allows distributor-specific formats
 * longer than 16 chars while rejecting empty strings, control characters, or excessive length).
 */
export function validateSupplierInvoiceNumber(raw: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = raw.trim();
  if (!normalized) {
    return { valid: false, normalized, error: "Supplier invoice number is required." };
  }
  if (normalized.length > 40) {
    return {
      valid: false,
      normalized,
      error: "Supplier invoice number must be 40 characters or fewer.",
    };
  }
  if (!/^[A-Za-z0-9\-/#_.\s]{1,40}$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error:
        "Supplier invoice number may contain only letters, digits, spaces, and - / # _ . characters.",
    };
  }
  return { valid: true, normalized };
}

const IST_FY_OFFSET_MS = 330 * 60 * 1000;

export function getIndianFinancialYear(dateInput: number | Date | string): string {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) {
    throw new Error("Invalid date for financial year calculation.");
  }
  const shifted = new Date(date.getTime() + IST_FY_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1; // 1..12 in IST
  const startYear = month >= 4 ? year : year - 1;
  const endShort = String((startYear + 1) % 100).padStart(2, "0");
  return `${startYear}-${endShort}`;
}

export function formatGstRatePercent(gstRateBps?: number): string {
  const bps = gstRateBps ?? 0;
  const pct = bps / 100;
  return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(2).replace(/\.?0+$/, "")}%`;
}

export interface GstLineCalculationInput {
  quantity: number;
  unitPricePaise: number;
  discountPaise?: number;
  gstRateBps: number;
  inclusive: boolean;
  supplyType: GstSupplyType;
}

export interface GstLineCalculationResult {
  grossPaise: number;
  discountPaise: number;
  taxableValuePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalTaxPaise: number;
  lineTotalPaise: number;
  gstRateBps: number;
  inclusive: boolean;
  supplyType: GstSupplyType;
}

/**
 * Computes exact integer-paise GST breakdown for one line item.
 * - Exclusive: tax = round(taxable * rateBps / 10000); total = taxable + tax.
 * - Inclusive (standard Indian MRP billing): taxable = round(net * 10000 / (10000 + rateBps));
 *   tax = net - taxable so taxable + tax === net exactly with zero rounding drift.
 * - Intra-state split: cgst = floor(tax / 2); sgst = tax - cgst so cgst + sgst === tax.
 */
export function calculateLineGst(
  input: GstLineCalculationInput,
): GstLineCalculationResult {
  if (!Number.isSafeInteger(input.quantity) || input.quantity <= 0) {
    throw new Error("Quantity must be a positive whole number.");
  }
  if (!Number.isSafeInteger(input.unitPricePaise) || input.unitPricePaise < 0) {
    throw new Error("Unit price must be a non-negative integer in paise.");
  }
  const discountPaise = input.discountPaise ?? 0;
  if (!Number.isSafeInteger(discountPaise) || discountPaise < 0) {
    throw new Error("Discount must be a non-negative integer in paise.");
  }
  if (
    !Number.isSafeInteger(input.gstRateBps) ||
    input.gstRateBps < 0 ||
    input.gstRateBps > 5000
  ) {
    throw new Error("GST rate must be between 0% and 50% (0–5000 bps).");
  }

  const grossPaise = input.quantity * input.unitPricePaise;
  if (!Number.isSafeInteger(grossPaise)) {
    throw new Error("Line gross amount exceeds safe integer range.");
  }
  if (discountPaise > grossPaise) {
    throw new Error("Discount cannot exceed line gross value.");
  }

  const netAfterDiscount = grossPaise - discountPaise;
  let taxableValuePaise: number;
  let totalTaxPaise: number;
  let lineTotalPaise: number;

  if (input.gstRateBps === 0) {
    taxableValuePaise = netAfterDiscount;
    totalTaxPaise = 0;
    lineTotalPaise = netAfterDiscount;
  } else if (input.inclusive) {
    // Round half away from zero: floor((net * 10000 + denom / 2) / denom)
    const denom = 10000 + input.gstRateBps;
    taxableValuePaise = Math.round((netAfterDiscount * 10000) / denom);
    totalTaxPaise = netAfterDiscount - taxableValuePaise;
    lineTotalPaise = netAfterDiscount;
  } else {
    taxableValuePaise = netAfterDiscount;
    totalTaxPaise = Math.round((taxableValuePaise * input.gstRateBps) / 10000);
    lineTotalPaise = taxableValuePaise + totalTaxPaise;
  }

  if (!Number.isSafeInteger(lineTotalPaise) || lineTotalPaise < 0) {
    throw new Error("Calculated line total is invalid.");
  }

  let cgstPaise = 0;
  let sgstPaise = 0;
  let igstPaise = 0;

  if (input.supplyType === "inter_state") {
    igstPaise = totalTaxPaise;
  } else {
    // Exact integer split: remainder 1 paisa (if odd) goes to SGST so cgst + sgst === totalTaxPaise.
    cgstPaise = Math.floor(totalTaxPaise / 2);
    sgstPaise = totalTaxPaise - cgstPaise;
  }

  return {
    grossPaise,
    discountPaise,
    taxableValuePaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    totalTaxPaise,
    lineTotalPaise,
    gstRateBps: input.gstRateBps,
    inclusive: input.inclusive,
    supplyType: input.supplyType,
  };
}

/**
 * CGST Act Section 170 statutory rounding off to nearest rupee:
 * - Fraction >= 50 paise rounds UP to the next rupee.
 * - Fraction < 50 paise rounds DOWN (ignored).
 */
export function calculateSection170RoundOff(amountPaise: number): {
  roundedTotalPaise: number;
  roundOffPaise: number;
} {
  if (!Number.isSafeInteger(amountPaise) || amountPaise < 0) {
    throw new Error("Amount for rounding must be a non-negative integer in paise.");
  }
  const paiseRemainder = amountPaise % 100;
  const roundedTotalPaise =
    paiseRemainder >= 50
      ? amountPaise + (100 - paiseRemainder)
      : amountPaise - paiseRemainder;
  return {
    roundedTotalPaise,
    roundOffPaise: roundedTotalPaise - amountPaise,
  };
}

export function resolveSupplyType(
  storeState?: string,
  partyState?: string,
  storeGstin?: string,
  partyGstin?: string,
): GstSupplyType {
  const sCode =
    storeGstin && storeGstin.trim().length >= 2
      ? storeGstin.trim().slice(0, 2)
      : "";
  const pCode =
    partyGstin && partyGstin.trim().length >= 2
      ? partyGstin.trim().slice(0, 2)
      : "";

  if (sCode && pCode) {
    return sCode === pCode ? "intra_state" : "inter_state";
  }

  const sState = storeState?.trim().toLowerCase() || "";
  const pState = partyState?.trim().toLowerCase() || "";
  if (sState && pState) {
    return sState === pState ? "intra_state" : "inter_state";
  }

  return "intra_state";
}

export function formatPaiseAsInr(paise: number): string {
  const sign = paise < 0 ? "-" : "";
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  return `${sign}₹${rupees.toLocaleString("en-IN")}.${frac}`;
}

export function buildRule46NoteNumber(
  prefix: "CN" | "DN" | "INV",
  financialYear: string,
  sequence: number,
): string {
  // Format: CN/2526/00001 -> 13 chars (strictly <= 16 chars, CGST Rule 46(b))
  const fyCompact = financialYear.replace(/[^0-9]/g, "").slice(2, 6) || "2526";
  const seqStr = String(Math.max(1, Math.floor(sequence))).padStart(5, "0");
  const candidate = `${prefix}/${fyCompact}/${seqStr}`;
  return candidate.slice(0, 16);
}

/**
 * Deterministic Firestore sentinel key for Rule 46(b) GST note uniqueness
 * (`gstNoteNumbers/{numberKey}`). Matches `buildGstNoteNumberKey` in firestore.rules.
 */
export function buildGstNoteNumberKey(
  noteType: "credit_note" | "debit_note",
  financialYear: string,
  noteNumber: string,
): string {
  const cleanFy = financialYear.trim();
  const normalizedNo = noteNumber
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "_");
  return `${noteType}__${cleanFy}__${normalizedNo}`;
}

/**
 * Exact integer-string INR -> paise parser (avoids IEEE-754 float drift such as 19.99 * 100 === 1998.9999999999998).
 * Accepts optional leading whitespace, digits, and up to 2 decimal places. Returns null if invalid.
 */
export function parseRupeesToPaise(raw: string): number | null {
  const clean = raw.trim();
  if (!clean) return 0;
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(clean);
  if (!match) return null;
  const rupees = Number(match[1]);
  const fracStr = (match[2] ?? "").padEnd(2, "0");
  const paisePart = Number(fracStr);
  const total = rupees * 100 + paisePart;
  return Number.isSafeInteger(total) && total >= 0 ? total : null;
}

/**
 * CGST Act Section 34(2) statutory deadline for declaring a credit note:
 * 30 November following the end of the financial year in which the original supply was made.
 * (Actual return filing deadline can be earlier if the annual return is filed before 30 Nov.)
 */
export function getCreditNoteDeadlineIso(supplyDateInput: number | Date | string): string {
  const fy = getIndianFinancialYear(supplyDateInput); // e.g., "2025-26"
  const startYear = Number(fy.slice(0, 4));
  const endYear = startYear + 1;
  return `${endYear}-11-30`;
}

