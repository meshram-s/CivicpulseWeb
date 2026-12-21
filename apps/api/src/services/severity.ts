import { SeverityLabel } from '@civicpulse/types';
import { DEFAULT_SEVERITY_WEIGHTS, SeverityWeights } from '../config/severity.config';

export interface SeverityInput {
  subType?: string | null;
  reportCount: number;
  nearestSensitiveDistM?: number | null;
  aiConfidence?: number | null;
  ageHours?: number;
  isSuspectedLeak?: boolean;
  rainfallFlag?: boolean;
  weights?: SeverityWeights;
}

export interface SeverityBreakdown {
  score: number;
  label: SeverityLabel;
  components: {
    base: number;
    proximity: number;
    reports: number;
    ai: number;
    age: number;
    adjustments: number;
  };
}

/**
 * Pure severity scoring engine (architecture.md §5.3).
 * score = base(type) + proximity(school/hospital) + log2(reportCount)*k + aiFactor + ageFactor
 * Clamped to 0–100.
 */
export function computeSeverity(input: SeverityInput): SeverityBreakdown {
  const w = input.weights ?? DEFAULT_SEVERITY_WEIGHTS;
  const subTypeKey = (input.subType ?? 'OTHER').toUpperCase();
  const base = w.baseBySubType[subTypeKey] ?? w.baseBySubType.OTHER ?? 15;

  let proximity = 0;
  if (
    input.nearestSensitiveDistM !== undefined &&
    input.nearestSensitiveDistM !== null &&
    Number.isFinite(input.nearestSensitiveDistM)
  ) {
    if (input.nearestSensitiveDistM <= 200) {
      proximity = w.proximity200m;
    } else if (input.nearestSensitiveDistM <= 500) {
      proximity = w.proximity500m;
    }
  }

  const safeCount = Math.max(1, input.reportCount);
  const reports = Math.min(w.reportCountMax, Math.round(Math.log2(safeCount) * w.reportCountFactor));

  const ai =
    input.aiConfidence && input.aiConfidence > 0
      ? Math.min(w.aiConfidenceMax, Math.round(input.aiConfidence * w.aiConfidenceMax))
      : 0;

  const age =
    input.ageHours && input.ageHours > 0
      ? Math.min(w.ageMax, Math.floor(input.ageHours / w.ageHoursPerPoint))
      : 0;

  let adjustments = 0;
  if (input.isSuspectedLeak) {
    adjustments += 20;
  } else if (input.rainfallFlag && subTypeKey === 'WATERLOGGING') {
    adjustments -= 10;
  }

  const raw = base + proximity + reports + ai + age + adjustments;
  const score = Math.max(0, Math.min(100, Math.round(raw)));
  const label = scoreToLabel(score, w.thresholds);

  return {
    score,
    label,
    components: { base, proximity, reports, ai, age, adjustments },
  };
}

export function scoreToLabel(
  score: number,
  thresholds: SeverityWeights['thresholds'] = DEFAULT_SEVERITY_WEIGHTS.thresholds,
): SeverityLabel {
  if (score >= thresholds.critical) return SeverityLabel.CRITICAL;
  if (score >= thresholds.high) return SeverityLabel.HIGH;
  if (score >= thresholds.medium) return SeverityLabel.MEDIUM;
  return SeverityLabel.LOW;
}
