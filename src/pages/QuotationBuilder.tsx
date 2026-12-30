import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Plus, Trash2, Layers, Package, Save, ChevronDown, ChevronUp, RefreshCw } from 'lucide-react';
import type { AuthUser, BankAccount, Branch, ChildLineItem, ComboTemplate, Customer, DocLineItem, Product, Quotation } from '../types';
import { apiFetch } from '../lib/api';
import { calcDocumentTotals, formatINR, todayISO } from '../lib/format';
import { Button, Card, Field, inputCls } from '../components/ui';
import { SearchableSelect, toComboOption, toCustomerOption, toProductOption } from '../components/SearchableSelect';

interface Props {
  user: AuthUser;
  editId: number | null;
  branches: Branch[];
  activeBranchId: string;
  settings: Record<string, string>;
  banks: BankAccount[];
  logoUrl: string | null;
  onBack: () => void;
  onSaved: () => void;
  toast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const QuotationBuilder: React.FC<Props> = ({
  editId,
  branches,
  activeBranchId,
  settings,
  onBack,
  onSaved,
  toast,
}) => {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [combos, setCombos] = useState<ComboTemplate[]>([]);
  const [saving, setSaving] = useState(false);

  const [branchId, setBranchId] = useState<number>(activeBranchId !== 'all' ? Number(activeBranchId) : (branches[0]?.id || 1));
  const [customerId, setCustomerId] = useState<number>(0);
  const [quoteDate, setQuoteDate] = useState(todayISO());
  const [validUntil, setValidUntil] = useState('');
  const [expectedDelivery, setExpectedDelivery] = useState('');
  const [pricingMode, setPricingMode] = useState<'inclusive' | 'exclusive'>('inclusive');
  const [taxType, setTaxType] = useState<'cgst_sgst' | 'igst'>('cgst_sgst');
  const [status, setStatus] = useState('Draft');
  const [overallDiscType, setOverallDiscType] = useState<'flat' | 'percent'>('flat');
  const [overallDiscVal, setOverallDiscVal] = useState(0);
  const [transportCharge, setTransportCharge] = useState(0);
  const [installCharge, setInstallCharge] = useState(0);
  const [otherCharge, setOtherCharge] = useState(0);
  const [manualAdjustment, setManualAdjustment] = useState(0);
  const [advanceAmount, setAdvanceAmount] = useState(0);
  const [termsText, setTermsText] = useState(settings.default_terms || '');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<DocLineItem[]>([]);
  const [expandedIdx, setExpandedIdx] = useState<Record<number, boolean>>({});
  const [pickComboId, setPickComboId] = useState('');
  const [pickProductId, setPickProductId] = useState('');

  const loadMasterData = useCallback(async () => {
    try {
      const [cRes, pRes, cbRes] = await Promise.all([
        apiFetch<{ customers: Customer[] }>('/api/customers'),
        apiFetch<{ products: Product[] }>('/api/catalog/products'),
        apiFetch<{ combos: ComboTemplate[] }>('/api/combos'),
      ]);
      setCustomers(cRes.customers || []);
      setProducts(pRes.products || []);
      setCombos(cbRes.combos || []);
      if (!editId && (cRes.customers || []).length > 0 && customerId === 0) {
        setCustomerId(cRes.customers[0].id);
      }
    } catch (err) {
      toast('error', (err as Error).message);
    }
  }, [editId, customerId, toast]);

  useEffect(() => { void loadMasterData(); }, [loadMasterData]);

  useEffect(() => {
    if (!editId) return;
    void apiFetch<{ quotation: Quotation }>(`/api/quotations/${editId}`).then((res) => {
      const q = res.quotation;
      setBranchId(q.branch_id);
      setCustomerId(q.customer_id);
      setQuoteDate(q.quote_date);
      setValidUntil(q.valid_until || '');
      setExpectedDelivery(q.expected_delivery || '');
      setPricingMode(q.pricing_mode || 'inclusive');
      setTaxType(q.tax_type || 'cgst_sgst');
      setStatus(q.status || 'Draft');
      setOverallDiscType(q.overall_discount_type || 'flat');
      setOverallDiscVal(q.overall_discount_value || 0);
      setTransportCharge(q.transport_charge || 0);
      setInstallCharge(q.installation_charge || 0);
      setOtherCharge(q.other_charge || 0);
      setManualAdjustment(q.manual_adjustment || 0);
      setAdvanceAmount(q.advance_amount || 0);
      setTermsText(q.terms_text || '');
      setNotes(q.notes || '');
      setItems(q.items || []);
    }).catch((err) => toast('error', (err as Error).message));
  }, [editId, toast]);

  const customerOptions = useMemo(() => customers.map(toCustomerOption), [customers]);
  const productOptions = useMemo(() => products.map((p) => toProductOption(p, 'retail_rate')), [products]);
  const comboOptions = useMemo(() => combos.map(toComboOption), [combos]);

  const calc = calcDocumentTotals({
    items,
    pricing_mode: pricingMode,
    tax_type: taxType,
    overall_discount_type: overallDiscType,
    overall_discount_value: overallDiscVal,
    transport_charge: transportCharge,
    installation_charge: installCharge,
    other_charge: otherCharge,
    manual_adjustment: manualAdjustment,
    advance_amount: advanceAmount,
  });

  const addNormalProduct = () => {
    const p = products.find((x) => String(x.id) === pickProductId);
    const next: DocLineItem = p
      ? {
          line_type: 'normal',
          product_id: p.id,
          title: p.name,
          description: p.description || '',
          brand: p.brand || '',
          model: p.model || '',
          hsn_code: p.hsn_code || '',
          qty: 1,
          unit: p.unit || 'Nos',
          rate: p.retail_rate || 0,
          discount_pct: 0,
          gst_rate: p.gst_rate ?? 5,
          child_items: [],
        }
      : {
          line_type: 'normal',
          title: '',
          description: '',
          brand: '',
          model: '',
          hsn_code: '',
          qty: 1,
          unit: 'Nos',
          rate: 0,
          discount_pct: 0,
          gst_rate: 5,
          child_items: [],
        };
    setItems((prev) => [...prev, next]);
    setPickProductId('');
  };

  const addBundle = () => {
    const idx = items.length;
    setItems((prev) => [
      ...prev,
      {
        line_type: 'bundle',
        title: 'Custom Solar Bundle',
        description: '',
        brand: '',
        model: '',
        hsn_code: '85414300',
        qty: 1,
        unit: 'Set',
        rate: 0,
        discount_pct: 0,
        gst_rate: 5,
        child_items: [],
      },
    ]);
    setExpandedIdx((e) => ({ ...e, [idx]: true }));
  };

  const addCombo = () => {
    const cb = combos.find((x) => String(x.id) === pickComboId);
    if (!cb) return;
    const idx = items.length;
    setItems((prev) => [
      ...prev,
      {
        line_type: 'combo',
        combo_id: cb.id,
        combo_version_snapshot: cb.version,
        is_combo_customized: false,
        title: cb.name,
        description: cb.description || '',
        brand: '',
        model: `${cb.capacity_kw}KW ${cb.category}`,
        hsn_code: '85414300',
        qty: 1,
        unit: 'Set',
        rate: cb.selling_price || 0,
        discount_pct: 0,
        gst_rate: cb.gst_rate ?? 5,
        child_items: (cb.items || []).map((c) => ({ ...c })),
      },
    ]);
    setExpandedIdx((e) => ({ ...e, [idx]: true }));
    setPickComboId('');
  };

  const updateLine = (idx: number, patch: Partial<DocLineItem>) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };

