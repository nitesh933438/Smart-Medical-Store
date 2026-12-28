import type { AppLang } from "./i18n";
import { ERROR_EXACT_PART_A, type ErrorTranslationEntry } from "./i18nErrorsExactA";
import { ERROR_EXACT_PART_B } from "./i18nErrorsExactB";
import { ERROR_PATTERN_RULES, type ErrorPatternRule } from "./i18nErrorsPatterns";

/**
 * Combined exact-string lookup across all 33 lower-level TypeScript modules.
 */
export const ERROR_EXACT_MAP: Record<string, ErrorTranslationEntry> = {
  ...ERROR_EXACT_PART_A,
  ...ERROR_EXACT_PART_B,
};

/**
 * Safe bilingual mapping for common Firebase Auth & Firestore error codes.
 * Machine-readable codes are preserved in developer logs via logAndLocalizeError().
 */
export const FIREBASE_ERROR_CODE_MAP: Record<string, ErrorTranslationEntry> = {
  "permission-denied": {
    code: "FB_PERMISSION_DENIED",
    en: "You do not have permission to perform this action.",
    hi: "आपको यह कार्रवाई करने की अनुमति नहीं है।",
  },
  unauthenticated: {
    code: "FB_UNAUTHENTICATED",
    en: "Your session has expired. Please sign in again.",
    hi: "आपका सत्र समाप्त हो गया है। कृपया फिर से साइन इन करें।",
  },
  unavailable: {
    code: "FB_UNAVAILABLE",
    en: "Cloud service is temporarily unavailable. Check your internet connection and retry.",
    hi: "क्लाउड सेवा अस्थायी रूप से अनुपलब्ध है। अपना इंटरनेट कनेक्शन जाँचें और पुनः प्रयास करें।",
  },
  "deadline-exceeded": {
    code: "FB_TIMEOUT",
    en: "The request timed out. Please try again.",
    hi: "अनुरोध का समय समाप्त हो गया। कृपया पुनः प्रयास करें।",
  },
  "resource-exhausted": {
    code: "FB_QUOTA",
    en: "Service limit temporarily reached. Please wait a moment and retry.",
    hi: "सेवा सीमा अस्थायी रूप से पूरी हो गई है। कृपया थोड़ा इंतज़ार करें और पुनः प्रयास करें।",
  },
  "failed-precondition": {
    code: "FB_PRECONDITION",
    en: "The required cloud setup or index is not ready yet. Please contact the administrator.",
    hi: "आवश्यक क्लाउड सेटअप या इंडेक्स अभी तैयार नहीं है। कृपया व्यवस्थापक से संपर्क करें।",
  },
  "not-found": {
    code: "FB_NOT_FOUND",
    en: "The requested record was not found.",
    hi: "अनुरोधित रिकॉर्ड नहीं मिला।",
  },
  "already-exists": {
    code: "FB_ALREADY_EXISTS",
    en: "This record already exists.",
    hi: "यह रिकॉर्ड पहले से मौजूद है।",
  },
  aborted: {
    code: "FB_ABORTED",
    en: "A conflicting update occurred. Please retry the action.",
    hi: "एक विरोधाभासी अपडेट हुआ। कृपया यह कार्रवाई पुनः करें।",
  },
  cancelled: {
    code: "FB_CANCELLED",
    en: "The operation was cancelled.",
    hi: "यह कार्रवाई रद्द कर दी गई।",
  },
  "invalid-argument": {
    code: "FB_INVALID_ARG",
    en: "Some entered details are invalid. Please review and try again.",
    hi: "दर्ज किए गए कुछ विवरण अमान्य हैं। कृपया जाँच कर पुनः प्रयास करें।",
  },
  "auth/network-request-failed": {
    code: "FB_AUTH_NETWORK",
    en: "Network error. Please check your internet connection.",
    hi: "नेटवर्क त्रुटि। कृपया अपना इंटरनेट कनेक्शन जाँचें।",
  },
  "auth/too-many-requests": {
    code: "FB_AUTH_RATE_LIMIT",
    en: "Too many attempts. Please wait a while and try again.",
    hi: "बहुत अधिक प्रयास किए गए हैं। कृपया थोड़ी देर बाद पुनः प्रयास करें।",
  },
  "auth/user-disabled": {
    code: "FB_AUTH_DISABLED",
    en: "This account has been disabled. Contact the administrator.",
    hi: "यह खाता निष्क्रिय कर दिया गया है। व्यवस्थापक से संपर्क करें।",
  },
  "auth/requires-recent-login": {
    code: "FB_AUTH_RECENT_LOGIN",
    en: "For security, please sign in again before continuing.",
    hi: "सुरक्षा के लिए जारी रखने से पहले कृपया फिर से साइन इन करें।",
  },
  "auth/invalid-credential": {
    code: "FB_AUTH_INVALID_CRED",
    en: "Invalid email or password.",
    hi: "अमान्य ईमेल या पासवर्ड।",
  },
  "auth/popup-closed-by-user": {
    code: "FB_AUTH_POPUP_CLOSED",
    en: "Sign-in window was closed before completing.",
    hi: "साइन-इन विंडो पूरी होने से पहले बंद कर दी गई।",
  },
  "auth/popup-blocked": {
    code: "FB_AUTH_POPUP_BLOCKED",
    en: "Browser blocked the sign-in popup. Allow popups and try again.",
    hi: "ब्राउज़र ने साइन-इन पॉपअप ब्लॉक कर दिया। पॉपअप अनुमति दें और फिर प्रयास करें।",
  },
};

