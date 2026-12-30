import React, { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import type { AuthUser, BankAccount, Branch } from '../types';
import { apiFetch } from '../lib/api';
import { formatDateIN, formatINR, todayISO } from '../lib/format';
import { Button, Card, Field, Modal, SectionTitle, inputCls } from '../components/ui';

interface Props {
  user: AuthUser;
  branchId: string;
  branches: Branch[];
  banks: BankAccount[];
  companyName: string;
  onBanksChanged: () => void;
  toast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const AccountingPage: React.FC<Props> = ({ branchId, branches, banks, onBanksChanged, toast }) => {
  const [tab, setTab] = useState<'entries' | 'cash' | 'bank' | 'statements' | 'banks'>('entries');
  const [entries, setEntries] = useState<Array<{ id: number; entry_no: string; entry_date: string; voucher_type: string; debit_account: string; credit_account: string; amount: number; narration: string }>>([]);
  const [cashBook, setCashBook] = useState<{ opening_balance: number; closing_balance: number; lines: Array<{ entry_no: string; entry_date: string; debit_account: string; credit_account: string; cash_in: number; cash_out: number; balance: number; narration: string }> } | null>(null);
  const [bankBook, setBankBook] = useState<{ opening_balance: number; closing_balance: number; lines: Array<{ entry_no: string; entry_date: string; deposit: number; withdrawal: number; balance: number; narration: string }> } | null>(null);
  const [stmts, setStmts] = useState<{
    trial_balance: Array<{ account: string; debit: number; credit: number }>;
    trial_totals: { debit: number; credit: number; balanced: boolean };
    pnl: { sales: number; other_income: number; revenue: number; purchases: number; gross_profit: number; expenses: number; net_profit: number };
    balance_sheet: { assets: { cash: number; bank: number; receivables: number; inventory: number; total: number }; liabilities: { payables: number; total: number }; equity: { owner_equity_and_retained: number; total: number } };
  } | null>(null);

  const [vchOpen, setVchOpen] = useState(false);
  const [vch, setVch] = useState({ branch_id: branches[0]?.id || 1, entry_date: todayISO(), voucher_type: 'Journal', debit_account: '', credit_account: '', amount: 0, narration: '' });
  const [bankOpen, setBankOpen] = useState(false);
  const [bankForm, setBankForm] = useState({ branch_id: branches[0]?.id || 1, bank_name: '', account_name: 'Hussain Enterprise', branch_name: '', account_no: '', ifsc: '', upi_id: '', opening_balance: 0, show_on_quote: true });

  const load = useCallback(async () => {
    try {
      const [eRes, cRes, bRes, sRes] = await Promise.all([
        apiFetch<{ entries: typeof entries }>('/api/accounting/entries', { params: { branch_id: branchId } }),
        apiFetch<NonNullable<typeof cashBook>>('/api/accounting/cash-book', { params: { branch_id: branchId } }),
        apiFetch<NonNullable<typeof bankBook>>('/api/accounting/bank-book'),
        apiFetch<NonNullable<typeof stmts>>('/api/accounting/statements', { params: { branch_id: branchId } }),
      ]);
      setEntries(eRes.entries || []);
      setCashBook(cRes);
      setBankBook(bRes);
      setStmts(sRes);
    } catch (err) {
      toast('error', (err as Error).message);
    }
  }, [branchId, toast]);

  useEffect(() => { void load(); }, [load]);

  const saveVoucher = async () => {
    if (!vch.debit_account || !vch.credit_account || vch.amount <= 0) { toast('error', 'Fill debit, credit, and positive amount.'); return; }
    try {
      await apiFetch('/api/accounting/vouchers', { method: 'POST', body: vch });
      toast('success', 'Voucher posted.');
      setVchOpen(false);
      onBanksChanged();
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const saveBank = async () => {
    if (!bankForm.bank_name || !bankForm.account_no) { toast('error', 'Bank name and account number required.'); return; }
    try {
      await apiFetch('/api/banks', { method: 'POST', body: bankForm });
      toast('success', 'Bank account added.');
      setBankOpen(false);
      onBanksChanged();
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  return (
    <div className="space-y-4">
      <SectionTitle
        title="Accounting & Books"
        subtitle="Cash Book, Bank Book, Day Book, Trial Balance, P&L, Balance Sheet, and multi-bank accounts."
        right={
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => setBankOpen(true)}><Plus className="h-3.5 w-3.5" /> Add Bank</Button>
            <Button variant="primary" size="sm" onClick={() => setVchOpen(true)}><Plus className="h-3.5 w-3.5" /> Post Voucher</Button>
          </div>
        }
      />

      <div className="flex flex-wrap gap-1.5">
        {([['entries', 'Day Book / Ledger'], ['cash', 'Cash Book'], ['bank', 'Bank Book'], ['statements', 'Trial Balance, P&L & BS'], ['banks', 'Bank Accounts']] as const).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={`rounded-lg px-3 py-1.5 text-xs font-medium ${tab === k ? 'bg-[#2563EB] text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'}`}>{l}</button>
        ))}
      </div>

      {tab === 'entries' && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500"><tr><th className="px-4 py-3 text-left">Entry</th><th className="px-4 py-3 text-left">Date</th><th className="px-4 py-3 text-left">Type</th><th className="px-4 py-3 text-left">Debit</th><th className="px-4 py-3 text-left">Credit</th><th className="px-4 py-3 text-right">Amount</th></tr></thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {entries.map((e) => (
                  <tr key={e.id}><td className="px-4 py-2.5 font-semibold">{e.entry_no}</td><td className="px-4 py-2.5 tabular-nums">{formatDateIN(e.entry_date)}</td><td className="px-4 py-2.5 text-slate-500">{e.voucher_type}</td><td className="px-4 py-2.5">{e.debit_account}</td><td className="px-4 py-2.5">{e.credit_account}</td><td className="px-4 py-2.5 text-right font-semibold tabular-nums">{formatINR(e.amount)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'cash' && cashBook && (
        <Card className="p-4 space-y-3">
          <div className="flex gap-6 text-xs font-semibold tabular-nums"><span>Opening: {formatINR(cashBook.opening_balance)}</span><span className="text-[#2563EB]">Closing Cash: {formatINR(cashBook.closing_balance)}</span></div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800 text-slate-500"><tr><th className="px-3 py-2 text-left">Date</th><th className="px-3 py-2 text-left">Entry</th><th className="px-3 py-2 text-left">Narration</th><th className="px-3 py-2 text-right">In</th><th className="px-3 py-2 text-right">Out</th><th className="px-3 py-2 text-right">Balance</th></tr></thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                {cashBook.lines.map((l, i) => (<tr key={i}><td className="px-3 py-2">{formatDateIN(l.entry_date)}</td><td className="px-3 py-2 font-medium">{l.entry_no}</td><td className="px-3 py-2 text-slate-500">{l.narration}</td><td className="px-3 py-2 text-right text-emerald-700">{l.cash_in ? formatINR(l.cash_in, false) : '—'}</td><td className="px-3 py-2 text-right text-red-600">{l.cash_out ? formatINR(l.cash_out, false) : '—'}</td><td className="px-3 py-2 text-right font-semibold">{formatINR(l.balance, false)}</td></tr>))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'bank' && bankBook && (
        <Card className="p-4 space-y-3">
          <div className="flex gap-6 text-xs font-semibold tabular-nums"><span>Opening: {formatINR(bankBook.opening_balance)}</span><span className="text-[#2563EB]">Closing: {formatINR(bankBook.closing_balance)}</span></div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800 text-slate-500"><tr><th className="px-3 py-2 text-left">Date</th><th className="px-3 py-2 text-left">Entry</th><th className="px-3 py-2 text-left">Narration</th><th className="px-3 py-2 text-right">Deposit</th><th className="px-3 py-2 text-right">Withdrawal</th><th className="px-3 py-2 text-right">Balance</th></tr></thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                {bankBook.lines.map((l, i) => (<tr key={i}><td className="px-3 py-2">{formatDateIN(l.entry_date)}</td><td className="px-3 py-2 font-medium">{l.entry_no}</td><td className="px-3 py-2 text-slate-500">{l.narration}</td><td className="px-3 py-2 text-right text-emerald-700">{l.deposit ? formatINR(l.deposit, false) : '—'}</td><td className="px-3 py-2 text-right text-red-600">{l.withdrawal ? formatINR(l.withdrawal, false) : '—'}</td><td className="px-3 py-2 text-right font-semibold">{formatINR(l.balance, false)}</td></tr>))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'statements' && stmts && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card className="p-4 space-y-2 text-xs tabular-nums">
            <h3 className="font-display text-sm font-bold mb-2">Profit &amp; Loss Statement</h3>
            <div className="flex justify-between"><span>Sales (Taxable)</span><span>{formatINR(stmts.pnl.sales)}</span></div>
            <div className="flex justify-between"><span>Other Income</span><span>{formatINR(stmts.pnl.other_income)}</span></div>
            <div className="flex justify-between font-semibold border-t border-slate-200 dark:border-slate-700 pt-1"><span>Total Revenue</span><span>{formatINR(stmts.pnl.revenue)}</span></div>
            <div className="flex justify-between"><span>Purchases</span><span>{formatINR(stmts.pnl.purchases)}</span></div>
            <div className="flex justify-between font-semibold"><span>Gross Profit</span><span>{formatINR(stmts.pnl.gross_profit)}</span></div>
            <div className="flex justify-between"><span>Operating Expenses</span><span>{formatINR(stmts.pnl.expenses)}</span></div>
            <div className="flex justify-between text-sm font-bold text-[#2563EB] border-t border-slate-200 dark:border-slate-700 pt-2"><span>Net Profit</span><span>{formatINR(stmts.pnl.net_profit)}</span></div>
          </Card>

          <Card className="p-4 space-y-2 text-xs tabular-nums">
            <h3 className="font-display text-sm font-bold mb-2">Balance Sheet Snapshot</h3>
            <div className="flex justify-between"><span>Cash in Hand</span><span>{formatINR(stmts.balance_sheet.assets.cash)}</span></div>
            <div className="flex justify-between"><span>Bank Balance</span><span>{formatINR(stmts.balance_sheet.assets.bank)}</span></div>
            <div className="flex justify-between"><span>Customer Receivables</span><span>{formatINR(stmts.balance_sheet.assets.receivables)}</span></div>
            <div className="flex justify-between"><span>Stock Inventory</span><span>{formatINR(stmts.balance_sheet.assets.inventory)}</span></div>
            <div className="flex justify-between font-bold border-t border-slate-200 dark:border-slate-700 pt-1"><span>Total Assets</span><span>{formatINR(stmts.balance_sheet.assets.total)}</span></div>
            <div className="flex justify-between"><span>Supplier Payables</span><span>{formatINR(stmts.balance_sheet.liabilities.payables)}</span></div>
            <div className="flex justify-between font-bold text-[#2563EB]"><span>Equity &amp; Retained</span><span>{formatINR(stmts.balance_sheet.equity.owner_equity_and_retained)}</span></div>
          </Card>

          <Card className="p-4 lg:col-span-2">
            <div className="flex justify-between items-center mb-2">
              <h3 className="font-display text-sm font-bold">Trial Balance</h3>
              <span className={`text-xs font-semibold ${stmts.trial_totals.balanced ? 'text-emerald-600' : 'text-red-600'}`}>{stmts.trial_totals.balanced ? 'Balanced' : 'Unbalanced'}</span>
            </div>
            <table className="w-full text-xs tabular-nums">
              <thead className="bg-slate-50 dark:bg-slate-800 text-slate-500"><tr><th className="px-3 py-2 text-left">Account</th><th className="px-3 py-2 text-right">Debit</th><th className="px-3 py-2 text-right">Credit</th></tr></thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {stmts.trial_balance.map((r) => (<tr key={r.account}><td className="px-3 py-1.5">{r.account}</td><td className="px-3 py-1.5 text-right">{r.debit ? formatINR(r.debit, false) : '—'}</td><td className="px-3 py-1.5 text-right">{r.credit ? formatINR(r.credit, false) : '—'}</td></tr>))}
                <tr className="font-bold bg-slate-50 dark:bg-slate-800/60"><td className="px-3 py-2">Totals</td><td className="px-3 py-2 text-right">{formatINR(stmts.trial_totals.debit)}</td><td className="px-3 py-2 text-right">{formatINR(stmts.trial_totals.credit)}</td></tr>
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {tab === 'banks' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {banks.map((b) => (
            <Card key={b.id} className="p-4 space-y-1.5 text-xs">
              <p className="font-display text-sm font-bold">{b.bank_name}</p>
              <p className="text-slate-500">{b.account_name}</p>
              <p className="font-mono text-[11px]">A/C: {b.account_no} · IFSC: {b.ifsc}</p>
              {b.upi_id && <p className="font-mono text-[11px] text-[#2563EB]">UPI: {b.upi_id}</p>}
              <p className="font-display text-lg font-bold text-slate-900 dark:text-white pt-2 tabular-nums">{formatINR(b.current_balance)}</p>
            </Card>
          ))}
        </div>
      )}

      <Modal open={vchOpen} title="Post Accounting Voucher" onClose={() => setVchOpen(false)}>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Voucher Type"><select className={inputCls} value={vch.voucher_type} onChange={(e) => setVch({ ...vch, voucher_type: e.target.value })}>{['Journal', 'Contra', 'Receipt', 'Payment', 'Income', 'Debit Note', 'Credit Note'].map((t) => <option key={t} value={t}>{t}</option>)}</select></Field>
            <Field label="Date"><input type="date" className={inputCls} value={vch.entry_date} onChange={(e) => setVch({ ...vch, entry_date: e.target.value })} /></Field>
            <Field label="Debit Account" required><input className={inputCls} value={vch.debit_account} onChange={(e) => setVch({ ...vch, debit_account: e.target.value })} placeholder="e.g. Cash in Hand" /></Field>
            <Field label="Credit Account" required><input className={inputCls} value={vch.credit_account} onChange={(e) => setVch({ ...vch, credit_account: e.target.value })} placeholder="e.g. Other Income" /></Field>
            <Field label="Amount (₹)" required><input type="number" className={inputCls} value={vch.amount} onChange={(e) => setVch({ ...vch, amount: Number(e.target.value) })} /></Field>
            <Field label="Branch"><select className={inputCls} value={vch.branch_id} onChange={(e) => setVch({ ...vch, branch_id: Number(e.target.value) })}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
          </div>
          <Field label="Narration"><input className={inputCls} value={vch.narration} onChange={(e) => setVch({ ...vch, narration: e.target.value })} /></Field>
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setVchOpen(false)}>Cancel</Button><Button variant="primary" onClick={() => void saveVoucher()}>Post Voucher</Button></div>
        </div>
      </Modal>

      <Modal open={bankOpen} title="Add Bank Account" onClose={() => setBankOpen(false)}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Bank Name" required><input className={inputCls} value={bankForm.bank_name} onChange={(e) => setBankForm({ ...bankForm, bank_name: e.target.value })} /></Field>
          <Field label="Account Name"><input className={inputCls} value={bankForm.account_name} onChange={(e) => setBankForm({ ...bankForm, account_name: e.target.value })} /></Field>
          <Field label="Account No." required><input className={inputCls} value={bankForm.account_no} onChange={(e) => setBankForm({ ...bankForm, account_no: e.target.value })} /></Field>
          <Field label="IFSC"><input className={inputCls} value={bankForm.ifsc} onChange={(e) => setBankForm({ ...bankForm, ifsc: e.target.value })} /></Field>
          <Field label="UPI ID"><input className={inputCls} value={bankForm.upi_id} onChange={(e) => setBankForm({ ...bankForm, upi_id: e.target.value })} /></Field>
          <Field label="Opening Balance (₹)"><input type="number" className={inputCls} value={bankForm.opening_balance} onChange={(e) => setBankForm({ ...bankForm, opening_balance: Number(e.target.value) })} /></Field>
          <div className="col-span-2 flex justify-end gap-2"><Button variant="secondary" onClick={() => setBankOpen(false)}>Cancel</Button><Button variant="primary" onClick={() => void saveBank()}>Save Bank</Button></div>
        </div>
      </Modal>
    </div>
  );
};
