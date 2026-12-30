import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  FileText,
  Layers,
  Receipt,
  Truck,
  ShoppingCart,
  Package,
  Users,
  Building2,
  CreditCard,
  Wallet,
  BookOpen,
  Sun,
  Landmark,
  UserCheck,
  BarChart3,
  Settings,
  Bell,
  Moon,
  LogOut,
  Menu,
  X,
  Cloud,
} from 'lucide-react';
import type { AuthUser, Branch, PageKey } from '../types';
import { apiFetch } from '../lib/api';

interface LayoutProps {
  user: AuthUser;
  branches: Branch[];
  activeBranchId: string;
  onBranchChange: (branchId: string) => void;
  page: PageKey;
  onNavigate: (page: PageKey) => void;
  onOpenCloudSync?: () => void;
  dark: boolean;
  onToggleDark: () => void;
  onLogout: () => void;
  logoUrl: string | null;
  companyName: string;
  toast: (type: 'success' | 'error' | 'info', msg: string) => void;
  children: React.ReactNode;
}

export const PAGE_LABELS: Record<PageKey, string> = {
  dashboard: 'Dashboard',
  quotations: 'Quotations',
  quotation_builder: 'Quotation Builder',
  combos: 'Combo Builder',
  sales: 'Sales & Invoices',
  delivery_challans: 'Delivery Challans',
  purchases: 'Purchases & POs',
  inventory: 'Inventory & Stock',
  customers: 'Customers & CRM',
  suppliers: 'Suppliers',
  payments: 'Payments',
  expenses: 'Expenses',
  accounting: 'Accounting & Books',
  solar_projects: 'Solar Projects',
  pm_surya_ghar: 'PM Surya Ghar',
  hr: 'HR & Staff',
  reports: 'Reports',
  settings: 'Settings & Admin',
};

const NAV_GROUPS: Array<{
  title: string;
  items: Array<{ key: PageKey; label: string; module: string; icon: React.ComponentType<{ className?: string }> }>;
}> = [
  {
    title: 'Overview',
    items: [{ key: 'dashboard', label: 'Dashboard', module: 'dashboard', icon: LayoutDashboard }],
  },
  {
    title: 'Sales & Quotes',
    items: [
      { key: 'quotations', label: 'Quotations', module: 'quotations', icon: FileText },
      { key: 'combos', label: 'Combo Builder', module: 'combos', icon: Layers },
      { key: 'sales', label: 'Sales & Invoices', module: 'sales', icon: Receipt },
      { key: 'delivery_challans', label: 'Delivery Challans', module: 'sales', icon: Truck },
    ],
  },
  {
    title: 'Stock & Supply',
    items: [
      { key: 'purchases', label: 'Purchases & POs', module: 'purchases', icon: ShoppingCart },
      { key: 'inventory', label: 'Inventory', module: 'inventory', icon: Package },
      { key: 'suppliers', label: 'Suppliers', module: 'suppliers', icon: Building2 },
    ],
  },
  {
    title: 'CRM & Finance',
    items: [
      { key: 'customers', label: 'Customers & CRM', module: 'customers', icon: Users },
      { key: 'payments', label: 'Payments', module: 'payments', icon: CreditCard },
      { key: 'expenses', label: 'Expenses', module: 'expenses', icon: Wallet },
      { key: 'accounting', label: 'Accounting', module: 'accounting', icon: BookOpen },
    ],
  },
  {
    title: 'Operations',
    items: [
      { key: 'solar_projects', label: 'Solar Projects', module: 'solar_projects', icon: Sun },
      { key: 'pm_surya_ghar', label: 'PM Surya Ghar', module: 'pm_surya_ghar', icon: Landmark },
      { key: 'hr', label: 'HR & Staff', module: 'hr', icon: UserCheck },
    ],
  },
  {
    title: 'Insights & System',
    items: [
      { key: 'reports', label: 'Reports', module: 'reports', icon: BarChart3 },
      { key: 'settings', label: 'Settings', module: 'settings', icon: Settings },
    ],
  },
];

interface NotifItem {
  id: string;
  title: string;
  detail: string;
  page: PageKey;
}

