import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import GstInvoiceModal from "../src/app/GstInvoiceModal";
import type { PurchaseRecord, SaleRecord } from "../src/types/domain";
import { formatIstTime, suggestUniqueInvoiceNumber } from "../src/utils/format";
import { MODULE_DICTIONARIES } from "../src/utils/i18nRegistry";
import {
  buildStoreHeaderInfo,
  formatFullStoreAddress,
  getStoreInitials,
  getUserInitials,
  sanitizeImageDataUrl,
} from "../src/utils/storeBranding";

const rootDir = resolve(__dirname, "..");

function readSource(relativePath: string): string {
  return readFileSync(resolve(rootDir, relativePath), "utf8");
}

const sampleSale: SaleRecord = {
  id: "sale-101",
  tenantId: "tenant-1",
  invoiceNumber: "INV-20260410-001",
  financialYear: "2026-27",
  customerName: "Ramesh Kumar",
  customerPhone: "9876543210",
  customerGstin: "27ABCDE1234F1Z5",
  supplyType: "intra_state",
  saleDate: Date.UTC(2026, 3, 10, 6, 30, 0),
  createdAt: Date.UTC(2026, 3, 10, 9, 15, 0), // 14:45 IST (02:45 pm)
  updatedAt: Date.UTC(2026, 3, 10, 9, 15, 0),
  createdBy: "owner-1",
  status: "completed",
  paymentMethod: "upi",
  subtotalPaise: 20000,
  discountPaise: 2000,
  taxPaise: 2160,
  taxableValuePaise: 18000,
  cgstPaise: 1080,
  sgstPaise: 1080,
  igstPaise: 0,
  totalPaise: 20160,
  paidPaise: 15000,
  duePaise: 5160,
  items: [
    {
      id: "line-1",
      tenantId: "tenant-1",
      saleId: "sale-101",
      medicineId: "med-1",
      batchId: "batch-1",
      medicineName: "Amoxycillin 500mg",
      batchNumber: "AMX-09",
      expiryMonth: 8,
      expiryYear: 2028,
      quantity: 2,
      unitPricePaise: 10000,
      discountPaise: 2000,
      taxPaise: 2160,
      taxableValuePaise: 18000,
      cgstPaise: 1080,
      sgstPaise: 1080,
      igstPaise: 0,
      gstRateBps: 1200,
      hsnCode: "3004",
      lineTotalPaise: 20160,
      schedule: "OTC",
      createdAt: Date.UTC(2026, 3, 10, 9, 15, 0),
    },
  ],
};

const samplePurchase: PurchaseRecord = {
  id: "pur-201",
  tenantId: "tenant-1",
  invoiceNumber: "SUP-88",
  financialYear: "2026-27",
  supplierId: "sup-1",
  supplierName: "Apex Pharma Distributors",
  supplierGstin: "27AABCA1234F1Z2",
  supplyType: "intra_state",
  purchaseDate: Date.UTC(2026, 3, 9, 6, 30, 0),
  createdAt: Date.UTC(2026, 3, 9, 10, 0, 0),
  updatedAt: Date.UTC(2026, 3, 9, 10, 0, 0),
  createdBy: "owner-1",
  status: "completed",
  paymentMethod: "bank_transfer",
  subtotalPaise: 50000,
  discountPaise: 0,
  taxPaise: 6000,
  totalPaise: 56000,
  paidPaise: 30000,
  duePaise: 26000,
  items: [
    {
      id: "pline-1",
      tenantId: "tenant-1",
      purchaseId: "pur-201",
      medicineId: "med-1",
      batchId: "batch-1",
      medicineName: "Amoxycillin 500mg",
      batchNumber: "AMX-09",
      expiryMonth: 8,
      expiryYear: 2028,
      quantity: 10,
      purchasePricePaise: 5000,
      mrpPaise: 10000,
      discountPaise: 0,
      taxPaise: 6000,
      gstRateBps: 1200,
      hsnCode: "3004",
      lineTotalPaise: 56000,
      createdAt: Date.UTC(2026, 3, 9, 10, 0, 0),
    },
  ],
};

