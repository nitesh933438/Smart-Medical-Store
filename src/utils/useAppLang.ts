import { useCallback, useEffect, useState } from "react";
import { APP_LANG_CHANGE_EVENT, readAppLang, type AppLang } from "./i18n";

export interface BilingualEntry {
  readonly en: string;
  readonly hi: string;
}

export type BilingualDict = Record<string, BilingualEntry>;

export function formatI18nTemplate(
  template: string,
  vars?: Record<string, string | number>,
): string {
  if (!vars) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key: string) => {
    const value = vars[key];
    return value === undefined ? `{${key}}` : String(value);
  });
}

export function translateDict<D extends BilingualDict>(
  dict: D,
  key: keyof D,
  lang: AppLang,
  vars?: Record<string, string | number>,
): string {
  const entry = dict[key];
  const raw = entry ? entry[lang] : String(key);
  return formatI18nTemplate(raw, vars);
}

/**
 * React hook that stays synchronized with the app's global EN / HI language
 * preference and re-renders immediately when switched.
 */
export function useAppLang(): AppLang {
  const [lang, setLang] = useState<AppLang>(() => readAppLang());

  useEffect(() => {
    const handleChange = (event: Event) => {
      const custom = event as CustomEvent<AppLang>;
      if (custom.detail === "hi" || custom.detail === "en") {
        setLang(custom.detail);
      } else {
        setLang(readAppLang());
      }
    };

    const handleStorage = () => {
      setLang(readAppLang());
    };

    window.addEventListener(APP_LANG_CHANGE_EVENT, handleChange);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(APP_LANG_CHANGE_EVENT, handleChange);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  return lang;
}

export function useModuleT<D extends BilingualDict>(dict: D) {
  const lang = useAppLang();
  const tx = useCallback(
    (key: keyof D, vars?: Record<string, string | number>) =>
      translateDict(dict, key, lang, vars),
    [dict, lang],
  );
  return { lang, tx };
}
