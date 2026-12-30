import React, { useCallback, useEffect, useState } from 'react';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { downloadCsv, downloadExcel } from '../lib/export';
import { downloadTablePdf } from '../lib/pdf';
import { Button, Card, SectionTitle, inputCls } from '../components/ui';

interface Props {
  branchId: string;
  companyName: string;
  toast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

const REPORT_TYPES = [
  { key: 'sales', label: 'Sales Report' },
  { key: 'purchase', label: 'Purchase Report' },
  { key: 'quotation', label: 'Quotation Report' },
  { key: 'profit', label: 'Profit Report' },
  { key: 'stock', label: 'Stock Valuation' },
  { key: 'gst', label: 'GST Summary' },
  { key: 'expense', label: 'Expense Report' },
  { key: 'outstanding', label: 'Customer Outstanding' },
  { key: 'collection', label: 'Payment Collection' },
  { key: 'customer', label: 'Customer Analysis' },
  { key: 'supplier', label: 'Supplier Analysis' },
  { key: 'product', label: 'Product Sales' },
  { key: 'solar', label: 'Solar Projects' },
  { key: 'subsidy', label: 'PM Surya Ghar' },
  { key: 'branch', label: 'Branch Performance' },
];

export const ReportsPage: React.FC<Props> = ({ branchId, companyName, toast }) => {
  const [reportKey, setReportKey] = useState('sales');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState<{ title: string; columns: string[]; rows: Record<string, unknown>[] } | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ title: string; columns: string[]; rows: Record<string, unknown>[] }>(`/api/reports/${reportKey}`, {
        params: { branch_id: branchId, from: from || undefined, to: to || undefined },
      });
      setData(res);
    } catch (err) {
      toast('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [reportKey, branchId, from, to, toast]);

  useEffect(() => { void load(); }, [load]);

  const handleExcel = async () => {
    if (!data) return;
    try {
      await downloadExcel(`he_${reportKey}_report.xlsx`, data.columns, data.rows);
      toast('success', 'Excel downloaded.');
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  return (
    <div className="space-y-4">
      <SectionTitle
        title="Reports & Analytics"
        subtitle="Generate 15 real-time ERP reports and export to PDF, Excel, or CSV."
        right={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => data && downloadCsv(`he_${reportKey}.csv`, data.columns, data.rows)}><Download className="h-3.5 w-3.5" /> CSV</Button>
            <Button variant="secondary" size="sm" onClick={() => void handleExcel()}><FileSpreadsheet className="h-3.5 w-3.5" /> Excel</Button>
            <Button variant="primary" size="sm" onClick={() => data && downloadTablePdf(data.title, data.columns, data.rows, companyName)}><FileText className="h-3.5 w-3.5" /> PDF</Button>
          </div>
        }
      />

      <Card className="p-3.5 flex flex-wrap items-center gap-3">
        <select className={`${inputCls} w-52`} value={reportKey} onChange={(e) => setReportKey(e.target.value)}>
          {REPORT_TYPES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
        </select>
        <input type="date" className={`${inputCls} w-40`} value={from} onChange={(e) => setFrom(e.target.value)} />
        <input type="date" className={`${inputCls} w-40`} value={to} onChange={(e) => setTo(e.target.value)} />
        <Button variant="secondary" size="sm" onClick={() => void load()}>Refresh</Button>
      </Card>

      <Card className="overflow-hidden">
        {loading || !data ? (
          <div className="p-8 text-center text-xs text-slate-400">Loading report...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  {data.columns.map((col) => (
                    <th key={col} className="px-4 py-3 text-left font-semibold whitespace-nowrap">
                      {col.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                {data.rows.length === 0 ? (
                  <tr><td colSpan={data.columns.length} className="px-4 py-8 text-center text-slate-400">No rows for selected filter.</td></tr>
                ) : (
                  data.rows.map((row, idx) => (
                    <tr key={idx}>
                      {data.columns.map((col) => (
                        <td key={col} className="px-4 py-2.5 whitespace-nowrap">
                          {row[col] === null || row[col] === undefined ? '—' : String(row[col])}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};
