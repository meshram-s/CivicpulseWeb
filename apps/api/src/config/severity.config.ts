export interface SeverityWeights {
  baseBySubType: Record<string, number>;
  proximity200m: number;
  proximity500m: number;
  reportCountFactor: number;
  reportCountMax: number;
  aiConfidenceMax: number;
  ageHoursPerPoint: number;
  ageMax: number;
  thresholds: {
    critical: number;
    high: number;
    medium: number;
  };
}

export const DEFAULT_SEVERITY_WEIGHTS: SeverityWeights = {
  baseBySubType: {
    PIPE_LEAK: 40,
    PIPE_BURST: 45,
    SUSPECTED_LEAK: 35,
    OPEN_MANHOLE: 40,
    WATERLOGGING: 28,
    POTHOLE: 25,
    ROAD_DAMAGE: 22,
    GARBAGE_OVERFLOW: 18,
    GARBAGE: 15,
    BROKEN_STREETLIGHT: 15,
    STREETLIGHT: 15,
    SPARKING_POLE: 38,
    OTHER: 15,
  },
  proximity200m: 20,
  proximity500m: 10,
  reportCountFactor: 8,
  reportCountMax: 20,
  aiConfidenceMax: 10,
  ageHoursPerPoint: 6,
  ageMax: 10,
  thresholds: {
    critical: 75,
    high: 50,
    medium: 25,
  },
};

export const DEFAULT_DEDUPE_RADII_M: Record<string, number> = {
  ROADS_PWD: 50,
  SANITATION: 50,
  ELECTRICAL: 50,
  WATER_SUPPLY: 50,
};
