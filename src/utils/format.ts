const IST_TIME_ZONE = "Asia/Kolkata";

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

/**
 * Formats a timestamp in Indian English format (DD MMM YYYY, IST).
 */
export function formatDateIN(timestamp: number): string {
  return dateFormatterIN.format(new Date(timestamp));
}

/**
 * Formats integer paise as Indian Rupees (₹).
 */
export function formatINR(paise: number): string {
  return inrFormatter.format(paise / 100);
}