describe("ERP Upgrade — Premium A4 & Thermal 80mm GST Invoice", () => {
  it("renders complete A4 sale details including IST time, phone, rate, discount, and payment summary", () => {
    const html = renderToStaticMarkup(
      <GstInvoiceModal
        document={{ kind: "sale", record: sampleSale }}
        store={{
          storeName: "CarePlus Pharmacy",
          address: "12 MG Road",
          state: "Maharashtra",
          phone: "9988776655",
          gstin: "27AAAAA0000A1Z5",
          drugLicenceNumbers: ["DL-MH-20B-101"],
          logoUrl: "https://example.com/logo.png",
        }}
        onClose={() => {}}
      />,
    );

    expect(html).toContain("gst-doc a4");
    expect(html).toContain("CarePlus Pharmacy");
    expect(html).toContain("12 MG Road");
    expect(html).toContain("9988776655");
    expect(html).toContain("27AAAAA0000A1Z5");
    expect(html).toContain("DL-MH-20B-101");
    expect(html).toContain('referrerPolicy="no-referrer"');
    expect(html).toContain("Ramesh Kumar");
    expect(html).toContain("9876543210");
    expect(html).toContain(formatIstTime(sampleSale.createdAt));
    expect(html).toContain("Rate");
    expect(html).toContain("Disc");
    expect(html).toContain("Total Discount");
    expect(html).toContain("Payment Method");
    expect(html).toContain("UPI");
    expect(html).toContain("Amount Received");
    expect(html).toContain("Balance Due");
    expect(html).toContain("A4 Invoice");
    expect(html).toContain("Thermal 80mm");
  });

  it("renders compact Thermal 80mm receipt view and blocks unsafe logo URLs", () => {
    const html = renderToStaticMarkup(
      <GstInvoiceModal
        document={{ kind: "sale", record: sampleSale }}
        initialLayout="thermal"
        store={{
          storeName: "Minimal Pharmacy",
          logoUrl: "javascript:alert(1)",
        }}
        onClose={() => {}}
      />,
    );

    expect(html).toContain("gst-doc-thermal thermal");
    expect(html).toContain("Items (1)");
    expect(html).toContain("Amoxycillin 500mg");
    expect(html).toContain("Disc: -");
    expect(html).toContain("UPI");
    expect(html).toContain("Amount Received");
    expect(html).toContain("Balance Due");
    expect(html).toContain("Thank you for visiting!");
    // Never invent GSTIN/DL or render unsafe logo schemes
    expect(html).not.toContain("javascript:");
    expect(html).toContain("GSTIN: Not configured");
    expect(html).toContain("Not recorded");
  });

  it("renders purchase payment summary with Amount Paid and Balance Due", () => {
    const html = renderToStaticMarkup(
      <GstInvoiceModal
        document={{ kind: "purchase", record: samplePurchase }}
        store={{ storeName: "CarePlus Pharmacy" }}
        onClose={() => {}}
      />,
    );

    expect(html).toContain("Apex Pharma Distributors");
    expect(html).toContain("Bank Transfer");
    expect(html).toContain("Amount Paid");
    expect(html).toContain("Balance Due");
  });

  it("defines dedicated 80mm thermal and A4 print CSS rules", () => {
    const css = readSource("src/app/GstInvoiceModal.css");
    expect(css).toContain("@media print");
    expect(css).toContain(".gst-doc.thermal");
    expect(css).toContain("width: 80mm");
    expect(css).toContain(".gst-doc.a4");
    expect(css).toContain(".gst-layout-toggle");
    expect(css).toContain("font-variant-numeric: tabular-nums");
  });
});

