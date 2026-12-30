const IST_TIME_ZONE = "Asia/Kolkata";
export const IST_OFFSET_MS = 330 * 60 * 1000;

const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 2,
});

const dateFormatterIN = new Intl.DateTimeFormat("en-IN", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: IST_TIME_ZONE,
});

/**
 * Formats a Date or timestamp as YYYY-MM-DD in the local timezone (never UTC-shifted).
 * Defaults to the current date/time.
 */
export function formatLocalDateKey(input: Date | number = new Date()): string {
  const date = input instanceof Date ? input : new Date(input);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Formats a Date or timestamp as YYYY-MM-DD specifically in IST (Asia/Kolkata).
 * Useful for Indian pharmacy invoice/report keys regardless of device timezone.
 */
export function formatIstDateKey(input: Date | number = new Date()): string {
  const date = input instanceof Date ? input : new Date(input);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: IST_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  return `${year}-${month}-${day}`;
}

export function isValidIsoDateKey(dateKey: string): boolean {
  const clean = dateKey.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

/**
 * Converts a strict YYYY-MM-DD calendar date into exact [00:00:00.000 IST, next-day 00:00:00.000 IST)
 * UTC epoch bounds regardless of host/browser timezone. Returns null if invalid.
 */
export function istDateKeyToBoundsMs(dateKey: string): {
  startMs: number;
  endMs: number;
  inclusiveEndMs: number;
} | null {
  if (!isValidIsoDateKey(dateKey)) return null;
  const [year, month, day] = dateKey.trim().split("-").map(Number);
  const startMs = Date.UTC(year, month - 1, day, 0, 0, 0, 0) - IST_OFFSET_MS;
  const endMs = startMs + 86_400_000;
  return {
    startMs,
    endMs,
    inclusiveEndMs: endMs - 1,
  };
}

/**
 * Converts a strict YYYY-MM-DD calendar date into 12:00:00 IST epoch milliseconds
 * without using browser-local timezone constructors. Returns null if invalid.
 */
export function tryIstDateKeyToNoonMs(dateKey: string): number | null {
  const bounds = istDateKeyToBoundsMs(dateKey);
  if (!bounds) return null;
  return bounds.startMs + 12 * 3_600_000;
}

export function istDateKeyToNoonMs(dateKey: string): number {
  const parsed = tryIstDateKeyToNoonMs(dateKey);
  if (parsed === null) {
    throw new Error("Please enter a valid calendar date.");
  }
  return parsed;
}

/**
 * Computes exact [00:00:00.000 IST, next-day 00:00:00.000 IST) UTC epoch bounds
 * regardless of host/browser timezone (UTC, Asia/Kolkata, America/New_York, Asia/Tokyo).
 */
export function getIstDayBoundsMs(atDateMs = Date.now()): {
  startMs: number;
  endMs: number;
  dateKey: string;
  year: number;
  month: number;
  day: number;
  hour: number;
} {
  const shifted = new Date(atDateMs + IST_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const hour = shifted.getUTCHours();
  const startMs = Date.UTC(year, month - 1, day, 0, 0, 0, 0) - IST_OFFSET_MS;
  return {
    startMs,
    endMs: startMs + 86_400_000,
    dateKey: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    year,
    month,
    day,
    hour,
  };
}

const timeFormatterIN = new Intl.DateTimeFormat("en-IN", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
  timeZone: IST_TIME_ZONE,
});

/**
 * Formats a timestamp in Indian English format (DD MMM YYYY, IST).
 */
export function formatDateIN(timestamp: number): string {
  return dateFormatterIN.format(new Date(timestamp));
}

/**
 * Formats a timestamp's clock time in IST (e.g., "02:35 pm") regardless of device timezone.
 */
export function formatIstTime(timestamp: number): string {
  return timeFormatterIN.format(new Date(timestamp));
}

/**
 * Formats integer paise as Indian Rupees (₹).
 */
export function formatINR(paise: number): string {
  return inrFormatter.format(paise / 100);
}

/**
 * Generates a collision-safe sequential invoice number (INV-YYYYMMDD-NNN)
 * for the given IST YYYY-MM-DD date key against existing invoice numbers.
 */
export function suggestUniqueInvoiceNumber(
  existingInvoiceNumbers: string[],
  dateKey: string,
): string {
  const digits = /^\d{4}-\d{2}-\d{2}$/.test(dateKey.trim())
    ? dateKey.trim().replace(/-/g, "")
    : formatIstDateKey().replace(/-/g, "");
  const prefix = `INV-${digits}-`;
  const existingSet = new Set(
    existingInvoiceNumbers.map((inv) => inv.trim().toUpperCase()),
  );
  let maxSeq = 0;
  for (const inv of existingSet) {
    if (inv.startsWith(prefix)) {
      const tail = inv.slice(prefix.length);
      if (/^\d+$/.test(tail)) {
        const parsed = Number(tail);
        if (Number.isSafeInteger(parsed) && parsed > maxSeq) {
          maxSeq = parsed;
        }
      }
    }
  }
  let candidateSeq = maxSeq + 1;
  let candidate = `${prefix}${String(candidateSeq).padStart(3, "0")}`;
  while (existingSet.has(candidate.toUpperCase())) {
    candidateSeq += 1;
    candidate = `${prefix}${String(candidateSeq).padStart(3, "0")}`;
  }
  return candidate;
}
