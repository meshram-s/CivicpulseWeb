import { describe, expect, it } from 'vitest';
import { SeverityLabel } from '@civicpulse/types';
import { computeSeverity, scoreToLabel } from '../src/services/severity';

describe('Severity Engine', () => {
  it('scores pothole outside school (<=200m) higher than far pothole', () => {
    const nearSchool = computeSeverity({
      subType: 'POTHOLE',
      reportCount: 1,
      nearestSensitiveDistM: 120,
    });
    const farAway = computeSeverity({
      subType: 'POTHOLE',
      reportCount: 1,
      nearestSensitiveDistM: 900,
    });
    expect(nearSchool.components.proximity).toBe(20);
    expect(farAway.components.proximity).toBe(0);
    expect(nearSchool.score).toBeGreaterThan(farAway.score);
  });

  it('boosts severity logarithmically with report count and clamps at 100', () => {
    const single = computeSeverity({ subType: 'PIPE_BURST', reportCount: 1 });
    const many = computeSeverity({
      subType: 'PIPE_BURST',
      reportCount: 32,
      nearestSensitiveDistM: 50,
      aiConfidence: 0.95,
      ageHours: 100,
      isSuspectedLeak: true,
    });
    expect(many.score).toBe(100);
    expect(many.label).toBe(SeverityLabel.CRITICAL);
    expect(many.score).toBeGreaterThan(single.score);
  });

  it('applies rainfall downgrade for standalone waterlogging', () => {
    const dry = computeSeverity({ subType: 'WATERLOGGING', reportCount: 1 });
    const rain = computeSeverity({ subType: 'WATERLOGGING', reportCount: 1, rainfallFlag: true });
    expect(rain.score).toBeLessThan(dry.score);
  });

  it('maps score thresholds accurately', () => {
    expect(scoreToLabel(75)).toBe(SeverityLabel.CRITICAL);
    expect(scoreToLabel(50)).toBe(SeverityLabel.HIGH);
    expect(scoreToLabel(25)).toBe(SeverityLabel.MEDIUM);
    expect(scoreToLabel(24)).toBe(SeverityLabel.LOW);
  });
});
