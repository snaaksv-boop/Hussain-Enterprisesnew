import React, { useEffect, useState } from 'react';
import { Download, Printer, MessageCircle, Mail, X } from 'lucide-react';
import type { BankAccount, Invoice, Quotation } from '../types';
import { amountInWordsINR, cleanPhoneForWhatsApp, formatDateIN, formatDateShortMonth, formatDateTimeIN, formatRs } from '../lib/format';
import { buildInvoicePdf, buildQuotationPdf, generateUpiQrDataUrl } from '../lib/pdf';
import { Button } from './ui';

interface Props {
  open: boolean;
  mode: 'quotation' | 'invoice';
  quotation?: Quotation | null;
  invoice?: Invoice | null;
  settings: Record<string, string>;
  banks: BankAccount[];
  printedBy: string;
  logoUrl?: string | null;
  onClose: () => void;
  onToast?: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const DocumentPreviewModal: React.FC<Props> = ({
  open,
  mode,
  quotation,
  invoice,
  settings,
  banks,
  printedBy,
  logoUrl,
  onClose,
  onToast,
}) => {
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [busyPdf, setBusyPdf] = useState(false);

  const isQuote = mode === 'quotation';
  const docNo = isQuote ? quotation?.quote_no : invoice?.invoice_no;
  const docDate = isQuote ? quotation?.quote_date : invoice?.invoice_date;
  const custName = isQuote ? quotation?.customer_name : invoice?.customer_name;
  const custAddr = isQuote ? quotation?.customer_address : invoice?.customer_address;
  const custPhone = isQuote ? quotation?.customer_phone : invoice?.customer_phone;
  const custEmail = isQuote ? quotation?.customer_email : invoice?.customer_email;
  const custGstin = isQuote ? quotation?.customer_gstin : invoice?.customer_gstin;
  const items = (isQuote ? quotation?.items : invoice?.items) || [];
  const grandTotal = (isQuote ? quotation?.grand_total : invoice?.grand_total) || 0;
  const taxableAmount = (isQuote ? quotation?.taxable_amount : invoice?.taxable_amount) || 0;
  const taxType = (isQuote ? quotation?.tax_type : invoice?.tax_type) || 'cgst_sgst';
  const cgst = (isQuote ? quotation?.cgst_amount : invoice?.cgst_amount) || 0;
  const sgst = (isQuote ? quotation?.sgst_amount : invoice?.sgst_amount) || 0;
  const igst = (isQuote ? quotation?.igst_amount : invoice?.igst_amount) || 0;
  const overallDisc = (isQuote ? quotation?.overall_discount_amount : invoice?.overall_discount_amount) || 0;
  const transport = (isQuote ? quotation?.transport_charge : invoice?.transport_charge) || 0;
  const install = (isQuote ? quotation?.installation_charge : invoice?.installation_charge) || 0;
  const other = (isQuote ? quotation?.other_charge : invoice?.other_charge) || 0;
  const adjustment = (isQuote ? quotation?.manual_adjustment : invoice?.manual_adjustment) || 0;
  const termsText = (isQuote ? quotation?.terms_text : invoice?.terms_text) || '';

  const bank = banks.find((b) => b.show_on_quote) || banks[0];

  useEffect(() => {
    if (!open || !isQuote || !quotation) {
      setQrUrl(null);
      return;
    }
    const upi = bank?.upi_id || settings.upi_id || '';
    if (!upi) return;
    const amt = quotation.balance_payable > 0 ? quotation.balance_payable : quotation.grand_total;
    void generateUpiQrDataUrl(upi, bank?.account_name || settings.company_name || 'Hussain Enterprise', amt, quotation.quote_no).then(setQrUrl);
  }, [open, isQuote, quotation, bank, settings]);

  if (!open) return null;
  if (isQuote && !quotation) return null;
  if (!isQuote && !invoice) return null;

  const handleDownloadPdf = async () => {
    setBusyPdf(true);
    try {
      if (isQuote && quotation) {
        const pdf = await buildQuotationPdf({ quotation, settings, banks, printedBy, logoUrl });
        pdf.save(`${quotation.quote_no.replace(/[/\\]/g, '_')}.pdf`);
      } else if (!isQuote && invoice) {
        const pdf = await buildInvoicePdf({ invoice, settings, banks, printedBy, logoUrl });
        pdf.save(`${invoice.invoice_no.replace(/[/\\]/g, '_')}.pdf`);
      }
      onToast?.('success', 'PDF downloaded successfully.');
    } catch (err) {
      onToast?.('error', (err as Error).message || 'Failed to generate PDF.');
    } finally {
      setBusyPdf(false);
    }
  };

  const waPhone = cleanPhoneForWhatsApp(custPhone);
  const shareText = encodeURIComponent(
    `${isQuote ? 'Quotation' : 'Tax Invoice'} ${docNo}\nFrom: ${settings.company_name || 'Hussain Enterprise'}\nCustomer: ${custName}\nDate: ${formatDateShortMonth(docDate)}\nTotal: ${formatRs(grandTotal)}`,
  );

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-900/75 backdrop-blur-xs">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900 text-white px-4 py-2.5 border-b border-slate-700 no-print">
        <div className="flex items-center gap-3">
          <span className="font-display text-sm font-bold">
            {isQuote ? 'Quotation Preview' : 'Tax Invoice Preview'} · {docNo}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" size="sm" onClick={() => void handleDownloadPdf()} disabled={busyPdf}>
            <Download className="h-3.5 w-3.5" />
            {busyPdf ? 'Building PDF...' : 'Download PDF'}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" /> Print
          </Button>
          {waPhone && (
            <a
              href={`https://wa.me/${waPhone}?text=${shareText}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
            >
              <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
            </a>
          )}
          {custEmail && (
            <a
              href={`mailto:${custEmail}?subject=${encodeURIComponent(`${isQuote ? 'Quotation' : 'Tax Invoice'} ${docNo}`)}&body=${shareText}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              <Mail className="h-3.5 w-3.5" /> Email
            </a>
          )}
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Scrollable A4 Document */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-8">
        <div className="print-only-root relative mx-auto w-full max-w-[210mm] min-h-[297mm] bg-white text-slate-900 shadow-2xl p-[12mm] flex flex-col justify-between text-[11px] leading-snug overflow-hidden">
          {/* Light Hussain Enterprise Logo Watermark */}
          <div className="pointer-events-none select-none absolute print:fixed inset-0 flex items-center justify-center z-0">
            <img
              src={logoUrl || '/assets/he-logo.jpg'}
              alt=""
              aria-hidden="true"
              className="w-[105mm] max-w-[70%] h-auto object-contain opacity-[0.07]"
            />
          </div>

          <div className="relative z-10">
            {/* Header */}
            <div className="flex items-start justify-between gap-4 pb-3">
              <img
                src={logoUrl || '/assets/he-logo.jpg'}
                alt={settings.company_name || 'Hussain Enterprise'}
                className="h-16 w-auto object-contain"
              />
              <div className="text-right text-[10.5px] text-slate-600 leading-relaxed">
                <p className="text-[14px] font-bold text-slate-900">
                  {settings.company_name || 'Hussain Enterprise'}
                </p>
                <p>{settings.company_address || 'Rangagorah Huz, PO: Haibargaon, Nagaon, Assam, India, PIN: 782002'}</p>
                <p>Phone: {settings.company_phone || '+91 9365647772'}</p>
                <p>{settings.company_email || 'info@hussainenterprise.cloud'}</p>
                <p>{settings.company_website || 'erp.hussainenterprise.cloud'}</p>
                <p className="font-semibold text-slate-800">GSTIN: {settings.company_gstin || '18ADBPH0771R2Z6'}</p>
              </div>
            </div>

            {/* Blue Heading Bar */}
            <div className="relative bg-[#2563EB] text-white px-4 py-2 flex items-center justify-center mb-3">
              <span className="font-display text-[13px] font-bold tracking-wide">
                {isQuote ? 'QUOTATION' : 'TAX INVOICE'} · {docNo}
              </span>
              <span className="absolute right-4 text-[10.5px] font-medium">
                {formatDateShortMonth(docDate)}
              </span>
            </div>

            {/* Metadata Row */}
            {isQuote && quotation ? (
              <div className="grid grid-cols-4 border border-slate-200 mb-2">
                <div className="p-2 border-r border-slate-200">
                  <p className="text-[9.5px] text-slate-500">Quotation No.</p>
                  <p className="font-bold text-slate-900 mt-0.5 tabular-nums">{quotation.quote_no}</p>
                </div>
                <div className="p-2 border-r border-slate-200">
                  <p className="text-[9.5px] text-slate-500">Date</p>
                  <p className="font-bold text-slate-900 mt-0.5 tabular-nums">{formatDateIN(quotation.quote_date)}</p>
                </div>
                <div className="p-2 border-r border-slate-200">
                  <p className="text-[9.5px] text-slate-500">Valid Until</p>
                  <p className="font-bold text-slate-900 mt-0.5 tabular-nums">{quotation.valid_until ? formatDateIN(quotation.valid_until) : '—'}</p>
                </div>
                <div className="p-2">
                  <p className="text-[9.5px] text-slate-500">Expected Delivery</p>
                  <p className="font-bold text-slate-900 mt-0.5 tabular-nums">{quotation.expected_delivery ? formatDateIN(quotation.expected_delivery) : '—'}</p>
                </div>
              </div>
            ) : (
              /* Tax Invoice Meta — strictly NO payment status */
              <div className="grid grid-cols-3 border border-slate-200 mb-2">
                <div className="p-2 border-r border-slate-200">
                  <p className="text-[9.5px] text-slate-500">Invoice No.</p>
                  <p className="font-bold text-slate-900 mt-0.5 tabular-nums">{invoice?.invoice_no}</p>
                </div>
                <div className="p-2 border-r border-slate-200">
                  <p className="text-[9.5px] text-slate-500">Invoice Date</p>
                  <p className="font-bold text-slate-900 mt-0.5 tabular-nums">{formatDateIN(invoice?.invoice_date)}</p>
                </div>
                <div className="p-2">
                  <p className="text-[9.5px] text-slate-500">Reference Quote</p>
                  <p className="font-bold text-slate-900 mt-0.5 tabular-nums">{invoice?.quote_no || '—'}</p>
                </div>
              </div>
            )}

            {/* Customer Box */}
            <div className="border border-slate-200 p-2.5 mb-3">
              <p className="text-[9.5px] text-slate-500">Bill To / Customer</p>
              <p className="font-bold text-[12px] text-slate-900 uppercase mt-0.5">{custName}</p>
              <p className="text-[10px] text-slate-600 mt-0.5">
                {[custAddr, custPhone ? `Ph: ${custPhone}` : '', custGstin ? `GSTIN: ${custGstin}` : '']
                  .filter(Boolean)
                  .join('  |  ')}
              </p>
            </div>

            {/* Line Items Table */}
            <table className="w-full border-collapse border border-slate-200 mb-4">
              <thead>
                <tr className="bg-slate-50 text-slate-600 text-[10px]">
                  <th className="border border-slate-200 px-2 py-1.5 w-8 text-center">#</th>
                  <th className="border border-slate-200 px-2 py-1.5 text-left">Description</th>
                  <th className="border border-slate-200 px-2 py-1.5 w-20 text-center">
                    {isQuote ? 'Type' : 'HSN / SAC'}
                  </th>
                  <th className="border border-slate-200 px-2 py-1.5 w-20 text-right">Qty</th>
                  <th className="border border-slate-200 px-2 py-1.5 w-24 text-right">Rate</th>
                  <th className="border border-slate-200 px-2 py-1.5 w-14 text-right">GST</th>
                  <th className="border border-slate-200 px-2 py-1.5 w-28 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item, idx) => (
                  <React.Fragment key={idx}>
                    <tr className="font-semibold text-slate-900">
                      <td className="border border-slate-200 px-2 py-1.5 text-center tabular-nums">{idx + 1}</td>
                      <td className="border border-slate-200 px-2 py-1.5">
                        <div>{item.title}</div>
                        {item.description && <div className="font-normal text-[9.5px] text-slate-500 mt-0.5">{item.description}</div>}
                      </td>
                      <td className="border border-slate-200 px-2 py-1.5 text-center text-[10px] font-medium text-slate-600">
                        {isQuote ? item.line_type.toUpperCase() : item.hsn_code || '—'}
                      </td>
                      <td className="border border-slate-200 px-2 py-1.5 text-right tabular-nums">
                        {item.qty} {item.unit}
                      </td>
                      <td className="border border-slate-200 px-2 py-1.5 text-right font-normal tabular-nums">
                        {formatRs(item.rate)}
                      </td>
                      <td className="border border-slate-200 px-2 py-1.5 text-right font-normal tabular-nums">
                        {item.gst_rate}%
                      </td>
                      <td className="border border-slate-200 px-2 py-1.5 text-right tabular-nums">
                        {formatRs(item.line_total ?? item.qty * item.rate)}
                      </td>
                    </tr>
                    {(item.child_items || []).map((ch, cidx) => (
                      <tr key={`${idx}-${cidx}`} className="text-[10px] text-slate-600">
                        <td className="border border-slate-200 px-2 py-1" />
                        <td className="border border-slate-200 pl-6 pr-2 py-1">
                          {ch.item_name}
                          {ch.is_optional ? <span className="text-slate-400"> (Optional)</span> : null}
                        </td>
                        <td className="border border-slate-200 px-2 py-1 text-center text-slate-400">
                          {isQuote ? '' : ch.hsn_code || ''}
                        </td>
                        <td className="border border-slate-200 px-2 py-1 text-right tabular-nums">
                          {ch.qty} {ch.unit || 'Nos'}
                        </td>
                        <td className="border border-slate-200 px-2 py-1 text-right text-slate-400">—</td>
                        <td className="border border-slate-200 px-2 py-1" />
                        <td className="border border-slate-200 px-2 py-1 text-right text-slate-400">Incl.</td>
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>

            {/* Summary Split: Words + Bank/UPI (quote only) | Totals */}
            <div className="grid grid-cols-12 gap-4 items-start">
              <div className="col-span-7 space-y-3">
                <div>
                  <p className="text-[9.5px] text-slate-500">Amount in Words</p>
                  <p className="font-bold text-slate-900 mt-0.5">{amountInWordsINR(grandTotal)}</p>
                </div>

                {/* Bank & UPI QR shown only on Quotations — Tax Invoice strictly omits payment details */}
                {isQuote && bank && (
                  <div className="border border-slate-200 p-2.5 flex items-center justify-between gap-3">
                    <div className="text-[10px] leading-relaxed">
                      <p className="font-bold text-[#2563EB] text-[10px] mb-0.5">BANK &amp; UPI DETAILS</p>
                      <p className="font-semibold text-slate-900">{bank.bank_name} — {bank.account_name}</p>
                      <p>A/C: <span className="font-mono">{bank.account_no}</span> · IFSC: <span className="font-mono">{bank.ifsc}</span></p>
                      {bank.upi_id && <p>UPI: <span className="font-mono">{bank.upi_id}</span></p>}
                    </div>
                    {qrUrl && <img src={qrUrl} alt="UPI QR" className="h-16 w-16 shrink-0 border border-slate-200 p-0.5" />}
                  </div>
                )}

                {termsText && (
                  <div className="text-[9.5px] text-slate-600">
                    <p className="font-bold text-slate-700 mb-0.5">Terms &amp; Conditions:</p>
                    <p className="whitespace-pre-line leading-relaxed">{termsText}</p>
                  </div>
                )}
              </div>

              <div className="col-span-5">
                <table className="w-full border-collapse border border-slate-200 text-[10.5px]">
                  <tbody>
                    <tr>
                      <td className="border border-slate-200 px-2.5 py-1.5 text-slate-600">Taxable Value</td>
                      <td className="border border-slate-200 px-2.5 py-1.5 text-right tabular-nums">{formatRs(taxableAmount)}</td>
                    </tr>
                    {taxType === 'igst' ? (
                      <tr>
                        <td className="border border-slate-200 px-2.5 py-1.5 text-slate-600">IGST</td>
                        <td className="border border-slate-200 px-2.5 py-1.5 text-right tabular-nums">{formatRs(igst)}</td>
                      </tr>
                    ) : (
                      <>
                        <tr>
                          <td className="border border-slate-200 px-2.5 py-1.5 text-slate-600">CGST</td>
                          <td className="border border-slate-200 px-2.5 py-1.5 text-right tabular-nums">{formatRs(cgst)}</td>
                        </tr>
                        <tr>
                          <td className="border border-slate-200 px-2.5 py-1.5 text-slate-600">SGST</td>
                          <td className="border border-slate-200 px-2.5 py-1.5 text-right tabular-nums">{formatRs(sgst)}</td>
                        </tr>
                      </>
                    )}
                    {overallDisc > 0 && (
                      <tr>
                        <td className="border border-slate-200 px-2.5 py-1.5 text-slate-600">Discount</td>
                        <td className="border border-slate-200 px-2.5 py-1.5 text-right tabular-nums">- {formatRs(overallDisc)}</td>
                      </tr>
                    )}
                    {transport > 0 && (
                      <tr>
                        <td className="border border-slate-200 px-2.5 py-1.5 text-slate-600">Transportation</td>
                        <td className="border border-slate-200 px-2.5 py-1.5 text-right tabular-nums">{formatRs(transport)}</td>
                      </tr>
                    )}
                    {install > 0 && (
                      <tr>
                        <td className="border border-slate-200 px-2.5 py-1.5 text-slate-600">Installation</td>
                        <td className="border border-slate-200 px-2.5 py-1.5 text-right tabular-nums">{formatRs(install)}</td>
                      </tr>
                    )}
                    {other > 0 && (
                      <tr>
                        <td className="border border-slate-200 px-2.5 py-1.5 text-slate-600">Other Charges</td>
                        <td className="border border-slate-200 px-2.5 py-1.5 text-right tabular-nums">{formatRs(other)}</td>
                      </tr>
                    )}
                    {adjustment !== 0 && (
                      <tr>
                        <td className="border border-slate-200 px-2.5 py-1.5 text-slate-600">Round Off / Adj.</td>
                        <td className="border border-slate-200 px-2.5 py-1.5 text-right tabular-nums">{formatRs(adjustment)}</td>
                      </tr>
                    )}
                    <tr className="bg-blue-50 font-bold text-slate-900">
                      <td className="border border-slate-200 px-2.5 py-2 text-[#2563EB]">Grand Total</td>
                      <td className="border border-slate-200 px-2.5 py-2 text-right tabular-nums">{formatRs(grandTotal)}</td>
                    </tr>
                    {isQuote && quotation && quotation.advance_amount > 0 && (
                      <>
                        <tr>
                          <td className="border border-slate-200 px-2.5 py-1.5 text-slate-600">Advance Paid</td>
                          <td className="border border-slate-200 px-2.5 py-1.5 text-right tabular-nums">{formatRs(quotation.advance_amount)}</td>
                        </tr>
                        <tr className="font-bold">
                          <td className="border border-slate-200 px-2.5 py-1.5 text-slate-900">Balance Payable</td>
                          <td className="border border-slate-200 px-2.5 py-1.5 text-right tabular-nums">{formatRs(quotation.balance_payable)}</td>
                        </tr>
                      </>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Signature & Footer */}
          <div className="relative z-10 mt-8 pt-4">
            <div className="flex justify-end mb-4">
              <div className="w-56 border border-slate-200 bg-slate-50 px-3 py-2 text-center">
                <p className="text-[10px] font-bold text-slate-700">Authorised Signatory</p>
                <div className="h-9 border-b border-slate-300 my-1" />
                <p className="text-[9.5px] text-slate-500">{settings.company_name || 'Hussain Enterprise'}</p>
              </div>
            </div>
            <div className="flex items-center justify-between text-[9.5px] text-slate-500 border-t border-slate-200 pt-2">
              <span>Printed by: {printedBy}</span>
              <span>Generated on: {formatDateTimeIN()}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
