import { TicketStatus } from '@civicpulse/types';
import { Errors } from '../utils/errors';

/**
 * Single authoritative ticket state machine (rules.md §3).
 * No controller or service may mutate Ticket.status without checking canTransition().
 */
const ALLOWED_TRANSITIONS: Record<TicketStatus, TicketStatus[]> = {
  [TicketStatus.SUBMITTED]: [
    TicketStatus.AUTO_TRIAGED,
    TicketStatus.UNDER_REVIEW,
    TicketStatus.MERGED,
    TicketStatus.REJECTED,
  ],
  [TicketStatus.AUTO_TRIAGED]: [
    TicketStatus.UNDER_REVIEW,
    TicketStatus.VERIFIED,
    TicketStatus.ASSIGNED,
    TicketStatus.MERGED,
    TicketStatus.REJECTED,
  ],
  [TicketStatus.UNDER_REVIEW]: [
    TicketStatus.VERIFIED,
    TicketStatus.ASSIGNED,
    TicketStatus.MERGED,
    TicketStatus.REJECTED,
  ],
  [TicketStatus.VERIFIED]: [
    TicketStatus.ASSIGNED,
    TicketStatus.IN_PROGRESS,
    TicketStatus.ON_HOLD,
    TicketStatus.MERGED,
    TicketStatus.REJECTED,
  ],
  [TicketStatus.ASSIGNED]: [
    TicketStatus.IN_PROGRESS,
    TicketStatus.ON_HOLD,
    TicketStatus.ASSIGNED, // reassignment
    TicketStatus.REJECTED,
    TicketStatus.MERGED,
  ],
  [TicketStatus.IN_PROGRESS]: [
    TicketStatus.ON_HOLD,
    TicketStatus.RESOLVED_PENDING_VERIFICATION,
    TicketStatus.ASSIGNED, // reassign / contractor rework
  ],
  [TicketStatus.ON_HOLD]: [
    TicketStatus.IN_PROGRESS,
    TicketStatus.ASSIGNED,
    TicketStatus.VERIFIED,
    TicketStatus.REJECTED,
  ],
  [TicketStatus.RESOLVED_PENDING_VERIFICATION]: [
    TicketStatus.CLOSED,
    TicketStatus.REOPENED,
    TicketStatus.IN_PROGRESS, // engineer rejects work & sends back
    TicketStatus.ASSIGNED,
  ],
  [TicketStatus.REOPENED]: [
    TicketStatus.UNDER_REVIEW,
    TicketStatus.VERIFIED,
    TicketStatus.ASSIGNED,
    TicketStatus.IN_PROGRESS,
  ],
  [TicketStatus.CLOSED]: [TicketStatus.REOPENED],
  [TicketStatus.MERGED]: [],
  [TicketStatus.REJECTED]: [],
};

export function canTransition(from: TicketStatus, to: TicketStatus): boolean {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertTransition(from: TicketStatus, to: TicketStatus): void {
  if (!canTransition(from, to)) {
    throw Errors.conflict(`Invalid ticket status transition: ${from} → ${to}`, {
      from,
      to,
      allowed: ALLOWED_TRANSITIONS[from] ?? [],
    });
  }
}

export function getAllowedNextStatuses(from: TicketStatus): TicketStatus[] {
  return ALLOWED_TRANSITIONS[from] ?? [];
}
