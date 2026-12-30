import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2, CheckCircle2, RotateCcw, CreditCard } from 'lucide-react';
import type { AuthUser, BankAccount, Branch, Product, Supplier } from '../types';
import { apiFetch } from '../lib/api';
import { formatDateIN, formatINR, todayISO } from '../lib/format';
import { Button, Card, EmptyState, Field, Modal, SectionTitle, SlideOver, StatusText, inputCls } from '../components/ui';
import { SearchableSelect, toProductOption, toSupplierOption } from '../components/SearchableSelect';

interface Props {
  user: AuthUser;
  branchId: string;
  branches: Branch[];
  banks: BankAccount[];
  toast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

interface PurchaseRow {
  id: number;
  ref_no: string;
  doc_type: 'po' | 'invoice';
  branch_id: number;
  supplier_id: number;
  supplier_name: string;
  purchase_date: string;
  supplier_invoice_no: string;
  status: string;
  grand_total: number;
  paid_amount: number;
  balance_amount: number;
}

export const PurchasesPage: React.FC<Props> = ({ branchId, branches, banks, toast }) => {
  const [tab, setTab] = useState<'invoice' | 'po' | 'returns'>('invoice');
  const [purchases, setPurchases] = useState<PurchaseRow[]>([]);
  const [returns, setReturns] = useState<Array<{ id: number; return_no: string; ref_no: string; supplier_name: string; return_date: string; total_amount: number; reason: string }>>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [docType, setDocType] = useState<'invoice' | 'po'>('invoice');
  const [supplierId, setSupplierId] = useState(0);
  const [formBranchId, setFormBranchId] = useState(branches[0]?.id || 1);
  const [purchaseDate, setPurchaseDate] = useState(todayISO());
  const [supInvNo, setSupInvNo] = useState('');
  const [items, setItems] = useState<Array<{ product_id: number | null; title: string; hsn_code: string; qty: number; unit: string; rate: number; gst_rate: number }>>([]);

  const [payRow, setPayRow] = useState<PurchaseRow | null>(null);
  const [payAmount, setPayAmount] = useState(0);
  const [payMode, setPayMode] = useState('Bank Transfer');
  const [payBankId, setPayBankId] = useState('');

  const [retOpen, setRetOpen] = useState(false);
  const [retPurId, setRetPurId] = useState('');
  const [retAmt, setRetAmt] = useState(0);
  const [retReason, setRetReason] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, rRes, sRes, prRes] = await Promise.all([
        apiFetch<{ purchases: PurchaseRow[] }>('/api/purchases', { params: { branch_id: branchId } }),
        apiFetch<{ returns: typeof returns }>('/api/purchase-returns', { params: { branch_id: branchId } }),
        apiFetch<{ suppliers: Supplier[] }>('/api/suppliers'),
        apiFetch<{ products: Product[] }>('/api/catalog/products'),
      ]);
      setPurchases(pRes.purchases || []);
      setReturns(rRes.returns || []);
      setSuppliers(sRes.suppliers || []);
      setProducts(prRes.products || []);
      if ((sRes.suppliers || []).length > 0 && supplierId === 0) setSupplierId(sRes.suppliers[0].id);
    } catch (err) {
      toast('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [branchId, supplierId, toast]);

  useEffect(() => { void load(); }, [load]);

  const handleSave = async () => {
    if (!supplierId || items.length === 0) { toast('error', 'Select supplier and add items.'); return; }
    try {
      await apiFetch('/api/purchases', {
        method: 'POST',
        body: { branch_id: formBranchId, supplier_id: supplierId, doc_type: docType, purchase_date: purchaseDate, supplier_invoice_no: supInvNo, items },
      });
      toast('success', docType === 'po' ? 'Purchase order created.' : 'Purchase bill saved & stock updated.');
      setDrawerOpen(false);
      setItems([]);
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const handleReceivePo = async (id: number) => {
    try {
      await apiFetch(`/api/purchases/${id}/receive`, { method: 'POST' });
      toast('success', 'PO received & stock updated.');
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const handlePaySupplier = async () => {
    if (!payRow || payAmount <= 0) return;
    try {
      await apiFetch('/api/payments', {
        method: 'POST',
        body: {
          branch_id: payRow.branch_id,
          direction: 'out',
          party_type: 'supplier',
          party_id: payRow.supplier_id,
          party_name: payRow.supplier_name,
          purchase_id: payRow.id,
          ref_no: payRow.ref_no,
          payment_date: todayISO(),
          remarks: `Paid against ${payRow.ref_no}`,
          splits: [{ mode: payMode, amount: payAmount, bank_account_id: payBankId ? Number(payBankId) : null }],
        },
      });
      toast('success', 'Supplier payment recorded.');
      setPayRow(null);
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const handleSaveReturn = async () => {
    if (!retPurId || retAmt <= 0 || !retReason.trim()) return;
    try {
      await apiFetch('/api/purchase-returns', {
        method: 'POST',
        body: { purchase_id: Number(retPurId), return_date: todayISO(), total_amount: retAmt, reason: retReason.trim() },
      });
      toast('success', 'Purchase return recorded.');
      setRetOpen(false);
      setRetAmt(0);
      setRetReason('');
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const shown = purchases.filter((p) => p.doc_type === tab);

  return (
    <div className="space-y-4">
      <SectionTitle
        title="Purchases & POs"
        subtitle="Manage supplier bills, purchase orders, stock intake, and purchase returns."
        right={
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => setRetOpen(true)}>
              <RotateCcw className="h-3.5 w-3.5" /> Return
            </Button>
            <Button variant="primary" size="sm" onClick={() => { setDocType('invoice'); setItems([]); setDrawerOpen(true); }}>
              <Plus className="h-3.5 w-3.5" /> Add Purchase / PO
            </Button>
          </div>
        }
      />

      <div className="flex gap-1.5">
        {([['invoice', 'Purchase Bills'], ['po', 'Purchase Orders'], ['returns', `Returns (${returns.length})`]] as const).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${tab === k ? 'bg-[#2563EB] text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'}`}
          >
            {label}
          </button>
        ))}
      </div>

      <Card className="overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-400">Loading...</div>
        ) : tab === 'returns' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left">Return No.</th>
                  <th className="px-4 py-3 text-left">Bill Ref</th>
                  <th className="px-4 py-3 text-left">Supplier</th>
                  <th className="px-4 py-3 text-left">Date</th>
                  <th className="px-4 py-3 text-left">Reason</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {returns.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 font-semibold">{r.return_no}</td>
                    <td className="px-4 py-3 text-[#2563EB]">{r.ref_no}</td>
                    <td className="px-4 py-3">{r.supplier_name}</td>
                    <td className="px-4 py-3 tabular-nums">{formatDateIN(r.return_date)}</td>
                    <td className="px-4 py-3 text-slate-500">{r.reason}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatINR(r.total_amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : shown.length === 0 ? (
          <EmptyState title={`No ${tab === 'po' ? 'purchase orders' : 'purchase bills'}`} subtitle="Add your first supplier purchase to automatically update branch stock." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left">Ref No.</th>
                  <th className="px-4 py-3 text-left">Date</th>
                  <th className="px-4 py-3 text-left">Supplier</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                  <th className="px-4 py-3 text-left">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {shown.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3 font-semibold text-[#2563EB]">{p.ref_no}</td>
                    <td className="px-4 py-3 tabular-nums">{formatDateIN(p.purchase_date)}</td>
                    <td className="px-4 py-3 font-medium">{p.supplier_name}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatINR(p.grand_total)}</td>
                    <td className="px-4 py-3 text-right text-amber-700 tabular-nums">{formatINR(p.balance_amount)}</td>
                    <td className="px-4 py-3"><StatusText status={p.status} /></td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        {p.doc_type === 'po' && (
                          <Button variant="secondary" size="sm" onClick={() => void handleReceivePo(p.id)}>
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Receive
                          </Button>
                        )}
                        {p.doc_type === 'invoice' && p.balance_amount > 0.01 && (
                          <Button variant="ghost" size="sm" onClick={() => { setPayRow(p); setPayAmount(p.balance_amount); setPayBankId(banks[0] ? String(banks[0].id) : ''); }}>
                            <CreditCard className="h-3.5 w-3.5 text-emerald-600" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <SlideOver open={drawerOpen} wide title="New Purchase / PO" onClose={() => setDrawerOpen(false)}>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Document Type">
              <select className={inputCls} value={docType} onChange={(e) => setDocType(e.target.value as 'invoice' | 'po')}>
                <option value="invoice">Purchase Bill (Updates Stock)</option>
                <option value="po">Purchase Order (PO)</option>
              </select>
            </Field>
            <Field label="Supplier" required>
              <SearchableSelect
                options={suppliers.map(toSupplierOption)}
                value={supplierId ? String(supplierId) : ''}
                onChange={(val) => setSupplierId(val ? Number(val) : 0)}
                placeholder="Search & select supplier..."
                searchPlaceholder="Search supplier, phone, GSTIN..."
                emptyText="No suppliers found"
              />
            </Field>
            <Field label="Branch">
              <select className={inputCls} value={formBranchId} onChange={(e) => setFormBranchId(Number(e.target.value))}>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </Field>
            <Field label="Date">
              <input type="date" className={inputCls} value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} />
            </Field>
            <Field label="Supplier Invoice No." className="col-span-2">
              <input className={inputCls} value={supInvNo} onChange={(e) => setSupInvNo(e.target.value)} />
            </Field>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setItems((prev) => [...prev, { product_id: products[0]?.id || null, title: products[0]?.name || '', hsn_code: products[0]?.hsn_code || '', qty: 1, unit: 'Nos', rate: products[0]?.purchase_rate || 0, gst_rate: products[0]?.gst_rate || 5 }])}
          >
            <Plus className="h-3.5 w-3.5" /> Add Item
          </Button>
          {items.map((it, idx) => (
            <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
              <div className="col-span-5">
                <SearchableSelect
                  options={products.map((p) => toProductOption(p, 'purchase_rate'))}
                  value={it.product_id ? String(it.product_id) : ''}
                  onChange={(val) => {
                    const p = products.find((x) => x.id === Number(val));
                    setItems((prev) =>
                      prev.map((r, i) =>
                        i === idx
                          ? { ...r, product_id: p?.id || null, title: p?.name || '', hsn_code: p?.hsn_code || '', rate: p?.purchase_rate || 0, gst_rate: p?.gst_rate || 5 }
                          : r,
                      ),
                    );
                  }}
                  placeholder="Search product..."
                  searchPlaceholder="Search name, brand, model, SKU..."
                  emptyText="No products found"
                  minDropdownWidth={300}
                />
              </div>
              <input type="number" className={`${inputCls} col-span-2`} value={it.qty} onChange={(e) => setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, qty: Number(e.target.value) } : r)))} />
              <input type="number" className={`${inputCls} col-span-2`} value={it.rate} onChange={(e) => setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, rate: Number(e.target.value) } : r)))} />
              <input type="number" className={`${inputCls} col-span-2`} value={it.gst_rate} onChange={(e) => setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, gst_rate: Number(e.target.value) } : r)))} />
              <button type="button" onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))} className="col-span-1 text-red-500 flex justify-center"><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
          ))}
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <Button variant="secondary" onClick={() => setDrawerOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => void handleSave()}>Save</Button>
          </div>
        </div>
      </SlideOver>

      <Modal open={Boolean(payRow)} title={`Pay Supplier · ${payRow?.ref_no}`} onClose={() => setPayRow(null)}>
        <div className="space-y-3">
          <Field label="Amount (₹)"><input type="number" className={inputCls} value={payAmount} onChange={(e) => setPayAmount(Number(e.target.value))} /></Field>
          <Field label="Mode">
            <select className={inputCls} value={payMode} onChange={(e) => setPayMode(e.target.value)}>
              {['Cash', 'Bank Transfer', 'UPI', 'NEFT', 'RTGS', 'Cheque'].map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </Field>
          {payMode !== 'Cash' && (
            <Field label="Bank">
              <select className={inputCls} value={payBankId} onChange={(e) => setPayBankId(e.target.value)}>
                {banks.map((b) => <option key={b.id} value={String(b.id)}>{b.bank_name}</option>)}
              </select>
            </Field>
          )}
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setPayRow(null)}>Cancel</Button><Button variant="primary" onClick={() => void handlePaySupplier()}>Save</Button></div>
        </div>
      </Modal>

      <Modal open={retOpen} title="Add Purchase Return" onClose={() => setRetOpen(false)}>
        <div className="space-y-3">
          <Field label="Purchase Bill">
            <select className={inputCls} value={retPurId} onChange={(e) => setRetPurId(e.target.value)}>
              <option value="">Select bill...</option>
              {purchases.filter((p) => p.doc_type === 'invoice').map((p) => <option key={p.id} value={String(p.id)}>{p.ref_no} — {p.supplier_name}</option>)}
            </select>
          </Field>
          <Field label="Amount (₹)"><input type="number" className={inputCls} value={retAmt} onChange={(e) => setRetAmt(Number(e.target.value))} /></Field>
          <Field label="Reason"><input className={inputCls} value={retReason} onChange={(e) => setRetReason(e.target.value)} /></Field>
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setRetOpen(false)}>Cancel</Button><Button variant="primary" onClick={() => void handleSaveReturn()}>Save</Button></div>
        </div>
      </Modal>
    </div>
  );
};
