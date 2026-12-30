import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { AuthUser, BankAccount, Branch } from '../types';
import { apiFetch } from '../lib/api';
import { formatDateIN, formatINR, todayISO } from '../lib/format';
import { Button, Card, Field, Modal, SectionTitle, inputCls } from '../components/ui';

interface Props {
  user: AuthUser;
  branchId: string;
  branches: Branch[];
  banks: BankAccount[];
  toast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

interface PaymentRow {
  id: number;
  receipt_no: string;
  direction: 'in' | 'out';
  party_type: string;
  party_name: string;
  ref_no: string;
  payment_date: string;
  total_amount: number;
  remarks: string;
  splits: Array<{ mode: string; amount: number; transaction_id?: string }>;
}

export const PaymentsPage: React.FC<Props> = ({ branchId, branches, banks, toast }) => {
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [dirFilter, setDirFilter] = useState('all');
  const [open, setOpen] = useState(false);

  const [direction, setDirection] = useState<'in' | 'out'>('in');
  const [partyType, setPartyType] = useState<'customer' | 'supplier' | 'other'>('customer');
  const [partyName, setPartyName] = useState('');
  const [payBranch, setPayBranch] = useState(branches[0]?.id || 1);
  const [payDate, setPayDate] = useState(todayISO());
  const [refNo, setRefNo] = useState('');
  const [remarks, setRemarks] = useState('');
  const [splits, setSplits] = useState<Array<{ mode: string; amount: number; bank_account_id: string; transaction_id: string }>>([
    { mode: 'UPI', amount: 0, bank_account_id: banks[0] ? String(banks[0].id) : '', transaction_id: '' },
  ]);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ payments: PaymentRow[] }>('/api/payments', {
        params: { branch_id: branchId, direction: dirFilter !== 'all' ? dirFilter : undefined },
      });
      setPayments(res.payments || []);
    } catch (err) {
      toast('error', (err as Error).message);
    }
  }, [branchId, dirFilter, toast]);

  useEffect(() => { void load(); }, [load]);

  const handleSave = async () => {
    if (!partyName.trim()) { toast('error', 'Party name is required.'); return; }
    const valid = splits.filter((s) => s.amount > 0);
    if (valid.length === 0) { toast('error', 'Add at least one split amount.'); return; }
    try {
      await apiFetch('/api/payments', {
        method: 'POST',
        body: {
          branch_id: payBranch,
          direction,
          party_type: partyType,
          party_name: partyName.trim(),
          ref_no: refNo,
          payment_date: payDate,
          remarks,
          splits: valid.map((s) => ({
            mode: s.mode,
            amount: s.amount,
            bank_account_id: s.mode !== 'Cash' && s.bank_account_id ? Number(s.bank_account_id) : null,
            transaction_id: s.transaction_id,
          })),
        },
      });
      toast('success', 'Payment recorded.');
      setOpen(false);
      setPartyName('');
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  return (
    <div className="space-y-4">
      <SectionTitle
        title="Payments & Receipts"
        subtitle="Record incoming and outgoing split payments across Cash, UPI, Bank Transfer, NEFT, RTGS, IMPS, Cheque & Card."
        right={<Button variant="primary" onClick={() => setOpen(true)}><Plus className="h-3.5 w-3.5" /> Record Payment</Button>}
      />

      <div className="flex gap-1.5">
        {([['all', 'All'], ['in', 'Receipts (In)'], ['out', 'Payments (Out)']] as const).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setDirFilter(k)} className={`rounded-lg px-3 py-1.5 text-xs font-medium ${dirFilter === k ? 'bg-[#2563EB] text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'}`}>{l}</button>
        ))}
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left">Receipt No.</th>
                <th className="px-4 py-3 text-left">Date</th>
                <th className="px-4 py-3 text-left">Direction</th>
                <th className="px-4 py-3 text-left">Party</th>
                <th className="px-4 py-3 text-left">Modes</th>
                <th className="px-4 py-3 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {payments.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3 font-semibold text-[#2563EB]">{p.receipt_no}</td>
                  <td className="px-4 py-3 tabular-nums">{formatDateIN(p.payment_date)}</td>
                  <td className={`px-4 py-3 font-semibold ${p.direction === 'in' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>{p.direction === 'in' ? 'IN' : 'OUT'}</td>
                  <td className="px-4 py-3 font-medium">{p.party_name}</td>
                  <td className="px-4 py-3 text-slate-500">{p.splits.map((s) => `${s.mode}: ${formatINR(s.amount, false)}`).join(', ')}</td>
                  <td className="px-4 py-3 text-right font-bold tabular-nums">{formatINR(p.total_amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal open={open} wide title="Record Split Payment" onClose={() => setOpen(false)}>
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <Field label="Direction"><select className={inputCls} value={direction} onChange={(e) => setDirection(e.target.value as 'in' | 'out')}><option value="in">Receipt (In)</option><option value="out">Payment (Out)</option></select></Field>
            <Field label="Party Type"><select className={inputCls} value={partyType} onChange={(e) => setPartyType(e.target.value as 'customer' | 'supplier' | 'other')}><option value="customer">Customer</option><option value="supplier">Supplier</option><option value="other">Other</option></select></Field>
            <Field label="Date"><input type="date" className={inputCls} value={payDate} onChange={(e) => setPayDate(e.target.value)} /></Field>
            <Field label="Party Name" required className="sm:col-span-2"><input className={inputCls} value={partyName} onChange={(e) => setPartyName(e.target.value)} /></Field>
            <Field label="Branch"><select className={inputCls} value={payBranch} onChange={(e) => setPayBranch(Number(e.target.value))}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-xs font-bold">Split Methods</span>
              <Button variant="secondary" size="sm" onClick={() => setSplits((prev) => [...prev, { mode: 'Cash', amount: 0, bank_account_id: '', transaction_id: '' }])}><Plus className="h-3 w-3" /> Add Split</Button>
            </div>
            {splits.map((sp, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                <select className={`${inputCls} col-span-3`} value={sp.mode} onChange={(e) => setSplits((prev) => prev.map((r, i) => (i === idx ? { ...r, mode: e.target.value } : r)))}>
                  {['Cash', 'UPI', 'Bank Transfer', 'NEFT', 'RTGS', 'IMPS', 'Cheque', 'Card'].map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
                <input type="number" placeholder="Amount" className={`${inputCls} col-span-3`} value={sp.amount} onChange={(e) => setSplits((prev) => prev.map((r, i) => (i === idx ? { ...r, amount: Number(e.target.value) } : r)))} />
                <select className={`${inputCls} col-span-3`} disabled={sp.mode === 'Cash'} value={sp.bank_account_id} onChange={(e) => setSplits((prev) => prev.map((r, i) => (i === idx ? { ...r, bank_account_id: e.target.value } : r)))}>
                  <option value="">Bank...</option>
                  {banks.map((b) => <option key={b.id} value={String(b.id)}>{b.bank_name}</option>)}
                </select>
                <input placeholder="Txn ID" className={`${inputCls} col-span-2`} value={sp.transaction_id} onChange={(e) => setSplits((prev) => prev.map((r, i) => (i === idx ? { ...r, transaction_id: e.target.value } : r)))} />
                <button type="button" onClick={() => setSplits((prev) => prev.filter((_, i) => i !== idx))} className="col-span-1 flex justify-center text-red-500"><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Reference No."><input className={inputCls} value={refNo} onChange={(e) => setRefNo(e.target.value)} /></Field>
            <Field label="Remarks"><input className={inputCls} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Field>
          </div>
          <div className="flex justify-end gap-2 pt-2"><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" onClick={() => void handleSave()}>Save Payment</Button></div>
        </div>
      </Modal>
    </div>
  );
};
