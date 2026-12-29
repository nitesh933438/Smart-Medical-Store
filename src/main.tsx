import React from "react";
import ReactDOM from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import App from "./app/App";
import ErrorBoundary from "./app/ErrorBoundary";
import {
  applyResolvedThemeToDocument,
  getSystemPrefersDark,
  readSavedThemePreference,
  resolveTheme,
} from "./utils/theme";
import { applyLangToDocument, readAppLang } from "./utils/i18n";
import {
  notifyPwaNeedRefresh,
  registerPwaUpdateHandler,
} from "./utils/pwaUpdate";
import "./styles/global.css";

// Apply theme and language synchronously before initial paint to prevent flash.
applyResolvedThemeToDocument(
  resolveTheme(readSavedThemePreference(), getSystemPrefersDark()),
);
applyLangToDocument(readAppLang());

// Register shell-only PWA service worker in production builds (prompted update; never caches Firebase/Firestore).
// In dev mode, unregister any previously installed dev SW so it cannot serve raw index.html
// missing Vite's @vitejs/plugin-react preamble.
if (typeof window !== "undefined" && "serviceWorker" in navigator) {
  if (import.meta.env.PROD) {
    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        notifyPwaNeedRefresh();
      },
      onRegisterError(error) {
        console.warn("Service worker registration skipped:", error);
      },
    });
    registerPwaUpdateHandler(updateSW);
  } else {
    void navigator.serviceWorker
      .getRegistrations()
      .then((registrations) => {
        for (const registration of registrations) {
          void registration.unregister();
        }
      })
      .catch(() => undefined);
    if ("caches" in window) {
      void window.caches
        .keys()
        .then((keys) => {
          for (const key of keys) {
            if (key.startsWith("workbox-precache")) {
              void window.caches.delete(key);
            }
          }
        })
        .catch(() => undefined);
    }
  }
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);