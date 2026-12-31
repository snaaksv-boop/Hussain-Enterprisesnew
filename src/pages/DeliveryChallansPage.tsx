import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Eye, Pencil, Download, Trash2, Search, Layers, Truck, CheckCircle2, Save, XCircle } from 'lucide-react';
import type { AuthUser, Branch, ComboTemplate, Customer, DeliveryChallan, DeliveryChallanLine, Product } from '../types';
import { apiFetch } from '../lib/api';
import { formatDateShortMonth, todayISO } from '../lib/format';
import { buildDeliveryChallanPdf } from '../lib/pdf';
import { Button, Card, ConfirmModal, EmptyState, Field, SectionTitle, SlideOver, StatusText, inputCls } from '../components/ui';
import { DeliveryChallanPreviewModal } from '../components/DeliveryChallanPreviewModal';

interface Props {
  user: AuthUser;
  branchId: string;
  branches: Branch[];
  settings: Record<string, string>;
  logoUrl: string | null;
  toast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const DeliveryChallansPage: React.FC<Props> = ({
  user,
  branchId,
  branches,
  settings,
  logoUrl,
  toast,
}) => {
  const [rows, setRows] = useState<DeliveryChallan[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [combos, setCombos] = useState<ComboTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('All');
  const [search, setSearch] = useState('');

  const [preview, setPreview] = useState<DeliveryChallan | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeliveryChallan | null>(null);
  const [cancelTarget, setCancelTarget] = useState<DeliveryChallan | null>(null);

  // Create / Edit SlideOver state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formBranchId, setFormBranchId] = useState<number>(branchId !== 'all' ? Number(branchId) : (branches[0]?.id || 1));
  const [customerId, setCustomerId] = useState<number>(0);
  const [challanDate, setChallanDate] = useState(todayISO());
  const [dispatchDate, setDispatchDate] = useState('');
  const [vehicleNo, setVehicleNo] = useState('');
  const [deliverTo, setDeliverTo] = useState('');
  const [driverName, setDriverName] = useState('');
  const [transportName, setTransportName] = useState('');
  const [docStatus, setDocStatus] = useState<'Draft' | 'Dispatched' | 'Delivered' | 'Cancelled'>('Draft');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<DeliveryChallanLine[]>([]);
  const [pickComboId, setPickComboId] = useState('');
  const [pickProductId, setPickProductId] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [dcRes, cRes, pRes, cbRes] = await Promise.all([
        apiFetch<{ challans: DeliveryChallan[] }>('/api/delivery-challans', {
          params: { branch_id: branchId, status: statusFilter !== 'All' ? statusFilter : undefined, q: search.trim() || undefined },
        }),
        apiFetch<{ customers: Customer[] }>('/api/customers'),
        apiFetch<{ products: Product[] }>('/api/catalog/products'),
        apiFetch<{ combos: ComboTemplate[] }>('/api/combos'),
      ]);
      setRows(dcRes.challans || []);
      setCustomers(cRes.customers || []);
      setProducts(pRes.products || []);
      setCombos(cbRes.combos || []);
    } catch (err) {
      toast('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [branchId, statusFilter, search, toast]);

  useEffect(() => { void load(); }, [load]);

  const openNew = () => {
    setEditingId(null);
    setFormBranchId(branchId !== 'all' ? Number(branchId) : (branches[0]?.id || 1));
    setCustomerId(customers[0]?.id || 0);
    setChallanDate(todayISO());
    setDispatchDate('');
    setVehicleNo('');
    setDeliverTo('');
    setDriverName('');
    setTransportName('');
    setDocStatus('Draft');
    setNotes('');
    setItems([]);
    setDrawerOpen(true);
  };

  const openEdit = async (dcId: number) => {
    try {
      const res = await apiFetch<{ challan: DeliveryChallan }>(`/api/delivery-challans/${dcId}`);
      const dc = res.challan;
      setPreview(null);
      setEditingId(dc.id);
      setFormBranchId(dc.branch_id);
      setCustomerId(dc.customer_id);
      setChallanDate(dc.challan_date);
      setDispatchDate(dc.dispatch_date || '');
      setVehicleNo(dc.vehicle_no || '');
      setDeliverTo(dc.deliver_to_address || '');
      setDriverName(dc.driver_name || '');
      setTransportName(dc.transport_name || '');
      setDocStatus(dc.status);
      setNotes(dc.notes || '');
      setItems((dc.items || []).map((it) => ({ ...it, child_items: (it.child_items || []).map((c) => ({ ...c })) })));
      setDrawerOpen(true);
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const openPreview = async (id: number) => {
    try {
      const res = await apiFetch<{ challan: DeliveryChallan }>(`/api/delivery-challans/${id}`);
      setPreview(res.challan);
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const handleDownloadPdf = async (id: number) => {
    try {
      const res = await apiFetch<{ challan: DeliveryChallan }>(`/api/delivery-challans/${id}`);
      const pdf = await buildDeliveryChallanPdf({ challan: res.challan, settings, printedBy: user.name, logoUrl });
      pdf.save(`${res.challan.challan_no.replace(/[/\\]/g, '_')}.pdf`);
      toast('success', 'Delivery Challan PDF downloaded.');
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const handleStatusChange = async (id: number, nextStatus: 'Draft' | 'Dispatched' | 'Delivered' | 'Cancelled') => {
    try {
      const res = await apiFetch<{
        ok: boolean;
        cancel_summary?: {
          restocked_items: number;
          cancelled_invoice_no: string | null;
          cancelled_quote_no: string | null;
          kept_advance_amount: number;
        } | null;
      }>(`/api/delivery-challans/${id}/status`, { method: 'PATCH', body: { status: nextStatus } });
      if (nextStatus === 'Cancelled' && res.cancel_summary) {
        const parts = ['Challan cancelled'];
        if (res.cancel_summary.restocked_items > 0) parts.push(`${res.cancel_summary.restocked_items} item(s) stock IN`);
        if (res.cancel_summary.cancelled_invoice_no) parts.push(`Invoice ${res.cancel_summary.cancelled_invoice_no} cancelled`);
        if (res.cancel_summary.cancelled_quote_no) parts.push(`Quotation ${res.cancel_summary.cancelled_quote_no} cancelled`);
        if (res.cancel_summary.kept_advance_amount > 0) parts.push('advance kept refundable in Customer Ledger');
        toast('success', `${parts.join(' · ')}.`);
      } else {
        toast('success', `Challan marked as ${nextStatus}.`);
      }
      if (preview && preview.id === id) setPreview({ ...preview, status: nextStatus });
      setCancelTarget(null);
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const addProduct = () => {
    const p = products.find((x) => String(x.id) === pickProductId);
    if (!p) {
      setItems((prev) => [...prev, { line_type: 'normal', title: '', hsn_code: '', qty: 1, unit: 'Nos', child_items: [] }]);
      return;
    }
    setItems((prev) => [
      ...prev,
      { line_type: 'normal', product_id: p.id, title: p.name, hsn_code: p.hsn_code || '85414300', qty: 1, unit: p.unit || 'Nos', child_items: [] },
    ]);
    setPickProductId('');
  };

  const addCombo = () => {
    const cb = combos.find((x) => String(x.id) === pickComboId);
    if (!cb) return;
    setItems((prev) => [
      ...prev,
      {
        line_type: 'combo',
        combo_id: cb.id,
        title: cb.name,
        hsn_code: '85414300',
        qty: 1,
        unit: 'Set',
        child_items: (cb.items || []).map((c) => {
          const matchedProd = products.find((p) => p.id === c.product_id || p.name.toLowerCase() === c.item_name.toLowerCase());
          return {
            product_id: c.product_id ?? matchedProd?.id ?? null,
            item_name: c.item_name,
            hsn_code: c.hsn_code || matchedProd?.hsn_code || '85414300',
            qty: c.qty,
            unit: c.unit || 'Nos',
          };
        }),
      },
    ]);
    setPickComboId('');
  };

  const handleSave = async () => {
    if (!customerId) { toast('error', 'Please select a customer.'); return; }
    if (items.length === 0) { toast('error', 'Add at least one item or solar kit.'); return; }
    setSaving(true);
    try {
      const body = {
        branch_id: formBranchId,
        customer_id: customerId,
        challan_date: challanDate,
        dispatch_date: dispatchDate,
        vehicle_no: vehicleNo.trim(),
        deliver_to_address: deliverTo.trim(),
        driver_name: driverName.trim(),
        transport_name: transportName.trim(),
        status: docStatus,
        notes: notes.trim(),
        items: items.map((it) => ({
          line_type: it.line_type,
          product_id: it.product_id ?? null,
          combo_id: it.combo_id ?? null,
          title: it.title.trim() || 'Item',
          hsn_code: it.hsn_code.trim(),
          qty: Number(it.qty) || 1,
          unit: it.unit || 'Nos',
          child_items: (it.child_items || []).filter((c) => c.item_name.trim()),
        })),
      };
      if (editingId) {
        await apiFetch(`/api/delivery-challans/${editingId}`, { method: 'PUT', body });
        toast('success', 'Delivery challan updated.');
      } else {
        await apiFetch('/api/delivery-challans', { method: 'POST', body });
        toast('success', 'Delivery challan created.');
      }
      setDrawerOpen(false);
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiFetch(`/api/delivery-challans/${deleteTarget.id}`, { method: 'DELETE' });
      toast('success', 'Delivery challan moved to recycle bin.');
      setDeleteTarget(null);
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  return (
    <div className="space-y-4">
      <SectionTitle
        title="Delivery Challans"
        subtitle="Dispatch notes with HSN / SAC and quantities only — no prices, GST, or payment details."
        right={
          <Button variant="primary" onClick={openNew}>
            <Plus className="h-3.5 w-3.5" /> New Delivery Challan
          </Button>
        }
      />

      <Card className="p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {['All', 'Draft', 'Dispatched', 'Delivered', 'Cancelled'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  statusFilter === st
                    ? 'bg-[#2563EB] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              className={`${inputCls} pl-8`}
              placeholder="Search challan no., customer, vehicle..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-400">Loading delivery challans...</div>
        ) : rows.length === 0 ? (
          <EmptyState
            title="No delivery challans found"
            subtitle="Create a challan directly or generate one from any Tax Invoice."
            action={<Button variant="primary" onClick={openNew}><Plus className="h-3.5 w-3.5" /> New Delivery Challan</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Challan No.</th>
                  <th className="px-4 py-3 text-left font-semibold">Date</th>
                  <th className="px-4 py-3 text-left font-semibold">Customer</th>
                  <th className="px-4 py-3 text-left font-semibold">Vehicle / Transport</th>
                  <th className="px-4 py-3 text-center font-semibold">Items</th>
                  <th className="px-4 py-3 text-left font-semibold">Status</th>
                  <th className="px-4 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map((dc) => (
                  <tr key={dc.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-semibold text-[#2563EB] tabular-nums">{dc.challan_no}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300 tabular-nums">{formatDateShortMonth(dc.challan_date)}</td>
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100 uppercase">{dc.customer_name}</td>
                    <td className="px-4 py-3 text-slate-500">{[dc.vehicle_no, dc.transport_name].filter(Boolean).join(' · ') || '—'}</td>
                    <td className="px-4 py-3 text-center tabular-nums">{dc.item_count ?? 0}</td>
                    <td className="px-4 py-3"><StatusText status={dc.status} /></td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <Button variant="ghost" size="sm" onClick={() => void openPreview(dc.id)} title="Preview A4 Challan">
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => void handleDownloadPdf(dc.id)} title="Download PDF">
                          <Download className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => void openEdit(dc.id)} title="Edit">
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        {dc.status === 'Draft' && (
                          <Button variant="ghost" size="sm" onClick={() => void handleStatusChange(dc.id, 'Dispatched')} title="Mark Dispatched">
                            <Truck className="h-3.5 w-3.5 text-amber-600" />
                          </Button>
                        )}
                        {dc.status === 'Dispatched' && (
                          <Button variant="ghost" size="sm" onClick={() => void handleStatusChange(dc.id, 'Delivered')} title="Mark Delivered">
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                          </Button>
                        )}
                        {dc.status !== 'Cancelled' && (
                          <Button variant="ghost" size="sm" onClick={() => setCancelTarget(dc)} title="Cancel Challan (Auto Stock IN & Remove from Ledger)">
                            <XCircle className="h-3.5 w-3.5 text-amber-600" />
                          </Button>
                        )}
                        <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(dc)} title="Delete">
                          <Trash2 className="h-3.5 w-3.5 text-red-500" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <SlideOver
        open={drawerOpen}
        wide
        title={editingId ? 'Edit Delivery Challan' : 'New Delivery Challan'}
        subtitle="Only item descriptions, HSN / SAC codes, and quantities appear on this dispatch document."
        onClose={() => setDrawerOpen(false)}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Bill To / Customer" required>
              <select className={inputCls} value={customerId} onChange={(e) => setCustomerId(Number(e.target.value))}>
                <option value={0}>Select customer...</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <Field label="Branch">
              <select className={inputCls} value={formBranchId} onChange={(e) => setFormBranchId(Number(e.target.value))}>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </Field>
            <Field label="Challan Date" required>
              <input type="date" className={inputCls} value={challanDate} onChange={(e) => setChallanDate(e.target.value)} />
            </Field>
            <Field label="Dispatch Date">
              <input type="date" className={inputCls} value={dispatchDate} onChange={(e) => setDispatchDate(e.target.value)} />
            </Field>
            <Field label="Vehicle No.">
              <input className={inputCls} placeholder="e.g. AS-01-XX-1234" value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value)} />
            </Field>
            <Field label="Status">
              <select className={inputCls} value={docStatus} onChange={(e) => setDocStatus(e.target.value as typeof docStatus)}>
                {['Draft', 'Dispatched', 'Delivered', 'Cancelled'].map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </Field>
            <Field label="Driver Name">
              <input className={inputCls} value={driverName} onChange={(e) => setDriverName(e.target.value)} />
            </Field>
            <Field label="Transport / Logistics">
              <input className={inputCls} value={transportName} onChange={(e) => setTransportName(e.target.value)} />
            </Field>
          </div>

          <Field label="Deliver To / Address">
            <input className={inputCls} value={deliverTo} onChange={(e) => setDeliverTo(e.target.value)} placeholder="Site delivery address..." />
          </Field>

          <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-3 flex flex-wrap items-center gap-2">
            <select className={`${inputCls} flex-1 min-w-[160px]`} value={pickProductId} onChange={(e) => setPickProductId(e.target.value)}>
              <option value="">Normal Item / Product...</option>
              {products.map((p) => <option key={p.id} value={String(p.id)}>{p.name}</option>)}
            </select>
            <Button variant="secondary" size="sm" onClick={addProduct}>
              <Plus className="h-3.5 w-3.5" /> Add Item
            </Button>
            <select className={`${inputCls} flex-1 min-w-[180px]`} value={pickComboId} onChange={(e) => setPickComboId(e.target.value)}>
              <option value="">Import Solar Combo Kit...</option>
              {combos.map((cb) => <option key={cb.id} value={String(cb.id)}>{cb.name} ({cb.items.length} items)</option>)}
            </select>
            <Button variant="primary" size="sm" onClick={addCombo} disabled={!pickComboId}>
              <Layers className="h-3.5 w-3.5" /> Import Kit
            </Button>
          </div>

          <div className="space-y-3">
            {items.map((it, idx) => (
              <div key={idx} className="rounded-lg border border-slate-200 dark:border-slate-700 p-3 space-y-2">
                <div className="grid grid-cols-12 gap-2 items-center">
                  <input
                    className={`${inputCls} col-span-6 font-semibold`}
                    placeholder="Kit or item title"
                    value={it.title}
                    onChange={(e) => setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, title: e.target.value } : r)))}
                  />
                  <input
                    className={`${inputCls} col-span-3`}
                    placeholder="HSN / SAC"
                    value={it.hsn_code}
                    onChange={(e) => setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, hsn_code: e.target.value } : r)))}
                  />
                  <input
                    type="number"
                    className={`${inputCls} col-span-2 text-right`}
                    value={it.qty}
                    onChange={(e) => setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, qty: Number(e.target.value) } : r)))}
                  />
                  <button
                    type="button"
                    onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-1 flex justify-center text-red-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {(it.line_type === 'combo' || it.line_type === 'bundle' || it.child_items.length > 0) && (
                  <div className="pl-4 border-l border-slate-200 dark:border-slate-700 space-y-1.5">
                    {it.child_items.map((ch, cidx) => (
                      <div key={cidx} className="grid grid-cols-12 gap-1.5 items-center">
                        <input
                          className={`${inputCls} col-span-6 py-1.5 text-[11px]`}
                          placeholder="Sub-item description"
                          value={ch.item_name}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((r, i) =>
                                i !== idx ? r : { ...r, child_items: r.child_items.map((c, ci) => (ci === cidx ? { ...c, item_name: e.target.value } : c)) },
                              ),
                            )
                          }
                        />
                        <input
                          className={`${inputCls} col-span-3 py-1.5 text-[11px]`}
                          placeholder="HSN / SAC"
                          value={ch.hsn_code}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((r, i) =>
                                i !== idx ? r : { ...r, child_items: r.child_items.map((c, ci) => (ci === cidx ? { ...c, hsn_code: e.target.value } : c)) },
                              ),
                            )
                          }
                        />
                        <input
                          type="number"
                          className={`${inputCls} col-span-2 py-1.5 text-[11px] text-right`}
                          value={ch.qty}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((r, i) =>
                                i !== idx ? r : { ...r, child_items: r.child_items.map((c, ci) => (ci === cidx ? { ...c, qty: Number(e.target.value) } : c)) },
                              ),
                            )
                          }
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setItems((prev) =>
                              prev.map((r, i) => (i !== idx ? r : { ...r, child_items: r.child_items.filter((_, ci) => ci !== cidx) })),
                            )
                          }
                          className="col-span-1 flex justify-center text-red-400 hover:text-red-600"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        setItems((prev) =>
                          prev.map((r, i) =>
                            i !== idx ? r : { ...r, child_items: [...r.child_items, { item_name: '', hsn_code: '', qty: 1, unit: 'Nos' }] },
                          ),
                        )
                      }
                      className="text-[11px] font-medium text-[#2563EB] hover:underline"
                    >
                      + Add Sub-Item
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          <Field label="Dispatch Notes">
            <textarea rows={2} className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <Button variant="secondary" onClick={() => setDrawerOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => void handleSave()} disabled={saving}>
              <Save className="h-3.5 w-3.5" /> {saving ? 'Saving...' : 'Save Challan'}
            </Button>
          </div>
        </div>
      </SlideOver>

      <DeliveryChallanPreviewModal
        open={Boolean(preview)}
        challan={preview}
        settings={settings}
        printedBy={user.name}
        logoUrl={logoUrl}
        onClose={() => setPreview(null)}
        onEdit={(dc) => void openEdit(dc.id)}
        onStatusChange={(id, next) => {
          if (next === 'Cancelled' && preview && preview.id === id) {
            setCancelTarget(preview);
            return;
          }
          void handleStatusChange(id, next);
        }}
        onToast={toast}
      />

      <ConfirmModal
        open={Boolean(cancelTarget)}
        title="Cancel Delivery Challan"
        message={`Cancel delivery challan ${cancelTarget?.challan_no || ''}? All products will automatically return to stock (Stock IN), and the linked Invoice & Quotation will both be marked Cancelled (and removed from the Customer Ledger & reports). Any advance already paid stays refundable in the Customer Ledger.`}
        confirmLabel="Yes, Cancel All & Stock IN"
        onConfirm={() => {
          if (!cancelTarget) return;
          void handleStatusChange(cancelTarget.id, 'Cancelled');
        }}
        onCancel={() => setCancelTarget(null)}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Delivery Challan"
        message={`Move delivery challan ${deleteTarget?.challan_no} to the recycle bin?`}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
