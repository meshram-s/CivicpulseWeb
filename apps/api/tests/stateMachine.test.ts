import { describe, expect, it } from 'vitest';
import { TicketStatus } from '@civicpulse/types';
import { assertTransition, canTransition } from '../src/services/ticketStateMachine';

describe('Ticket State Machine', () => {
  it('allows valid lifecycle transitions', () => {
    expect(canTransition(TicketStatus.SUBMITTED, TicketStatus.AUTO_TRIAGED)).toBe(true);
    expect(canTransition(TicketStatus.AUTO_TRIAGED, TicketStatus.VERIFIED)).toBe(true);
    expect(canTransition(TicketStatus.VERIFIED, TicketStatus.ASSIGNED)).toBe(true);
    expect(canTransition(TicketStatus.ASSIGNED, TicketStatus.IN_PROGRESS)).toBe(true);
    expect(canTransition(TicketStatus.IN_PROGRESS, TicketStatus.ON_HOLD)).toBe(true);
    expect(canTransition(TicketStatus.ON_HOLD, TicketStatus.IN_PROGRESS)).toBe(true);
    expect(
      canTransition(TicketStatus.IN_PROGRESS, TicketStatus.RESOLVED_PENDING_VERIFICATION),
    ).toBe(true);
    expect(
      canTransition(TicketStatus.RESOLVED_PENDING_VERIFICATION, TicketStatus.CLOSED),
    ).toBe(true);
    expect(
      canTransition(TicketStatus.RESOLVED_PENDING_VERIFICATION, TicketStatus.REOPENED),
    ).toBe(true);
  });

  it('blocks illegal jumps and terminal transitions', () => {
    expect(canTransition(TicketStatus.SUBMITTED, TicketStatus.CLOSED)).toBe(false);
    expect(canTransition(TicketStatus.MERGED, TicketStatus.IN_PROGRESS)).toBe(false);
    expect(canTransition(TicketStatus.REJECTED, TicketStatus.ASSIGNED)).toBe(false);
    expect(() => assertTransition(TicketStatus.SUBMITTED, TicketStatus.CLOSED)).toThrowError(
      /Invalid ticket status transition/,
    );
  });
});
