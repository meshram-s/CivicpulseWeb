import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { AuditLogDTO, TicketDTO } from '../types/ticket';
import { CategoryChip, SeverityBadge, Skeleton, StatusBadge } from '../components/ui';
import { ReviewStateBanner } from '../components/ReviewStateBanner';
import { SlaTimer } from '../components/SlaTimer';
import { Timeline } from '../components/Timeline';
import { BeforeAfterSlider } from '../components/BeforeAfterSlider';

interface TicketDetailModalProps {
  ticketId: string | null;
  onClose: () => void;
  footerActions?: (ticket: TicketDTO) => React.ReactNode;
}

export const TicketDetailModal: React.FC<TicketDetailModalProps> = ({
  ticketId,
  onClose,
  footerActions,
}) => {
  const { data: ticket, isLoading } = useQuery({
    queryKey: ['ticket', ticketId],
    queryFn: async () => (await apiFetch<TicketDTO>(`/tickets/${ticketId}`)).data,
    enabled: Boolean(ticketId),
  });

  const { data: timeline } = useQuery({
    queryKey: ['timeline', ticketId],
    queryFn: async () => (await apiFetch<AuditLogDTO[]>(`/tickets/${ticketId}/timeline`)).data,
    enabled: Boolean(ticketId),
  });

  if (!ticketId) return null;

  const beforeImg = ticket?.media?.find((m) => m.kind === 'BEFORE')?.url;
  const afterImg = ticket?.media?.find((m) => m.kind === 'AFTER')?.url;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-end bg-black/50" onClick={onClose}>
      <div
        className="h-full w-full max-w-2xl overflow-y-auto bg-white p-5 shadow-2xl dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-700">
          <span className="font-mono text-sm font-bold text-primary">
            {ticket?.ticketNo || 'Loading...'}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close ticket detail"
            className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {isLoading && <div className="mt-4 space-y-3"><Skeleton className="h-28" /><Skeleton className="h-48" /></div>}

        {ticket && (
          <div className="mt-4 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <CategoryChip category={ticket.category} />
              <SeverityBadge label={ticket.severityLabel} score={ticket.severityScore} />
              <StatusBadge status={ticket.status} />
            </div>
            <div>
              <h2 className="text-lg font-bold">{ticket.title}</h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{ticket.description}</p>
              <p className="mt-1 text-xs text-slate-500">
                {ticket.address} · Reports: <strong>{ticket.reportCount}</strong>
                {ticket.ward ? ` · ${ticket.ward.name}` : ''}
              </p>
              {ticket.nearestSensitiveName && (
                <p className="mt-1 text-xs font-medium text-orange-700">
                  Proximity alert: {ticket.nearestSensitiveName} ({ticket.nearestSensitiveDistM} m)
                </p>
              )}
              {ticket.isSuspectedLeak && (
                <p className="mt-1 text-xs font-semibold text-red-700">
                  Hybrid Water Rule: Flagged as SUSPECTED_LEAK
                </p>
              )}
            </div>

            <ReviewStateBanner
              reviewedAt={ticket.reviewedAt}
              reviewedByName={ticket.reviewedBy?.name}
              reviewDueAt={ticket.reviewDueAt}
              resolveDueAt={ticket.resolveDueAt}
              slaPausedTotalMs={ticket.slaPausedTotalMs}
            />
            <SlaTimer
              slaState={ticket.slaState}
              resolveDueAt={ticket.resolveDueAt}
              createdAt={ticket.createdAt}
              slaPausedTotalMs={ticket.slaPausedTotalMs}
              actualResolveMs={ticket.actualResolveMs}
              elapsedPercent={ticket.elapsedPercent}
              isResolveOverdue={ticket.isResolveOverdue}
              estimatedResolveHours={ticket.estimatedResolveHours}
            />

            {footerActions && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800">
                {footerActions(ticket)}
              </div>
            )}

            {beforeImg && afterImg && <BeforeAfterSlider beforeUrl={beforeImg} afterUrl={afterImg} />}

            <div>
              <h3 className="mb-3 text-sm font-semibold">Audit Timeline</h3>
              <Timeline events={timeline || []} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
