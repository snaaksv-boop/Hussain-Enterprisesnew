import React from 'react';
import { Cloud, LogOut, ShieldCheck } from 'lucide-react';

interface AuthScreenProps {
  loading: boolean;
  loadingMessage?: string;
  error: string;
  signedInEmail?: string | null;
  quotaExceeded?: boolean;
  quotaHelpUrl?: string;
  onSignInGoogle: () => void;
  onSignOut: () => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  loading,
  loadingMessage,
  error,
  signedInEmail,
  quotaExceeded,
  quotaHelpUrl,
  onSignInGoogle,
  onSignOut,
}) => {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#0B1120] p-4 sm:p-6">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
        {/* Top Accent Header */}
        <div className="bg-[#0F172A] px-6 py-7 text-center">
          <img
            src="/assets/he-logo.jpg"
            alt="Hussain Enterprise"
            className="mx-auto h-16 w-16 rounded-xl bg-white object-contain p-1.5 shadow-md"
          />
          <h1 className="mt-4 font-display text-xl font-bold text-white tracking-tight">
            Hussain Enterprise
          </h1>
          <p className="mt-1 text-xs text-slate-300">
            Solar Business ERP · Jalukbari, Assam
          </p>
        </div>

        {/* Sign-in Body */}
        <div className="p-6 sm:p-7 space-y-5">
          <div className="text-center space-y-1">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Cloud ERP Sign In
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Sign in with your authorized Google account to access your live business data synced with Firebase Firestore.
            </p>
          </div>

          {error && (
            <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3.5 text-xs text-red-700 dark:text-red-300 space-y-1.5">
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
              {signedInEmail && (
                <p className="text-[11px] opacity-80">Signed in as: {signedInEmail}</p>
              )}
            </div>
          )}

          {loading ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 px-4 py-5 text-center space-y-2.5">
              <div className="mx-auto h-6 w-6 rounded-full border-2 border-[#2563EB] border-t-transparent animate-spin" />
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {loadingMessage || 'Connecting to Firebase Cloud...'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <button
                type="button"
                onClick={onSignInGoogle}
                className="w-full flex items-center justify-center gap-2.5 rounded-xl bg-[#2563EB] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1D4ED8] transition-colors shadow-sm"
              >
                <Cloud className="h-4 w-4" />
                Sign in with Google
              </button>

              {signedInEmail && (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="w-full flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Switch Google Account
                </button>
              )}
            </div>
          )}

          <div className="flex items-start gap-2 rounded-lg bg-slate-50 dark:bg-slate-800/40 px-3 py-2.5 text-[11px] text-slate-500 dark:text-slate-400">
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
