import React, { useEffect, useState } from 'react';
import { CheckCircle2, EyeOff } from 'lucide-react';
import { formatDurationMs, formatRelativeTime, formatShortDateTime } from '../lib/format';

interface ReviewStateBannerProps {
  reviewedAt: string | null;
  reviewedByName?: string | null;
  reviewDueAt: string;
  resolveDueAt: string;
  slaPausedTotalMs?: number;
}

/**
 * Explicitly required by prd.md §6.5 & design.md §2.1:
 * Shows review status + review due countdown + expected resolution date even if unreviewed.
 */
export const ReviewStateBanner: React.FC<ReviewStateBannerProps> = ({
  reviewedAt,
  reviewedByName,
  reviewDueAt,
  resolveDueAt,
  slaPausedTotalMs = 0,
}) => {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (reviewedAt) return;
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [reviewedAt]);

  if (reviewedAt) {
    return (
      <div
        className="flex flex-wrap items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs text-blue-900 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200"
        title={`Reviewed on ${formatShortDateTime(reviewedAt)}`}
      >
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
        <span>
          Reviewed by <strong>{reviewedByName || 'Ward Officer'}</strong>{' '}
          {formatRelativeTime(reviewedAt)}
        </span>
      </div>
    );
  }

  const remainingMs = new Date(reviewDueAt).getTime() + slaPausedTotalMs - now;
  const overdue = remainingMs <= 0;

  return (
    <div
      className={`flex flex-wrap items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs ${
        overdue
          ? 'border-red-200 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200'
          : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
      }`}
      title={`Review due: ${formatShortDateTime(reviewDueAt)}`}
    >
      <EyeOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>
        Not yet reviewed —{' '}
        <strong>
          {overdue
            ? `review overdue by ${formatDurationMs(Math.abs(remainingMs))}`
            : `review due in ${formatDurationMs(remainingMs)}`}
        </strong>{' '}
        • Expected fix by <strong>{formatShortDateTime(resolveDueAt)}</strong>
      </span>
    </div>
  );
};
