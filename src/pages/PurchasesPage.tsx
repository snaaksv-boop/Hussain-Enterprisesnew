import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2, CheckCircle2, RotateCcw, Eye, Download } from 'lucide-react';
import type { AuthUser, BankAccount, Branch, Product, Purchase, Supplier } from '../types';
import { apiFetch } from '../lib/api';
import { formatDateIN, formatINR, todayISO } from '../lib/format';
import { buildPurchasePdf } from '../lib/pdf';
import { PurchasePreviewModal } from '../components/PurchasePreviewModal';
import { Button, Card, EmptyState, Field, Modal, SectionTitle, SlideOver, StatusText, inputCls } from '../components/ui';
import { SearchableSelect, toProductOption, toSupplierOption } from '../components/SearchableSelect';

interface Props {
  user: AuthUser;
  branchId: string;
  branches: Branch[];
  banks: BankAccount[];
  settings: Record<string, string>;
  logoUrl?: string | null;
  toast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const PurchasesPage: React.FC<Props> = ({ user, branchId, branches, settings, logoUrl, toast }) => {
  const [tab, setTab] = useState<'invoice' | 'po' | 'returns'>('invoice');
  const [purchases, setPurchases] = useState<Purchase[]>([]);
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
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<Array<{ product_id: number | null; title: string; hsn_code: string; qty: number; unit: string; rate: number; gst_rate: number }>>([]);

  const [previewPurchase, setPreviewPurchase] = useState<Purchase | null>(null);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);

  const [retOpen, setRetOpen] = useState(false);
  const [retPurId, setRetPurId] = useState('');
  const [retAmt, setRetAmt] = useState(0);
  const [retReason, setRetReason] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, rRes, sRes, prRes] = await Promise.all([
        apiFetch<{ purchases: Purchase[] }>('/api/purchases', { params: { branch_id: branchId } }),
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
        body: {
          branch_id: formBranchId,
          supplier_id: supplierId,
          doc_type: docType,
          purchase_date: purchaseDate,
          supplier_invoice_no: supInvNo,
          notes,
          items,
        },
      });
      toast('success', docType === 'po' ? 'Purchase order created.' : 'Purchase bill saved & stock updated.');
      setDrawerOpen(false);
      setItems([]);
      setSupInvNo('');
      setNotes('');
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

  const handleViewPurchase = async (id: number) => {
    try {
      const res = await apiFetch<{ purchase: Purchase }>(`/api/purchases/${id}`);
      setPreviewPurchase(res.purchase);
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const handleDownloadPurchase = async (id: number) => {
    setDownloadingId(id);
    try {
      const res = await apiFetch<{ purchase: Purchase }>(`/api/purchases/${id}`);
      const pdf = await buildPurchasePdf({ purchase: res.purchase, settings, printedBy: user.name, logoUrl });
      pdf.save(`${res.purchase.ref_no.replace(/[/\\]/g, '_')}.pdf`);
      toast('success', `${res.purchase.doc_type === 'po' ? 'Purchase Order' : 'Purchase Bill'} PDF downloaded.`);
    } catch (err) {
      toast('error', (err as Error).message);
    } finally {
      setDownloadingId(null);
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

  const formTaxable = items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.rate) || 0), 0);
  const formTax = items.reduce((s, it) => s + ((Number(it.qty) || 0) * (Number(it.rate) || 0) * (Number(it.gst_rate) || 0)) / 100, 0);
  const formGrand = formTaxable + formTax;

  return (
    <div className="space-y-4">
      <SectionTitle
        title="Purchases & POs"
        subtitle="Manage supplier bills, purchase orders, stock intake, and returns. Click View or PDF to see full item prices."
        right={
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => setRetOpen(true)}>
              <RotateCcw className="h-3.5 w-3.5" /> Return
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setDocType(tab === 'po' ? 'po' : 'invoice');
                setItems([]);
                setSupInvNo('');
                setNotes('');
                setDrawerOpen(true);
              }}
            >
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
                  <th className="px-4 py-3 text-left">Supplier &amp; Items</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                  <th className="px-4 py-3 text-left">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {shown.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3 font-semibold text-[#2563EB] whitespace-nowrap">{p.ref_no}</td>
                    <td className="px-4 py-3 tabular-nums whitespace-nowrap">{formatDateIN(p.purchase_date)}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900 dark:text-slate-100">{p.supplier_name}</p>
                      {p.items_summary && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1">
                          {p.items_summary}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums whitespace-nowrap">{formatINR(p.grand_total)}</td>
                    <td className="px-4 py-3 text-right text-amber-700 tabular-nums whitespace-nowrap">{formatINR(p.balance_amount)}</td>
                    <td className="px-4 py-3 whitespace-nowrap"><StatusText status={p.status} /></td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void handleViewPurchase(p.id)}
                          title={p.doc_type === 'po' ? 'View PO details' : 'View Purchase Bill details'}
                        >
                          <Eye className="h-3.5 w-3.5 text-[#2563EB]" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={downloadingId === p.id}
                          onClick={() => void handleDownloadPurchase(p.id)}
                          title={p.doc_type === 'po' ? 'Download PO PDF' : 'Download Purchase Bill PDF'}
                        >
                          <Download className="h-3.5 w-3.5 text-slate-700 dark:text-slate-200" />
                        </Button>
                        {p.doc_type === 'po' && (
                          <Button variant="secondary" size="sm" onClick={() => void handleReceivePo(p.id)}>
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Receive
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

          <div className="flex items-center justify-between pt-1">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Items &amp; Purchase Prices</span>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setItems((prev) => [...prev, { product_id: products[0]?.id || null, title: products[0]?.name || '', hsn_code: products[0]?.hsn_code || '', qty: 1, unit: 'Nos', rate: products[0]?.purchase_rate || 0, gst_rate: products[0]?.gst_rate || 5 }])}
            >
              <Plus className="h-3.5 w-3.5" /> Add Item
            </Button>
          </div>

          {items.length > 0 && (
            <div className="grid grid-cols-12 gap-1.5 px-1 text-[10px] font-semibold text-slate-500">
              <span className="col-span-5">Product</span>
              <span className="col-span-2">Qty</span>
              <span className="col-span-2">Price (₹)</span>
              <span className="col-span-2">GST %</span>
              <span className="col-span-1" />
            </div>
          )}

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

          {items.length > 0 && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 p-3 text-xs space-y-1">
              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                <span>Taxable Subtotal</span>
                <span className="tabular-nums font-medium">{formatINR(formTaxable)}</span>
              </div>
              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                <span>GST (CGST + SGST)</span>
                <span className="tabular-nums font-medium">{formatINR(formTax)}</span>
              </div>
              <div className="flex justify-between pt-1 border-t border-slate-200 dark:border-slate-700 font-bold text-[#2563EB]">
                <span>Grand Total</span>
                <span className="tabular-nums">{formatINR(formGrand)}</span>
              </div>
            </div>
          )}

          <Field label="Notes / Remarks (optional)">
            <textarea className={inputCls} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Delivery terms or reference notes..." />
          </Field>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <Button variant="secondary" onClick={() => setDrawerOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => void handleSave()}>Save</Button>
          </div>
        </div>
      </SlideOver>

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

      <PurchasePreviewModal
        open={Boolean(previewPurchase)}
        purchase={previewPurchase}
        settings={settings}
        printedBy={user.name}
        logoUrl={logoUrl}
        onClose={() => setPreviewPurchase(null)}
        onToast={toast}
      />
    </div>
  );
};
