export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "sms-auth-theme";
export const THEME_CHANGE_EVENT = "sms-theme-change";

const LIGHT_THEME_COLOR = "#f4f7fb";
const DARK_THEME_COLOR = "#0b1220";

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === "light" || value === "dark" || value === "system";
}

export function hasExplicitSavedThemePreference(): boolean {
  try {
    return isThemePreference(localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return false;
  }
}

export function readSavedThemePreference(): ThemePreference {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (isThemePreference(saved)) {
      return saved;
    }
  } catch {
    // Fallback to system preference when storage is restricted.
  }
  return "system";
}

export function saveThemePreference(theme: ThemePreference): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Theme remains active in memory for the current session.
  }
}

export function getSystemPrefersDark(): boolean {
  try {
    return (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches
    );
  } catch {
    return false;
  }
}

export function resolveTheme(
  preference: ThemePreference,
  systemDark: boolean,
): ResolvedTheme {
  if (preference === "dark") return "dark";
  if (preference === "light") return "light";
  return systemDark ? "dark" : "light";
}

export function applyResolvedThemeToDocument(resolved: ResolvedTheme): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.dataset.authTheme = resolved;
  root.style.colorScheme = resolved;
  root.classList.toggle("dark", resolved === "dark");

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute(
      "content",
      resolved === "dark" ? DARK_THEME_COLOR : LIGHT_THEME_COLOR,
    );
  }
}

export function setGlobalThemePreference(preference: ThemePreference): void {
  saveThemePreference(preference);
  applyResolvedThemeToDocument(
    resolveTheme(preference, getSystemPrefersDark()),
  );
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<ThemePreference>(THEME_CHANGE_EVENT, {
        detail: preference,
      }),
    );
  }
}
