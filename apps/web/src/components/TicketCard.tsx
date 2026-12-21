import React from 'react';
import { Bot, Droplets, MapPin, ShieldAlert, Users } from 'lucide-react';
import { TicketDTO } from '../types/ticket';
import { CategoryChip, SeverityBadge, StatusBadge } from './ui';
import { SlaTimer } from './SlaTimer';
import { ReviewStateBanner } from './ReviewStateBanner';

interface TicketCardProps {
  ticket: TicketDTO;
  onClick?: () => void;
  actions?: React.ReactNode;
}

export const TicketCard: React.FC<TicketCardProps> = ({ ticket, onClick, actions }) => {
  return (
    <article
      className={`rounded-card border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 shadow-card transition hover:border-primary/50 ${
        onClick ? 'cursor-pointer' : ''
      }`}
      onClick={onClick}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-xs font-semibold text-primary">{ticket.ticketNo}</span>
            <CategoryChip category={ticket.category} />
            <SeverityBadge label={ticket.severityLabel} score={ticket.severityScore} />
            <StatusBadge status={ticket.status} />
            {ticket.source === 'AI' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">
                <Bot className="h-3 w-3" /> AI
              </span>
            )}
            {ticket.isSuspectedLeak && (
              <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-semibold text-white">
                <Droplets className="h-3 w-3" /> Suspected Leak
              </span>
            )}
            {ticket.escalationLevel > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-800">
                <ShieldAlert className="h-3 w-3" /> L{ticket.escalationLevel}
              </span>
            )}
          </div>
          <h3 className="mt-2 text-sm font-semibold text-slate-900 dark:text-white line-clamp-1">
            {ticket.title}
          </h3>
          <p className="mt-1 flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
            <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{ticket.address}</span>
            {ticket.ward && <span className="shrink-0 font-medium">· {ticket.ward.code}</span>}
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200">
          <Users className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{ticket.reportCount}</span>
        </div>
      </div>

      {ticket.nearestSensitiveName && ticket.nearestSensitiveDistM !== null && ticket.nearestSensitiveDistM !== undefined && ticket.nearestSensitiveDistM <= 500 && (
        <p className="mt-2 text-xs text-orange-700 dark:text-orange-300">
          Near {ticket.nearestSensitiveName} ({ticket.nearestSensitiveDistM} m)
        </p>
      )}

      <div className="mt-3 space-y-2">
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
      </div>

      {actions && (
        <div
          className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 dark:border-slate-700 pt-3"
          onClick={(e) => e.stopPropagation()}
        >
          {actions}
        </div>
      )}
    </article>
  );
};
