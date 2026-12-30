import React, { useCallback, useEffect, useState } from 'react';
import type { AuthUser, BankAccount, Branch, PageKey, ToastItem } from './types';
import { apiFetch, apiFetchUploadDataUrl, setAuthToken, setUnauthorizedHandler } from './lib/api';
import { AuthScreen } from './components/AuthScreen';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FirebaseSyncProvider } from './components/FirebaseSyncProvider';
import { Layout } from './components/Layout';
import { ToastContainer } from './components/ui';
import { DashboardPage } from './pages/DashboardPage';
import { QuotationsPage } from './pages/QuotationsPage';
import { QuotationBuilder } from './pages/QuotationBuilder';
import { CombosPage } from './pages/CombosPage';
import { SalesPage } from './pages/SalesPage';
import { DeliveryChallansPage } from './pages/DeliveryChallansPage';
import { PurchasesPage } from './pages/PurchasesPage';
import { InventoryPage } from './pages/InventoryPage';
import { CustomersPage } from './pages/CustomersPage';
import { SuppliersPage } from './pages/SuppliersPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { ExpensesPage } from './pages/ExpensesPage';
import { AccountingPage } from './pages/AccountingPage';
import { SolarProjectsPage } from './pages/SolarProjectsPage';
import { PmSuryaGharPage } from './pages/PmSuryaGharPage';
import { HrStaffPage } from './pages/HrStaffPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';

