import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Pencil, BookOpen } from 'lucide-react';
import type { AuthUser, Branch, Supplier } from '../types';
import { apiFetch } from '../lib/api';
import { formatDateIN, formatINR } from '../lib/format';
import { downloadTablePdf } from '../lib/pdf';
import { Button, Card, Field, Modal, SectionTitle, SlideOver, inputCls } from '../components/ui';

interface Props {
  user: AuthUser;
  branchId: string;
  branches: Branch[];
  companyName: string;
  toast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const SuppliersPage: React.FC<Props> = ({ branchId, branches, companyName, toast }) => {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [form, setForm] = useState({ branch_id: branches[0]?.id || 1, name: '', contact_person: '', phone: '', email: '', address: '', gstin: '', bank_name: '', account_no: '', ifsc: '', opening_balance: 0 });
  const [ledgerData, setLedgerData] = useState<{ supplier: Supplier; ledger: Array<{ date: string; ref: string; particulars: string; debit: number; credit: number; balance: number }>; closing_balance: number } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ suppliers: Supplier[] }>('/api/suppliers', { params: { branch_id: branchId } });
      setSuppliers(res.suppliers || []);
    } catch (err) {
      toast('error', (err as Error).message);
    }
  }, [branchId, toast]);

  useEffect(() => { void load(); }, [load]);

  const openEdit = (s: Supplier | null) => {
    setEditing(s);
    setForm(s ? { branch_id: s.branch_id, name: s.name, contact_person: s.contact_person, phone: s.phone, email: s.email, address: s.address, gstin: s.gstin, bank_name: s.bank_name, account_no: s.account_no, ifsc: s.ifsc, opening_balance: s.opening_balance } : { branch_id: branches[0]?.id || 1, name: '', contact_person: '', phone: '', email: '', address: '', gstin: '', bank_name: '', account_no: '', ifsc: '', opening_balance: 0 });
    setDrawerOpen(true);
  };

  const handleSave = async () => {
    if (!form.name.trim()) { toast('error', 'Supplier name required.'); return; }
    try {
      if (editing) await apiFetch(`/api/suppliers/${editing.id}`, { method: 'PUT', body: form });
      else await apiFetch('/api/suppliers', { method: 'POST', body: form });
      toast('success', editing ? 'Supplier updated.' : 'Supplier added.');
      setDrawerOpen(false);
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const openLedger = async (id: number) => {
    try {
      const res = await apiFetch<NonNullable<typeof ledgerData>>(`/api/suppliers/${id}/ledger`);
      setLedgerData(res);
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  return (
    <div className="space-y-4">
      <SectionTitle title="Suppliers" subtitle="Manage vendor profiles, bank details, GSTIN, and supplier payables." right={<Button variant="primary" onClick={() => openEdit(null)}><Plus className="h-3.5 w-3.5" /> Add Supplier</Button>} />
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr><th className="px-4 py-3 text-left">Supplier</th><th className="px-4 py-3 text-left">Contact</th><th className="px-4 py-3 text-left">GSTIN</th><th className="px-4 py-3 text-right">Purchased</th><th className="px-4 py-3 text-right">Payable</th><th className="px-4 py-3 text-right">Actions</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {suppliers.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-3 font-semibold">{s.name}</td>
                  <td className="px-4 py-3">{s.phone || s.contact_person || '—'}</td>
                  <td className="px-4 py-3 font-mono text-[11px]">{s.gstin || '—'}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatINR(s.total_purchased || 0, false)}</td>
                  <td className="px-4 py-3 text-right font-bold text-amber-700 tabular-nums">{formatINR(s.outstanding || 0, false)}</td>
                  <td className="px-4 py-3"><div className="flex justify-end gap-1"><Button variant="ghost" size="sm" onClick={() => void openLedger(s.id)}><BookOpen className="h-3.5 w-3.5 text-[#2563EB]" /></Button><Button variant="ghost" size="sm" onClick={() => openEdit(s)}><Pencil className="h-3.5 w-3.5" /></Button></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <SlideOver open={drawerOpen} title={editing ? 'Edit Supplier' : 'Add Supplier'} onClose={() => setDrawerOpen(false)}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Supplier Name" required className="col-span-2"><input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Contact Person"><input className={inputCls} value={form.contact_person} onChange={(e) => setForm({ ...form, contact_person: e.target.value })} /></Field>
          <Field label="Phone"><input className={inputCls} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
          <Field label="Email"><input className={inputCls} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
          <Field label="GSTIN"><input className={inputCls} value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} /></Field>
          <Field label="Address" className="col-span-2"><input className={inputCls} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
          <Field label="Bank Name"><input className={inputCls} value={form.bank_name} onChange={(e) => setForm({ ...form, bank_name: e.target.value })} /></Field>
          <Field label="IFSC"><input className={inputCls} value={form.ifsc} onChange={(e) => setForm({ ...form, ifsc: e.target.value })} /></Field>
          <Field label="Account No."><input className={inputCls} value={form.account_no} onChange={(e) => setForm({ ...form, account_no: e.target.value })} /></Field>
          <Field label="Opening Balance (₹)"><input type="number" className={inputCls} value={form.opening_balance} onChange={(e) => setForm({ ...form, opening_balance: Number(e.target.value) })} /></Field>
          <div className="col-span-2 flex justify-end gap-2 pt-3"><Button variant="secondary" onClick={() => setDrawerOpen(false)}>Cancel</Button><Button variant="primary" onClick={() => void handleSave()}>Save</Button></div>
        </div>
      </SlideOver>

      <Modal open={Boolean(ledgerData)} wide title={`Supplier Ledger · ${ledgerData?.supplier.name}`} onClose={() => setLedgerData(null)}>
        {ledgerData && (
          <div className="space-y-3">
            <div className="flex justify-between items-center text-xs">
              <span className="font-semibold">Closing Payable: <span className="text-[#2563EB] tabular-nums">{formatINR(ledgerData.closing_balance)}</span></span>
              <Button variant="secondary" size="sm" onClick={() => downloadTablePdf(`Supplier Ledger - ${ledgerData.supplier.name}`, ['date', 'ref', 'particulars', 'debit', 'credit', 'balance'], ledgerData.ledger as unknown as Record<string, unknown>[], companyName)}>Export PDF</Button>
            </div>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800 text-slate-500"><tr><th className="px-3 py-2 text-left">Date</th><th className="px-3 py-2 text-left">Ref</th><th className="px-3 py-2 text-left">Particulars</th><th className="px-3 py-2 text-right">Debit</th><th className="px-3 py-2 text-right">Credit</th><th className="px-3 py-2 text-right">Balance</th></tr></thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                {ledgerData.ledger.map((l, i) => (
                  <tr key={i}><td className="px-3 py-2">{formatDateIN(l.date)}</td><td className="px-3 py-2">{l.ref}</td><td className="px-3 py-2">{l.particulars}</td><td className="px-3 py-2 text-right">{l.debit ? formatINR(l.debit, false) : '—'}</td><td className="px-3 py-2 text-right">{l.credit ? formatINR(l.credit, false) : '—'}</td><td className="px-3 py-2 text-right font-semibold">{formatINR(l.balance, false)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    </div>
  );
};
