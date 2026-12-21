import { describe, expect, it } from 'vitest';
import { Category, TicketStatus } from '@civicpulse/types';
import { selectNearestCluster } from '../src/services/clustering';
import { haversineDistanceMeters } from '../src/utils/geo';

describe('Duplicate Clustering', () => {
  const candidates = [
    {
      id: 't1',
      ticketNo: 'CP-2026-000001',
      title: 'Pothole A',
      category: Category.ROADS_PWD,
      status: TicketStatus.AUTO_TRIAGED,
      reportCount: 2,
      severityLabel: 'HIGH',
      lat: 19.088,
      lng: 72.841,
    },
    {
      id: 't2',
      ticketNo: 'CP-2026-000002',
      title: 'Pothole B',
      category: Category.ROADS_PWD,
      status: TicketStatus.VERIFIED,
      reportCount: 1,
      severityLabel: 'MEDIUM',
      lat: 19.095,
      lng: 72.85,
    },
  ];

  it('matches ticket within 50m radius', () => {
    const match = selectNearestCluster(candidates, 19.0882, 72.8411, 50);
    expect(match?.id).toBe('t1');
    expect(match!.distanceM).toBeLessThanOrEqual(50);
  });

  it('returns null when no ticket lies within radius', () => {
    const match = selectNearestCluster(candidates, 19.1, 72.87, 50);
    expect(match).toBeNull();
  });

  it('calculates realistic haversine distances', () => {
    const d = haversineDistanceMeters({ lat: 19.088, lng: 72.841 }, { lat: 19.08845, lng: 72.841 });
    expect(d).toBeGreaterThan(45);
    expect(d).toBeLessThan(55);
  });
});
