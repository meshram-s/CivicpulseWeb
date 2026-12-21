import { TicketStatus } from '@civicpulse/types';
import { prisma } from '../lib/prisma';

export interface AuditEntryInput {
  ticketId?: string | null;
  actorId?: string | null;
  action: string;
  fromStatus?: TicketStatus | null;
  toStatus?: TicketStatus | null;
  meta?: Record<string, unknown>;
}

export async function writeAuditLog(entry: AuditEntryInput): Promise<void> {
  await prisma.auditLog.create({
    data: {
      ticketId: entry.ticketId ?? null,
      actorId: entry.actorId ?? null,
      action: entry.action,
      fromStatus: entry.fromStatus ?? null,
      toStatus: entry.toStatus ?? null,
      meta: (entry.meta ?? {}) as object,
    },
  });
}
