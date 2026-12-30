import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

vi.mock("../src/app/storeAccessContext", () => ({
  useStoreAccess: () => ({
    access: {
      tenantId: "tenant-p5",
      tenantName: "Sunrise Pharmacy",
      userId: "uid-owner",
      role: "owner",
      isSuperAdmin: false,
    },
  }),
}));

import {
  isThemePreference,
  resolveTheme,
} from "../src/utils/theme";
import {
  t,
  tCompliance,
  tNav,
  tRole,
} from "../src/utils/i18n";
import { OfflineBanner } from "../src/app/OfflineBanner";
import {
  EmptyState,
  LoadingState,
  PermissionDeniedCard,
  StatusBanner,
} from "../src/app/StateFeedback";
import { ModuleErrorBoundary } from "../src/app/ErrorBoundary";
import {
  canAccessPage,
  canManagePage,
  type StorePage,
} from "../src/app/permissions";
import type { StoreRole } from "../src/types/domain";

const ALL_PAGES: StorePage[] = [
  "Overview",
  "Medicines",
  "Inventory & Batches",
  "New Sale",
  "Purchases",
  "Sales Returns",
  "Purchase Returns",
  "Payment Ledger",
  "Expenses",
  "Customers",
  "Suppliers",
  "Reports",
  "Accounting",
  "Bank Reconciliation",
  "Staff & Permissions",
  "Audit Logs",
  "Backup & Restore",
  "Compliance",
  "Settings",
];

describe("Phase 5 theme resolution", () => {
  it("resolves light, dark, and system theme preferences deterministically", () => {
    expect(isThemePreference("light")).toBe(true);
    expect(isThemePreference("dark")).toBe(true);
    expect(isThemePreference("system")).toBe(true);
    expect(isThemePreference("sepia")).toBe(false);

    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
  });
});

describe("Phase 5 bilingual en/hi dictionary & backward compatibility", () => {
  it("preserves CompliancePage tCompliance labels and provides full shell navigation/role translations", () => {
    expect(tCompliance("complianceTitle", "en")).toBe("Compliance Center");
    expect(tCompliance("complianceTitle", "hi")).toBe("अनुपालन केंद्र");

    for (const page of ALL_PAGES) {
      const en = tNav(page, "en");
      const hi = tNav(page, "hi");
      expect(en.length).toBeGreaterThan(0);
      expect(hi.length).toBeGreaterThan(0);
      expect(hi).not.toBe(en);
    }

    const roles: StoreRole[] = [
      "owner",
      "manager",
      "pharmacist",
      "cashier",
      "accountant",
      "staff",
    ];
    for (const role of roles) {
      expect(tRole(role, "en").length).toBeGreaterThan(0);
      expect(tRole(role, "hi").length).toBeGreaterThan(0);
    }

    expect(t("offlineBannerTitle", "hi")).toContain("ऑफ़लाइन");
    expect(t("skipToMain", "en")).toContain("Skip to main content");
    expect(t("themeSystem", "hi")).toBe("सिस्टम");
  });
});

describe("Phase 5 accessible state, offline, and error-boundary UI", () => {
  it("renders OfflineBanner only when offline with clear restricted-dispensing notice", () => {
    expect(renderToStaticMarkup(<OfflineBanner online={true} />)).toBe("");

    const offlineEn = renderToStaticMarkup(
      <OfflineBanner online={false} lang="en" />,
    );
    expect(offlineEn).toContain('role="status"');
    expect(offlineEn).toContain("Schedule H, H1, X");
    expect(offlineEn).toContain("active online connection");

    const offlineHi = renderToStaticMarkup(
      <OfflineBanner online={false} lang="hi" />,
    );
    expect(offlineHi).toContain("ऑफ़लाइन");
  });

  it("renders LoadingState, EmptyState, StatusBanner, PermissionDeniedCard, and ModuleErrorBoundary with ARIA roles", () => {
    const loadingHtml = renderToStaticMarkup(<LoadingState label="Loading ledger…" />);
    expect(loadingHtml).toContain('role="status"');
    expect(loadingHtml).toContain('aria-busy="true"');

    const emptyHtml = renderToStaticMarkup(
      <EmptyState
        icon={<span />}
        title="No items"
        description="Add your first medicine."
        actionLabel="Add"
        onAction={() => {}}
      />,
    );
    expect(emptyHtml).toContain("No items");
    expect(emptyHtml).toContain("Add your first medicine.");

    const errorBanner = renderToStaticMarkup(
      <StatusBanner tone="error" title="Sync failed" onRetry={() => {}}>
        Check connectivity
      </StatusBanner>,
    );
    expect(errorBanner).toContain('role="alert"');
    expect(errorBanner).toContain("Sync failed");
    expect(errorBanner).toContain("Retry");

    const deniedHtml = renderToStaticMarkup(<PermissionDeniedCard />);
    expect(deniedHtml).toContain("Access Restricted");
    expect(deniedHtml).toContain('role="region"');

    const boundaryOk = renderToStaticMarkup(
      <ModuleErrorBoundary resetKey="Overview">
        <div>Module content</div>
      </ModuleErrorBoundary>,
    );
    expect(boundaryOk).toContain("Module content");
  });
});

