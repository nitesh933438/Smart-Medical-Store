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
import "./styles/global.css";

// Apply theme and language synchronously before initial paint to prevent flash.
applyResolvedThemeToDocument(
  resolveTheme(readSavedThemePreference(), getSystemPrefersDark()),
);
applyLangToDocument(readAppLang());

// Register shell-only PWA service worker (autoUpdate; never caches Firebase/Firestore).
if (typeof window !== "undefined" && "serviceWorker" in navigator) {
  registerSW({
    immediate: true,
    onRegisterError(error) {
      console.warn("Service worker registration skipped:", error);
    },
  });
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);