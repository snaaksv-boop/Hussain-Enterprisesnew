import React, { useCallback, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth';
import type { AuthUser, BankAccount, Branch, PageKey, ToastItem } from './types';
import { auth } from './firebase';
import { apiFetch, apiFetchUploadDataUrl } from './lib/api';
import {
  bindGoogleUserToErp,
  clearErpUser,
  ensureEngineBooted,
  exportEngineSnapshot,
  restoreEngineSnapshot,
  seedDefaultErpData,
  wipeAndResetEngine,
} from './engine/localDispatcher';
import {
  getCloudUpdatedAtMs,
  getCloudWorkspaceMeta,
  pushToFirebase,
  restoreFromFirebase,
} from './lib/firebaseSync';
import {
  clearCachedErpSnapshot,
  readCachedErpSnapshot,
  writeCachedErpSnapshot,
} from './lib/erpCache';
import { getQuotaHelpUrl, isQuotaExceededError } from './lib/firestoreErrors';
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

function formatAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  const msg = err instanceof Error ? err.message : String(err);
  if (code === 'auth/operation-not-allowed') {
    return 'Email/Password login is not enabled yet in Firebase Console. Open Authentication → Sign-in method → enable Email/Password.';
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Invalid email or password. If you created this account with Google, tap "Set / Reset Password" or use Sign in with Google.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'This email is already registered. Please switch to Sign In or tap "Set / Reset Password".';
  }
  if (code === 'auth/weak-password') {
    return 'Password must be at least 6 characters.';
  }
  if (code === 'auth/invalid-email') {
    return 'Please enter a valid email address.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many attempts. Please wait a minute and try again.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This domain is not authorized in Firebase Console → Authentication → Settings → Authorized domains.';
  }
  return msg || 'Authentication failed. Please try again.';
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [booting, setBooting] = useState(false);
  const [bootMessage, setBootMessage] = useState('');
  const [bootError, setBootError] = useState('');
  const [authInfo, setAuthInfo] = useState('');
  const [needsEmailVerification, setNeedsEmailVerification] = useState(false);
  const [quotaError, setQuotaError] = useState(false);

  const [user, setUser] = useState<AuthUser | null>(null);
  const [page, setPage] = useState<PageKey>('dashboard');
  const [settingsTab, setSettingsTab] = useState<'company' | 'users' | 'cloud' | 'recycle' | 'audit' | 'backup'>('company');
  const [dataRefreshKey, setDataRefreshKey] = useState(0);
  const [editQuotationId, setEditQuotationId] = useState<number | null>(null);
  const [activeBranchId, setActiveBranchId] = useState<string>('all');

  const [settings, setSettings] = useState<Record<string, string>>({});
  const [branches, setBranches] = useState<Branch[]>([]);
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [logoUrl, setLogoUrl] = useState<string | null>('/assets/he-logo.jpg');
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

  const handleDataRestored = useCallback(() => {
    void Promise.all([refreshSettings(), refreshBranches(), refreshBanks()]);
    setDataRefreshKey((k) => k + 1);
  }, [refreshSettings, refreshBranches, refreshBanks]);

  const hydrateErpForUser = useCallback(
    async (signedIn: User, isCancelled?: () => boolean) => {
      setBooting(true);
      setBootError('');
      setAuthInfo('');
      setQuotaError(false);
      setNeedsEmailVerification(false);
      try {
        setBootMessage('Opening ERP workspace...');
        const [, cached, cloudMeta] = await Promise.all([
          ensureEngineBooted(),
          readCachedErpSnapshot(),
          getCloudWorkspaceMeta(),
        ]);

        if (isCancelled?.()) return;

        const cloudUpdatedAtMs = getCloudUpdatedAtMs(cloudMeta);
        const cacheMatchesCloud = Boolean(
          cached &&
            cached.uid === signedIn.uid &&
            cloudMeta &&
            cached.dataVersion === cloudMeta.dataVersion &&
            cached.cloudUpdatedAtMs === cloudUpdatedAtMs &&
            cloudUpdatedAtMs > 0,
        );

        let usedCache = false;
        let restoredRows = 0;
        let initializedNew = false;

        if (cacheMatchesCloud && cached) {
          await restoreEngineSnapshot(cached.bytes);
          usedCache = true;
        } else {
          wipeAndResetEngine();
          if (cloudMeta) {
            const rest = await restoreFromFirebase({
              existingMeta: cloudMeta,
              onProgress: setBootMessage,
            });
            if (rest.restored) {
              restoredRows = rest.restoredRows || 0;
              const bytes = exportEngineSnapshot();
              if (bytes) {
                await writeCachedErpSnapshot({
                  bytes,
                  uid: signedIn.uid,
                  email: signedIn.email || '',
                  dataVersion: rest.dataVersion ?? 0,
                  cloudUpdatedAtMs: rest.cloudUpdatedAtMs ?? 0,
                  syncedAt: rest.syncedAt || new Date().toISOString(),
                  savedAtMs: Date.now(),
                });
              }
            }
          }

          if (!cloudMeta) {
            setBootMessage('Setting up initial Hussain Enterprises data...');
            seedDefaultErpData();
            bindGoogleUserToErp({
              name: signedIn.displayName || 'Administrator',
              email: signedIn.email || '',
            });
            setBootMessage('Saving initial data to Firebase Cloud...');
            const pushed = await pushToFirebase({
              user: signedIn,
              onlyDirty: false,
              onProgress: setBootMessage,
            });
            initializedNew = true;
            const freshMeta = await getCloudWorkspaceMeta();
            const bytes = exportEngineSnapshot();
            if (bytes) {
              await writeCachedErpSnapshot({
                bytes,
                uid: signedIn.uid,
                email: signedIn.email || '',
                dataVersion: pushed.dataVersion,
                cloudUpdatedAtMs: getCloudUpdatedAtMs(freshMeta),
                syncedAt: pushed.syncedAt,
                savedAtMs: Date.now(),
              });
            }
          }
        }

        if (isCancelled?.()) return;

        const erpUser = bindGoogleUserToErp({
          name: signedIn.displayName || 'Administrator',
          email: signedIn.email || '',
        });

        setUser(erpUser);
        setActiveBranchId('all');
        setPage('dashboard');
        await Promise.all([refreshSettings(), refreshBranches(), refreshBanks()]);
        if (initializedNew) {
          toast('success', 'ERP initialized and backed up to Firebase Cloud.');
        } else if (!usedCache && restoredRows > 0) {
          toast('success', `Synced ${restoredRows} records from Firebase Cloud.`);
        }
      } catch (err) {
        if (isCancelled?.()) return;
        const quota = isQuotaExceededError(err);
        setQuotaError(quota);
        const raw = err instanceof Error ? err.message : String(err);
        if (quota) {
          setBootError('Firebase daily free quota exceeded. Quota resets tomorrow at midnight Pacific time.');
        } else if (raw.includes('permission-denied') || raw.includes('Missing or insufficient permissions')) {
          setBootError('Access denied by Firebase security rules. Please sign in with the authorized owner account.');
        } else {
          setBootError(raw || 'Failed to load ERP data from Firebase.');
        }
        clearErpUser();
        setUser(null);
      } finally {
        if (!isCancelled?.()) {
          setBooting(false);
          setBootMessage('');
        }
      }
    },
    [refreshSettings, refreshBranches, refreshBanks, toast],
  );

  // Listen to Firebase Auth state & hydrate ERP directly from Firestore
  useEffect(() => {
    let cancelled = false;
    const unsub = onAuthStateChanged(auth, (signedIn) => {
      setFbUser(signedIn);
      setAuthReady(true);

      if (!signedIn) {
        clearErpUser();
        setUser(null);
        setBooting(false);
        setNeedsEmailVerification(false);
        setQuotaError(false);
        setSettings({});
        setBranches([]);
        setBanks([]);
        return;
      }

      if (!signedIn.emailVerified) {
        clearErpUser();
        setUser(null);
        setBooting(false);
        setNeedsEmailVerification(true);
        return;
      }

      void hydrateErpForUser(signedIn, () => cancelled);
    });

    return () => {
      cancelled = true;
      unsub();
    };
  }, [hydrateErpForUser]);

  useEffect(() => {
    if (!user) return;
    if (settings.logo_upload_id) {
      void apiFetchUploadDataUrl(settings.logo_upload_id).then((url) => setLogoUrl(url || '/assets/he-logo.jpg'));
    } else {
      setLogoUrl('/assets/he-logo.jpg');
    }
  }, [user, settings.logo_upload_id]);

  const handleEmailSignIn = async (email: string, password: string) => {
    setBootError('');
    setAuthInfo('');
    setQuotaError(false);
    try {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      if (!cred.user.emailVerified) {
        setNeedsEmailVerification(true);
        setAuthInfo('Please verify your email address before continuing.');
      }
    } catch (err) {
      setBootError(formatAuthError(err));
    }
  };

  const handleResetPassword = async (email: string) => {
    setBootError('');
    setAuthInfo('');
    if (!email) {
      setBootError('Please enter your email address above first, then tap "Set / Reset Password".');
      return;
    }
    try {
      await sendPasswordResetEmail(auth, email);
      setAuthInfo(`Password reset/setup link sent to ${email}. Check your inbox (and spam folder).`);
    } catch (err) {
      setBootError(formatAuthError(err));
    }
  };

  const handleResendVerification = async () => {
    if (!auth.currentUser) return;
    setBootError('');
    setAuthInfo('');
    try {
      await sendEmailVerification(auth.currentUser);
      setAuthInfo(`Verification email resent to ${auth.currentUser.email}.`);
    } catch (err) {
      setBootError(formatAuthError(err));
    }
  };

  const handleCheckVerification = async () => {
    if (!auth.currentUser) return;
    setBootError('');
    setAuthInfo('');
    try {
      await auth.currentUser.reload();
      // Refresh ID token so Firestore rules see email_verified == true immediately
      await auth.currentUser.getIdToken(true);
      if (auth.currentUser.emailVerified) {
        setNeedsEmailVerification(false);
        await hydrateErpForUser(auth.currentUser);
      } else {
        setBootError('Email is not verified yet. Please click the link inside your inbox first.');
      }
    } catch (err) {
      setBootError(formatAuthError(err));
    }
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
    } catch { /* ignore */ }
    void clearCachedErpSnapshot();
    clearErpUser();
    setUser(null);
    setBootError('');
    setAuthInfo('');
    setNeedsEmailVerification(false);
  };

  const openNewQuotation = () => {
    setEditQuotationId(null);
    setPage('quotation_builder');
  };

  const openEditQuotation = (id: number) => {
    setEditQuotationId(id);
    setPage('quotation_builder');
  };

  const companyName = settings.company_name || 'Hussain Enterprise';

  if (!user) {
    return (
      <>
        <AuthScreen
          loading={!authReady || booting}
          loadingMessage={!authReady ? 'Checking sign-in status...' : bootMessage}
          error={bootError}
          infoMessage={authInfo}
          signedInEmail={fbUser?.email}
          needsEmailVerification={needsEmailVerification}
          quotaExceeded={quotaError}
          quotaHelpUrl={getQuotaHelpUrl()}
          onSignInEmail={handleEmailSignIn}
          onResetPassword={handleResetPassword}
          onResendVerification={handleResendVerification}
          onCheckVerification={handleCheckVerification}
          onSignOut={() => void handleLogout()}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  return (
    <ErrorBoundary>
      <FirebaseSyncProvider
        fbUser={fbUser}
        authReady={authReady}
        erpReady={Boolean(user)}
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
                settings={settings}
                logoUrl={logoUrl}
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
                settings={settings}
                logoUrl={logoUrl}
                banks={banks}
                onBanksChanged={() => void refreshBanks()}
                toast={toast}
              />
            )}
            {page === 'suppliers' && (
              <SuppliersPage
                user={user}
                branchId={activeBranchId}
                branches={branches}
                companyName={companyName}
                settings={settings}
                logoUrl={logoUrl}
                banks={banks}
                onBanksChanged={() => void refreshBanks()}
                toast={toast}
              />
            )}
            {page === 'payments' && (
              <PaymentsPage
                user={user}
                branchId={activeBranchId}
                branches={branches}
                banks={banks}
                settings={settings}
                logoUrl={logoUrl}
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
