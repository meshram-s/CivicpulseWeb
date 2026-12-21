/**
 * Single geo conversion & distance helper.
 * PostGIS / GeoJSON always use [lng, lat] order.
 * Leaflet / UI always use [lat, lng] order.
 */

export interface LatLng {
  lat: number;
  lng: number;
}

export function toGeoJsonPoint(lat: number, lng: number): { type: 'Point'; coordinates: [number, number] } {
  return { type: 'Point', coordinates: [lng, lat] };
}

export function toLeafletLatLng(lng: number, lat: number): [number, number] {
  return [lat, lng];
}

export function toWktPoint(lat: number, lng: number): string {
  return `POINT(${lng} ${lat})`;
}

export function toWktPolygon(ringLatLng: Array<[number, number]>): string {
  const coords = ringLatLng.map(([lat, lng]) => `${lng} ${lat}`).join(', ');
  return `POLYGON((${coords}))`;
}

/**
 * Haversine great-circle distance in meters (used for unit tests, fallbacks, and pure checks).
 */
export function haversineDistanceMeters(a: LatLng, b: LatLng): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinDLng * sinDLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function isValidLatLng(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}