const GENERIC_FALLBACK: Record<AppLang, string> = {
  en: "Something went wrong. Please try again.",
  hi: "कुछ गलत हो गया। कृपया फिर से प्रयास करें।",
};

const WRAPPER_PREFIXES: {
  pattern: RegExp;
  en: string;
  hi: string;
}[] = [
  {
    pattern: /^Unable to verify cloud prerequisites before restricted dispensing:\s*(.+)$/,
    en: "Unable to verify cloud prerequisites before restricted dispensing: {detail}",
    hi: "प्रतिबंधित दवा वितरण से पहले क्लाउड पूर्व-आवश्यकताओं का सत्यापन नहीं हो सका: {detail}",
  },
  {
    pattern: /^Cloud prerequisite check failed after sync:\s*(.+)$/,
    en: "Cloud prerequisite check failed after sync: {detail}",
    hi: "सिंक के बाद क्लाउड पूर्व-आवश्यकता जाँच विफल रही: {detail}",
  },
  {
    pattern: /^Cloud authorization failed — sale was NOT completed:\s*(.+)$/,
    en: "Cloud authorization failed — sale was NOT completed: {detail}",
    hi: "क्लाउड प्राधिकरण विफल रहा — बिक्री पूरी नहीं हुई: {detail}",
  },
];

/**
 * Detects potentially sensitive or internal technical text that must NEVER be
 * shown verbatim to end users.
 */
const SENSITIVE_OR_INTERNAL_PATTERNS: RegExp[] = [
  /\bat\s+[\w$.<>]+\s+\([^)]+:\d+:\d+\)/, // stack trace frame
  /\b(tenants|platformAdmins|storeApplications|staffInvitations)\/[^\s]+/, // internal Firestore path
  /\b(api[_-]?key|secret|bearer\s+|id[_-]?token|refresh[_-]?token|password\s*=|private[_-]?key)\b/i,
  /\b(TypeError|ReferenceError|SyntaxError|RangeError|URIError|Cannot read propert)/,
  /\b(FirebaseError|IndexedDB|DexieError|AbortError|QuotaExceededError)\b/,
  /[{}<>]{3,}/, // raw JSON/HTML blobs
  /\n/, // multi-line technical trace
];

const ERROR_CODE_INDEX: Record<string, { en: string; hi: string }> = (() => {
  const index: Record<string, { en: string; hi: string }> = {};
  for (const entry of Object.values(ERROR_EXACT_MAP)) {
    index[entry.code] = { en: entry.en, hi: entry.hi };
  }
  for (const entry of Object.values(FIREBASE_ERROR_CODE_MAP)) {
    index[entry.code] = { en: entry.en, hi: entry.hi };
  }
  for (const rule of ERROR_PATTERN_RULES) {
    index[rule.code] = { en: rule.en, hi: rule.hi };
  }
  return index;
})();

/**
 * Optional typed Error subclass carrying a centralized machine-readable code
 * and interpolation parameters for future callers.
 */
export class AppError extends Error {
  readonly code: string;
  readonly params?: Record<string, string | number>;

  constructor(
    code: string,
    params?: Record<string, string | number>,
    diagnosticMessage?: string,
  ) {
    super(diagnosticMessage ?? code);
    this.name = "AppError";
    this.code = code;
    this.params = params;
  }
}

function interpolate(
  template: string,
  params?: Record<string, string | number>,
): string {
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_match, key: string) =>
    key in params ? String(params[key]) : `{${key}}`,
  );
}

function isSafeDisplayText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  return !SENSITIVE_OR_INTERNAL_PATTERNS.some((re) => re.test(trimmed));
}

