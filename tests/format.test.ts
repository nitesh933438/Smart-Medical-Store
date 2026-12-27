import { describe, expect, it } from "vitest";
import {
  formatDateIN,
  formatINR,
  formatIstDateKey,
  formatLocalDateKey,
} from "../src/utils/format";

describe("format utilities", () => {
  it("formats local date keys without UTC day shift", () => {
    const localMidnight = new Date(2026, 5, 16, 0, 15, 0);
    expect(formatLocalDateKey(localMidnight)).toBe("2026-06-16");
    expect(formatLocalDateKey(localMidnight.getTime())).toBe("2026-06-16");
  });

  it("formats IST date keys correctly across the 00:00–05:30 IST boundary", () => {
    // 2026-06-15 20:00 UTC === 2026-06-16 01:30 IST
    const utcEvening = new Date("2026-06-15T20:00:00.000Z");
    expect(utcEvening.toISOString().slice(0, 10)).toBe("2026-06-15");
    expect(formatIstDateKey(utcEvening)).toBe("2026-06-16");
  });

  it("formats Indian dates in IST", () => {
    const utcEvening = new Date("2026-06-15T20:00:00.000Z").getTime();
    expect(formatDateIN(utcEvening)).toContain("16");
    expect(formatDateIN(utcEvening)).toContain("2026");
  });

  it("formats paise as Indian Rupees", () => {
    expect(formatINR(0)).toBe("₹0.00");
    expect(formatINR(123450)).toBe("₹1,234.50");
    expect(formatINR(10000000)).toBe("₹1,00,000.00");
  });
});
