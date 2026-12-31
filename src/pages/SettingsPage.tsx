import React, { useCallback, useEffect, useState } from 'react';
import {
  Save,
  Download,
  RotateCcw,
  Database,
  Cloud,
  CloudUpload,
  CloudDownload,
  RefreshCw,
  UserPlus,
  Trash2,
  Users,
  Lock,
  Eye,
  EyeOff,
} from 'lucide-react';
import { EmailAuthProvider, reauthenticateWithCredential } from 'firebase/auth';
import type { AuthUser, BankAccount, Branch } from '../types';
import { apiDownloadBlob, apiFetch } from '../lib/api';
import { formatDateIN } from '../lib/format';
import {
  createEmployeeAccount,
  listCloudAdminUsers,
  revokeEmployeeAccess,
  type CloudAdminRecord,
} from '../lib/adminUsers';
import { useFirebaseSync } from '../components/FirebaseSyncProvider';
import { Button, Card, Field, Modal, SectionTitle, inputCls } from '../components/ui';

type SettingsTab = 'company' | 'users' | 'cloud' | 'recycle' | 'audit' | 'backup';

interface Props {
  user: AuthUser;
  settings: Record<string, string>;
  branches: Branch[];
  banks: BankAccount[];
  logoUrl: string | null;
  initialTab?: SettingsTab;
  onSettingsChanged: (next: Record<string, string>) => void;
  onBranchesChanged: () => void;
  onBanksChanged: () => void;
  toast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

const OWNER_EMAIL = 'parbejmusharof3@gmail.com';

function formatSyncTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'Not synced yet';
  try {
    return new Date(iso).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const SettingsPage: React.FC<Props> = ({
  settings,
  branches,
  initialTab = 'company',
  onSettingsChanged,
  onBanksChanged,
  toast,
}) => {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [form, setForm] = useState<Record<string, string>>(settings);
  const [recycle, setRecycle] = useState<Array<{ entity: string; label: string; id: number; ref: string; deleted_at: string }>>([]);
  const [logs, setLogs] = useState<Array<{ id: number; user_name: string; module: string; action: string; entity_ref: string; summary: string; created_at: string }>>([]);

  const [cloudUsers, setCloudUsers] = useState<CloudAdminRecord[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [empName, setEmpName] = useState('');
  const [empEmail, setEmpEmail] = useState('');
  const [empPassword, setEmpPassword] = useState('');
  const [creatingEmp, setCreatingEmp] = useState(false);
  const [launchResetOpen, setLaunchResetOpen] = useState(false);
  const [launchResetting, setLaunchResetting] = useState(false);
  const [launchPassword, setLaunchPassword] = useState('');
  const [showLaunchPassword, setShowLaunchPassword] = useState(false);
  const [launchError, setLaunchError] = useState('');

  const fb = useFirebaseSync();
  const isOwner = fb.fbUser?.email?.toLowerCase() === OWNER_EMAIL;

  useEffect(() => { setForm(settings); }, [settings]);
  useEffect(() => { setTab(initialTab); }, [initialTab]);

  const loadAdmin = useCallback(async () => {
    try {
      const [rb, al] = await Promise.all([
        apiFetch<{ items: typeof recycle }>('/api/recycle-bin'),
        apiFetch<{ logs: typeof logs }>('/api/audit-logs'),
      ]);
      setRecycle(rb.items || []);
      setLogs(al.logs || []);
    } catch { /* ignore if not permitted */ }
  }, []);

  const loadCloudUsers = useCallback(async () => {
    if (!fb.fbUser) return;
    setUsersLoading(true);
    try {
      const rows = await listCloudAdminUsers();
      setCloudUsers(rows);
    } catch {
      setCloudUsers([]);
    } finally {
      setUsersLoading(false);
    }
  }, [fb.fbUser]);

  useEffect(() => { void loadAdmin(); }, [loadAdmin]);
  useEffect(() => {
    if (tab === 'users') void loadCloudUsers();
  }, [tab, loadCloudUsers]);

  const saveSettings = async () => {
    try {
      const res = await apiFetch<{ settings: Record<string, string> }>('/api/settings', { method: 'PUT', body: { settings: form } });
      onSettingsChanged(res.settings);
      toast('success', 'Settings saved.');
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const restoreItem = async (entity: string, id: number) => {
    try {
      await apiFetch('/api/recycle-bin/restore', { method: 'POST', body: { entity, id } });
      toast('success', 'Record restored.');
      void loadAdmin();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const handleCreateEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) {
      toast('error', 'Only the owner account can create employee accounts.');
      return;
    }
    setCreatingEmp(true);
    try {
      const created = await createEmployeeAccount({
        name: empName,
        email: empEmail,
        password: empPassword,
      });
      setEmpName('');
      setEmpEmail('');
      setEmpPassword('');
      toast('success', `Account created for ${created.email}. Verification email sent.`);
      await loadCloudUsers();
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const msg =
        code === 'auth/email-already-in-use'
          ? 'This email already has a Firebase account.'
          : code === 'auth/weak-password'
            ? 'Password must be at least 8 characters.'
            : code === 'auth/operation-not-allowed'
              ? 'Enable Email/Password in Firebase Console → Authentication → Sign-in method.'
              : (err as Error).message;
      toast('error', msg);
    } finally {
      setCreatingEmp(false);
    }
  };

  const handleRevoke = async (rec: CloudAdminRecord) => {
    if (!isOwner) return;
    try {
      await revokeEmployeeAccess(rec.uid);
      toast('success', `Access revoked for ${rec.email}.`);
      await loadCloudUsers();
    } catch (err) {
      toast('error', (err as Error).message);
    }
  };

  const cloudUpdatedIso = fb.cloudMeta?.updatedAt?.toDate
    ? fb.cloudMeta.updatedAt.toDate().toISOString()
    : fb.localStatus?.last_cloud_sync_at;

  return (
    <div className="space-y-4">
      <SectionTitle title="Settings & Admin" subtitle="Company profile, employee accounts, Firebase cloud sync, recycle bin, audit trail, and backups." />

      <div className="flex flex-wrap gap-1.5">
        {([
          ['company', 'Company & Numbering'],
          ['users', 'Users & Access'],
          ['cloud', 'Firebase Cloud Sync'],
          ['recycle', `Recycle Bin (${recycle.length})`],
          ['audit', 'Audit Logs'],
          ['backup', 'Backup & SQL'],
        ] as const).map(([k, l]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${tab === k ? 'bg-[#2563EB] text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'}`}
          >
            {l}
          </button>
        ))}
      </div>

      {tab === 'company' && (
        <Card className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <Field label="Company Name"><input className={inputCls} value={form.company_name || ''} onChange={(e) => setForm({ ...form, company_name: e.target.value })} /></Field>
            <Field label="GSTIN"><input className={inputCls} value={form.company_gstin || ''} onChange={(e) => setForm({ ...form, company_gstin: e.target.value })} /></Field>
            <Field label="Phone"><input className={inputCls} value={form.company_phone || ''} onChange={(e) => setForm({ ...form, company_phone: e.target.value })} /></Field>
            <Field label="Email"><input className={inputCls} value={form.company_email || ''} onChange={(e) => setForm({ ...form, company_email: e.target.value })} /></Field>
            <Field label="Website"><input className={inputCls} value={form.company_website || ''} onChange={(e) => setForm({ ...form, company_website: e.target.value })} /></Field>
            <Field label="UPI ID"><input className={inputCls} value={form.upi_id || ''} onChange={(e) => setForm({ ...form, upi_id: e.target.value })} /></Field>
            <Field label="Address" className="sm:col-span-2 lg:col-span-3"><input className={inputCls} value={form.company_address || ''} onChange={(e) => setForm({ ...form, company_address: e.target.value })} /></Field>
            <Field label="Quotation Prefix"><input className={inputCls} value={form.quote_prefix || 'HE-Q'} onChange={(e) => setForm({ ...form, quote_prefix: e.target.value })} /></Field>
            <Field label="Invoice Prefix"><input className={inputCls} value={form.invoice_prefix || 'HE-INV'} onChange={(e) => setForm({ ...form, invoice_prefix: e.target.value })} /></Field>
            <Field label="Challan Prefix"><input className={inputCls} value={form.challan_prefix || 'HE-DC'} onChange={(e) => setForm({ ...form, challan_prefix: e.target.value })} /></Field>
          </div>
          <Field label="Default Terms & Conditions">
            <textarea rows={3} className={inputCls} value={form.default_terms || ''} onChange={(e) => setForm({ ...form, default_terms: e.target.value })} />
          </Field>
          <div className="flex justify-between items-center pt-2">
            <span className="text-[11px] text-slate-500">{branches.length} active branches configured</span>
            <Button variant="primary" onClick={() => void saveSettings()}><Save className="h-3.5 w-3.5" /> Save Settings</Button>
          </div>
        </Card>
      )}

      {tab === 'users' && (
        <div className="space-y-4">
          {isOwner && (
            <Card className="p-5 space-y-4">
              <div>
                <h3 className="font-display text-sm font-bold flex items-center gap-2 text-slate-900 dark:text-white">
                  <UserPlus className="h-4 w-4 text-[#2563EB]" />
                  Create Employee Login Account
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Public signup is disabled. Only accounts created here by the owner can sign in to Hussain Enterprise ERP (after verifying their email link).
                </p>
              </div>
              <form onSubmit={(e) => void handleCreateEmployee(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <Field label="Employee Name">
                  <input
                    required
                    className={inputCls}
                    placeholder="e.g. Rahul Das"
                    value={empName}
                    onChange={(e) => setEmpName(e.target.value)}
                  />
                </Field>
                <Field label="Email Address">
                  <input
                    required
                    type="email"
                    className={inputCls}
                    placeholder="employee@gmail.com"
                    value={empEmail}
                    onChange={(e) => setEmpEmail(e.target.value)}
                  />
                </Field>
                <Field label="Temporary Password (min 8 chars)">
                  <input
                    required
                    type="password"
                    minLength={8}
                    className={inputCls}
                    placeholder="Strong password"
                    value={empPassword}
                    onChange={(e) => setEmpPassword(e.target.value)}
                  />
                </Field>
                <div className="sm:col-span-3 flex justify-end">
                  <Button variant="primary" type="submit" disabled={creatingEmp}>
                    <UserPlus className="h-3.5 w-3.5" />
                    {creatingEmp ? 'Creating Account...' : 'Create Employee Account'}
                  </Button>
                </div>
              </form>
            </Card>
          )}

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Users className="h-4 w-4 text-[#2563EB]" />
                Authorized Accounts
              </h3>
              <Button variant="secondary" size="sm" onClick={() => void loadCloudUsers()} disabled={usersLoading}>
                <RefreshCw className={`h-3 w-3 ${usersLoading ? 'animate-spin' : ''}`} /> Refresh
              </Button>
            </div>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 text-left">Name</th>
                  <th className="px-4 py-2.5 text-left">Email</th>
                  <th className="px-4 py-2.5 text-left">Role</th>
                  {isOwner && <th className="px-4 py-2.5 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                <tr>
                  <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white">Primary Owner</td>
                  <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{OWNER_EMAIL}</td>
                  <td className="px-4 py-2.5 font-semibold text-[#2563EB]">Owner</td>
                  {isOwner && <td className="px-4 py-2.5 text-right text-slate-400">Protected</td>}
                </tr>
                {cloudUsers.map((u) => (
                  <tr key={u.uid}>
                    <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-white">{u.name}</td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{u.email}</td>
                    <td className="px-4 py-2.5 text-slate-500 capitalize">{u.role}</td>
                    {isOwner && (
                      <td className="px-4 py-2.5 text-right">
                        <Button variant="secondary" size="sm" onClick={() => void handleRevoke(u)}>
                          <Trash2 className="h-3 w-3 text-red-600" /> Remove Access
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
                {cloudUsers.length === 0 && !usersLoading && (
                  <tr>
                    <td colSpan={isOwner ? 4 : 3} className="px-4 py-6 text-center text-slate-400">
                      No additional employee accounts added yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {tab === 'cloud' && (
        <div className="space-y-4">
          <Card className="p-5 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <h3 className="font-display text-sm font-bold flex items-center gap-2 text-slate-900 dark:text-white">
                  <Cloud className="h-4 w-4 text-[#2563EB]" />
                  Firebase Firestore Cloud Persistence
                </h3>
                <p className="text-xs text-slate-500 max-w-xl">
                  All quotations, invoices, delivery challans, customers, inventory, accounts, solar projects, and settings persist automatically in Firebase Firestore across every update.
                </p>
              </div>
              {fb.fbUser && (
                <div className="text-right">
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">{fb.fbUser.displayName || 'Signed In User'}</p>
                  <p className="text-[11px] text-slate-500">{fb.fbUser.email}</p>
                </div>
              )}
            </div>

            {fb.lastError && (
              <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs text-red-700 dark:text-red-300 space-y-1">
                <p className="font-semibold">{fb.lastError}</p>
                {fb.quotaExceeded && (
                  <p>
                    You can review your Firestore usage or upgrade plan in the{' '}
                    <a
                      href={fb.quotaHelpUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="underline font-semibold"
                    >
                      Firebase Console
                    </a>
                    .
                  </p>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5">
                <p className="text-[11px] text-slate-500">Cloud Project</p>
                <p className="text-xs font-bold text-slate-900 dark:text-white mt-1 truncate">{fb.projectId}</p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5">
                <p className="text-[11px] text-slate-500">Local Records</p>
                <p className="text-xs font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                  {fb.localStatus?.total_records ?? 0} across {fb.localStatus?.table_count ?? 35} tables
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5">
                <p className="text-[11px] text-slate-500">Cloud Backup</p>
                <p className="text-xs font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                  {fb.cloudMeta ? `${fb.cloudMeta.totalRecords} records` : 'Not backed up yet'}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5">
                <p className="text-[11px] text-slate-500">Last Cloud Sync</p>
                <p className="text-xs font-bold text-slate-900 dark:text-white mt-1">
                  {formatSyncTimestamp(cloudUpdatedIso)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 dark:border-slate-800 pt-4">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={fb.autoSync}
                  onChange={(e) => fb.setAutoSync(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#2563EB]"
                />
                Auto-sync changes to Firebase after every save
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!fb.fbUser || fb.syncing}
                  onClick={() => void fb.refreshStatus()}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${fb.syncing ? 'animate-spin' : ''}`} /> Refresh
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!fb.fbUser || fb.syncing}
                  onClick={() => void fb.restoreNow()}
                >
                  <CloudDownload className="h-3.5 w-3.5" /> Restore from Cloud
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!fb.fbUser || fb.syncing}
                  onClick={() => void fb.syncNow(false)}
                >
                  <CloudUpload className="h-3.5 w-3.5" /> {fb.syncing ? (fb.progress || 'Syncing...') : 'Sync to Cloud Now'}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!fb.fbUser || fb.syncing}
                  onClick={() => void fb.syncNow(true)}
                >
                  Full Backup
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}

      {tab === 'recycle' && (
        <Card className="overflow-hidden">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500"><tr><th className="px-4 py-3 text-left">Type</th><th className="px-4 py-3 text-left">Reference</th><th className="px-4 py-3 text-left">Deleted On</th><th className="px-4 py-3 text-right">Action</th></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {recycle.length === 0 ? <tr><td colSpan={4} className="px-4 py-8 text-center text-slate-400">Recycle bin is empty.</td></tr> : recycle.map((r) => (
                <tr key={`${r.entity}-${r.id}`}><td className="px-4 py-2.5 font-medium">{r.label}</td><td className="px-4 py-2.5">{r.ref}</td><td className="px-4 py-2.5 tabular-nums text-slate-500">{formatDateIN(r.deleted_at)}</td><td className="px-4 py-2.5 text-right"><Button variant="secondary" size="sm" onClick={() => void restoreItem(r.entity, r.id)}><RotateCcw className="h-3 w-3" /> Restore</Button></td></tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {tab === 'audit' && (
        <Card className="overflow-hidden">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500"><tr><th className="px-4 py-3 text-left">Date</th><th className="px-4 py-3 text-left">User</th><th className="px-4 py-3 text-left">Module</th><th className="px-4 py-3 text-left">Summary</th></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {logs.map((l) => (<tr key={l.id}><td className="px-4 py-2 tabular-nums text-slate-500">{formatDateIN(l.created_at)}</td><td className="px-4 py-2 font-medium">{l.user_name}</td><td className="px-4 py-2 text-slate-500">{l.module}</td><td className="px-4 py-2">{l.summary}</td></tr>))}
            </tbody>
          </table>
        </Card>
      )}

      {tab === 'backup' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card className="p-5 space-y-3">
            <h3 className="font-display text-sm font-bold flex items-center gap-2"><Download className="h-4 w-4 text-[#2563EB]" /> JSON Database Backup</h3>
            <p className="text-xs text-slate-500">Download a complete snapshot of all ERP records including quotations, invoices, delivery challans, inventory, and accounting books.</p>
            <Button variant="primary" size="sm" onClick={() => void apiDownloadBlob('/api/backup/export', 'hussain_erp_backup.json')}>Download JSON Backup</Button>
          </Card>
          <Card className="p-5 space-y-3">
            <h3 className="font-display text-sm font-bold flex items-center gap-2"><Database className="h-4 w-4 text-[#2563EB]" /> MySQL 8.0+ Schema</h3>
            <p className="text-xs text-slate-500">Download the production MySQL 8.0+ SQL schema covering all 38 ERP tables including Delivery Challans.</p>
            <Button variant="secondary" size="sm" onClick={() => void apiDownloadBlob('/api/mysql-schema', 'hussain_erp_mysql8.sql')}>Download MySQL Schema</Button>
          </Card>
          <Card className="p-5 space-y-3 md:col-span-2 border-red-200 dark:border-red-900/60">
            <h3 className="font-display text-sm font-bold flex items-center gap-2 text-red-600 dark:text-red-400"><Trash2 className="h-4 w-4" /> Launch Reset (Zero Stock, Customers &amp; Suppliers)</h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Sets every product&apos;s stock to <strong>0</strong> and clears all existing customers, suppliers, quotations, invoices, challans, purchases, payments, and demo projects — then immediately syncs this clean state to Firebase Cloud so you can launch fresh. Product catalog, solar combos, branches, banks, users, and settings remain safe.
            </p>
            {isOwner ? (
              <Button
                variant="danger"
                size="sm"
                disabled={launchResetting || fb.syncing}
                onClick={() => {
                  setLaunchPassword('');
                  setLaunchError('');
                  setShowLaunchPassword(false);
                  setLaunchResetOpen(true);
                }}
              >
                <Lock className="h-3.5 w-3.5" /> {launchResetting ? 'Resetting & syncing...' : 'Reset Demo Data for Launch'}
              </Button>
            ) : (
              <p className="text-[11px] font-medium text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5" /> Only the Owner Admin ({OWNER_EMAIL}) can run Launch Reset with password verification.
              </p>
            )}
          </Card>
        </div>
      )}

      <Modal
        open={launchResetOpen}
        title="Confirm Launch Reset (Password Required)"
        onClose={() => {
          if (launchResetting) return;
          setLaunchResetOpen(false);
          setLaunchPassword('');
          setLaunchError('');
          setShowLaunchPassword(false);
        }}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (launchResetting) return;
            void (async () => {
              const trimmed = launchPassword.trim();
              if (!trimmed) {
                setLaunchError('Please enter your Admin password to continue.');
                return;
              }
              if (!fb.fbUser || !fb.fbUser.email || !isOwner) {
                setLaunchError(`Only the signed-in Owner Admin (${OWNER_EMAIL}) can perform Launch Reset.`);
                return;
              }
              setLaunchResetting(true);
              setLaunchError('');
              try {
                const credential = EmailAuthProvider.credential(fb.fbUser.email, launchPassword);
                await reauthenticateWithCredential(fb.fbUser, credential);
                await apiFetch('/api/admin/launch-reset', { method: 'POST' });
                await fb.syncNow(true);
                onBanksChanged();
                setLaunchResetOpen(false);
                setLaunchPassword('');
                setShowLaunchPassword(false);
                toast('success', 'Launch reset complete: stock is 0, customers & suppliers cleared, and synced to Firebase.');
              } catch (err) {
                const code = (err as { code?: string })?.code || '';
                if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
                  setLaunchError('Incorrect Admin password. Launch Reset was blocked.');
                } else if (code === 'auth/too-many-requests') {
                  setLaunchError('Too many wrong attempts. Please wait a minute and try again.');
                } else if (code === 'auth/network-request-failed') {
                  setLaunchError('Network error while verifying password. Please check your internet connection.');
                } else {
                  setLaunchError((err as Error).message || 'Verification failed. Launch Reset was blocked.');
                }
              } finally {
                setLaunchResetting(false);
              }
            })();
          }}
        >
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            This will set <strong>ALL stock to 0</strong> and permanently delete all current customers, suppliers, quotations, invoices, delivery challans, purchases, payments, and solar projects, then sync to Firebase. Product catalog, combos, branches, banks, and settings will be kept.
          </p>

          <Field label={`Admin Password (${fb.fbUser?.email || OWNER_EMAIL})`} required>
            <div className="relative">
              <input
                type={showLaunchPassword ? 'text' : 'password'}
                value={launchPassword}
                onChange={(e) => {
                  setLaunchPassword(e.target.value);
                  if (launchError) setLaunchError('');
                }}
                placeholder="Enter Admin password"
                autoComplete="current-password"
                autoFocus
                disabled={launchResetting}
                className={`${inputCls} pr-9`}
              />
              <button
                type="button"
                onClick={() => setShowLaunchPassword((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                aria-label={showLaunchPassword ? 'Hide password' : 'Show password'}
              >
                {showLaunchPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </Field>

          {launchError && (
            <p className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              {launchError}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button
              variant="secondary"
              disabled={launchResetting}
              onClick={() => {
                setLaunchResetOpen(false);
                setLaunchPassword('');
                setLaunchError('');
                setShowLaunchPassword(false);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" variant="danger" disabled={launchResetting || !launchPassword.trim()}>
              <Trash2 className="h-3.5 w-3.5" /> {launchResetting ? 'Verifying & Resetting...' : 'Verify & Reset for Launch'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
