import React, { useState } from 'react';
import { Cloud, Eye, EyeOff, KeyRound, LogOut, Mail, RefreshCw, ShieldCheck } from 'lucide-react';

interface AuthScreenProps {
  loading: boolean;
  loadingMessage?: string;
  error: string;
  infoMessage?: string;
  signedInEmail?: string | null;
  needsEmailVerification?: boolean;
  quotaExceeded?: boolean;
  quotaHelpUrl?: string;
  onSignInGoogle: () => void;
  onSignInEmail: (email: string, password: string) => Promise<void>;
  onSignUpEmail: (name: string, email: string, password: string) => Promise<void>;
  onResetPassword: (email: string) => Promise<void>;
  onResendVerification: () => Promise<void>;
  onCheckVerification: () => Promise<void>;
  onSignOut: () => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  loading,
  loadingMessage,
  error,
  infoMessage,
  signedInEmail,
  needsEmailVerification,
  quotaExceeded,
  quotaHelpUrl,
  onSignInGoogle,
  onSignInEmail,
  onSignUpEmail,
  onResetPassword,
  onResendVerification,
  onCheckVerification,
  onSignOut,
}) => {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setSubmitting(true);
    try {
      if (mode === 'signup') {
        await onSignUpEmail(name.trim(), email.trim(), password);
      } else {
        await onSignInEmail(email.trim(), password);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgot = async () => {
    setSubmitting(true);
    try {
      await onResetPassword(email.trim());
    } finally {
      setSubmitting(false);
    }
  };

  const busy = loading || submitting;

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#0B1120] p-4 sm:p-6">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
        {/* Top Accent Header */}
        <div className="bg-[#0F172A] px-6 py-6 text-center">
          <img
            src="/assets/he-logo.jpg"
            alt="Hussain Enterprise"
            className="mx-auto h-14 w-14 rounded-xl bg-white object-contain p-1.5 shadow-md"
          />
          <h1 className="mt-3 font-display text-xl font-bold text-white tracking-tight">
            Hussain Enterprise
          </h1>
          <p className="mt-0.5 text-xs text-slate-300">
            Solar Business ERP · Jalukbari, Assam
          </p>
        </div>

        {/* Sign-in Body */}
        <div className="p-6 space-y-4">
          {error && (
            <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300 space-y-1">
              <p className="font-semibold break-words">{error}</p>
              {quotaExceeded && quotaHelpUrl && (
                <p>
                  Review quota in the{' '}
                  <a href={quotaHelpUrl} target="_blank" rel="noreferrer" className="underline font-semibold">
                    Firebase Console
                  </a>
                  .
                </p>
              )}
            </div>
          )}

          {infoMessage && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 p-3 text-xs text-emerald-800 dark:text-emerald-200">
              <p className="font-medium break-words">{infoMessage}</p>
            </div>
          )}

          {loading ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 px-4 py-6 text-center space-y-2.5">
              <div className="mx-auto h-6 w-6 rounded-full border-2 border-[#2563EB] border-t-transparent animate-spin" />
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {loadingMessage || 'Connecting to Firebase Cloud...'}
              </p>
            </div>
          ) : needsEmailVerification && signedInEmail ? (
            <div className="space-y-4 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 dark:bg-blue-950/50 text-[#2563EB]">
                <Mail className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Verify Your Email
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  We sent a verification link to <strong className="text-slate-700 dark:text-slate-200">{signedInEmail}</strong>. Open the link, then tap Continue below.
                </p>
              </div>
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onCheckVerification()}
                  className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
                >
                  <RefreshCw className="h-4 w-4" />
                  I&apos;ve Verified — Continue
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onResendVerification()}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60"
                >
                  Resend Verification Email
                </button>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="w-full flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-medium text-slate-500 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Switch Account
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Mode Switch */}
              <div className="grid grid-cols-2 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
                <button
                  type="button"
                  onClick={() => setMode('login')}
                  className={`rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                    mode === 'login'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => setMode('signup')}
                  className={`rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                    mode === 'signup'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                  }`}
                >
                  Create Account
                </button>
              </div>

              {/* Email / Password Form */}
              <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
                {mode === 'signup' && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Full Name
                    </label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Your name"
                      autoComplete="name"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-white focus:border-[#2563EB] focus:outline-none"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Email Address (Username)
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    autoComplete="email"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-white focus:border-[#2563EB] focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      Password
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleForgot()}
                        className="text-[11px] font-medium text-[#2563EB] hover:underline"
                      >
                        Set / Reset Password
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showPass ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter password"
                      autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 pr-10 py-2.5 text-sm text-slate-900 dark:text-white focus:border-[#2563EB] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      aria-label={showPass ? 'Hide password' : 'Show password'}
                    >
                      {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1D4ED8] transition-colors shadow-sm disabled:opacity-60"
                >
                  <KeyRound className="h-4 w-4" />
                  {submitting
                    ? 'Please wait...'
                    : mode === 'signup'
                      ? 'Create Account'
                      : 'Sign In with Password'}
                </button>
              </form>

              {/* Divider */}
              <div className="relative flex items-center py-0.5">
                <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                <span className="mx-3 text-[11px] font-medium uppercase text-slate-400">or</span>
                <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
              </div>

              {/* Google Sign-In */}
              <button
                type="button"
                disabled={busy}
                onClick={onSignInGoogle}
                className="w-full flex items-center justify-center gap-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-800 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors disabled:opacity-60"
              >
                <Cloud className="h-4 w-4 text-[#2563EB]" />
                Sign in with Google
              </button>

              {signedInEmail && (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="w-full flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-medium text-slate-500 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out ({signedInEmail})
                </button>
              )}
            </>
          )}

          <div className="flex items-start gap-2 rounded-lg bg-slate-50 dark:bg-slate-800/40 px-3 py-2 text-[11px] text-slate-500 dark:text-slate-400">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
            <span>
              All quotations, invoices, delivery challans, inventory, accounts, and projects persist automatically in Firebase Firestore across every update.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
