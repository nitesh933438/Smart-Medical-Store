import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { AccessContext, type StoreAccess } from "../src/app/storeAccessContext";
import DashboardOverview from "../src/app/DashboardOverview";
import { canAccessPage, type StorePage } from "../src/app/permissions";
import { MODULE_DICTIONARIES } from "../src/utils/i18nRegistry";

const rootDir = resolve(__dirname, "..");

function readSource(relativePath: string): string {
  return readFileSync(resolve(rootDir, relativePath), "utf8");
}

function makeAccess(role: StoreAccess["role"]): StoreAccess {
  return {
    userId: `user-${role}`,
    tenantId: "tenant-owner-1",
    tenantName: "Smart Owner Pharmacy",
    role,
    isSuperAdmin: false,
  };
}

const ALL_STORE_PAGES: StorePage[] = [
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

describe("Single-Owner Experience — 8-Hub Navigation & Collapsible Sidebar", () => {
  it("keeps all 19 store modules reachable inside the 8 primary hubs or Advanced section", () => {
    const workspace = readSource("src/app/AuthenticatedWorkspace.tsx");
    for (const page of ALL_STORE_PAGES) {
      expect(workspace, `Missing page mapping for ${page}`).toContain(
        `"${page}"`,
      );
    }

    for (const hubKey of [
      "navGroupDashboard",
      "navGroupBilling",
      "navGroupMedicinesStock",
      "navGroupPurchaseSuppliers",
      "navGroupCustomers",
      "navGroupPaymentsExpenses",
      "navGroupReports",
      "navGroupSettingsBackup",
      "navGroupAdvanced",
    ]) {
      expect(workspace).toContain(hubKey);
    }

    expect(workspace).toContain("sidebar-collapse-btn");
    expect(workspace).toContain("sms-hub-tabs");
    expect(workspace).toContain('SIDEBAR_COLLAPSE_KEY = "sms-sidebar-collapsed"');
  });

  it("defines CSS rules for collapsed desktop sidebar, hub tabs, and smart workflow helpers", () => {
    const css = readSource("src/styles/global.css");
    for (const selector of [
      ".sidebar.collapsed",
      ".sidebar-collapse-btn",
      ".nav-advanced-toggle",
      ".sms-hub-tabs",
      ".sms-dup-alert",
      ".sms-quick-scan-bar",
      ".sms-inline-warn",
      ".sms-text-action-btn",
    ]) {
      expect(css).toContain(selector);
    }
  });
});

describe("Single-Owner Experience — Intelligent Dashboard", () => {
  it("shows Estimated Gross Profit and Recalled/Quarantined card to owner, hides from staff", () => {
    expect(canAccessPage("owner", "New Sale")).toBe(true);
    expect(canAccessPage("staff", "New Sale")).toBe(false);

    const ownerHtml = renderToStaticMarkup(
      <AccessContext.Provider value={{ access: makeAccess("owner") }}>
        <DashboardOverview tenantId="tenant-owner-1" />
      </AccessContext.Provider>,
    );
    expect(ownerHtml).toContain("Est. Gross Profit (Today)");
    expect(ownerHtml).toContain("Recalled / Quarantined");

    const staffHtml = renderToStaticMarkup(
      <AccessContext.Provider value={{ access: makeAccess("staff") }}>
        <DashboardOverview tenantId="tenant-owner-1" />
      </AccessContext.Provider>,
    );
    expect(staffHtml).not.toContain("Est. Gross Profit (Today)");
    expect(staffHtml).toContain("Recalled / Quarantined");
  });

  it("wires actionable pending tasks navigation safely", () => {
    const dashboardSrc = readSource("src/app/DashboardOverview.tsx");
    expect(dashboardSrc).toContain("pendingTasksTitle");
    expect(dashboardSrc).toContain("taskExpiredStock");
    expect(dashboardSrc).toContain("taskRecalledStock");
    expect(dashboardSrc).toContain("taskLowStock");
    expect(dashboardSrc).toContain("onOpenPage(task.target)");
    expect(dashboardSrc).toContain("estimatedGrossProfitPaise");
  });
});

describe("Single-Owner Experience — Smart Medicines, Purchases & Sales Workflows", () => {
  it("adds duplicate detection, autocomplete datalists, and usable stock column to MedicinesPage", () => {
    const src = readSource("src/app/MedicinesPage.tsx");
    expect(src).toContain("duplicateMatches");
    expect(src).toContain("sms-dup-alert");
    expect(src).toContain("sms-medicine-manufacturers");
    expect(src).toContain("sms-medicine-categories");
    expect(src).toContain('tx("colStock")');
    expect(src).toContain('tx("editExisting")');
  });

  it("adds duplicate invoice warning, supplier due hint, medicine filter, MRP<cost warning, and full-pay button to PurchasesPage", () => {
    const src = readSource("src/app/PurchasesPage.tsx");
    expect(src).toContain("duplicatePurchaseMatch");
    expect(src).toContain("selectedSupplierDuePaise");
    expect(src).toContain("medicinePickerQuery");
    expect(src).toContain('tx("mrpBelowCostWarn")');
    expect(src).toContain('tx("markFullPaid")');
  });

  it("adds quick-scan barcode/name bar, FEFO MRP prefill, Mark full paid, and low-stock warning to SalesPage", () => {
    const src = readSource("src/app/SalesPage.tsx");
    expect(src).toContain("handleQuickScanAdd");
    expect(src).toContain("sms-quick-scan-bar");
    expect(src).toContain("sms-sale-quick-options");
    expect(src).toContain('tx("markFullPaid")');
    expect(src).toContain('tx("lowStockWarn"');
    // Confirm existing restricted dispensing safeguards remain intact
    expect(src).toContain("canDispenseMedicine");
    expect(src).toContain("createRestrictedSaleOnline");
    expect(src).toContain("isBatchExpired");
    expect(src).toContain("isBatchRecalled");
  });

  it("preserves exact 27 bilingual module dictionary count", () => {
    expect(Object.keys(MODULE_DICTIONARIES)).toHaveLength(27);
  });
});
