import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import {
  AppError,
  getExactErrorEntries,
  getFirebaseErrorEntries,
  getPatternErrorRules,
  localizeError,
  logAndLocalizeError,
} from "../src/utils/errorLocalization";

function extractPlaceholders(text: string): string[] {
  return (text.match(/\{[a-zA-Z0-9_]+\}/g) ?? []).sort();
}

function collectBackendLiteralThrows(dir: string): string[] {
  const literals = new Set<string>();
  const walk = (current: string) => {
    for (const entry of readdirSync(current)) {
      const full = join(current, entry);
      const st = statSync(full);
      if (st.isDirectory()) {
        walk(full);
      } else if (
        /\.ts$/.test(entry) &&
        !full.includes("utils/i18n") &&
        !full.includes("errorLocalization")
      ) {
        const src = readFileSync(full, "utf8");
        const sf = ts.createSourceFile(full, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
        const visit = (node: ts.Node) => {
          if (ts.isThrowStatement(node) && node.expression && ts.isNewExpression(node.expression)) {
            if (node.expression.expression.getText(sf).includes("Error")) {
              const arg = node.expression.arguments?.[0];
              if (arg && (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg))) {
                literals.add(arg.text);
              }
            }
          }
          ts.forEachChild(node, visit);
        };
        visit(sf);
      }
    }
  };
  walk(dir);
  return [...literals].sort();
}