describe("Phase 5 RBAC page access regression matrix", () => {
  it("preserves role permissions across all 6 store roles and isolates super_admin", () => {
    expect(canAccessPage("owner", "Accounting")).toBe(true);
    expect(canAccessPage("owner", "Backup & Restore")).toBe(true);
    expect(canAccessPage("owner", "Staff & Permissions")).toBe(true);

    expect(canAccessPage("manager", "Bank Reconciliation")).toBe(true);
    expect(canAccessPage("accountant", "Accounting")).toBe(true);
    expect(canAccessPage("accountant", "New Sale")).toBe(true);
    expect(canManagePage("accountant", "New Sale")).toBe(false);
    expect(canAccessPage("accountant", "Backup & Restore")).toBe(false);

    expect(canAccessPage("pharmacist", "New Sale")).toBe(true);
    expect(canAccessPage("pharmacist", "Compliance")).toBe(true);
    expect(canAccessPage("pharmacist", "Accounting")).toBe(true);
    expect(canManagePage("pharmacist", "Accounting")).toBe(false);
    expect(canAccessPage("pharmacist", "Backup & Restore")).toBe(false);

    expect(canAccessPage("cashier", "New Sale")).toBe(true);
    expect(canAccessPage("cashier", "Backup & Restore")).toBe(false);
    expect(canAccessPage("cashier", "Accounting")).toBe(false);

    expect(canAccessPage("staff", "Overview")).toBe(true);
    expect(canAccessPage("staff", "Accounting")).toBe(false);
    expect(canAccessPage("staff", "Audit Logs")).toBe(false);

    for (const page of ALL_PAGES) {
      expect(canAccessPage("super_admin", page)).toBe(false);
    }
  });
});

