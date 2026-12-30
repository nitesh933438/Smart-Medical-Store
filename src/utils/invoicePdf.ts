import { jsPDF } from "jspdf";
import { formatPaiseAsInr } from "./gst";
import { sanitizeImageDataUrl } from "./storeBranding";

export interface PdfInvoiceLine {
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

export interface PdfStoreInfo {
  storeName: string;
  ownerName?: string;
  address?: string;
  state?: string;
  phone?: string;
  gstin?: string;
  drugLicenceText: string;
  logoUrl?: string;
  signatureUrl?: string;
  invoiceFooterNote?: string;
}

export interface PdfInvoicePayload {
  layout: "a4" | "thermal";
  badge: string;
  docNo: string;
  docDate: string;
  docTime?: string;
  financialYear: string;
  partyLabel: string;
  partyName: string;
  partyPhone?: string;
  partyGstin?: string;
  supplyLabel: string;
  rxInfo?: string;
  lines: PdfInvoiceLine[];
  totalDiscountPaise: number;
  totalTaxablePaise: number;
  totalCgstPaise: number;
  totalSgstPaise: number;
  totalIgstPaise: number;
  roundOffPaise: number;
  grandTotalPaise: number;
  paymentMethodLabel?: string;
  paidLabel: string;
  paidPaise: number | null;
  duePaise: number | null;
  labels: {
    docNo: string;
    date: string;
    time: string;
    fy: string;
    phone: string;
    proprietor: string;
    supplyType: string;
    compliance: string;
    colItem: string;
    colHsn: string;
    colBatch: string;
    colQty: string;
    colRate: string;
    colDisc: string;
    colGst: string;
    colTaxable: string;
    colTotal: string;
    totalDiscount: string;
    totalTaxable: string;
    invoiceExact: string;
    roundOff: string;
    roundedPayable: string;
    paymentMethod: string;
    balanceDue: string;
    thankYou: string;
    jurisdiction: string;
    signatory: string;
    itemsCount: string;
    qtyRate: string;
    discPrefix: string;
  };
  store: PdfStoreInfo;
}

const FONT_STACK =
  '"Plus Jakarta Sans", "Inter", "Noto Sans Devanagari", system-ui, -apple-system, sans-serif';

async function loadImage(url?: string): Promise<HTMLImageElement | null> {
  const safe = sanitizeImageDataUrl(url);
  if (!safe) return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = safe;
  });
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const out: string[] = [];
  let line = words[0];
  for (let i = 1; i < words.length; i += 1) {
    const test = `${line} ${words[i]}`;
    if (ctx.measureText(test).width <= maxWidth) {
      line = test;
    } else {
      out.push(line);
      line = words[i];
    }
  }
  out.push(line);
  return out;
}

function drawFitImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  maxW: number,
  maxH: number,
  align: "left" | "center" | "right" = "left",
): { drawW: number; drawH: number } {
  const scale = Math.min(maxW / Math.max(1, img.width), maxH / Math.max(1, img.height), 1);
  const drawW = img.width * scale;
  const drawH = img.height * scale;
  let drawX = x;
  if (align === "center") drawX = x + (maxW - drawW) / 2;
  if (align === "right") drawX = x + maxW - drawW;
  ctx.drawImage(img, drawX, y, drawW, drawH);
  return { drawW, drawH };
}

function drawDashedLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y: number,
  x2: number,
  color = "#64748b",
) {
  ctx.save();
  ctx.setLineDash([4, 3]);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.restore();
}

