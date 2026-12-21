import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Droplets,
  Flame,
  Info,
  Loader2,
  Trash2,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { Category, SeverityLabel, TicketStatus } from '@civicpulse/types';
import { useAuthStore } from '../stores/authStore';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'success';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className = '',
  children,
  ...props
}) => {
  const variants: Record<string, string> = {
    primary: 'bg-primary text-white hover:bg-primary-dark focus:ring-primary/40',
    secondary:
      'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-700',
    danger: 'bg-danger text-white hover:bg-red-700 focus:ring-danger/40',
    success: 'bg-success text-white hover:bg-green-700 focus:ring-success/40',
    ghost: 'bg-transparent text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800',
  };
  const sizes: Record<string, string> = {
    sm: 'px-3 py-1.5 text-xs',
    md: 'px-4 py-2 text-sm',
    lg: 'px-5 py-3 text-base min-h-[48px]',
  };
  return (
    <button
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 rounded-control font-medium transition duration-150 focus:outline-none focus:ring-2 disabled:opacity-50 disabled:cursor-not-allowed ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
};

export const SeverityBadge: React.FC<{ label: SeverityLabel; score?: number }> = ({
  label,
  score,
}) => {
  const map: Record<SeverityLabel, { cls: string; text: string }> = {
    [SeverityLabel.CRITICAL]: { cls: 'bg-red-100 text-red-800 border-red-200 dark:bg-red-900/40 dark:text-red-200', text: 'Critical' },
    [SeverityLabel.HIGH]: { cls: 'bg-orange-100 text-orange-800 border-orange-200 dark:bg-orange-900/40 dark:text-orange-200', text: 'High' },
    [SeverityLabel.MEDIUM]: { cls: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-900/40 dark:text-amber-200', text: 'Medium' },
    [SeverityLabel.LOW]: { cls: 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-900/40 dark:text-blue-200', text: 'Low' },
  };
  const style = map[label] ?? map[SeverityLabel.MEDIUM];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${style.cls}`}>
      {label === SeverityLabel.CRITICAL && <Flame className="h-3 w-3" aria-hidden="true" />}
      {style.text}
      {score !== undefined ? ` · ${score}` : ''}
    </span>
  );
};

export const StatusBadge: React.FC<{ status: TicketStatus }> = ({ status }) => {
  const colors: Record<TicketStatus, string> = {
    [TicketStatus.SUBMITTED]: 'bg-slate-100 text-slate-700',
    [TicketStatus.AUTO_TRIAGED]: 'bg-sky-100 text-sky-800',
    [TicketStatus.UNDER_REVIEW]: 'bg-indigo-100 text-indigo-800',
    [TicketStatus.VERIFIED]: 'bg-blue-100 text-blue-800',
    [TicketStatus.ASSIGNED]: 'bg-violet-100 text-violet-800',
    [TicketStatus.IN_PROGRESS]: 'bg-amber-100 text-amber-800',
    [TicketStatus.ON_HOLD]: 'bg-slate-200 text-slate-800',
    [TicketStatus.RESOLVED_PENDING_VERIFICATION]: 'bg-teal-100 text-teal-800',
    [TicketStatus.CLOSED]: 'bg-green-100 text-green-800',
    [TicketStatus.REOPENED]: 'bg-red-100 text-red-800',
    [TicketStatus.MERGED]: 'bg-slate-100 text-slate-500',
    [TicketStatus.REJECTED]: 'bg-rose-100 text-rose-800',
  };
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${colors[status] || 'bg-slate-100 text-slate-700'}`}>
      {status.replace(/_/g, ' ')}
    </span>
  );
};

export const CategoryChip: React.FC<{ category: Category }> = ({ category }) => {
  const meta: Record<Category, { label: string; cls: string; icon: React.ReactNode }> = {
    [Category.ROADS_PWD]: {
      label: 'Roads / PWD',
      cls: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-900/30 dark:text-purple-200',
      icon: <Wrench className="h-3 w-3" aria-hidden="true" />,
    },
    [Category.SANITATION]: {
      label: 'Sanitation',
      cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-200',
      icon: <Trash2 className="h-3 w-3" aria-hidden="true" />,
    },
    [Category.ELECTRICAL]: {
      label: 'Electrical',
      cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-200',
      icon: <Zap className="h-3 w-3" aria-hidden="true" />,
    },
    [Category.WATER_SUPPLY]: {
      label: 'Water Supply',
      cls: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-900/30 dark:text-sky-200',
      icon: <Droplets className="h-3 w-3" aria-hidden="true" />,
    },
  };
  const m = meta[category];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${m.cls}`}>
      {m.icon}
      {m.label}
    </span>
  );
};

export const StatCard: React.FC<{
  label: string;
  value: string | number;
  hint?: string;
  accent?: 'blue' | 'green' | 'amber' | 'red' | 'slate';
  icon?: React.ReactNode;
}> = ({ label, value, hint, accent = 'blue', icon }) => {
  const border: Record<string, string> = {
    blue: 'border-l-primary',
    green: 'border-l-success',
    amber: 'border-l-warning',
    red: 'border-l-danger',
    slate: 'border-l-slate-400',
  };
  return (
    <div className={`rounded-card border border-slate-200 dark:border-slate-700 border-l-4 ${border[accent]} bg-white dark:bg-slate-800 p-4 shadow-card`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {label}
          </p>
          <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{value}</p>
          {hint && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
        </div>
        {icon && <div className="rounded-lg bg-slate-100 dark:bg-slate-700 p-2 text-slate-600 dark:text-slate-200">{icon}</div>}
      </div>
    </div>
  );
};

export const ChartCard: React.FC<{ title: string; subtitle?: string; children: React.ReactNode; className?: string }> = ({
  title,
  subtitle,
  children,
  className = '',
}) => (
  <div className={`rounded-card border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 shadow-card ${className}`}>
    <div className="mb-3">
      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{title}</h3>
      {subtitle && <p className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>}
    </div>
    {children}
  </div>
);

export const EmptyState: React.FC<{ title: string; description?: string; action?: React.ReactNode }> = ({
  title,
  description,
  action,
}) => (
  <div className="flex flex-col items-center justify-center rounded-card border border-dashed border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800/50 p-10 text-center">
    <Info className="h-8 w-8 text-slate-400" aria-hidden="true" />
    <h3 className="mt-3 text-sm font-semibold text-slate-800 dark:text-slate-100">{title}</h3>
    {description && <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">{description}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const Skeleton: React.FC<{ className?: string }> = ({ className = 'h-20 w-full' }) => (
  <div className={`animate-pulse rounded-card bg-slate-200 dark:bg-slate-700 ${className}`} />
);

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useAuthStore();
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-4 right-4 z-[9999] flex flex-col gap-2 max-w-sm">
      {toasts.map((t) => {
        const cls =
          t.type === 'success'
            ? 'bg-green-900 text-white'
            : t.type === 'error'
              ? 'bg-red-900 text-white'
              : t.type === 'warning'
                ? 'bg-amber-800 text-white'
                : 'bg-slate-900 text-white';
        return (
          <div key={t.id} className={`flex items-center gap-2 rounded-control px-4 py-3 text-sm shadow-lg ${cls}`} role="status">
            {t.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : t.type === 'error' || t.type === 'warning' ? (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            ) : (
              <Info className="h-4 w-4 shrink-0" />
            )}
            <span className="flex-1">{t.message}</span>
            <button onClick={() => dismissToast(t.id)} aria-label="Dismiss notification" className="opacity-75 hover:opacity-100">
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
