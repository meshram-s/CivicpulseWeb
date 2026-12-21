import React from 'react';
import { CircleDot } from 'lucide-react';
import { AuditLogDTO } from '../types/ticket';
import { formatRelativeTime, formatShortDateTime } from '../lib/format';

export const Timeline: React.FC<{ events: AuditLogDTO[] }> = ({ events }) => {
  if (events.length === 0) {
    return <p className="text-xs text-slate-500">No timeline events recorded yet.</p>;
  }

  return (
    <ol className="relative space-y-4 border-l-2 border-slate-200 dark:border-slate-700 pl-5">
      {events.map((ev) => (
        <li key={ev.id} className="relative">
          <span className="absolute -left-[27px] top-1 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-white">
            <CircleDot className="h-3 w-3" aria-hidden="true" />
          </span>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-xs font-semibold text-slate-900 dark:text-white">
              {ev.action.replace(/_/g, ' ')}
            </p>
            <span
              className="text-[11px] text-slate-500"
              title={formatShortDateTime(ev.createdAt)}
            >
              {formatRelativeTime(ev.createdAt)}
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            {ev.actor ? `${ev.actor.name} (${ev.actor.role.replace(/_/g, ' ')})` : 'System'}
            {ev.fromStatus && ev.toStatus && ev.fromStatus !== ev.toStatus
              ? ` · ${ev.fromStatus.replace(/_/g, ' ')} → ${ev.toStatus.replace(/_/g, ' ')}`
              : ''}
          </p>
          {typeof ev.meta?.reason === 'string' && ev.meta.reason && (
            <p className="mt-1 rounded bg-slate-50 dark:bg-slate-800 px-2 py-1 text-[11px] text-slate-600 dark:text-slate-300">
              {ev.meta.reason}
            </p>
          )}
        </li>
      ))}
    </ol>
  );
};
