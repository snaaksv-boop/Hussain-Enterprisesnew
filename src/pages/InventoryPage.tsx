import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, ArrowLeftRight, Search, Pencil } from 'lucide-react';
import type { AuthUser, Branch, Product } from '../types';
import { apiFetch } from '../lib/api';
import { formatDateIN, formatINR } from '../lib/format';
import { Button, Card, Field, Modal, SectionTitle, SlideOver, inputCls } from '../components/ui';
import { SearchableSelect, toProductOption } from '../components/SearchableSelect';

interface Props {
  user: AuthUser;
  branchId: string;
  branches: Branch[];
  toast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

const CATEGORIES = [
  'Solar Panels', 'Solar Inverters', 'Batteries', 'Solar Structures', 'ACDB', 'DCDB',
  'Solar Cables', 'Earthing Materials', 'Installation Accessories', 'Electrical Products', 'Other Products',
];

export const InventoryPage: React.FC<Props> = ({ branchId, branches, toast }) => {
  const [tab, setTab] = useState<'products' | 'movements'>('products');
  const [products, setProducts] = useState<Product[]>([]);
  const productOptions = useMemo(() => products.map((p) => toProductOption(p, 'retail_rate')), [products]);
  const [movements, setMovements] = useState<Array<{ id: number; created_at: string; product_name: string; branch_name: string; movement_type: string; qty: number; ref_no: string; notes: string }>>([]);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState({ sku: '', name: '', category: CATEGORIES[0], brand: '', model: '', unit: 'Nos', hsn_code: '85414300', gst_rate: 5, purchase_rate: 0, wholesale_rate: 0, retail_rate: 0, min_stock: 5 });

  const [moveOpen, setMoveOpen] = useState(false);
  const [moveProdId, setMoveProdId] = useState(0);
  const [moveType, setMoveType] = useState('in');
  const [moveQty, setMoveQty] = useState(1);
  const [moveBranch, setMoveBranch] = useState(branches[0]?.id || 1);
  const [moveTarget, setMoveTarget] = useState(branches[1]?.id || branches[0]?.id || 1);
  const [moveNotes, setMoveNotes] = useState('');

  const load = useCallback(async () => {
    try {
      const [pRes, mRes] = await Promise.all([
        apiFetch<{ products: Product[] }>('/api/products', { params: { branch_id: branchId } }),
        apiFetch<{ movements: typeof movements }>('/api/stock/movements', { params: { branch_id: branchId } }),
      ]);
      setProducts(pRes.products || []);
      setMovements(mRes.movements || []);
    } catch (err) {
      toast('error', (err as Error).message);
    }
  }, [branchId, toast]);

  useEffect(() => { void load(); }, [load]);

  const openEdit = (p: Product | null) => {
    setEditing(p);
    setForm(
      p
        ? { sku: p.sku, name: p.name, category: p.category, brand: p.brand, model: p.model, unit: p.unit, hsn_code: p.hsn_code, gst_rate: p.gst_rate, purchase_rate: p.purchase_rate, wholesale_rate: p.wholesale_rate, retail_rate: p.retail_rate, min_stock: p.min_stock }
        : { sku: '', name: '', category: CATEGORIES[0], brand: '', model: '', unit: 'Nos', hsn_code: '85414300', gst_rate: 5, purchase_rate: 0, wholesale_rate: 0, retail_rate: 0, min_stock: 5 },
    );
    setDrawerOpen(true);
  };

  const handleSave = async () => {
    if (!form.name.trim() || !form.sku.trim()) { toast('error', 'SKU and product name are required.'); return; }
    try {
      if (editing) {
        await apiFetch(`/api/products/${editing.id}`, { method: 'PUT', body: form });
        toast('success', 'Product updated.');
      } else {
        await apiFetch('/api/products', { method: 'POST', body: form });
        toast('success', 'Product added.');
      }
      setDrawerOpen(false);
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const handleMove = async () => {
    if (!moveProdId || moveQty <= 0) return;
    try {
      await apiFetch('/api/stock/move', {
        method: 'POST',
        body: { product_id: moveProdId, branch_id: moveBranch, target_branch_id: moveType === 'transfer' ? moveTarget : null, movement_type: moveType, qty: moveQty, notes: moveNotes },
      });
      toast('success', 'Stock updated.');
      setMoveOpen(false);
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const filtered = products.filter((p) => {
    if (catFilter !== 'all' && p.category !== catFilter) return false;
    if (!search.trim()) return true;
    const s = search.toLowerCase();
    return p.name.toLowerCase().includes(s) || p.sku.toLowerCase().includes(s) || (p.brand || '').toLowerCase().includes(s);
  });

  return (
    <div className="space-y-4">
      <SectionTitle
        title="Inventory & Stock"
        subtitle="Track branch-wise stock, HSN codes, pricing tiers, transfers, damages, and movement history."
        right={
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => { setMoveProdId(products[0]?.id || 0); setMoveOpen(true); }}>
              <ArrowLeftRight className="h-3.5 w-3.5" /> Stock Move
            </Button>
            <Button variant="primary" size="sm" onClick={() => openEdit(null)}>
              <Plus className="h-3.5 w-3.5" /> Add Product
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1.5">
          {([['products', `Products (${products.length})`], ['movements', 'Stock History']] as const).map(([k, label]) => (
            <button key={k} type="button" onClick={() => setTab(k)} className={`rounded-lg px-3 py-1.5 text-xs font-medium ${tab === k ? 'bg-[#2563EB] text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'}`}>
              {label}
            </button>
          ))}
        </div>
        {tab === 'products' && (
          <div className="flex items-center gap-2">
            <select className={`${inputCls} w-44`} value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
              <option value="all">All Categories</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <div className="relative w-52">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input className={`${inputCls} pl-8`} placeholder="Search SKU / name..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          </div>
        )}
      </div>

      <Card className="overflow-hidden">
        {tab === 'products' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left">SKU</th>
                  <th className="px-4 py-3 text-left">Product</th>
                  <th className="px-4 py-3 text-left">Category</th>
                  <th className="px-4 py-3 text-left">HSN</th>
                  <th className="px-4 py-3 text-right">Purchase</th>
                  <th className="px-4 py-3 text-right">Retail</th>
                  <th className="px-4 py-3 text-right">Stock</th>
                  <th className="px-4 py-3 text-right">Edit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((p) => {
                  const qty = Number(p.stock_qty ?? p.qty ?? 0);
                  const low = qty <= p.min_stock;
                  return (
                    <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-500">{p.sku}</td>
                      <td className="px-4 py-3 font-medium">{p.name}{p.brand ? <span className="text-slate-400"> · {p.brand}</span> : null}</td>
                      <td className="px-4 py-3 text-slate-500">{p.category}</td>
                      <td className="px-4 py-3 tabular-nums text-slate-500">{p.hsn_code}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{formatINR(p.purchase_rate, false)}</td>
                      <td className="px-4 py-3 text-right tabular-nums font-semibold">{formatINR(p.retail_rate, false)}</td>
                      <td className={`px-4 py-3 text-right font-bold tabular-nums ${low ? 'text-red-600' : 'text-emerald-700 dark:text-emerald-400'}`}>{qty} {p.unit}</td>
                      <td className="px-4 py-3 text-right"><Button variant="ghost" size="sm" onClick={() => openEdit(p)}><Pencil className="h-3.5 w-3.5" /></Button></td>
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
                  <th className="px-4 py-3 text-left">Date</th>
                  <th className="px-4 py-3 text-left">Product</th>
                  <th className="px-4 py-3 text-left">Branch</th>
                  <th className="px-4 py-3 text-left">Type</th>
                  <th className="px-4 py-3 text-right">Qty</th>
                  <th className="px-4 py-3 text-left">Ref / Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {movements.map((m) => (
                  <tr key={m.id}>
                    <td className="px-4 py-2.5 tabular-nums text-slate-500">{formatDateIN(m.created_at)}</td>
                    <td className="px-4 py-2.5 font-medium">{m.product_name}</td>
                    <td className="px-4 py-2.5 text-slate-500">{m.branch_name}</td>
                    <td className="px-4 py-2.5 uppercase text-[10px] font-semibold">{m.movement_type}</td>
                    <td className="px-4 py-2.5 text-right font-bold tabular-nums">{m.qty}</td>
                    <td className="px-4 py-2.5 text-slate-500">{[m.ref_no, m.notes].filter(Boolean).join(' · ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <SlideOver open={drawerOpen} title={editing ? 'Edit Product' : 'Add Product'} onClose={() => setDrawerOpen(false)}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="SKU" required><input className={inputCls} value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} /></Field>
          <Field label="HSN Code"><input className={inputCls} value={form.hsn_code} onChange={(e) => setForm({ ...form, hsn_code: e.target.value })} /></Field>
          <Field label="Product Name" required className="col-span-2"><input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Category"><select className={inputCls} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</select></Field>
          <Field label="Brand"><input className={inputCls} value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} /></Field>
          <Field label="Model"><input className={inputCls} value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} /></Field>
          <Field label="Unit"><input className={inputCls} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} /></Field>
          <Field label="GST %"><input type="number" className={inputCls} value={form.gst_rate} onChange={(e) => setForm({ ...form, gst_rate: Number(e.target.value) })} /></Field>
          <Field label="Min Stock"><input type="number" className={inputCls} value={form.min_stock} onChange={(e) => setForm({ ...form, min_stock: Number(e.target.value) })} /></Field>
          <Field label="Purchase Rate (₹)"><input type="number" className={inputCls} value={form.purchase_rate} onChange={(e) => setForm({ ...form, purchase_rate: Number(e.target.value) })} /></Field>
          <Field label="Wholesale Rate (₹)"><input type="number" className={inputCls} value={form.wholesale_rate} onChange={(e) => setForm({ ...form, wholesale_rate: Number(e.target.value) })} /></Field>
          <Field label="Retail Rate (₹)" className="col-span-2"><input type="number" className={inputCls} value={form.retail_rate} onChange={(e) => setForm({ ...form, retail_rate: Number(e.target.value) })} /></Field>
          <div className="col-span-2 flex justify-end gap-2 pt-3"><Button variant="secondary" onClick={() => setDrawerOpen(false)}>Cancel</Button><Button variant="primary" onClick={() => void handleSave()}>Save Product</Button></div>
        </div>
      </SlideOver>

      <Modal open={moveOpen} title="Stock Movement / Transfer" onClose={() => setMoveOpen(false)}>
        <div className="space-y-3">
          <Field label="Product">
            <SearchableSelect
              options={productOptions}
              value={moveProdId ? String(moveProdId) : ''}
              onChange={(val) => setMoveProdId(val ? Number(val) : 0)}
              placeholder="Search & select product..."
              searchPlaceholder="Search name, brand, model, SKU..."
              emptyText="No products found"
            />
          </Field>
          <Field label="Movement Type">
            <select className={inputCls} value={moveType} onChange={(e) => setMoveType(e.target.value)}>
              <option value="in">Stock In</option>
              <option value="out">Stock Out</option>
              <option value="transfer">Branch Transfer</option>
              <option value="damaged">Damaged</option>
              <option value="reserve">Reserve</option>
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="From Branch"><select className={inputCls} value={moveBranch} onChange={(e) => setMoveBranch(Number(e.target.value))}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
            {moveType === 'transfer' && (
              <Field label="To Branch"><select className={inputCls} value={moveTarget} onChange={(e) => setMoveTarget(Number(e.target.value))}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
            )}
          </div>
          <Field label="Quantity"><input type="number" className={inputCls} value={moveQty} onChange={(e) => setMoveQty(Number(e.target.value))} /></Field>
          <Field label="Notes"><input className={inputCls} value={moveNotes} onChange={(e) => setMoveNotes(e.target.value)} /></Field>
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setMoveOpen(false)}>Cancel</Button><Button variant="primary" onClick={() => void handleMove()}>Submit</Button></div>
        </div>
      </Modal>
    </div>
  );
};
