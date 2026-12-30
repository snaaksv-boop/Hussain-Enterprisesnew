import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Copy, RefreshCw, Trash2, Save } from 'lucide-react';
import type { AuthUser, ChildLineItem, ComboTemplate, Product } from '../types';
import { apiFetch } from '../lib/api';
import { formatINR } from '../lib/format';
import { Button, Card, ConfirmModal, Field, SectionTitle, SlideOver, inputCls } from '../components/ui';
import { SearchableSelect, toProductOption } from '../components/SearchableSelect';

interface Props {
  user: AuthUser;
  toast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const CombosPage: React.FC<Props> = ({ toast }) => {
  const [combos, setCombos] = useState<ComboTemplate[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<ComboTemplate | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ComboTemplate | null>(null);

  const [name, setName] = useState('');
  const [category, setCategory] = useState('On-grid');
  const [capacityKw, setCapacityKw] = useState(3);
  const [description, setDescription] = useState('');
  const [sellingPrice, setSellingPrice] = useState(0);
  const [gstRate, setGstRate] = useState(5);
  const [items, setItems] = useState<ChildLineItem[]>([]);

  const productOptions = useMemo(() => products.map((p) => toProductOption(p, 'retail_rate')), [products]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [res, pRes] = await Promise.all([
        apiFetch<{ combos: ComboTemplate[] }>('/api/combos'),
        apiFetch<{ products: Product[] }>('/api/catalog/products'),
      ]);
      setCombos(res.combos || []);
      setProducts(pRes.products || []);
    } catch (err) {
      toast('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => { void load(); }, [load]);

  const addProductComponent = (productId: string) => {
    const p = products.find((x) => String(x.id) === productId);
    if (!p) return;
    setItems((prev) => [
      ...prev,
      {
        product_id: p.id,
        item_name: p.name,
        brand: p.brand || '',
        model: p.model || '',
        hsn_code: p.hsn_code || '85414300',
        qty: 1,
        unit: p.unit || 'Nos',
        rate: p.retail_rate || 0,
        discount_pct: 0,
        gst_rate: p.gst_rate ?? gstRate,
      },
    ]);
  };

  const replaceComponentWithProduct = (idx: number, productId: string) => {
    const p = products.find((x) => String(x.id) === productId);
    if (!p) return;
    setItems((prev) =>
      prev.map((r, i) =>
        i === idx
          ? {
              ...r,
              product_id: p.id,
              item_name: p.name,
              brand: p.brand || '',
              model: p.model || '',
              hsn_code: p.hsn_code || '85414300',
              unit: p.unit || 'Nos',
              rate: p.retail_rate || 0,
              gst_rate: p.gst_rate ?? gstRate,
            }
          : r,
      ),
    );
  };

  const openNew = () => {
    setEditing(null);
    setName('');
    setCategory('On-grid');
    setCapacityKw(3);
    setDescription('');
    setSellingPrice(0);
    setGstRate(5);
    setItems([{ item_name: '', hsn_code: '85414300', qty: 1, unit: 'Nos', rate: 0, discount_pct: 0, gst_rate: 5 }]);
    setDrawerOpen(true);
  };

  const openEdit = (cb: ComboTemplate) => {
    setEditing(cb);
    setName(cb.name);
    setCategory(cb.category);
    setCapacityKw(cb.capacity_kw);
    setDescription(cb.description || '');
    setSellingPrice(cb.selling_price);
    setGstRate(cb.gst_rate);
    setItems((cb.items || []).map((c) => ({ ...c })));
    setDrawerOpen(true);
  };

  const handleSave = async () => {
    if (!name.trim()) { toast('error', 'Combo name is required.'); return; }
    const cleanItems = items.filter((c) => c.item_name.trim());
    if (cleanItems.length === 0) { toast('error', 'Add at least one component item.'); return; }
    try {
      const body = { name, category, capacity_kw: capacityKw, description, selling_price: sellingPrice, gst_rate: gstRate, items: cleanItems };
      if (editing) {
        await apiFetch(`/api/combos/${editing.id}`, { method: 'PUT', body });
        toast('success', 'Combo template updated.');
      } else {
        await apiFetch('/api/combos', { method: 'POST', body });
        toast('success', 'Combo template created.');
      }
      setDrawerOpen(false);
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const handleDuplicate = async (id: number) => {
    try {
      await apiFetch(`/api/combos/${id}/duplicate`, { method: 'POST' });
      toast('success', 'Combo duplicated.');
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const handleRestore = async (id: number) => {
    try {
      await apiFetch(`/api/combos/${id}/restore-default`, { method: 'POST' });
      toast('success', 'Default combo items restored.');
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiFetch(`/api/combos/${deleteTarget.id}`, { method: 'DELETE' });
      toast('success', 'Combo moved to recycle bin.');
      setDeleteTarget(null);
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  return (
    <div className="space-y-4">
      <SectionTitle
        title="Combo Builder"
        subtitle="Create reusable 1KW–20KW On-grid, Off-grid & Hybrid solar kit templates. Edit components freely anytime."
        right={
          <Button variant="primary" onClick={openNew}>
            <Plus className="h-3.5 w-3.5" /> Create Combo
          </Button>
        }
      />

      {loading ? (
        <Card className="p-8 text-center text-xs text-slate-400">Loading combo templates...</Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {combos.map((cb) => (
            <Card key={cb.id} className="p-4 flex flex-col justify-between gap-3">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-display text-sm font-bold text-slate-900 dark:text-white">{cb.name}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">{cb.category} · {cb.capacity_kw} kW · v{cb.version}</p>
                  </div>
                  <p className="font-display text-sm font-bold text-[#2563EB] tabular-nums">{formatINR(cb.selling_price, false)}</p>
                </div>
                {cb.description && <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-2">{cb.description}</p>}
                <div className="mt-3 border-t border-slate-100 dark:border-slate-800 pt-2 space-y-1 max-h-36 overflow-y-auto">
                  {(cb.items || []).slice(0, 6).map((it, idx) => (
                    <div key={idx} className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                      <span className="truncate pr-2">{it.item_name}</span>
                      <span className="tabular-nums shrink-0 text-slate-500">{it.qty} {it.unit}</span>
                    </div>
                  ))}
                  {(cb.items || []).length > 6 && (
                    <p className="text-[10px] text-slate-400">+{cb.items.length - 6} more items</p>
                  )}
                </div>
              </div>
              <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-2.5">
                <span className="text-[11px] text-slate-500">{cb.items?.length || 0} items · GST {cb.gst_rate}%</span>
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="sm" onClick={() => openEdit(cb)} title="Edit"><Pencil className="h-3.5 w-3.5" /></Button>
                  <Button variant="ghost" size="sm" onClick={() => void handleDuplicate(cb.id)} title="Duplicate"><Copy className="h-3.5 w-3.5" /></Button>
                  <Button variant="ghost" size="sm" onClick={() => void handleRestore(cb.id)} title="Restore Defaults"><RefreshCw className="h-3.5 w-3.5" /></Button>
                  <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(cb)} title="Delete"><Trash2 className="h-3.5 w-3.5 text-red-500" /></Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <SlideOver
        open={drawerOpen}
        wide
        title={editing ? `Edit Combo · ${editing.name}` : 'Create Solar Combo Template'}
        onClose={() => setDrawerOpen(false)}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Combo Name" required>
              <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. EASTMAN 3KW FULL KIT" />
            </Field>
            <Field label="Category">
              <select className={inputCls} value={category} onChange={(e) => setCategory(e.target.value)}>
                {['On-grid', 'Off-grid', 'Hybrid', 'Custom'].map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </Field>
            <Field label="Capacity (kW)">
              <input type="number" step="0.5" className={inputCls} value={capacityKw} onChange={(e) => setCapacityKw(Number(e.target.value))} />
            </Field>
            <Field label="Selling Price (₹)">
              <input type="number" className={inputCls} value={sellingPrice} onChange={(e) => setSellingPrice(Number(e.target.value))} />
            </Field>
            <Field label="GST Rate (%)">
              <input type="number" className={inputCls} value={gstRate} onChange={(e) => setGstRate(Number(e.target.value))} />
            </Field>
          </div>
          <Field label="Description">
            <input className={inputCls} value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>

          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-100">Combo Components ({items.length})</span>
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="w-56 sm:w-64">
                  <SearchableSelect
                    options={productOptions}
                    value=""
                    onChange={addProductComponent}
                    placeholder="Search & add product..."
                    searchPlaceholder="Search name, brand, model, SKU..."
                    emptyText="No products found"
                    compact
                    resetOnSelect
                    minDropdownWidth={300}
                  />
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setItems((prev) => [...prev, { item_name: '', hsn_code: '85414300', qty: 1, unit: 'Nos', rate: 0, discount_pct: 0, gst_rate: gstRate }])}
                >
                  <Plus className="h-3.5 w-3.5" /> Blank Row
                </Button>
              </div>
            </div>
            {items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                <div className="col-span-5 flex items-center gap-1 min-w-0">
                  <SearchableSelect
                    options={productOptions}
                    value={it.product_id ? String(it.product_id) : ''}
                    onChange={(pid) => replaceComponentWithProduct(idx, pid)}
                    searchPlaceholder="Search product to replace..."
                    emptyText="No products found"
                    compact
                    triggerIconOnly
                    triggerTitle="Search & select catalog product"
                    minDropdownWidth={300}
                    className="shrink-0"
                  />
                  <input
                    className={`${inputCls} py-1.5 min-w-0`}
                    placeholder="Component name"
                    value={it.item_name}
                    onChange={(e) => setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, item_name: e.target.value } : r)))}
                  />
                </div>
                <input
                  className={`${inputCls} col-span-2 py-1.5`}
                  placeholder="HSN"
                  value={it.hsn_code || ''}
                  onChange={(e) => setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, hsn_code: e.target.value } : r)))}
                />
                <input
                  type="number"
                  className={`${inputCls} col-span-2 py-1.5`}
                  value={it.qty}
                  onChange={(e) => setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, qty: Number(e.target.value) } : r)))}
                />
                <input
                  className={`${inputCls} col-span-2 py-1.5`}
                  value={it.unit}
                  onChange={(e) => setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, unit: e.target.value } : r)))}
                />
                <button type="button" onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))} className="col-span-1 flex justify-center text-red-500">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <Button variant="secondary" onClick={() => setDrawerOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => void handleSave()}>
              <Save className="h-3.5 w-3.5" /> Save Combo
            </Button>
          </div>
        </div>
      </SlideOver>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Combo"
        message={`Move "${deleteTarget?.name}" to the recycle bin?`}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
