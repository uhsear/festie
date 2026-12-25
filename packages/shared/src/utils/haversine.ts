// The one distance the first page load of the web app needs (the live-share throttle). geo.ts re-exports it and holds the rest.

/** A latitude/longitude pair in decimal degrees. */
export interface Coord {
  latitude: number;
  longitude: number;
}

const EARTH_RADIUS_M = 6_371_000; // mean Earth radius in metres

export function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** True only when both fields are finite numbers (guards null coords / NaN). */
export function isValidCoord(c: Coord | null | undefined): c is Coord {
  return (
    !!c &&
    typeof c.latitude === 'number' &&
    typeof c.longitude === 'number' &&
    Number.isFinite(c.latitude) &&
    Number.isFinite(c.longitude)
  );
}

/**
 * Great-circle distance between two coords in METRES (haversine). Returns NaN if
 * either coord is invalid so callers can branch instead of rendering a bogus 0.
 */
export function haversineDistance(from: Coord | null | undefined, to: Coord | null | undefined): number {
  if (!isValidCoord(from) || !isValidCoord(to)) return NaN;
  const dLat = toRad(to.latitude - from.latitude);
  const dLng = toRad(to.longitude - from.longitude);
  const lat1 = toRad(from.latitude);
  const lat2 = toRad(to.latitude);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.sin(dLng / 2) * Math.sin(dLng / 2) * Math.cos(lat1) * Math.cos(lat2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}