export async function generateThermalPdf(
  payload: PdfInvoicePayload,
): Promise<jsPDF> {
  const [logoImg, sigImg] = await Promise.all([
    loadImage(payload.store.logoUrl),
    loadImage(payload.store.signatureUrl),
  ]);

  const width = 320; // crisp 80mm layout @ ~102dpi logical × 3 scale = ~306dpi
  const pad = 16;
  const innerW = width - pad * 2;
  const scale = 3;

  // Measure pass
  const measureCanvas = document.createElement("canvas");
  measureCanvas.width = width;
  measureCanvas.height = 100;
  const mctx = measureCanvas.getContext("2d");
  if (!mctx) throw new Error("Canvas unavailable.");

  mctx.font = `700 12px ${FONT_STACK}`;
  const itemHeights = payload.lines.map((line) => {
    const nameLines = wrapLines(mctx, line.name, innerW);
    return nameLines.length * 14 + 30 + (line.discountPaise > 0 ? 12 : 0);
  });

  const footerText = payload.store.invoiceFooterNote || payload.labels.thankYou;
  mctx.font = `400 10.5px ${FONT_STACK}`;
  const footerLines = wrapLines(mctx, footerText, innerW);

  const addressLine = [payload.store.address, payload.store.state]
    .filter(Boolean)
    .join(", ");
  const addressLines = addressLine ? wrapLines(mctx, addressLine, innerW) : [];

  const totalItemsH = itemHeights.reduce((s, h) => s + h, 0);
  let totalH = 26;
  if (logoImg) totalH += 46;
  totalH += 22; // store name
  if (payload.store.ownerName) totalH += 14;
  totalH += addressLines.length * 13;
  if (payload.store.phone) totalH += 14;
  totalH += 14; // gstin
  totalH += 14; // dl
  totalH += 26; // badge
  totalH += 14; // sep
  totalH += 56; // doc meta
  if (payload.partyGstin) totalH += 14;
  if (payload.rxInfo) totalH += 14;
  totalH += 14; // sep
  totalH += 18; // items head
  totalH += totalItemsH + 8;
  totalH += 14; // sep
  totalH += 145; // totals + payment
  if (sigImg) totalH += 52;
  totalH += 28; // signatory + sep
  totalH += footerLines.length * 13 + 24;

  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = Math.ceil(totalH) * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable.");

  ctx.scale(scale, scale);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, totalH);

  let y = 16;
  ctx.textBaseline = "top";

  if (logoImg) {
    drawFitImage(ctx, logoImg, pad, y, innerW, 40, "center");
    y += 46;
  }

  ctx.fillStyle = "#0f172a";
  ctx.textAlign = "center";
  ctx.font = `800 16px ${FONT_STACK}`;
  ctx.fillText(payload.store.storeName, width / 2, y);
  y += 22;

  ctx.fillStyle = "#334155";
  ctx.font = `500 10.5px ${FONT_STACK}`;
  if (payload.store.ownerName) {
    ctx.fillText(payload.labels.proprietor, width / 2, y);
    y += 14;
  }
  for (const line of addressLines) {
    ctx.fillText(line, width / 2, y);
    y += 13;
  }
  if (payload.store.phone) {
    ctx.fillText(payload.labels.phone, width / 2, y);
    y += 14;
  }
  ctx.fillText(payload.store.gstin ? `GSTIN: ${payload.store.gstin}` : "GSTIN: Not configured", width / 2, y);
  y += 14;
  ctx.fillText(payload.store.drugLicenceText, width / 2, y);
  y += 18;

  ctx.font = `700 9.5px ${FONT_STACK}`;
  const badgeW = Math.min(innerW, ctx.measureText(payload.badge).width + 18);
  ctx.fillStyle = "#09746a";
  ctx.fillRect((width - badgeW) / 2, y, badgeW, 18);
  ctx.fillStyle = "#ffffff";
  ctx.fillText(payload.badge, width / 2, y + 4);
  y += 26;

  drawDashedLine(ctx, pad, y, width - pad);
  y += 9;

  ctx.textAlign = "left";
  ctx.fillStyle = "#111827";
  ctx.font = `600 10.5px ${FONT_STACK}`;
  ctx.fillText(`${payload.labels.docNo} ${payload.docNo}`, pad, y);
  y += 14;
  ctx.font = `400 10.5px ${FONT_STACK}`;
  ctx.fillText(
    `${payload.labels.date} ${payload.docDate}${payload.docTime ? ` · ${payload.docTime}` : ""}`,
    pad,
    y,
  );
  y += 14;
  ctx.fillText(
    `${payload.partyLabel}: ${payload.partyName}${payload.partyPhone ? ` (${payload.partyPhone})` : ""}`,
    pad,
    y,
  );
  y += 14;
  if (payload.partyGstin) {
    ctx.fillText(`GSTIN: ${payload.partyGstin}`, pad, y);
    y += 14;
  }
  if (payload.rxInfo) {
    ctx.fillText(`${payload.labels.compliance} ${payload.rxInfo}`, pad, y);
    y += 14;
  }

  y += 4;
  drawDashedLine(ctx, pad, y, width - pad);
  y += 9;

  ctx.font = `800 10.5px ${FONT_STACK}`;
  ctx.fillStyle = "#0f172a";
  ctx.fillText(payload.labels.itemsCount, pad, y);
  y += 16;

  payload.lines.forEach((line, idx) => {
    ctx.fillStyle = "#0f172a";
    ctx.font = `700 11px ${FONT_STACK}`;
    const nameLines = wrapLines(ctx, line.name, innerW);
    for (const nl of nameLines) {
      ctx.fillText(nl, pad, y);
      y += 14;
    }

    ctx.fillStyle = "#475569";
    ctx.font = `400 9.5px ${FONT_STACK}`;
    ctx.fillText(`${line.batch}${line.hsn !== "—" ? ` · HSN ${line.hsn}` : ""}`, pad, y);
    y += 12;

    ctx.fillStyle = "#111827";
    ctx.font = `500 10.5px ${FONT_STACK}`;
    ctx.textAlign = "left";
    const qtyText =
      line.unitPricePaise !== null
        ? `${line.qty} × ${formatPaiseAsInr(line.unitPricePaise)}`
        : `${line.qty}`;
    ctx.fillText(qtyText, pad, y);
    ctx.textAlign = "right";
    ctx.font = `700 10.5px ${FONT_STACK}`;
    ctx.fillText(formatPaiseAsInr(line.totalPaise), width - pad, y);
    ctx.textAlign = "left";
    y += 14;

    if (line.discountPaise > 0) {
      ctx.fillStyle = "#475569";
      ctx.font = `400 9.5px ${FONT_STACK}`;
      ctx.fillText(`${payload.labels.discPrefix} -${formatPaiseAsInr(line.discountPaise)}`, pad, y);
      y += 12;
    }

    if (idx < payload.lines.length - 1) {
      drawDashedLine(ctx, pad, y + 1, width - pad, "#cbd5e1");
    }
    y += 6;
  });

  drawDashedLine(ctx, pad, y, width - pad);
  y += 10;

  const drawKv = (label: string, value: string, bold = false, highlight = false) => {
    if (highlight) {
      ctx.fillStyle = "#111827";
      ctx.fillRect(pad, y - 3, innerW, 1);
      ctx.fillRect(pad, y + 19, innerW, 1);
      y += 4;
    }
    ctx.fillStyle = highlight ? "#0f172a" : "#1f2937";
    ctx.font = `${bold || highlight ? "800" : "500"} ${highlight ? "12.5px" : "10.5px"} ${FONT_STACK}`;
    ctx.textAlign = "left";
    ctx.fillText(label, pad, y);
    ctx.textAlign = "right";
    ctx.fillText(value, width - pad, y);
    ctx.textAlign = "left";
    y += highlight ? 22 : 15;
  };

  if (payload.totalDiscountPaise > 0) {
    drawKv(payload.labels.totalDiscount, `-${formatPaiseAsInr(payload.totalDiscountPaise)}`);
  }
  drawKv(payload.labels.totalTaxable, formatPaiseAsInr(payload.totalTaxablePaise));
  if (payload.totalCgstPaise > 0) drawKv("CGST", formatPaiseAsInr(payload.totalCgstPaise));
  if (payload.totalSgstPaise > 0) drawKv("SGST", formatPaiseAsInr(payload.totalSgstPaise));
  if (payload.totalIgstPaise > 0) drawKv("IGST", formatPaiseAsInr(payload.totalIgstPaise));
  drawKv(payload.labels.roundOff, formatPaiseAsInr(payload.roundOffPaise));
  drawKv(payload.labels.roundedPayable, formatPaiseAsInr(payload.grandTotalPaise), true, true);

  if (payload.paidPaise !== null && payload.duePaise !== null) {
    if (payload.paymentMethodLabel) {
      drawKv(payload.labels.paymentMethod, payload.paymentMethodLabel);
    }
    drawKv(payload.paidLabel, formatPaiseAsInr(payload.paidPaise));
    drawKv(payload.labels.balanceDue, formatPaiseAsInr(payload.duePaise), true);
  }

  if (sigImg) {
    y += 6;
    drawFitImage(ctx, sigImg, width - pad - 120, y, 120, 42, "right");
    y += 45;
  } else {
    y += 10;
  }

  ctx.textAlign = "right";
  ctx.fillStyle = "#475569";
  ctx.font = `600 9.5px ${FONT_STACK}`;
  ctx.fillText(payload.labels.signatory, width - pad, y);
  y += 16;

  drawDashedLine(ctx, pad, y, width - pad);
  y += 9;

  ctx.textAlign = "center";
  ctx.fillStyle = "#334155";
  ctx.font = `500 10px ${FONT_STACK}`;
  for (const fl of footerLines) {
    ctx.fillText(fl, width / 2, y);
    y += 13;
  }

  const pageWidthMm = 80;
  const pageHeightMm = Math.max(80, (y + 12) * (pageWidthMm / width));
  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: [pageWidthMm, pageHeightMm],
    compress: true,
  });

  const imgData = canvas.toDataURL("image/png");
  pdf.addImage(imgData, "PNG", 0, 0, pageWidthMm, pageHeightMm, undefined, "FAST");
  return pdf;
}

