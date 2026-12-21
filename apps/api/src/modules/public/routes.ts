import { Router, Request, Response } from 'express';
import { Category, OPEN_TICKET_STATUSES, TicketStatus } from '@civicpulse/types';
import { prisma } from '../../lib/prisma';
import { asyncHandler } from '../../utils/async-handler';
import { sendSuccess } from '../../utils/response';

export const publicRouter = Router();

/**
 * Public transparency statistics (anonymised, no PII).
 * Explicitly whitelisted in rules.md §4.1.
 */
publicRouter.get(
  '/stats',
  asyncHandler(async (_req: Request, res: Response) => {
    const [totalTickets, openTickets, closedTickets, resolvedPending, byCategory, wards] =
      await Promise.all([
        prisma.ticket.count({ where: { masterTicketId: null } }),
        prisma.ticket.count({
          where: { masterTicketId: null, status: { in: OPEN_TICKET_STATUSES } },
        }),
        prisma.ticket.count({ where: { masterTicketId: null, status: TicketStatus.CLOSED } }),
        prisma.ticket.count({
          where: { masterTicketId: null, status: TicketStatus.RESOLVED_PENDING_VERIFICATION },
        }),
        prisma.ticket.groupBy({
          by: ['category'],
          where: { masterTicketId: null },
          _count: { id: true },
        }),
        prisma.ward.findMany({
          select: {
            id: true,
            code: true,
            name: true,
            tickets: {
              where: { masterTicketId: null },
              select: {
                status: true,
                resolvedAt: true,
                resolveDueAt: true,
                createdAt: true,
                slaPausedTotalMs: true,
              },
            },
          },
          orderBy: { code: 'asc' },
        }),
      ]);

    const resolvedAll = await prisma.ticket.findMany({
      where: { masterTicketId: null, resolvedAt: { not: null } },
      select: { createdAt: true, resolvedAt: true, resolveDueAt: true, slaPausedTotalMs: true },
      take: 500,
    });

    const withinSla = resolvedAll.filter(
      (t) =>
        t.resolvedAt &&
        t.resolvedAt.getTime() <= t.resolveDueAt.getTime() + (t.slaPausedTotalMs ?? 0),
    ).length;

    const avgResolveHours =
      resolvedAll.length > 0
        ? Number(
            (
              resolvedAll.reduce((sum, t) => {
                const ms =
                  (t.resolvedAt?.getTime() ?? 0) - t.createdAt.getTime() - (t.slaPausedTotalMs ?? 0);
                return sum + Math.max(0, ms / 3_600_000);
              }, 0) / resolvedAll.length
            ).toFixed(1),
          )
        : 0;

    const slaCompliancePct =
      resolvedAll.length > 0 ? Math.round((withinSla / resolvedAll.length) * 100) : 100;

    const wardLeaderboard = wards
      .map((w) => {
        const total = w.tickets.length;
        const resolved = w.tickets.filter(
          (t) => t.status === TicketStatus.CLOSED || t.status === TicketStatus.RESOLVED_PENDING_VERIFICATION,
        );
        const onTime = resolved.filter(
          (t) =>
            t.resolvedAt &&
            t.resolvedAt.getTime() <= t.resolveDueAt.getTime() + (t.slaPausedTotalMs ?? 0),
        ).length;
        return {
          id: w.id,
          code: w.code,
          name: w.name,
          totalTickets: total,
          resolvedTickets: resolved.length,
          slaCompliancePct: resolved.length > 0 ? Math.round((onTime / resolved.length) * 100) : 100,
        };
      })
      .sort((a, b) => b.slaCompliancePct - a.slaCompliancePct);

    const categoryMap = Object.values(Category).map((cat) => ({
      category: cat,
      count: byCategory.find((b) => b.category === cat)?._count.id ?? 0,
    }));

    sendSuccess(res, {
      totalTickets,
      openTickets,
      resolvedTickets: closedTickets + resolvedPending,
      closedTickets,
      slaCompliancePct,
      avgResolveHours,
      byCategory: categoryMap,
      wardLeaderboard,
    });
  }),
);