function extractFirebaseCode(err: unknown): string | null {
  if (typeof err !== "object" || err === null || !("code" in err)) return null;
  const raw = (err as { code?: unknown }).code;
  if (typeof raw !== "string") return null;
  const normalized = raw.trim().toLowerCase();
  return normalized.startsWith("firestore/")
    ? normalized.slice("firestore/".length)
    : normalized;
}

function translateRawMessage(
  raw: string,
  lang: AppLang,
  depth = 0,
): string | null {
  const trimmed = raw.trim();
  if (!trimmed || depth > 3) return null;

  // 1. Exact lookup
  const exact = ERROR_EXACT_MAP[trimmed];
  if (exact) return exact[lang];

  // 2. Known wrapper prefixes with recursive inner localization
  for (const wrapper of WRAPPER_PREFIXES) {
    const m = trimmed.match(wrapper.pattern);
    if (m) {
      const innerRaw = m[1].trim();
      const innerTranslated = translateRawMessage(innerRaw, lang, depth + 1);
      if (innerTranslated) {
        return interpolate(wrapper[lang], { detail: innerTranslated });
      }
      return interpolate(wrapper[lang], { detail: GENERIC_FALLBACK[lang] });
    }
  }

  // 3. Parameterized pattern rules
  for (const rule of ERROR_PATTERN_RULES) {
    const m = trimmed.match(rule.pattern);
    if (!m) continue;
    const params: Record<string, string | number> = {};
    rule.params.forEach((key, idx) => {
      let val = m[idx + 1] ?? "";
      // Recursively localize nested GST/issue details when appropriate
      if (key === "detail" || key === "issues") {
        const parts = val.split(/;\s*/).map((part) => {
          const clean = part.replace(/\.\s*$/, "").trim();
          const nested = translateRawMessage(clean, lang, depth + 1);
          return nested ?? (isSafeDisplayText(part) ? part : GENERIC_FALLBACK[lang]);
        });
        val = parts.join("; ");
      } else if (!isSafeDisplayText(val)) {
        val = "—";
      }
      params[key] = val;
    });
    return interpolate(rule[lang], params);
  }

  return null;
}

/**
 * Maps any thrown Error, FirebaseError, AppError, or backend message string
 * into a safe, localized Hindi/English user-facing string.
 * Unknown, sensitive, or internal runtime errors always fall back safely.
 */
export function localizeError(
  err: unknown,
  lang: AppLang,
  fallback?: string,
): string {
  const safeFallback =
    fallback && fallback.trim().length > 0
      ? fallback.trim()
      : GENERIC_FALLBACK[lang];

  if (err == null) return safeFallback;

  // 1. Typed AppError or object carrying a known centralized code
  if (typeof err === "object" && "code" in err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === "string" && code in ERROR_CODE_INDEX) {
      const params =
        "params" in err &&
        typeof (err as { params?: unknown }).params === "object" &&
        (err as { params?: unknown }).params !== null
          ? ((err as { params: Record<string, string | number> }).params)
          : undefined;
      return interpolate(ERROR_CODE_INDEX[code][lang], params);
    }
  }

  // 2. Firebase Auth / Firestore machine-readable code
  const fbCode = extractFirebaseCode(err);
  if (fbCode && fbCode in FIREBASE_ERROR_CODE_MAP) {
    return FIREBASE_ERROR_CODE_MAP[fbCode][lang];
  }

  // 3. Message matching (exact dictionary + wrapper prefixes + pattern rules)
  const rawMessage =
    typeof err === "string"
      ? err
      : err instanceof Error
        ? err.message
        : typeof err === "object" &&
            "message" in err &&
            typeof (err as { message?: unknown }).message === "string"
          ? (err as { message: string }).message
          : "";

  if (rawMessage) {
    const translated = translateRawMessage(rawMessage, lang);
    if (translated) return translated;
  }

  // 4. Never leak sensitive, stack-trace, path, or unknown raw English technical strings
  return safeFallback;
}

/**
 * Preserves full diagnostic details in developer console logs while returning
 * a safe, localized message for display in the UI.
 */
export function logAndLocalizeError(
  context: string,
  err: unknown,
  lang: AppLang,
  fallback?: string,
): string {
  console.error(`[${context}]`, err);
  return localizeError(err, lang, fallback);
}

/**
 * Inspection helpers for automated translation parity tests.
 */
export function getExactErrorEntries(): Record<string, ErrorTranslationEntry> {
  return ERROR_EXACT_MAP;
}

export function getFirebaseErrorEntries(): Record<string, ErrorTranslationEntry> {
  return FIREBASE_ERROR_CODE_MAP;
}

export function getPatternErrorRules(): readonly ErrorPatternRule[] {
  return ERROR_PATTERN_RULES;
}
