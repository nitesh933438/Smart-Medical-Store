import { Download, Printer, X } from "lucide-react";
import type { PurchaseRecord, SaleRecord } from "../types/domain";
import type { GstNoteRecord } from "../types/complianceTypes";
import {
  formatGstRatePercent,
  formatPaiseAsInr,
  getIndianFinancialYear,
} from "../utils/gst";
import { formatLocalDateKey } from "../utils/format";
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
): string {
  const licenceLine = store.drugLicenceNumbers?.length
    ? `DL No.: ${store.drugLicenceNumbers.map(escapeHtml).join(", ")}`
    : "DL No.: Not configured";
  const gstinLine = store.gstin ? `GSTIN: ${escapeHtml(store.gstin)}` : "GSTIN: Unregistered / Not set";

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
    docTitle = "GST TAX INVOICE (SALE)";
    docNo = s.invoiceNumber;
    docDate = formatLocalDateKey(s.saleDate);
    fy = s.financialYear || getIndianFinancialYear(s.saleDate);
    partyLabel = "Billed To (Customer)";
    partyName = s.customerName;
    partyGstin = s.customerGstin || "";
    supplyLabel = s.supplyType === "inter_state" ? "Inter-State (IGST)" : "Intra-State (CGST + SGST)";
    if (s.prescriptionReference) {
      rxNote = `Prescription Ref: ${s.prescriptionReference}`;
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
    roundOff = s.roundOffPaise ?? 0;
    grandTotal = s.totalPaise + roundOff;
  } else if (doc.kind === "purchase") {
    const p = doc.record;
    docTitle = "GST PURCHASE INVOICE";
    docNo = p.invoiceNumber;
    docDate = formatLocalDateKey(p.purchaseDate);
    fy = p.financialYear || getIndianFinancialYear(p.purchaseDate);
    partyLabel = "Supplier";
    partyName = p.supplierName;
    partyGstin = p.supplierGstin || "";
    supplyLabel = p.supplyType === "inter_state" ? "Inter-State (IGST)" : "Intra-State (CGST + SGST)";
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
    roundOff = p.roundOffPaise ?? 0;
    grandTotal = p.totalPaise + roundOff;
  } else {
    const n = doc.record;
    docTitle = n.noteType === "credit_note" ? "GST CREDIT NOTE" : "GST DEBIT NOTE";
    docNo = n.noteNumber;
    docDate = n.noteDate;
    fy = n.financialYear;
    partyLabel = n.partyType === "customer" ? "Customer" : "Supplier";
    partyName = n.partyName;
    partyGstin = n.partyGstin || "";
    supplyLabel = n.supplyType === "inter_state" ? "Inter-State (IGST)" : "Intra-State (CGST + SGST)";
    taxableTotal = n.taxableValuePaise;
    cgstTotal = n.cgstPaise;
    sgstTotal = n.sgstPaise;
    igstTotal = n.igstPaise;
    roundOff = n.roundOffPaise;
    grandTotal = n.totalPaise;
    rowsHtml = `<tr>
      <td>1</td>
      <td>${escapeHtml(n.reason)} (Ref Inv: ${escapeHtml(n.referenceInvoiceNumber)})</td>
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

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(docNo)}</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;padding:24px;color:#172b3a;font-size:12px}
h1{margin:0 0 4px;font-size:20px}table{width:100%;border-collapse:collapse;margin-top:14px}
th,td{border:1px solid #cbd5e1;padding:6px;text-align:left}th{background:#f1f5f9}.num{text-align:right}
.totals{width:320px;margin-left:auto;margin-top:14px}</style></head><body>
<div><strong>${escapeHtml(docTitle)}</strong></div>
<h1>${escapeHtml(store.storeName)}</h1>
<div>${escapeHtml(store.address || "")} ${escapeHtml(store.state || "")} · ${escapeHtml(gstinLine)} · ${licenceLine}</div>
<hr/>
<div><b>Document No.:</b> ${escapeHtml(docNo)} | <b>Date:</b> ${escapeHtml(docDate)} | <b>FY:</b> ${escapeHtml(fy)} | <b>Supply:</b> ${escapeHtml(supplyLabel)}</div>
<div><b>${escapeHtml(partyLabel)}:</b> ${escapeHtml(partyName)} ${partyGstin ? `| <b>GSTIN:</b> ${escapeHtml(partyGstin)}` : ""}</div>
${rxNote ? `<div><b>Compliance:</b> ${escapeHtml(rxNote)}</div>` : ""}
<table><thead><tr><th>#</th><th>Item</th><th>HSN</th><th>Batch/Exp</th><th class="num">Qty</th><th class="num">GST %</th><th class="num">Taxable</th><th class="num">CGST</th><th class="num">SGST</th><th class="num">IGST</th><th class="num">Total</th></tr></thead><tbody>${rowsHtml}</tbody></table>
<table class="totals">
<tr><td>Taxable Value</td><td class="num">${escapeHtml(formatPaiseAsInr(taxableTotal))}</td></tr>
<tr><td>CGST</td><td class="num">${escapeHtml(formatPaiseAsInr(cgstTotal))}</td></tr>
<tr><td>SGST</td><td class="num">${escapeHtml(formatPaiseAsInr(sgstTotal))}</td></tr>
<tr><td>IGST</td><td class="num">${escapeHtml(formatPaiseAsInr(igstTotal))}</td></tr>
<tr><td><b>Invoice Total (Exact)</b></td><td class="num"><b>${escapeHtml(formatPaiseAsInr(taxableTotal + cgstTotal + sgstTotal + igstTotal))}</b></td></tr>
<tr><td>Round Off (Sec. 170)</td><td class="num">${escapeHtml(formatPaiseAsInr(roundOff))}</td></tr>
<tr><td><b>Rounded Payable</b></td><td class="num"><b>${escapeHtml(formatPaiseAsInr(grandTotal))}</b></td></tr>
</table>
<p style="margin-top:12px;color:#475569;font-size:11px">Note: Internal pharmacy invoice record only — not an automated GSTN e-Invoice / GSTR filing. Verify applicable GST rate, HSN code, and statutory disclosures with a qualified tax practitioner.</p>
</body></html>`;
}

export default function GstInvoiceModal({
  document: doc,
  store,
  onClose,
}: GstInvoiceModalProps) {
  function handleDownload() {
    const html = buildDownloadHtml(doc, store);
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
    badge = "GST TAX INVOICE — SALE";
    docNo = s.invoiceNumber;
    docDate = formatLocalDateKey(s.saleDate);
    financialYear = s.financialYear || getIndianFinancialYear(s.saleDate);
    partyLabel = "Billed To";
    partyName = s.customerName;
    partyGstin = s.customerGstin || "";
    supplyLabel =
      s.supplyType === "inter_state"
        ? "Inter-State (IGST)"
        : "Intra-State (CGST + SGST)";
    if (s.prescriptionReference) {
      rxInfo = `Rx Ref: ${s.prescriptionReference}`;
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
    roundOffPaise = s.roundOffPaise ?? 0;
    grandTotalPaise = s.totalPaise + roundOffPaise;
  } else if (doc.kind === "purchase") {
    const p = doc.record;
    badge = "GST PURCHASE INVOICE";
    docNo = p.invoiceNumber;
    docDate = formatLocalDateKey(p.purchaseDate);
    financialYear = p.financialYear || getIndianFinancialYear(p.purchaseDate);
    partyLabel = "Supplier";
    partyName = p.supplierName;
    partyGstin = p.supplierGstin || "";
    supplyLabel =
      p.supplyType === "inter_state"
        ? "Inter-State (IGST)"
        : "Intra-State (CGST + SGST)";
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
    roundOffPaise = p.roundOffPaise ?? 0;
    grandTotalPaise = p.totalPaise + roundOffPaise;
  } else {
    const n = doc.record;
    badge = n.noteType === "credit_note" ? "GST CREDIT NOTE" : "GST DEBIT NOTE";
    docNo = n.noteNumber;
    docDate = n.noteDate;
    financialYear = n.financialYear;
    partyLabel = n.partyType === "customer" ? "Customer" : "Supplier";
    partyName = n.partyName;
    partyGstin = n.partyGstin || "";
    supplyLabel =
      n.supplyType === "inter_state"
        ? "Inter-State (IGST)"
        : "Intra-State (CGST + SGST)";
    lines = [
      {
        key: n.id,
        name: `${n.reason} (Original Inv: ${n.referenceInvoiceNumber})`,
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
              Download HTML
            </button>
            <button
              type="button"
              className="rl-button rl-button-primary"
              onClick={() => window.print()}
            >
              <Printer size={15} />
              Print
            </button>
            <button
              type="button"
              className="rl-button rl-button-secondary"
              aria-label="Close invoice preview"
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
                <div>{store.address || "Pharmacy Address"}{store.state ? `, ${store.state}` : ""}</div>
                <div>{store.phone ? `Phone: ${store.phone} · ` : ""}{store.gstin ? `GSTIN: ${store.gstin}` : "GSTIN: Not configured"}</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div><strong>Document No.:</strong> {docNo}</div>
                <div><strong>Date:</strong> {docDate}</div>
                <div><strong>Financial Year:</strong> {financialYear}</div>
                <div>
                  <strong>Drug Licence:</strong>{" "}
                  {store.drugLicenceNumbers?.length
                    ? store.drugLicenceNumbers.join(", ")
                    : "Not recorded"}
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
                <h4>Tax Supply Type</h4>
                <p>{supplyLabel}</p>
                {rxInfo && <p><strong>Compliance:</strong> {rxInfo}</p>}
              </div>
            </div>

            <div className="gst-doc-table-wrap">
              <table className="gst-doc-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Particulars</th>
                    <th>HSN</th>
                    <th>Batch / Exp</th>
                    <th className="num">Qty</th>
                    <th className="num">GST</th>
                    <th className="num">Taxable</th>
                    <th className="num">CGST</th>
                    <th className="num">SGST</th>
                    <th className="num">IGST</th>
                    <th className="num">Total</th>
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
                    <td>Total Taxable Value</td>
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
                    <td>Invoice Total (Exact)</td>
                    <td>{formatPaiseAsInr(totalTaxable + totalCgst + totalSgst + totalIgst)}</td>
                  </tr>
                  <tr>
                    <td>Round Off (CGST Sec. 170)</td>
                    <td>{formatPaiseAsInr(roundOffPaise)}</td>
                  </tr>
                  <tr className="grand">
                    <td>Rounded Payable</td>
                    <td>{formatPaiseAsInr(grandTotalPaise)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="gst-doc-warn">
              Immutable financial document record. Corrections require issuing a linked Credit Note or Debit Note — historical invoices are never edited directly. This printout is not an automated GSTN e-Invoice or GSTR filing.
            </div>

            <div className="gst-doc-footer">
              <span>Subject to local jurisdiction · Verify applicable GST rate &amp; HSN before filing returns.</span>
              <span>For {store.storeName} · Authorised Signatory</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
