import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Check, X } from 'lucide-react';
import type { AuthUser, BankAccount, Branch } from '../types';
import { apiFetch } from '../lib/api';
import { formatDateIN, formatINR, todayISO } from '../lib/format';
import { Button, Card, Field, Modal, SectionTitle, StatusText, inputCls } from '../components/ui';

interface Props {
  user: AuthUser;
  branchId: string;
  branches: Branch[];
  banks: BankAccount[];
  onBanksChanged: () => void;
  toast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const ExpensesPage: React.FC<Props> = ({ user, branchId, branches, banks, onBanksChanged, toast }) => {
  const [expenses, setExpenses] = useState<Array<{ id: number; voucher_no: string; expense_date: string; category: string; vendor_name: string; amount: number; payment_mode: string; status: string; branch_name: string; description: string }>>([]);
  const [categories, setCategories] = useState<Array<{ id: number; name: string }>>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ branch_id: branches[0]?.id || 1, expense_date: todayISO(), category: 'Office Rent', vendor_name: '', amount: 0, payment_mode: 'Cash', bank_account_id: '', description: '' });

  const load = useCallback(async () => {
    try {
      const [eRes, cRes] = await Promise.all([
        apiFetch<{ expenses: typeof expenses }>('/api/expenses', { params: { branch_id: branchId } }),
        apiFetch<{ categories: typeof categories }>('/api/expense-categories'),
      ]);
      setExpenses(eRes.expenses || []);
      setCategories(cRes.categories || []);
    } catch (err) {
      toast('error', (err as Error).message);
    }
  }, [branchId, toast]);

  useEffect(() => { void load(); }, [load]);

  const handleSave = async () => {
    if (form.amount <= 0) { toast('error', 'Amount must be positive.'); return; }
    try {
      await apiFetch('/api/expenses', {
        method: 'POST',
        body: { ...form, bank_account_id: form.payment_mode !== 'Cash' && form.bank_account_id ? Number(form.bank_account_id) : null },
      });
      toast('success', 'Expense recorded.');
      setOpen(false);
      onBanksChanged();
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const approve = async (id: number, status: 'Approved' | 'Rejected') => {
    try {
      await apiFetch(`/api/expenses/${id}/approval`, { method: 'PATCH', body: { status } });
      toast('success', `Expense ${status.toLowerCase()}.`);
      onBanksChanged();
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const canApprove = user.is_super_admin || Boolean(user.permissions.expenses?.approve);

  return (
    <div className="space-y-4">
      <SectionTitle title="Expenses" subtitle="Record operational expenses with categories and approval workflow." right={<Button variant="primary" onClick={() => setOpen(true)}><Plus className="h-3.5 w-3.5" /> Add Expense</Button>} />
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr><th className="px-4 py-3 text-left">Voucher</th><th className="px-4 py-3 text-left">Date</th><th className="px-4 py-3 text-left">Category</th><th className="px-4 py-3 text-left">Vendor</th><th className="px-4 py-3 text-left">Mode</th><th className="px-4 py-3 text-right">Amount</th><th className="px-4 py-3 text-left">Status</th><th className="px-4 py-3 text-right">Action</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {expenses.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-3 font-semibold text-[#2563EB]">{e.voucher_no}</td>
                  <td className="px-4 py-3 tabular-nums">{formatDateIN(e.expense_date)}</td>
                  <td className="px-4 py-3 font-medium">{e.category}</td>
                  <td className="px-4 py-3 text-slate-500">{e.vendor_name || '—'}</td>
                  <td className="px-4 py-3 text-slate-500">{e.payment_mode}</td>
                  <td className="px-4 py-3 text-right font-bold tabular-nums">{formatINR(e.amount)}</td>
                  <td className="px-4 py-3"><StatusText status={e.status} /></td>
                  <td className="px-4 py-3 text-right">
                    {canApprove && e.status === 'Pending' && (
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="sm" onClick={() => void approve(e.id, 'Approved')}><Check className="h-3.5 w-3.5 text-emerald-600" /></Button>
                        <Button variant="ghost" size="sm" onClick={() => void approve(e.id, 'Rejected')}><X className="h-3.5 w-3.5 text-red-500" /></Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal open={open} title="Record Expense" onClose={() => setOpen(false)}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category"><select className={inputCls} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{categories.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}</select></Field>
          <Field label="Date"><input type="date" className={inputCls} value={form.expense_date} onChange={(e) => setForm({ ...form, expense_date: e.target.value })} /></Field>
          <Field label="Amount (₹)" required><input type="number" className={inputCls} value={form.amount} onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })} /></Field>
          <Field label="Mode"><select className={inputCls} value={form.payment_mode} onChange={(e) => setForm({ ...form, payment_mode: e.target.value })}>{['Cash', 'UPI', 'Bank Transfer', 'NEFT', 'Cheque'].map((m) => <option key={m} value={m}>{m}</option>)}</select></Field>
          {form.payment_mode !== 'Cash' && <Field label="Bank" className="col-span-2"><select className={inputCls} value={form.bank_account_id} onChange={(e) => setForm({ ...form, bank_account_id: e.target.value })}><option value="">Select bank...</option>{banks.map((b) => <option key={b.id} value={String(b.id)}>{b.bank_name}</option>)}</select></Field>}
          <Field label="Vendor Name"><input className={inputCls} value={form.vendor_name} onChange={(e) => setForm({ ...form, vendor_name: e.target.value })} /></Field>
          <Field label="Branch"><select className={inputCls} value={form.branch_id} onChange={(e) => setForm({ ...form, branch_id: Number(e.target.value) })}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
          <Field label="Description" className="col-span-2"><textarea rows={2} className={inputCls} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
          <div className="col-span-2 flex justify-end gap-2"><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" onClick={() => void handleSave()}>Save Expense</Button></div>
        </div>
      </Modal>
    </div>
  );
};
