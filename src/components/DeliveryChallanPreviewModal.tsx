import React, { useState } from 'react';
import { Download, Printer, Pencil, CheckCircle2, Truck, MessageCircle, X, XCircle } from 'lucide-react';
import type { DeliveryChallan } from '../types';
import { cleanPhoneForWhatsApp, formatDateShortMonth, formatDateTimeIN } from '../lib/format';
import { buildDeliveryChallanPdf } from '../lib/pdf';
import { Button } from './ui';

interface Props {
  open: boolean;
  challan: DeliveryChallan | null;
  settings: Record<string, string>;
  printedBy: string;
  logoUrl?: string | null;
  onClose: () => void;
  onEdit?: (challan: DeliveryChallan) => void;
  onStatusChange?: (id: number, status: 'Draft' | 'Dispatched' | 'Delivered' | 'Cancelled') => void;
  onToast?: (type: 'success' | 'error' | 'info', msg: string) => void;
}

/**
 * Exact A4 HTML replica of HE-DC/2026-27/12/3097 Delivery Challan.
 * Strictly zero prices, zero GST, zero payments. Shows diagonal DRAFT watermark when status === 'Draft'.
 */
export const DeliveryChallanPreviewModal: React.FC<Props> = ({
  open,
  challan,
  settings,
  printedBy,
  logoUrl,
  onClose,
  onEdit,
  onStatusChange,
  onToast,
}) => {
  const [busyPdf, setBusyPdf] = useState(false);

  if (!open || !challan) return null;

  const handleDownloadPdf = async () => {
    setBusyPdf(true);
    try {
      const pdf = await buildDeliveryChallanPdf({ challan, settings, printedBy, logoUrl });
      pdf.save(`${challan.challan_no.replace(/[/\\]/g, '_')}.pdf`);
      onToast?.('success', 'Delivery Challan PDF downloaded.');
    } catch (err) {
      onToast?.('error', (err as Error).message || 'Failed to generate PDF.');
    } finally {
      setBusyPdf(false);
    }
  };

  const waPhone = cleanPhoneForWhatsApp(challan.customer_phone);
  const waText = encodeURIComponent(
    `Delivery Challan: ${challan.challan_no}\nCustomer: ${challan.customer_name}\nDate: ${formatDateShortMonth(challan.challan_date)}\nStatus: ${challan.status}${challan.vehicle_no ? `\nVehicle: ${challan.vehicle_no}` : ''}`,
  );

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-900/75 backdrop-blur-xs">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900 text-white px-4 py-2.5 border-b border-slate-700 no-print">
        <div className="flex items-center gap-2.5">
          <span className="font-display text-sm font-bold">
            Delivery Challan · {challan.challan_no}
          </span>
          <span className="text-[11px] font-semibold text-slate-300">({challan.status})</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onStatusChange && challan.status === 'Draft' && (
            <Button variant="secondary" size="sm" onClick={() => onStatusChange(challan.id, 'Dispatched')}>
              <Truck className="h-3.5 w-3.5" /> Mark Dispatched
            </Button>
          )}
          {onStatusChange && challan.status === 'Dispatched' && (
            <Button variant="secondary" size="sm" onClick={() => onStatusChange(challan.id, 'Delivered')}>
              <CheckCircle2 className="h-3.5 w-3.5" /> Mark Delivered
            </Button>
          )}
          {onStatusChange && challan.status !== 'Cancelled' && (
            <Button variant="danger" size="sm" onClick={() => onStatusChange(challan.id, 'Cancelled')}>
              <XCircle className="h-3.5 w-3.5" /> Cancel Challan
            </Button>
          )}
          {onEdit && (
            <Button variant="secondary" size="sm" onClick={() => onEdit(challan)}>
              <Pencil className="h-3.5 w-3.5" /> Edit
            </Button>
          )}
          <Button variant="primary" size="sm" onClick={() => void handleDownloadPdf()} disabled={busyPdf}>
            <Download className="h-3.5 w-3.5" />
            {busyPdf ? 'Building PDF...' : 'Download PDF'}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" /> Print
          </Button>
          {waPhone && (
            <a
              href={`https://wa.me/${waPhone}?text=${waText}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
            >
              <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
            </a>
          )}
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Scrollable A4 Document */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-8">
        <div className="print-only-root relative mx-auto w-full max-w-[210mm] min-h-[297mm] bg-white text-slate-900 shadow-2xl p-[12mm] flex flex-col justify-between overflow-hidden">
          {/* Light Hussain Enterprises Logo Watermark (replaces DRAFT text) */}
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
            <div className="relative bg-[#2563EB] text-white px-4 py-2 flex items-center justify-center mb-3.5">
              <span className="font-display text-[13px] font-bold tracking-wide">
                DELIVERY CHALLAN · {challan.challan_no}
              </span>
              <span className="absolute right-4 text-[10.5px] font-medium">
                {formatDateShortMonth(challan.challan_date)}
              </span>
            </div>

            {/* Meta Box Row 1: 4 columns */}
            <div className="grid grid-cols-4 border border-slate-300 mb-2.5 text-[11px] bg-transparent">
              <div className="p-2.5 border-r border-slate-300">
                <p className="text-[9.5px] text-slate-500">Challan No.</p>
                <p className="font-bold text-slate-900 mt-1 tabular-nums">{challan.challan_no}</p>
              </div>
              <div className="p-2.5 border-r border-slate-300">
                <p className="text-[9.5px] text-slate-500">Date</p>
                <p className="font-bold text-slate-900 mt-1 tabular-nums">{formatDateShortMonth(challan.challan_date)}</p>
              </div>
              <div className="p-2.5 border-r border-slate-300">
                <p className="text-[9.5px] text-slate-500">Dispatch Date</p>
                <p className="font-bold text-slate-900 mt-1 tabular-nums">
                  {challan.dispatch_date ? formatDateShortMonth(challan.dispatch_date) : '—'}
                </p>
              </div>
              <div className="p-2.5">
                <p className="text-[9.5px] text-slate-500">Vehicle No.</p>
                <p className="font-bold text-slate-900 mt-1">{challan.vehicle_no || '—'}</p>
              </div>
            </div>

            {/* Meta Box Row 2: 2 columns */}
            <div className="grid grid-cols-2 gap-2.5 mb-2.5 text-[11px]">
              <div className="border border-slate-300 p-2.5 min-h-[58px]">
                <p className="text-[9.5px] text-slate-500">Bill To / Customer</p>
                <p className="font-bold text-[12px] text-slate-900 uppercase mt-1">{challan.customer_name}</p>
              </div>
              <div className="border border-slate-300 p-2.5 min-h-[58px]">
                <p className="text-[9.5px] text-slate-500">Deliver To / Address</p>
                <p className="text-slate-800 mt-1">{challan.deliver_to_address || '—'}</p>
              </div>
            </div>

            {/* Meta Box Row 3: Driver / Transport */}
            <div className="border border-slate-300 p-2.5 mb-4 text-[11px]">
              <p className="text-[9.5px] text-slate-500">Driver / Transport</p>
              <div className="flex items-center justify-between font-bold text-slate-900 mt-1">
                <span>{challan.driver_name || '—'}</span>
                <span>{challan.transport_name || '—'}</span>
              </div>
            </div>

            {/* Line Items Table — STRICTLY #, Description, HSN / SAC, Qty */}
            <table className="w-full border-collapse border border-slate-300 text-[11.5px] bg-transparent">
              <thead>
                <tr className="bg-slate-100/90 text-slate-900 text-[11px] font-bold">
                  <th className="border border-slate-300 px-2.5 py-2.5 w-11 text-center">#</th>
                  <th className="border border-slate-300 px-2.5 py-2.5 text-left">Description</th>
                  <th className="border border-slate-300 px-2.5 py-2.5 w-40 text-left">HSN / SAC</th>
                  <th className="border border-slate-300 px-2.5 py-2.5 w-20 text-right">Qty</th>
                </tr>
              </thead>
              <tbody>
                {(challan.items || []).map((item, idx) => (
                  <React.Fragment key={idx}>
                    <tr className="font-bold text-slate-900">
                      <td className="border border-slate-300 px-2.5 py-2.5 text-center tabular-nums">{idx + 1}</td>
                      <td className="border border-slate-300 px-2.5 py-2.5">{item.title}</td>
                      <td className="border border-slate-300 px-2.5 py-2.5 font-semibold text-slate-800 tabular-nums">
                        {item.hsn_code || '—'}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2.5 text-right tabular-nums">{item.qty}</td>
                    </tr>
                    {(item.child_items || []).map((ch, cidx) => (
                      <tr key={`${idx}-${cidx}`} className="text-slate-900">
                        <td className="border border-slate-300 px-2.5 py-2 text-center text-[10px] text-slate-500 tabular-nums">
                          {cidx + 1}
                        </td>
                        <td className="border border-slate-300 pl-6 pr-2.5 py-2 font-medium text-slate-900">
                          {ch.item_name}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-2 text-slate-700 tabular-nums">
                          {ch.hsn_code || '—'}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-2 text-right font-semibold text-slate-900 tabular-nums">
                          {ch.qty}
                        </td>
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>

          {/* Dual Signature Boxes & Footer */}
          <div className="relative z-10 mt-10 pt-4">
            <div className="grid grid-cols-2 gap-4 mb-4">
              <div className="border border-slate-200 bg-slate-50 px-5 py-3 text-center">
                <p className="text-[10.5px] font-bold text-slate-700">Dispatched by (seal &amp; sign)</p>
                <div className="h-11 border-b border-slate-300 my-1.5" />
                <p className="text-[9.5px] text-slate-500">Name &amp; Stamp</p>
              </div>
              <div className="border border-slate-200 bg-slate-50 px-5 py-3 text-center">
                <p className="text-[10.5px] font-bold text-slate-700">Received by (seal &amp; sign)</p>
                <div className="h-11 border-b border-slate-300 my-1.5" />
                <p className="text-[9.5px] text-slate-500">Name &amp; Stamp</p>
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
