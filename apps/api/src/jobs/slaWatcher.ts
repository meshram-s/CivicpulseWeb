import cron from 'node-cron';
import { OPEN_TICKET_STATUSES, Role, TicketStatus } from '@civicpulse/types';
import { prisma } from '../lib/prisma';
import { DEFAULT_SEVERITY_WEIGHTS, SeverityWeights } from '../config/severity.config';
import { computeSeverity } from '../services/severity';
import { computeSla, getWarningStage } from '../services/sla';
import { escalateTicket } from '../services/escalation';
import { getSetting } from '../services/settings';
import { notifyMany } from '../services/notifier';
import { emitSlaWarning } from '../sockets';
import { logger } from '../utils/logger';

let isWatching = false;

export async function runSlaWatcherTick(): Promise<{
  checked: number;
  warnings: number;
  escalated: number;
}> {
  if (isWatching) return { checked: 0, warnings: 0, escalated: 0 };
  isWatching = true;

  let warnings = 0;
  let escalated = 0;

  try {
    const tickets = await prisma.ticket.findMany({
      where: {
        status: { in: OPEN_TICKET_STATUSES.filter((s) => s !== TicketStatus.ON_HOLD) },
        masterTicketId: null,
      },
      select: {
        id: true,
        ticketNo: true,
        title: true,
        status: true,
        wardId: true,
        departmentId: true,
        assignedToUserId: true,
        createdAt: true,
        reviewedAt: true,
        reviewDueAt: true,
        resolveDueAt: true,
        slaPausedAt: true,
        slaPausedTotalMs: true,
        resolvedAt: true,
        closedAt: true,
        reviewWarnStage: true,
        resolveWarnStage: true,
        escalationLevel: true,
      },
      take: 500,
    });

    const now = new Date();
    for (const t of tickets) {
      const sla = computeSla(t, now);

      // 1. Check Review SLA (only if unreviewed)
      if (!t.reviewedAt) {
        const revStage = getWarningStage(sla.reviewElapsedPercent);
        if (revStage > t.reviewWarnStage) {
          await prisma.ticket.update({
            where: { id: t.id },
            data: { reviewWarnStage: revStage },
          });
          emitSlaWarning({
            ticketId: t.id,
            ticketNo: t.ticketNo,
            wardId: t.wardId,
            departmentId: t.departmentId,
            stage: revStage,
            clock: 'REVIEW',
            elapsedPercent: sla.reviewElapsedPercent,
          });
          warnings++;

          if (revStage === 100) {
            await escalateTicket({
              ticketId: t.id,
              kind: 'REVIEW_SLA',
              reason: `Review SLA breached (${sla.reviewElapsedPercent}% elapsed)`,
            });
            escalated++;
          } else {
            const wardOfficers = t.wardId
              ? await prisma.user.findMany({
                  where: { role: Role.WARD_OFFICER, wardId: t.wardId, isActive: true },
                  select: { id: true },
                })
              : [];
            await notifyMany(
              wardOfficers.map((u) => u.id),
              {
                type: 'SLA_WARNING',
                title: `Review SLA at ${revStage}%: ${t.ticketNo}`,
                message: `${t.title} awaits review (${sla.reviewElapsedPercent}% elapsed).`,
                payload: { ticketId: t.id, ticketNo: t.ticketNo, clock: 'REVIEW', stage: revStage },
              },
            );
          }
        }
      }

      // 2. Check Resolution SLA
      const resStage = getWarningStage(sla.elapsedPercent);
      if (resStage > t.resolveWarnStage) {
        await prisma.ticket.update({
          where: { id: t.id },
          data: { resolveWarnStage: resStage },
        });
        emitSlaWarning({
          ticketId: t.id,
          ticketNo: t.ticketNo,
          wardId: t.wardId,
          departmentId: t.departmentId,
          stage: resStage,
          clock: 'RESOLVE',
          elapsedPercent: sla.elapsedPercent,
        });
        warnings++;

        if (resStage === 100) {
          await escalateTicket({
            ticketId: t.id,
            kind: 'RESOLVE_SLA',
            reason: `Resolution SLA breached (${sla.elapsedPercent}% elapsed)`,
          });
          escalated++;
        } else if (t.assignedToUserId) {
          await notifyMany([t.assignedToUserId], {
            type: 'SLA_WARNING',
            title: `SLA warning (${resStage}%): ${t.ticketNo}`,
            message: `${t.title} has used ${sla.elapsedPercent}% of its resolution window.`,
            payload: { ticketId: t.id, ticketNo: t.ticketNo, clock: 'RESOLVE', stage: resStage },
          });
        }
      }
    }

    return { checked: tickets.length, warnings, escalated };
  } finally {
    isWatching = false;
  }
}

export async function runAgeSeverityTick(): Promise<number> {
  const weights = await getSetting<SeverityWeights>('severityWeights', DEFAULT_SEVERITY_WEIGHTS);
  const openTickets = await prisma.ticket.findMany({
    where: {
      status: { in: OPEN_TICKET_STATUSES },
      masterTicketId: null,
      severityOverrideReason: null,
    },
    select: {
      id: true,
      subType: true,
      reportCount: true,
      nearestSensitiveDistM: true,
      aiConfidence: true,
      isSuspectedLeak: true,
      rainfallFlag: true,
      createdAt: true,
      severityScore: true,
    },
    take: 500,
  });

  const nowMs = Date.now();
  let updated = 0;
  for (const t of openTickets) {
    const ageHours = Math.max(0, (nowMs - t.createdAt.getTime()) / 3_600_000);
    const sev = computeSeverity({
      subType: t.subType,
      reportCount: t.reportCount,
      nearestSensitiveDistM: t.nearestSensitiveDistM,
      aiConfidence: t.aiConfidence,
      isSuspectedLeak: t.isSuspectedLeak,
      rainfallFlag: t.rainfallFlag,
      ageHours,
      weights,
    });
    if (sev.score > t.severityScore) {
      await prisma.ticket.update({
        where: { id: t.id },
        data: { severityScore: sev.score, severityLabel: sev.label },
      });
      updated++;
    }
  }
  return updated;
}

export function startCronJobs(): void {
  cron.schedule('* * * * *', () => {
    runSlaWatcherTick().catch((err) => logger.error({ err }, 'SLA watcher cron failed'));
  });

  cron.schedule('0 * * * *', () => {
    runAgeSeverityTick().catch((err) => logger.error({ err }, 'Severity age cron failed'));
  });

  logger.info('Cron jobs started: slaWatcher (1m), ageSeverityTick (1h)');
}
