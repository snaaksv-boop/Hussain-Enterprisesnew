import React, { useState } from 'react';
import { Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import type { AuthUser } from '../types';
import { apiFetch, setAuthToken } from '../lib/api';
import { Button, Field, inputCls } from './ui';

interface AuthScreenProps {
  status: {
    setup_required: boolean;
    env_passcode_active: boolean;
    company_name: string;
    company_gstin: string;
    suggested_admin_name: string;
    suggested_admin_email: string;
    branches: Array<{ id: number; name: string; city: string; code: string }>;
  };
  onAuthenticated: (user: AuthUser) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ status, onAuthenticated }) => {
  const isSetup = status.setup_required;
  const [name, setName] = useState(status.suggested_admin_name || 'Admin User');
  const [email, setEmail] = useState(status.suggested_admin_email || 'admin@hussainenterprise.cloud');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (isSetup && password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (isSetup && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const endpoint = isSetup ? '/api/auth/setup' : '/api/auth/login';
      const body = isSetup ? { name: name.trim(), email: email.trim(), password } : { email: email.trim(), password };
      const res = await apiFetch<{ token: string; user: AuthUser }>(endpoint, { method: 'POST', body });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError((err as Error).message || 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1120] flex flex-col lg:flex-row">
      {/* Left Brand Panel */}
      <div className="hidden lg:flex lg:w-[46%] bg-[#0F172A] text-white p-12 flex-col justify-between relative overflow-hidden">
        <div
          className="absolute inset-0 opacity-20 pointer-events-none"
          style={{
            backgroundImage: 'radial-gradient(circle at 20% 20%, #2563EB 0%, transparent 45%), radial-gradient(circle at 80% 80%, #1D4ED8 0%, transparent 40%)',
          }}
        />
        <div className="relative z-10 flex items-center gap-3">
          <img src="/assets/he-logo.jpg" alt={status.company_name} className="h-12 w-auto rounded-lg bg-white p-1 object-contain" />
          <div>
            <p className="font-display text-lg font-bold tracking-tight">{status.company_name}</p>
            <p className="text-[11px] text-slate-400">GSTIN: {status.company_gstin}</p>
          </div>
        </div>

        <div className="relative z-10 space-y-4 max-w-md">
          <h1 className="font-display text-3xl font-bold leading-tight tracking-tight">
            Solar Distribution &amp; Business ERP
          </h1>
          <p className="text-sm text-slate-300 leading-relaxed">
            Manage Quotations, Editable Combos, Tax Invoices, Delivery Challans, Multi-branch Inventory, Accounts, Solar Projects, PM Surya Ghar Subsidy tracking, and HR in one connected workspace.
          </p>
          <div className="grid grid-cols-2 gap-3 pt-2">
            {status.branches.map((b) => (
              <div key={b.id} className="rounded-lg border border-white/10 bg-white/5 p-3">
                <p className="text-xs font-semibold text-white">{b.name}</p>
                <p className="text-[11px] text-slate-400">{b.city} · {b.code}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-10 text-[11px] text-slate-400 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-blue-400" />
          <span>Role-based access, branch isolation &amp; encrypted password hashing</span>
        </div>
      </div>

      {/* Right Form Panel */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md space-y-6">
          <div className="flex items-center gap-3 lg:hidden">
            <img src="/assets/he-logo.jpg" alt={status.company_name} className="h-10 w-auto rounded-lg bg-white border border-slate-200 p-1 object-contain" />
            <div>
              <p className="font-display text-base font-bold text-slate-900 dark:text-white">{status.company_name}</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Business ERP System</p>
            </div>
          </div>

          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-7 shadow-sm">
            <div className="mb-5">
              <div className="flex items-center gap-2 text-[#2563EB] mb-1.5">
                <Lock className="h-4 w-4" />
                <span className="text-[11px] font-semibold uppercase tracking-wider">
                  {isSetup ? 'First-Time Admin Setup' : 'Secure Sign In'}
                </span>
              </div>
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                {isSetup ? 'Create Administrator Password' : 'Sign in to ERP Workspace'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {isSetup
                  ? 'Set up the Super Admin credentials for Hussain Enterprise ERP. No default passwords are stored.'
                  : 'Enter your work email and password to access your branch workspace.'}
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {isSetup && (
                <Field label="Full Name" required>
                  <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} required />
                </Field>
              )}

              <Field label="Email Address" required>
                <input
                  type="email"
                  className={inputCls}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@hussainenterprise.cloud"
                  required
                />
              </Field>

              <Field label={isSetup ? 'Create Password (min. 8 characters)' : 'Password'} required>
                <div className="relative">
                  <input
                    type={showPwd ? 'text' : 'password'}
                    className={`${inputCls} pr-9`}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={isSetup ? 'Minimum 8 characters' : 'Enter password'}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    tabIndex={-1}
                  >
                    {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </Field>

              {isSetup && (
                <Field label="Confirm Password" required>
                  <input
                    type={showPwd ? 'text' : 'password'}
                    className={inputCls}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    required
                  />
                </Field>
              )}

              {error && (
                <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                  {error}
                </div>
              )}

              <Button type="submit" variant="primary" className="w-full py-2.5" disabled={loading}>
                {loading ? 'Please wait...' : isSetup ? 'Complete Setup & Enter ERP' : 'Sign In'}
              </Button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
