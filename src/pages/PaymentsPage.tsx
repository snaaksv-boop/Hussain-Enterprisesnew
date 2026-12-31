import React, { useCallback, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import type { AuthUser, BankAccount, Branch } from '../types';
import { apiFetch } from '../lib/api';
import { formatDateIN, formatINR } from '../lib/format';
import { buildPaymentReceiptPdf } from '../lib/pdf';
import { Button, Card, SectionTitle } from '../components/ui';

interface Props {
  user: AuthUser;
  branchId: string;
  branches: Branch[];
  banks: BankAccount[];
  settings: Record<string, string>;
  logoUrl?: string | null;
  toast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

interface PaymentRow {
  id: number;
  receipt_no: string;
  direction: 'in' | 'out';
  party_type: string;
  party_name: string;
  ref_no: string;
  payment_date: string;
  total_amount: number;
  remarks: string;
  splits: Array<{ mode: string; amount: number; transaction_id?: string }>;
}

export const PaymentsPage: React.FC<Props> = ({ user, branchId, settings, logoUrl, toast }) => {
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [dirFilter, setDirFilter] = useState('all');
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ payments: PaymentRow[] }>('/api/payments', {
        params: { branch_id: branchId, direction: dirFilter !== 'all' ? dirFilter : undefined },
      });
      setPayments(res.payments || []);
    } catch (err) {
      toast('error', (err as Error).message);
    }
  }, [branchId, dirFilter, toast]);

  useEffect(() => { void load(); }, [load]);

  const handleDownloadReceipt = async (p: PaymentRow) => {
    setBusyId(p.id);
    try {
      const pdf = await buildPaymentReceiptPdf({ payment: p, settings, printedBy: user.name, logoUrl });
      pdf.save(`${p.receipt_no.replace(/[/\\]/g, '_')}.pdf`);
      toast('success', 'Receipt PDF downloaded.');
    } catch (err) {
      toast('error', (err as Error).message || 'Failed to generate receipt PDF.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <SectionTitle
        title="Payments & Receipts"
        subtitle="Read-only payment & receipt history with downloadable PDF receipts. Record payments inside Customer Ledger or Supplier Ledger."
      />

      <div className="flex gap-1.5">
        {([['all', 'All'], ['in', 'Receipts (In)'], ['out', 'Payments (Out)']] as const).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setDirFilter(k)} className={`rounded-lg px-3 py-1.5 text-xs font-medium ${dirFilter === k ? 'bg-[#2563EB] text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'}`}>{l}</button>
        ))}
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left">Receipt No.</th>
                <th className="px-4 py-3 text-left">Date</th>
                <th className="px-4 py-3 text-left">Direction</th>
                <th className="px-4 py-3 text-left">Party</th>
                <th className="px-4 py-3 text-left">Modes</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3 text-right">Receipt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {payments.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3 font-semibold text-[#2563EB]">{p.receipt_no}</td>
                  <td className="px-4 py-3 tabular-nums">{formatDateIN(p.payment_date)}</td>
                  <td className={`px-4 py-3 font-semibold ${p.direction === 'in' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>{p.direction === 'in' ? 'IN' : 'OUT'}</td>
                  <td className="px-4 py-3 font-medium">{p.party_name}</td>
                  <td className="px-4 py-3 text-slate-500">{p.splits.map((s) => `${s.mode}: ${formatINR(s.amount, false)}`).join(', ')}</td>
                  <td className="px-4 py-3 text-right font-bold tabular-nums">{formatINR(p.total_amount)}</td>
                  <td className="px-4 py-3 text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busyId === p.id}
                      onClick={() => void handleDownloadReceipt(p)}
                      title="Download Receipt PDF"
                    >
                      <Download className="h-3.5 w-3.5 text-slate-700 dark:text-slate-200" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};
