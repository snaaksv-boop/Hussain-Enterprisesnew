import React, { useState } from 'react';
import { Download, Printer, X } from 'lucide-react';
import type { Purchase } from '../types';
import { amountInWordsINR, formatDateIN, formatDateShortMonth, formatDateTimeIN, formatRs } from '../lib/format';
import { buildPurchasePdf } from '../lib/pdf';
import { Button } from './ui';

interface Props {
  open: boolean;
  purchase: Purchase | null;
  settings: Record<string, string>;
  printedBy: string;
  logoUrl?: string | null;
  onClose: () => void;
  onToast?: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const PurchasePreviewModal: React.FC<Props> = ({
  open,
  purchase,
  settings,
  printedBy,
  logoUrl,
  onClose,
  onToast,
}) => {
  const [busyPdf, setBusyPdf] = useState(false);

  if (!open || !purchase) return null;

  const isPo = purchase.doc_type === 'po';
  const items = purchase.items || [];

  const handleDownloadPdf = async () => {
    setBusyPdf(true);
    try {
      const pdf = await buildPurchasePdf({ purchase, settings, printedBy, logoUrl });
      pdf.save(`${purchase.ref_no.replace(/[/\\]/g, '_')}.pdf`);
      onToast?.('success', `${isPo ? 'Purchase Order' : 'Purchase Bill'} PDF downloaded.`);
    } catch (err) {
      onToast?.('error', (err as Error).message || 'Failed to generate PDF.');
    } finally {
      setBusyPdf(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-900/75 backdrop-blur-xs">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900 text-white px-4 py-2.5 border-b border-slate-700 no-print">
        <span className="font-display text-sm font-bold">
          {isPo ? 'Purchase Order Preview' : 'Purchase Bill Preview'} · {purchase.ref_no}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" size="sm" onClick={() => void handleDownloadPdf()} disabled={busyPdf}>
            <Download className="h-3.5 w-3.5" />
            {busyPdf ? 'Building PDF...' : 'Download PDF'}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" /> Print
          </Button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="Close preview"
          >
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

            {/* Blue Title Bar */}
            <div className="relative bg-[#2563EB] text-white px-4 py-2 flex items-center justify-center mb-3">
              <span className="font-display text-[13px] font-bold tracking-wide">
                {isPo ? 'PURCHASE ORDER' : 'PURCHASE BILL'} · {purchase.ref_no}
              </span>
              <span className="absolute right-4 text-[10.5px] font-medium">
                {formatDateShortMonth(purchase.purchase_date)}
              </span>
            </div>

            {/* Meta Grid */}
            <div className="grid grid-cols-4 border border-slate-200 mb-2">
              <div className="p-2 border-r border-slate-200">
                <p className="text-[9.5px] text-slate-500">{isPo ? 'PO No.' : 'Bill Ref No.'}</p>
                <p className="font-bold text-slate-900 mt-0.5 tabular-nums">{purchase.ref_no}</p>
              </div>
              <div className="p-2 border-r border-slate-200">
                <p className="text-[9.5px] text-slate-500">Date</p>
                <p className="font-bold text-slate-900 mt-0.5 tabular-nums">{formatDateIN(purchase.purchase_date)}</p>
              </div>
              <div className="p-2 border-r border-slate-200">
                <p className="text-[9.5px] text-slate-500">{isPo ? 'Status' : 'Supplier Invoice No.'}</p>
                <p className="font-bold text-slate-900 mt-0.5">
                  {isPo ? purchase.status || 'Ordered' : purchase.supplier_invoice_no || '—'}
                </p>
              </div>
              <div className="p-2">
                <p className="text-[9.5px] text-slate-500">Branch</p>
                <p className="font-bold text-slate-900 mt-0.5">{purchase.branch_name || purchase.branch_code || '—'}</p>
              </div>
            </div>

            {/* Supplier Box */}
            <div className="border border-slate-200 p-2.5 mb-3">
              <p className="text-[9.5px] text-slate-500">Supplier / Vendor</p>
              <p className="font-bold text-[12px] text-slate-900 uppercase mt-0.5">{purchase.supplier_name}</p>
              <p className="text-[10px] text-slate-600 mt-0.5">
                {[purchase.supplier_address, purchase.supplier_phone ? `Ph: ${purchase.supplier_phone}` : '', purchase.supplier_gstin ? `GSTIN: ${purchase.supplier_gstin}` : '']
                  .filter(Boolean)
                  .join('  |  ')}
              </p>
            </div>

            {/* Purchased Items Table */}
            <table className="w-full border-collapse border border-slate-200 mb-4">
              <thead>
                <tr className="bg-slate-50 text-slate-700 text-[10px]">
                  <th className="border border-slate-200 px-2 py-1.5 w-8 text-center">#</th>
                  <th className="border border-slate-200 px-2 py-1.5 text-left">Product / Description</th>
                  <th className="border border-slate-200 px-2 py-1.5 w-20 text-center">HSN</th>
                  <th className="border border-slate-200 px-2 py-1.5 w-20 text-right">Qty</th>
                  <th className="border border-slate-200 px-2 py-1.5 w-24 text-right">Unit Price</th>
                  <th className="border border-slate-200 px-2 py-1.5 w-14 text-right">GST</th>
                  <th className="border border-slate-200 px-2 py-1.5 w-24 text-right">Taxable</th>
                  <th className="border border-slate-200 px-2 py-1.5 w-24 text-right">Line Total</th>
                </tr>
              </thead>
              <tbody>
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="border border-slate-200 px-3 py-6 text-center text-slate-400">
                      No line items recorded.
                    </td>
                  </tr>
                ) : (
                  items.map((it, idx) => (
                    <tr key={it.id ?? idx} className="text-slate-900">
                      <td className="border border-slate-200 px-2 py-1.5 text-center tabular-nums font-medium">{idx + 1}</td>
                      <td className="border border-slate-200 px-2 py-1.5 font-semibold">{it.title}</td>
                      <td className="border border-slate-200 px-2 py-1.5 text-center text-[10px] text-slate-600">{it.hsn_code || '—'}</td>
                      <td className="border border-slate-200 px-2 py-1.5 text-right tabular-nums">
                        {it.qty} {it.unit || 'Nos'}
                      </td>
                      <td className="border border-slate-200 px-2 py-1.5 text-right tabular-nums">{formatRs(it.rate)}</td>
                      <td className="border border-slate-200 px-2 py-1.5 text-right tabular-nums">{it.gst_rate}%</td>
                      <td className="border border-slate-200 px-2 py-1.5 text-right tabular-nums">
                        {formatRs(it.taxable_amount ?? it.qty * it.rate)}
                      </td>
                      <td className="border border-slate-200 px-2 py-1.5 text-right font-semibold tabular-nums">
                        {formatRs(it.line_total ?? it.qty * it.rate * (1 + it.gst_rate / 100))}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>

            {/* Summary */}
            <div className="grid grid-cols-12 gap-4 items-start">
              <div className="col-span-7 space-y-3">
                <div>
                  <p className="text-[9.5px] text-slate-500">Amount in Words</p>
                  <p className="font-bold text-slate-900 mt-0.5">{amountInWordsINR(purchase.grand_total)}</p>
                </div>
                {purchase.notes && (
                  <div className="text-[9.5px] text-slate-600">
                    <p className="font-bold text-slate-700 mb-0.5">Notes / Remarks:</p>
                    <p className="whitespace-pre-line leading-relaxed">{purchase.notes}</p>
                  </div>
                )}
              </div>

              <div className="col-span-5">
                <table className="w-full border-collapse border border-slate-200 text-[10.5px]">
                  <tbody>
                    <tr>
                      <td className="border border-slate-200 px-2.5 py-1.5 text-slate-600">Taxable Value</td>
                      <td className="border border-slate-200 px-2.5 py-1.5 text-right tabular-nums">{formatRs(purchase.taxable_amount)}</td>
                    </tr>
                    <tr>
                      <td className="border border-slate-200 px-2.5 py-1.5 text-slate-600">CGST</td>
                      <td className="border border-slate-200 px-2.5 py-1.5 text-right tabular-nums">{formatRs(purchase.cgst_amount)}</td>
                    </tr>
                    <tr>
                      <td className="border border-slate-200 px-2.5 py-1.5 text-slate-600">SGST</td>
                      <td className="border border-slate-200 px-2.5 py-1.5 text-right tabular-nums">{formatRs(purchase.sgst_amount)}</td>
                    </tr>
                    <tr className="bg-blue-50 font-bold text-slate-900">
                      <td className="border border-slate-200 px-2.5 py-2 text-[#2563EB]">Grand Total</td>
                      <td className="border border-slate-200 px-2.5 py-2 text-right tabular-nums">{formatRs(purchase.grand_total)}</td>
                    </tr>
                    {!isPo && (
                      <>
                        <tr>
                          <td className="border border-slate-200 px-2.5 py-1.5 text-slate-600">Paid Amount</td>
                          <td className="border border-slate-200 px-2.5 py-1.5 text-right tabular-nums text-emerald-700">{formatRs(purchase.paid_amount)}</td>
                        </tr>
                        <tr className="bg-blue-50/60 font-bold">
                          <td className="border border-slate-200 px-2.5 py-1.5 text-[#2563EB]">Balance Payable</td>
                          <td className="border border-slate-200 px-2.5 py-1.5 text-right tabular-nums text-slate-900">{formatRs(purchase.balance_amount)}</td>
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
