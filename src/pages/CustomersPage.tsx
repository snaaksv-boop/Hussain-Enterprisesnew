import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Pencil, BookOpen, MessageCircle, Search, PhoneCall, CheckCircle2 } from 'lucide-react';
import type { AuthUser, Branch, Customer } from '../types';
import { apiFetch } from '../lib/api';
import { cleanPhoneForWhatsApp, formatDateIN, formatINR, todayISO } from '../lib/format';
import { downloadTablePdf } from '../lib/pdf';
import { Button, Card, Field, Modal, SectionTitle, SlideOver, StatusText, inputCls } from '../components/ui';

interface Props {
  user: AuthUser;
  branchId: string;
  branches: Branch[];
  companyName: string;
  toast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const CustomersPage: React.FC<Props> = ({ branchId, branches, companyName, toast }) => {
  const [tab, setTab] = useState<'customers' | 'followups'>('customers');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [followups, setFollowups] = useState<Array<{ id: number; customer_name: string; customer_phone: string; followup_date: string; followup_time: string; mode: string; summary: string; status: string; assigned_to: string }>>([]);
  const [search, setSearch] = useState('');

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [form, setForm] = useState({ branch_id: branches[0]?.id || 1, name: '', company_name: '', phone: '', email: '', address: '', city: '', gstin: '', category: 'Retail', opening_balance: 0, notes: '' });

  const [ledgerData, setLedgerData] = useState<{ customer: Customer; ledger: Array<{ date: string; ref: string; type: string; particulars: string; debit: number; credit: number; balance: number }>; closing_balance: number } | null>(null);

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

  const openLedger = async (id: number) => {
    try {
      const res = await apiFetch<NonNullable<typeof ledgerData>>(`/api/customers/${id}/ledger`);
      setLedgerData(res);
    } catch (err) {
      toast('error', (err as Error).message);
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
                      <td className="px-4 py-3 text-right font-bold text-amber-700 dark:text-amber-400 tabular-nums">{formatINR(c.outstanding || 0, false)}</td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="sm" onClick={() => void openLedger(c.id)} title="Ledger"><BookOpen className="h-3.5 w-3.5 text-[#2563EB]" /></Button>
                          {wa && <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className="p-1.5 text-emerald-600 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg" title="WhatsApp"><MessageCircle className="h-3.5 w-3.5" /></a>}
                          <Button variant="ghost" size="sm" onClick={() => openEdit(c)} title="Edit"><Pencil className="h-3.5 w-3.5" /></Button>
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

      <Modal open={Boolean(ledgerData)} wide title={`Customer Ledger · ${ledgerData?.customer.name}`} onClose={() => setLedgerData(null)}>
        {ledgerData && (
          <div className="space-y-3">
            <div className="flex justify-between items-center text-xs">
              <span className="font-semibold">Closing Balance: <span className="text-[#2563EB] tabular-nums">{formatINR(ledgerData.closing_balance)}</span></span>
              <Button variant="secondary" size="sm" onClick={() => downloadTablePdf(`Ledger - ${ledgerData.customer.name}`, ['date', 'ref', 'type', 'particulars', 'debit', 'credit', 'balance'], ledgerData.ledger as unknown as Record<string, unknown>[], companyName)}>Export PDF</Button>
            </div>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800 text-slate-500">
                <tr><th className="px-3 py-2 text-left">Date</th><th className="px-3 py-2 text-left">Ref</th><th className="px-3 py-2 text-left">Particulars</th><th className="px-3 py-2 text-right">Debit</th><th className="px-3 py-2 text-right">Credit</th><th className="px-3 py-2 text-right">Balance</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                {ledgerData.ledger.map((l, i) => (
                  <tr key={i}><td className="px-3 py-2">{formatDateIN(l.date)}</td><td className="px-3 py-2">{l.ref}</td><td className="px-3 py-2">{l.particulars}</td><td className="px-3 py-2 text-right">{l.debit ? formatINR(l.debit, false) : '—'}</td><td className="px-3 py-2 text-right">{l.credit ? formatINR(l.credit, false) : '—'}</td><td className="px-3 py-2 text-right font-semibold">{formatINR(l.balance, false)}</td></tr>
                ))}
              </tbody>
            </table>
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
    </div>
  );
};
