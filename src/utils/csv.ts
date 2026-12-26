/**
 * Shared RFC 4180 CSV escaping and spreadsheet formula-injection neutralization
 * (Excel / LibreOffice Calc / Google Sheets CWE-1236 protection).
 */

const FORMULA_TRIGGER_REGEX = /^\s*[=+\-@\t\r]/;

/**
 * Neutralizes spreadsheet formula triggers (including those preceded by spaces
 * or other leading whitespace) by prefixing a single quote `'`.
 */
export function neutralizeCsvFormula(value: string): string {
  if (FORMULA_TRIGGER_REGEX.test(value)) {
    return `'${value}`;
  }
  return value;
}

/**
 * Formats a single cell value safely for CSV export.
 * - Converts null/undefined to "".
 * - Neutralizes leading `=`, `+`, `-`, `@`, `\t`, `\r` (even after whitespace).
 * - Escapes embedded quotes as `""` and quotes cells containing `,`, `"`, `\r`, or `\n`
 *   (or always quotes when `alwaysQuote` is true).
 */
export function escapeCsvCell(value: unknown, alwaysQuote = false): string {
  const safe = neutralizeCsvFormula(String(value ?? ""));
  if (alwaysQuote || /[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Builds a complete CSV document with header and rows using safe cell escaping.
 */
export function buildSafeCsv(
  headers: unknown[],
  rows: unknown[][],
  options?: { alwaysQuote?: boolean },
): string {
  const alwaysQuote = options?.alwaysQuote ?? false;
  const headerLine = headers.map((h) => escapeCsvCell(h, alwaysQuote)).join(",");
  const dataLines = rows.map((row) =>
    row.map((cell) => escapeCsvCell(cell, alwaysQuote)).join(","),
  );
  return [headerLine, ...dataLines].join("\n");
}
