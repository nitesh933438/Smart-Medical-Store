import { useState } from "react";
import { Download, FileDown, FileText, Printer, ReceiptText, X } from "lucide-react";
import type { PaymentMethod, PurchaseRecord, SaleRecord } from "../types/domain";
import type { GstNoteRecord } from "../types/complianceTypes";
import {
  formatGstRatePercent,
  formatPaiseAsInr,
  getIndianFinancialYear,
} from "../utils/gst";
import { formatIstDateKey, formatIstTime } from "../utils/format";
import { sanitizeImageDataUrl } from "../utils/storeBranding";
import type { AppLang } from "../utils/i18n";
import { GST_INVOICE_DICT } from "../utils/i18nCore";
import { translateDict, useModuleT } from "../utils/useAppLang";
import { useAccessibleDialog } from "./useAccessibleDialog";
import "./GstInvoiceModal.css";

export type InvoicePrintLayout = "a4" | "thermal";

export interface GstStoreHeaderInfo {
  storeName: string;
  ownerName?: string;
  gstin?: string;
  drugLicenceNumbers?: string[];
  state?: string;
  address?: string;
  phone?: string;
  logoUrl?: string;
  signatureUrl?: string;
  invoiceFooterNote?: string;
}

export type GstDocumentPayload =
  | { kind: "sale"; record: SaleRecord }
  | { kind: "purchase"; record: PurchaseRecord }
  | { kind: "note"; record: GstNoteRecord };

interface GstInvoiceModalProps {
  document: GstDocumentPayload;
  store: GstStoreHeaderInfo;
  onClose: () => void;
  initialLayout?: InvoicePrintLayout;
}

interface InvoiceLineModel {
  key: string;
  name: string;
  hsn: string;
  batch: string;
  qty: number;
  unitPricePaise: number | null;
  discountPaise: number;
  rateLabel: string;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
}

