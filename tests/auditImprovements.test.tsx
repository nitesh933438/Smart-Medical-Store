import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { AccessContext, type StoreAccess } from "../src/app/storeAccessContext";
import DashboardOverview from "../src/app/DashboardOverview";
import { canAccessPage } from "../src/app/permissions";
import { MODULE_DICTIONARIES } from "../src/utils/i18nRegistry";

const rootDir = resolve(__dirname, "..");

function readSource(relativePath: string): string {
  return readFileSync(resolve(rootDir, relativePath), "utf8");
}

function makeAccess(role: StoreAccess["role"]): StoreAccess {
  return {
    userId: `user-${role}`,
    tenantId: "tenant-audit-1",
    tenantName: "Audit Medical Store",
    role,
    isSuperAdmin: false,
  };
}

describe("System-Wide Audit Improvements — Shell, Scroll & Responsive CSS", () => {
  it("contains scroll in sidebar, modals, and mobile SyncStatusPanel popover", () => {
    const globalCss = readSource("src/styles/global.css");
    expect(globalCss).toContain("overscroll-behavior: contain;");
    expect(globalCss).toContain("scrollbar-width: thin;");
    expect(globalCss).toContain("max-height: calc(100dvh - 32px);");
    expect(globalCss).toContain(".sms-filter-bar");
    expect(globalCss).toContain(".sms-filter-clear");
    expect(globalCss).toContain(".crumb-root");

    const syncCss = readSource("src/app/SyncStatusPanel.css");
    expect(syncCss).toContain("max-height: min(78dvh, 560px);");
    expect(syncCss).toContain("position: fixed;");
    expect(syncCss).toContain("max-height: calc(100dvh - 80px);");
  });

  it("includes all store module table wrappers in the horizontal scroll safeguard list", () => {
    const globalCss = readSource("src/styles/global.css");
    for (const selector of [
      ".table-wrap",
      ".acc-table-wrap",
      ".rec-table-wrap",
      ".cp-table-wrap",
      ".reports-table-wrap",
      ".purchase-table-wrap",
      ".inventory-table-wrap",
      ".medicine-table-wrap",
      ".expenses-table-wrap",
      ".supplier-table-wrap",
      ".customer-table-wrap",
      ".staff-table-wrap",
      ".rl-table-wrap",
      ".backup-preview-table-wrap",
      ".gst-doc-table-wrap",
      ".sa-table-wrap",
    ]) {
      expect(globalCss).toContain(selector);
    }
  });

  it("restores scroll to top on navigation and locks body scroll for mobile drawer/help modal", () => {
    const workspace = readSource("src/app/AuthenticatedWorkspace.tsx");
    expect(workspace).toContain('window.scrollTo({ top: 0, behavior: "auto" })');
    expect(workspace).toContain('document.body.style.overflow = "hidden"');
    expect(workspace).toContain('className="crumb-root"');
  });
});

describe("System-Wide Audit Improvements — Role-Gated Dashboard", () => {
  it("hides restricted financial widgets from staff role", () => {
    expect(canAccessPage("staff", "New Sale")).toBe(false);
    expect(canAccessPage("staff", "Purchases")).toBe(false);
    expect(canAccessPage("staff", "Audit Logs")).toBe(false);

    const html = renderToStaticMarkup(
      <AccessContext.Provider value={{ access: makeAccess("staff") }}>
        <DashboardOverview tenantId="tenant-audit-1" />
      </AccessContext.Provider>,
    );

    expect(html).not.toContain("Today&#x27;s Sales");
    expect(html).not.toContain("Sales performance");
    expect(html).not.toContain("Pending Payments");
    expect(html).not.toContain("Customer Dues");
    expect(html).not.toContain("Supplier Dues");
    expect(html).not.toContain("Total Inventory Value");
    expect(html).not.toContain("Recent activity");
    expect(html).toContain("Total Medicines");
  });

  it("shows full financial widgets to owner role", () => {
    const html = renderToStaticMarkup(
      <AccessContext.Provider value={{ access: makeAccess("owner") }}>
        <DashboardOverview tenantId="tenant-audit-1" />
      </AccessContext.Provider>,
    );

    expect(html).toContain("Today&#x27;s Sales");
    expect(html).toContain("Sales performance");
    expect(html).toContain("Pending Payments");
    expect(html).toContain("Customer Dues");
    expect(html).toContain("Supplier Dues");
    expect(html).toContain("Total Inventory Value");
    expect(html).toContain("Recent activity");
  });
});

describe("System-Wide Audit Improvements — Module Filters, Confirmations & Alerts", () => {
  it("provides Clear/Reset filter buttons and counts across upgraded modules", () => {
    const modules = [
      "src/app/MedicinesPage.tsx",
      "src/app/InventoryPage.tsx",
      "src/app/CustomersPage.tsx",
      "src/app/SuppliersPage.tsx",
      "src/app/SalesPage.tsx",
      "src/app/PurchasesPage.tsx",
      "src/app/SalesReturnsPage.tsx",
      "src/app/PurchaseReturnsPage.tsx",
      "src/app/ExpensesPage.tsx",
      "src/app/PaymentLedgerPage.tsx",
      "src/app/AuditLogsPage.tsx",
      "src/app/StaffPage.tsx",
      "src/app/AccountingPage.tsx",
      "src/app/ReconciliationPage.tsx",
    ];

    for (const file of modules) {
      const src = readSource(file);
      expect(src, `${file} should have sms-filter-clear`).toContain("sms-filter-clear");
      expect(src, `${file} should have clearFilters handler`).toMatch(/clear\w*Filters/);
    }
  });

  it("renders recalled/quarantined badges and modal delete error in InventoryPage", () => {
    const src = readSource("src/app/InventoryPage.tsx");
    expect(src).toContain('batch.status === "recalled"');
    expect(src).toContain('batch.status === "quarantined"');
    expect(src).toContain('tx("statusRecalled")');
    expect(src).toContain('tx("statusQuarantined")');
    expect(src).toContain('!showForm && !adjusting && !confirmDeleteBatch');
    expect(src).toContain('role="alert"');
    expect(src).toContain('role="status"');
  });

  it("protects staff suspension behind ConfirmDialog and avoids duplicate mount fetch in MedicinesPage", () => {
    const staffSrc = readSource("src/app/StaffPage.tsx");
    expect(staffSrc).toContain("pendingSuspendMember");
    expect(staffSrc).toContain('tx("confirmSuspendTitle")');
    expect(staffSrc).toContain('role="alert"');
    expect(staffSrc).toContain('role="status"');

    const medSrc = readSource("src/app/MedicinesPage.tsx");
    expect(medSrc).toContain("const delay = search.trim() ? 250 : 0;");
    expect(medSrc).toContain("stockByMedicine");
    expect(medSrc).toContain('role="alert"');
  });

  it("preserves exact 27 bilingual module dictionary count", () => {
    expect(Object.keys(MODULE_DICTIONARIES)).toHaveLength(27);
  });
});