describe("ERP Upgrade — Auto Invoice Number, Reprint & Smooth Transitions", () => {
  it("generates collision-safe sequential invoice numbers for the selected IST date", () => {
    expect(suggestUniqueInvoiceNumber([], "2026-12-29")).toBe("INV-20261229-001");
    expect(
      suggestUniqueInvoiceNumber(
        ["INV-20261229-001", "inv-20261229-003", "OLD-99"],
        "2026-12-29",
      ),
    ).toBe("INV-20261229-004");
    expect(
      suggestUniqueInvoiceNumber(["INV-20261229-001"], "2026-12-30"),
    ).toBe("INV-20261230-001");
    const fallback = suggestUniqueInvoiceNumber([], "invalid");
    expect(fallback).toMatch(/^INV-\d{8}-001$/);
  });

  it("wires one-click Reprint buttons in SalesPage & PurchasesPage and Auto generate in SalesPage", () => {
    const salesSrc = readSource("src/app/SalesPage.tsx");
    expect(salesSrc).toContain('tx("reprintInvoice")');
    expect(salesSrc).toContain("setPrintSale(sale)");
    expect(salesSrc).toContain('tx("autoGenerateInvoice")');
    expect(salesSrc).toContain("suggestUniqueInvoiceNumber");

    const purchasesSrc = readSource("src/app/PurchasesPage.tsx");
    expect(purchasesSrc).toContain('tx("reprintInvoice")');
    expect(purchasesSrc).toContain("setPrintPurchase(purchase)");
  });

  it("adds compositor-only page-enter animation with reduced-motion safeguard", () => {
    const workspaceSrc = readSource("src/app/AuthenticatedWorkspace.tsx");
    expect(workspaceSrc).toContain('className="sms-page-enter" key={effectiveActivePage}');

    const css = readSource("src/styles/global.css");
    expect(css).toContain(".sms-page-enter");
    expect(css).toContain("@keyframes smsPageEnter");
    expect(css).toContain(".sms-skeleton");
    expect(css).toContain("prefers-reduced-motion: reduce");
  });

  it("keeps exact 27 bilingual module dictionaries in MODULE_DICTIONARIES", () => {
    expect(Object.keys(MODULE_DICTIONARIES)).toHaveLength(27);
  });
});

