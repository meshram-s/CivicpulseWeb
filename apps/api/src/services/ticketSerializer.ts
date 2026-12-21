import { Role, SlaComputation } from '@civicpulse/types';
import { computeSla } from './sla';
import { shouldMaskCitizenPii } from '../middleware/scope';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function serializeTicket(ticket: any, viewerRole: Role): any {
  const sla: SlaComputation = computeSla({
    status: ticket.status,
    createdAt: new Date(ticket.createdAt),
    reviewedAt: ticket.reviewedAt ? new Date(ticket.reviewedAt) : null,
    reviewDueAt: new Date(ticket.reviewDueAt),
    resolveDueAt: new Date(ticket.resolveDueAt),
    slaPausedAt: ticket.slaPausedAt ? new Date(ticket.slaPausedAt) : null,
    slaPausedTotalMs: ticket.slaPausedTotalMs ?? 0,
    resolvedAt: ticket.resolvedAt ? new Date(ticket.resolvedAt) : null,
    closedAt: ticket.closedAt ? new Date(ticket.closedAt) : null,
  });

  const maskPii = shouldMaskCitizenPii(viewerRole);

  const reports = Array.isArray(ticket.reports)
    ? // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ticket.reports.map((r: any) => {
        if (!maskPii || !r.reporter) return r;
        return {
          ...r,
          reporter: {
            id: r.reporter.id,
            name: r.reporter.name,
          },
        };
      })
    : undefined;

  return {
    ...ticket,
    ...sla,
    ...(reports !== undefined ? { reports } : {}),
  };
}