export const Layout: React.FC<LayoutProps> = ({
  user,
  branches,
  activeBranchId,
  onBranchChange,
  page,
  onNavigate,
  onOpenCloudSync,
  dark,
  onToggleDark,
  onLogout,
  logoUrl,
  companyName,
  children,
}) => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifs, setNotifs] = useState<NotifItem[]>([]);

  const canSeeAllBranches =
    user.is_super_admin || user.role_name === 'Admin' || user.role_name === 'Accountant' || user.is_head_office;

  useEffect(() => {
    void apiFetch<{ notifications: NotifItem[] }>('/api/notifications', {
      params: { branch_id: activeBranchId },
    })
      .then((res) => setNotifs(res.notifications || []))
      .catch(() => {});
  }, [activeBranchId, page]);

  const canView = (mod: string) => user.is_super_admin || Boolean(user.permissions[mod]?.view);

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0F172A] text-slate-300">
      <div className="flex items-center justify-between px-4 py-4 border-b border-slate-800">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src={logoUrl || '/assets/he-logo.jpg'}
            alt={companyName}
            className="h-9 w-9 rounded-lg bg-white object-contain p-0.5 shrink-0"
          />
          <div className="min-w-0">
            <p className="font-display text-sm font-bold text-white truncate">{companyName}</p>
            <p className="text-[10px] text-slate-400 truncate">Solar Business ERP</p>
          </div>
        </div>
        <button type="button" className="lg:hidden text-slate-400 hover:text-white" onClick={() => setSidebarOpen(false)}>
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
        {NAV_GROUPS.map((group) => {
          const visible = group.items.filter((it) => canView(it.module));
          if (visible.length === 0) return null;
          return (
            <div key={group.title}>
              <p className="px-2.5 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {group.title}
              </p>
              <div className="space-y-0.5">
                {visible.map((item) => {
                  const Icon = item.icon;
                  const active = page === item.key || (item.key === 'quotations' && page === 'quotation_builder');
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        onNavigate(item.key);
                        setSidebarOpen(false);
                      }}
                      className={`w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#2563EB] text-white'
                          : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      <div className="border-t border-slate-800 px-3 py-3">
        <div className="flex items-center gap-2.5 px-1.5">
          <div className="h-8 w-8 rounded-lg bg-blue-600/25 text-blue-300 flex items-center justify-center text-xs font-bold shrink-0">
            {user.name.slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-white truncate">{user.name}</p>
            <p className="text-[10px] text-slate-400 truncate">{user.role_name}</p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            title="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-60 shrink-0 flex-col no-print">{sidebarContent}</aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden no-print">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setSidebarOpen(false)} />
          <aside className="relative z-10 w-64 max-w-[80vw] h-full">{sidebarContent}</aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex flex-1 flex-col min-w-0 overflow-hidden">
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              className="lg:hidden rounded-lg p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
              {PAGE_LABELS[page]}
            </h1>
          </div>

          <div className="flex items-center gap-2">
            {branches.length > 0 && (
              <select
                value={activeBranchId}
                onChange={(e) => onBranchChange(e.target.value)}
                disabled={!canSeeAllBranches}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 max-w-[180px]"
              >
                {canSeeAllBranches && <option value="all">All Branches</option>}
                {branches.map((b) => (
                  <option key={b.id} value={String(b.id)}>
                    {b.name}
                  </option>
                ))}
              </select>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="relative rounded-lg p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                title="Alerts"
              >
                <Bell className="h-4 w-4" />
                {notifs.length > 0 && (
                  <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-red-500" />
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-1 w-80 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl z-40">
                  <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-3.5 py-2.5">
                    <span className="text-xs font-bold">Alerts ({notifs.length})</span>
                    <button type="button" onClick={() => setNotifOpen(false)} className="text-[11px] text-slate-400 hover:text-slate-600">
                      Close
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {notifs.length === 0 ? (
                      <p className="px-3.5 py-5 text-center text-xs text-slate-400">No pending alerts</p>
                    ) : (
                      notifs.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            onNavigate(n.page);
                            setNotifOpen(false);
                          }}
                          className="w-full text-left px-3.5 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                        >
                          <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">{n.title}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{n.detail}</p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {onOpenCloudSync && (
              <button
                type="button"
                onClick={onOpenCloudSync}
                className="rounded-lg p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                title="Firebase Cloud Sync"
              >
                <Cloud className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={onToggleDark}
              className="rounded-lg p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              title={dark ? 'Light mode' : 'Dark mode'}
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
};