describe("ERP Upgrade — Direct PDF, Store Logo, Signature & Auto Branding Sync", () => {
  it("sanitizes image URLs strictly and formats full store address & initials", () => {
    expect(sanitizeImageDataUrl("javascript:alert(1)")).toBeUndefined();
    expect(sanitizeImageDataUrl("data:image/svg+xml;base64,PHN2Zz4=")).toBeUndefined();
    expect(sanitizeImageDataUrl("data:image/png;base64,AAAA")).toBe(
      "data:image/png;base64,AAAA",
    );
    expect(sanitizeImageDataUrl("https://example.com/logo.png")).toBe(
      "https://example.com/logo.png",
    );

    expect(
      formatFullStoreAddress({
        address: "12 MG Road",
        city: "Patna",
        postalCode: "800001",
      }),
    ).toBe("12 MG Road, Patna - 800001");

    expect(getStoreInitials("Shree Ram Medical")).toBe("SR");
    expect(getStoreInitials("Apollo")).toBe("AP");
    expect(getStoreInitials("")).toBe("SM");

    expect(getUserInitials("Nitesh Kumar", "Store Owner")).toBe("NK");
    expect(getUserInitials("Nitesh", "Store Owner")).toBe("N");
    expect(getUserInitials("niteshkumar@gmail.com", "Store Owner")).toBe("N");
    expect(getUserInitials("", "Store Owner")).toBe("S");
    expect(getUserInitials("", "")).toBe("U");

    const merged = buildStoreHeaderInfo({
      settings: {
        storeName: "CarePlus Medical",
        ownerName: "Nitesh Kumar",
        phone: "9876543210",
        address: "Station Road",
        city: "Purnia",
        state: "Bihar",
        postalCode: "854301",
        gstin: "10AAAAA0000A1Z5",
      },
      branding: {
        logoDataUrl: "data:image/png;base64,LOGO",
        signatureDataUrl: "data:image/png;base64,SIGN",
        invoiceFooterNote: "Get well soon!",
        updatedAt: 1,
      },
      drugLicenceNumbers: ["DL-BR-101"],
    });
    expect(merged.storeName).toBe("CarePlus Medical");
    expect(merged.ownerName).toBe("Nitesh Kumar");
    expect(merged.address).toBe("Station Road, Purnia - 854301");
    expect(merged.logoUrl).toBe("data:image/png;base64,LOGO");
    expect(merged.signatureUrl).toBe("data:image/png;base64,SIGN");
    expect(merged.invoiceFooterNote).toBe("Get well soon!");
  });

  it("renders Download PDF button, owner name, signature, and custom footer in A4 & Thermal invoices", () => {
    const a4Html = renderToStaticMarkup(
      <GstInvoiceModal
        document={{ kind: "sale", record: sampleSale }}
        store={{
          storeName: "CarePlus Medical",
          ownerName: "Nitesh Kumar",
          logoUrl: "data:image/png;base64,LOGO",
          signatureUrl: "data:image/png;base64,SIGN",
          invoiceFooterNote: "Thank you for trusting us!",
        }}
        onClose={() => {}}
      />,
    );
    expect(a4Html).toContain("Download PDF");
    expect(a4Html).toContain("Prop.: Nitesh Kumar");
    expect(a4Html).toContain("data:image/png;base64,SIGN");
    expect(a4Html).toContain("Thank you for trusting us!");

    const thermalHtml = renderToStaticMarkup(
      <GstInvoiceModal
        document={{ kind: "sale", record: sampleSale }}
        initialLayout="thermal"
        store={{
          storeName: "CarePlus Medical",
          ownerName: "Nitesh Kumar",
          logoUrl: "data:image/png;base64,LOGO",
          signatureUrl: "data:image/png;base64,SIGN",
          invoiceFooterNote: "Visit again!",
        }}
        onClose={() => {}}
      />,
    );
    expect(thermalHtml).toContain("Download PDF");
    expect(thermalHtml).toContain("Prop.: Nitesh Kumar");
    expect(thermalHtml).toContain("data:image/png;base64,SIGN");
    expect(thermalHtml).toContain("Visit again!");
  });

  it("wires branding UI in SettingsPage and automatic branding sync across workspace and billing modules", () => {
    const settingsSrc = readSource("src/app/SettingsPage.tsx");
    expect(settingsSrc).toContain("SignaturePad");
    expect(settingsSrc).toContain("handleLogoFileChange");
    expect(settingsSrc).toContain("handleSignatureFileChange");
    expect(settingsSrc).toContain("invoiceFooterNote");
    expect(settingsSrc).toContain("settings-bill-preview");
    expect(settingsSrc).toContain("saveStoreBranding");

    const workspaceSrc = readSource("src/app/AuthenticatedWorkspace.tsx");
    expect(workspaceSrc).toContain("subscribeStoreBranding");
    expect(workspaceSrc).toContain("store-avatar-img");
    expect(workspaceSrc).toContain("getStoreInitials");

    expect(readSource("src/app/SalesPage.tsx")).toContain("buildStoreHeaderInfo");
    expect(readSource("src/app/PurchasesPage.tsx")).toContain("buildStoreHeaderInfo");
    expect(readSource("src/app/CompliancePage.tsx")).toContain("buildStoreHeaderInfo");
    expect(readSource("src/utils/invoicePdf.ts")).toContain("generateA4Pdf");
    expect(readSource("src/utils/invoicePdf.ts")).toContain("generateThermalPdf");
  });
});

