import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { haversineDistanceMeters } from '../utils/geo';
import { getSetting } from './settings';

export interface GeofenceCheckResult {
  passed: boolean;
  distanceM: number;
  maxRadiusM: number;
}

/**
 * Checks whether a crew upload coordinate is within the configured geofence radius (default 50m).
 * Uses PostGIS ST_DWithin on geography cast, falling back to Haversine.
 */
export async function checkGeofence(
  ticketId: string,
  ticketLat: number,
  ticketLng: number,
  uploadLat: number,
  uploadLng: number,
): Promise<GeofenceCheckResult> {
  const maxRadiusM = await getSetting<number>('geofenceRadiusM', env.DEFAULT_GEOFENCE_RADIUS_M);

  try {
    const rows = await prisma.$queryRawUnsafe<Array<{ distance_m: number; within: boolean }>>(
      `SELECT ST_Distance(location::geography, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography) AS distance_m,
              ST_DWithin(location::geography, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography, $3) AS within
       FROM tickets
       WHERE id = $4 AND location IS NOT NULL`,
      uploadLng,
      uploadLat,
      maxRadiusM,
      ticketId,
    );
    if (rows.length > 0) {
      return {
        passed: Boolean(rows[0].within),
        distanceM: Math.round(Number(rows[0].distance_m)),
        maxRadiusM,
      };
    }
  } catch {
    // Fallback below
  }

  const dist = haversineDistanceMeters(
    { lat: ticketLat, lng: ticketLng },
    { lat: uploadLat, lng: uploadLng },
  );
  return {
    passed: dist <= maxRadiusM,
    distanceM: Math.round(dist),
    maxRadiusM,
  };
}
