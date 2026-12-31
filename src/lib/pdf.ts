import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import QRCode from 'qrcode';
import type { BankAccount, DeliveryChallan, Invoice, Purchase, Quotation } from '../types';
import { amountInWordsINR, formatDateIN, formatDateShortMonth, formatDateTimeIN, formatRs } from './format';
import { loadImageAsDataUrl } from './api';

export async function generateUpiQrDataUrl(upiId: string, name: string, amount: number, refNote: string): Promise<string | null> {
  if (!upiId) return null;
  const params = new URLSearchParams({
    pa: upiId.trim(),
    pn: name.trim(),
    am: amount > 0 ? amount.toFixed(2) : '',
    cu: 'INR',
    tn: refNote.slice(0, 40),
  });
  try {
    return await QRCode.toDataURL(`upi://pay?${params.toString()}`, { margin: 1, width: 220, errorCorrectionLevel: 'M' });
  } catch {
    return null;
  }
}

async function drawCompanyHeader(doc: jsPDF, settings: Record<string, string>, logoUrl?: string | null): Promise<number> {
  const logoData = await loadImageAsDataUrl(logoUrl || '/assets/he-logo.jpg');
  if (logoData) {
    try {
      const fmt = logoData.includes('image/png') ? 'PNG' : logoData.includes('image/webp') ? 'WEBP' : 'JPEG';
      doc.addImage(logoData, fmt, 12, 10, 22, 18);
    } catch { /* ignore logo errors */ }
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text(settings.company_name || 'Hussain Enterprise', 198, 13, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(71, 85, 105);
  const addr = settings.company_address || 'Rangagorah Huz, PO: Haibargaon, Nagaon, Assam, India, PIN: 782002';
  doc.text(addr, 198, 17.5, { align: 'right' });
  doc.text(`Phone: ${settings.company_phone || '+91 9365647772'}`, 198, 21.5, { align: 'right' });
  doc.text(`${settings.company_email || 'info@hussainenterprise.cloud'}`, 198, 25.3, { align: 'right' });
  doc.text(`${settings.company_website || 'erp.hussainenterprise.cloud'}`, 198, 29.1, { align: 'right' });
  doc.text(`GSTIN: ${settings.company_gstin || '18ADBPH0771R2Z6'}`, 198, 32.9, { align: 'right' });
  return 37;
}

function createLogoWatermarkDrawer(doc: jsPDF, logoData: string | null) {
  const logoFmt = logoData?.includes('image/png') ? 'PNG' : logoData?.includes('image/webp') ? 'WEBP' : 'JPEG';
  const watermarkedPages = new Set<number>();
  return (pageNum: number) => {
    if (!logoData || watermarkedPages.has(pageNum)) return;
    watermarkedPages.add(pageNum);
    let drawW = 108;
    let drawH = 88;
    try {
      const props = doc.getImageProperties(logoData);
      if (props.width > 0 && props.height > 0) {
        const ratio = props.width / props.height;
        drawW = 108;
        drawH = drawW / ratio;
        if (drawH > 96) {
          drawH = 96;
          drawW = drawH * ratio;
        }
      }
    } catch { /* fallback ratio */ }

    const x = (210 - drawW) / 2;
    const wy = (297 - drawH) / 2 + 8;

    doc.saveGraphicsState();
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const GState = (doc as any).GState;
      if (GState) doc.setGState(new GState({ opacity: 0.08 }));
      doc.addImage(logoData, logoFmt, x, wy, drawW, drawH);
    } catch { /* ignore watermark errors */ }
    doc.restoreGraphicsState();
  };
}

export async function buildQuotationPdf(params: {
  quotation: Quotation;
  settings: Record<string, string>;
  banks: BankAccount[];
  printedBy: string;
  logoUrl?: string | null;
}): Promise<jsPDF> {
  const { quotation: q, settings, banks, printedBy, logoUrl } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const logoData = await loadImageAsDataUrl(logoUrl || '/assets/he-logo.jpg');
  const drawLogoWatermark = createLogoWatermarkDrawer(doc, logoData);
  drawLogoWatermark(1);
  const yStart = await drawCompanyHeader(doc, settings, logoUrl);

  // Blue bar
  doc.setFillColor(37, 99, 235);
  doc.rect(12, yStart, 186, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(255, 255, 255);
  doc.text(`QUOTATION  ·  ${q.quote_no}`, 105, yStart + 5.3, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(formatDateShortMonth(q.quote_date), 194, yStart + 5.2, { align: 'right' });

  let y = yStart + 11;

  // Meta grid
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.25);
  doc.rect(12, y, 186, 13);
  doc.line(58.5, y, 58.5, y + 13);
  doc.line(105, y, 105, y + 13);
  doc.line(151.5, y, 151.5, y + 13);
  doc.setFontSize(7.2);
  doc.setTextColor(100, 116, 139);
  doc.text('Quotation No.', 14.5, y + 4.3);
  doc.text('Date', 61, y + 4.3);
  doc.text('Valid Until', 107.5, y + 4.3);
  doc.text('Expected Delivery', 154, y + 4.3);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.7);
  doc.setTextColor(15, 23, 42);
  doc.text(q.quote_no, 14.5, y + 9.6);
  doc.text(formatDateIN(q.quote_date), 61, y + 9.6);
  doc.text(q.valid_until ? formatDateIN(q.valid_until) : '—', 107.5, y + 9.6);
  doc.text(q.expected_delivery ? formatDateIN(q.expected_delivery) : '—', 154, y + 9.6);
  y += 15;

  // Customer box
  doc.rect(12, y, 186, 16);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(100, 116, 139);
  doc.text('Bill To / Customer', 14.5, y + 4.2);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(String(q.customer_name || '').toUpperCase(), 14.5, y + 9);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(71, 85, 105);
  const custLine = [q.customer_address, q.customer_phone ? `Ph: ${q.customer_phone}` : '', q.customer_gstin ? `GSTIN: ${q.customer_gstin}` : '']
    .filter(Boolean)
    .join('  |  ');
  if (custLine) doc.text(custLine, 14.5, y + 13.5, { maxWidth: 180 });
  y += 19;

  // Items table
  const body: Array<Array<{ content: string; styles?: Record<string, unknown> }>> = [];
  let idx = 1;
  for (const item of q.items || []) {
    body.push([
      { content: String(idx++), styles: { fontStyle: 'bold' } },
      {
        content: `${item.title}${item.brand || item.model ? ` (${[item.brand, item.model].filter(Boolean).join(' ')})` : ''}${item.description ? `\n${item.description}` : ''}`,
        styles: { fontStyle: 'bold' },
      },
      { content: item.line_type.toUpperCase(), styles: { halign: 'center', fontSize: 7 } },
      { content: `${item.qty} ${item.unit}`, styles: { halign: 'right', fontStyle: 'bold' } },
      { content: formatRs(item.rate), styles: { halign: 'right' } },
      { content: `${item.gst_rate}%`, styles: { halign: 'right' } },
      { content: formatRs(item.line_total ?? item.qty * item.rate), styles: { halign: 'right', fontStyle: 'bold' } },
    ]);
    if (Array.isArray(item.child_items) && item.child_items.length > 0) {
      for (const ch of item.child_items) {
        body.push([
          { content: '' },
          { content: `    • ${ch.item_name}${ch.is_optional ? ' (Optional)' : ''}`, styles: { textColor: [71, 85, 105], fontSize: 7.5 } },
          { content: '', styles: {} },
          { content: `${ch.qty} ${ch.unit || 'Nos'}`, styles: { halign: 'right', textColor: [71, 85, 105], fontSize: 7.5 } },
          { content: '—', styles: { halign: 'right', textColor: [148, 163, 184], fontSize: 7.5 } },
          { content: '', styles: {} },
          { content: 'Incl.', styles: { halign: 'right', textColor: [148, 163, 184], fontSize: 7.2 } },
        ]);
      }
    }
  }

  autoTable(doc, {
    startY: y,
    margin: { left: 12, right: 12, bottom: 20 },
    head: [['#', 'Description', 'Type', 'Qty', 'Rate', 'GST', 'Amount']],
    body,
    theme: 'grid',
    willDrawPage: (hookData) => {
      drawLogoWatermark(hookData.pageNumber);
    },
    headStyles: { fillColor: [248, 250, 252], textColor: [71, 85, 105], lineColor: [226, 232, 240], lineWidth: 0.25, fontSize: 8, fontStyle: 'bold' },
    bodyStyles: { fillColor: false, textColor: [15, 23, 42], lineColor: [226, 232, 240], lineWidth: 0.2, fontSize: 8, cellPadding: 2.2 },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 79 },
      2: { cellWidth: 16 },
      3: { cellWidth: 19 },
      4: { cellWidth: 23 },
      5: { cellWidth: 13 },
      6: { cellWidth: 27 },
    },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let curY = ((doc as any).lastAutoTable?.finalY || y + 30) + 5;
  if (curY > 210) {
    doc.addPage();
    drawLogoWatermark(doc.getNumberOfPages());
    curY = 18;
  }

  // Totals box (right) + Words & Bank (left)
  const totals: Array<[string, string, boolean?]> = [
    ['Taxable Value', formatRs(q.taxable_amount)],
  ];
  if (q.tax_type === 'igst') {
    totals.push(['IGST', formatRs(q.igst_amount)]);
  } else {
    totals.push(['CGST', formatRs(q.cgst_amount)]);
    totals.push(['SGST', formatRs(q.sgst_amount)]);
  }
  if (q.overall_discount_amount > 0) totals.push(['Discount', `- ${formatRs(q.overall_discount_amount)}`]);
  if (q.transport_charge > 0) totals.push(['Transportation', formatRs(q.transport_charge)]);
  if (q.installation_charge > 0) totals.push(['Installation', formatRs(q.installation_charge)]);
  if (q.other_charge > 0) totals.push(['Other Charges', formatRs(q.other_charge)]);
  if (q.manual_adjustment !== 0) totals.push(['Round Off / Adj.', formatRs(q.manual_adjustment)]);
  totals.push(['Grand Total', formatRs(q.grand_total), true]);
  if (q.advance_amount > 0) {
    totals.push(['Advance Paid', formatRs(q.advance_amount)]);
    totals.push(['Balance Payable', formatRs(q.balance_payable), true]);
  }

  doc.setFontSize(7.6);
  doc.setTextColor(100, 116, 139);
  doc.text('Amount in Words', 12, curY + 4);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(amountInWordsINR(q.grand_total), 12, curY + 8.5, { maxWidth: 102 });

  let ty = curY;
  for (const [label, val, bold] of totals) {
    doc.setFillColor(bold ? 239 : 255, bold ? 246 : 255, bold ? 255 : 255);
    doc.rect(122, ty, 76, 6.2, bold ? 'FD' : 'D');
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(bold ? 8.8 : 7.9);
    doc.setTextColor(bold ? 37 : 71, bold ? 99 : 85, bold ? 235 : 105);
    doc.text(label, 124.5, ty + 4.3);
    doc.setTextColor(15, 23, 42);
    doc.text(val, 195.5, ty + 4.3, { align: 'right' });
    ty += 6.2;
  }

  const bank = banks.find((b) => b.show_on_quote) || banks[0];
  let ly = curY + 18;
  if (bank) {
    doc.setDrawColor(226, 232, 240);
    doc.rect(12, ly, 102, 22);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(37, 99, 235);
    doc.text('BANK & UPI DETAILS', 14.5, ly + 4.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(15, 23, 42);
    doc.text(`${bank.bank_name} — ${bank.account_name}`, 14.5, ly + 9);
    doc.text(`A/C: ${bank.account_no}   IFSC: ${bank.ifsc}`, 14.5, ly + 13);
    if (bank.upi_id) doc.text(`UPI: ${bank.upi_id}`, 14.5, ly + 17);

    const qr = await generateUpiQrDataUrl(bank.upi_id || settings.upi_id || '', bank.account_name, q.balance_payable > 0 ? q.balance_payable : q.grand_total, q.quote_no);
    if (qr) {
      try { doc.addImage(qr, 'PNG', 94, ly + 2.5, 17, 17); } catch { /* ignore */ }
    }
    ly += 25;
  }

  const footY = Math.max(ty + 6, ly + 2);
  if (q.terms_text) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text('Terms & Conditions:', 12, footY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.1);
    doc.text(q.terms_text, 12, footY + 4, { maxWidth: 120 });
  }

  // Signature + footer
  const sigY = Math.max(footY + 20, 260);
  doc.setDrawColor(203, 213, 225);
  doc.rect(142, sigY, 56, 18);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Authorised Signatory', 170, sigY + 4.5, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.text(settings.company_name || 'Hussain Enterprise', 170, sigY + 15.5, { align: 'center' });

  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text(`Printed by: ${printedBy}`, 12, 288);
  doc.text(`Generated on: ${formatDateTimeIN()}`, 198, 288, { align: 'right' });

  return doc;
}

/**
 * Tax Invoice PDF — STRICTLY omits all payment details (no Paid Amount,
 * no Balance Due, no payment status, and no payment history table).
 */
export async function buildInvoicePdf(params: {
  invoice: Invoice;
  settings: Record<string, string>;
  banks: BankAccount[];
  printedBy: string;
  logoUrl?: string | null;
}): Promise<jsPDF> {
  const { invoice: inv, settings, printedBy, logoUrl } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const logoData = await loadImageAsDataUrl(logoUrl || '/assets/he-logo.jpg');
  const drawLogoWatermark = createLogoWatermarkDrawer(doc, logoData);
  drawLogoWatermark(1);
  const yStart = await drawCompanyHeader(doc, settings, logoUrl);

  // Blue bar — TAX INVOICE
  doc.setFillColor(37, 99, 235);
  doc.rect(12, yStart, 186, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(255, 255, 255);
  doc.text(`TAX INVOICE  ·  ${inv.invoice_no}`, 105, yStart + 5.3, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(formatDateShortMonth(inv.invoice_date), 194, yStart + 5.2, { align: 'right' });

  let y = yStart + 11;

  // Meta grid (NO payment status box)
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.25);
  doc.rect(12, y, 186, 13);
  doc.line(74, y, 74, y + 13);
  doc.line(136, y, 136, y + 13);
  doc.setFontSize(7.2);
  doc.setTextColor(100, 116, 139);
  doc.text('Invoice No.', 14.5, y + 4.3);
  doc.text('Invoice Date', 76.5, y + 4.3);
  doc.text('Reference Quote', 138.5, y + 4.3);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(15, 23, 42);
  doc.text(inv.invoice_no, 14.5, y + 9.6);
  doc.text(formatDateIN(inv.invoice_date), 76.5, y + 9.6);
  doc.text(inv.quote_no || '—', 138.5, y + 9.6);
  y += 15;

  // Customer box
  doc.rect(12, y, 186, 16);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(100, 116, 139);
  doc.text('Bill To / Customer', 14.5, y + 4.2);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(String(inv.customer_name || '').toUpperCase(), 14.5, y + 9);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(71, 85, 105);
  const custLine = [inv.customer_address, inv.customer_phone ? `Ph: ${inv.customer_phone}` : '', inv.customer_gstin ? `GSTIN: ${inv.customer_gstin}` : '']
    .filter(Boolean)
    .join('  |  ');
  if (custLine) doc.text(custLine, 14.5, y + 13.5, { maxWidth: 180 });
  y += 19;

  // Items table
  const body: Array<Array<{ content: string; styles?: Record<string, unknown> }>> = [];
  let idx = 1;
  for (const item of inv.items || []) {
    body.push([
      { content: String(idx++), styles: { fontStyle: 'bold' } },
      { content: `${item.title}${item.description ? `\n${item.description}` : ''}`, styles: { fontStyle: 'bold' } },
      { content: item.hsn_code || '—', styles: { halign: 'center' } },
      { content: `${item.qty} ${item.unit}`, styles: { halign: 'right', fontStyle: 'bold' } },
      { content: formatRs(item.rate), styles: { halign: 'right' } },
      { content: `${item.gst_rate}%`, styles: { halign: 'right' } },
      { content: formatRs(item.line_total ?? item.qty * item.rate), styles: { halign: 'right', fontStyle: 'bold' } },
    ]);
    if (Array.isArray(item.child_items) && item.child_items.length > 0) {
      for (const ch of item.child_items) {
        body.push([
          { content: '' },
          { content: `    • ${ch.item_name}`, styles: { textColor: [71, 85, 105], fontSize: 7.4 } },
          { content: ch.hsn_code || '', styles: { halign: 'center', textColor: [100, 116, 139], fontSize: 7.2 } },
          { content: `${ch.qty} ${ch.unit || 'Nos'}`, styles: { halign: 'right', textColor: [71, 85, 105], fontSize: 7.4 } },
          { content: '—', styles: { halign: 'right', textColor: [148, 163, 184], fontSize: 7.4 } },
          { content: '', styles: {} },
          { content: 'Incl.', styles: { halign: 'right', textColor: [148, 163, 184], fontSize: 7.1 } },
        ]);
      }
    }
  }

  autoTable(doc, {
    startY: y,
    margin: { left: 12, right: 12, bottom: 20 },
    head: [['#', 'Description', 'HSN / SAC', 'Qty', 'Rate', 'GST', 'Amount']],
    body,
    theme: 'grid',
    willDrawPage: (hookData) => {
      drawLogoWatermark(hookData.pageNumber);
    },
    headStyles: { fillColor: [248, 250, 252], textColor: [71, 85, 105], lineColor: [226, 232, 240], lineWidth: 0.25, fontSize: 8, fontStyle: 'bold' },
    bodyStyles: { fillColor: false, textColor: [15, 23, 42], lineColor: [226, 232, 240], lineWidth: 0.2, fontSize: 8, cellPadding: 2.2 },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 74 },
      2: { cellWidth: 21 },
      3: { cellWidth: 19 },
      4: { cellWidth: 23 },
      5: { cellWidth: 13 },
      6: { cellWidth: 27 },
    },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let curY = ((doc as any).lastAutoTable?.finalY || y + 30) + 5;
  if (curY > 220) {
    doc.addPage();
    drawLogoWatermark(doc.getNumberOfPages());
    curY = 18;
  }

  // Strictly NO Paid Amount / Balance Due / Payment History on Tax Invoice
  const totals: Array<[string, string, boolean?]> = [
    ['Taxable Value', formatRs(inv.taxable_amount)],
  ];
  if (inv.tax_type === 'igst') {
    totals.push(['IGST', formatRs(inv.igst_amount)]);
  } else {
    totals.push(['CGST', formatRs(inv.cgst_amount)]);
    totals.push(['SGST', formatRs(inv.sgst_amount)]);
  }
  if (inv.overall_discount_amount > 0) totals.push(['Discount', `- ${formatRs(inv.overall_discount_amount)}`]);
  if (inv.transport_charge > 0) totals.push(['Transportation', formatRs(inv.transport_charge)]);
  if (inv.installation_charge > 0) totals.push(['Installation', formatRs(inv.installation_charge)]);
  if (inv.other_charge > 0) totals.push(['Other Charges', formatRs(inv.other_charge)]);
  if (inv.manual_adjustment !== 0) totals.push(['Round Off / Adj.', formatRs(inv.manual_adjustment)]);
  totals.push(['Grand Total', formatRs(inv.grand_total), true]);

  doc.setFontSize(7.6);
  doc.setTextColor(100, 116, 139);
  doc.text('Amount in Words', 12, curY + 4);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(amountInWordsINR(inv.grand_total), 12, curY + 8.5, { maxWidth: 102 });

  let ty = curY;
  for (const [label, val, bold] of totals) {
    doc.setFillColor(bold ? 239 : 255, bold ? 246 : 255, bold ? 255 : 255);
    doc.rect(122, ty, 76, 6.4, bold ? 'FD' : 'D');
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(bold ? 9 : 8);
    doc.setTextColor(bold ? 37 : 71, bold ? 99 : 85, bold ? 235 : 105);
    doc.text(label, 124.5, ty + 4.4);
    doc.setTextColor(15, 23, 42);
    doc.text(val, 195.5, ty + 4.4, { align: 'right' });
    ty += 6.4;
  }

  const termsY = Math.max(ty + 6, curY + 24);
  if (inv.terms_text) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text('Terms & Conditions:', 12, termsY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.text(inv.terms_text, 12, termsY + 4, { maxWidth: 120 });
  }

  const sigY = Math.max(termsY + 18, 258);
  doc.setDrawColor(203, 213, 225);
  doc.rect(142, sigY, 56, 18);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Authorised Signatory', 170, sigY + 4.5, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.text(settings.company_name || 'Hussain Enterprise', 170, sigY + 15.5, { align: 'center' });

  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text(`Printed by: ${printedBy}`, 12, 288);
  doc.text(`Generated on: ${formatDateTimeIN()}`, 198, 288, { align: 'right' });

  return doc;
}

/**
 * Delivery Challan PDF — Clean dispatch format matching HE-DC/2026-27/12/3097.
 * Zero prices, zero GST, zero payments. No DRAFT watermark — uses a light centered
 * Hussain Enterprises logo watermark behind crisp, clearly readable product rows.
 */
export async function buildDeliveryChallanPdf(params: {
  challan: DeliveryChallan;
  settings: Record<string, string>;
  printedBy: string;
  logoUrl?: string | null;
}): Promise<jsPDF> {
  const { challan: dc, settings, printedBy, logoUrl } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const logoData = await loadImageAsDataUrl(logoUrl || '/assets/he-logo.jpg');
  const logoFmt = logoData?.includes('image/png') ? 'PNG' : logoData?.includes('image/webp') ? 'WEBP' : 'JPEG';

  // Helper: draw light centered company logo behind page content
  const watermarkedPages = new Set<number>();
  const drawLogoWatermark = (pageNum: number) => {
    if (!logoData || watermarkedPages.has(pageNum)) return;
    watermarkedPages.add(pageNum);
    let drawW = 108;
    let drawH = 88;
    try {
      const props = doc.getImageProperties(logoData);
      if (props.width > 0 && props.height > 0) {
        const ratio = props.width / props.height;
        drawW = 108;
        drawH = drawW / ratio;
        if (drawH > 96) {
          drawH = 96;
          drawW = drawH * ratio;
        }
      }
    } catch { /* fallback ratio */ }

    const x = (210 - drawW) / 2;
    const wy = (297 - drawH) / 2 + 8;

    doc.saveGraphicsState();
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const GState = (doc as any).GState;
      if (GState) doc.setGState(new GState({ opacity: 0.08 }));
      doc.addImage(logoData, logoFmt, x, wy, drawW, drawH);
    } catch { /* ignore watermark errors */ }
    doc.restoreGraphicsState();
  };

  // Draw watermark on page 1 before header/table content
  drawLogoWatermark(1);

  const yStart = await drawCompanyHeader(doc, settings, logoUrl);

  // Blue bar
  doc.setFillColor(37, 99, 235);
  doc.rect(12, yStart, 186, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(255, 255, 255);
  doc.text(`DELIVERY CHALLAN  ·  ${dc.challan_no}`, 105, yStart + 5.3, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(formatDateShortMonth(dc.challan_date), 194, yStart + 5.2, { align: 'right' });

  let y = yStart + 11.5;

  // Row 1: Challan No. | Date | Dispatch Date | Vehicle No.
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.rect(12, y, 186, 13.5);
  doc.line(58.5, y, 58.5, y + 13.5);
  doc.line(105, y, 105, y + 13.5);
  doc.line(151.5, y, 151.5, y + 13.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.9);
  doc.setTextColor(100, 116, 139);
  doc.text('Challan No.', 14.5, y + 4.2);
  doc.text('Date', 61, y + 4.2);
  doc.text('Dispatch Date', 107.5, y + 4.2);
  doc.text('Vehicle No.', 154, y + 4.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.7);
  doc.setTextColor(15, 23, 42);
  doc.text(dc.challan_no, 14.5, y + 9.8);
  doc.text(formatDateShortMonth(dc.challan_date), 61, y + 9.8);
  doc.text(dc.dispatch_date ? formatDateShortMonth(dc.dispatch_date) : '—', 107.5, y + 9.8);
  doc.text(dc.vehicle_no || '—', 154, y + 9.8);
  y += 15.5;

  // Row 2: Bill To / Customer | Deliver To / Address
  doc.rect(12, y, 91.5, 16);
  doc.rect(106.5, y, 91.5, 16);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.9);
  doc.setTextColor(100, 116, 139);
  doc.text('Bill To / Customer', 14.5, y + 4.2);
  doc.text('Deliver To / Address', 109, y + 4.2);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(15, 23, 42);
  doc.text(String(dc.customer_name || '').toUpperCase(), 14.5, y + 9.2, { maxWidth: 86 });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(30, 41, 59);
  doc.text(dc.deliver_to_address || '—', 109, y + 9.2, { maxWidth: 86 });
  y += 18;

  // Row 3: Driver / Transport
  doc.rect(12, y, 186, 12.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.9);
  doc.setTextColor(100, 116, 139);
  doc.text('Driver / Transport', 14.5, y + 4.1);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.7);
  doc.setTextColor(15, 23, 42);
  doc.text(dc.driver_name || '—', 14.5, y + 9.2);
  doc.text(dc.transport_name || '—', 194, y + 9.2, { align: 'right' });
  y += 15;

  // Build table rows: #, Description, HSN / SAC, Qty (STRICTLY NO prices, NO GST, NO payments)
  // High-contrast dark ink + transparent cell fill so every product reads crisply over the light logo watermark
  const body: Array<Array<{ content: string; styles?: Record<string, unknown> }>> = [];
  let rowNo = 1;
  for (const item of dc.items || []) {
    body.push([
      { content: String(rowNo++), styles: { fontStyle: 'bold', fontSize: 9, textColor: [15, 23, 42] } },
      { content: item.title, styles: { fontStyle: 'bold', fontSize: 9.1, textColor: [15, 23, 42] } },
      { content: item.hsn_code || '—', styles: { fontStyle: 'bold', fontSize: 8.6, textColor: [30, 41, 59] } },
      { content: `${item.qty}`, styles: { halign: 'right', fontStyle: 'bold', fontSize: 9.1, textColor: [15, 23, 42] } },
    ]);
    if (Array.isArray(item.child_items) && item.child_items.length > 0) {
      for (let ci = 0; ci < item.child_items.length; ci += 1) {
        const ch = item.child_items[ci];
        body.push([
          { content: String(ci + 1), styles: { halign: 'center', fontSize: 7.5, textColor: [100, 116, 139] } },
          { content: ch.item_name, styles: { fontSize: 8.6, textColor: [15, 23, 42], cellPadding: { top: 2.5, right: 2.5, bottom: 2.5, left: 5 } } },
          { content: ch.hsn_code || '—', styles: { fontSize: 8.4, textColor: [51, 65, 85] } },
          { content: `${ch.qty}`, styles: { halign: 'right', fontStyle: 'bold', fontSize: 8.6, textColor: [15, 23, 42] } },
        ]);
      }
    }
  }

  autoTable(doc, {
    startY: y,
    margin: { left: 12, right: 12, top: 18, bottom: 42 },
    head: [['#', 'Description', 'HSN / SAC', 'Qty']],
    body,
    theme: 'grid',
    showHead: 'everyPage',
    willDrawPage: (hookData) => {
      drawLogoWatermark(hookData.pageNumber);
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
      lineWidth: 0.3,
      fontSize: 8.6,
      fontStyle: 'bold',
      cellPadding: 3,
    },
    bodyStyles: {
      fillColor: false,
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
      lineWidth: 0.22,
      fontSize: 8.6,
      cellPadding: 2.7,
    },
    columnStyles: {
      0: { cellWidth: 11, halign: 'center' },
      1: { cellWidth: 111 },
      2: { cellWidth: 42 },
      3: { cellWidth: 22, halign: 'right' },
    },
  });

  // Footer signature boxes on the last page
  const totalPages = doc.getNumberOfPages();
  doc.setPage(totalPages);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const lastY = (doc as any).lastAutoTable?.finalY || 120;
  const sigY = 250;
  if (lastY > 236) {
    doc.addPage();
    drawLogoWatermark(doc.getNumberOfPages());
  }

  const drawSigBox = (x: number, title: string) => {
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.rect(x, sigY, 90, 24, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(30, 41, 59);
    doc.text(title, x + 45, sigY + 4.8, { align: 'center' });
    doc.setDrawColor(148, 163, 184);
    doc.line(x + 8, sigY + 17.5, x + 82, sigY + 17.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.9);
    doc.setTextColor(71, 85, 105);
    doc.text('Name & Stamp', x + 45, sigY + 21.3, { align: 'center' });
  };

  drawSigBox(12, 'Dispatched by (seal & sign)');
  drawSigBox(108, 'Received by (seal & sign)');

  // Printed by / Generated on line
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(100, 116, 139);
  doc.text(`Printed by: ${printedBy}`, 12, 286);
  doc.text(`Generated on: ${formatDateTimeIN()}`, 198, 286, { align: 'right' });

  return doc;
}

export async function buildLedgerPdf(params: {
  partyType: 'customer' | 'supplier';
  partyName: string;
  partyPhone?: string;
  partyAddress?: string;
  partyGstin?: string;
  openingBalance: number;
  totalBilledOrPurchased: number;
  totalPaidOrReceived: number;
  totalReturns?: number;
  closingBalance: number;
  rows: Array<{
    date: string;
    ref: string;
    type?: string;
    particulars: string;
    debit: number;
    credit: number;
    balance: number;
  }>;
  settings: Record<string, string>;
  printedBy: string;
  logoUrl?: string | null;
}): Promise<jsPDF> {
  const {
    partyType,
    partyName,
    partyPhone,
    partyAddress,
    partyGstin,
    openingBalance,
    totalBilledOrPurchased,
    totalPaidOrReceived,
    totalReturns = 0,
    closingBalance,
    rows,
    settings,
    printedBy,
    logoUrl,
  } = params;

  const isCustomer = partyType === 'customer';
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const logoData = await loadImageAsDataUrl(logoUrl || '/assets/he-logo.jpg');
  const logoFmt = logoData?.includes('image/png') ? 'PNG' : logoData?.includes('image/webp') ? 'WEBP' : 'JPEG';

  // Draw light centered Hussain Enterprise logo watermark behind page content
  const watermarkedPages = new Set<number>();
  const drawLogoWatermark = (pageNum: number) => {
    if (!logoData || watermarkedPages.has(pageNum)) return;
    watermarkedPages.add(pageNum);
    let drawW = 108;
    let drawH = 88;
    try {
      const props = doc.getImageProperties(logoData);
      if (props.width > 0 && props.height > 0) {
        const ratio = props.width / props.height;
        drawW = 108;
        drawH = drawW / ratio;
        if (drawH > 96) {
          drawH = 96;
          drawW = drawH * ratio;
        }
      }
    } catch { /* fallback ratio */ }

    const x = (210 - drawW) / 2;
    const wy = (297 - drawH) / 2 + 8;

    doc.saveGraphicsState();
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const GState = (doc as any).GState;
      if (GState) doc.setGState(new GState({ opacity: 0.08 }));
      doc.addImage(logoData, logoFmt, x, wy, drawW, drawH);
    } catch { /* ignore watermark errors */ }
    doc.restoreGraphicsState();
  };

  // Watermark page 1 before drawing header/cards/table
  drawLogoWatermark(1);

  const yStart = await drawCompanyHeader(doc, settings, logoUrl);

  // Title bar
  doc.setFillColor(37, 99, 235);
  doc.rect(12, yStart, 186, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(255, 255, 255);
  const titleLabel = isCustomer ? 'CUSTOMER LEDGER STATEMENT' : 'SUPPLIER LEDGER STATEMENT';
  doc.text(titleLabel, 105, yStart + 5.3, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.text(formatDateShortMonth(new Date().toISOString().slice(0, 10)), 194, yStart + 5.2, { align: 'right' });

  let y = yStart + 11;

  // Party info box
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.rect(12, y, 186, 15.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.1);
  doc.setTextColor(100, 116, 139);
  doc.text(isCustomer ? 'Customer Account' : 'Supplier Account', 14.5, y + 4.2);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.setTextColor(15, 23, 42);
  doc.text(String(partyName || '').toUpperCase(), 14.5, y + 9.2, { maxWidth: 180 });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(71, 85, 105);
  const partyMeta = [partyAddress, partyPhone ? `Ph: ${partyPhone}` : '', partyGstin ? `GSTIN: ${partyGstin}` : '']
    .filter(Boolean)
    .join('  |  ');
  if (partyMeta) doc.text(partyMeta, 14.5, y + 13.5, { maxWidth: 180 });
  y += 18;

  // Summary strip — include Opening Balance card when non-zero
  const hasOpening = Math.abs(openingBalance) > 0.005;
  const cards: Array<{ label: string; value: string; accent?: [number, number, number]; bg?: [number, number, number] }> = [];
  if (hasOpening) {
    cards.push({
      label: isCustomer ? 'Opening Balance' : 'Opening Payable',
      value: formatRs(openingBalance),
      accent: [51, 65, 85],
    });
  }
  cards.push({
    label: isCustomer ? 'Total Billed / Purchased' : 'Total Purchased',
    value: formatRs(totalBilledOrPurchased),
    accent: [15, 23, 42],
  });
  cards.push({
    label: isCustomer ? 'Total Received' : 'Total Paid',
    value: formatRs(totalPaidOrReceived),
    accent: [4, 120, 87],
  });
  const isCustAdvance = isCustomer && closingBalance < -0.01;
  const closingLabel = isCustAdvance
    ? 'Advance (Refundable)'
    : isCustomer
      ? 'Closing Balance'
      : 'Closing Payable';
  const closingDisplayVal = isCustAdvance ? formatRs(Math.abs(closingBalance)) : formatRs(closingBalance);

  cards.push({
    label: closingLabel,
    value: closingDisplayVal,
    accent: isCustAdvance ? [4, 120, 87] : [37, 99, 235],
    bg: isCustAdvance ? [236, 253, 245] : [239, 246, 255],
  });

  const gap = 2.5;
  const cardW = (186 - gap * (cards.length - 1)) / cards.length;
  cards.forEach((c, idx) => {
    const cx = 12 + idx * (cardW + gap);
    doc.setDrawColor(c.bg ? 147 : 203, c.bg ? 197 : 213, c.bg ? 253 : 225);
    doc.setLineWidth(c.bg ? 0.35 : 0.25);
    if (c.bg) {
      doc.setFillColor(c.bg[0], c.bg[1], c.bg[2]);
      doc.rect(cx, y, cardW, 13.5, 'FD');
    } else {
      doc.rect(cx, y, cardW, 13.5);
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.9);
    doc.setTextColor(100, 116, 139);
    doc.text(c.label, cx + 2.8, y + 4.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.1);
    const col = c.accent || [15, 23, 42];
    doc.setTextColor(col[0], col[1], col[2]);
    doc.text(c.value, cx + 2.8, y + 10.2, { maxWidth: cardW - 5 });
  });
  y += 16.5;

  if (totalReturns > 0.01) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(100, 116, 139);
    doc.text(`Total ${isCustomer ? 'Sales Returns / Credit Notes' : 'Purchase Returns / Debit Notes'}: ${formatRs(totalReturns)}`, 12, y + 2);
    y += 5;
  }

  // Ensure table particulars render cleanly in Helvetica (no unsupported rupee glyph)
  const cleanPdfText = (s: string) => String(s || '').replace(/₹\s*/g, 'Rs. ');

  const totalDebit = rows.reduce((sum, r) => sum + (Number(r.debit) || 0), 0);
  const totalCredit = rows.reduce((sum, r) => sum + (Number(r.credit) || 0), 0);

  const tableBody = rows.length > 0
    ? rows.map((r) => [
        formatDateIN(r.date),
        r.ref || '—',
        cleanPdfText(r.particulars),
        r.debit ? formatRs(r.debit) : '—',
        r.credit ? formatRs(r.credit) : '—',
        formatRs(r.balance),
      ])
    : [['—', '—', 'No transactions recorded yet.', '—', '—', formatRs(closingBalance)]];

  autoTable(doc, {
    startY: y,
    margin: { left: 12, right: 12, top: 18, bottom: 24 },
    head: [['Date', 'Ref No.', 'Particulars', 'Debit', 'Credit', 'Balance']],
    body: tableBody,
    foot: [
      [
        '',
        '',
        hasOpening
          ? `Totals (incl. Opening ${formatRs(openingBalance)})  ·  ${closingLabel}`
          : `Totals  ·  ${closingLabel}`,
        totalDebit ? formatRs(totalDebit) : '—',
        totalCredit ? formatRs(totalCredit) : '—',
        closingDisplayVal,
      ],
    ],
    theme: 'grid',
    showHead: 'everyPage',
    showFoot: 'lastPage',
    willDrawPage: (hookData) => {
      drawLogoWatermark(hookData.pageNumber);
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
      lineWidth: 0.3,
      fontSize: 7.9,
      fontStyle: 'bold',
      cellPadding: 2.5,
    },
    bodyStyles: {
      fillColor: false,
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
      lineWidth: 0.22,
      fontSize: 7.6,
      cellPadding: 2.3,
      valign: 'top',
    },
    footStyles: {
      fillColor: [239, 246, 255],
      textColor: [15, 23, 42],
      lineColor: [147, 197, 253],
      lineWidth: 0.3,
      fontSize: 8,
      fontStyle: 'bold',
      cellPadding: 2.7,
    },
    columnStyles: {
      0: { cellWidth: 20 },
      1: { cellWidth: 25 },
      2: { cellWidth: 67 },
      3: { cellWidth: 24, halign: 'right' },
      4: { cellWidth: 24, halign: 'right' },
      5: { cellWidth: 26, halign: 'right', fontStyle: 'bold' },
    },
  });

  // Closing Balance summary callout box below the table
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let finalY = ((doc as any).lastAutoTable?.finalY || 120) + 6;
  if (finalY > 256) {
    doc.addPage();
    drawLogoWatermark(doc.getNumberOfPages());
    finalY = 24;
  }

  const boxH = hasOpening ? 18 : 13;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(37, 99, 235);
  doc.setLineWidth(0.35);
  doc.rect(112, finalY, 86, boxH, 'FD');

  let by = finalY + 5.2;
  if (hasOpening) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(isCustomer ? 'Opening Balance:' : 'Opening Payable:', 115.5, by);
    doc.setFont('helvetica', 'bold');
    doc.text(formatRs(openingBalance), 194.5, by, { align: 'right' });
    by += 6;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(isCustAdvance ? 4 : 37, isCustAdvance ? 120 : 99, isCustAdvance ? 87 : 235);
  doc.text(`${closingLabel}:`, 115.5, by + (hasOpening ? 1.5 : 2.6));
  doc.text(closingDisplayVal, 194.5, by + (hasOpening ? 1.5 : 2.6), { align: 'right' });

  // Add footer line + page numbering on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(`Printed by: ${printedBy}  ·  ${settings.company_name || 'Hussain Enterprise'}`, 12, 287);
    doc.text(`Generated: ${formatDateTimeIN()}  ·  Page ${p} of ${totalPages}`, 198, 287, { align: 'right' });
  }

  return doc;
}

export async function buildPurchasePdf(params: {
  purchase: Purchase;
  settings: Record<string, string>;
  printedBy: string;
  logoUrl?: string | null;
}): Promise<jsPDF> {
  const { purchase: p, settings, printedBy, logoUrl } = params;
  const isPo = p.doc_type === 'po';
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const logoData = await loadImageAsDataUrl(logoUrl || '/assets/he-logo.jpg');
  const drawLogoWatermark = createLogoWatermarkDrawer(doc, logoData);
  drawLogoWatermark(1);
  const yStart = await drawCompanyHeader(doc, settings, logoUrl);

  // Blue heading bar
  doc.setFillColor(37, 99, 235);
  doc.rect(12, yStart, 186, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(255, 255, 255);
  doc.text(`${isPo ? 'PURCHASE ORDER' : 'PURCHASE BILL'}  ·  ${p.ref_no}`, 105, yStart + 5.3, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(formatDateShortMonth(p.purchase_date), 194, yStart + 5.2, { align: 'right' });

  let y = yStart + 11;

  // Meta grid
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.25);
  doc.rect(12, y, 186, 13);
  doc.line(58.5, y, 58.5, y + 13);
  doc.line(105, y, 105, y + 13);
  doc.line(151.5, y, 151.5, y + 13);
  doc.setFontSize(7.1);
  doc.setTextColor(100, 116, 139);
  doc.text(isPo ? 'PO No.' : 'Bill Ref No.', 14.5, y + 4.3);
  doc.text('Date', 61, y + 4.3);
  doc.text(isPo ? 'Status' : 'Supplier Invoice No.', 107.5, y + 4.3);
  doc.text('Branch', 154, y + 4.3);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.6);
  doc.setTextColor(15, 23, 42);
  doc.text(p.ref_no, 14.5, y + 9.6);
  doc.text(formatDateIN(p.purchase_date), 61, y + 9.6);
  doc.text(isPo ? (p.status || 'Ordered') : (p.supplier_invoice_no || '—'), 107.5, y + 9.6);
  doc.text(p.branch_name || p.branch_code || '—', 154, y + 9.6);
  y += 15;

  // Supplier box
  doc.rect(12, y, 186, 16);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(100, 116, 139);
  doc.text('Supplier / Vendor', 14.5, y + 4.2);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.6);
  doc.setTextColor(15, 23, 42);
  doc.text(String(p.supplier_name || '').toUpperCase(), 14.5, y + 9);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(71, 85, 105);
  const supLine = [p.supplier_address, p.supplier_phone ? `Ph: ${p.supplier_phone}` : '', p.supplier_gstin ? `GSTIN: ${p.supplier_gstin}` : '']
    .filter(Boolean)
    .join('  |  ');
  if (supLine) doc.text(supLine, 14.5, y + 13.5, { maxWidth: 180 });
  y += 19;

  // Line items table
  const items = p.items || [];
  const body = items.length > 0
    ? items.map((it, i) => [
        String(i + 1),
        it.title,
        it.hsn_code || '—',
        `${it.qty} ${it.unit || 'Nos'}`,
        formatRs(it.rate),
        `${it.gst_rate}%`,
        formatRs(it.taxable_amount ?? it.qty * it.rate),
        formatRs(it.line_total ?? (it.qty * it.rate * (1 + it.gst_rate / 100))),
      ])
    : [['—', 'No items recorded.', '—', '—', '—', '—', '—', '—']];

  autoTable(doc, {
    startY: y,
    margin: { left: 12, right: 12, top: 18, bottom: 22 },
    head: [['#', 'Product / Description', 'HSN', 'Qty', 'Unit Price', 'GST', 'Taxable', 'Line Total']],
    body,
    theme: 'grid',
    showHead: 'everyPage',
    willDrawPage: (hookData) => {
      drawLogoWatermark(hookData.pageNumber);
    },
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], lineColor: [203, 213, 225], lineWidth: 0.3, fontSize: 7.7, fontStyle: 'bold' },
    bodyStyles: { fillColor: false, textColor: [15, 23, 42], lineColor: [203, 213, 225], lineWidth: 0.22, fontSize: 7.7, cellPadding: 2.3 },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 62, fontStyle: 'bold' },
      2: { cellWidth: 18, halign: 'center' },
      3: { cellWidth: 18, halign: 'right' },
      4: { cellWidth: 22, halign: 'right' },
      5: { cellWidth: 12, halign: 'right' },
      6: { cellWidth: 22, halign: 'right' },
      7: { cellWidth: 24, halign: 'right', fontStyle: 'bold' },
    },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let curY = ((doc as any).lastAutoTable?.finalY || y + 30) + 6;
  if (curY > 215) {
    doc.addPage();
    drawLogoWatermark(doc.getNumberOfPages());
    curY = 20;
  }

  // Amount in words + notes (left)
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Amount in Words', 12, curY + 4);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.4);
  doc.setTextColor(15, 23, 42);
  doc.text(amountInWordsINR(p.grand_total), 12, curY + 8.5, { maxWidth: 102 });

  if (p.notes) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text('Notes / Remarks:', 12, curY + 20);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    doc.text(p.notes, 12, curY + 24.5, { maxWidth: 102 });
  }

  // Totals box (right)
  const totals: Array<[string, string, boolean?]> = [
    ['Taxable Value', formatRs(p.taxable_amount)],
    ['CGST', formatRs(p.cgst_amount)],
    ['SGST', formatRs(p.sgst_amount)],
    ['Grand Total', formatRs(p.grand_total), true],
  ];
  if (!isPo) {
    totals.push(['Paid Amount', formatRs(p.paid_amount)]);
    totals.push(['Balance Payable', formatRs(p.balance_amount), true]);
  }

  let ty = curY;
  for (const [label, val, bold] of totals) {
    doc.setFillColor(bold ? 239 : 255, bold ? 246 : 255, bold ? 255 : 255);
    doc.rect(122, ty, 76, 6.4, bold ? 'FD' : 'D');
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(bold ? 8.8 : 7.9);
    doc.setTextColor(bold ? 37 : 71, bold ? 99 : 85, bold ? 235 : 105);
    doc.text(label, 124.5, ty + 4.4);
    doc.setTextColor(15, 23, 42);
    doc.text(val, 195.5, ty + 4.4, { align: 'right' });
    ty += 6.4;
  }

  // Signature box
  const sigY = Math.max(ty + 18, 256);
  doc.setDrawColor(203, 213, 225);
  doc.rect(142, sigY, 56, 18);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Authorised Signatory', 170, sigY + 4.5, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.text(settings.company_name || 'Hussain Enterprise', 170, sigY + 15.5, { align: 'center' });

  // Footer with page numbering
  const totalPages = doc.getNumberOfPages();
  for (let pg = 1; pg <= totalPages; pg += 1) {
    doc.setPage(pg);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.1);
    doc.setTextColor(100, 116, 139);
    doc.text(`Printed by: ${printedBy}  ·  ${settings.company_name || 'Hussain Enterprise'}`, 12, 287);
    doc.text(`Generated: ${formatDateTimeIN()}  ·  Page ${pg} of ${totalPages}`, 198, 287, { align: 'right' });
  }

  return doc;
}

