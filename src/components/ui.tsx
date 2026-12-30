import React from 'react';
import { X, CheckCircle2, AlertCircle, Info } from 'lucide-react';
import type { ToastItem } from '../types';

export const Button: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
    size?: 'sm' | 'md';
  }
> = ({ variant = 'secondary', size = 'md', className = '', type = 'button', ...props }) => {
  const base =
    'inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed';
  const sizes = {
    sm: 'px-2.5 py-1.5 text-xs',
    md: 'px-3.5 py-2 text-xs',
  };
  const variants = {
    primary: 'bg-[#2563EB] text-white hover:bg-[#1D4ED8] shadow-xs',
    secondary:
      'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800',
    danger: 'bg-red-600 text-white hover:bg-red-700',
    ghost: 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800',
  };
  return <button type={type} className={`${base} ${sizes[size]} ${variants[variant]} ${className}`} {...props} />;
};

export const Card: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = '' }) => (
  <div className={`rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 ${className}`}>
    {children}
  </div>
);

export const SectionTitle: React.FC<{ title: string; subtitle?: string; right?: React.ReactNode }> = ({
  title,
  subtitle,
  right,
}) => (
  <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
    <div>
      <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white tracking-tight">{title}</h2>
      {subtitle && <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>}
    </div>
    {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
  </div>
);

export const Field: React.FC<{ label: string; required?: boolean; children: React.ReactNode; className?: string }> = ({
  label,
  required,
  children,
  className = '',
}) => (
  <label className={`block space-y-1 ${className}`}>
    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
      {label}
      {required && <span className="text-red-500 ml-0.5">*</span>}
    </span>
    {children}
  </label>
);

export const inputCls =
  'w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]';

export const StatusText: React.FC<{ status: string }> = ({ status }) => {
  const s = (status || '').toLowerCase();
  let cls = 'text-slate-600 dark:text-slate-300';
  if (['paid', 'approved', 'completed', 'disbursed', 'converted', 'received', 'present', 'done', 'delivered', 'active'].includes(s)) {
    cls = 'text-emerald-700 dark:text-emerald-400';
  } else if (['draft', 'pending', 'ordered', 'partial', 'in progress', 'site survey', 'submitted', 'dispatched', 'lead', 'confirmed'].includes(s)) {
    cls = 'text-amber-700 dark:text-amber-400';
  } else if (['unpaid', 'overdue', 'rejected', 'cancelled', 'absent', 'expired'].includes(s)) {
    cls = 'text-red-600 dark:text-red-400';
  } else if (['sent', 'scheduled'].includes(s)) {
    cls = 'text-[#2563EB] dark:text-blue-400';
  }
  return <span className={`text-[11px] font-semibold whitespace-nowrap ${cls}`}>{status || '—'}</span>;
};

export const SlideOver: React.FC<{
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  wide?: boolean;
  children: React.ReactNode;
}> = ({ open, title, subtitle, onClose, wide, children }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end no-print">
      <div className="fixed inset-0 bg-slate-950/45 backdrop-blur-[1px]" onClick={onClose} />
      <div
        className={`relative z-10 flex h-full w-full flex-col bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl ${
          wide ? 'max-w-3xl' : 'max-w-xl'
        }`}
      >
        <div className="flex items-start justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-4">
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
            {subtitle && <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close panel"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>
  );
};

export const Modal: React.FC<{
  open: boolean;
  title: string;
  onClose: () => void;
  wide?: boolean;
  children: React.ReactNode;
}> = ({ open, title, onClose, wide, children }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 no-print">
      <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]" onClick={onClose} />
      <div
        className={`relative z-10 flex max-h-[90vh] w-full flex-col rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl ${
          wide ? 'max-w-3xl' : 'max-w-lg'
        }`}
      >
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>
  );
};

export const EmptyState: React.FC<{ title: string; subtitle: string; action?: React.ReactNode }> = ({
  title,
  subtitle,
  action,
}) => (
  <div className="flex flex-col items-center justify-center py-12 text-center">
    <p className="font-display text-sm font-semibold text-slate-700 dark:text-slate-200">{title}</p>
    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm">{subtitle}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const ToastContainer: React.FC<{ toasts: ToastItem[]; onDismiss: (id: string) => void }> = ({
  toasts,
  onDismiss,
}) => (
  <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 no-print">
    {toasts.map((t) => (
      <div
        key={t.id}
        className={`flex items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs font-medium shadow-lg bg-white dark:bg-slate-900 ${
          t.type === 'success'
            ? 'border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
            : t.type === 'error'
            ? 'border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
            : 'border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200'
        }`}
      >
        {t.type === 'success' ? (
          <CheckCircle2 className="h-4 w-4 shrink-0" />
        ) : t.type === 'error' ? (
          <AlertCircle className="h-4 w-4 shrink-0" />
        ) : (
          <Info className="h-4 w-4 shrink-0" />
        )}
        <span>{t.message}</span>
        <button type="button" onClick={() => onDismiss(t.id)} className="ml-2 opacity-60 hover:opacity-100">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    ))}
  </div>
);

export const ConfirmModal: React.FC<{
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({ open, title, message, confirmLabel = 'Delete', onConfirm, onCancel }) => (
  <Modal open={open} title={title} onClose={onCancel}>
    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{message}</p>
    <div className="mt-5 flex justify-end gap-2">
      <Button variant="secondary" onClick={onCancel}>Cancel</Button>
      <Button variant="danger" onClick={onConfirm}>{confirmLabel}</Button>
    </div>
  </Modal>
);
