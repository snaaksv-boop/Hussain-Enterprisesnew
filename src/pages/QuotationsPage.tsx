import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Eye, Pencil, Copy, ArrowRightCircle, Trash2, Search, Download } from 'lucide-react';
import type { AuthUser, BankAccount, Quotation } from '../types';
import { apiFetch } from '../lib/api';
import { formatDateIN, formatINR } from '../lib/format';
import { buildQuotationPdf } from '../lib/pdf';
import { Button, Card, ConfirmModal, EmptyState, SectionTitle, StatusText, inputCls } from '../components/ui';
import { DocumentPreviewModal } from '../components/DocumentPreviewModal';

interface Props {
  user: AuthUser;
  branchId: string;
  settings: Record<string, string>;
  banks: BankAccount[];
  logoUrl: string | null;
  onCreateNew: () => void;
  onEdit: (id: number) => void;
  onConverted: () => void;
  toast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const QuotationsPage: React.FC<Props> = ({
  user,
  branchId,
  settings,
  banks,
  logoUrl,
  onCreateNew,
  onEdit,
  onConverted,
  toast,
}) => {
  const [rows, setRows] = useState<Quotation[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('All');
  const [search, setSearch] = useState('');
  const [preview, setPreview] = useState<Quotation | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Quotation | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ quotations: Quotation[] }>('/api/quotations', {
        params: { branch_id: branchId, status: status !== 'All' ? status : undefined },
      });
      setRows(res.quotations || []);
    } catch (err) {
      toast('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [branchId, status, toast]);

  useEffect(() => { void load(); }, [load]);

  const openPreview = async (id: number) => {
    try {
      const res = await apiFetch<{ quotation: Quotation }>(`/api/quotations/${id}`);
      setPreview(res.quotation);
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const handleDownloadPdf = async (id: number) => {
    try {
      const res = await apiFetch<{ quotation: Quotation }>(`/api/quotations/${id}`);
      const pdf = await buildQuotationPdf({ quotation: res.quotation, settings, banks, printedBy: user.name, logoUrl });
      pdf.save(`${res.quotation.quote_no.replace(/[/\\]/g, '_')}.pdf`);
      toast('success', 'Quotation PDF downloaded.');
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const handleDuplicate = async (id: number) => {
    try {
      await apiFetch(`/api/quotations/${id}/duplicate`, { method: 'POST' });
      toast('success', 'Quotation duplicated.');
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const handleConvert = async (id: number) => {
    try {
      await apiFetch(`/api/quotations/${id}/convert`, { method: 'POST', body: {} });
      toast('success', 'Converted to Tax Invoice!');
      onConverted();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiFetch(`/api/quotations/${deleteTarget.id}`, { method: 'DELETE' });
      toast('success', 'Quotation moved to recycle bin.');
      setDeleteTarget(null);
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const filtered = rows.filter((q) => {
    if (!search.trim()) return true;
    const s = search.toLowerCase();
    return q.quote_no.toLowerCase().includes(s) || (q.customer_name || '').toLowerCase().includes(s);
  });

  return (
    <div className="space-y-4">
      <SectionTitle
        title="Quotations"
        subtitle="Manage Normal Items, Bundles & Editable Solar Combos with instant PDF and 1-click invoice conversion."
        right={
          <Button variant="primary" onClick={onCreateNew}>
            <Plus className="h-3.5 w-3.5" /> Create Quotation
          </Button>
        }
      />

      <Card className="p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {['All', 'Draft', 'Sent', 'Confirmed', 'Converted', 'Cancelled'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatus(st)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  status === st
                    ? 'bg-[#2563EB] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              className={`${inputCls} pl-8`}
              placeholder="Search quote no. or customer..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-400">Loading quotations...</div>
        ) : filtered.length === 0 ? (
          <EmptyState
            title="No quotations found"
            subtitle="Create your first solar quotation with Normal Items, Bundles, or Combos."
            action={<Button variant="primary" onClick={onCreateNew}><Plus className="h-3.5 w-3.5" /> Create Quotation</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Quote No.</th>
                  <th className="px-4 py-3 text-left font-semibold">Date</th>
                  <th className="px-4 py-3 text-left font-semibold">Customer</th>
                  <th className="px-4 py-3 text-left font-semibold">Branch</th>
                  <th className="px-4 py-3 text-right font-semibold">Total</th>
                  <th className="px-4 py-3 text-right font-semibold">Advance</th>
                  <th className="px-4 py-3 text-left font-semibold">Status</th>
                  <th className="px-4 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((q) => (
                  <tr key={q.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-semibold text-[#2563EB] tabular-nums">{q.quote_no}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300 tabular-nums">{formatDateIN(q.quote_date)}</td>
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{q.customer_name}</td>
                    <td className="px-4 py-3 text-slate-500">{q.branch_code}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatINR(q.grand_total)}</td>
                    <td className="px-4 py-3 text-right text-slate-600 dark:text-slate-300 tabular-nums">{formatINR(q.advance_amount)}</td>
                    <td className="px-4 py-3"><StatusText status={q.status} /></td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <Button variant="ghost" size="sm" onClick={() => void openPreview(q.id)} title="Preview">
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => void handleDownloadPdf(q.id)} title="Download PDF">
                          <Download className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => onEdit(q.id)} title="Edit">
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => void handleDuplicate(q.id)} title="Duplicate">
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                        {!q.converted_invoice_id && (
                          <Button variant="ghost" size="sm" onClick={() => void handleConvert(q.id)} title="Convert to Tax Invoice">
                            <ArrowRightCircle className="h-3.5 w-3.5 text-emerald-600" />
                          </Button>
                        )}
                        <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(q)} title="Delete">
                          <Trash2 className="h-3.5 w-3.5 text-red-500" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <DocumentPreviewModal
        open={Boolean(preview)}
        mode="quotation"
        quotation={preview}
        settings={settings}
        banks={banks}
        printedBy={user.name}
        logoUrl={logoUrl}
        onClose={() => setPreview(null)}
        onToast={toast}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Quotation"
        message={`Move quotation ${deleteTarget?.quote_no} to the recycle bin?`}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