describe("Theme Parity — Dark Mode Tokens, Native Controls & Contrast", () => {
  it("defines all module CSS variable aliases and native dark-mode form controls in global.css", () => {
    const css = readSource("src/styles/global.css");
    for (const token of [
      "--card:",
      "--panel:",
      "--page-bg:",
      "--surface-bg:",
      "--surface-paper:",
      "--primary:",
      "--text-muted:",
    ]) {
      expect(css.split(token).length - 1, `token ${token} in light & dark`).toBeGreaterThanOrEqual(2);
    }
    expect(css).toContain("color-scheme: dark;");
    expect(css).toContain("select option");
    expect(css).toContain("select optgroup");
    expect(css).toContain("input::placeholder");
    expect(css).toContain("textarea::placeholder");
    expect(css).toContain("accent-color: var(--accent)");
    expect(css).toContain("overflow-x: clip");
    expect(css).toContain("scrollbar-color: var(--line-strong) transparent");
  });

  it("uses semantic variables instead of dark hardcoded ink on themed badges and inline stock hints", () => {
    const complianceCss = readSource("src/app/CompliancePage.css");
    expect(complianceCss).not.toContain("#087b55");
    expect(complianceCss).not.toContain("#a16207");
    expect(complianceCss).not.toContain("#b42318");
    expect(complianceCss).not.toContain("#1d4ed8");

    const salesSrc = readSource("src/app/SalesPage.tsx");
    expect(salesSrc).toContain('color: stockInfo && stockInfo.sellableQty > 0 ? "var(--success)" : "var(--danger)"');
  });

  it("ensures dark-mode contrast on bright teal active controls and responsive mobile invoice bar", () => {
    const globalCss = readSource("src/styles/global.css");
    expect(globalCss).toMatch(/\.app\.dark \.sms-hub-tab\.active\s*\{[^}]*color:\s*#06211e/s);
    expect(globalCss).toMatch(/\.app\.dark \.sms-quick-scan-btn\s*\{[^}]*color:\s*#06211e/s);

    const gstCss = readSource("src/app/GstInvoiceModal.css");
    expect(gstCss).toContain('html[data-theme="dark"] .gst-modal');
    expect(gstCss).toMatch(/\.app\.dark \.gst-layout-btn\.active\s*\{[^}]*color:\s*#06211e/s);
    expect(gstCss).toContain(".gst-modal-actions .gst-layout-btn");
  });
});

describe("Performance & Resilience — Fast Load, Retry & On-Demand PDF", () => {
  it("loads invoicePdf (jsPDF) strictly on demand and splits vendor-pdf in Vite", () => {
    const modalSrc = readSource("src/app/GstInvoiceModal.tsx");
    expect(modalSrc).not.toContain('import { downloadInvoicePdf } from "../utils/invoicePdf"');
    expect(modalSrc).toContain('await import("../utils/invoicePdf")');

    const viteSrc = readSource("vite.config.ts");
    expect(viteSrc).toContain('"vendor-pdf": ["jspdf"]');
    expect(viteSrc).toMatch(/optimizeDeps:[\s\S]*"jspdf"/);

    const indexHtml = readSource("index.html");
    expect(indexHtml).toContain('rel="preconnect" href="https://fonts.googleapis.com"');
  });

  it("wires lazyWithRetry and intent prefetch across app shell routes", () => {
    expect(readSource("src/app/App.tsx")).toContain("lazyWithRetry");
    expect(readSource("src/app/AuthGate.tsx")).toContain("lazyWithRetry");
    const authSrc = readSource("src/app/AuthGate.tsx");
    expect(authSrc).not.toContain('await import("../utils/errorLocalization")');

    const wsSrc = readSource("src/app/AuthenticatedWorkspace.tsx");
    expect(wsSrc).toContain("lazyWithRetry");
    expect(wsSrc).toContain("prefetchModule(PAGE_LOADERS[");
  });
});


