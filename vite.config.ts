import { existsSync, readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

function getStagingConfig() {
  const stagingFile = existsSync(".env.staging.local")
    ? ".env.staging.local"
    : existsSync(".env.staging")
      ? ".env.staging"
      : null;

  const overrides: Record<string, string> = {
    VITE_FIREBASE_PROJECT_ID: "smart-medical-store-staging",
    VITE_FIREBASE_AUTH_DOMAIN: "smart-medical-store-staging.firebaseapp.com",
    VITE_FIREBASE_API_KEY: "",
    VITE_FIREBASE_APP_ID: "",
  };

  if (stagingFile) {
    const lines = readFileSync(stagingFile, "utf-8").split("\n");
    for (const line of lines) {
      const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
      if (match) {
        overrides[match[1]] = (match[2] || "").trim().replace(/^['"](.*)['"]$/, "$1");
      }
    }
  }

  if (overrides.VITE_FIREBASE_PROJECT_ID === "smart-medical-store-33f28") {
    throw new Error(
      "BUILD BLOCKED: Staging build cannot use the production Firebase project (smart-medical-store-33f28). Use a dedicated staging project.",
    );
  }

  return overrides;
}

export default defineConfig(({ mode }) => {
  const isStaging = mode === "staging";
  const stagingConfig = isStaging ? getStagingConfig() : null;

  return {
    base: "/Smart-Medical-Store/",
    define: stagingConfig
      ? {
          "import.meta.env.VITE_FIREBASE_PROJECT_ID": JSON.stringify(
            stagingConfig.VITE_FIREBASE_PROJECT_ID,
          ),
          "import.meta.env.VITE_FIREBASE_AUTH_DOMAIN": JSON.stringify(
            stagingConfig.VITE_FIREBASE_AUTH_DOMAIN,
          ),
          "import.meta.env.VITE_FIREBASE_API_KEY": JSON.stringify(
            stagingConfig.VITE_FIREBASE_API_KEY,
          ),
          "import.meta.env.VITE_FIREBASE_APP_ID": JSON.stringify(
            stagingConfig.VITE_FIREBASE_APP_ID,
          ),
        }
      : undefined,
    plugins: [
    react(),
    VitePWA({
      registerType: "prompt",
      // Icons in public/ are already matched once by workbox.globPatterns; omitting
      // includeAssets and disabling includeManifestIcons prevents duplicate precache entries.
      includeManifestIcons: false,
      // Keep SW disabled in dev so Workbox never caches raw index.html without Vite's
      // @vitejs/plugin-react preamble script. Production builds still generate dist/sw.js.
      devOptions: {
        enabled: false,
      },
      manifest: {
        id: "/Smart-Medical-Store/",
        name: "Smart Medical Store",
        short_name: "Smart Med",
        description:
          "Offline-first pharmacy management, billing, inventory, accounting, and compliance workspace.",
        start_url: "/Smart-Medical-Store/",
        scope: "/Smart-Medical-Store/",
        display: "standalone",
        orientation: "any",
        background_color: "#f4f7fb",
        theme_color: "#10243b",
        lang: "en",
        icons: [
          {
            src: "pwa-192x192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "pwa-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "pwa-maskable-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        // Precache application shell & static assets only (never business/patient/financial API data).
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2}"],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        navigateFallback: "index.html",
        navigateFallbackDenylist: [
          /^\/__\/auth\//,
          /^\/api\//,
        ],
        // Explicit fail-closed security: never runtime-cache Firebase Auth, Firestore,
        // or any cross-origin API endpoint containing customer/prescription/financial data.
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: "StaleWhileRevalidate",
            options: {
              cacheName: "sms-google-fonts-css",
              expiration: {
                maxEntries: 8,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: "CacheFirst",
            options: {
              cacheName: "sms-google-fonts-files",
              expiration: {
                maxEntries: 16,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern: /^https:\/\/(firestore|identitytoolkit|securetoken|firebase|firebaseinstallations)\.googleapis\.com\/.*/i,
            handler: "NetworkOnly",
          },
          {
            urlPattern: /^https:\/\/.*\.firebaseio\.com\/.*/i,
            handler: "NetworkOnly",
          },
        ],
      },
    }),
  ],
  resolve: {
    dedupe: ["react", "react-dom"],
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          "vendor-react": [
            "react",
            "react-dom",
            "react-dom/client",
            "react/jsx-runtime",
          ],
          "vendor-firebase-app": ["firebase/app"],
          "vendor-firebase-auth": ["firebase/auth"],
          "vendor-firebase-firestore": ["firebase/firestore"],
          "vendor-dexie": ["dexie"],
          "vendor-icons": ["lucide-react"],
          "vendor-pdf": ["jspdf"],
        },
      },
    },
  },
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "react-dom/client",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "dexie",
      "firebase/app",
      "firebase/auth",
      "firebase/firestore",
      "lucide-react",
      "jspdf",
    ],
  },
  server: { host: "0.0.0.0", port: 3000, allowedHosts: true },
  };
});
