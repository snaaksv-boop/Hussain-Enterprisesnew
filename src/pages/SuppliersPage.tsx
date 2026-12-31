import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Pencil, BookOpen, CreditCard, Trash2 } from 'lucide-react';
import type { AuthUser, BankAccount, Branch, Supplier } from '../types';
import { apiFetch } from '../lib/api';
import { formatDateIN, formatINR, todayISO } from '../lib/format';
import { buildLedgerPdf } from '../lib/pdf';
import { Button, Card, ConfirmModal, Field, Modal, SectionTitle, SlideOver, inputCls } from '../components/ui';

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

interface SupplierLedgerPurchase {
  id: number;
  ref_no: string;
  purchase_date: string;
  grand_total: number;
  paid_amount: number;
  balance_amount: number;
  status: string;
}

interface SupplierLedgerResponse {
  supplier: Supplier;
  ledger: Array<{ date: string; ref: string; type?: string; particulars: string; debit: number; credit: number; balance: number }>;
  closing_balance: number;
  total_purchased?: number;
  total_paid?: number;
  total_returns?: number;
  purchases?: SupplierLedgerPurchase[];
}

export const SuppliersPage: React.FC<Props> = ({ user, branchId, branches, companyName, settings, logoUrl, banks = [], onBanksChanged, toast }) => {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [form, setForm] = useState({ branch_id: branches[0]?.id || 1, name: '', contact_person: '', phone: '', email: '', address: '', gstin: '', bank_name: '', account_no: '', ifsc: '', opening_balance: 0 });
  const [ledgerData, setLedgerData] = useState<SupplierLedgerResponse | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [payPurchaseId, setPayPurchaseId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(todayISO());
  const [payMode, setPayMode] = useState('Bank Transfer');
  const [payBankId, setPayBankId] = useState('');
  const [payRef, setPayRef] = useState('');
  const [payRemarks, setPayRemarks] = useState('');
  const [paySaving, setPaySaving] = useState(false);
  const canDelete = user.is_super_admin || Boolean(user.permissions?.suppliers?.delete);
  const [deleteTarget, setDeleteTarget] = useState<Supplier | null>(null);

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

  const handleDeleteSupplier = async () => {
    if (!deleteTarget) return;
    try {
      await apiFetch(`/api/suppliers/${deleteTarget.id}`, { method: 'DELETE' });
      toast('success', `Supplier "${deleteTarget.name}" moved to Recycle Bin.`);
      if (ledgerData?.supplier.id === deleteTarget.id) setLedgerData(null);
      setDeleteTarget(null);
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const openLedger = async (id: number, resetPay = true) => {
    try {
      const res = await apiFetch<SupplierLedgerResponse>(`/api/suppliers/${id}/ledger`);
      setLedgerData(res);
      if (resetPay) {
        setPayOpen(false);
        setPayPurchaseId('');
        setPayAmount(res.closing_balance > 0 ? String(res.closing_balance) : '');
        setPayDate(todayISO());
        setPayMode('Bank Transfer');
        setPayBankId(banks[0] ? String(banks[0].id) : '');
        setPayRef('');
        setPayRemarks('');
      }
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const handlePaySupplier = async () => {
    if (!ledgerData) return;
    const amt = Number(payAmount);
    if (!amt || amt <= 0) {
      toast('error', 'Enter a valid payment amount.');
      return;
    }
    const selectedPur = (ledgerData.purchases || []).find((p) => String(p.id) === payPurchaseId);
    setPaySaving(true);
    try {
      const res = await apiFetch<{ ok: boolean; allocated?: Array<{ ref_no: string; amount: number }> }>('/api/payments', {
        method: 'POST',
        body: {
          branch_id: ledgerData.supplier.branch_id,
          direction: 'out',
          party_type: 'supplier',
          party_id: ledgerData.supplier.id,
          party_name: ledgerData.supplier.name,
          purchase_id: selectedPur ? selectedPur.id : null,
          ref_no: payRef.trim() || (selectedPur ? selectedPur.ref_no : ''),
          payment_date: payDate || todayISO(),
          remarks: payRemarks.trim() || (selectedPur ? `Paid against ${selectedPur.ref_no}` : 'Supplier Payment (On Account)'),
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
      if (!selectedPur && adjList.length > 0) {
        toast('success', `Supplier payment auto-adjusted against ${adjList.map((a) => a.ref_no).join(', ')}.`);
      } else {
        toast('success', 'Supplier payment recorded & ledger updated.');
      }
      setPayOpen(false);
      await openLedger(ledgerData.supplier.id, true);
      void load();
      onBanksChanged?.();
    } catch (err) {
      toast('error', (err as Error).message);
    } finally {
      setPaySaving(false);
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
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="sm" onClick={() => void openLedger(s.id)} title="Ledger"><BookOpen className="h-3.5 w-3.5 text-[#2563EB]" /></Button>
                      <Button variant="ghost" size="sm" onClick={() => openEdit(s)} title="Edit"><Pencil className="h-3.5 w-3.5" /></Button>
                      {canDelete && (
                        <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(s)} title="Delete Supplier">
                          <Trash2 className="h-3.5 w-3.5 text-red-500" />
                        </Button>
                      )}
                    </div>
                  </td>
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

      <Modal open={Boolean(ledgerData)} wide title={`Supplier Ledger · ${ledgerData?.supplier.name}`} onClose={() => { setLedgerData(null); setPayOpen(false); }}>
        {ledgerData && (
          <div className="space-y-3">
            {(() => {
              const hasOpening = Math.abs(Number(ledgerData.supplier.opening_balance) || 0) > 0.005;
              return (
                <div className={`grid gap-2 text-xs ${hasOpening ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}>
                  {hasOpening && (
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-2.5">
                      <p className="text-[10px] text-slate-500">Opening Payable</p>
                      <p className="font-bold text-slate-700 dark:text-slate-200 tabular-nums mt-0.5">{formatINR(Number(ledgerData.supplier.opening_balance) || 0)}</p>
                    </div>
                  )}
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-2.5">
                    <p className="text-[10px] text-slate-500">Total Purchased</p>
                    <p className="font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">{formatINR(ledgerData.total_purchased ?? 0)}</p>
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-emerald-50/60 dark:bg-emerald-950/30 p-2.5">
                    <p className="text-[10px] text-emerald-700 dark:text-emerald-400">Total Paid</p>
                    <p className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">{formatINR(ledgerData.total_paid ?? 0)}</p>
                  </div>
                  <div className="rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/60 dark:bg-blue-950/30 p-2.5">
                    <p className="text-[10px] text-[#2563EB]">Closing Payable</p>
                    <p className="font-bold text-[#2563EB] tabular-nums mt-0.5">{formatINR(ledgerData.closing_balance)}</p>
                  </div>
                </div>
              );
            })()}

            <div className="flex flex-wrap justify-between items-center gap-2 text-xs">
              <Button
                variant={payOpen ? 'secondary' : 'primary'}
                size="sm"
                onClick={() => {
                  if (!payOpen) {
                    setPayAmount(ledgerData.closing_balance > 0 ? String(ledgerData.closing_balance) : '');
                    setPayBankId(banks[0] ? String(banks[0].id) : '');
                  }
                  setPayOpen((v) => !v);
                }}
              >
                <CreditCard className="h-3.5 w-3.5" /> {payOpen ? 'Hide Payment Form' : 'Pay Supplier'}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  void buildLedgerPdf({
                    partyType: 'supplier',
                    partyName: ledgerData.supplier.name,
                    partyPhone: ledgerData.supplier.phone,
                    partyAddress: ledgerData.supplier.address,
                    partyGstin: ledgerData.supplier.gstin,
                    openingBalance: Number(ledgerData.supplier.opening_balance) || 0,
                    totalBilledOrPurchased: ledgerData.total_purchased ?? 0,
                    totalPaidOrReceived: ledgerData.total_paid ?? 0,
                    totalReturns: ledgerData.total_returns ?? 0,
                    closingBalance: ledgerData.closing_balance,
                    rows: ledgerData.ledger,
                    settings: settings || { company_name: companyName },
                    printedBy: user.name,
                    logoUrl,
                  }).then((pdf) => {
                    pdf.save(`supplier_ledger_${ledgerData.supplier.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.pdf`);
                    toast('success', 'Supplier ledger PDF downloaded.');
                  }).catch((err: Error) => toast('error', err.message));
                }}
              >
                Export PDF
              </Button>
            </div>

            {payOpen && (
              <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/40 dark:bg-amber-950/20 p-3 space-y-3">
                <p className="text-xs font-bold text-amber-800 dark:text-amber-300">Pay Supplier · {ledgerData.supplier.name}</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <Field label="Against Bill (Optional)">
                    <select
                      className={inputCls}
                      value={payPurchaseId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPayPurchaseId(val);
                        const p = (ledgerData.purchases || []).find((x) => String(x.id) === val);
                        if (p && p.balance_amount > 0) setPayAmount(String(p.balance_amount));
                      }}
                    >
                      <option value="">On Account (Auto-adjust oldest bill)</option>
                      {(ledgerData.purchases || [])
                        .filter((p) => p.balance_amount > 0.01)
                        .map((p) => (
                          <option key={p.id} value={String(p.id)}>
                            {p.ref_no} (Due: {formatINR(p.balance_amount, false)})
                          </option>
                        ))}
                    </select>
                  </Field>
                  <Field label="Amount (₹)" required>
                    <input type="number" min="0" step="0.01" className={inputCls} value={payAmount} onChange={(e) => setPayAmount(e.target.value)} placeholder="0.00" />
                  </Field>
                  <Field label="Date">
                    <input type="date" className={inputCls} value={payDate} onChange={(e) => setPayDate(e.target.value)} />
                  </Field>
                  <Field label="Payment Mode">
                    <select className={inputCls} value={payMode} onChange={(e) => setPayMode(e.target.value)}>
                      {['Cash', 'Bank Transfer', 'UPI', 'NEFT', 'RTGS', 'IMPS', 'Cheque', 'Card'].map((m) => <option key={m} value={m}>{m}</option>)}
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
                  <Field label="Remarks" className={payMode !== 'Cash' ? 'sm:col-span-3' : 'sm:col-span-2'}>
                    <input className={inputCls} value={payRemarks} onChange={(e) => setPayRemarks(e.target.value)} placeholder="Optional payment note..." />
                  </Field>
                </div>
                <div className="flex justify-end gap-2">
                  <Button variant="secondary" size="sm" onClick={() => setPayOpen(false)}>Cancel</Button>
                  <Button variant="primary" size="sm" disabled={paySaving} onClick={() => void handlePaySupplier()}>
                    {paySaving ? 'Saving...' : 'Save Payment to Supplier'}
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
                    <th className="px-3 py-2 text-left">Particulars (Bills & Payments)</th>
                    <th className="px-3 py-2 text-right">Debit</th>
                    <th className="px-3 py-2 text-right">Credit</th>
                    <th className="px-3 py-2 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                  {ledgerData.ledger.length === 0 ? (
                    <tr><td colSpan={6} className="px-3 py-6 text-center text-slate-400">No ledger transactions yet.</td></tr>
                  ) : ledgerData.ledger.map((l, i) => (
                    <tr key={i} className={l.type === 'Payment' ? 'bg-amber-50/30 dark:bg-amber-950/10' : ''}>
                      <td className="px-3 py-2 whitespace-nowrap">{formatDateIN(l.date)}</td>
                      <td className="px-3 py-2 whitespace-nowrap font-medium">{l.ref}</td>
                      <td className="px-3 py-2 max-w-[300px]">{l.particulars}</td>
                      <td className="px-3 py-2 text-right whitespace-nowrap text-emerald-700 dark:text-emerald-400">{l.debit ? formatINR(l.debit, false) : '—'}</td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">{l.credit ? formatINR(l.credit, false) : '—'}</td>
                      <td className="px-3 py-2 text-right whitespace-nowrap font-semibold">{formatINR(l.balance, false)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Supplier"
        message={`Move supplier "${deleteTarget?.name || ''}" to the Recycle Bin? Only users with Delete permission can perform this action, and it can be restored later from Settings → Recycle Bin.`}
        confirmLabel="Delete Supplier"
        onConfirm={() => void handleDeleteSupplier()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
