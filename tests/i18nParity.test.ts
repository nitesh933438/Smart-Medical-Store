import { describe, expect, it } from "vitest";
import {
  formatCurrencyINR,
  formatLocalizedDate,
  formatLocalizedNumber,
  getAppDictionaryEntry,
  getAppLabelKeys,
  getComplianceDictionaryEntry,
  getComplianceLabelKeys,
} from "../src/utils/i18n";
import { MODULE_DICTIONARIES } from "../src/utils/i18nRegistry";

function extractPlaceholders(text: string): string[] {
  return (text.match(/\{[a-zA-Z0-9_]+\}/g) ?? []).sort();
}

describe("English / Hindi translation parity & locale formatting", () => {
  it("provides non-empty en and hi translations with matching placeholders for every Compliance label", () => {
    const keys = getComplianceLabelKeys();
    expect(keys.length).toBeGreaterThan(20);
    for (const key of keys) {
      const entry = getComplianceDictionaryEntry(key);
      expect(entry.en.trim().length, `LABELS.${key}.en`).toBeGreaterThan(0);
      expect(entry.hi.trim().length, `LABELS.${key}.hi`).toBeGreaterThan(0);
      expect(extractPlaceholders(entry.hi)).toEqual(extractPlaceholders(entry.en));
    }
  });

  it("provides non-empty en and hi translations with matching placeholders for every App label", () => {
    const keys = getAppLabelKeys();
    expect(keys.length).toBeGreaterThan(80);
    for (const key of keys) {
      const entry = getAppDictionaryEntry(key);
      expect(entry.en.trim().length, `APP_LABELS.${key}.en`).toBeGreaterThan(0);
      expect(entry.hi.trim().length, `APP_LABELS.${key}.hi`).toBeGreaterThan(0);
      expect(extractPlaceholders(entry.hi)).toEqual(extractPlaceholders(entry.en));
    }
  });

  it("provides complete en/hi parity and placeholder matching across all 27 module dictionaries", () => {
    const dictEntries = Object.entries(MODULE_DICTIONARIES);
    expect(dictEntries.length).toBe(27);

    let totalKeys = 0;
    for (const [dictName, dict] of dictEntries) {
      const keys = Object.keys(dict);
      expect(keys.length, `${dictName} should not be empty`).toBeGreaterThan(0);
      totalKeys += keys.length;
      for (const key of keys) {
        const entry = dict[key];
        expect(entry.en.trim().length, `${dictName}.${key}.en`).toBeGreaterThan(0);
        expect(entry.hi.trim().length, `${dictName}.${key}.hi`).toBeGreaterThan(0);
        expect(
          extractPlaceholders(entry.hi),
          `${dictName}.${key} placeholders`,
        ).toEqual(extractPlaceholders(entry.en));
      }
    }

    expect(totalKeys).toBeGreaterThan(2000);
  });

  it("formats INR from integer paise consistently across en and hi locales", () => {
    const en = formatCurrencyINR(123450, "en");
    const hi = formatCurrencyINR(123450, "hi");
    expect(en).toContain("1,234.50");
    expect(hi).toContain("1,234.50");
    expect(formatCurrencyINR(Number.NaN, "en")).toContain("0.00");
  });

  it("formats timestamps and numbers safely for both locales", () => {
    expect(formatLocalizedDate(undefined, "en")).toBe("Not yet confirmed");
    expect(formatLocalizedDate(undefined, "hi")).toBe("अभी पुष्टि नहीं हुई");
    expect(formatLocalizedDate(1700000000000, "en").length).toBeGreaterThan(3);
    expect(formatLocalizedDate(1700000000000, "hi").length).toBeGreaterThan(3);
    expect(formatLocalizedNumber(100000, "en")).toBe("1,00,000");
  });
});