interface InvoiceViewModel {
  badge: string;
  docNo: string;
  docDate: string;
  docTime: string;
  financialYear: string;
  partyLabel: string;
  partyName: string;
  partyPhone: string;
  partyGstin: string;
  supplyLabel: string;
  rxInfo: string;
  lines: InvoiceLineModel[];
  totalDiscountPaise: number;
  totalTaxablePaise: number;
  totalCgstPaise: number;
  totalSgstPaise: number;
  totalIgstPaise: number;
  roundOffPaise: number;
  grandTotalPaise: number;
  paymentMethodLabel: string;
  paidPaise: number | null;
  duePaise: number | null;
  paidLabelKey: "amountReceived" | "amountPaid";
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeLogoUrl(url?: string): string | null {
  return sanitizeImageDataUrl(url) ?? null;
}

function formatPaymentMethod(
  method: PaymentMethod | undefined,
  tr: (k: keyof typeof GST_INVOICE_DICT, v?: Record<string, string | number>) => string,
): string {
  switch (method) {
    case "cash":
      return tr("payCash");
    case "upi":
      return tr("payUpi");
    case "card":
      return tr("payCard");
    case "bank_transfer":
      return tr("payBank");
    case "credit":
      return tr("payCredit");
    case "other":
      return tr("payOther");
    default:
      return "";
  }
}

function buildInvoiceViewModel(
  doc: GstDocumentPayload,
  lang: AppLang,
): InvoiceViewModel {
  const tr = (
    k: keyof typeof GST_INVOICE_DICT,
    v?: Record<string, string | number>,
  ) => translateDict(GST_INVOICE_DICT, k, lang, v);

  let badge: string;
  let docNo: string;
  let docDate: string;
  let docTime = "";
  let financialYear: string;
  let partyLabel: string;
  let partyName: string;
  let partyPhone = "";
  let partyGstin: string;
  let supplyLabel: string;
  let rxInfo = "";
  let lines: InvoiceLineModel[];
  let roundOffPaise: number;
  let grandTotalPaise: number;
  let paymentMethodLabel = "";
  let paidPaise: number | null = null;
  let duePaise: number | null = null;
  let paidLabelKey: "amountReceived" | "amountPaid" = "amountReceived";

  if (doc.kind === "sale") {
    const s = doc.record;
    badge = tr("badgeSale");
    docNo = s.invoiceNumber;
    docDate = formatIstDateKey(s.saleDate);
    docTime = s.createdAt ? formatIstTime(s.createdAt) : "";
    financialYear = s.financialYear || getIndianFinancialYear(s.saleDate);
    partyLabel = tr("billedTo");
    partyName = s.customerName;
    partyPhone = s.customerPhone?.trim() || "";
    partyGstin = s.customerGstin?.trim() || "";
    supplyLabel =
      s.supplyType === "inter_state" ? tr("interState") : tr("intraState");
    if (s.prescriptionReference) {
      rxInfo = tr("rxRef", { ref: s.prescriptionReference });
    }
    lines = s.items.map((item) => {
      const taxablePaise =
        item.taxableValuePaise ??
        Math.max(0, item.quantity * item.unitPricePaise - item.discountPaise);
      const cgstPaise =
        item.cgstPaise ??
        (s.supplyType === "inter_state" ? 0 : Math.floor(item.taxPaise / 2));
      const sgstPaise =
        item.sgstPaise ??
        (s.supplyType === "inter_state" ? 0 : item.taxPaise - cgstPaise);
      const igstPaise =
        item.igstPaise ?? (s.supplyType === "inter_state" ? item.taxPaise : 0);
      return {
        key: item.id,
        name: `${item.medicineName}${
          item.schedule && item.schedule !== "OTC"
            ? ` [Sch. ${item.schedule}]`
            : ""
        }`,
        hsn: item.hsnCode || "—",
        batch: `${item.batchNumber} (${String(item.expiryMonth).padStart(2, "0")}/${item.expiryYear})`,
        qty: item.quantity,
        unitPricePaise: item.unitPricePaise,
        discountPaise: item.discountPaise,
        rateLabel: formatGstRatePercent(item.gstRateBps),
        taxablePaise,
        cgstPaise,
        sgstPaise,
        igstPaise,
        totalPaise: item.lineTotalPaise,
      };
    });
    const settledTotal = s.paidPaise + s.duePaise;
    roundOffPaise = settledTotal !== s.totalPaise ? settledTotal - s.totalPaise : 0;
    grandTotalPaise = s.totalPaise + roundOffPaise;
    paymentMethodLabel = formatPaymentMethod(s.paymentMethod, tr);
    paidPaise = s.paidPaise;
    duePaise = s.duePaise;
    paidLabelKey = "amountReceived";
  } else if (doc.kind === "purchase") {
    const p = doc.record;
    badge = tr("badgePurchase");
    docNo = p.invoiceNumber;
    docDate = formatIstDateKey(p.purchaseDate);
    docTime = p.createdAt ? formatIstTime(p.createdAt) : "";
    financialYear = p.financialYear || getIndianFinancialYear(p.purchaseDate);
    partyLabel = tr("supplier");
    partyName = p.supplierName;
    partyGstin = p.supplierGstin?.trim() || "";
    supplyLabel =
      p.supplyType === "inter_state" ? tr("interState") : tr("intraState");
    lines = p.items.map((item) => {
      const taxablePaise =
        item.taxableValuePaise ??
        Math.max(0, item.quantity * item.purchasePricePaise - item.discountPaise);
      const cgstPaise =
        item.cgstPaise ??
        (p.supplyType === "inter_state" ? 0 : Math.floor(item.taxPaise / 2));
      const sgstPaise =
        item.sgstPaise ??
        (p.supplyType === "inter_state" ? 0 : item.taxPaise - cgstPaise);
      const igstPaise =
        item.igstPaise ?? (p.supplyType === "inter_state" ? item.taxPaise : 0);
      return {
        key: item.id,
        name: item.medicineName,
        hsn: item.hsnCode || "—",
        batch: `${item.batchNumber} (${String(item.expiryMonth).padStart(2, "0")}/${item.expiryYear})`,
        qty: item.quantity,
        unitPricePaise: item.purchasePricePaise,
        discountPaise: item.discountPaise,
        rateLabel: formatGstRatePercent(item.gstRateBps),
        taxablePaise,
        cgstPaise,
        sgstPaise,
        igstPaise,
        totalPaise: item.lineTotalPaise,
      };
    });
    const settledTotal = p.paidPaise + p.duePaise;
    roundOffPaise = settledTotal !== p.totalPaise ? settledTotal - p.totalPaise : 0;
    grandTotalPaise = p.totalPaise + roundOffPaise;
    paymentMethodLabel = formatPaymentMethod(p.paymentMethod, tr);
    paidPaise = p.paidPaise;
    duePaise = p.duePaise;
    paidLabelKey = "amountPaid";
  } else {
    const n = doc.record;
    badge =
      n.noteType === "credit_note" ? tr("badgeCreditNote") : tr("badgeDebitNote");
    docNo = n.noteNumber;
    docDate = n.noteDate;
    financialYear = n.financialYear;
    partyLabel = n.partyType === "customer" ? tr("customer") : tr("supplier");
    partyName = n.partyName;
    partyGstin = n.partyGstin?.trim() || "";
    supplyLabel =
      n.supplyType === "inter_state" ? tr("interState") : tr("intraState");
    lines = [
      {
        key: n.id,
        name: `${n.reason} (${tr("originalInv", { num: n.referenceInvoiceNumber })})`,
        hsn: "—",
        batch: "—",
        qty: 1,
        unitPricePaise: null,
        discountPaise: 0,
        rateLabel: "—",
        taxablePaise: n.taxableValuePaise,
        cgstPaise: n.cgstPaise,
        sgstPaise: n.sgstPaise,
        igstPaise: n.igstPaise,
        totalPaise: n.taxableValuePaise + n.totalTaxPaise,
      },
    ];
    roundOffPaise = n.roundOffPaise;
    grandTotalPaise = n.totalPaise;
  }

  return {
    badge,
    docNo,
    docDate,
    docTime,
    financialYear,
    partyLabel,
    partyName,
    partyPhone,
    partyGstin,
    supplyLabel,
    rxInfo,
    lines,
    totalDiscountPaise: lines.reduce((sum, l) => sum + l.discountPaise, 0),
    totalTaxablePaise: lines.reduce((sum, l) => sum + l.taxablePaise, 0),
    totalCgstPaise: lines.reduce((sum, l) => sum + l.cgstPaise, 0),
    totalSgstPaise: lines.reduce((sum, l) => sum + l.sgstPaise, 0),
    totalIgstPaise: lines.reduce((sum, l) => sum + l.igstPaise, 0),
    roundOffPaise,
    grandTotalPaise,
    paymentMethodLabel,
    paidPaise,
    duePaise,
    paidLabelKey,
  };
}

function buildDownloadHtml(
  doc: GstDocumentPayload,
  store: GstStoreHeaderInfo,
  lang: AppLang,
  layout: InvoicePrintLayout,
): string {
  const tr = (
    k: keyof typeof GST_INVOICE_DICT,
    v?: Record<string, string | number>,
  ) => translateDict(GST_INVOICE_DICT, k, lang, v);

  const vm = buildInvoiceViewModel(doc, lang);
  const safeLogo = sanitizeLogoUrl(store.logoUrl);
  const safeSignature = sanitizeLogoUrl(store.signatureUrl);
  const logoHtml = safeLogo
    ? `<img src="${escapeHtml(safeLogo)}" alt="${escapeHtml(store.storeName)}" class="logo" />`
    : "";
  const sigHtml = safeSignature
    ? `<img src="${escapeHtml(safeSignature)}" alt="${escapeHtml(tr("signatureAlt"))}" class="sig" />`
    : "";
  const ownerLine = store.ownerName
    ? escapeHtml(tr("proprietorPrefix", { name: store.ownerName }))
    : "";
  const customFooter = store.invoiceFooterNote?.trim()
    ? escapeHtml(store.invoiceFooterNote.trim())
    : "";
  const licenceLine = store.drugLicenceNumbers?.length
    ? tr("dlPrefix", {
        value: store.drugLicenceNumbers.map(escapeHtml).join(", "),
      })
    : tr("dlPrefix", { value: tr("dlNotConfigured") });
  const gstinLine = store.gstin
    ? `GSTIN: ${escapeHtml(store.gstin)}`
    : tr("gstinUnregistered");
  const phoneLine = store.phone ? escapeHtml(tr("phone", { phone: store.phone })) : "";
  const exactTotal =
    vm.totalTaxablePaise +
    vm.totalCgstPaise +
    vm.totalSgstPaise +
    vm.totalIgstPaise;

  const paymentRowsHtml =
    vm.paidPaise !== null && vm.duePaise !== null
      ? `${
          vm.paymentMethodLabel
            ? `<tr><td>${escapeHtml(tr("paymentMethod"))}</td><td class="num">${escapeHtml(vm.paymentMethodLabel)}</td></tr>`
            : ""
        }<tr><td>${escapeHtml(tr(vm.paidLabelKey))}</td><td class="num">${escapeHtml(formatPaiseAsInr(vm.paidPaise))}</td></tr>
        <tr><td><b>${escapeHtml(tr("balanceDue"))}</b></td><td class="num"><b>${escapeHtml(formatPaiseAsInr(vm.duePaise))}</b></td></tr>`
      : "";

  if (layout === "thermal") {
    const itemsHtml = vm.lines
      .map(
        (line) => `<div class="t-item">
          <div class="t-item-name">${escapeHtml(line.name)}</div>
          <div class="t-item-meta">${escapeHtml(line.batch)}${line.hsn !== "—" ? ` · HSN ${escapeHtml(line.hsn)}` : ""}</div>
          <div class="t-row"><span>${escapeHtml(
            line.unitPricePaise !== null
              ? tr("thermalQtyRate", {
                  qty: line.qty,
                  rate: formatPaiseAsInr(line.unitPricePaise),
                })
              : `${line.qty}`,
          )}</span><span class="num">${escapeHtml(formatPaiseAsInr(line.totalPaise))}</span></div>
          ${line.discountPaise > 0 ? `<div class="t-item-meta">${escapeHtml(tr("thermalDisc", { amount: formatPaiseAsInr(line.discountPaise) }))}</div>` : ""}
        </div>`,
      )
      .join("");

    return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>${escapeHtml(vm.docNo)}</title>
<style>
  @page { size: 80mm auto; margin: 3mm; }
  body { font-family: system-ui, -apple-system, sans-serif; width: 74mm; margin: 0 auto; padding: 4px; color: #111; font-size: 11px; line-height: 1.35; font-variant-numeric: tabular-nums; }
  .center { text-align: center; }
  .logo { max-height: 36px; max-width: 100%; object-fit: contain; margin: 0 auto 4px; display: block; }
  .sig { max-height: 38px; max-width: 120px; object-fit: contain; display: block; margin: 6px 0 2px auto; }
  h1 { margin: 2px 0; font-size: 15px; }
  .sep { border-top: 1px dashed #333; margin: 6px 0; }
  .t-item { padding: 3px 0; border-bottom: 1px dotted #aaa; }
  .t-item-name { font-weight: 700; }
  .t-item-meta { font-size: 10px; color: #444; }
  .t-row { display: flex; justify-content: space-between; gap: 6px; }
  .num { text-align: right; white-space: nowrap; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 2px 0; font-size: 11px; }
  .grand td { border-top: 1px solid #111; border-bottom: 1px solid #111; font-size: 13px; font-weight: 800; padding: 4px 0; }
</style></head><body>
  <div class="center">
    ${logoHtml}
    <h1>${escapeHtml(store.storeName)}</h1>
    ${ownerLine ? `<div>${ownerLine}</div>` : ""}
    ${store.address || store.state ? `<div>${escapeHtml(store.address || "")}${store.state ? `, ${escapeHtml(store.state)}` : ""}</div>` : ""}
    ${phoneLine ? `<div>${phoneLine}</div>` : ""}
    <div>${escapeHtml(gstinLine)}</div>
    <div>${licenceLine}</div>
    <div style="margin-top:4px;font-weight:700">${escapeHtml(vm.badge)}</div>
  </div>
  <div class="sep"></div>
  <div><b>${escapeHtml(tr("docNo"))}</b> ${escapeHtml(vm.docNo)}</div>
  <div><b>${escapeHtml(tr("date"))}</b> ${escapeHtml(vm.docDate)}${vm.docTime ? ` · ${escapeHtml(vm.docTime)}` : ""}</div>
  <div><b>${escapeHtml(vm.partyLabel)}:</b> ${escapeHtml(vm.partyName)}${vm.partyPhone ? ` (${escapeHtml(vm.partyPhone)})` : ""}</div>
  ${vm.partyGstin ? `<div><b>GSTIN:</b> ${escapeHtml(vm.partyGstin)}</div>` : ""}
  ${vm.rxInfo ? `<div><b>${escapeHtml(tr("compliance"))}</b> ${escapeHtml(vm.rxInfo)}</div>` : ""}
  <div class="sep"></div>
  <div style="font-weight:700;margin-bottom:2px">${escapeHtml(tr("thermalItems", { count: vm.lines.length }))}</div>
  ${itemsHtml}
  <table style="margin-top:6px">
    ${vm.totalDiscountPaise > 0 ? `<tr><td>${escapeHtml(tr("totalDiscount"))}</td><td class="num">-${escapeHtml(formatPaiseAsInr(vm.totalDiscountPaise))}</td></tr>` : ""}
    <tr><td>${escapeHtml(tr("taxableValue"))}</td><td class="num">${escapeHtml(formatPaiseAsInr(vm.totalTaxablePaise))}</td></tr>
    ${vm.totalCgstPaise > 0 ? `<tr><td>CGST</td><td class="num">${escapeHtml(formatPaiseAsInr(vm.totalCgstPaise))}</td></tr>` : ""}
    ${vm.totalSgstPaise > 0 ? `<tr><td>SGST</td><td class="num">${escapeHtml(formatPaiseAsInr(vm.totalSgstPaise))}</td></tr>` : ""}
    ${vm.totalIgstPaise > 0 ? `<tr><td>IGST</td><td class="num">${escapeHtml(formatPaiseAsInr(vm.totalIgstPaise))}</td></tr>` : ""}
    <tr><td>${escapeHtml(tr("roundOff"))}</td><td class="num">${escapeHtml(formatPaiseAsInr(vm.roundOffPaise))}</td></tr>
    <tr class="grand"><td>${escapeHtml(tr("roundedPayable"))}</td><td class="num">${escapeHtml(formatPaiseAsInr(vm.grandTotalPaise))}</td></tr>
    ${paymentRowsHtml}
  </table>
  ${sigHtml ? `<div style="text-align:right;margin-top:8px">${sigHtml}<div style="font-size:10px">${escapeHtml(tr("footerSignatory", { store: store.storeName }))}</div></div>` : ""}
  <div class="sep"></div>
  <div class="center" style="font-size:10px">${customFooter || escapeHtml(tr("receiptThankYou"))}</div>
</body></html>`;
  }

  const rowsHtml = vm.lines
    .map(
      (line, idx) => `<tr>
        <td>${idx + 1}</td>
        <td>${escapeHtml(line.name)}</td>
        <td>${escapeHtml(line.hsn)}</td>
        <td>${escapeHtml(line.batch)}</td>
        <td class="num">${line.qty}</td>
        <td class="num">${escapeHtml(line.unitPricePaise !== null ? formatPaiseAsInr(line.unitPricePaise) : "—")}</td>
        <td class="num">${escapeHtml(line.discountPaise > 0 ? formatPaiseAsInr(line.discountPaise) : "—")}</td>
        <td class="num">${escapeHtml(line.rateLabel)}</td>
        <td class="num">${escapeHtml(formatPaiseAsInr(line.taxablePaise))}</td>
        <td class="num">${escapeHtml(formatPaiseAsInr(line.cgstPaise))}</td>
        <td class="num">${escapeHtml(formatPaiseAsInr(line.sgstPaise))}</td>
        <td class="num">${escapeHtml(formatPaiseAsInr(line.igstPaise))}</td>
        <td class="num">${escapeHtml(formatPaiseAsInr(line.totalPaise))}</td>
      </tr>`,
    )
    .join("");

  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>${escapeHtml(vm.docNo)}</title>
<style>
@page { size: A4 portrait; margin: 12mm; }
body{font-family:system-ui,-apple-system,sans-serif;padding:20px;color:#172b3a;font-size:11.5px;font-variant-numeric:tabular-nums}
.head{display:flex;align-items:center;gap:14px}
.logo{max-height:54px;max-width:120px;object-fit:contain}
.sig{max-height:44px;max-width:150px;object-fit:contain;display:block;margin:0 0 2px auto}
h1{margin:0 0 4px;font-size:20px}table{width:100%;border-collapse:collapse;margin-top:14px}
th,td{border:1px solid #cbd5e1;padding:5px 6px;text-align:left}th{background:#f1f5f9}.num{text-align:right;white-space:nowrap}
.totals{width:340px;margin-left:auto;margin-top:14px}
.foot{display:flex;justify-content:space-between;align-items:flex-end;margin-top:22px;padding-top:10px;border-top:1px dashed #94a3b8;font-size:11px;color:#475569}
@media print { body{padding:0} }
</style></head><body>
<div><strong>${escapeHtml(vm.badge)}</strong></div>
<div class="head">${logoHtml}<div><h1>${escapeHtml(store.storeName)}</h1>
${ownerLine ? `<div><b>${ownerLine}</b></div>` : ""}
<div>${escapeHtml(store.address || "")} ${escapeHtml(store.state || "")}${phoneLine ? ` · ${phoneLine}` : ""} · ${escapeHtml(gstinLine)} · ${licenceLine}</div></div></div>
<hr/>
<div><b>${escapeHtml(tr("docNo"))}</b> ${escapeHtml(vm.docNo)} | <b>${escapeHtml(tr("date"))}</b> ${escapeHtml(vm.docDate)}${vm.docTime ? ` · <b>${escapeHtml(tr("invoiceTime"))}</b> ${escapeHtml(vm.docTime)}` : ""} | <b>${escapeHtml(tr("fyShort"))}</b> ${escapeHtml(vm.financialYear)} | <b>${escapeHtml(tr("supplyLabel"))}</b> ${escapeHtml(vm.supplyLabel)}</div>
<div><b>${escapeHtml(vm.partyLabel)}:</b> ${escapeHtml(vm.partyName)}${vm.partyPhone ? ` | <b>${escapeHtml(tr("customerPhone"))}</b> ${escapeHtml(vm.partyPhone)}` : ""}${vm.partyGstin ? ` | <b>GSTIN:</b> ${escapeHtml(vm.partyGstin)}` : ""}</div>
${vm.rxInfo ? `<div><b>${escapeHtml(tr("compliance"))}</b> ${escapeHtml(vm.rxInfo)}</div>` : ""}
<table><thead><tr><th>#</th><th>${escapeHtml(tr("colItem"))}</th><th>${escapeHtml(tr("colHsn"))}</th><th>${escapeHtml(tr("colBatchExp"))}</th><th class="num">${escapeHtml(tr("colQty"))}</th><th class="num">${escapeHtml(tr("colRate"))}</th><th class="num">${escapeHtml(tr("colDiscount"))}</th><th class="num">${escapeHtml(tr("colGst"))} %</th><th class="num">${escapeHtml(tr("colTaxable"))}</th><th class="num">CGST</th><th class="num">SGST</th><th class="num">IGST</th><th class="num">${escapeHtml(tr("colTotal"))}</th></tr></thead><tbody>${rowsHtml}</tbody></table>
<table class="totals">
${vm.totalDiscountPaise > 0 ? `<tr><td>${escapeHtml(tr("totalDiscount"))}</td><td class="num">-${escapeHtml(formatPaiseAsInr(vm.totalDiscountPaise))}</td></tr>` : ""}
<tr><td>${escapeHtml(tr("taxableValue"))}</td><td class="num">${escapeHtml(formatPaiseAsInr(vm.totalTaxablePaise))}</td></tr>
<tr><td>CGST</td><td class="num">${escapeHtml(formatPaiseAsInr(vm.totalCgstPaise))}</td></tr>
<tr><td>SGST</td><td class="num">${escapeHtml(formatPaiseAsInr(vm.totalSgstPaise))}</td></tr>
<tr><td>IGST</td><td class="num">${escapeHtml(formatPaiseAsInr(vm.totalIgstPaise))}</td></tr>
<tr><td><b>${escapeHtml(tr("invoiceTotalExact"))}</b></td><td class="num"><b>${escapeHtml(formatPaiseAsInr(exactTotal))}</b></td></tr>
<tr><td>${escapeHtml(tr("roundOff"))}</td><td class="num">${escapeHtml(formatPaiseAsInr(vm.roundOffPaise))}</td></tr>
<tr><td><b>${escapeHtml(tr("roundedPayable"))}</b></td><td class="num"><b>${escapeHtml(formatPaiseAsInr(vm.grandTotalPaise))}</b></td></tr>
${paymentRowsHtml}
</table>
<div class="foot"><div>${customFooter || escapeHtml(tr("footerJurisdiction"))}</div><div style="text-align:right">${sigHtml}<div><b>${escapeHtml(tr("footerSignatory", { store: store.storeName }))}</b></div></div></div>
<p style="margin-top:10px;color:#64748b;font-size:10.5px">${escapeHtml(tr("htmlNote"))}</p>
</body></html>`;
}

export default function GstInvoiceModal({
  document: doc,
  store,
  onClose,
  initialLayout = "a4",
}: GstInvoiceModalProps) {
  const { lang, tx } = useModuleT(GST_INVOICE_DICT);
  const [layout, setLayout] = useState<InvoicePrintLayout>(initialLayout);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState("");

  const vm = buildInvoiceViewModel(doc, lang);
  const safeLogo = sanitizeLogoUrl(store.logoUrl);
  const safeSignature = sanitizeLogoUrl(store.signatureUrl);
  const exactTotal =
    vm.totalTaxablePaise +
    vm.totalCgstPaise +
    vm.totalSgstPaise +
    vm.totalIgstPaise;

  async function handleDownloadPdf() {
    if (pdfBusy) return;
    setPdfBusy(true);
    setPdfError("");
    try {
      const drugLicenceText = tx("dlPrefix", {
        value: store.drugLicenceNumbers?.length
          ? store.drugLicenceNumbers.join(", ")
          : tx("dlNotRecorded"),
      });
      const { downloadInvoicePdf } = await import("../utils/invoicePdf");
      await downloadInvoicePdf({
        layout,
        badge: vm.badge,
        docNo: vm.docNo,
        docDate: vm.docDate,
        docTime: vm.docTime || undefined,
        financialYear: vm.financialYear,
        partyLabel: vm.partyLabel,
        partyName: vm.partyName,
        partyPhone: vm.partyPhone || undefined,
        partyGstin: vm.partyGstin || undefined,
        supplyLabel: vm.supplyLabel,
        rxInfo: vm.rxInfo || undefined,
        lines: vm.lines,
        totalDiscountPaise: vm.totalDiscountPaise,
        totalTaxablePaise: vm.totalTaxablePaise,
        totalCgstPaise: vm.totalCgstPaise,
        totalSgstPaise: vm.totalSgstPaise,
        totalIgstPaise: vm.totalIgstPaise,
        roundOffPaise: vm.roundOffPaise,
        grandTotalPaise: vm.grandTotalPaise,
        paymentMethodLabel: vm.paymentMethodLabel || undefined,
        paidLabel: tx(vm.paidLabelKey),
        paidPaise: vm.paidPaise,
        duePaise: vm.duePaise,
        labels: {
          docNo: tx("docNo"),
          date: tx("date"),
          time: tx("invoiceTime"),
          fy: tx("fyShort"),
          phone: store.phone ? tx("phone", { phone: store.phone }) : "",
          proprietor: store.ownerName
            ? tx("proprietorPrefix", { name: store.ownerName })
            : "",
          supplyType: tx("supplyType"),
          compliance: tx("compliance"),
          colItem: tx("colItem"),
          colHsn: tx("colHsn"),
          colBatch: tx("colBatchExp"),
          colQty: tx("colQty"),
          colRate: tx("colRate"),
          colDisc: tx("colDiscount"),
          colGst: tx("colGst"),
          colTaxable: tx("colTaxable"),
          colTotal: tx("colTotal"),
          totalDiscount: tx("totalDiscount"),
          totalTaxable: tx("totalTaxable"),
          invoiceExact: tx("invoiceTotalExact"),
          roundOff: tx("roundOff"),
          roundedPayable: tx("roundedPayable"),
          paymentMethod: tx("paymentMethod"),
          balanceDue: tx("balanceDue"),
          thankYou: tx("receiptThankYou"),
          jurisdiction: tx("footerJurisdiction"),
          signatory: tx("footerSignatory", { store: store.storeName }),
          itemsCount: tx("thermalItems", { count: vm.lines.length }),
          qtyRate: "",
          discPrefix: tx("colDiscount"),
        },
        store: {
          storeName: store.storeName,
          ownerName: store.ownerName,
          address: store.address,
          state: store.state,
          phone: store.phone,
          gstin: store.gstin,
          drugLicenceText,
          logoUrl: safeLogo ?? undefined,
          signatureUrl: safeSignature ?? undefined,
          invoiceFooterNote: store.invoiceFooterNote,
        },
      });
    } catch {
      setPdfError(tx("pdfError"));
    } finally {
      setPdfBusy(false);
    }
  }

  function handleDownload() {
    const html = buildDownloadHtml(doc, store, lang, layout);
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = window.document.createElement("a");
    const suffix = layout === "thermal" ? "_thermal" : "_a4";
    link.href = url;
    link.download = `${vm.docNo.replace(/[^A-Za-z0-9_-]/g, "_")}${suffix}.html`;
    window.document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  const dialogRef = useAccessibleDialog<HTMLDivElement>({
    open: true,
    onClose,
  });

  return (
    <div
      ref={dialogRef}
      className="gst-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={vm.badge}
    >
      <div className="gst-modal">
        <div className="gst-modal-bar">
          <strong>
            {vm.badge} · {vm.docNo}
          </strong>

          <div className="gst-modal-actions">
            <div
              className="gst-layout-toggle"
              role="group"
              aria-label={tx("layoutGroupLabel")}
            >
              <button
                type="button"
                className={layout === "a4" ? "gst-layout-btn active" : "gst-layout-btn"}
                aria-pressed={layout === "a4"}
                onClick={() => setLayout("a4")}
              >
                <FileText size={14} aria-hidden="true" />
                {tx("layoutA4")}
              </button>
              <button
                type="button"
                className={
                  layout === "thermal" ? "gst-layout-btn active" : "gst-layout-btn"
                }
                aria-pressed={layout === "thermal"}
                onClick={() => setLayout("thermal")}
              >
                <ReceiptText size={14} aria-hidden="true" />
                {tx("layoutThermal")}
              </button>
            </div>

            <button
              type="button"
              className="rl-button rl-button-primary"
              disabled={pdfBusy}
              onClick={() => void handleDownloadPdf()}
            >
              <FileDown size={15} />
              {pdfBusy ? tx("generatingPdf") : tx("downloadPdf")}
            </button>
            <button
              type="button"
              className="rl-button rl-button-secondary"
              onClick={handleDownload}
            >
              <Download size={15} />
              {tx("downloadHtml")}
            </button>
            <button
              type="button"
              className="rl-button rl-button-secondary"
              onClick={() => window.print()}
            >
              <Printer size={15} />
              {tx("printOrPdf")}
            </button>
            <button
              type="button"
              className="rl-button rl-button-secondary"
              aria-label={tx("closePreview")}
              onClick={onClose}
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {pdfError && (
          <div className="gst-doc-warn" role="alert" style={{ margin: "10px 20px 0" }}>
            {pdfError}
          </div>
        )}

        <div className={`gst-modal-body ${layout === "thermal" ? "is-thermal" : ""}`}>
          {layout === "thermal" ? (
            <div className="gst-doc gst-doc-thermal thermal">
              <div className="gst-thermal-head">
                {safeLogo && (
                  <img
                    src={safeLogo}
                    alt={store.storeName}
                    className="gst-thermal-logo"
                    referrerPolicy="no-referrer"
                  />
                )}
                <h2>{store.storeName}</h2>
                {store.ownerName && (
                  <div>{tx("proprietorPrefix", { name: store.ownerName })}</div>
                )}
                {(store.address || store.state) && (
                  <div>
                    {store.address || ""}
                    {store.address && store.state ? ", " : ""}
                    {store.state || ""}
                  </div>
                )}
                {store.phone && <div>{tx("phone", { phone: store.phone })}</div>}
                <div>
                  {store.gstin ? `GSTIN: ${store.gstin}` : tx("gstinNotConfigured")}
                </div>
                <div>
                  {tx("dlPrefix", {
                    value: store.drugLicenceNumbers?.length
                      ? store.drugLicenceNumbers.join(", ")
                      : tx("dlNotRecorded"),
                  })}
                </div>
                <span className="gst-doc-badge">{vm.badge}</span>
              </div>

              <div className="gst-thermal-sep" />

              <div className="gst-thermal-meta">
                <div>
                  <strong>{tx("docNo")}</strong> {vm.docNo}
                </div>
                <div>
                  <strong>{tx("date")}</strong> {vm.docDate}
                  {vm.docTime ? ` · ${vm.docTime}` : ""}
                </div>
                <div>
                  <strong>{vm.partyLabel}:</strong> {vm.partyName}
                  {vm.partyPhone ? ` (${vm.partyPhone})` : ""}
                </div>
                {vm.partyGstin && (
                  <div>
                    <strong>GSTIN:</strong> {vm.partyGstin}
                  </div>
                )}
                {vm.rxInfo && (
                  <div>
                    <strong>{tx("compliance")}</strong> {vm.rxInfo}
                  </div>
                )}
              </div>

              <div className="gst-thermal-sep" />

              <div className="gst-thermal-items-head">
                {tx("thermalItems", { count: vm.lines.length })}
              </div>
              <div className="gst-thermal-items">
                {vm.lines.map((line) => (
                  <div key={line.key} className="gst-thermal-item">
                    <div className="gst-thermal-item-name">{line.name}</div>
                    <div className="gst-thermal-item-sub">
                      {line.batch}
                      {line.hsn !== "—" ? ` · HSN ${line.hsn}` : ""}
                    </div>
                    <div className="gst-thermal-row">
                      <span>
                        {line.unitPricePaise !== null
                          ? tx("thermalQtyRate", {
                              qty: line.qty,
                              rate: formatPaiseAsInr(line.unitPricePaise),
                            })
                          : line.qty}
                      </span>
                      <strong className="num">
                        {formatPaiseAsInr(line.totalPaise)}
                      </strong>
                    </div>
                    {line.discountPaise > 0 && (
                      <div className="gst-thermal-item-sub">
                        {tx("thermalDisc", {
                          amount: formatPaiseAsInr(line.discountPaise),
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="gst-thermal-sep" />

              <div className="gst-thermal-totals">
                {vm.totalDiscountPaise > 0 && (
                  <div className="gst-thermal-row">
                    <span>{tx("totalDiscount")}</span>
                    <span className="num">
                      -{formatPaiseAsInr(vm.totalDiscountPaise)}
                    </span>
                  </div>
                )}
                <div className="gst-thermal-row">
                  <span>{tx("taxableValue")}</span>
                  <span className="num">
                    {formatPaiseAsInr(vm.totalTaxablePaise)}
                  </span>
                </div>
                {vm.totalCgstPaise > 0 && (
                  <div className="gst-thermal-row">
                    <span>CGST</span>
                    <span className="num">
                      {formatPaiseAsInr(vm.totalCgstPaise)}
                    </span>
                  </div>
                )}
                {vm.totalSgstPaise > 0 && (
                  <div className="gst-thermal-row">
                    <span>SGST</span>
                    <span className="num">
                      {formatPaiseAsInr(vm.totalSgstPaise)}
                    </span>
                  </div>
                )}
                {vm.totalIgstPaise > 0 && (
                  <div className="gst-thermal-row">
                    <span>IGST</span>
                    <span className="num">
                      {formatPaiseAsInr(vm.totalIgstPaise)}
                    </span>
                  </div>
                )}
                <div className="gst-thermal-row">
                  <span>{tx("roundOff")}</span>
                  <span className="num">{formatPaiseAsInr(vm.roundOffPaise)}</span>
                </div>
                <div className="gst-thermal-row grand">
                  <span>{tx("roundedPayable")}</span>
                  <span className="num">
                    {formatPaiseAsInr(vm.grandTotalPaise)}
                  </span>
                </div>
                {vm.paidPaise !== null && vm.duePaise !== null && (
                  <>
                    {vm.paymentMethodLabel && (
                      <div className="gst-thermal-row">
                        <span>{tx("paymentMethod")}</span>
                        <span>{vm.paymentMethodLabel}</span>
                      </div>
                    )}
                    <div className="gst-thermal-row">
                      <span>{tx(vm.paidLabelKey)}</span>
                      <span className="num">
                        {formatPaiseAsInr(vm.paidPaise)}
                      </span>
                    </div>
                    <div className="gst-thermal-row">
                      <strong>{tx("balanceDue")}</strong>
                      <strong className="num">
                        {formatPaiseAsInr(vm.duePaise)}
                      </strong>
                    </div>
                  </>
                )}
              </div>

              {safeSignature && (
                <div className="gst-thermal-sig">
                  <img
                    src={safeSignature}
                    alt={tx("signatureAlt")}
                    referrerPolicy="no-referrer"
                  />
                  <span>{tx("footerSignatory", { store: store.storeName })}</span>
                </div>
              )}

              <div className="gst-thermal-sep" />
              <p className="gst-thermal-thanks">
                {store.invoiceFooterNote?.trim() || tx("receiptThankYou")}
              </p>
            </div>
          ) : (
            <div className="gst-doc a4">
              <div className="gst-doc-head">
                <div className="gst-doc-brand">
                  {safeLogo && (
                    <img
                      src={safeLogo}
                      alt={store.storeName}
                      className="gst-doc-logo"
                      referrerPolicy="no-referrer"
                    />
                  )}
                  <div>
                    <span className="gst-doc-badge">{vm.badge}</span>
                    <h2>{store.storeName}</h2>
                    {store.ownerName && (
                      <div>
                        <strong>
                          {tx("proprietorPrefix", { name: store.ownerName })}
                        </strong>
                      </div>
                    )}
                    <div>
                      {store.address || tx("pharmacyAddress")}
                      {store.state ? `, ${store.state}` : ""}
                    </div>
                    <div>
                      {store.phone ? `${tx("phone", { phone: store.phone })} · ` : ""}
                      {store.gstin
                        ? `GSTIN: ${store.gstin}`
                        : tx("gstinNotConfigured")}
                    </div>
                  </div>
                </div>
                <div className="gst-doc-ref">
                  <div>
                    <strong>{tx("docNo")}</strong> {vm.docNo}
                  </div>
                  <div>
                    <strong>{tx("date")}</strong> {vm.docDate}
                  </div>
                  {vm.docTime && (
                    <div>
                      <strong>{tx("invoiceTime")}</strong> {vm.docTime}
                    </div>
                  )}
                  <div>
                    <strong>{tx("fy")}</strong> {vm.financialYear}
                  </div>
                  <div>
                    <strong>{tx("drugLicence")}</strong>{" "}
                    {store.drugLicenceNumbers?.length
                      ? store.drugLicenceNumbers.join(", ")
                      : tx("dlNotRecorded")}
                  </div>
                </div>
              </div>

              <div className="gst-doc-meta">
                <div>
                  <h4>{vm.partyLabel}</h4>
                  <p>
                    <strong>{vm.partyName}</strong>
                  </p>
                  {vm.partyPhone && (
                    <p>
                      {tx("customerPhone")} {vm.partyPhone}
                    </p>
                  )}
                  {vm.partyGstin && <p>GSTIN: {vm.partyGstin}</p>}
                </div>
                <div>
                  <h4>{tx("supplyType")}</h4>
                  <p>{vm.supplyLabel}</p>
                  {vm.rxInfo && (
                    <p>
                      <strong>{tx("compliance")}</strong> {vm.rxInfo}
                    </p>
                  )}
                </div>
              </div>

              <div className="gst-doc-table-wrap">
                <table className="gst-doc-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>{tx("colParticulars")}</th>
                      <th>{tx("colHsn")}</th>
                      <th>{tx("colBatchExp")}</th>
                      <th className="num">{tx("colQty")}</th>
                      <th className="num">{tx("colRate")}</th>
                      <th className="num">{tx("colDiscount")}</th>
                      <th className="num">{tx("colGst")}</th>
                      <th className="num">{tx("colTaxable")}</th>
                      <th className="num">CGST</th>
                      <th className="num">SGST</th>
                      <th className="num">IGST</th>
                      <th className="num">{tx("colTotal")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vm.lines.map((line, idx) => (
                      <tr key={line.key}>
                        <td>{idx + 1}</td>
                        <td>{line.name}</td>
                        <td>{line.hsn}</td>
                        <td>{line.batch}</td>
                        <td className="num">{line.qty}</td>
                        <td className="num">
                          {line.unitPricePaise !== null
                            ? formatPaiseAsInr(line.unitPricePaise)
                            : "—"}
                        </td>
                        <td className="num">
                          {line.discountPaise > 0
                            ? formatPaiseAsInr(line.discountPaise)
                            : "—"}
                        </td>
                        <td className="num">{line.rateLabel}</td>
                        <td className="num">
                          {formatPaiseAsInr(line.taxablePaise)}
                        </td>
                        <td className="num">
                          {formatPaiseAsInr(line.cgstPaise)}
                        </td>
                        <td className="num">
                          {formatPaiseAsInr(line.sgstPaise)}
                        </td>
                        <td className="num">
                          {formatPaiseAsInr(line.igstPaise)}
                        </td>
                        <td className="num">
                          {formatPaiseAsInr(line.totalPaise)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="gst-doc-totals">
                <table>
                  <tbody>
                    {vm.totalDiscountPaise > 0 && (
                      <tr>
                        <td>{tx("totalDiscount")}</td>
                        <td>-{formatPaiseAsInr(vm.totalDiscountPaise)}</td>
                      </tr>
                    )}
                    <tr>
                      <td>{tx("totalTaxable")}</td>
                      <td>{formatPaiseAsInr(vm.totalTaxablePaise)}</td>
                    </tr>
                    <tr>
                      <td>CGST</td>
                      <td>{formatPaiseAsInr(vm.totalCgstPaise)}</td>
                    </tr>
                    <tr>
                      <td>SGST</td>
                      <td>{formatPaiseAsInr(vm.totalSgstPaise)}</td>
                    </tr>
                    <tr>
                      <td>IGST</td>
                      <td>{formatPaiseAsInr(vm.totalIgstPaise)}</td>
                    </tr>
                    <tr>
                      <td>{tx("invoiceTotalExact")}</td>
                      <td>{formatPaiseAsInr(exactTotal)}</td>
                    </tr>
                    <tr>
                      <td>{tx("roundOff")}</td>
                      <td>{formatPaiseAsInr(vm.roundOffPaise)}</td>
                    </tr>
                    <tr className="grand">
                      <td>{tx("roundedPayable")}</td>
                      <td>{formatPaiseAsInr(vm.grandTotalPaise)}</td>
                    </tr>
                    {vm.paidPaise !== null && vm.duePaise !== null && (
                      <>
                        {vm.paymentMethodLabel && (
                          <tr>
                            <td>{tx("paymentMethod")}</td>
                            <td>{vm.paymentMethodLabel}</td>
                          </tr>
                        )}
                        <tr>
                          <td>{tx(vm.paidLabelKey)}</td>
                          <td>{formatPaiseAsInr(vm.paidPaise)}</td>
                        </tr>
                        <tr className={vm.duePaise > 0 ? "due-row" : ""}>
                          <td>
                            <strong>{tx("balanceDue")}</strong>
                          </td>
                          <td>{formatPaiseAsInr(vm.duePaise)}</td>
                        </tr>
                      </>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="gst-doc-warn">{tx("immutableWarn")}</div>

              <div className="gst-doc-footer">
                <span>
                  {store.invoiceFooterNote?.trim() || tx("footerJurisdiction")}
                </span>
                <span className="gst-doc-signatory">
                  {safeSignature && (
                    <img
                      src={safeSignature}
                      alt={tx("signatureAlt")}
                      className="gst-doc-sig"
                      referrerPolicy="no-referrer"
                    />
                  )}
                  <span>{tx("footerSignatory", { store: store.storeName })}</span>
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
