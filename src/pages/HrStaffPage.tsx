import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Save } from 'lucide-react';
import type { AuthUser, BankAccount, Branch } from '../types';
import { apiFetch } from '../lib/api';
import { formatDateIN, formatINR, todayISO } from '../lib/format';
import { Button, Card, Field, Modal, SectionTitle, StatusText, inputCls } from '../components/ui';

interface Props {
  user: AuthUser;
  branchId: string;
  branches: Branch[];
  banks: BankAccount[];
  onBanksChanged: () => void;
  toast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const HrStaffPage: React.FC<Props> = ({ branchId, branches, banks, onBanksChanged, toast }) => {
  const [tab, setTab] = useState<'employees' | 'attendance' | 'payroll'>('employees');
  const [employees, setEmployees] = useState<Array<{ id: number; emp_code: string; name: string; department: string; designation: string; phone: string; basic_salary: number; hra: number; allowances: number; pending_advance: number; status: string }>>([]);
  const [attDate, setAttDate] = useState(todayISO());
  const [attendance, setAttendance] = useState<Array<{ employee_id: number; name: string; department: string; status: string; check_in: string; check_out: string }>>([]);
  const [payments, setPayments] = useState<Array<{ id: number; employee_name: string; pay_month: string; pay_date: string; net_salary: number; payment_mode: string }>>([]);

  const [empOpen, setEmpOpen] = useState(false);
  const [empForm, setEmpForm] = useState({ branch_id: branches[0]?.id || 1, name: '', phone: '', department: 'Sales', designation: '', basic_salary: 15000, hra: 0, allowances: 0 });
  const [payOpen, setPayOpen] = useState(false);
  const [payForm, setPayForm] = useState({ employee_id: 0, pay_month: todayISO().slice(0, 7), pay_date: todayISO(), bonus: 0, advance_deduction: 0, payment_mode: 'Bank Transfer', bank_account_id: '' });

  const load = useCallback(async () => {
    try {
      const [eRes, aRes, pRes] = await Promise.all([
        apiFetch<{ employees: typeof employees }>('/api/hr/employees', { params: { branch_id: branchId } }),
        apiFetch<{ records: typeof attendance }>('/api/hr/attendance', { params: { date: attDate, branch_id: branchId } }),
        apiFetch<{ payments: typeof payments }>('/api/hr/payroll'),
      ]);
      setEmployees(eRes.employees || []);
      setAttendance(aRes.records || []);
      setPayments(pRes.payments || []);
    } catch (err) {
      toast('error', (err as Error).message);
    }
  }, [branchId, attDate, toast]);

  useEffect(() => { void load(); }, [load]);

  const saveEmployee = async () => {
    if (!empForm.name.trim()) return;
    try {
      await apiFetch('/api/hr/employees', { method: 'POST', body: empForm });
      toast('success', 'Employee added.');
      setEmpOpen(false);
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const saveAttendance = async () => {
    try {
      await apiFetch('/api/hr/attendance', { method: 'POST', body: { date: attDate, records: attendance } });
      toast('success', 'Attendance saved.');
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const saveSalary = async () => {
    if (!payForm.employee_id) return;
    try {
      await apiFetch('/api/hr/salary-payments', {
        method: 'POST',
        body: { ...payForm, bank_account_id: payForm.payment_mode !== 'Cash' && payForm.bank_account_id ? Number(payForm.bank_account_id) : null },
      });
      toast('success', 'Salary paid & posted.');
      setPayOpen(false);
      onBanksChanged();
      void load();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  return (
    <div className="space-y-4">
      <SectionTitle
        title="HR & Staff"
        subtitle="Manage employees, daily attendance, salary advances, and payroll."
        right={
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => { setPayForm({ ...payForm, employee_id: employees[0]?.id || 0, bank_account_id: banks[0] ? String(banks[0].id) : '' }); setPayOpen(true); }}>Pay Salary</Button>
            <Button variant="primary" size="sm" onClick={() => setEmpOpen(true)}><Plus className="h-3.5 w-3.5" /> Add Staff</Button>
          </div>
        }
      />

      <div className="flex gap-1.5">
        {([['employees', `Staff (${employees.length})`], ['attendance', 'Attendance'], ['payroll', 'Salary Payments']] as const).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={`rounded-lg px-3 py-1.5 text-xs font-medium ${tab === k ? 'bg-[#2563EB] text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'}`}>{l}</button>
        ))}
      </div>

      {tab === 'employees' && (
        <Card className="overflow-hidden">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500"><tr><th className="px-4 py-3 text-left">Code</th><th className="px-4 py-3 text-left">Name</th><th className="px-4 py-3 text-left">Department</th><th className="px-4 py-3 text-left">Phone</th><th className="px-4 py-3 text-right">Monthly Salary</th><th className="px-4 py-3 text-left">Status</th></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {employees.map((e) => (<tr key={e.id}><td className="px-4 py-3 font-mono text-[11px]">{e.emp_code}</td><td className="px-4 py-3 font-semibold">{e.name}</td><td className="px-4 py-3 text-slate-500">{e.department} · {e.designation}</td><td className="px-4 py-3 tabular-nums">{e.phone}</td><td className="px-4 py-3 text-right font-semibold tabular-nums">{formatINR(e.basic_salary + e.hra + e.allowances, false)}</td><td className="px-4 py-3"><StatusText status={e.status} /></td></tr>))}
            </tbody>
          </table>
        </Card>
      )}

      {tab === 'attendance' && (
        <Card className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <input type="date" className={`${inputCls} w-44`} value={attDate} onChange={(e) => setAttDate(e.target.value)} />
            <Button variant="primary" size="sm" onClick={() => void saveAttendance()}><Save className="h-3.5 w-3.5" /> Save Attendance</Button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {attendance.map((r, idx) => (
              <div key={r.employee_id} className="py-2 flex items-center justify-between text-xs">
                <div><p className="font-semibold">{r.name}</p><p className="text-[11px] text-slate-500">{r.department}</p></div>
                <select className={`${inputCls} w-32`} value={r.status} onChange={(e) => setAttendance((prev) => prev.map((x, i) => (i === idx ? { ...x, status: e.target.value } : x)))}>
                  {['Present', 'Absent', 'Half Day', 'Leave'].map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
            ))}
          </div>
        </Card>
      )}

      {tab === 'payroll' && (
        <Card className="overflow-hidden">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500"><tr><th className="px-4 py-3 text-left">Employee</th><th className="px-4 py-3 text-left">Month</th><th className="px-4 py-3 text-left">Pay Date</th><th className="px-4 py-3 text-left">Mode</th><th className="px-4 py-3 text-right">Net Paid</th></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {payments.map((p) => (<tr key={p.id}><td className="px-4 py-3 font-medium">{p.employee_name}</td><td className="px-4 py-3">{p.pay_month}</td><td className="px-4 py-3 tabular-nums">{formatDateIN(p.pay_date)}</td><td className="px-4 py-3 text-slate-500">{p.payment_mode}</td><td className="px-4 py-3 text-right font-bold tabular-nums">{formatINR(p.net_salary)}</td></tr>))}
            </tbody>
          </table>
        </Card>
      )}

      <Modal open={empOpen} title="Add Employee" onClose={() => setEmpOpen(false)}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Name" required className="col-span-2"><input className={inputCls} value={empForm.name} onChange={(e) => setEmpForm({ ...empForm, name: e.target.value })} /></Field>
          <Field label="Phone"><input className={inputCls} value={empForm.phone} onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })} /></Field>
          <Field label="Department"><input className={inputCls} value={empForm.department} onChange={(e) => setEmpForm({ ...empForm, department: e.target.value })} /></Field>
          <Field label="Designation"><input className={inputCls} value={empForm.designation} onChange={(e) => setEmpForm({ ...empForm, designation: e.target.value })} /></Field>
          <Field label="Basic Salary (₹)"><input type="number" className={inputCls} value={empForm.basic_salary} onChange={(e) => setEmpForm({ ...empForm, basic_salary: Number(e.target.value) })} /></Field>
          <div className="col-span-2 flex justify-end gap-2"><Button variant="secondary" onClick={() => setEmpOpen(false)}>Cancel</Button><Button variant="primary" onClick={() => void saveEmployee()}>Save</Button></div>
        </div>
      </Modal>

      <Modal open={payOpen} title="Pay Staff Salary" onClose={() => setPayOpen(false)}>
        <div className="space-y-3">
          <Field label="Employee"><select className={inputCls} value={payForm.employee_id} onChange={(e) => setPayForm({ ...payForm, employee_id: Number(e.target.value) })}>{employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Month"><input type="month" className={inputCls} value={payForm.pay_month} onChange={(e) => setPayForm({ ...payForm, pay_month: e.target.value })} /></Field>
            <Field label="Bonus (₹)"><input type="number" className={inputCls} value={payForm.bonus} onChange={(e) => setPayForm({ ...payForm, bonus: Number(e.target.value) })} /></Field>
            <Field label="Mode"><select className={inputCls} value={payForm.payment_mode} onChange={(e) => setPayForm({ ...payForm, payment_mode: e.target.value })}>{['Bank Transfer', 'Cash', 'UPI'].map((m) => <option key={m} value={m}>{m}</option>)}</select></Field>
            {payForm.payment_mode !== 'Cash' && <Field label="Bank"><select className={inputCls} value={payForm.bank_account_id} onChange={(e) => setPayForm({ ...payForm, bank_account_id: e.target.value })}>{banks.map((b) => <option key={b.id} value={String(b.id)}>{b.bank_name}</option>)}</select></Field>}
          </div>
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setPayOpen(false)}>Cancel</Button><Button variant="primary" onClick={() => void saveSalary()}>Pay Salary</Button></div>
        </div>
      </Modal>
    </div>
  );
};
