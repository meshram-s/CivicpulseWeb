import { Category, SeverityLabel } from '@civicpulse/types';

export interface SlaPolicyDefault {
  category: Category;
  severityLabel: SeverityLabel;
  reviewMinutes: number;
  resolveMinutes: number;
}

const DEFAULT_TIMES_BY_SEVERITY: Record<SeverityLabel, { reviewMinutes: number; resolveMinutes: number }> = {
  [SeverityLabel.CRITICAL]: { reviewMinutes: 30, resolveMinutes: 4 * 60 },
  [SeverityLabel.HIGH]: { reviewMinutes: 2 * 60, resolveMinutes: 24 * 60 },
  [SeverityLabel.MEDIUM]: { reviewMinutes: 8 * 60, resolveMinutes: 72 * 60 },
  [SeverityLabel.LOW]: { reviewMinutes: 24 * 60, resolveMinutes: 7 * 24 * 60 },
};

export const DEFAULT_SLA_POLICIES: SlaPolicyDefault[] = Object.values(Category).flatMap(
  (category) =>
    Object.values(SeverityLabel).map((severityLabel) => ({
      category,
      severityLabel,
      ...DEFAULT_TIMES_BY_SEVERITY[severityLabel],
    })),
);

export const SLA_WARNING_THRESHOLDS = {
  WARN_75: 0.75,
  WARN_90: 0.9,
  BREACH_100: 1.0,
} as const;

export const SEVERITY_ETA_FACTORS: Record<SeverityLabel, number> = {
  [SeverityLabel.CRITICAL]: 0.5,
  [SeverityLabel.HIGH]: 0.8,
  [SeverityLabel.MEDIUM]: 1.0,
  [SeverityLabel.LOW]: 1.2,
};

export const REOPEN_WINDOW_DAYS = 7;
export const REPEAT_ISSUE_WINDOW_DAYS = 90;