export async function buildPaymentReceiptPdf(params: {
  payment: {
    receipt_no: string;
    direction: 'in' | 'out';
    party_type: string;
    party_name: string;
    ref_no?: string;
    payment_date: string;
    total_amount: number;
    remarks?: string;
    splits: Array<{ mode: string; amount: number; transaction_id?: string }>;
  };
  settings: Record<string, string>;
  printedBy: string;
  logoUrl?: string | null;
}): Promise<jsPDF> {
  const { payment: p, settings, printedBy, logoUrl } = params;
  const isIn = p.direction === 'in';
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const logoData = await loadImageAsDataUrl(logoUrl || '/assets/he-logo.jpg');
  const drawLogoWatermark = createLogoWatermarkDrawer(doc, logoData);
  drawLogoWatermark(1);
  const yStart = await drawCompanyHeader(doc, settings, logoUrl);

  doc.setFillColor(37, 99, 235);
  doc.rect(12, yStart, 186, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(255, 255, 255);
  doc.text(`${isIn ? 'PAYMENT RECEIPT' : 'PAYMENT VOUCHER'}  ·  ${p.receipt_no}`, 105, yStart + 5.3, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(formatDateShortMonth(p.payment_date), 194, yStart + 5.2, { align: 'right' });

  let y = yStart + 12;

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.rect(12, y, 186, 15);
  doc.line(74, y, 74, y + 15);
  doc.line(136, y, 136, y + 15);
  doc.setFontSize(7.2);
  doc.setTextColor(100, 116, 139);
  doc.text('Receipt / Voucher No.', 14.5, y + 4.5);
  doc.text('Date', 76.5, y + 4.5);
  doc.text('Reference Bill / Invoice', 138.5, y + 4.5);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(p.receipt_no, 14.5, y + 10.5);
  doc.text(formatDateIN(p.payment_date), 76.5, y + 10.5);
  doc.text(p.ref_no || 'On Account', 138.5, y + 10.5);
  y += 18;

  doc.rect(12, y, 186, 18);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(100, 116, 139);
  doc.text(isIn ? 'Received With Thanks From' : 'Paid To', 14.5, y + 5);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(String(p.party_name || '').toUpperCase(), 14.5, y + 12);
  y += 22;

  autoTable(doc, {
    startY: y,
    margin: { left: 12, right: 12 },
    head: [['Payment Mode', 'Transaction / Ref ID', 'Amount']],
    body: p.splits.map((s) => [s.mode, s.transaction_id || '—', formatRs(s.amount)]),
    foot: [['Total', '', formatRs(p.total_amount)]],
    theme: 'grid',
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], lineColor: [203, 213, 225], fontSize: 8.5, fontStyle: 'bold' },
    bodyStyles: { fillColor: false, textColor: [15, 23, 42], lineColor: [203, 213, 225], fontSize: 8.5, cellPadding: 3 },
    footStyles: { fillColor: [239, 246, 255], textColor: [37, 99, 235], lineColor: [147, 197, 253], fontSize: 9.2, fontStyle: 'bold' },
    columnStyles: { 2: { halign: 'right' } },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const curY = ((doc as any).lastAutoTable?.finalY || y + 30) + 8;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(100, 116, 139);
  doc.text('Amount in Words', 12, curY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(amountInWordsINR(p.total_amount), 12, curY + 5, { maxWidth: 180 });

  if (p.remarks) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(`Remarks: ${String(p.remarks).replace(/₹\s*/g, 'Rs. ')}`, 12, curY + 14, { maxWidth: 180 });
  }

  doc.setDrawColor(203, 213, 225);
  doc.rect(142, 138, 56, 18);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Authorised Signatory', 170, 142.5, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.text(settings.company_name || 'Hussain Enterprise', 170, 153.5, { align: 'center' });

  doc.setFontSize(7.1);
  doc.setTextColor(100, 116, 139);
  doc.text(`Printed by: ${printedBy}  ·  ${settings.company_name || 'Hussain Enterprise'}`, 12, 287);
  doc.text(`Generated: ${formatDateTimeIN()}`, 198, 287, { align: 'right' });

  return doc;
}

export function downloadTablePdf(title: string, columns: string[], rows: Record<string, unknown>[], companyName = 'Hussain Enterprise'): void {
  const doc = new jsPDF({ orientation: columns.length > 6 ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text(companyName, 14, 15);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`${title}  ·  Generated ${formatDateTimeIN()}`, 14, 21);

  autoTable(doc, {
    startY: 26,
    head: [columns.map((c) => c.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()))],
    body: rows.map((r) => columns.map((c) => (r[c] === null || r[c] === undefined ? '' : String(r[c])))),
    styles: { fontSize: 7.5, cellPadding: 2 },
    headStyles: { fillColor: [37, 99, 235], textColor: [255, 255, 255] },
  });
  doc.save(`${title.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.pdf`);
}
