import { SeverityLabel } from '@civicpulse/types';
import { haversineDistanceMeters, LatLng } from '../utils/geo';

export interface WaterHybridContext {
  subType: string;
  isAiDetection: boolean;
  location: LatLng;
  rainfallFlag?: boolean;
  recentLeakReports: Array<{ id: string; lat: number; lng: number }>;
  pipelineAssetsNearM: number | null;
}

export interface WaterHybridDecision {
  isSuspectedLeak: boolean;
  escalateToCritical: boolean;
  recommendedSeverity?: SeverityLabel;
  subType: string;
  reasons: string[];
}

/**
 * Pure hybrid water-pipeline rule engine (prd.md §6.3, architecture.md §5.7).
 * Rules:
 *  - AI waterlogging within 50m of citizen water-leak report (24h) OR pipeline asset -> Critical + isSuspectedLeak.
 *  - >= 2 independent water-leak reports within 100m -> Critical + isSuspectedLeak (possible internal burst).
 *  - Waterlogging during/after rainfall (and no nearby leak/pipe) -> drainage, lower priority, flag for engineer.
 */
export function evaluateWaterHybridRules(ctx: WaterHybridContext): WaterHybridDecision {
  const reasons: string[] = [];
  let isSuspectedLeak = false;
  let escalateToCritical = false;
  let subType = ctx.subType.toUpperCase();

  const leaksWithin50m = ctx.recentLeakReports.filter(
    (r) => haversineDistanceMeters(ctx.location, { lat: r.lat, lng: r.lng }) <= 50,
  );
  const leaksWithin100m = ctx.recentLeakReports.filter(
    (r) => haversineDistanceMeters(ctx.location, { lat: r.lat, lng: r.lng }) <= 100,
  );

  if (subType === 'WATERLOGGING' || ctx.isAiDetection) {
    if (leaksWithin50m.length > 0) {
      isSuspectedLeak = true;
      escalateToCritical = true;
      subType = 'SUSPECTED_LEAK';
      reasons.push(
        `AI/waterlogging within 50m of ${leaksWithin50m.length} citizen water-leak report(s) in last 24h`,
      );
    }
    if (ctx.pipelineAssetsNearM !== null && ctx.pipelineAssetsNearM <= 50) {
      isSuspectedLeak = true;
      escalateToCritical = true;
      subType = 'SUSPECTED_LEAK';
      reasons.push(
        `Waterlogging within ${Math.round(ctx.pipelineAssetsNearM)}m of a mapped water pipeline asset`,
      );
    }
    if (!escalateToCritical && ctx.rainfallFlag) {
      subType = 'WATERLOGGING';
      reasons.push('Rainfall active: classified as surface drainage rather than pipe leak');
    }
  }

  if (subType === 'PIPE_LEAK' || subType === 'PIPE_BURST') {
    if (leaksWithin100m.length >= 2) {
      isSuspectedLeak = true;
      escalateToCritical = true;
      subType = 'PIPE_BURST';
      reasons.push(
        `${leaksWithin100m.length} independent water-leak reports within 100m — suspected internal burst`,
      );
    }
  }

  return {
    isSuspectedLeak,
    escalateToCritical,
    recommendedSeverity: escalateToCritical ? SeverityLabel.CRITICAL : undefined,
    subType,
    reasons,
  };
}
