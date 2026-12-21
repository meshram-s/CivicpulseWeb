import { Role } from '@civicpulse/types';
import { prisma } from '../lib/prisma';
import { writeAuditLog } from './audit';
import { notifyUser } from './notifier';
import { emitTicketEscalated } from '../sockets';

/**
 * Escalation ladder (architecture.md §5.5):
 * level 0 WARD_OFFICER -> 1 ENGINEER -> 2 DEPT_HEAD -> 3 ADMIN/COMMISSIONER
 */
export const ESCALATION_ROLES: Role[] = [
  Role.WARD_OFFICER,
  Role.ENGINEER,
  Role.DEPT_HEAD,
  Role.ADMIN,
];

export function nextEscalationLevel(currentLevel: number): number {
  return Math.min(3, Math.max(0, currentLevel + 1));
}

export async function findAuthorityForLevel(
  level: number,
  wardId: string | null,
  departmentId: string | null,
): Promise<{ id: string; name: string; role: Role } | null> {
  const role = ESCALATION_ROLES[Math.min(3, Math.max(0, level))];

  if (role === Role.WARD_OFFICER && wardId) {
    const u = await prisma.user.findFirst({
      where: { role, wardId, isActive: true },
      select: { id: true, name: true, role: true },
    });
    if (u) return { ...u, role: u.role as Role };
  }

  if ((role === Role.ENGINEER || role === Role.DEPT_HEAD) && departmentId) {
    const u = await prisma.user.findFirst({
      where: { role, departmentId, isActive: true },
      select: { id: true, name: true, role: true },
    });
    if (u) return { ...u, role: u.role as Role };
  }

  const fallback = await prisma.user.findFirst({
    where: { role: Role.ADMIN, isActive: true },
    select: { id: true, name: true, role: true },
  });
  return fallback ? { ...fallback, role: fallback.role as Role } : null;
}

export async function escalateTicket(params: {
  ticketId: string;
  reason: string;
  kind?: 'RESOLVE_SLA' | 'REVIEW_SLA' | 'WATER_HYBRID' | 'MANUAL';
  actorId?: string | null;
}): Promise<{ level: number; escalatedToName: string | null }> {
  const ticket = await prisma.ticket.findUnique({
    where: { id: params.ticketId },
    select: {
      id: true,
      ticketNo: true,
      title: true,
      escalationLevel: true,
      wardId: true,
      departmentId: true,
      status: true,
    },
  });
  if (!ticket) {
    return { level: 0, escalatedToName: null };
  }

  const targetLevel = nextEscalationLevel(ticket.escalationLevel);
  const toAuthority = await findAuthorityForLevel(targetLevel, ticket.wardId, ticket.departmentId);

  const escalation = await prisma.$transaction(async (tx) => {
    await tx.ticket.update({
      where: { id: ticket.id },
      data: { escalationLevel: targetLevel },
    });

    return tx.escalation.create({
      data: {
        ticketId: ticket.id,
        level: targetLevel,
        fromUserId: params.actorId ?? null,
        toUserId: toAuthority?.id ?? null,
        reason: params.reason,
        kind: params.kind ?? 'RESOLVE_SLA',
      },
    });
  });

  await writeAuditLog({
    ticketId: ticket.id,
    actorId: params.actorId ?? null,
    action: 'TICKET_ESCALATED',
    fromStatus: ticket.status as never,
    toStatus: ticket.status as never,
    meta: {
      level: targetLevel,
      kind: params.kind ?? 'RESOLVE_SLA',
      reason: params.reason,
      escalatedTo: toAuthority?.name ?? null,
    },
  });

  if (toAuthority) {
    await notifyUser({
      userId: toAuthority.id,
      type: 'TICKET_ESCALATED',
      title: `Escalated (L${targetLevel}): ${ticket.ticketNo}`,
      message: `${ticket.title} escalated — ${params.reason}`,
      payload: { ticketId: ticket.id, ticketNo: ticket.ticketNo, level: targetLevel },
    });
  }

  emitTicketEscalated({
    ticketId: ticket.id,
    ticketNo: ticket.ticketNo,
    wardId: ticket.wardId,
    departmentId: ticket.departmentId,
    level: targetLevel,
    escalationId: escalation.id,
    reason: params.reason,
  });

  return { level: targetLevel, escalatedToName: toAuthority?.name ?? null };
}
