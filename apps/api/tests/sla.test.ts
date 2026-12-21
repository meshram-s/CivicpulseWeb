import { describe, expect, it } from 'vitest';
import { SeverityLabel, SlaState, TicketStatus } from '@civicpulse/types';
import {
  computeEtaHours,
  computeSla,
  getWarningStage,
  recalculateDueAt,
} from '../src/services/sla';

describe('SLA Engine', () => {
  const baseCreated = new Date('2026-01-01T10:00:00Z');

  it('computes ON_TRACK, AT_RISK, and BREACHED states accurately', () => {
    const ticket = {
      status: TicketStatus.AUTO_TRIAGED,
      createdAt: baseCreated,
      reviewedAt: null,
      reviewDueAt: new Date('2026-01-01T12:00:00Z'), // 2h
      resolveDueAt: new Date('2026-01-01T20:00:00Z'), // 10h
      slaPausedAt: null,
      slaPausedTotalMs: 0,
      resolvedAt: null,
      closedAt: null,
    };

    const early = computeSla(ticket, new Date('2026-01-01T11:00:00Z'));
    expect(early.slaState).toBe(SlaState.ON_TRACK);
    expect(early.timeToReviewMs).toBeGreaterThan(0);

    const atRisk = computeSla(ticket, new Date('2026-01-01T18:00:00Z')); // 80%
    expect(atRisk.slaState).toBe(SlaState.AT_RISK);
    expect(atRisk.reviewSlaState).toBe(SlaState.BREACHED);

    const breached = computeSla(ticket, new Date('2026-01-01T21:00:00Z'));
    expect(breached.slaState).toBe(SlaState.BREACHED);
    expect(breached.isResolveOverdue).toBe(true);
    expect(breached.timeToResolveMs).toBeLessThan(0);
  });

  it('pauses SLA clock when ticket is ON_HOLD', () => {
    const ticket = {
      status: TicketStatus.ON_HOLD,
      createdAt: baseCreated,
      reviewedAt: new Date('2026-01-01T10:20:00Z'),
      reviewDueAt: new Date('2026-01-01T12:00:00Z'),
      resolveDueAt: new Date('2026-01-01T14:00:00Z'),
      slaPausedAt: new Date('2026-01-01T11:00:00Z'),
      slaPausedTotalMs: 0,
      resolvedAt: null,
      closedAt: null,
    };
    const now = new Date('2026-01-01T13:00:00Z');
    const sla = computeSla(ticket, now);
    expect(sla.slaState).toBe(SlaState.PAUSED);
    expect(sla.timeToResolveMs).toBe(3 * 3_600_000);
  });

  it('never extends an already breached deadline on severity change', () => {
    const existingDue = new Date('2026-01-01T14:00:00Z');
    const afterBreach = new Date('2026-01-01T15:00:00Z');
    const updated = recalculateDueAt(baseCreated, existingDue, 24 * 60, 0, afterBreach);
    expect(updated.getTime()).toBe(existingDue.getTime());

    // Shortening before breach IS allowed
    const beforeBreach = new Date('2026-01-01T11:00:00Z');
    const shortened = recalculateDueAt(baseCreated, existingDue, 120, 0, beforeBreach);
    expect(shortened.getTime()).toBe(new Date('2026-01-01T12:00:00Z').getTime());
  });

  it('computes historical median ETA capped by policy target', () => {
    const eta = computeEtaHours(24 * 60, [6, 8, 10, 12, 14], SeverityLabel.HIGH);
    expect(eta).toBe(8); // median 10 * 0.8 = 8
    const fallback = computeEtaHours(24 * 60, [5], SeverityLabel.HIGH);
    expect(fallback).toBe(24);
  });

  it('returns warning stages at 75/90/100%', () => {
    expect(getWarningStage(50)).toBe(0);
    expect(getWarningStage(75)).toBe(75);
    expect(getWarningStage(91)).toBe(90);
    expect(getWarningStage(105)).toBe(100);
  });
});