  const updateChild = (idx: number, cidx: number, patch: Partial<ChildLineItem>) => {
    setItems((prev) =>
      prev.map((it, i) => {
        if (i !== idx) return it;
        const nextChildren = (it.child_items || []).map((c, ci) => (ci === cidx ? { ...c, ...patch } : c));
        return { ...it, child_items: nextChildren, is_combo_customized: it.line_type === 'combo' ? true : it.is_combo_customized };
      }),
    );
  };

  const addChildRow = (idx: number) => {
    setItems((prev) =>
      prev.map((it, i) =>
        i !== idx
          ? it
          : {
              ...it,
              is_combo_customized: it.line_type === 'combo' ? true : it.is_combo_customized,
              child_items: [
                ...(it.child_items || []),
                { item_name: '', hsn_code: '85414300', qty: 1, unit: 'Nos', rate: 0, discount_pct: 0, gst_rate: it.gst_rate },
              ],
            },
      ),
    );
  };

  const addChildProduct = (idx: number, productId: string) => {
    const p = products.find((x) => String(x.id) === productId);
    if (!p) return;
    setItems((prev) =>
      prev.map((it, i) =>
        i !== idx
          ? it
          : {
              ...it,
              is_combo_customized: it.line_type === 'combo' ? true : it.is_combo_customized,
              child_items: [
                ...(it.child_items || []),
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
                  gst_rate: p.gst_rate ?? it.gst_rate,
                },
              ],
            },
      ),
    );
  };

  const replaceChildWithProduct = (idx: number, cidx: number, productId: string) => {
    const p = products.find((x) => String(x.id) === productId);
    if (!p) return;
    updateChild(idx, cidx, {
      product_id: p.id,
      item_name: p.name,
      brand: p.brand || '',
      model: p.model || '',
      hsn_code: p.hsn_code || '85414300',
      unit: p.unit || 'Nos',
      rate: p.retail_rate || 0,
      gst_rate: p.gst_rate ?? 5,
    });
  };

  const removeChildRow = (idx: number, cidx: number) => {
    setItems((prev) =>
      prev.map((it, i) =>
        i !== idx
          ? it
          : {
              ...it,
              is_combo_customized: it.line_type === 'combo' ? true : it.is_combo_customized,
              child_items: (it.child_items || []).filter((_, ci) => ci !== cidx),
            },
      ),
    );
  };

  const restoreComboFromMaster = (idx: number) => {
    const it = items[idx];
    const master = combos.find((c) => c.id === it.combo_id);
    if (!master) return;
    updateLine(idx, {
      title: master.name,
      rate: master.selling_price,
      gst_rate: master.gst_rate,
      is_combo_customized: false,
      child_items: master.items.map((c) => ({ ...c })),
    });
    toast('info', 'Combo restored from master template.');
  };

  const updateMasterComboTemplate = async (idx: number) => {
    const it = items[idx];
    if (!it.combo_id) return;
    const master = combos.find((c) => c.id === it.combo_id);
    if (!master) return;
    try {
      await apiFetch(`/api/combos/${it.combo_id}`, {
        method: 'PUT',
        body: {
          name: it.title,
          category: master.category,
          capacity_kw: master.capacity_kw,
          description: it.description,
          selling_price: it.rate,
          gst_rate: it.gst_rate,
          change_note: 'Updated from Quotation Builder',
          items: it.child_items,
        },
      });
      updateLine(idx, { is_combo_customized: false });
      toast('success', 'Master combo template updated!');
      void loadMasterData();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const handleSave = async () => {
    if (!customerId) { toast('error', 'Please select a customer.'); return; }
    if (items.length === 0) { toast('error', 'Please add at least one item, bundle, or combo.'); return; }
    setSaving(true);
    try {
      const body = {
        branch_id: branchId,
        customer_id: customerId,
        quote_date: quoteDate,
        valid_until: validUntil,
        expected_delivery: expectedDelivery,
        pricing_mode: pricingMode,
        tax_type: taxType,
        status,
        overall_discount_type: overallDiscType,
        overall_discount_value: overallDiscVal,
        transport_charge: transportCharge,
        installation_charge: installCharge,
        other_charge: otherCharge,
        manual_adjustment: manualAdjustment,
        advance_amount: advanceAmount,
        terms_text: termsText,
        notes,
        items: items.map((it) => ({
          ...it,
          title: it.title.trim() || 'Item',
          child_items: (it.child_items || []).filter((c) => c.item_name.trim()),
        })),
      };
      if (editId) {
        await apiFetch(`/api/quotations/${editId}`, { method: 'PUT', body });
        toast('success', 'Quotation updated.');
      } else {
        await apiFetch('/api/quotations', { method: 'POST', body });
        toast('success', 'Quotation created.');
      }
      onSaved();
    } catch (err) {
      toast('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="secondary" size="sm" onClick={onBack}>
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </Button>
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              {editId ? 'Edit Quotation' : 'New Quotation'}
            </h2>
            <p className="text-xs text-slate-500">Insert Normal Items, Bundles, or Editable Combos (editing a combo here does not change master template unless you choose to update it).</p>
          </div>
        </div>
        <Button variant="primary" onClick={() => void handleSave()} disabled={saving}>
          <Save className="h-3.5 w-3.5" /> {saving ? 'Saving...' : 'Save Quotation'}
        </Button>
      </div>

      {/* Header Fields */}
      <Card className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Field label="Customer" required>
          <SearchableSelect
            options={customerOptions}
            value={customerId ? String(customerId) : ''}
            onChange={(val) => setCustomerId(val ? Number(val) : 0)}
            placeholder="Search & select customer..."
            searchPlaceholder="Search name, phone, city, GSTIN..."
            emptyText="No customers found"
            allowClear
            minDropdownWidth={300}
          />
        </Field>
        <Field label="Branch">
          <select className={inputCls} value={branchId} onChange={(e) => setBranchId(Number(e.target.value))}>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </Field>
        <Field label="Quotation Date" required>
          <input type="date" className={inputCls} value={quoteDate} onChange={(e) => setQuoteDate(e.target.value)} />
        </Field>
        <Field label="Status">
          <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value)}>
            {['Draft', 'Sent', 'Confirmed', 'Cancelled'].map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </Field>
        <Field label="Valid Until">
          <input type="date" className={inputCls} value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
        </Field>
        <Field label="Expected Delivery">
          <input type="date" className={inputCls} value={expectedDelivery} onChange={(e) => setExpectedDelivery(e.target.value)} />
        </Field>
        <Field label="GST Pricing Mode">
          <select className={inputCls} value={pricingMode} onChange={(e) => setPricingMode(e.target.value as 'inclusive' | 'exclusive')}>
            <option value="inclusive">GST Inclusive</option>
            <option value="exclusive">GST Exclusive</option>
          </select>
        </Field>
        <Field label="Tax Type">
          <select className={inputCls} value={taxType} onChange={(e) => setTaxType(e.target.value as 'cgst_sgst' | 'igst')}>
            <option value="cgst_sgst">CGST + SGST (Assam Intra-state)</option>
            <option value="igst">IGST (Inter-state)</option>
          </select>
        </Field>
      </Card>

      {/* Add Item Toolbar */}
      <Card className="p-3.5 flex flex-wrap items-center gap-2.5">
        <div className="flex items-center gap-1.5 flex-wrap sm:flex-nowrap">
          <div className="w-60 sm:w-64">
            <SearchableSelect
              options={productOptions}
              value={pickProductId}
              onChange={setPickProductId}
              placeholder="Search Normal Product..."
              searchPlaceholder="Search name, brand, model, SKU, HSN..."
              emptyText="No products found"
              allowClear
              minDropdownWidth={320}
            />
          </div>
          <Button variant="secondary" size="sm" onClick={addNormalProduct}>
            <Plus className="h-3.5 w-3.5" /> Normal Item
          </Button>
        </div>

        <Button variant="secondary" size="sm" onClick={addBundle}>
          <Package className="h-3.5 w-3.5" /> Add Bundle
        </Button>

        <div className="flex items-center gap-1.5 flex-wrap sm:flex-nowrap sm:ml-auto">
          <div className="w-60 sm:w-64">
            <SearchableSelect
              options={comboOptions}
              value={pickComboId}
              onChange={setPickComboId}
              placeholder="Search Solar Combo..."
              searchPlaceholder="Search combo, kW, category..."
              emptyText="No combos found"
              allowClear
              minDropdownWidth={320}
            />
          </div>
          <Button variant="primary" size="sm" onClick={addCombo} disabled={!pickComboId}>
            <Layers className="h-3.5 w-3.5" /> Insert Combo
          </Button>
        </div>
      </Card>

      {/* Lines */}
      <div className="space-y-3">
        {items.map((it, idx) => {
          const computed = calc.lines[idx];
          const isOpen = expandedIdx[idx] ?? false;
          const isKit = it.line_type === 'bundle' || it.line_type === 'combo';
          return (
            <Card key={idx} className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#2563EB]">
                    #{idx + 1} · {it.line_type}
                  </span>
                  {it.line_type === 'combo' && it.is_combo_customized ? (
                    <span className="text-[10px] font-semibold text-amber-600">(Edited for this quotation only)</span>
                  ) : null}
                </div>
                <div className="flex items-center gap-1.5">
                  {it.line_type === 'combo' && it.combo_id && (
                    <>
                      <Button variant="ghost" size="sm" onClick={() => restoreComboFromMaster(idx)}>
                        <RefreshCw className="h-3 w-3" /> Restore Default
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => void updateMasterComboTemplate(idx)}>
                        Update Master Template
                      </Button>
                    </>
                  )}
                  {isKit && (
                    <Button variant="ghost" size="sm" onClick={() => setExpandedIdx((e) => ({ ...e, [idx]: !isOpen }))}>
                      {isOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                      {isOpen ? 'Hide Kit Items' : `Edit Kit (${(it.child_items || []).length})`}
                    </Button>
                  )}
                  <Button variant="ghost" size="sm" onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}>
                    <Trash2 className="h-3.5 w-3.5 text-red-500" />
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <div className="sm:col-span-4">
                  <Field label="Item / Kit Name" required>
                    <input className={inputCls} value={it.title} onChange={(e) => updateLine(idx, { title: e.target.value })} />
                  </Field>
                </div>
                <div className="sm:col-span-2">
                  <Field label="HSN / SAC">
                    <input className={inputCls} value={it.hsn_code} onChange={(e) => updateLine(idx, { hsn_code: e.target.value })} />
                  </Field>
                </div>
                <div className="sm:col-span-1">
                  <Field label="Qty">
                    <input type="number" min="0" step="any" className={inputCls} value={it.qty} onChange={(e) => updateLine(idx, { qty: Number(e.target.value) })} />
                  </Field>
                </div>
                <div className="sm:col-span-1">
                  <Field label="Unit">
                    <input className={inputCls} value={it.unit} onChange={(e) => updateLine(idx, { unit: e.target.value })} />
                  </Field>
                </div>
                <div className="sm:col-span-2">
                  <Field label="Rate (₹)">
                    <input type="number" min="0" step="any" className={inputCls} value={it.rate} onChange={(e) => updateLine(idx, { rate: Number(e.target.value) })} />
                  </Field>
                </div>
                <div className="sm:col-span-1">
                  <Field label="Disc %">
                    <input type="number" min="0" max="100" step="any" className={inputCls} value={it.discount_pct} onChange={(e) => updateLine(idx, { discount_pct: Number(e.target.value) })} />
                  </Field>
                </div>
                <div className="sm:col-span-1">
                  <Field label="GST %">
                    <input type="number" min="0" max="100" step="any" className={inputCls} value={it.gst_rate} onChange={(e) => updateLine(idx, { gst_rate: Number(e.target.value) })} />
                  </Field>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs pt-1">
                <input
                  className={`${inputCls} max-w-lg`}
                  placeholder="Optional description or specification..."
                  value={it.description}
                  onChange={(e) => updateLine(idx, { description: e.target.value })}
                />
                <div className="text-right tabular-nums">
                  <span className="text-slate-500 mr-2">Line Total:</span>
                  <span className="font-bold text-slate-900 dark:text-white">{formatINR(computed?.line_total || 0)}</span>
                </div>
              </div>

              {isKit && isOpen && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                      Included Components ({(it.child_items || []).length})
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <div className="w-56 sm:w-64">
                        <SearchableSelect
                          options={productOptions}
                          value=""
                          onChange={(pid) => addChildProduct(idx, pid)}
                          placeholder="Search & add product to kit..."
                          searchPlaceholder="Search name, brand, model, SKU..."
                          emptyText="No products found"
                          compact
                          resetOnSelect
                          minDropdownWidth={320}
                        />
                      </div>
                      <Button variant="secondary" size="sm" onClick={() => addChildRow(idx)}>
                        <Plus className="h-3 w-3" /> Blank Row
                      </Button>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    {(it.child_items || []).map((ch, cidx) => (
                      <div key={cidx} className="grid grid-cols-12 gap-1.5 items-center">
                        <div className="col-span-5 flex items-center gap-1 min-w-0">
                          <SearchableSelect
                            options={productOptions}
                            value={ch.product_id ? String(ch.product_id) : ''}
                            onChange={(pid) => replaceChildWithProduct(idx, cidx, pid)}
                            searchPlaceholder="Search product to replace..."
                            emptyText="No products found"
                            compact
                            triggerIconOnly
                            triggerTitle="Search & select catalog product"
                            minDropdownWidth={320}
                            className="shrink-0"
                          />
                          <input
                            className={`${inputCls} py-1.5 min-w-0`}
                            placeholder="Component name"
                            value={ch.item_name}
                            onChange={(e) => updateChild(idx, cidx, { item_name: e.target.value })}
                          />
                        </div>
                        <input
                          className={`${inputCls} col-span-2 py-1.5`}
                          placeholder="HSN"
                          value={ch.hsn_code || ''}
                          onChange={(e) => updateChild(idx, cidx, { hsn_code: e.target.value })}
                        />
                        <input
                          type="number"
                          className={`${inputCls} col-span-1 py-1.5`}
                          value={ch.qty}
                          onChange={(e) => updateChild(idx, cidx, { qty: Number(e.target.value) })}
                        />
                        <input
                          className={`${inputCls} col-span-1 py-1.5`}
                          value={ch.unit}
                          onChange={(e) => updateChild(idx, cidx, { unit: e.target.value })}
                        />
                        <input
                          type="number"
                          className={`${inputCls} col-span-2 py-1.5`}
                          placeholder="Rate"
                          value={ch.rate}
                          onChange={(e) => updateChild(idx, cidx, { rate: Number(e.target.value) })}
                        />
                        <button
                          type="button"
                          onClick={() => removeChildRow(idx, cidx)}
                          className="col-span-1 flex justify-center text-red-500 hover:text-red-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          );
        })}
      </div>

      {/* Bottom Summary & Terms */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Card className="lg:col-span-7 p-4 space-y-3">
          <Field label="Terms & Conditions">
            <textarea rows={4} className={inputCls} value={termsText} onChange={(e) => setTermsText(e.target.value)} />
          </Field>
          <Field label="Internal Notes">
            <textarea rows={2} className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
        </Card>

        <Card className="lg:col-span-5 p-4 space-y-2.5 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <Field label="Overall Discount">
              <div className="flex gap-1">
                <select className={`${inputCls} w-16 px-1.5`} value={overallDiscType} onChange={(e) => setOverallDiscType(e.target.value as 'flat' | 'percent')}>
                  <option value="flat">₹</option>
                  <option value="percent">%</option>
                </select>
                <input type="number" className={inputCls} value={overallDiscVal} onChange={(e) => setOverallDiscVal(Number(e.target.value))} />
              </div>
            </Field>
            <Field label="Transport Charge (₹)">
              <input type="number" className={inputCls} value={transportCharge} onChange={(e) => setTransportCharge(Number(e.target.value))} />
            </Field>
            <Field label="Installation (₹)">
              <input type="number" className={inputCls} value={installCharge} onChange={(e) => setInstallCharge(Number(e.target.value))} />
            </Field>
            <Field label="Other Charges (₹)">
              <input type="number" className={inputCls} value={otherCharge} onChange={(e) => setOtherCharge(Number(e.target.value))} />
            </Field>
            <Field label="Manual Adj. (₹)">
              <input type="number" className={inputCls} value={manualAdjustment} onChange={(e) => setManualAdjustment(Number(e.target.value))} />
            </Field>
            <Field label="Advance Received (₹)">
              <input type="number" className={inputCls} value={advanceAmount} onChange={(e) => setAdvanceAmount(Number(e.target.value))} />
            </Field>
          </div>
          <div className="border-t border-slate-200 dark:border-slate-700 pt-2.5 space-y-1 tabular-nums">
            <div className="flex justify-between"><span className="text-slate-500">Taxable Value</span><span>{formatINR(calc.taxable_amount)}</span></div>
            {taxType === 'igst' ? (
              <div className="flex justify-between"><span className="text-slate-500">IGST</span><span>{formatINR(calc.igst_amount)}</span></div>
            ) : (
              <>
                <div className="flex justify-between"><span className="text-slate-500">CGST</span><span>{formatINR(calc.cgst_amount)}</span></div>
                <div className="flex justify-between"><span className="text-slate-500">SGST</span><span>{formatINR(calc.sgst_amount)}</span></div>
              </>
            )}
            <div className="flex justify-between text-sm font-bold text-[#2563EB] pt-1">
              <span>Grand Total</span><span>{formatINR(calc.grand_total)}</span>
            </div>
            <div className="flex justify-between font-semibold">
              <span>Balance Payable</span><span>{formatINR(calc.balance_payable)}</span>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
};
