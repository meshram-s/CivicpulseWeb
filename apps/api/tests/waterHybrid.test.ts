import { describe, expect, it } from 'vitest';
import { SeverityLabel } from '@civicpulse/types';
import { evaluateWaterHybridRules } from '../src/services/waterHybrid';

describe('Hybrid Water-Pipeline Rules', () => {
  it('escalates AI waterlogging within 50m of citizen leak report to Critical', () => {
    const decision = evaluateWaterHybridRules({
      subType: 'WATERLOGGING',
      isAiDetection: true,
      location: { lat: 19.088, lng: 72.841 },
      recentLeakReports: [{ id: 'l1', lat: 19.0882, lng: 72.8411 }],
      pipelineAssetsNearM: 200,
    });
    expect(decision.isSuspectedLeak).toBe(true);
    expect(decision.escalateToCritical).toBe(true);
    expect(decision.recommendedSeverity).toBe(SeverityLabel.CRITICAL);
  });

  it('escalates waterlogging within 50m of pipeline asset', () => {
    const decision = evaluateWaterHybridRules({
      subType: 'WATERLOGGING',
      isAiDetection: true,
      location: { lat: 19.088, lng: 72.841 },
      recentLeakReports: [],
      pipelineAssetsNearM: 25,
    });
    expect(decision.isSuspectedLeak).toBe(true);
    expect(decision.escalateToCritical).toBe(true);
  });

  it('escalates >= 2 independent water-leak reports within 100m', () => {
    const decision = evaluateWaterHybridRules({
      subType: 'PIPE_LEAK',
      isAiDetection: false,
      location: { lat: 19.088, lng: 72.841 },
      recentLeakReports: [
        { id: 'l1', lat: 19.0883, lng: 72.841 },
        { id: 'l2', lat: 19.0885, lng: 72.8412 },
      ],
      pipelineAssetsNearM: null,
    });
    expect(decision.escalateToCritical).toBe(true);
    expect(decision.subType).toBe('PIPE_BURST');
  });

  it('classifies rainfall waterlogging without leak signals as drainage', () => {
    const decision = evaluateWaterHybridRules({
      subType: 'WATERLOGGING',
      isAiDetection: true,
      location: { lat: 19.088, lng: 72.841 },
      rainfallFlag: true,
      recentLeakReports: [],
      pipelineAssetsNearM: 400,
    });
    expect(decision.isSuspectedLeak).toBe(false);
    expect(decision.escalateToCritical).toBe(false);
    expect(decision.subType).toBe('WATERLOGGING');
  });
});