interface AuthStatus {
  setup_required: boolean;
  env_passcode_active: boolean;
  company_name: string;
  company_gstin: string;
  suggested_admin_name: string;
  suggested_admin_email: string;
  branches: Array<{ id: number; name: string; city: string; code: string }>;
}

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [statusError, setStatusError] = useState('');
  const [user, setUser] = useState<AuthUser | null>(null);

  const [page, setPage] = useState<PageKey>('dashboard');
  const [settingsTab, setSettingsTab] = useState<'company' | 'cloud' | 'recycle' | 'audit' | 'backup'>('company');
  const [dataRefreshKey, setDataRefreshKey] = useState(0);
  const [editQuotationId, setEditQuotationId] = useState<number | null>(null);
  const [activeBranchId, setActiveBranchId] = useState<string>('all');

  const [settings, setSettings] = useState<Record<string, string>>({});
  const [branches, setBranches] = useState<Branch[]>([]);
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const [dark, setDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('he_theme') === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      localStorage.setItem('he_theme', dark ? 'dark' : 'light');
    } catch { /* ignore */ }
  }, [dark]);

  const toast = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const loadAuthStatus = useCallback(async () => {
    setStatusError('');
    try {
      const res = await apiFetch<AuthStatus>('/api/auth/status');
      setAuthStatus(res);
    } catch (err) {
      setStatusError((err as Error).message || 'Unable to connect to the ERP server.');
    }
  }, []);

  useEffect(() => {
    void loadAuthStatus();
    setUnauthorizedHandler(() => {
      setUser(null);
      setAuthToken(null);
      void loadAuthStatus();
    });
  }, [loadAuthStatus]);

  const refreshBranches = useCallback(async () => {
    try {
      const res = await apiFetch<{ branches: Branch[] }>('/api/branches');
      setBranches(res.branches);
    } catch { /* ignore */ }
  }, []);

  const refreshBanks = useCallback(async () => {
    try {
      const res = await apiFetch<{ banks: BankAccount[] }>('/api/banks', { params: { all_for_quote: '1' } });
      setBanks(res.banks);
    } catch { /* ignore */ }
  }, []);

  const refreshSettings = useCallback(async () => {
    try {
      const res = await apiFetch<{ settings: Record<string, string> }>('/api/settings');
      setSettings(res.settings);
    } catch { /* ignore */ }
  }, []);

  const handleAuthenticated = useCallback((authUser: AuthUser) => {
    setUser(authUser);
    const canSeeAll = authUser.is_super_admin || authUser.role_name === 'Admin' || authUser.role_name === 'Accountant' || authUser.is_head_office;
    setActiveBranchId(canSeeAll ? 'all' : String(authUser.branch_id || 1));
    setPage('dashboard');
    void Promise.all([refreshSettings(), refreshBranches(), refreshBanks()]);
  }, [refreshSettings, refreshBranches, refreshBanks]);

  const handleDataRestored = useCallback(() => {
    void Promise.all([refreshSettings(), refreshBranches(), refreshBanks()]);
    setDataRefreshKey((k) => k + 1);
  }, [refreshSettings, refreshBranches, refreshBanks]);

  useEffect(() => {
    if (!user) return;
    if (settings.logo_upload_id) {
      void apiFetchUploadDataUrl(settings.logo_upload_id).then((url) => setLogoUrl(url || '/assets/he-logo.jpg'));
    } else {
      setLogoUrl('/assets/he-logo.jpg');
    }
  }, [user, settings.logo_upload_id]);

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch { /* ignore */ }
    setAuthToken(null);
    setUser(null);
    setSettings({});
    setBanks([]);
    setBranches([]);
    void loadAuthStatus();
  };

  const openNewQuotation = () => {
    setEditQuotationId(null);
    setPage('quotation_builder');
  };

  const openEditQuotation = (id: number) => {
    setEditQuotationId(id);
    setPage('quotation_builder');
  };

  const companyName = settings.company_name || authStatus?.company_name || 'Hussain Enterprise';

  if (!user) {
    if (!authStatus) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#0B1120] p-6">
          <div className="text-center max-w-sm space-y-3">
            <p className="font-display text-base font-bold text-slate-900 dark:text-white">
              {statusError ? 'Connection Error' : 'Loading Hussain Enterprise ERP...'}
            </p>
            {statusError && (
              <>
                <p className="text-xs text-red-600 dark:text-red-400">{statusError}</p>
                <button
                  type="button"
                  onClick={() => void loadAuthStatus()}
                  className="rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-medium text-white hover:bg-[#1D4ED8]"
                >
                  Retry
                </button>
              </>
            )}
          </div>
        </div>
      );
    }
    return (
      <>
        <AuthScreen status={authStatus} onAuthenticated={handleAuthenticated} />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  return (
    <ErrorBoundary>
      <FirebaseSyncProvider
        erpAuthenticated={Boolean(user)}
        onDataRestored={handleDataRestored}
        toast={toast}
      >
        <Layout
          user={user}
          branches={branches}
          activeBranchId={activeBranchId}
          onBranchChange={setActiveBranchId}
          page={page}
          onNavigate={(next) => {
            if (next === 'quotation_builder') setEditQuotationId(null);
            if (next === 'settings') setSettingsTab('company');
            setPage(next);
          }}
          onOpenCloudSync={() => {
            setSettingsTab('cloud');
            setPage('settings');
          }}
          dark={dark}
          onToggleDark={() => setDark((d) => !d)}
          onLogout={() => void handleLogout()}
          logoUrl={logoUrl}
          companyName={companyName}
          toast={toast}
        >
          <div key={dataRefreshKey}>
        {page === 'dashboard' && (
          <DashboardPage
            branchId={activeBranchId}
            dark={dark}
            onNavigate={setPage}
            onOpenNewQuotation={openNewQuotation}
            toast={toast}
          />
        )}
        {page === 'quotations' && (
          <QuotationsPage
            user={user}
            branchId={activeBranchId}
            settings={settings}
            banks={banks}
            logoUrl={logoUrl}
            onCreateNew={openNewQuotation}
            onEdit={openEditQuotation}
            onConverted={() => {
              void refreshBanks();
              setPage('sales');
            }}
            toast={toast}
          />
        )}
        {page === 'quotation_builder' && (
          <QuotationBuilder
            user={user}
            editId={editQuotationId}
            branches={branches}
            activeBranchId={activeBranchId}
            settings={settings}
            banks={banks}
            logoUrl={logoUrl}
            onBack={() => setPage('quotations')}
            onSaved={() => setPage('quotations')}
            toast={toast}
          />
        )}
        {page === 'combos' && <CombosPage user={user} toast={toast} />}
        {page === 'sales' && (
          <SalesPage
            user={user}
            branchId={activeBranchId}
            branches={branches}
            settings={settings}
            banks={banks}
            logoUrl={logoUrl}
            onOpenChallans={() => setPage('delivery_challans')}
            toast={toast}
          />
        )}
        {page === 'delivery_challans' && (
          <DeliveryChallansPage
            user={user}
            branchId={activeBranchId}
            branches={branches}
            settings={settings}
            logoUrl={logoUrl}
            toast={toast}
          />
        )}
        {page === 'purchases' && (
          <PurchasesPage
            user={user}
            branchId={activeBranchId}
            branches={branches}
            banks={banks}
            toast={toast}
          />
        )}
        {page === 'inventory' && (
          <InventoryPage
            user={user}
            branchId={activeBranchId}
            branches={branches}
            toast={toast}
          />
        )}
        {page === 'customers' && (
          <CustomersPage
            user={user}
            branchId={activeBranchId}
            branches={branches}
            companyName={companyName}
            toast={toast}
          />
        )}
        {page === 'suppliers' && (
          <SuppliersPage
            user={user}
            branchId={activeBranchId}
            branches={branches}
            companyName={companyName}
            toast={toast}
          />
        )}
        {page === 'payments' && (
          <PaymentsPage
            user={user}
            branchId={activeBranchId}
            branches={branches}
            banks={banks}
            toast={toast}
          />
        )}
        {page === 'expenses' && (
          <ExpensesPage
            user={user}
            branchId={activeBranchId}
            branches={branches}
            banks={banks}
            onBanksChanged={() => void refreshBanks()}
            toast={toast}
          />
        )}
        {page === 'accounting' && (
          <AccountingPage
            user={user}
            branchId={activeBranchId}
            branches={branches}
            banks={banks}
            companyName={companyName}
            onBanksChanged={() => void refreshBanks()}
            toast={toast}
          />
        )}
        {page === 'solar_projects' && (
          <SolarProjectsPage
            user={user}
            branchId={activeBranchId}
            branches={branches}
            toast={toast}
          />
        )}
        {page === 'pm_surya_ghar' && (
          <PmSuryaGharPage
            user={user}
            branchId={activeBranchId}
            branches={branches}
            companyName={companyName}
            toast={toast}
          />
        )}
        {page === 'hr' && (
          <HrStaffPage
            user={user}
            branchId={activeBranchId}
            branches={branches}
            banks={banks}
            onBanksChanged={() => void refreshBanks()}
            toast={toast}
          />
        )}
        {page === 'reports' && (
          <ReportsPage
            branchId={activeBranchId}
            companyName={companyName}
            toast={toast}
          />
        )}
        {page === 'settings' && (
          <SettingsPage
            user={user}
            settings={settings}
            branches={branches}
            banks={banks}
            logoUrl={logoUrl}
            initialTab={settingsTab}
            onSettingsChanged={setSettings}
            onBranchesChanged={() => void refreshBranches()}
            onBanksChanged={() => void refreshBanks()}
            toast={toast}
          />
        )}
          </div>
        </Layout>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </FirebaseSyncProvider>
    </ErrorBoundary>
  );
}
