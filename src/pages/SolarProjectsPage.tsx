import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Pencil } from 'lucide-react';
import type { AuthUser, Branch, Customer } from '../types';
import { apiFetch } from '../lib/api';
import { formatDateIN, formatINR } from '../lib/format';
import { Button, Card, Field, SectionTitle, SlideOver, StatusText, inputCls } from '../components/ui';
import { SearchableSelect, toCustomerOption } from '../components/SearchableSelect';

interface Props {
  user: AuthUser;
  branchId: string;
  branches: Branch[];
  toast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

interface ProjectRow {
  id: number;
  project_code: string;
  branch_id: number;
  customer_id: number;
  customer_name: string;
  capacity_kw: number;
  system_type: string;
  panel_brand: string;
  inverter_brand: string;
  survey_date: string;
  install_start_date: string;
  team_lead: string;
  status: string;
  contract_value: number;
  paid_amount: number;
  warranty_end_date: string;
  notes: string;
}

export const SolarProjectsPage: React.FC<Props> = ({ branchId, branches, toast }) => {
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<ProjectRow | null>(null);
  const [form, setForm] = useState({ branch_id: branches[0]?.id || 1, customer_id: 0, capacity_kw: 3, system_type: 'On-Grid', panel_brand: 'Adani', inverter_brand: 'Visiontek', survey_date: '', install_start_date: '', team_lead: '', status: 'Lead', contract_value: 0, paid_amount: 0, warranty_end_date: '', notes: '' });
  const customerOptions = useMemo(() => customers.map(toCustomerOption), [customers]);

  const load = useCallback(async () => {
    try {
      const [pRes, cRes] = await Promise.all([
        apiFetch<{ projects: ProjectRow[] }>('/api/solar-projects', { params: { branch_id: branchId } }),
        apiFetch<{ customers: Customer[] }>('/api/customers'),
      ]);
      setProjects(pRes.projects || []);
      setCustomers(cRes.customers || []);
    } catch (err) {
      toast('error', (err as Error).message);
    }
  }, [branchId, toast]);

  useEffect(() => { void load(); }, [load]);

  const openEdit = (p: ProjectRow | null) => {
    setEditing(p);
    setForm(p ? { branch_id: p.branch_id, customer_id: p.customer_id, capacity_kw: p.capacity_kw, system_type: p.system_type, panel_brand: p.panel_brand, inverter_brand: p.inverter_brand, survey_date: p.survey_date, install_start_date: p.install_start_date, team_lead: p.team_lead, status: p.status, contract_value: p.contract_value, paid_amount: p.paid_amount, warranty_end_date: p.warranty_end_date, notes: p.notes } : { branch_id: branches[0]?.id || 1, customer_id: customers[0]?.id || 0, capacity_kw: 3, system_type: 'On-Grid', panel_brand: 'Adani', inverter_brand: 'Visiontek', survey_date: '', install_start_date: '', team_lead: '', status: 'Lead', contract_value: 0, paid_amount: 0, warranty_end_date: '', notes: '' });
    setOpen(true);
  };

  const handleSave = async () => {
    if (!form.customer_id) { toast('error', 'Select customer.'); return; }
    try {
      if (editing) await apiFetch(`/api/solar-projects/${editing.id}`, { method: 'PUT', body: form });
      else await apiFetch('/api/solar-projects', { method: 'POST', body: form });
      toast('success', editing ? 'Project updated.' : 'Solar project created.');
      setOpen(false);
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  return (
    <div className="space-y-4">
      <SectionTitle title="Solar Projects" subtitle="Track site surveys, material allocation, installation schedules, teams, and warranties." right={<Button variant="primary" onClick={() => openEdit(null)}><Plus className="h-3.5 w-3.5" /> New Project</Button>} />
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr><th className="px-4 py-3 text-left">Project</th><th className="px-4 py-3 text-left">Customer</th><th className="px-4 py-3 text-left">System</th><th className="px-4 py-3 text-left">Team / Survey</th><th className="px-4 py-3 text-right">Value</th><th className="px-4 py-3 text-left">Status</th><th className="px-4 py-3 text-right">Edit</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {projects.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3 font-semibold text-[#2563EB]">{p.project_code}</td>
                  <td className="px-4 py-3 font-medium">{p.customer_name}</td>
                  <td className="px-4 py-3">{p.capacity_kw} kW {p.system_type} · {p.panel_brand}</td>
                  <td className="px-4 py-3 text-slate-500">{p.team_lead || '—'} · {p.survey_date ? formatDateIN(p.survey_date) : 'No survey'}</td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatINR(p.contract_value, false)}</td>
                  <td className="px-4 py-3"><StatusText status={p.status} /></td>
                  <td className="px-4 py-3 text-right"><Button variant="ghost" size="sm" onClick={() => openEdit(p)}><Pencil className="h-3.5 w-3.5" /></Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <SlideOver open={open} title={editing ? `Edit ${editing.project_code}` : 'New Solar Project'} onClose={() => setOpen(false)}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Customer" required className="col-span-2">
            <SearchableSelect
              options={customerOptions}
              value={form.customer_id ? String(form.customer_id) : ''}
              onChange={(val) => setForm({ ...form, customer_id: val ? Number(val) : 0 })}
              placeholder="Search & select customer..."
              searchPlaceholder="Search name, phone, city, GSTIN..."
              emptyText="No customers found"
              allowClear
            />
          </Field>
          <Field label="Capacity (kW)"><input type="number" step="0.5" className={inputCls} value={form.capacity_kw} onChange={(e) => setForm({ ...form, capacity_kw: Number(e.target.value) })} /></Field>
          <Field label="System Type"><select className={inputCls} value={form.system_type} onChange={(e) => setForm({ ...form, system_type: e.target.value })}>{['On-Grid', 'Off-Grid', 'Hybrid'].map((s) => <option key={s} value={s}>{s}</option>)}</select></Field>
          <Field label="Panel Brand"><input className={inputCls} value={form.panel_brand} onChange={(e) => setForm({ ...form, panel_brand: e.target.value })} /></Field>
          <Field label="Inverter Brand"><input className={inputCls} value={form.inverter_brand} onChange={(e) => setForm({ ...form, inverter_brand: e.target.value })} /></Field>
          <Field label="Survey Date"><input type="date" className={inputCls} value={form.survey_date} onChange={(e) => setForm({ ...form, survey_date: e.target.value })} /></Field>
          <Field label="Install Date"><input type="date" className={inputCls} value={form.install_start_date} onChange={(e) => setForm({ ...form, install_start_date: e.target.value })} /></Field>
          <Field label="Team Lead"><input className={inputCls} value={form.team_lead} onChange={(e) => setForm({ ...form, team_lead: e.target.value })} /></Field>
          <Field label="Status"><select className={inputCls} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>{['Lead', 'Site Survey', 'Scheduled', 'In Progress', 'Completed'].map((s) => <option key={s} value={s}>{s}</option>)}</select></Field>
          <Field label="Contract Value (₹)"><input type="number" className={inputCls} value={form.contract_value} onChange={(e) => setForm({ ...form, contract_value: Number(e.target.value) })} /></Field>
          <Field label="Paid Amount (₹)"><input type="number" className={inputCls} value={form.paid_amount} onChange={(e) => setForm({ ...form, paid_amount: Number(e.target.value) })} /></Field>
          <Field label="Notes" className="col-span-2"><textarea rows={2} className={inputCls} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
          <div className="col-span-2 flex justify-end gap-2 pt-3"><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" onClick={() => void handleSave()}>Save</Button></div>
        </div>
      </SlideOver>
    </div>
  );
};
