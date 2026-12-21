import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, PauseCircle, TimerOff } from 'lucide-react';
import { SlaState } from '@civicpulse/types';
import { formatDurationMs, formatShortDateTime } from '../lib/format';

interface SlaTimerProps {
  slaState: SlaState;
  resolveDueAt: string;
  createdAt: string;
  slaPausedTotalMs?: number;
  actualResolveMs?: number | null;
  elapsedPercent?: number;
  isResolveOverdue?: boolean;
  estimatedResolveHours?: number;
  compact?: boolean;
}

export const SlaTimer: React.FC<SlaTimerProps> = ({
  slaState,
  resolveDueAt,
  createdAt,
  slaPausedTotalMs = 0,
  actualResolveMs,
  elapsedPercent = 0,
  isResolveOverdue = false,
  estimatedResolveHours,
  compact = false,
}) => {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (slaState === SlaState.DONE || slaState === SlaState.PAUSED) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [slaState]);

  const dueMs = new Date(resolveDueAt).getTime() + slaPausedTotalMs;
  const createdMs = new Date(createdAt).getTime();
  const targetMs = Math.max(1, new Date(resolveDueAt).getTime() - createdMs);
  const remainingMs = dueMs - now;

  const pct =
    slaState === SlaState.DONE || slaState === SlaState.PAUSED
      ? Math.min(100, Math.max(0, elapsedPercent))
      : Math.min(100, Math.max(0, Math.round(((now - createdMs - slaPausedTotalMs) / targetMs) * 100)));

  let label = '';
  let colorCls = 'text-sla-track bg-green-50 border-green-200 dark:bg-green-950/40 dark:border-green-800';
  let barCls = 'bg-sla-track';
  let Icon = Clock;

  if (slaState === SlaState.DONE) {
    const took = actualResolveMs !== null && actualResolveMs !== undefined ? formatDurationMs(actualResolveMs) : '—';
    const target = formatDurationMs(targetMs);
    label = isResolveOverdue ? `Resolved in ${took} (late vs ${target} SLA)` : `Resolved in ${took} (SLA ${target})`;
    colorCls = isResolveOverdue
      ? 'text-amber-800 bg-amber-50 border-amber-200 dark:bg-amber-950/40 dark:text-amber-200'
      : 'text-teal-800 bg-teal-50 border-teal-200 dark:bg-teal-950/40 dark:text-teal-200';
    barCls = isResolveOverdue ? 'bg-warning' : 'bg-sla-done';
    Icon = CheckCircle2;
  } else if (slaState === SlaState.PAUSED) {
    label = `SLA Paused · ${formatDurationMs(Math.max(0, remainingMs))} left`;
    colorCls = 'text-slate-700 bg-slate-100 border-slate-300 dark:bg-slate-800 dark:text-slate-200';
    barCls = 'bg-sla-paused';
    Icon = PauseCircle;
  } else if (remainingMs <= 0 || slaState === SlaState.BREACHED) {
    label = `Overdue by ${formatDurationMs(Math.abs(remainingMs))}`;
    colorCls = 'text-red-800 bg-red-50 border-red-200 dark:bg-red-950/40 dark:text-red-200';
    barCls = 'bg-sla-breached';
    Icon = TimerOff;
  } else if (pct >= 75 || slaState === SlaState.AT_RISK) {
    label = `Due in ${formatDurationMs(remainingMs)} (at risk)`;
    colorCls = 'text-amber-800 bg-amber-50 border-amber-200 dark:bg-amber-950/40 dark:text-amber-200';
    barCls = 'bg-sla-risk';
    Icon = AlertCircle;
  } else {
    label = `Due in ${formatDurationMs(remainingMs)}`;
    colorCls = 'text-green-800 bg-green-50 border-green-200 dark:bg-green-950/40 dark:text-green-200';
    barCls = 'bg-sla-track';
    Icon = Clock;
  }

  return (
    <div
      className={`rounded-lg border px-2.5 py-1.5 ${colorCls}`}
      title={`Resolution target: ${formatShortDateTime(resolveDueAt)}`}
    >
      <div className="flex items-center justify-between gap-2 text-xs font-semibold">
        <span className="inline-flex items-center gap-1.5">
          <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </span>
        {!compact && estimatedResolveHours !== undefined && slaState !== SlaState.DONE && (
          <span className="font-normal opacity-80">~{estimatedResolveHours}h typical</span>
        )}
      </div>
      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-black/10">
        <div className={`h-full transition-all duration-500 ${barCls}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
};
