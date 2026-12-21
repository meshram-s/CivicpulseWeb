import { Prisma } from '@prisma/client';
import { Role } from '@civicpulse/types';
import { AuthContext } from '../types/express';

/**
 * Builds server-side Prisma row-level scope filter for tickets.
 * Never trusts client-sent IDs for authorization (rules.md §4.2).
 */
export function buildTicketScopeWhere(auth: AuthContext): Prisma.TicketWhereInput {
  switch (auth.role) {
    case Role.ADMIN:
      return {};

    case Role.WARD_OFFICER:
      return auth.wardId ? { wardId: auth.wardId } : { id: '__none__' };

    case Role.DEPT_HEAD:
      return auth.departmentId ? { departmentId: auth.departmentId } : { id: '__none__' };

    case Role.ENGINEER:
      if (auth.departmentId && auth.wardId) {
        return { departmentId: auth.departmentId, wardId: auth.wardId };
      }
      if (auth.departmentId) {
        return { departmentId: auth.departmentId };
      }
      return { assignedToUserId: auth.userId };

    case Role.FIELD_CREW:
      return {
        OR: [
          { assignedToUserId: auth.userId },
          { assignments: { some: { assigneeId: auth.userId } } },
        ],
      };

    case Role.CONTRACTOR:
      if (!auth.contractorId) return { id: '__none__' };
      return {
        OR: [
          { assignedContractorId: auth.contractorId },
          { assignments: { some: { contractorId: auth.contractorId } } },
        ],
      };

    case Role.CITIZEN:
      return {
        reports: { some: { reporterId: auth.userId } },
      };

    case Role.AI_SERVICE:
    default:
      return { id: '__none__' };
  }
}

export function canAccessTicket(
  auth: AuthContext,
  ticket: {
    wardId: string | null;
    departmentId: string | null;
    assignedToUserId: string | null;
    assignedContractorId: string | null;
    reports?: Array<{ reporterId: string | null }>;
    assignments?: Array<{ assigneeId: string | null; contractorId: string | null }>;
  },
): boolean {
  switch (auth.role) {
    case Role.ADMIN:
      return true;
    case Role.WARD_OFFICER:
      return Boolean(auth.wardId && ticket.wardId === auth.wardId);
    case Role.DEPT_HEAD:
      return Boolean(auth.departmentId && ticket.departmentId === auth.departmentId);
    case Role.ENGINEER:
      if (auth.departmentId && ticket.departmentId === auth.departmentId) {
        return auth.wardId ? ticket.wardId === auth.wardId : true;
      }
      return ticket.assignedToUserId === auth.userId;
    case Role.FIELD_CREW:
      return (
        ticket.assignedToUserId === auth.userId ||
        Boolean(ticket.assignments?.some((a) => a.assigneeId === auth.userId))
      );
    case Role.CONTRACTOR:
      return Boolean(
        auth.contractorId &&
          (ticket.assignedContractorId === auth.contractorId ||
            ticket.assignments?.some((a) => a.contractorId === auth.contractorId)),
      );
    case Role.CITIZEN:
      return Boolean(ticket.reports?.some((r) => r.reporterId === auth.userId));
    default:
      return false;
  }
}

/**
 * Strips citizen PII (email/phone) from ticket payloads returned to Field Crew & Contractors (rules.md §4.7).
 */
export function shouldMaskCitizenPii(role: Role): boolean {
  return role === Role.FIELD_CREW || role === Role.CONTRACTOR;
}
