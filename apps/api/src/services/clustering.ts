import { Category, OPEN_TICKET_STATUSES } from '@civicpulse/types';
import { prisma } from '../lib/prisma';
import { haversineDistanceMeters } from '../utils/geo';
import { getSetting } from './settings';
import { DEFAULT_DEDUPE_RADII_M } from '../config/severity.config';

export interface DuplicateCandidate {
  id: string;
  ticketNo: string;
  title: string;
  category: Category;
  status: string;
  reportCount: number;
  severityLabel: string;
  lat: number;
  lng: number;
  distanceM: number;
}

/**
 * Finds nearest open master ticket of the same category within radius R.
 * Uses PostGIS ST_DWithin on geography cast, with Haversine fallback if raw geo column not populated.
 */
export async function findDuplicateMasterTicket(
  category: Category,
  lat: number,
  lng: number,
  overrideRadiusM?: number,
): Promise<DuplicateCandidate | null> {
  const radii = await getSetting<Record<string, number>>('dedupeRadii', DEFAULT_DEDUPE_RADII_M);
  const radiusM = overrideRadiusM ?? radii[category] ?? 50;

  try {
    const statusList = OPEN_TICKET_STATUSES.map((s) => `'${s}'`).join(',');
    const rows = await prisma.$queryRawUnsafe<
      Array<{
        id: string;
        ticket_no: string;
        title: string;
        category: Category;
        status: string;
        report_count: number;
        severity_label: string;
        lat: number;
        lng: number;
        distance_m: number;
      }>
    >(
      `SELECT id, ticket_no, title, category, status, report_count, severity_label, lat, lng,
              ST_Distance(location::geography, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography) AS distance_m
       FROM tickets
       WHERE category = $3::"Category"
         AND master_ticket_id IS NULL
         AND status::text IN (${statusList})
         AND location IS NOT NULL
         AND ST_DWithin(location::geography, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography, $4)
       ORDER BY distance_m ASC
       LIMIT 1`,
      lng,
      lat,
      category,
      radiusM,
    );

    if (rows.length > 0) {
      const r = rows[0];
      return {
        id: r.id,
        ticketNo: r.ticket_no,
        title: r.title,
        category: r.category,
        status: r.status,
        reportCount: r.report_count,
        severityLabel: r.severity_label,
        lat: r.lat,
        lng: r.lng,
        distanceM: Math.round(Number(r.distance_m)),
      };
    }
  } catch {
    // Fall back to pure Haversine filter if PostGIS query fails
  }

  // Fallback query using lat/lng bounding box
  const degPad = radiusM / 111000 + 0.002;
  const candidates = await prisma.ticket.findMany({
    where: {
      category,
      masterTicketId: null,
      status: { in: OPEN_TICKET_STATUSES },
      lat: { gte: lat - degPad, lte: lat + degPad },
      lng: { gte: lng - degPad, lte: lng + degPad },
    },
    select: {
      id: true,
      ticketNo: true,
      title: true,
      category: true,
      status: true,
      reportCount: true,
      severityLabel: true,
      lat: true,
      lng: true,
    },
    take: 25,
  });

  return selectNearestCluster(
    candidates.map((c) => ({
      ...c,
      category: c.category as Category,
      status: String(c.status),
      severityLabel: String(c.severityLabel),
    })),
    lat,
    lng,
    radiusM,
  );
}

/**
 * Pure clustering selector for unit testing and fallback matching.
 */
export function selectNearestCluster<
  T extends { id: string; lat: number; lng: number; ticketNo: string; title: string; category: Category; status: string; reportCount: number; severityLabel: string },
>(candidates: T[], lat: number, lng: number, radiusM: number): DuplicateCandidate | null {
  let best: DuplicateCandidate | null = null;
  for (const c of candidates) {
    const d = haversineDistanceMeters({ lat, lng }, { lat: c.lat, lng: c.lng });
    if (d <= radiusM && (!best || d < best.distanceM)) {
      best = {
        id: c.id,
        ticketNo: c.ticketNo,
        title: c.title,
        category: c.category,
        status: c.status,
        reportCount: c.reportCount,
        severityLabel: c.severityLabel,
        lat: c.lat,
        lng: c.lng,
        distanceM: Math.round(d),
      };
    }
  }
  return best;
}

/**
 * Finds nearest ward by ST_Contains(boundary, point), falling back to nearest ward centroid.
 */
export async function resolveWardForPoint(lat: number, lng: number): Promise<string | null> {
  try {
    const contained = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT id FROM wards
       WHERE boundary IS NOT NULL
         AND ST_Contains(boundary, ST_SetSRID(ST_MakePoint($1, $2), 4326))
       LIMIT 1`,
      lng,
      lat,
    );
    if (contained.length > 0) return contained[0].id;

    const nearest = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT id FROM wards
       WHERE boundary IS NOT NULL
       ORDER BY ST_Distance(boundary::geography, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography) ASC
       LIMIT 1`,
      lng,
      lat,
    );
    if (nearest.length > 0) return nearest[0].id;
  } catch {
    // Fallback below
  }

  const firstWard = await prisma.ward.findFirst({ select: { id: true }, orderBy: { code: 'asc' } });
  return firstWard?.id ?? null;
}

export async function findNearestSensitivePlace(
  lat: number,
  lng: number,
): Promise<{ name: string; type: string; distanceM: number } | null> {
  try {
    const rows = await prisma.$queryRawUnsafe<
      Array<{ name: string; type: string; distance_m: number }>
    >(
      `SELECT name, type,
              ST_Distance(location::geography, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography) AS distance_m
       FROM sensitive_places
       WHERE location IS NOT NULL
       ORDER BY distance_m ASC
       LIMIT 1`,
      lng,
      lat,
    );
    if (rows.length > 0) {
      return {
        name: rows[0].name,
        type: rows[0].type,
        distanceM: Math.round(Number(rows[0].distance_m)),
      };
    }
  } catch {
    // Fallback below
  }

  const places = await prisma.sensitivePlace.findMany({ take: 100 });
  let best: { name: string; type: string; distanceM: number } | null = null;
  for (const p of places) {
    const d = haversineDistanceMeters({ lat, lng }, { lat: p.lat, lng: p.lng });
    if (!best || d < best.distanceM) {
      best = { name: p.name, type: p.type, distanceM: Math.round(d) };
    }
  }
  return best;
}

export async function findNearestPipelineAssetDistanceM(
  lat: number,
  lng: number,
): Promise<number | null> {
  try {
    const rows = await prisma.$queryRawUnsafe<Array<{ distance_m: number }>>(
      `SELECT ST_Distance(geom::geography, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography) AS distance_m
       FROM pipeline_assets
       WHERE geom IS NOT NULL
       ORDER BY distance_m ASC
       LIMIT 1`,
      lng,
      lat,
    );
    if (rows.length > 0) {
      return Math.round(Number(rows[0].distance_m));
    }
  } catch {
    return null;
  }
  return null;
}
