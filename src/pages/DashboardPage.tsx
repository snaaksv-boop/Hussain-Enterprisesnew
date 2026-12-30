import React, { useEffect, useRef, useState } from 'react';
import Chart from 'chart.js/auto';
import {
  FileText,
  Receipt,
  ShoppingCart,
  Users,
  CreditCard,
  Wallet,
  AlertTriangle,
  Truck,
  PhoneCall,
} from 'lucide-react';
import type { PageKey } from '../types';
import { apiFetch } from '../lib/api';
import { formatDateIN, formatINR, formatINRCompact } from '../lib/format';
import { Button, Card, SectionTitle, StatusText } from '../components/ui';

interface Props {
  branchId: string;
  dark: boolean;
  onNavigate: (page: PageKey) => void;
  onOpenNewQuotation: () => void;
  toast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

interface DashData {
  kpis: {
    total_sales: number;
    today_sales: number;
    monthly_sales: number;
    total_purchase: number;
    total_expenses: number;
    total_outstanding: number;
    customer_receivables: number;
    supplier_payables: number;
    available_cash: number;
    total_bank_balance: number;
    stock_valuation: number;
    low_stock_alerts: number;
    pending_quotations: number;
    pending_quotations_value: number;
    confirmed_orders: number;
    pending_deliveries: number;
    today_followups: number;
    monthly_profit_loss: number;
  };
  charts: {
    months: string[];
    sales_by_month: number[];
    purchase_by_month: number[];
    expense_by_category: Array<{ category: string; total: number }>;
    collection_by_mode: Record<string, number>;
    product_sales: Array<{ title: string; total: number }>;
    branch_performance: Array<{ name: string; sales: number; purchases: number; expenses: number }>;
  };
  low_stock_items: Array<{ id: number; name: string; branch_name: string; qty: number; min_stock: number; unit: string }>;
  today_followups: Array<{ id: number; customer_name: string; phone: string; followup_time: string; mode: string; summary: string }>;
  recent_quotations: Array<{ id: number; quote_no: string; quote_date: string; grand_total: number; status: string; customer_name: string }>;
}

export const DashboardPage: React.FC<Props> = ({ branchId, dark, onNavigate, onOpenNewQuotation, toast }) => {
  const [data, setData] = useState<DashData | null>(null);
  const [loading, setLoading] = useState(true);

  const salesChartRef = useRef<HTMLCanvasElement | null>(null);
  const expenseChartRef = useRef<HTMLCanvasElement | null>(null);
  const paymentChartRef = useRef<HTMLCanvasElement | null>(null);
  const branchChartRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    setLoading(true);
    void apiFetch<DashData>('/api/dashboard', { params: { branch_id: branchId } })
      .then((res) => setData(res))
      .catch((err) => toast('error', (err as Error).message))
      .finally(() => setLoading(false));
  }, [branchId, toast]);

  useEffect(() => {
    if (!data) return;
    const textColor = dark ? '#94A3B8' : '#475569';
    const gridColor = dark ? 'rgba(51,65,85,0.45)' : 'rgba(226,232,240,0.85)';
    const instances: Chart[] = [];

    if (salesChartRef.current) {
      instances.push(
        new Chart(salesChartRef.current, {
          type: 'bar',
          data: {
            labels: data.charts.months,
            datasets: [
              { label: 'Sales', data: data.charts.sales_by_month, backgroundColor: '#2563EB', borderRadius: 6 },
              { label: 'Purchase', data: data.charts.purchase_by_month, backgroundColor: '#94A3B8', borderRadius: 6 },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { labels: { color: textColor, font: { size: 11 } } } },
            scales: {
              x: { ticks: { color: textColor }, grid: { display: false } },
              y: { ticks: { color: textColor }, grid: { color: gridColor } },
            },
          },
        }),
      );
    }

    if (expenseChartRef.current) {
      instances.push(
        new Chart(expenseChartRef.current, {
          type: 'doughnut',
          data: {
            labels: data.charts.expense_by_category.map((e) => e.category),
            datasets: [
              {
                data: data.charts.expense_by_category.map((e) => e.total),
                backgroundColor: ['#2563EB', '#0EA5E9', '#10B981', '#F59E0B', '#EF4444', '#6366F1', '#8B5CF6', '#64748B'],
                borderWidth: 0,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { position: 'right', labels: { color: textColor, font: { size: 10 }, boxWidth: 10 } } },
          },
        }),
      );
    }

    if (paymentChartRef.current) {
      const modes = Object.keys(data.charts.collection_by_mode);
      instances.push(
        new Chart(paymentChartRef.current, {
          type: 'bar',
          data: {
            labels: modes.length ? modes : ['No Data'],
            datasets: [
              {
                label: 'Collection (₹)',
                data: modes.length ? modes.map((m) => data.charts.collection_by_mode[m]) : [0],
                backgroundColor: '#10B981',
                borderRadius: 6,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
              x: { ticks: { color: textColor, font: { size: 10 } }, grid: { display: false } },
              y: { ticks: { color: textColor }, grid: { color: gridColor } },
            },
          },
        }),
      );
    }

    if (branchChartRef.current) {
      instances.push(
        new Chart(branchChartRef.current, {
          type: 'bar',
          data: {
            labels: data.charts.branch_performance.map((b) => b.name),
            datasets: [
              { label: 'Sales', data: data.charts.branch_performance.map((b) => b.sales), backgroundColor: '#2563EB', borderRadius: 6 },
              { label: 'Expenses', data: data.charts.branch_performance.map((b) => b.expenses), backgroundColor: '#F59E0B', borderRadius: 6 },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { labels: { color: textColor, font: { size: 11 } } } },
            scales: {
              x: { ticks: { color: textColor, font: { size: 10 } }, grid: { display: false } },
              y: { ticks: { color: textColor }, grid: { color: gridColor } },
            },
          },
        }),
      );
    }

    return () => {
      for (const ch of instances) ch.destroy();
    };
  }, [data, dark]);

  if (loading || !data) {
    return <div className="p-8 text-center text-xs text-slate-400">Loading ERP dashboard...</div>;
  }

  const k = data.kpis;
  const kpiCards: Array<{ label: string; value: string; hint?: string; onClick?: () => void }> = [
    { label: 'Total Sales', value: formatINRCompact(k.total_sales), hint: `Today: ${formatINR(k.today_sales, false)}`, onClick: () => onNavigate('sales') },
    { label: 'Monthly Sales', value: formatINRCompact(k.monthly_sales), hint: `P&L: ${formatINRCompact(k.monthly_profit_loss)}`, onClick: () => onNavigate('reports') },
    { label: 'Total Purchase', value: formatINRCompact(k.total_purchase), onClick: () => onNavigate('purchases') },
    { label: 'Total Expenses', value: formatINRCompact(k.total_expenses), onClick: () => onNavigate('expenses') },
    { label: 'Receivables', value: formatINRCompact(k.customer_receivables), hint: 'Customer due', onClick: () => onNavigate('customers') },
    { label: 'Payables', value: formatINRCompact(k.supplier_payables), hint: 'Supplier due', onClick: () => onNavigate('suppliers') },
    { label: 'Cash in Hand', value: formatINRCompact(k.available_cash), onClick: () => onNavigate('accounting') },
    { label: 'Bank Balance', value: formatINRCompact(k.total_bank_balance), onClick: () => onNavigate('accounting') },
    { label: 'Stock Valuation', value: formatINRCompact(k.stock_valuation), hint: `${k.low_stock_alerts} low stock`, onClick: () => onNavigate('inventory') },
    { label: 'Pending Quotations', value: String(k.pending_quotations), hint: formatINRCompact(k.pending_quotations_value), onClick: () => onNavigate('quotations') },
    { label: 'Pending Deliveries', value: String(k.pending_deliveries), hint: 'Open challans', onClick: () => onNavigate('delivery_challans') },
    { label: 'Today Follow-ups', value: String(k.today_followups), onClick: () => onNavigate('customers') },
  ];

  return (
    <div className="space-y-5">
      <SectionTitle
        title="Business Overview"
        subtitle="Live operational summary across sales, inventory, banking, quotations, and dispatches."
        right={
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" onClick={onOpenNewQuotation}><FileText className="h-3.5 w-3.5" /> New Quotation</Button>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('sales')}><Receipt className="h-3.5 w-3.5" /> Invoices</Button>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('delivery_challans')}><Truck className="h-3.5 w-3.5" /> Challans</Button>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('purchases')}><ShoppingCart className="h-3.5 w-3.5" /> Purchase</Button>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('customers')}><Users className="h-3.5 w-3.5" /> Customer</Button>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('payments')}><CreditCard className="h-3.5 w-3.5" /> Payment</Button>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('expenses')}><Wallet className="h-3.5 w-3.5" /> Expense</Button>
          </div>
        }
      />

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3">
        {kpiCards.map((c) => (
          <button
            key={c.label}
            type="button"
            onClick={c.onClick}
            className="text-left rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 hover:border-[#2563EB]/50 transition-colors"
          >
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{c.label}</p>
            <p className="font-display text-lg font-bold text-slate-900 dark:text-white mt-1 tabular-nums">{c.value}</p>
            {c.hint && <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">{c.hint}</p>}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="p-4">
          <h3 className="font-display text-xs font-bold text-slate-800 dark:text-slate-100 mb-3">Monthly Sales vs Purchase</h3>
          <div className="h-60"><canvas ref={salesChartRef} /></div>
        </Card>
        <Card className="p-4">
          <h3 className="font-display text-xs font-bold text-slate-800 dark:text-slate-100 mb-3">Expense Breakdown</h3>
          <div className="h-60"><canvas ref={expenseChartRef} /></div>
        </Card>
        <Card className="p-4">
          <h3 className="font-display text-xs font-bold text-slate-800 dark:text-slate-100 mb-3">Payment Collection by Mode</h3>
          <div className="h-56"><canvas ref={paymentChartRef} /></div>
        </Card>
        <Card className="p-4">
          <h3 className="font-display text-xs font-bold text-slate-800 dark:text-slate-100 mb-3">Branch Performance</h3>
          <div className="h-56"><canvas ref={branchChartRef} /></div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-display text-xs font-bold text-slate-800 dark:text-slate-100">Recent Quotations</h3>
            <button type="button" onClick={() => onNavigate('quotations')} className="text-[11px] font-medium text-[#2563EB]">View all</button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.recent_quotations.map((q) => (
              <div key={q.id} className="py-2 flex items-center justify-between text-xs">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-white">{q.quote_no}</p>
                  <p className="text-[11px] text-slate-500">{q.customer_name} · {formatDateIN(q.quote_date)}</p>
                </div>
                <div className="text-right">
                  <p className="font-semibold tabular-nums">{formatINR(q.grand_total, false)}</p>
                  <StatusText status={q.status} />
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-display text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-500" /> Low Stock Alerts
            </h3>
            <button type="button" onClick={() => onNavigate('inventory')} className="text-[11px] font-medium text-[#2563EB]">Manage</button>
          </div>
          {data.low_stock_items.length === 0 ? (
            <p className="text-xs text-slate-400 py-4 text-center">All products healthy</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.low_stock_items.slice(0, 6).map((it) => (
                <div key={`${it.id}-${it.branch_name}`} className="py-2 flex items-center justify-between text-xs">
                  <div className="min-w-0 pr-2">
                    <p className="font-medium truncate">{it.name}</p>
                    <p className="text-[10px] text-slate-500">{it.branch_name}</p>
                  </div>
                  <span className="font-bold text-red-600 tabular-nums shrink-0">{it.qty} / {it.min_stock}</span>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-display text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <PhoneCall className="h-3.5 w-3.5 text-[#2563EB]" /> Today&apos;s Follow-ups
            </h3>
            <button type="button" onClick={() => onNavigate('customers')} className="text-[11px] font-medium text-[#2563EB]">CRM</button>
          </div>
          {data.today_followups.length === 0 ? (
            <p className="text-xs text-slate-400 py-4 text-center">No follow-ups due today</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.today_followups.map((f) => (
                <div key={f.id} className="py-2 text-xs">
                  <div className="flex justify-between">
                    <span className="font-semibold">{f.customer_name}</span>
                    <span className="text-[10px] text-slate-500 tabular-nums">{f.followup_time}</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">{f.mode}: {f.summary}</p>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};
