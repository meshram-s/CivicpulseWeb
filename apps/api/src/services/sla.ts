import { SlaComputation, SlaState, TicketStatus } from '@civicpulse/types';
import { SEVERITY_ETA_FACTORS, SLA_WARNING_THRESHOLDS } from '../config/sla.config';
import { SeverityLabel } from '@civicpulse/types';

export interface SlaTicketFields {
  status: TicketStatus | string;
  createdAt: Date;
  reviewedAt: Date | null;
  reviewDueAt: Date;
  resolveDueAt: Date;
  slaPausedAt: Date | null;
  slaPausedTotalMs: number;
  resolvedAt: Date | null;
  closedAt: Date | null;
}

const TERMINAL_STATUSES = new Set<string>([
  TicketStatus.RESOLVED_PENDING_VERIFICATION,
  TicketStatus.CLOSED,
  TicketStatus.MERGED,
  TicketStatus.REJECTED,
]);

/**
 * Pure server-side SLA calculation (architecture.md §5.4, rules.md §6).
 * Returns computed remaining ms, elapsed %, and SlaState so clients only render.
 */
export function computeSla(ticket: SlaTicketFields, now: Date = new Date()): SlaComputation {
  const createdMs = ticket.createdAt.getTime();
  const nowMs = now.getTime();
  const isPaused = ticket.status === TicketStatus.ON_HOLD && ticket.slaPausedAt !== null;
  const activePauseMs = isPaused && ticket.slaPausedAt ? Math.max(0, nowMs - ticket.slaPausedAt.getTime()) : 0;
  const totalPausedMs = Math.max(0, ticket.slaPausedTotalMs) + activePauseMs;

  const isDone = TERMINAL_STATUSES.has(ticket.status);
  const doneAtMs = (ticket.resolvedAt ?? ticket.closedAt ?? now).getTime();

  // Review SLA
  const reviewDueMs = ticket.reviewDueAt.getTime();
  const reviewTargetMs = Math.max(1, reviewDueMs - createdMs);
  let timeToReviewMs: number | null = null;
  let reviewElapsedPercent = 0;
  let reviewSlaState: SlaState = SlaState.DONE;
  let isReviewOverdue = false;

  if (ticket.reviewedAt) {
    const reviewedMs = ticket.reviewedAt.getTime();
    reviewElapsedPercent = Math.round(((reviewedMs - createdMs) / reviewTargetMs) * 100);
    isReviewOverdue = reviewedMs > reviewDueMs;
    reviewSlaState = SlaState.DONE;
    timeToReviewMs = 0;
  } else if (isDone) {
    reviewSlaState = SlaState.DONE;
    timeToReviewMs = 0;
  } else {
    const effectiveReviewDue = reviewDueMs + totalPausedMs;
    timeToReviewMs = effectiveReviewDue - nowMs;
    const elapsed = nowMs - createdMs - totalPausedMs;
    reviewElapsedPercent = Math.max(0, Math.round((elapsed / reviewTargetMs) * 100));
    if (isPaused) {
      reviewSlaState = SlaState.PAUSED;
    } else if (timeToReviewMs <= 0) {
      reviewSlaState = SlaState.BREACHED;
      isReviewOverdue = true;
    } else if (elapsed / reviewTargetMs >= SLA_WARNING_THRESHOLDS.WARN_75) {
      reviewSlaState = SlaState.AT_RISK;
    } else {
      reviewSlaState = SlaState.ON_TRACK;
    }
  }

  // Resolution SLA
  const resolveDueMs = ticket.resolveDueAt.getTime();
  const resolveTargetMs = Math.max(1, resolveDueMs - createdMs);
  let timeToResolveMs: number | null = null;
  let elapsedPercent = 0;
  let slaState: SlaState = SlaState.ON_TRACK;
  let isResolveOverdue = false;
  let actualResolveMs: number | null = null;

  if (isDone) {
    actualResolveMs = Math.max(0, doneAtMs - createdMs - ticket.slaPausedTotalMs);
    elapsedPercent = Math.max(0, Math.round((actualResolveMs / resolveTargetMs) * 100));
    isResolveOverdue = doneAtMs > resolveDueMs + ticket.slaPausedTotalMs;
    slaState = SlaState.DONE;
    timeToResolveMs = 0;
  } else {
    const effectiveResolveDue = resolveDueMs + totalPausedMs;
    timeToResolveMs = effectiveResolveDue - nowMs;
    const elapsed = nowMs - createdMs - totalPausedMs;
    elapsedPercent = Math.max(0, Math.round((elapsed / resolveTargetMs) * 100));
    if (isPaused) {
      slaState = SlaState.PAUSED;
    } else if (timeToResolveMs <= 0) {
      slaState = SlaState.BREACHED;
      isResolveOverdue = true;
    } else if (elapsed / resolveTargetMs >= SLA_WARNING_THRESHOLDS.WARN_75) {
      slaState = SlaState.AT_RISK;
    } else {
      slaState = SlaState.ON_TRACK;
    }
  }

  return {
    timeToReviewMs,
    timeToResolveMs,
    slaState,
    reviewSlaState,
    elapsedPercent,
    reviewElapsedPercent,
    actualResolveMs,
    isReviewOverdue,
    isResolveOverdue,
  };
}

/**
 * Recompute deadline when severity changes.
 * Can shorten a deadline, NEVER extend an already-breached deadline (rules.md §6).
 */
export function recalculateDueAt(
  createdAt: Date,
  existingDueAt: Date,
  newPolicyMinutes: number,
  pausedTotalMs: number,
  now: Date = new Date(),
): Date {
  const isAlreadyBreached = now.getTime() >= existingDueAt.getTime() + pausedTotalMs;
  if (isAlreadyBreached) {
    return existingDueAt;
  }
  const candidate = new Date(createdAt.getTime() + newPolicyMinutes * 60 * 1000);
  return candidate.getTime() < existingDueAt.getTime() ? candidate : existingDueAt;
}

/**
 * Compute historical median-based ETA in hours (architecture.md §5.4).
 */
export function computeEtaHours(
  policyResolveMinutes: number,
  historicalResolveHours: number[],
  severity: SeverityLabel,
): number {
  const policyHours = policyResolveMinutes / 60;
  if (historicalResolveHours.length < 3) {
    return Number(policyHours.toFixed(1));
  }
  const sorted = [...historicalResolveHours].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  const factor = SEVERITY_ETA_FACTORS[severity] ?? 1.0;
  const adjusted = Math.max(0.5, median * factor);
  return Number(Math.min(policyHours, adjusted).toFixed(1));
}

export function getWarningStage(elapsedPercent: number): 0 | 75 | 90 | 100 {
  if (elapsedPercent >= 100) return 100;
  if (elapsedPercent >= 90) return 90;
  if (elapsedPercent >= 75) return 75;
  return 0;
}
