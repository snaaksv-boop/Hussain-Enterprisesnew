import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, Download, Truck, Plus, Trash2, CreditCard, RotateCcw, Search } from 'lucide-react';
import type { AuthUser, BankAccount, Branch, DeliveryChallan, Invoice } from '../types';
import { apiFetch } from '../lib/api';
import { formatDateIN, formatINR, todayISO } from '../lib/format';
import { buildInvoicePdf } from '../lib/pdf';
import { Button, Card, ConfirmModal, EmptyState, Field, Modal, SectionTitle, StatusText, inputCls } from '../components/ui';
import { SearchableSelect } from '../components/SearchableSelect';
import { DocumentPreviewModal } from '../components/DocumentPreviewModal';
import { DeliveryChallanPreviewModal } from '../components/DeliveryChallanPreviewModal';

interface Props {
  user: AuthUser;
  branchId: string;
  branches: Branch[];
  settings: Record<string, string>;
  banks: BankAccount[];
  logoUrl: string | null;
  onOpenChallans?: () => void;
  toast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const SalesPage: React.FC<Props> = ({
  user,
  branchId,
  settings,
  banks,
  logoUrl,
  toast,
}) => {
  const [tab, setTab] = useState<'invoices' | 'returns'>('invoices');
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [returns, setReturns] = useState<Array<{ id: number; return_no: string; invoice_no: string; customer_name: string; return_date: string; total_amount: number; reason: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [previewInv, setPreviewInv] = useState<Invoice | null>(null);
  const [previewChallan, setPreviewChallan] = useState<DeliveryChallan | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Invoice | null>(null);

  const [payInv, setPayInv] = useState<Invoice | null>(null);
  const [payAmount, setPayAmount] = useState(0);
  const [payMode, setPayMode] = useState('UPI');
  const [payBankId, setPayBankId] = useState<string>('');
  const [payRef, setPayRef] = useState('');

  const [retOpen, setRetOpen] = useState(false);
  const [retInvId, setRetInvId] = useState('');
  const [retAmt, setRetAmt] = useState(0);
  const [retReason, setRetReason] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [iRes, rRes] = await Promise.all([
        apiFetch<{ invoices: Invoice[] }>('/api/invoices', { params: { branch_id: branchId } }),
        apiFetch<{ returns: typeof returns }>('/api/sales-returns', { params: { branch_id: branchId } }),
      ]);
      setInvoices(iRes.invoices || []);
      setReturns(rRes.returns || []);
    } catch (err) {
      toast('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [branchId, toast]);

  useEffect(() => { void load(); }, [load]);

  const filteredInvoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return invoices;
    return invoices.filter(
      (inv) =>
        (inv.invoice_no || '').toLowerCase().includes(q) ||
        (inv.customer_name || '').toLowerCase().includes(q) ||
        (inv.status || '').toLowerCase().includes(q),
    );
  }, [invoices, search]);

  const filteredReturns = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return returns;
    return returns.filter(
      (r) =>
        (r.return_no || '').toLowerCase().includes(q) ||
        (r.invoice_no || '').toLowerCase().includes(q) ||
        (r.customer_name || '').toLowerCase().includes(q),
    );
  }, [returns, search]);

  const invoiceOptions = useMemo(
    () =>
      invoices.map((inv) => ({
        value: String(inv.id),
        label: `${inv.invoice_no} — ${inv.customer_name || 'Customer'}`,
        sublabel: `${formatDateIN(inv.invoice_date)} · ${inv.status}`,
        rightLabel: formatINR(inv.grand_total, false),
        keywords: `${inv.invoice_no} ${inv.customer_name || ''}`,
      })),
    [invoices],
  );

  const openInvoicePreview = async (id: number) => {
    try {
      const res = await apiFetch<{ invoice: Invoice }>(`/api/invoices/${id}`);
      setPreviewInv(res.invoice);
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const downloadInvoicePdf = async (id: number) => {
    try {
      const res = await apiFetch<{ invoice: Invoice }>(`/api/invoices/${id}`);
      const pdf = await buildInvoicePdf({ invoice: res.invoice, settings, banks, printedBy: user.name, logoUrl });
      pdf.save(`${res.invoice.invoice_no.replace(/[/\\]/g, '_')}.pdf`);
      toast('success', 'Tax Invoice PDF downloaded.');
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const generateChallan = async (invoiceId: number) => {
    try {
      const res = await apiFetch<{ challan: DeliveryChallan; already_existed?: boolean }>(`/api/delivery-challans/from-invoice/${invoiceId}`, { method: 'POST' });
      setPreviewChallan(res.challan);
      toast('success', res.already_existed ? `Opened existing challan ${res.challan.challan_no}.` : `Delivery Challan ${res.challan.challan_no} created.`);
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const viewChallan = async (challanId: number) => {
    try {
      const res = await apiFetch<{ challan: DeliveryChallan }>(`/api/delivery-challans/${challanId}`);
      setPreviewChallan(res.challan);
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const handleRecordPayment = async () => {
    if (!payInv || payAmount <= 0) return;
    try {
      await apiFetch('/api/payments', {
        method: 'POST',
        body: {
          branch_id: payInv.branch_id,
          direction: 'in',
          party_type: 'customer',
          party_id: payInv.customer_id,
          party_name: payInv.customer_name || 'Customer',
          invoice_id: payInv.id,
          ref_no: payInv.invoice_no,
          payment_date: todayISO(),
          remarks: `Payment against ${payInv.invoice_no}`,
          splits: [{ mode: payMode, amount: payAmount, bank_account_id: payBankId ? Number(payBankId) : null, transaction_id: payRef }],
        },
      });
      toast('success', 'Payment recorded.');
      setPayInv(null);
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const handleSalesReturn = async () => {
    if (!retInvId || retAmt <= 0 || !retReason.trim()) return;
    try {
      await apiFetch('/api/sales-returns', {
        method: 'POST',
        body: { invoice_id: Number(retInvId), return_date: todayISO(), total_amount: retAmt, reason: retReason.trim() },
      });
      toast('success', 'Sales return recorded.');
      setRetOpen(false);
      setRetAmt(0);
      setRetReason('');
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiFetch(`/api/invoices/${deleteTarget.id}`, { method: 'DELETE' });
      toast('success', 'Invoice moved to recycle bin.');
      setDeleteTarget(null);
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  return (
    <div className="space-y-4">
      <SectionTitle
        title="Sales & Invoices"
        subtitle="Track tax invoices and record internal payments. Printed Tax Invoices strictly omit payment details."
        right={
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => setTab(tab === 'invoices' ? 'returns' : 'invoices')}>
              <RotateCcw className="h-3.5 w-3.5" /> {tab === 'invoices' ? `Returns (${returns.length})` : 'View Invoices'}
            </Button>
            {tab === 'returns' && (
              <Button variant="primary" size="sm" onClick={() => setRetOpen(true)}>
                <Plus className="h-3.5 w-3.5" /> Add Return
              </Button>
            )}
          </div>
        }
      />

      <div className="relative max-w-sm">
        <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          className={`${inputCls} pl-8`}
          placeholder={tab === 'invoices' ? 'Search customer or invoice no...' : 'Search customer, return or invoice no...'}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {tab === 'invoices' ? (
        <Card className="overflow-hidden">
          {loading ? (
            <div className="p-8 text-center text-xs text-slate-400">Loading invoices...</div>
          ) : invoices.length === 0 ? (
            <EmptyState title="No invoices yet" subtitle="Convert a confirmed quotation into a Tax Invoice to get started." />
          ) : filteredInvoices.length === 0 ? (
            <EmptyState title="No matching invoices" subtitle="Try a different customer name or invoice number." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-4 py-3 text-left font-semibold">Invoice No.</th>
                    <th className="px-4 py-3 text-left font-semibold">Date</th>
                    <th className="px-4 py-3 text-left font-semibold">Customer</th>
                    <th className="px-4 py-3 text-right font-semibold">Total</th>
                    <th className="px-4 py-3 text-right font-semibold">Paid</th>
                    <th className="px-4 py-3 text-right font-semibold">Balance</th>
                    <th className="px-4 py-3 text-left font-semibold">Status</th>
                    <th className="px-4 py-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredInvoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3 font-semibold text-[#2563EB] tabular-nums">{inv.invoice_no}</td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300 tabular-nums">{formatDateIN(inv.invoice_date)}</td>
                      <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{inv.customer_name}</td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatINR(inv.grand_total)}</td>
                      <td className="px-4 py-3 text-right text-emerald-700 dark:text-emerald-400 tabular-nums">{formatINR(inv.paid_amount)}</td>
                      <td className="px-4 py-3 text-right text-amber-700 dark:text-amber-400 tabular-nums">{formatINR(inv.balance_amount)}</td>
                      <td className="px-4 py-3"><StatusText status={inv.status} /></td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <Button variant="ghost" size="sm" onClick={() => void openInvoicePreview(inv.id)} title="Preview Tax Invoice (No Payment Details)">
                            <Eye className="h-3.5 w-3.5" />
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => void downloadInvoicePdf(inv.id)} title="Download Tax Invoice PDF">
                            <Download className="h-3.5 w-3.5" />
                          </Button>
                          {inv.challan_id ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => void viewChallan(inv.challan_id!)}
                              title={`View Delivery Challan ${inv.challan_no || ''}`}
                            >
                              <Eye className="h-3.5 w-3.5 text-[#2563EB]" /> View Challan
                            </Button>
                          ) : (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => void generateChallan(inv.id)}
                              title="Generate Delivery Challan"
                            >
                              <Truck className="h-3.5 w-3.5" /> Challan
                            </Button>
                          )}
                          {inv.balance_amount > 0.01 && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setPayInv(inv);
                                setPayAmount(inv.balance_amount);
                                setPayBankId(banks[0] ? String(banks[0].id) : '');
                                setPayRef('');
                              }}
                              title="Record Payment"
                            >
                              <CreditCard className="h-3.5 w-3.5 text-emerald-600" />
                            </Button>
                          )}
                          <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(inv)} title="Delete">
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
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Return No.</th>
                  <th className="px-4 py-3 text-left font-semibold">Invoice</th>
                  <th className="px-4 py-3 text-left font-semibold">Customer</th>
                  <th className="px-4 py-3 text-left font-semibold">Date</th>
                  <th className="px-4 py-3 text-left font-semibold">Reason</th>
                  <th className="px-4 py-3 text-right font-semibold">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredReturns.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 font-semibold">{r.return_no}</td>
                    <td className="px-4 py-3 text-[#2563EB]">{r.invoice_no}</td>
                    <td className="px-4 py-3">{r.customer_name}</td>
                    <td className="px-4 py-3 tabular-nums">{formatDateIN(r.return_date)}</td>
                    <td className="px-4 py-3 text-slate-500">{r.reason}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatINR(r.total_amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <DocumentPreviewModal
        open={Boolean(previewInv)}
        mode="invoice"
        invoice={previewInv}
        settings={settings}
        banks={banks}
        printedBy={user.name}
        logoUrl={logoUrl}
        onClose={() => setPreviewInv(null)}
        onToast={toast}
      />

      <DeliveryChallanPreviewModal
        open={Boolean(previewChallan)}
        challan={previewChallan}
        settings={settings}
        printedBy={user.name}
        logoUrl={logoUrl}
        onClose={() => setPreviewChallan(null)}
        onToast={toast}
      />

      <Modal open={Boolean(payInv)} title={`Record Payment · ${payInv?.invoice_no}`} onClose={() => setPayInv(null)}>
        <div className="space-y-3">
          <Field label="Amount (₹)" required>
            <input type="number" className={inputCls} value={payAmount} onChange={(e) => setPayAmount(Number(e.target.value))} />
          </Field>
          <Field label="Payment Mode">
            <select className={inputCls} value={payMode} onChange={(e) => setPayMode(e.target.value)}>
              {['Cash', 'UPI', 'Bank Transfer', 'NEFT', 'RTGS', 'IMPS', 'Cheque', 'Card'].map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </Field>
          {payMode !== 'Cash' && (
            <Field label="Bank Account">
              <select className={inputCls} value={payBankId} onChange={(e) => setPayBankId(e.target.value)}>
                {banks.map((b) => <option key={b.id} value={String(b.id)}>{b.bank_name} ({b.account_no.slice(-4)})</option>)}
              </select>
            </Field>
          )}
          <Field label="Transaction / Ref ID">
            <input className={inputCls} value={payRef} onChange={(e) => setPayRef(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setPayInv(null)}>Cancel</Button>
            <Button variant="primary" onClick={() => void handleRecordPayment()}>Save Payment</Button>
          </div>
        </div>
      </Modal>

      <Modal open={retOpen} title="Add Sales Return" onClose={() => setRetOpen(false)}>
        <div className="space-y-3">
          <Field label="Invoice" required>
            <SearchableSelect
              options={invoiceOptions}
              value={retInvId}
              onChange={setRetInvId}
              placeholder="Search invoice or customer..."
              searchPlaceholder="Search invoice no. or customer..."
              emptyText="No invoices found"
              allowClear
            />
          </Field>
          <Field label="Return Amount (₹)" required>
            <input type="number" className={inputCls} value={retAmt} onChange={(e) => setRetAmt(Number(e.target.value))} />
          </Field>
          <Field label="Reason" required>
            <input className={inputCls} value={retReason} onChange={(e) => setRetReason(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setRetOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => void handleSalesReturn()}>Record Return</Button>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Invoice"
        message={`Move invoice ${deleteTarget?.invoice_no} to the recycle bin?`}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
