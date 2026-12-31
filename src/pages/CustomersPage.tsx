import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Pencil, BookOpen, MessageCircle, Search, PhoneCall, CheckCircle2, CreditCard, Trash2, Undo2 } from 'lucide-react';
import type { AuthUser, BankAccount, Branch, Customer } from '../types';
import { apiFetch } from '../lib/api';
import { cleanPhoneForWhatsApp, formatDateIN, formatINR, todayISO } from '../lib/format';
import { buildLedgerPdf } from '../lib/pdf';
import { Button, Card, ConfirmModal, Field, Modal, SectionTitle, SlideOver, StatusText, inputCls } from '../components/ui';

interface Props {
  user: AuthUser;
  branchId: string;
  branches: Branch[];
  companyName: string;
  settings?: Record<string, string>;
  logoUrl?: string | null;
  banks?: BankAccount[];
  onBanksChanged?: () => void;
  toast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

interface CustomerLedgerInvoice {
  id: number;
  invoice_no: string;
  invoice_date: string;
  grand_total: number;
  paid_amount: number;
  balance_amount: number;
  status: string;
}

interface CustomerLedgerResponse {
  customer: Customer;
  ledger: Array<{ date: string; ref: string; type: string; particulars: string; debit: number; credit: number; balance: number }>;
  closing_balance: number;
  total_billed?: number;
  total_received?: number;
  total_returns?: number;
  invoices?: CustomerLedgerInvoice[];
}

export const CustomersPage: React.FC<Props> = ({ user, branchId, branches, companyName, settings, logoUrl, banks = [], onBanksChanged, toast }) => {
  const [tab, setTab] = useState<'customers' | 'followups'>('customers');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [followups, setFollowups] = useState<Array<{ id: number; customer_name: string; customer_phone: string; followup_date: string; followup_time: string; mode: string; summary: string; status: string; assigned_to: string }>>([]);
  const [search, setSearch] = useState('');

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [form, setForm] = useState({ branch_id: branches[0]?.id || 1, name: '', company_name: '', phone: '', email: '', address: '', city: '', gstin: '', category: 'Retail', opening_balance: 0, notes: '' });

  const [ledgerData, setLedgerData] = useState<CustomerLedgerResponse | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [payDirection, setPayDirection] = useState<'in' | 'out'>('in');
  const [payInvoiceId, setPayInvoiceId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(todayISO());
  const [payMode, setPayMode] = useState('UPI');
  const [payBankId, setPayBankId] = useState('');
  const [payRef, setPayRef] = useState('');
  const [payRemarks, setPayRemarks] = useState('');
  const [paySaving, setPaySaving] = useState(false);

  const canDelete = user.is_super_admin || Boolean(user.permissions?.customers?.delete);
  const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null);

  const [fuOpen, setFuOpen] = useState(false);
  const [fuForm, setFuForm] = useState({ customer_id: 0, followup_date: todayISO(), followup_time: '11:00', mode: 'Call', summary: '' });

  const load = useCallback(async () => {
    try {
      const [cRes, fRes] = await Promise.all([
        apiFetch<{ customers: Customer[] }>('/api/customers', { params: { branch_id: branchId, search: search.trim() || undefined } }),
        apiFetch<{ followups: typeof followups }>('/api/followups', { params: { branch_id: branchId } }),
      ]);
      setCustomers(cRes.customers || []);
      setFollowups(fRes.followups || []);
    } catch (err) {
      toast('error', (err as Error).message);
    }
  }, [branchId, search, toast]);

  useEffect(() => { void load(); }, [load]);

  const openEdit = (c: Customer | null) => {
    setEditing(c);
    setForm(c ? { branch_id: c.branch_id, name: c.name, company_name: c.company_name, phone: c.phone, email: c.email, address: c.address, city: c.city, gstin: c.gstin, category: c.category, opening_balance: c.opening_balance, notes: c.notes } : { branch_id: branches[0]?.id || 1, name: '', company_name: '', phone: '', email: '', address: '', city: '', gstin: '', category: 'Retail', opening_balance: 0, notes: '' });
    setDrawerOpen(true);
  };

  const handleSave = async () => {
    if (!form.name.trim()) { toast('error', 'Customer name is required.'); return; }
    try {
      if (editing) {
        await apiFetch(`/api/customers/${editing.id}`, { method: 'PUT', body: form });
        toast('success', 'Customer updated.');
      } else {
        await apiFetch('/api/customers', { method: 'POST', body: form });
        toast('success', 'Customer added.');
      }
      setDrawerOpen(false);
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const handleDeleteCustomer = async () => {
    if (!deleteTarget) return;
    try {
      await apiFetch(`/api/customers/${deleteTarget.id}`, { method: 'DELETE' });
      toast('success', `Customer "${deleteTarget.name}" moved to Recycle Bin.`);
      if (ledgerData?.customer.id === deleteTarget.id) setLedgerData(null);
      setDeleteTarget(null);
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const openLedger = async (id: number, resetPay = true) => {
    try {
      const res = await apiFetch<CustomerLedgerResponse>(`/api/customers/${id}/ledger`);
      setLedgerData(res);
      if (resetPay) {
        setPayOpen(false);
        setPayDirection('in');
        setPayInvoiceId('');
        setPayAmount(res.closing_balance > 0 ? String(res.closing_balance) : '');
        setPayDate(todayISO());
        setPayMode('UPI');
        setPayBankId(banks[0] ? String(banks[0].id) : '');
        setPayRef('');
        setPayRemarks('');
      }
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const handleSubmitPayment = async () => {
    if (!ledgerData) return;
    const amt = Number(payAmount);
    if (!amt || amt <= 0) {
      toast('error', `Enter a valid ${payDirection === 'out' ? 'refund' : 'payment'} amount.`);
      return;
    }
    const isRefund = payDirection === 'out';
    const selectedInv = !isRefund ? (ledgerData.invoices || []).find((i) => String(i.id) === payInvoiceId) : undefined;
    setPaySaving(true);
    try {
      const res = await apiFetch<{ ok: boolean; allocated?: Array<{ ref_no: string; amount: number }> }>('/api/payments', {
        method: 'POST',
        body: {
          branch_id: ledgerData.customer.branch_id,
          direction: payDirection,
          party_type: 'customer',
          party_id: ledgerData.customer.id,
          party_name: ledgerData.customer.name,
          invoice_id: selectedInv ? selectedInv.id : null,
          ref_no: payRef.trim() || (selectedInv ? selectedInv.invoice_no : ''),
          payment_date: payDate || todayISO(),
          remarks:
            payRemarks.trim() ||
            (isRefund
              ? 'Advance / Payment Returned to Customer'
              : selectedInv
                ? `Payment received against ${selectedInv.invoice_no}`
                : 'Payment Received (On Account)'),
          splits: [
            {
              mode: payMode,
              amount: amt,
              bank_account_id: payMode !== 'Cash' && payBankId ? Number(payBankId) : null,
              transaction_id: payRef.trim(),
            },
          ],
        },
      });
      const adjList = res.allocated || [];
      if (isRefund) {
        toast('success', `Refund of ${formatINR(amt)} returned to ${ledgerData.customer.name} & ledger updated.`);
      } else if (!selectedInv && adjList.length > 0) {
        toast('success', `Payment received & auto-adjusted against ${adjList.map((a) => a.ref_no).join(', ')}.`);
      } else {
        toast('success', 'Payment received & ledger updated.');
      }
      setPayOpen(false);
      await openLedger(ledgerData.customer.id, true);
      void load();
      onBanksChanged?.();
    } catch (err) {
      toast('error', (err as Error).message);
    } finally {
      setPaySaving(false);
    }
  };

  const saveFollowup = async () => {
    if (!fuForm.customer_id) return;
    try {
      await apiFetch('/api/followups', { method: 'POST', body: fuForm });
      toast('success', 'Follow-up scheduled.');
      setFuOpen(false);
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const markDone = async (id: number) => {
    try {
      await apiFetch(`/api/followups/${id}`, { method: 'PATCH', body: { status: 'Done' } });
      toast('success', 'Follow-up marked done.');
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  return (
    <div className="space-y-4">
      <SectionTitle
        title="Customers & CRM"
        subtitle="Manage customer accounts, ledgers, WhatsApp follow-ups, and outstanding receivables."
        right={
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => { setFuForm({ ...fuForm, customer_id: customers[0]?.id || 0 }); setFuOpen(true); }}><PhoneCall className="h-3.5 w-3.5" /> Add Follow-up</Button>
            <Button variant="primary" size="sm" onClick={() => openEdit(null)}><Plus className="h-3.5 w-3.5" /> Add Customer</Button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1.5">
          {([['customers', `Customers (${customers.length})`], ['followups', `Follow-ups (${followups.length})`]] as const).map(([k, l]) => (
            <button key={k} type="button" onClick={() => setTab(k)} className={`rounded-lg px-3 py-1.5 text-xs font-medium ${tab === k ? 'bg-[#2563EB] text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'}`}>{l}</button>
          ))}
        </div>
        {tab === 'customers' && (
          <div className="relative w-64">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input className={`${inputCls} pl-8`} placeholder="Search name, phone, GSTIN..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        )}
      </div>

      <Card className="overflow-hidden">
        {tab === 'customers' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left">Customer</th>
                  <th className="px-4 py-3 text-left">Phone</th>
                  <th className="px-4 py-3 text-left">Category</th>
                  <th className="px-4 py-3 text-left">GSTIN</th>
                  <th className="px-4 py-3 text-right">Billed</th>
                  <th className="px-4 py-3 text-right">Outstanding</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {customers.map((c) => {
                  const wa = cleanPhoneForWhatsApp(c.phone);
                  return (
                    <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3 font-semibold">{c.name}{c.city ? <span className="font-normal text-slate-400"> · {c.city}</span> : null}</td>
                      <td className="px-4 py-3 tabular-nums">{c.phone || '—'}</td>
                      <td className="px-4 py-3 text-slate-500">{c.category}</td>
                      <td className="px-4 py-3 font-mono text-[11px]">{c.gstin || '—'}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{formatINR(c.total_billed || 0, false)}</td>
                      <td className={`px-4 py-3 text-right font-bold tabular-nums ${(c.outstanding || 0) < -0.01 ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                        {(c.outstanding || 0) < -0.01
                          ? `${formatINR(Math.abs(c.outstanding || 0), false)} Adv`
                          : formatINR(c.outstanding || 0, false)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="sm" onClick={() => void openLedger(c.id)} title="Ledger"><BookOpen className="h-3.5 w-3.5 text-[#2563EB]" /></Button>
                          {wa && <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className="p-1.5 text-emerald-600 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg" title="WhatsApp"><MessageCircle className="h-3.5 w-3.5" /></a>}
                          <Button variant="ghost" size="sm" onClick={() => openEdit(c)} title="Edit"><Pencil className="h-3.5 w-3.5" /></Button>
                          {canDelete && (
                            <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(c)} title="Delete Customer">
                              <Trash2 className="h-3.5 w-3.5 text-red-500" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left">Date / Time</th>
                  <th className="px-4 py-3 text-left">Customer</th>
                  <th className="px-4 py-3 text-left">Mode</th>
                  <th className="px-4 py-3 text-left">Summary</th>
                  <th className="px-4 py-3 text-left">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {followups.map((f) => (
                  <tr key={f.id}>
                    <td className="px-4 py-3 tabular-nums">{formatDateIN(f.followup_date)} {f.followup_time}</td>
                    <td className="px-4 py-3 font-medium">{f.customer_name}</td>
                    <td className="px-4 py-3 text-slate-500">{f.mode}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{f.summary}</td>
                    <td className="px-4 py-3"><StatusText status={f.status} /></td>
                    <td className="px-4 py-3 text-right">
                      {f.status === 'Pending' && <Button variant="ghost" size="sm" onClick={() => void markDone(f.id)}><CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Done</Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <SlideOver open={drawerOpen} title={editing ? 'Edit Customer' : 'Add Customer'} onClose={() => setDrawerOpen(false)}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Customer Name" required className="col-span-2"><input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Company Name"><input className={inputCls} value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} /></Field>
          <Field label="Phone"><input className={inputCls} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
          <Field label="Email"><input className={inputCls} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
          <Field label="GSTIN"><input className={inputCls} value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} /></Field>
          <Field label="Category"><select className={inputCls} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{['Retail', 'Wholesale', 'Dealer', 'Commercial', 'Residential'].map((c) => <option key={c} value={c}>{c}</option>)}</select></Field>
          <Field label="City"><input className={inputCls} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></Field>
          <Field label="Address" className="col-span-2"><input className={inputCls} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
          <Field label="Opening Balance (₹)"><input type="number" className={inputCls} value={form.opening_balance} onChange={(e) => setForm({ ...form, opening_balance: Number(e.target.value) })} /></Field>
          <Field label="Branch"><select className={inputCls} value={form.branch_id} onChange={(e) => setForm({ ...form, branch_id: Number(e.target.value) })}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
          <Field label="Notes" className="col-span-2"><textarea rows={2} className={inputCls} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
          <div className="col-span-2 flex justify-end gap-2 pt-3"><Button variant="secondary" onClick={() => setDrawerOpen(false)}>Cancel</Button><Button variant="primary" onClick={() => void handleSave()}>Save</Button></div>
        </div>
      </SlideOver>

      <Modal open={Boolean(ledgerData)} wide title={`Customer Ledger · ${ledgerData?.customer.name}`} onClose={() => { setLedgerData(null); setPayOpen(false); }}>
        {ledgerData && (
          <div className="space-y-3">
            {(() => {
              const hasOpening = Math.abs(Number(ledgerData.customer.opening_balance) || 0) > 0.005;
              return (
                <div className={`grid gap-2 text-xs ${hasOpening ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}>
                  {hasOpening && (
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-2.5">
                      <p className="text-[10px] text-slate-500">Opening Balance</p>
                      <p className="font-bold text-slate-700 dark:text-slate-200 tabular-nums mt-0.5">{formatINR(Number(ledgerData.customer.opening_balance) || 0)}</p>
                    </div>
                  )}
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-2.5">
                    <p className="text-[10px] text-slate-500">Total Purchased</p>
                    <p className="font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">{formatINR(ledgerData.total_billed ?? 0)}</p>
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-emerald-50/60 dark:bg-emerald-950/30 p-2.5">
                    <p className="text-[10px] text-emerald-700 dark:text-emerald-400">Total Received</p>
                    <p className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">{formatINR(ledgerData.total_received ?? 0)}</p>
                  </div>
                  <div
                    className={`rounded-lg border p-2.5 ${
                      ledgerData.closing_balance < -0.01
                        ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/40'
                        : 'border-blue-200 dark:border-blue-900 bg-blue-50/60 dark:bg-blue-950/30'
                    }`}
                  >
                    <p className={`text-[10px] ${ledgerData.closing_balance < -0.01 ? 'text-emerald-700 dark:text-emerald-400' : 'text-[#2563EB]'}`}>
                      {ledgerData.closing_balance < -0.01 ? 'Advance (Refundable)' : 'Closing Balance'}
                    </p>
                    <p className={`font-bold tabular-nums mt-0.5 ${ledgerData.closing_balance < -0.01 ? 'text-emerald-700 dark:text-emerald-400' : 'text-[#2563EB]'}`}>
                      {formatINR(Math.abs(ledgerData.closing_balance))}
                    </p>
                  </div>
                </div>
              );
            })()}

            <div className="flex flex-wrap justify-between items-center gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant={payOpen && payDirection === 'in' ? 'secondary' : 'primary'}
                  size="sm"
                  onClick={() => {
                    if (payOpen && payDirection === 'in') {
                      setPayOpen(false);
                      return;
                    }
                    setPayDirection('in');
                    setPayInvoiceId('');
                    setPayAmount(ledgerData.closing_balance > 0 ? String(ledgerData.closing_balance) : '');
                    setPayBankId(banks[0] ? String(banks[0].id) : '');
                    setPayRemarks('');
                    setPayOpen(true);
                  }}
                >
                  <CreditCard className="h-3.5 w-3.5" /> {payOpen && payDirection === 'in' ? 'Hide Receive Form' : 'Receive Payment'}
                </Button>
                <Button
                  variant={payOpen && payDirection === 'out' ? 'danger' : 'secondary'}
                  size="sm"
                  onClick={() => {
                    if (payOpen && payDirection === 'out') {
                      setPayOpen(false);
                      return;
                    }
                    setPayDirection('out');
                    setPayInvoiceId('');
                    setPayAmount(ledgerData.closing_balance < -0.01 ? String(Math.abs(ledgerData.closing_balance)) : '');
                    setPayBankId(banks[0] ? String(banks[0].id) : '');
                    setPayRemarks('');
                    setPayOpen(true);
                  }}
                >
                  <Undo2 className="h-3.5 w-3.5 text-amber-600" /> {payOpen && payDirection === 'out' ? 'Hide Return Form' : 'Return Payment / Refund'}
                </Button>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  void buildLedgerPdf({
                    partyType: 'customer',
                    partyName: ledgerData.customer.name,
                    partyPhone: ledgerData.customer.phone,
                    partyAddress: [ledgerData.customer.address, ledgerData.customer.city].filter(Boolean).join(', '),
                    partyGstin: ledgerData.customer.gstin,
                    openingBalance: Number(ledgerData.customer.opening_balance) || 0,
                    totalBilledOrPurchased: ledgerData.total_billed ?? 0,
                    totalPaidOrReceived: ledgerData.total_received ?? 0,
                    totalReturns: ledgerData.total_returns ?? 0,
                    closingBalance: ledgerData.closing_balance,
                    rows: ledgerData.ledger,
                    settings: settings || { company_name: companyName },
                    printedBy: user.name,
                    logoUrl,
                  }).then((pdf) => {
                    pdf.save(`ledger_${ledgerData.customer.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.pdf`);
                    toast('success', 'Customer ledger PDF downloaded.');
                  }).catch((err: Error) => toast('error', err.message));
                }}
              >
                Export PDF
              </Button>
            </div>

            {payOpen && (
              <div
                className={`rounded-xl border p-3 space-y-3 ${
                  payDirection === 'out'
                    ? 'border-amber-200 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/20'
                    : 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20'
                }`}
              >
                <p className={`text-xs font-bold ${payDirection === 'out' ? 'text-amber-800 dark:text-amber-300' : 'text-emerald-800 dark:text-emerald-300'}`}>
                  {payDirection === 'out'
                    ? `Return Payment / Refund Advance to ${ledgerData.customer.name}`
                    : `Receive Payment from ${ledgerData.customer.name}`}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {payDirection === 'in' && (
                    <Field label="Against Invoice (Optional)">
                      <select
                        className={inputCls}
                        value={payInvoiceId}
                        onChange={(e) => {
                          const val = e.target.value;
                          setPayInvoiceId(val);
                          const inv = (ledgerData.invoices || []).find((i) => String(i.id) === val);
                          if (inv && inv.balance_amount > 0) setPayAmount(String(inv.balance_amount));
                        }}
                      >
                        <option value="">On Account (Auto-adjust oldest invoice)</option>
                        {(ledgerData.invoices || [])
                          .filter((i) => i.balance_amount > 0.01)
                          .map((i) => (
                            <option key={i.id} value={String(i.id)}>
                              {i.invoice_no} (Due: {formatINR(i.balance_amount, false)})
                            </option>
                          ))}
                      </select>
                    </Field>
                  )}
                  <Field label={payDirection === 'out' ? 'Refund Amount (₹)' : 'Amount (₹)'} required>
                    <input type="number" min="0" step="0.01" className={inputCls} value={payAmount} onChange={(e) => setPayAmount(e.target.value)} placeholder="0.00" />
                  </Field>
                  <Field label="Date">
                    <input type="date" className={inputCls} value={payDate} onChange={(e) => setPayDate(e.target.value)} />
                  </Field>
                  <Field label="Payment Mode">
                    <select className={inputCls} value={payMode} onChange={(e) => setPayMode(e.target.value)}>
                      {['Cash', 'UPI', 'Bank Transfer', 'NEFT', 'RTGS', 'IMPS', 'Cheque', 'Card'].map((m) => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </Field>
                  {payMode !== 'Cash' && (
                    <Field label="Bank Account">
                      <select className={inputCls} value={payBankId} onChange={(e) => setPayBankId(e.target.value)}>
                        <option value="">Select bank...</option>
                        {banks.map((b) => <option key={b.id} value={String(b.id)}>{b.bank_name} ({b.account_no.slice(-4)})</option>)}
                      </select>
                    </Field>
                  )}
                  <Field label="Txn / Ref ID">
                    <input className={inputCls} value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="UTR / Cheque / Ref" />
                  </Field>
                  <Field label="Remarks" className={payMode !== 'Cash' && payDirection === 'in' ? 'sm:col-span-3' : 'sm:col-span-2'}>
                    <input
                      className={inputCls}
                      value={payRemarks}
                      onChange={(e) => setPayRemarks(e.target.value)}
                      placeholder={payDirection === 'out' ? 'Reason for returning advance...' : 'Optional payment note...'}
                    />
                  </Field>
                </div>
                <div className="flex justify-end gap-2">
                  <Button variant="secondary" size="sm" onClick={() => setPayOpen(false)}>Cancel</Button>
                  <Button
                    variant={payDirection === 'out' ? 'danger' : 'primary'}
                    size="sm"
                    disabled={paySaving}
                    onClick={() => void handleSubmitPayment()}
                  >
                    {paySaving
                      ? 'Saving...'
                      : payDirection === 'out'
                        ? 'Save Payment Return / Refund'
                        : 'Save Payment Received'}
                  </Button>
                </div>
              </div>
            )}

            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full text-xs min-w-[640px]">
                <thead className="bg-slate-50 dark:bg-slate-800 text-slate-500">
                  <tr>
                    <th className="px-3 py-2 text-left">Date</th>
                    <th className="px-3 py-2 text-left">Ref</th>
                    <th className="px-3 py-2 text-left">Particulars (Purchases & Payments)</th>
                    <th className="px-3 py-2 text-right">Debit</th>
                    <th className="px-3 py-2 text-right">Credit</th>
                    <th className="px-3 py-2 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                  {ledgerData.ledger.length === 0 ? (
                    <tr><td colSpan={6} className="px-3 py-6 text-center text-slate-400">No ledger transactions yet.</td></tr>
                  ) : ledgerData.ledger.map((l, i) => (
                    <tr
                      key={i}
                      className={
                        l.type === 'Payment'
                          ? 'bg-emerald-50/30 dark:bg-emerald-950/10'
                          : l.type === 'Refund'
                            ? 'bg-amber-50/40 dark:bg-amber-950/15'
                            : ''
                      }
                    >
                      <td className="px-3 py-2 whitespace-nowrap">{formatDateIN(l.date)}</td>
                      <td className="px-3 py-2 whitespace-nowrap font-medium">{l.ref}</td>
                      <td className="px-3 py-2 max-w-[300px]">
                        {l.type === 'Refund' && <span className="font-semibold text-amber-700 dark:text-amber-400 mr-1">[Refund]</span>}
                        {l.particulars}
                      </td>
                      <td className={`px-3 py-2 text-right whitespace-nowrap ${l.type === 'Refund' ? 'text-amber-700 dark:text-amber-400 font-medium' : ''}`}>{l.debit ? formatINR(l.debit, false) : '—'}</td>
                      <td className="px-3 py-2 text-right whitespace-nowrap text-emerald-700 dark:text-emerald-400">{l.credit ? formatINR(l.credit, false) : '—'}</td>
                      <td className="px-3 py-2 text-right whitespace-nowrap font-semibold">{formatINR(l.balance, false)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={fuOpen} title="Schedule Follow-up" onClose={() => setFuOpen(false)}>
        <div className="space-y-3">
          <Field label="Customer"><select className={inputCls} value={fuForm.customer_id} onChange={(e) => setFuForm({ ...fuForm, customer_id: Number(e.target.value) })}>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <div className="grid grid-cols-3 gap-2">
            <Field label="Date"><input type="date" className={inputCls} value={fuForm.followup_date} onChange={(e) => setFuForm({ ...fuForm, followup_date: e.target.value })} /></Field>
            <Field label="Time"><input type="time" className={inputCls} value={fuForm.followup_time} onChange={(e) => setFuForm({ ...fuForm, followup_time: e.target.value })} /></Field>
            <Field label="Mode"><select className={inputCls} value={fuForm.mode} onChange={(e) => setFuForm({ ...fuForm, mode: e.target.value })}>{['Call', 'WhatsApp', 'Visit', 'Email'].map((m) => <option key={m} value={m}>{m}</option>)}</select></Field>
          </div>
          <Field label="Summary"><textarea rows={2} className={inputCls} value={fuForm.summary} onChange={(e) => setFuForm({ ...fuForm, summary: e.target.value })} /></Field>
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setFuOpen(false)}>Cancel</Button><Button variant="primary" onClick={() => void saveFollowup()}>Save</Button></div>
        </div>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Customer"
        message={`Move customer "${deleteTarget?.name || ''}" to the Recycle Bin? Only users with Delete permission can perform this action, and it can be restored later from Settings → Recycle Bin.`}
        confirmLabel="Delete Customer"
        onConfirm={() => void handleDeleteCustomer()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