describe("Phase 5 dialog accessibility, mobile drawer, theme CSS, and PWA invariants", () => {
  it("ensures every modal dialog across all store modules declares accessible names and wires useAccessibleDialog", () => {
    const expectedHookCalls: Array<[string, number]> = [
      ["src/app/AccountingPage.tsx", 6],
      ["src/app/ReconciliationPage.tsx", 4],
      ["src/app/InventoryPage.tsx", 4],
      ["src/app/SalesPage.tsx", 2],
      ["src/app/PurchasesPage.tsx", 2],
      ["src/app/MedicinesPage.tsx", 1],
      ["src/app/ExpensesPage.tsx", 1],
      ["src/app/CustomersPage.tsx", 1],
      ["src/app/SuppliersPage.tsx", 1],
      ["src/app/GstInvoiceModal.tsx", 1],
      ["src/app/PWAInstallButton.tsx", 1],
      ["src/app/AuthenticatedWorkspace.tsx", 2], // Help dialog + mobile sidebar drawer
    ];

    for (const [relPath, minCalls] of expectedHookCalls) {
      const src = readFileSync(resolve(process.cwd(), relPath), "utf8");
      const dialogMatches = src.match(/role="dialog"[^>]*>/g) ?? [];
      expect(dialogMatches.length, `${relPath} role="dialog"`).toBeGreaterThan(0);
      for (const tag of dialogMatches) {
        expect(tag, `${relPath} accessible name`).toMatch(/aria-label(ledby)?=/);
      }

      const hookMatches = src.match(/useAccessibleDialog(<[^>]+>)?\(/g) ?? [];
      expect(hookMatches.length, `${relPath} useAccessibleDialog calls`).toBeGreaterThanOrEqual(minCalls);
    }

    // SalesPage recovery guard must block Escape dismissal while recovery is active
    const salesSrc = readFileSync(resolve(process.cwd(), "src/app/SalesPage.tsx"), "utf8");
    expect(salesSrc).toContain("disabled: saving || Boolean(activeRecovery)");

    // SyncStatusPanel is a non-modal popover: must not trap focus, must restore focus on close/Escape
    const syncSrc = readFileSync(resolve(process.cwd(), "src/app/SyncStatusPanel.tsx"), "utf8");
    expect(syncSrc).toContain('role="dialog"');
    expect(syncSrc).toMatch(/aria-label=(\{t\("syncCloud", lang\)\}|"Cloud synchronization status")/);
    expect(syncSrc).not.toContain("useAccessibleDialog");
    expect(syncSrc).toContain("triggerRef.current?.focus");
  });

  it("implements live Tab/Shift+Tab trapping, stacked isolation, inert background, and focus restoration in useAccessibleDialog", () => {
    const hookSrc = readFileSync(resolve(process.cwd(), "src/app/useAccessibleDialog.ts"), "utf8");
    expect(hookSrc).toContain("activeDialogStack");
    expect(hookSrc).toContain("inertRefCounts");
    expect(hookSrc).toContain('el.setAttribute("inert", "")');
    expect(hookSrc).toContain('el.setAttribute("aria-hidden", "true")');
    expect(hookSrc).toContain('event.key === "Tab"');
    expect(hookSrc).toContain("event.shiftKey");
    expect(hookSrc).toContain('event.key === "Escape"');
    expect(hookSrc).toContain("getFocusableElements(node)");
    expect(hookSrc).toContain("restoreTarget.focus");
    expect(hookSrc).toContain("onCloseRef.current");
    expect(hookSrc).toContain("disabledRef.current");
  });

  it("guards closed mobile sidebar with inert and aria-hidden while preserving desktop navigation", () => {
    const appSrc = readFileSync(
      resolve(process.cwd(), "src/app/AuthenticatedWorkspace.tsx"),
      "utf8",
    );
    expect(appSrc).toContain('matchMedia("(max-width: 760px)")');
    expect(appSrc).toContain("open: isMobileViewport && menuOpen");
    expect(appSrc).toContain("restoreFocusRef: menuToggleRef");
    expect(appSrc).toContain('el.setAttribute("inert", "")');
    expect(appSrc).toContain("aria-hidden={isMobileViewport && !menuOpen ? true : undefined}");
  });

  it("uses semantic theme variables in SuperAdminDashboard, DashboardOverview, and module stylesheets while preserving print/barcode white surfaces", () => {
    const themedCssFiles = [
      "src/app/SuperAdminDashboard.css",
      "src/app/DashboardOverview.css",
      "src/app/AuditLogsPage.css",
      "src/app/CustomersPage.css",
      "src/app/ExpensesPage.css",
      "src/app/InventoryPage.css",
      "src/app/MedicinesPage.css",
      "src/app/PurchasesPage.css",
      "src/app/ReportsPage.css",
      "src/app/ReturnsLedgerPage.css",
      "src/app/SettingsPage.css",
      "src/app/StaffPage.css",
      "src/app/SuppliersPage.css",
      "src/app/SyncStatusPanel.css",
    ];
    const lightBgPattern =
      /background(-color)?:\s*(white|#fff|#f[0-9a-f]{2,5}|#e[0-9a-f]{2,5}|#d[0-9a-f]{2,5}|rgb\(255)/i;

    for (const relPath of themedCssFiles) {
      const css = readFileSync(resolve(process.cwd(), relPath), "utf8");
      const offenders = css
        .split("\n")
        .filter((line) => lightBgPattern.test(line) && !line.includes("var("));
      expect(offenders, `${relPath} hardcoded light backgrounds`).toEqual([]);
    }

    // Intentional print and optical barcode surfaces must remain white
    const gstCss = readFileSync(resolve(process.cwd(), "src/app/GstInvoiceModal.css"), "utf8");
    expect(gstCss).toContain("background: #ffffff");

    const complianceCss = readFileSync(resolve(process.cwd(), "src/app/CompliancePage.css"), "utf8");
    expect(complianceCss).toMatch(/\.cp-barcode-box\s*\{[^}]*background:\s*#ffffff/s);
  });

  it("ships compliant PNG icon assets, removes legacy manual sw.js/manifest.json, and avoids package-lock.json", () => {
    expect(existsSync(resolve(process.cwd(), "public/pwa-192x192.png"))).toBe(true);
    expect(existsSync(resolve(process.cwd(), "public/pwa-512x512.png"))).toBe(true);
    expect(existsSync(resolve(process.cwd(), "public/pwa-maskable-512x512.png"))).toBe(true);
    expect(existsSync(resolve(process.cwd(), "public/apple-touch-icon.png"))).toBe(true);
    expect(existsSync(resolve(process.cwd(), "public/icon.svg"))).toBe(true);

    // Ensure superseded manual files are removed
    expect(existsSync(resolve(process.cwd(), "public/sw.js"))).toBe(false);
    expect(existsSync(resolve(process.cwd(), "public/manifest.json"))).toBe(false);

    // Enforce Bun lockfile hygiene
    expect(existsSync(resolve(process.cwd(), "bun.lock"))).toBe(true);
    expect(existsSync(resolve(process.cwd(), "package-lock.json"))).toBe(false);
  });

  it("configures NetworkOnly protection and avoids duplicate includeAssets/globPatterns overlap in vite.config.ts", () => {
    const config = readFileSync(resolve(process.cwd(), "vite.config.ts"), "utf8");
    expect(config).toContain("VitePWA");
    expect(config).toContain("NetworkOnly");
    expect(config).toContain("firestore");
    expect(config).toContain("identitytoolkit");
    expect(config).toContain("securetoken");
    expect(config).toContain("firebaseio");
    expect(config).toContain("maskable");
    // Must not duplicate public/ icons already matched by globPatterns
    expect(config).not.toMatch(/^\s*includeAssets\s*:/m);
    expect(config).toContain("includeManifestIcons: false");

    const swPath = resolve(process.cwd(), "dist/sw.js");
    if (existsSync(swPath)) {
      const sw = readFileSync(swPath, "utf8");
      const precacheMatch = sw.match(/precacheAndRoute\((\[[\s\S]*?\])/);
      let urls: string[] = [];
      if (precacheMatch) {
        try {
          urls = (JSON.parse(precacheMatch[1]) as Array<{ url: string }>).map(
            (e) => e.url,
          );
        } catch {
          urls = [...precacheMatch[1].matchAll(/"?url"?\s*:\s*["']([^"']+)["']/g)].map(
            (m) => m[1],
          );
        }
      }
      expect(urls.length).toBeGreaterThan(0);
      expect(new Set(urls).size).toBe(urls.length);
      expect(sw).toContain("NetworkOnly");
    }
  });

  it("provides Back navigation on all auth, registration, join-store, and access-gate screens", () => {
    const authSrc = readFileSync(resolve(process.cwd(), "src/app/AuthGate.tsx"), "utf8");
    expect(authSrc).toContain('mode !== "login"');
    expect(authSrc).toMatch(/(Back to sign in|t\("backToSignIn", lang\))/);
    expect(authSrc).toContain("function switchMode(");

    const regSrc = readFileSync(
      resolve(process.cwd(), "src/app/StoreRegistrationForm.tsx"),
      "utf8",
    );
    expect(regSrc).toMatch(/(Back to sign in|tx\("backToSignIn"\))/);
    expect(regSrc).toContain("onBack");
    expect(regSrc).toContain("onJoinExisting");

    const gateSrc = readFileSync(resolve(process.cwd(), "src/app/AccessGate.tsx"), "utf8");
    expect((gateSrc.match(/(Back to sign in|t\("backToSignIn", lang\))/g) ?? []).length).toBeGreaterThanOrEqual(6);
    expect((gateSrc.match(/(Back to registration|tx\("backToRegistration"\))/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(gateSrc).toContain("onBack={handleSignOut}");
  });

  it("splits storeApplications list rules and detaches listeners before sign-out", () => {
    const rulesSrc = readFileSync(resolve(process.cwd(), "firestore.rules"), "utf8");
    expect(rulesSrc).toMatch(
      /match \/storeApplications\/\{userId\}\s*\{[\s\S]*?allow get:\s*if signedIn\(\)[\s\S]*?allow list:\s*if isPlatformAdmin\(\);/,
    );

    const saSrc = readFileSync(
      resolve(process.cwd(), "src/app/SuperAdminDashboard.tsx"),
      "utf8",
    );
    expect(saSrc).toContain("listenerCleanupRef.current?.()");
    expect(saSrc).toContain("signingOutRef.current = true");
    expect(saSrc).toContain("if (!isMounted || signingOutRef.current || !auth?.currentUser) return;");
    expect(saSrc).toContain("onClick={handleSignOut}");

    const gateSrc = readFileSync(resolve(process.cwd(), "src/app/AccessGate.tsx"), "utf8");
    expect(gateSrc).toContain("activeCleanupRef.current?.()");
    expect(gateSrc).toContain("signingOutRef.current = true");
    expect(gateSrc).toContain("if (cancelled || signingOutRef.current || !auth?.currentUser) return;");
  });

  it("provides working Super Admin navigation, themes, bilingual controls, responsive scroll/drawer, and accessible modals without window.confirm", () => {
    const saSrc = readFileSync(
      resolve(process.cwd(), "src/app/SuperAdminDashboard.tsx"),
      "utf8",
    );
    expect(saSrc).not.toContain("window.confirm");
    expect(saSrc).not.toContain("window.alert");
    expect(saSrc).toContain('navigateTo("overview")');
    expect(saSrc).toContain('navigateTo("applications")');
    expect(saSrc).toContain('navigateTo("stores")');
    expect(saSrc).toContain('navigateTo("system")');
    expect(saSrc).toContain("useAccessibleDialog");
    expect(saSrc).toContain("setGlobalThemePreference");
    expect(saSrc).toContain("handleToggleLang");
    expect(saSrc).toContain("executeConfirmedAction");
    expect(saSrc).toContain("storesError");
    expect(saSrc).toContain("appsError");

    const saCss = readFileSync(
      resolve(process.cwd(), "src/app/SuperAdminDashboard.css"),
      "utf8",
    );
    expect(saCss).toContain(".sa-scroll");
    expect(saCss).toContain("position: sticky");
    expect(saCss).toContain("@media (max-width: 900px)");
    expect(saCss).toContain("@media (max-width: 640px)");
    expect(saCss).toContain(".sa-card-list");
  });

  it("removes all native confirm/alert calls across src/app, enforces handler RBAC guards, protects owner rows, and populates Quick Actions for accountant and staff", async () => {
    const { readdirSync } = await import("node:fs");
    const appDir = resolve(process.cwd(), "src/app");
    const sourceFiles = readdirSync(appDir).filter(
      (name) => name.endsWith(".ts") || name.endsWith(".tsx"),
    );

    for (const file of sourceFiles) {
      const content = readFileSync(resolve(appDir, file), "utf8");
      const codeOnly = content
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\/\/.*$/gm, "");
      expect(codeOnly, `${file} native confirm`).not.toMatch(/\bwindow\.confirm\s*\(/);
      expect(codeOnly, `${file} native alert`).not.toMatch(/\bwindow\.alert\s*\(/);
    }

    const confirmSrc = readFileSync(resolve(appDir, "ConfirmDialog.tsx"), "utf8");
    expect(confirmSrc).toContain("useAccessibleDialog");
    expect(confirmSrc).toContain('role="alertdialog"');
    expect(confirmSrc).toContain("aria-labelledby={titleId}");
    expect(confirmSrc).toContain("aria-describedby={descriptionId}");

    const suppliersSrc = readFileSync(resolve(appDir, "SuppliersPage.tsx"), "utf8");
    expect(suppliersSrc).toContain("if (!tenantId || !userId || !canManage || actionBusy) return;");
    expect(suppliersSrc).toContain("if (!tenantId || !userId || !canDelete || actionBusy) return;");
    expect(suppliersSrc).toContain("<ConfirmDialog");

    const customersSrc = readFileSync(resolve(appDir, "CustomersPage.tsx"), "utf8");
    expect(customersSrc).toContain("if (!tenantId || !userId || !canManage || actionBusy) return;");
    expect(customersSrc).toContain("if (!tenantId || !userId || !canDelete || actionBusy) return;");
    expect(customersSrc).toContain("<ConfirmDialog");

    const staffSrc = readFileSync(resolve(appDir, "StaffPage.tsx"), "utf8");
    expect(staffSrc).toContain("isProtectedOwnerRole(member.role)");
    expect(staffSrc).toMatch(/\b(ROLE_GUIDE|roleGuide)\b/);
    expect(staffSrc).toContain("<ConfirmDialog");

    const appSrc = readFileSync(resolve(appDir, "App.tsx"), "utf8");
    expect(appSrc).toMatch(/lazy(?:WithRetry)?\(\s*\(\) => import\("\.\/AuthenticatedWorkspace"\)/);

    const workspaceSrc = readFileSync(
      resolve(appDir, "AuthenticatedWorkspace.tsx"),
      "utf8",
    );
    expect(workspaceSrc).toContain('openPage("Accounting")');
    expect(workspaceSrc).toContain('openPage("Bank Reconciliation")');
    expect(workspaceSrc).toContain('openPage("Expenses")');
    expect(workspaceSrc).toContain('openPage("Payment Ledger")');
    expect(workspaceSrc).toContain('openPage("Inventory & Batches")');
  });
});
