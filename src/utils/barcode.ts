/**
 * Pure offline barcode helpers:
 * - EAN-13 validation & internal pharmacy barcode generation (prefix "200"–"299",
 *   reserved by GS1 for in-store / restricted circulation).
 * - Deterministic SVG path/rect rendering for EAN-13 (zero external libraries).
 * - Camera `BarcodeDetector` support check & USB scanner burst detector.
 */

const L_CODES = [
  "0001101", "0011001", "0010011", "0111101", "0100011",
  "0110001", "0101111", "0111011", "0110111", "0001011",
];
const G_CODES = [
  "0100111", "0110011", "0011011", "0100001", "0011101",
  "0111001", "0000101", "0010001", "0001001", "0010111",
];
const R_CODES = [
  "1110010", "1100110", "1101100", "1000010", "1011100",
  "1001110", "1010000", "1000100", "1001000", "1110100",
];
const FIRST_DIGIT_PATTERNS = [
  "LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG",
  "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL",
];

export function computeEan13CheckDigit(first12: string): string {
  const digits = first12.trim();
  if (!/^[0-9]{12}$/.test(digits)) {
    throw new Error("EAN-13 prefix must be exactly 12 numeric digits.");
  }
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const n = Number(digits[i]);
    sum += i % 2 === 0 ? n : n * 3;
  }
  const mod = sum % 10;
  return String(mod === 0 ? 0 : 10 - mod);
}

export function isValidEan13(code: string): boolean {
  const clean = code.trim();
  if (!/^[0-9]{13}$/.test(clean)) return false;
  return computeEan13CheckDigit(clean.slice(0, 12)) === clean[12];
}

/**
 * Generates a deterministic valid in-store EAN-13 barcode (GS1 prefix 200)
 * from any string seed (e.g. medicineId or batchId).
 */
export function generateInternalEan13(seed: string): string {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  const body = String(hash % 1_000_000_000).padStart(9, "0");
  const prefix12 = `200${body}`;
  return `${prefix12}${computeEan13CheckDigit(prefix12)}`;
}

/**
 * Encodes a valid EAN-13 barcode into a binary bar bitstring for offline SVG rendering.
 */
export function encodeEan13Bits(code: string): string {
  const clean = code.trim();
  if (!isValidEan13(clean)) {
    throw new Error("Cannot encode invalid EAN-13 barcode.");
  }
  const first = Number(clean[0]);
  const pattern = FIRST_DIGIT_PATTERNS[first];
  let bits = "101"; // Start guard
  for (let i = 1; i <= 6; i += 1) {
    const d = Number(clean[i]);
    bits += pattern[i - 1] === "L" ? L_CODES[d] : G_CODES[d];
  }
  bits += "01010"; // Center guard
  for (let i = 7; i <= 12; i += 1) {
    bits += R_CODES[Number(clean[i])];
  }
  bits += "101"; // End guard
  return bits;
}

/**
 * Renders an EAN-13 barcode as a clean, printable SVG string (no innerHTML injection:
 * strictly validated numeric digits + static bar rect primitives).
 */
export function buildEan13BarRects(code: string): Array<{ x: number; w: number }> {
  const bits = encodeEan13Bits(code);
  const rects: Array<{ x: number; w: number }> = [];
  let i = 0;
  while (i < bits.length) {
    if (bits[i] === "1") {
      const start = i;
      while (i < bits.length && bits[i] === "1") i += 1;
      rects.push({ x: start, w: i - start });
    } else {
      i += 1;
    }
  }
  return rects;
}

export function isCameraBarcodeSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "BarcodeDetector" in window &&
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

/**
 * Detects rapid keystroke bursts typical of USB HID barcode scanners
 * (typically < 45ms between characters ending with Enter).
 */
export function createUsbScannerTracker(
  onScan: (barcode: string) => void,
  options?: { maxGapMs?: number; minLength?: number },
) {
  const maxGapMs = options?.maxGapMs ?? 45;
  const minLength = options?.minLength ?? 4;
  let buffer = "";
  let lastKeyAt = 0;

  return {
    handleKeyDown(key: string, now = Date.now()) {
      if (key === "Enter") {
        const result = buffer.trim();
        buffer = "";
        lastKeyAt = 0;
        if (result.length >= minLength) {
          onScan(result);
          return true;
        }
        return false;
      }

      if (key.length !== 1) return false;
      if (lastKeyAt > 0 && now - lastKeyAt > maxGapMs) {
        buffer = "";
      }
      buffer += key;
      lastKeyAt = now;
      return false;
    },
    reset() {
      buffer = "";
      lastKeyAt = 0;
    },
  };
}
