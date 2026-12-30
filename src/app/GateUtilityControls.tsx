import { useEffect, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";

import {
  applyLangToDocument,
  saveAppLang,
  t,
  type AppLang,
} from "../utils/i18n";
import { AUTH_GATE_DICT } from "../utils/i18nShellAdmin";
import {
  getSystemPrefersDark,
  readSavedThemePreference,
  setGlobalThemePreference,
  THEME_CHANGE_EVENT,
  type ThemePreference,
} from "../utils/theme";
import { translateDict, useAppLang } from "../utils/useAppLang";

const THEMES: readonly ThemePreference[] = ["light", "dark", "system"];

export function GateUtilityControls({
  lang: controlledLang,
  disabled = false,
}: {
  lang?: AppLang;
  disabled?: boolean;
}) {
  const hookLang = useAppLang();
  const lang = controlledLang ?? hookLang;
  const [theme, setTheme] = useState<ThemePreference>(readSavedThemePreference);

  useEffect(() => {
    setGlobalThemePreference(readSavedThemePreference());

    const handleThemeEvent = (event: Event) => {
      const next = (event as CustomEvent<ThemePreference>).detail;
      if (next === "light" || next === "dark" || next === "system") {
        setTheme(next);
      }
    };

    window.addEventListener(THEME_CHANGE_EVENT, handleThemeEvent);

    const media =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-color-scheme: dark)")
        : null;
    const handleMedia = () => {
      if (readSavedThemePreference() === "system") {
        setGlobalThemePreference("system");
      }
    };
    media?.addEventListener("change", handleMedia);

    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, handleThemeEvent);
      media?.removeEventListener("change", handleMedia);
    };
  }, []);

  // Ensure initial system theme stays synced if storage read was deferred
  useEffect(() => {
    void getSystemPrefersDark();
  }, []);

  const handleToggleLang = () => {
    const nextLang: AppLang = lang === "en" ? "hi" : "en";
    saveAppLang(nextLang);
    applyLangToDocument(nextLang);
  };

  const handleSelectTheme = (nextTheme: ThemePreference) => {
    setTheme(nextTheme);
    setGlobalThemePreference(nextTheme);
  };

  const langBtnLabel = lang === "en" ? "हिं" : "EN";
  const langAriaLabel =
    lang === "en" ? "Switch language to Hindi" : "भाषा अंग्रेजी में बदलें";

  return (
    <div
      className="sms-gate-controls"
      aria-label={translateDict(AUTH_GATE_DICT, "ariaGateUtility", lang)}
    >
      <button
        type="button"
        className="sms-gate-lang-btn"
        onClick={handleToggleLang}
        disabled={disabled}
        aria-label={langAriaLabel}
        title={langAriaLabel}
      >
        {langBtnLabel}
      </button>

      <div
        className="sms-gate-theme-picker"
        role="group"
        aria-label={translateDict(AUTH_GATE_DICT, "ariaThemeSelection", lang)}
      >
        {THEMES.map((item) => {
          const themeLabel =
            item === "light"
              ? t("themeLight", lang)
              : item === "dark"
                ? t("themeDark", lang)
                : t("themeSystem", lang);
          const title = translateDict(AUTH_GATE_DICT, "themeOptionTitle", lang, {
            theme: themeLabel,
          });
          return (
            <button
              key={item}
              type="button"
              className={theme === item ? "selected" : ""}
              onClick={() => handleSelectTheme(item)}
              disabled={disabled}
              aria-pressed={theme === item}
              aria-label={title}
              title={title}
            >
              {item === "light" ? (
                <Sun size={13} aria-hidden="true" />
              ) : item === "dark" ? (
                <Moon size={13} aria-hidden="true" />
              ) : (
                <Monitor size={13} aria-hidden="true" />
              )}
              <span>{themeLabel}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
