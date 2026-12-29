import { Download, Printer, X } from "lucide-react";
import type { PurchaseRecord, SaleRecord } from "../types/domain";
import type { GstNoteRecord } from "../types/complianceTypes";
import {
  formatGstRatePercent,
  formatPaiseAsInr,
  getIndianFinancialYear,
} from "../utils/gst";
import { formatIstDateKey } from "../utils/format";
import type { AppLang } from "../utils/i18n";
import { GST_INVOICE_DICT } from "../utils/i18nCore";
import { translateDict, useModuleT } from "../utils/useAppLang";
import { useAccessibleDialog } from "./useAccessibleDialog";
import "./GstInvoiceModal.css";

export interface GstStoreHeaderInfo {
  storeName: string;
  gstin?: string;
  drugLicenceNumbers?: string[];
  state?: string;
  address?: string;
  phone?: string;
}

export type GstDocumentPayload =
  | { kind: "sale"; record: SaleRecord }
  | { kind: "purchase"; record: PurchaseRecord }
  | { kind: "note"; record: GstNoteRecord };

interface GstInvoiceModalProps {
  document: GstDocumentPayload;
  store: GstStoreHeaderInfo;
  onClose: () => void;
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildDownloadHtml(
  doc: GstDocumentPayload,
  store: GstStoreHeaderInfo,
  lang: AppLang,
): string {
  const tr = (k: keyof typeof GST_INVOICE_DICT, v?: Record<string, string | number>) =>
    translateDict(GST_INVOICE_DICT, k, lang, v);

  const licenceLine = store.drugLicenceNumbers?.length
    ? tr("dlPrefix", { value: store.drugLicenceNumbers.map(escapeHtml).join(", ") })
    : tr("dlPrefix", { value: tr("dlNotConfigured") });
  const gstinLine = store.gstin
    ? `GSTIN: ${escapeHtml(store.gstin)}`
    : tr("gstinUnregistered");

  let docTitle: string;
  let docNo: string;
  let docDate: string;
  let fy: string;
  let partyLabel: string;
  let partyName: string;
  let partyGstin: string;
  let supplyLabel: string;
  let rxNote = "";
  let rowsHtml: string;
  let taxableTotal = 0;
  let cgstTotal = 0;
  let sgstTotal = 0;
  let igstTotal = 0;
  let roundOff: number;
  let grandTotal: number;

  if (doc.kind === "sale") {
    const s = doc.record;
    docTitle = tr("badgeSaleHtml");
    docNo = s.invoiceNumber;
    docDate = formatIstDateKey(s.saleDate);
    fy = s.financialYear || getIndianFinancialYear(s.saleDate);
    partyLabel = tr("billedToHtml");
    partyName = s.customerName;
    partyGstin = s.customerGstin || "";
    supplyLabel = s.supplyType === "inter_state" ? tr("interState") : tr("intraState");
    if (s.prescriptionReference) {
      rxNote = tr("rxRef", { ref: s.prescriptionReference });
    }
    rowsHtml = s.items
      .map((item, idx) => {
        const taxable = item.taxableValuePaise ?? Math.max(0, item.quantity * item.unitPricePaise - item.discountPaise);
        const cgst = item.cgstPaise ?? (s.supplyType === "inter_state" ? 0 : Math.floor(item.taxPaise / 2));
        const sgst = item.sgstPaise ?? (s.supplyType === "inter_state" ? 0 : item.taxPaise - cgst);
        const igst = item.igstPaise ?? (s.supplyType === "inter_state" ? item.taxPaise : 0);
        taxableTotal += taxable;
        cgstTotal += cgst;
        sgstTotal += sgst;
        igstTotal += igst;
        return `<tr>
          <td>${idx + 1}</td>
          <td>${escapeHtml(item.medicineName)}${item.schedule && item.schedule !== "OTC" ? ` [Sch. ${escapeHtml(item.schedule)}]` : ""}</td>
          <td>${escapeHtml(item.hsnCode || "—")}</td>
          <td>${escapeHtml(item.batchNumber)} (${String(item.expiryMonth).padStart(2, "0")}/${item.expiryYear})</td>
          <td class="num">${item.quantity}</td>
          <td class="num">${escapeHtml(formatGstRatePercent(item.gstRateBps))}</td>
          <td class="num">${escapeHtml(formatPaiseAsInr(taxable))}</td>
          <td class="num">${escapeHtml(formatPaiseAsInr(cgst))}</td>
          <td class="num">${escapeHtml(formatPaiseAsInr(sgst))}</td>
          <td class="num">${escapeHtml(formatPaiseAsInr(igst))}</td>
          <td class="num">${escapeHtml(formatPaiseAsInr(item.lineTotalPaise))}</td>
        </tr>`;
      })
      .join("");
    const settledTotal = s.paidPaise + s.duePaise;
    roundOff = settledTotal !== s.totalPaise ? settledTotal - s.totalPaise : 0;
    grandTotal = s.totalPaise + roundOff;
  } else if (doc.kind === "purchase") {
    const p = doc.record;
    docTitle = tr("badgePurchase");
    docNo = p.invoiceNumber;
    docDate = formatIstDateKey(p.purchaseDate);
    fy = p.financialYear || getIndianFinancialYear(p.purchaseDate);
    partyLabel = tr("supplier");
    partyName = p.supplierName;
    partyGstin = p.supplierGstin || "";
    supplyLabel = p.supplyType === "inter_state" ? tr("interState") : tr("intraState");
    rowsHtml = p.items
      .map((item, idx) => {
        const taxable = item.taxableValuePaise ?? Math.max(0, item.quantity * item.purchasePricePaise - item.discountPaise);
        const cgst = item.cgstPaise ?? (p.supplyType === "inter_state" ? 0 : Math.floor(item.taxPaise / 2));
        const sgst = item.sgstPaise ?? (p.supplyType === "inter_state" ? 0 : item.taxPaise - cgst);
        const igst = item.igstPaise ?? (p.supplyType === "inter_state" ? item.taxPaise : 0);
        taxableTotal += taxable;
        cgstTotal += cgst;
        sgstTotal += sgst;
        igstTotal += igst;
        return `<tr>
          <td>${idx + 1}</td>
          <td>${escapeHtml(item.medicineName)}</td>
          <td>${escapeHtml(item.hsnCode || "—")}</td>
          <td>${escapeHtml(item.batchNumber)} (${String(item.expiryMonth).padStart(2, "0")}/${item.expiryYear})</td>
          <td class="num">${item.quantity}</td>
          <td class="num">${escapeHtml(formatGstRatePercent(item.gstRateBps))}</td>
          <td class="num">${escapeHtml(formatPaiseAsInr(taxable))}</td>
          <td class="num">${escapeHtml(formatPaiseAsInr(cgst))}</td>
          <td class="num">${escapeHtml(formatPaiseAsInr(sgst))}</td>
          <td class="num">${escapeHtml(formatPaiseAsInr(igst))}</td>
          <td class="num">${escapeHtml(formatPaiseAsInr(item.lineTotalPaise))}</td>
        </tr>`;
      })
      .join("");
    const settledTotal = p.paidPaise + p.duePaise;
    roundOff = settledTotal !== p.totalPaise ? settledTotal - p.totalPaise : 0;
    grandTotal = p.totalPaise + roundOff;
  } else {
    const n = doc.record;
    docTitle = n.noteType === "credit_note" ? tr("badgeCreditNote") : tr("badgeDebitNote");
    docNo = n.noteNumber;
    docDate = n.noteDate;
    fy = n.financialYear;
    partyLabel = n.partyType === "customer" ? tr("customer") : tr("supplier");
    partyName = n.partyName;
    partyGstin = n.partyGstin || "";
    supplyLabel = n.supplyType === "inter_state" ? tr("interState") : tr("intraState");
    taxableTotal = n.taxableValuePaise;
    cgstTotal = n.cgstPaise;
    sgstTotal = n.sgstPaise;
    igstTotal = n.igstPaise;
    roundOff = n.roundOffPaise;
    grandTotal = n.totalPaise;
    rowsHtml = `<tr>
      <td>1</td>
      <td>${escapeHtml(n.reason)} (${escapeHtml(tr("originalInv", { num: n.referenceInvoiceNumber }))})</td>
      <td>—</td>
      <td>—</td>
      <td class="num">1</td>
      <td class="num">—</td>
      <td class="num">${escapeHtml(formatPaiseAsInr(n.taxableValuePaise))}</td>
      <td class="num">${escapeHtml(formatPaiseAsInr(n.cgstPaise))}</td>
      <td class="num">${escapeHtml(formatPaiseAsInr(n.sgstPaise))}</td>
      <td class="num">${escapeHtml(formatPaiseAsInr(n.igstPaise))}</td>
      <td class="num">${escapeHtml(formatPaiseAsInr(n.taxableValuePaise + n.totalTaxPaise))}</td>
    </tr>`;
  }

  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>${escapeHtml(docNo)}</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;padding:24px;color:#172b3a;font-size:12px}
h1{margin:0 0 4px;font-size:20px}table{width:100%;border-collapse:collapse;margin-top:14px}
th,td{border:1px solid #cbd5e1;padding:6px;text-align:left}th{background:#f1f5f9}.num{text-align:right}
.totals{width:320px;margin-left:auto;margin-top:14px}</style></head><body>
<div><strong>${escapeHtml(docTitle)}</strong></div>
<h1>${escapeHtml(store.storeName)}</h1>
<div>${escapeHtml(store.address || "")} ${escapeHtml(store.state || "")} · ${escapeHtml(gstinLine)} · ${licenceLine}</div>
<hr/>
<div><b>${escapeHtml(tr("docNo"))}</b> ${escapeHtml(docNo)} | <b>${escapeHtml(tr("date"))}</b> ${escapeHtml(docDate)} | <b>${escapeHtml(tr("fyShort"))}</b> ${escapeHtml(fy)} | <b>${escapeHtml(tr("supplyLabel"))}</b> ${escapeHtml(supplyLabel)}</div>
<div><b>${escapeHtml(partyLabel)}:</b> ${escapeHtml(partyName)} ${partyGstin ? `| <b>GSTIN:</b> ${escapeHtml(partyGstin)}` : ""}</div>
${rxNote ? `<div><b>${escapeHtml(tr("compliance"))}</b> ${escapeHtml(rxNote)}</div>` : ""}
<table><thead><tr><th>#</th><th>${escapeHtml(tr("colItem"))}</th><th>${escapeHtml(tr("colHsn"))}</th><th>${escapeHtml(tr("colBatchExp"))}</th><th class="num">${escapeHtml(tr("colQty"))}</th><th class="num">${escapeHtml(tr("colGst"))} %</th><th class="num">${escapeHtml(tr("colTaxable"))}</th><th class="num">CGST</th><th class="num">SGST</th><th class="num">IGST</th><th class="num">${escapeHtml(tr("colTotal"))}</th></tr></thead><tbody>${rowsHtml}</tbody></table>
<table class="totals">
<tr><td>${escapeHtml(tr("taxableValue"))}</td><td class="num">${escapeHtml(formatPaiseAsInr(taxableTotal))}</td></tr>
<tr><td>CGST</td><td class="num">${escapeHtml(formatPaiseAsInr(cgstTotal))}</td></tr>
<tr><td>SGST</td><td class="num">${escapeHtml(formatPaiseAsInr(sgstTotal))}</td></tr>
<tr><td>IGST</td><td class="num">${escapeHtml(formatPaiseAsInr(igstTotal))}</td></tr>
<tr><td><b>${escapeHtml(tr("invoiceTotalExact"))}</b></td><td class="num"><b>${escapeHtml(formatPaiseAsInr(taxableTotal + cgstTotal + sgstTotal + igstTotal))}</b></td></tr>
<tr><td>${escapeHtml(tr("roundOff"))}</td><td class="num">${escapeHtml(formatPaiseAsInr(roundOff))}</td></tr>
<tr><td><b>${escapeHtml(tr("roundedPayable"))}</b></td><td class="num"><b>${escapeHtml(formatPaiseAsInr(grandTotal))}</b></td></tr>
</table>
<p style="margin-top:12px;color:#475569;font-size:11px">${escapeHtml(tr("htmlNote"))}</p>
</body></html>`;
}

export default function GstInvoiceModal({
  document: doc,
  store,
  onClose,
}: GstInvoiceModalProps) {
  const { lang, tx } = useModuleT(GST_INVOICE_DICT);

  function handleDownload() {
    const html = buildDownloadHtml(doc, store, lang);
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = window.document.createElement("a");
    const filename =
      doc.kind === "note"
        ? doc.record.noteNumber
        : doc.record.invoiceNumber;
    link.href = url;
    link.download = `${filename.replace(/[^A-Za-z0-9_-]/g, "_")}.html`;
    window.document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  let badge: string;
  let docNo: string;
  let docDate: string;
  let financialYear: string;
  let partyLabel: string;
  let partyName: string;
  let partyGstin: string;
  let supplyLabel: string;
  let rxInfo = "";
  let roundOffPaise: number;
  let grandTotalPaise: number;

  let lines: Array<{
    key: string;
    name: string;
    hsn: string;
    batch: string;
    qty: number;
    rateLabel: string;
    taxablePaise: number;
    cgstPaise: number;
    sgstPaise: number;
    igstPaise: number;
    totalPaise: number;
  }>;

  if (doc.kind === "sale") {
    const s = doc.record;
    badge = tx("badgeSale");
    docNo = s.invoiceNumber;
    docDate = formatIstDateKey(s.saleDate);
    financialYear = s.financialYear || getIndianFinancialYear(s.saleDate);
    partyLabel = tx("billedTo");
    partyName = s.customerName;
    partyGstin = s.customerGstin || "";
    supplyLabel =
      s.supplyType === "inter_state"
        ? tx("interState")
        : tx("intraState");
    if (s.prescriptionReference) {
      rxInfo = tx("rxRef", { ref: s.prescriptionReference });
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
        name: `${item.medicineName}${item.schedule && item.schedule !== "OTC" ? ` [Sch. ${item.schedule}]` : ""}`,
        hsn: item.hsnCode || "—",
        batch: `${item.batchNumber} (${String(item.expiryMonth).padStart(2, "0")}/${item.expiryYear})`,
        qty: item.quantity,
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
  } else if (doc.kind === "purchase") {
    const p = doc.record;
    badge = tx("badgePurchase");
    docNo = p.invoiceNumber;
    docDate = formatIstDateKey(p.purchaseDate);
    financialYear = p.financialYear || getIndianFinancialYear(p.purchaseDate);
    partyLabel = tx("supplier");
    partyName = p.supplierName;
    partyGstin = p.supplierGstin || "";
    supplyLabel =
      p.supplyType === "inter_state"
        ? tx("interState")
        : tx("intraState");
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
  } else {
    const n = doc.record;
    badge = n.noteType === "credit_note" ? tx("badgeCreditNote") : tx("badgeDebitNote");
    docNo = n.noteNumber;
    docDate = n.noteDate;
    financialYear = n.financialYear;
    partyLabel = n.partyType === "customer" ? tx("customer") : tx("supplier");
    partyName = n.partyName;
    partyGstin = n.partyGstin || "";
    supplyLabel =
      n.supplyType === "inter_state"
        ? tx("interState")
        : tx("intraState");
    lines = [
      {
        key: n.id,
        name: `${n.reason} (${tx("originalInv", { num: n.referenceInvoiceNumber })})`,
        hsn: "—",
        batch: "—",
        qty: 1,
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

  const totalTaxable = lines.reduce((sum, l) => sum + l.taxablePaise, 0);
  const totalCgst = lines.reduce((sum, l) => sum + l.cgstPaise, 0);
  const totalSgst = lines.reduce((sum, l) => sum + l.sgstPaise, 0);
  const totalIgst = lines.reduce((sum, l) => sum + l.igstPaise, 0);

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
      aria-label={badge}
    >
      <div className="gst-modal">
        <div className="gst-modal-bar">
          <strong>{badge} · {docNo}</strong>
          <div className="gst-modal-actions">
            <button type="button" className="rl-button rl-button-secondary" onClick={handleDownload}>
              <Download size={15} />
              {tx("downloadHtml")}
            </button>
            <button
              type="button"
              className="rl-button rl-button-primary"
              onClick={() => window.print()}
            >
              <Printer size={15} />
              {tx("print")}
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

        <div className="gst-modal-body">
          <div className="gst-doc">
            <div className="gst-doc-head">
              <div>
                <span className="gst-doc-badge">{badge}</span>
                <h2>{store.storeName}</h2>
                <div>{store.address || tx("pharmacyAddress")}{store.state ? `, ${store.state}` : ""}</div>
                <div>{store.phone ? `${tx("phone", { phone: store.phone })} · ` : ""}{store.gstin ? `GSTIN: ${store.gstin}` : tx("gstinNotConfigured")}</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div><strong>{tx("docNo")}</strong> {docNo}</div>
                <div><strong>{tx("date")}</strong> {docDate}</div>
                <div><strong>{tx("fy")}</strong> {financialYear}</div>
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
                <h4>{partyLabel}</h4>
                <p><strong>{partyName}</strong></p>
                {partyGstin && <p>GSTIN: {partyGstin}</p>}
              </div>
              <div>
                <h4>{tx("supplyType")}</h4>
                <p>{supplyLabel}</p>
                {rxInfo && <p><strong>{tx("compliance")}</strong> {rxInfo}</p>}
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
                    <th className="num">{tx("colGst")}</th>
                    <th className="num">{tx("colTaxable")}</th>
                    <th className="num">CGST</th>
                    <th className="num">SGST</th>
                    <th className="num">IGST</th>
                    <th className="num">{tx("colTotal")}</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line, idx) => (
                    <tr key={line.key}>
                      <td>{idx + 1}</td>
                      <td>{line.name}</td>
                      <td>{line.hsn}</td>
                      <td>{line.batch}</td>
                      <td className="num">{line.qty}</td>
                      <td className="num">{line.rateLabel}</td>
                      <td className="num">{formatPaiseAsInr(line.taxablePaise)}</td>
                      <td className="num">{formatPaiseAsInr(line.cgstPaise)}</td>
                      <td className="num">{formatPaiseAsInr(line.sgstPaise)}</td>
                      <td className="num">{formatPaiseAsInr(line.igstPaise)}</td>
                      <td className="num">{formatPaiseAsInr(line.totalPaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="gst-doc-totals">
              <table>
                <tbody>
                  <tr>
                    <td>{tx("totalTaxable")}</td>
                    <td>{formatPaiseAsInr(totalTaxable)}</td>
                  </tr>
                  <tr>
                    <td>CGST</td>
                    <td>{formatPaiseAsInr(totalCgst)}</td>
                  </tr>
                  <tr>
                    <td>SGST</td>
                    <td>{formatPaiseAsInr(totalSgst)}</td>
                  </tr>
                  <tr>
                    <td>IGST</td>
                    <td>{formatPaiseAsInr(totalIgst)}</td>
                  </tr>
                  <tr>
                    <td>{tx("invoiceTotalExact")}</td>
                    <td>{formatPaiseAsInr(totalTaxable + totalCgst + totalSgst + totalIgst)}</td>
                  </tr>
                  <tr>
                    <td>{tx("roundOff")}</td>
                    <td>{formatPaiseAsInr(roundOffPaise)}</td>
                  </tr>
                  <tr className="grand">
                    <td>{tx("roundedPayable")}</td>
                    <td>{formatPaiseAsInr(grandTotalPaise)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="gst-doc-warn">
              {tx("immutableWarn")}
            </div>

            <div className="gst-doc-footer">
              <span>{tx("footerJurisdiction")}</span>
              <span>{tx("footerSignatory", { store: store.storeName })}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
