import type { AppLang } from "./i18n";

export type SessionLockMinutes = 0 | 5 | 15 | 30 | 60;

export const SESSION_LOCK_OPTIONS: ReadonlyArray<SessionLockMinutes> = [
  0, 5, 15, 30, 60,
];

export const DEFAULT_SESSION_LOCK_MINUTES: SessionLockMinutes = 15;
export const SESSION_LOCK_STORAGE_KEY = "sms-idle-lock-minutes";
export const SESSION_LOCK_CHANGE_EVENT = "sms-session-lock-change";

export function normalizeSessionLockMinutes(value: unknown): SessionLockMinutes {
  const num = Number(value);
  if (
    num === 0 ||
    num === 5 ||
    num === 15 ||
    num === 30 ||
    num === 60
  ) {
    return num;
  }
  return DEFAULT_SESSION_LOCK_MINUTES;
}

export function readSessionLockMinutes(): SessionLockMinutes {
  try {
    const raw = localStorage.getItem(SESSION_LOCK_STORAGE_KEY);
    if (raw === null) return DEFAULT_SESSION_LOCK_MINUTES;
    return normalizeSessionLockMinutes(raw);
  } catch {
    return DEFAULT_SESSION_LOCK_MINUTES;
  }
}

export function saveSessionLockMinutes(minutes: SessionLockMinutes): void {
  const normalized = normalizeSessionLockMinutes(minutes);
  try {
    localStorage.setItem(SESSION_LOCK_STORAGE_KEY, String(normalized));
  } catch {
    // Non-fatal in restricted storage environments.
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<SessionLockMinutes>(SESSION_LOCK_CHANGE_EVENT, {
        detail: normalized,
      }),
    );
  }
}

export function formatSessionLockOption(
  minutes: SessionLockMinutes,
  lang: AppLang = "en",
): string {
  if (minutes === 0) {
    return lang === "hi" ? "बंद (केवल मैन्युअल साइन आउट)" : "Off (manual sign-out only)";
  }
  return lang === "hi" ? `${minutes} मिनट की निष्क्रियता के बाद` : `After ${minutes} minutes idle`;
}
