import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Pencil } from 'lucide-react';
import type { AuthUser, Branch, Customer } from '../types';
import { apiFetch } from '../lib/api';
import { formatINR } from '../lib/format';
import { Button, Card, Field, SectionTitle, SlideOver, StatusText, inputCls } from '../components/ui';
import { SearchableSelect, toCustomerOption } from '../components/SearchableSelect';

interface Props {
  user: AuthUser;
  branchId: string;
  branches: Branch[];
  companyName: string;
  toast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

interface AppRow {
  id: number;
  application_no: string;
  customer_id: number;
  customer_name: string;
  consumer_no: string;
  discom: string;
  sanctioned_kw: number;
  subsidy_amount: number;
  subsidy_status: string;
  installation_status: string;
  inspection_status: string;
  loan_status: string;
  payment_status: string;
  remarks: string;
}

export const PmSuryaGharPage: React.FC<Props> = ({ branchId, branches, toast }) => {
  const [apps, setApps] = useState<AppRow[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<AppRow | null>(null);
  const [form, setForm] = useState({ branch_id: branches[0]?.id || 1, customer_id: 0, application_no: '', consumer_no: '', discom: 'APDCL', sanctioned_kw: 3, subsidy_amount: 78000, subsidy_status: 'Pending', installation_status: 'Pending', inspection_status: 'Pending', loan_status: 'Not Applied', payment_status: 'Pending', remarks: '' });
  const customerOptions = useMemo(() => customers.map(toCustomerOption), [customers]);

  const load = useCallback(async () => {
    try {
      const [aRes, cRes] = await Promise.all([
        apiFetch<{ applications: AppRow[] }>('/api/pm-surya-ghar', { params: { branch_id: branchId } }),
        apiFetch<{ customers: Customer[] }>('/api/customers'),
      ]);
      setApps(aRes.applications || []);
      setCustomers(cRes.customers || []);
    } catch (err) {
      toast('error', (err as Error).message);
    }
  }, [branchId, toast]);

  useEffect(() => { void load(); }, [load]);

  const openEdit = (a: AppRow | null) => {
    setEditing(a);
    setForm(a ? { branch_id: branches[0]?.id || 1, customer_id: a.customer_id, application_no: a.application_no, consumer_no: a.consumer_no, discom: a.discom, sanctioned_kw: a.sanctioned_kw, subsidy_amount: a.subsidy_amount, subsidy_status: a.subsidy_status, installation_status: a.installation_status, inspection_status: a.inspection_status, loan_status: a.loan_status, payment_status: a.payment_status, remarks: a.remarks } : { branch_id: branches[0]?.id || 1, customer_id: customers[0]?.id || 0, application_no: '', consumer_no: '', discom: 'APDCL', sanctioned_kw: 3, subsidy_amount: 78000, subsidy_status: 'Pending', installation_status: 'Pending', inspection_status: 'Pending', loan_status: 'Not Applied', payment_status: 'Pending', remarks: '' });
    setOpen(true);
  };

  const handleSave = async () => {
    if (!form.customer_id || !form.application_no.trim() || !form.consumer_no.trim()) { toast('error', 'Customer, Application No., and Consumer No. required.'); return; }
    try {
      if (editing) await apiFetch(`/api/pm-surya-ghar/${editing.id}`, { method: 'PUT', body: form });
      else await apiFetch('/api/pm-surya-ghar', { method: 'POST', body: form });
      toast('success', editing ? 'Application updated.' : 'PM Surya Ghar application added.');
      setOpen(false);
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  return (
    <div className="space-y-4">
      <SectionTitle title="PM Surya Ghar Yojana" subtitle="Track APDCL consumer numbers, rooftop subsidy status, inspection, and loan disbursement." right={<Button variant="primary" onClick={() => openEdit(null)}><Plus className="h-3.5 w-3.5" /> Add Application</Button>} />
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr><th className="px-4 py-3 text-left">Application No.</th><th className="px-4 py-3 text-left">Customer</th><th className="px-4 py-3 text-left">Consumer No.</th><th className="px-4 py-3 text-left">Capacity</th><th className="px-4 py-3 text-right">Subsidy</th><th className="px-4 py-3 text-left">Subsidy Status</th><th className="px-4 py-3 text-left">Inspection</th><th className="px-4 py-3 text-right">Edit</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {apps.map((a) => (
                <tr key={a.id}>
                  <td className="px-4 py-3 font-semibold text-[#2563EB]">{a.application_no}</td>
                  <td className="px-4 py-3 font-medium">{a.customer_name}</td>
                  <td className="px-4 py-3 font-mono text-[11px]">{a.consumer_no}</td>
                  <td className="px-4 py-3">{a.sanctioned_kw} kW · {a.discom}</td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatINR(a.subsidy_amount, false)}</td>
                  <td className="px-4 py-3"><StatusText status={a.subsidy_status} /></td>
                  <td className="px-4 py-3"><StatusText status={a.inspection_status} /></td>
                  <td className="px-4 py-3 text-right"><Button variant="ghost" size="sm" onClick={() => openEdit(a)}><Pencil className="h-3.5 w-3.5" /></Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <SlideOver open={open} title={editing ? `Edit ${editing.application_no}` : 'New PM Surya Ghar Application'} onClose={() => setOpen(false)}>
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
          <Field label="Application No." required><input className={inputCls} value={form.application_no} onChange={(e) => setForm({ ...form, application_no: e.target.value })} /></Field>
          <Field label="Consumer No." required><input className={inputCls} value={form.consumer_no} onChange={(e) => setForm({ ...form, consumer_no: e.target.value })} /></Field>
          <Field label="DISCOM"><input className={inputCls} value={form.discom} onChange={(e) => setForm({ ...form, discom: e.target.value })} /></Field>
          <Field label="Sanctioned kW"><input type="number" className={inputCls} value={form.sanctioned_kw} onChange={(e) => setForm({ ...form, sanctioned_kw: Number(e.target.value) })} /></Field>
          <Field label="Subsidy Amount (₹)"><input type="number" className={inputCls} value={form.subsidy_amount} onChange={(e) => setForm({ ...form, subsidy_amount: Number(e.target.value) })} /></Field>
          <Field label="Subsidy Status"><select className={inputCls} value={form.subsidy_status} onChange={(e) => setForm({ ...form, subsidy_status: e.target.value })}>{['Pending', 'Submitted', 'Approved', 'Disbursed'].map((s) => <option key={s} value={s}>{s}</option>)}</select></Field>
          <Field label="Installation Status"><select className={inputCls} value={form.installation_status} onChange={(e) => setForm({ ...form, installation_status: e.target.value })}>{['Pending', 'In Progress', 'Completed'].map((s) => <option key={s} value={s}>{s}</option>)}</select></Field>
          <Field label="Inspection Status"><select className={inputCls} value={form.inspection_status} onChange={(e) => setForm({ ...form, inspection_status: e.target.value })}>{['Pending', 'Scheduled', 'Approved'].map((s) => <option key={s} value={s}>{s}</option>)}</select></Field>
          <Field label="Remarks" className="col-span-2"><textarea rows={2} className={inputCls} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></Field>
          <div className="col-span-2 flex justify-end gap-2 pt-3"><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" onClick={() => void handleSave()}>Save</Button></div>
        </div>
      </SlideOver>
    </div>
  );
};