export async function generateA4Pdf(payload: PdfInvoicePayload): Promise<jsPDF> {
  const [logoImg, sigImg] = await Promise.all([
    loadImage(payload.store.logoUrl),
    loadImage(payload.store.signatureUrl),
  ]);

  // A4 logical units: 794 × 1123 (96dpi exact ratio 210:297mm) rendered at 2.2x DPI
  const W = 794;
  const H = 1123;
  const M = 38;
  const innerW = W - M * 2;
  const scale = 2.2;

  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true,
  });

  const cols = [
    { key: "idx", label: "#", w: 24, align: "left" as const },
    { key: "item", label: payload.labels.colItem, w: 170, align: "left" as const },
    { key: "hsn", label: payload.labels.colHsn, w: 46, align: "left" as const },
    { key: "batch", label: payload.labels.colBatch, w: 86, align: "left" as const },
    { key: "qty", label: payload.labels.colQty, w: 34, align: "right" as const },
    { key: "rate", label: payload.labels.colRate, w: 58, align: "right" as const },
    { key: "disc", label: payload.labels.colDisc, w: 48, align: "right" as const },
    { key: "gst", label: payload.labels.colGst, w: 42, align: "right" as const },
    { key: "taxable", label: payload.labels.colTaxable, w: 60, align: "right" as const },
    { key: "cgst", label: "CGST", w: 48, align: "right" as const },
    { key: "sgst", label: "SGST", w: 48, align: "right" as const },
    { key: "total", label: payload.labels.colTotal, w: 54, align: "right" as const },
  ];

  // Re-adjust column widths slightly so exact sum equals innerW (718)
  const useIgst = payload.totalIgstPaise > 0 && payload.totalCgstPaise === 0 && payload.totalSgstPaise === 0;
  if (useIgst) {
    cols[9].label = "IGST";
    cols[9].w = 60;
    cols[10].w = 0;
    cols[1].w = 206;
  }

  const createPageCanvas = () => {
    const c = document.createElement("canvas");
    c.width = Math.round(W * scale);
    c.height = Math.round(H * scale);
    const ctx = c.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable.");
    ctx.scale(scale, scale);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = "top";
    return { c, ctx };
  };

  const drawTableHeader = (ctx: CanvasRenderingContext2D, topY: number): number => {
    ctx.fillStyle = "#f1f5f9";
    ctx.fillRect(M, topY, innerW, 28);
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1;
    ctx.strokeRect(M, topY, innerW, 28);

    let x = M;
    ctx.fillStyle = "#1e293b";
    ctx.font = `700 9.5px ${FONT_STACK}`;
    for (const col of cols) {
      if (col.w === 0) continue;
      ctx.textAlign = col.align;
      const tx = col.align === "right" ? x + col.w - 5 : x + 5;
      ctx.fillText(col.label, tx, topY + 9);
      x += col.w;
    }
    ctx.textAlign = "left";
    return topY + 28;
  };

  let { c: pageCanvas, ctx } = createPageCanvas();
  let pageCount = 1;

  // Header box
  ctx.fillStyle = "#0e9f91";
  ctx.fillRect(M, M, innerW, 4);

  const headerY = M + 14;
  let brandTextX = M;
  if (logoImg) {
    drawFitImage(ctx, logoImg, M, headerY, 64, 64, "left");
    brandTextX = M + 76;
  }

  // Badge
  ctx.font = `800 9.5px ${FONT_STACK}`;
  const bW = ctx.measureText(payload.badge).width + 18;
  ctx.fillStyle = "#09746a";
  ctx.fillRect(brandTextX, headerY, bW, 19);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "left";
  ctx.fillText(payload.badge, brandTextX + 9, headerY + 4.5);

  ctx.fillStyle = "#0f172a";
  ctx.font = `800 22px ${FONT_STACK}`;
  ctx.fillText(payload.store.storeName, brandTextX, headerY + 25);

  let subY = headerY + 52;
  ctx.fillStyle = "#334155";
  ctx.font = `500 10.5px ${FONT_STACK}`;
  if (payload.store.ownerName) {
    ctx.fillText(payload.labels.proprietor, brandTextX, subY);
    subY += 15;
  }
  const fullAddr = [payload.store.address, payload.store.state]
    .filter(Boolean)
    .join(", ");
  if (fullAddr) {
    const addrLines = wrapLines(ctx, fullAddr, 370 - (brandTextX - M));
    for (const al of addrLines) {
      ctx.fillText(al, brandTextX, subY);
      subY += 14;
    }
  }
  const contact = [
    payload.store.phone ? payload.labels.phone : "",
    payload.store.gstin ? `GSTIN: ${payload.store.gstin}` : "GSTIN: Not configured",
  ]
    .filter(Boolean)
    .join(" · ");
  ctx.fillText(contact, brandTextX, subY);
  subY += 15;

  // Right ref column
  let refY = headerY + 2;
  ctx.textAlign = "right";
  ctx.fillStyle = "#0f172a";
  ctx.font = `700 11px ${FONT_STACK}`;
  ctx.fillText(`${payload.labels.docNo} ${payload.docNo}`, W - M, refY);
  refY += 16;
  ctx.fillStyle = "#334155";
  ctx.font = `500 10.5px ${FONT_STACK}`;
  ctx.fillText(`${payload.labels.date} ${payload.docDate}`, W - M, refY);
  refY += 15;
  if (payload.docTime) {
    ctx.fillText(`${payload.labels.time} ${payload.docTime}`, W - M, refY);
    refY += 15;
  }
  ctx.fillText(`${payload.labels.fy} ${payload.financialYear}`, W - M, refY);
  refY += 15;
  ctx.fillText(payload.store.drugLicenceText, W - M, refY);
  refY += 15;
  ctx.textAlign = "left";

  let y = Math.max(subY, refY) + 12;
  ctx.strokeStyle = "#0e9f91";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(M, y);
  ctx.lineTo(W - M, y);
  ctx.stroke();
  y += 14;

  // Party & supply strip
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(M, y, innerW, 66);
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1;
  ctx.strokeRect(M, y, innerW, 66);

  ctx.fillStyle = "#64748b";
  ctx.font = `800 9px ${FONT_STACK}`;
  ctx.fillText(payload.partyLabel.toUpperCase(), M + 12, y + 10);
  ctx.fillStyle = "#0f172a";
  ctx.font = `700 12.5px ${FONT_STACK}`;
  ctx.fillText(payload.partyName, M + 12, y + 24);
  ctx.fillStyle = "#334155";
  ctx.font = `500 10.5px ${FONT_STACK}`;
  const partySub = [
    payload.partyPhone ? `Phone: ${payload.partyPhone}` : "",
    payload.partyGstin ? `GSTIN: ${payload.partyGstin}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  if (partySub) ctx.fillText(partySub, M + 12, y + 43);

  ctx.fillStyle = "#64748b";
  ctx.font = `800 9px ${FONT_STACK}`;
  ctx.fillText(payload.labels.supplyType.toUpperCase(), M + innerW / 2 + 12, y + 10);
  ctx.fillStyle = "#0f172a";
  ctx.font = `600 11.5px ${FONT_STACK}`;
  ctx.fillText(payload.supplyLabel, M + innerW / 2 + 12, y + 26);
  if (payload.rxInfo) {
    ctx.fillStyle = "#334155";
    ctx.font = `600 10px ${FONT_STACK}`;
    ctx.fillText(`${payload.labels.compliance} ${payload.rxInfo}`, M + innerW / 2 + 12, y + 44);
  }
  y += 82;

  y = drawTableHeader(ctx, y);

  const flushPage = () => {
    const dataUrl = pageCanvas.toDataURL("image/jpeg", 0.94);
    if (pageCount > 1) pdf.addPage("a4", "portrait");
    pdf.addImage(dataUrl, "JPEG", 0, 0, 210, 297, undefined, "FAST");
    pageCount += 1;
    const next = createPageCanvas();
    pageCanvas = next.c;
    ctx = next.ctx;
  };

  payload.lines.forEach((line, idx) => {
    ctx.font = `600 10px ${FONT_STACK}`;
    const nameLines = wrapLines(ctx, line.name, cols[1].w - 10);
    const rowH = Math.max(28, nameLines.length * 13 + 12);

    if (y + rowH > H - 230) {
      flushPage();
      ctx.fillStyle = "#475569";
      ctx.font = `700 10px ${FONT_STACK}`;
      ctx.fillText(`${payload.store.storeName} · ${payload.docNo} (contd.)`, M, M);
      y = drawTableHeader(ctx, M + 22);
    }

    if (idx % 2 === 1) {
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(M, y, innerW, rowH);
    }
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 0.75;
    ctx.strokeRect(M, y, innerW, rowH);

    const vals = [
      String(idx + 1),
      nameLines,
      line.hsn,
      line.batch,
      String(line.qty),
      line.unitPricePaise !== null ? formatPaiseAsInr(line.unitPricePaise) : "—",
      line.discountPaise > 0 ? formatPaiseAsInr(line.discountPaise) : "—",
      line.rateLabel,
      formatPaiseAsInr(line.taxablePaise),
      useIgst ? formatPaiseAsInr(line.igstPaise) : formatPaiseAsInr(line.cgstPaise),
      useIgst ? "" : formatPaiseAsInr(line.sgstPaise),
      formatPaiseAsInr(line.totalPaise),
    ];

    let x = M;
    ctx.fillStyle = "#0f172a";
    cols.forEach((col, cIdx) => {
      if (col.w === 0) return;
      ctx.textAlign = col.align;
      const tx = col.align === "right" ? x + col.w - 5 : x + 5;
      const val = vals[cIdx];
      if (Array.isArray(val)) {
        ctx.font = `600 9.5px ${FONT_STACK}`;
        val.forEach((ln, li) => {
          ctx.fillText(ln, tx, y + 7 + li * 13);
        });
      } else {
        ctx.font = cIdx === 11 ? `700 9.5px ${FONT_STACK}` : `500 9.5px ${FONT_STACK}`;
        ctx.fillText(val, tx, y + 9);
      }
      x += col.w;
    });
    ctx.textAlign = "left";
    y += rowH;
  });

  // Totals & Signature section
  if (y + 235 > H - M) {
    flushPage();
    y = M + 10;
  }

  y += 18;
  const exactTotal =
    payload.totalTaxablePaise +
    payload.totalCgstPaise +
    payload.totalSgstPaise +
    payload.totalIgstPaise;

  const totalsX = W - M - 290;
  const totalsW = 290;
  let ty = y;

  const addTotalRow = (label: string, value: string, style: "normal" | "grand" | "due" = "normal") => {
    const rowH = style === "grand" ? 28 : 22;
    if (style === "grand") {
      ctx.fillStyle = "#0f766e";
      ctx.fillRect(totalsX, ty, totalsW, rowH);
      ctx.fillStyle = "#ffffff";
      ctx.font = `800 12px ${FONT_STACK}`;
    } else if (style === "due") {
      ctx.fillStyle = "#fffbeb";
      ctx.fillRect(totalsX, ty, totalsW, rowH);
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 0.75;
      ctx.strokeRect(totalsX, ty, totalsW, rowH);
      ctx.fillStyle = "#92400e";
      ctx.font = `700 10.5px ${FONT_STACK}`;
    } else {
      ctx.fillStyle = "#334155";
      ctx.font = `500 10.5px ${FONT_STACK}`;
      ctx.strokeStyle = "#e2e8f0";
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.moveTo(totalsX, ty + rowH);
      ctx.lineTo(totalsX + totalsW, ty + rowH);
      ctx.stroke();
    }
    ctx.textAlign = "left";
    ctx.fillText(label, totalsX + 10, ty + (style === "grand" ? 7 : 5));
    ctx.textAlign = "right";
    ctx.font = `${style === "grand" ? "800 12px" : "700 10.5px"} ${FONT_STACK}`;
    ctx.fillText(value, totalsX + totalsW - 10, ty + (style === "grand" ? 7 : 5));
    ctx.textAlign = "left";
    ty += rowH;
  };

  if (payload.totalDiscountPaise > 0) {
    addTotalRow(payload.labels.totalDiscount, `-${formatPaiseAsInr(payload.totalDiscountPaise)}`);
  }
  addTotalRow(payload.labels.totalTaxable, formatPaiseAsInr(payload.totalTaxablePaise));
  if (payload.totalCgstPaise > 0) addTotalRow("CGST", formatPaiseAsInr(payload.totalCgstPaise));
  if (payload.totalSgstPaise > 0) addTotalRow("SGST", formatPaiseAsInr(payload.totalSgstPaise));
  if (payload.totalIgstPaise > 0) addTotalRow("IGST", formatPaiseAsInr(payload.totalIgstPaise));
  addTotalRow(payload.labels.invoiceExact, formatPaiseAsInr(exactTotal));
  addTotalRow(payload.labels.roundOff, formatPaiseAsInr(payload.roundOffPaise));
  addTotalRow(payload.labels.roundedPayable, formatPaiseAsInr(payload.grandTotalPaise), "grand");
  if (payload.paidPaise !== null && payload.duePaise !== null) {
    if (payload.paymentMethodLabel) {
      addTotalRow(payload.labels.paymentMethod, payload.paymentMethodLabel);
    }
    addTotalRow(payload.paidLabel, formatPaiseAsInr(payload.paidPaise));
    addTotalRow(
      payload.labels.balanceDue,
      formatPaiseAsInr(payload.duePaise),
      payload.duePaise > 0 ? "due" : "normal",
    );
  }

  // Left-side thank you & custom footer note box
  const noteBoxW = innerW - totalsW - 24;
  if (payload.store.invoiceFooterNote) {
    ctx.fillStyle = "#f0fdfa";
    ctx.fillRect(M, y, noteBoxW, 56);
    ctx.strokeStyle = "#99f6e4";
    ctx.lineWidth = 1;
    ctx.strokeRect(M, y, noteBoxW, 56);
    ctx.fillStyle = "#0f766e";
    ctx.font = `700 10px ${FONT_STACK}`;
    const fLines = wrapLines(ctx, payload.store.invoiceFooterNote, noteBoxW - 20);
    fLines.slice(0, 3).forEach((ln, li) => {
      ctx.fillText(ln, M + 10, y + 10 + li * 14);
    });
  }

  // Bottom footer & signature pinned neatly near bottom of page
  const footY = Math.max(ty + 26, H - M - 88);
  drawDashedLine(ctx, M, footY, W - M, "#94a3b8");

  if (sigImg) {
    drawFitImage(ctx, sigImg, W - M - 160, footY + 8, 160, 48, "right");
  }
  ctx.fillStyle = "#0f172a";
  ctx.textAlign = "right";
  ctx.font = `700 10.5px ${FONT_STACK}`;
  ctx.fillText(payload.labels.signatory, W - M, footY + 60);

  ctx.textAlign = "left";
  ctx.fillStyle = "#475569";
  ctx.font = `500 9.5px ${FONT_STACK}`;
  const jurLines = wrapLines(ctx, payload.labels.jurisdiction, 420);
  jurLines.slice(0, 2).forEach((ln, li) => {
    ctx.fillText(ln, M, footY + 28 + li * 13);
  });

  const dataUrl = pageCanvas.toDataURL("image/jpeg", 0.94);
  if (pageCount > 1) pdf.addPage("a4", "portrait");
  pdf.addImage(dataUrl, "JPEG", 0, 0, 210, 297, undefined, "FAST");
  return pdf;
}

export async function downloadInvoicePdf(
  payload: PdfInvoicePayload,
): Promise<void> {
  const pdf =
    payload.layout === "thermal"
      ? await generateThermalPdf(payload)
      : await generateA4Pdf(payload);
  const safeNo = payload.docNo.replace(/[^A-Za-z0-9_-]/g, "_") || "invoice";
  const suffix = payload.layout === "thermal" ? "_thermal" : "_a4";
  pdf.save(`${safeNo}${suffix}.pdf`);
}