describe("Backend-to-UI error localization", () => {
  it("enforces non-empty en/hi strings, unique codes, and placeholder parity across all error dictionaries", () => {
    const exact = getExactErrorEntries();
    const firebase = getFirebaseErrorEntries();
    const patterns = getPatternErrorRules();
    const seenCodes = new Set<string>();

    for (const [raw, entry] of Object.entries(exact)) {
      expect(entry.code.length, `code for "${raw}"`).toBeGreaterThan(2);
      expect(seenCodes.has(entry.code), `duplicate code ${entry.code}`).toBe(false);
      seenCodes.add(entry.code);
      expect(entry.en.trim().length, `en for ${entry.code}`).toBeGreaterThan(0);
      expect(entry.hi.trim().length, `hi for ${entry.code}`).toBeGreaterThan(0);
      expect(extractPlaceholders(entry.hi), entry.code).toEqual(extractPlaceholders(entry.en));
    }

    for (const [fbCode, entry] of Object.entries(firebase)) {
      expect(seenCodes.has(entry.code), `duplicate code ${entry.code}`).toBe(false);
      seenCodes.add(entry.code);
      expect(entry.en.trim().length, `firebase ${fbCode} en`).toBeGreaterThan(0);
      expect(entry.hi.trim().length, `firebase ${fbCode} hi`).toBeGreaterThan(0);
    }

    for (const rule of patterns) {
      expect(seenCodes.has(rule.code), `duplicate code ${rule.code}`).toBe(false);
      seenCodes.add(rule.code);
      expect(rule.en.trim().length, `${rule.code} en`).toBeGreaterThan(0);
      expect(rule.hi.trim().length, `${rule.code} hi`).toBeGreaterThan(0);
      const declared = new Set(rule.params.map((p) => `{${p}}`));
      const enPlaceholders = extractPlaceholders(rule.en);
      const hiPlaceholders = extractPlaceholders(rule.hi);
      expect(hiPlaceholders, `${rule.code} en/hi placeholder parity`).toEqual(enPlaceholders);
      for (const placeholder of enPlaceholders) {
        expect(declared.has(placeholder), `${rule.code} undeclared placeholder ${placeholder}`).toBe(true);
      }
    }
  });

  it("maps every literal Error(...) thrown across src/database, src/utils/barcode.ts, and src/utils/gst.ts", () => {
    const dbLiterals = collectBackendLiteralThrows(join(process.cwd(), "src"));
    expect(dbLiterals.length).toBeGreaterThanOrEqual(300);

    const sentinel = "__UNMAPPED_FALLBACK__";
    const missing: string[] = [];
    for (const msg of dbLiterals) {
      const en = localizeError(new Error(msg), "en", sentinel);
      const hi = localizeError(new Error(msg), "hi", sentinel);
      if (en === sentinel || hi === sentinel) {
        missing.push(msg);
      }
    }
    expect(missing).toEqual([]);
  });

  it("maps typed AppError codes and Firebase Auth/Firestore machine codes safely", () => {
    const appErr = new AppError("JE_UNBALANCED", { debits: "1000p", credits: "900p" });
    expect(localizeError(appErr, "en")).toContain("1000p");
    expect(localizeError(appErr, "hi")).toContain("असंतुलित");

    expect(localizeError({ code: "permission-denied", message: "Missing or insufficient permissions." }, "en"))
      .toBe("You do not have permission to perform this action.");
    expect(localizeError({ code: "firestore/unavailable", message: "Network down" }, "hi"))
      .toContain("अस्थायी रूप से अनुपलब्ध");
    expect(localizeError({ code: "auth/invalid-credential", message: "auth raw" }, "hi"))
      .toContain("अमान्य ईमेल या पासवर्ड");
  });

  it("maps parameterized backend errors and sync conflicts in both languages", () => {
    const conflict = "Cloud update for sales/inv-42 conflicts with unsynced local changes.";
    expect(localizeError(conflict, "en")).toContain("sales/inv-42");
    expect(localizeError(conflict, "hi")).toContain("असिंक स्थानीय बदलावों");

    const stock = "Insufficient unexpired, non-recalled stock for Amoxicillin. Available: 2. Required: 5.";
    expect(localizeError(new Error(stock), "hi")).toContain("Amoxicillin");
    expect(localizeError(new Error(stock), "hi")).toContain("उपलब्ध: 2");

    const csv = 'Row 4: invalid date "99/99/2026". Expected YYYY-MM-DD or DD/MM/YYYY.';
    expect(localizeError(new Error(csv), "hi")).toContain("पंक्ति 4");

    const licence = "Drug licence DL-2026-99 already exists.";
    expect(localizeError(new Error(licence), "hi")).toContain("DL-2026-99");

    const wrapped =
      "Cloud authorization failed — sale was NOT completed: Prescription RX-10 expired on 2026-01-01.";
    expect(localizeError(new Error(wrapped), "hi")).toContain("बिक्री पूरी नहीं हुई");
    expect(localizeError(new Error(wrapped), "hi")).toContain("RX-10");

    const prereq =
      "Cloud prerequisites are not ready for restricted dispensing: Prescription RX-7 is missing in cloud; Batch B1 is missing in cloud.";
    expect(localizeError(new Error(prereq), "hi")).toContain("क्लाउड पूर्व-आवश्यकताएँ");
    expect(localizeError(new Error(prereq), "hi")).toContain("RX-7");
  });

  it("sanitizes sensitive details, stack traces, internal paths, and unknown runtime errors", () => {
    const fallbackEn = "Safe English fallback";
    const fallbackHi = "सुरक्षित हिंदी संदेश";

    const sensitiveCases: unknown[] = [
      new Error("TypeError: Cannot read properties of undefined (reading 'id')"),
      new Error("Error at saveSale (/app/src/salesService.ts:42:10)"),
      new Error("Permission error at tenants/store-123/sales/doc-456"),
      new Error("Invalid config apiKey=AIzaSySecretValue"),
      new Error("Bearer eyJhbGciOiJIUzI1NiJ9.token"),
      new Error("<html>502 Bad Gateway</html>"),
      new Error("Unexpected internal English error never mapped"),
      null,
      undefined,
      42,
      {},
    ];

    for (const c of sensitiveCases) {
      expect(localizeError(c, "en", fallbackEn)).toBe(fallbackEn);
      expect(localizeError(c, "hi", fallbackHi)).toBe(fallbackHi);
    }

    // Default generic fallback when none provided
    expect(localizeError(null, "en")).toBe("Something went wrong. Please try again.");
    expect(localizeError(null, "hi")).toBe("कुछ गलत हो गया। कृपया फिर से प्रयास करें।");
  });

  it("preserves diagnostic details in developer logs while returning safe localized UI text", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const raw = new Error("Internal secret trace tenants/secret/doc");
    const uiMsg = logAndLocalizeError("SalesPage.save", raw, "hi", "बिक्री सहेजी नहीं जा सकी।");

    expect(uiMsg).toBe("बिक्री सहेजी नहीं जा सकी।");
    expect(spy).toHaveBeenCalledWith("[SalesPage.save]", raw);
    spy.mockRestore();
  });
});
