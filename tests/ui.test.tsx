import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../src/app/storeAccessContext", () => ({
  useStoreAccess: () => ({
    access: {
      tenantId: "tenant-ui",
      tenantName: "Alpha Care Pharmacy",
      userId: "uid-owner",
      role: "owner",
      isSuperAdmin: false,
    },
  }),
}));

import GstInvoiceModal from "../src/app/GstInvoiceModal";
import AccountingPage from "../src/app/AccountingPage";
import ReconciliationPage from "../src/app/ReconciliationPage";
import ReportsPage from "../src/app/ReportsPage";
import BackupRestorePage from "../src/app/BackupRestorePage";
import type { SaleRecord } from "../src/types/domain";

describe("GstInvoiceModal rendering", () => {
  it("renders store GSTIN, address, phone, state, active DL numbers, GST-inclusive breakdown, and Sec. 170 rounding", () => {
    const sale: SaleRecord = {
      id: "sale-ui-1",
      tenantId: "tenant-ui",
      invoiceNumber: "INV/2627/0042",
      customerName: "Anil Kumar",
      customerGstin: "27ABCDE1234F1Z5",
      supplyType: "intra_state",
      prescriptionReference: "RX-UI-99",
      saleDate: Date.parse("2026-12-20T12:00:00Z"),
      financialYear: "2026-27",
      items: [
        {
          id: "si-ui-1",
          tenantId: "tenant-ui",
          saleId: "sale-ui-1",
          medicineId: "med-ui-1",
          batchId: "batch-ui-1",
          medicineName: "Azithromycin 500",
          batchNumber: "AZ-UI",
          expiryMonth: 12,
          expiryYear: 2029,
          quantity: 1,
          unitPricePaise: 10500,
          discountPaise: 0,
          taxPaise: 500,
          lineTotalPaise: 10500,
          hsnCode: "300420",
          gstRateBps: 500,
          gstInclusive: true,
          taxableValuePaise: 10000,
          cgstPaise: 250,
          sgstPaise: 250,
          igstPaise: 0,
          schedule: "H1",
          createdAt: Date.parse("2026-12-20T12:00:00Z"),
        },
      ],
      subtotalPaise: 10000,
      discountPaise: 0,
      taxPaise: 500,
      taxableValuePaise: 10000,
      cgstPaise: 250,
      sgstPaise: 250,
      igstPaise: 0,
      roundOffPaise: 0,
      totalPaise: 10500,
      paidPaise: 10500,
      duePaise: 0,
      paymentMethod: "cash",
      status: "completed",
      createdAt: Date.parse("2026-12-20T12:00:00Z"),
      updatedAt: Date.parse("2026-12-20T12:00:00Z"),
      createdBy: "uid-pharm",
    };

    const html = renderToStaticMarkup(
      <GstInvoiceModal
        document={{ kind: "sale", record: sale }}
        store={{
          storeName: "Alpha Care Pharmacy",
          gstin: "10ABCDE1234F1Z2",
          address: "12 Station Road, Patna",
          phone: "9876543210",
          state: "Bihar",
          drugLicenceNumbers: ["BR-PAT-20-100"],
        }}
        onClose={() => {}}
      />,
    );

    expect(html).toContain("Alpha Care Pharmacy");
    expect(html).toContain("10ABCDE1234F1Z2");
    expect(html).toContain("12 Station Road, Patna");
    expect(html).toContain("9876543210");
    expect(html).toContain("Bihar");
    expect(html).toContain("BR-PAT-20-100");
    expect(html).toContain("INV/2627/0042");
    expect(html).toContain("300420");
    expect(html).toContain("100.00");
    expect(html).toContain("105.00");
    expect(html).toContain("2.50");
    expect(html).not.toContain("110.00");
  });
});

describe("Phase 4 UI pages SSR smoke rendering", () => {
  it("renders AccountingPage, ReconciliationPage, ReportsPage, and BackupRestorePage without runtime errors", () => {
    const accountingHtml = renderToStaticMarkup(<AccountingPage />);
    expect(accountingHtml).toContain("Accounting");
    expect(accountingHtml).toContain("Chart of Accounts");
    expect(accountingHtml).toContain("Journal Entries");

    const reconHtml = renderToStaticMarkup(<ReconciliationPage />);
    expect(reconHtml).toContain("Bank &amp; Cash Reconciliation");
    expect(reconHtml).toContain("New Reconciliation");

    const reportsHtml = renderToStaticMarkup(<ReportsPage />);
    expect(reportsHtml).toContain("Financial Suite (20)");
    expect(reportsHtml).toContain("Profit &amp; Loss");
    expect(reportsHtml).toContain("Balance Sheet");
    expect(reportsHtml).toContain("Trial Balance");

    const backupHtml = renderToStaticMarkup(<BackupRestorePage />);
    expect(backupHtml).toContain("Backup &amp; Restore");
    expect(backupHtml).toContain("Download Local Backup");
    expect(backupHtml).toContain("Download Cloud Snapshot");
    expect(backupHtml).toContain("Restore Verified Backup");
  });
});
