// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

// Venue geocoding for festivals: turns a free-text `location` such as
// "Tinker Field · Orlando, FL" into latitude/longitude, which the map uses as its
// fallback centre and the weather route needs.
//
// Provider: OpenStreetMap Nominatim. Its usage policy allows storing results
// (ODbL, credited by the map attribution) and asks for an identifying
// User-Agent and at most one request per second, so requests are serialised.
// Only admin festival saves and a one-time boot backfill call this.

import { createHash } from 'node:crypto';

import type { createLogger } from './logger.js';

type Log = ReturnType<typeof createLogger>;

const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
const USER_AGENT = 'Festie/1.0 (+https://festie.us; security@festie.us)';
const MIN_INTERVAL_MS = 1100;
const TIMEOUT_MS = 5000;

export interface VenueCoords {
  latitude: number;
  longitude: number;
  /** True when the match is a weak guess (see isWeakVenueMatch). The coordinates are kept either way. */
  guessed: boolean;
}

// Nominatim `addresstype` values for an area rather than a venue: the point is
// the area's centre, not the venue's gate.
const AREA_ADDRESS_TYPES = new Set([
  'country', 'state', 'region', 'province', 'state_district', 'county', 'municipality', 'city', 'town',
  'village', 'hamlet', 'city_district', 'district', 'borough', 'suburb', 'quarter', 'neighbourhood', 'postcode',
]);
// Below this `importance` Nominatim has little evidence for the place. Missing fields are not weak.
const WEAK_IMPORTANCE = 0.2;

/** A match is weak when it resolves to a whole area or to a place Nominatim ranks as obscure. */
export function isWeakVenueMatch(row: { addresstype?: string; importance?: number } | undefined): boolean {
  if (!row) return false;
  if (typeof row.addresstype === 'string' && AREA_ADDRESS_TYPES.has(row.addresstype)) return true;
  return typeof row.importance === 'number' && row.importance < WEAK_IMPORTANCE;
}

/**
 * Queries to try, most specific first: the whole location, then the venue name
 * alone (a venue's listed city is often wrong, e.g. SeatGeek Stadium is in
 * Bridgeview, not Chicago), then the town alone.
 */
export function venueQueries(location: string): string[] {
  const parts = location
    .split(/\s*[·•|]\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  const queries = [parts.join(', ')];
  if (parts.length > 1) queries.push(parts[0] ?? '', parts.slice(1).join(', '));
  return [...new Set(queries.filter(Boolean))];
}

type FetchLike = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{
  ok: boolean;
  status?: number;
  json(): Promise<unknown>;
}>;

export function createVenueGeocoder({ fetchImpl = fetch, log }: { fetchImpl?: FetchLike; log?: Log } = {}) {
  let queue: Promise<unknown> = Promise.resolve();
  let nextSlotAt = 0;

  async function search(q: string): Promise<VenueCoords | null> {
    // Claim the next free slot before waiting, so the spacing holds without a read-after-await.
    const now = Date.now();
    const startAt = Math.max(now, nextSlotAt);
    nextSlotAt = startAt + MIN_INTERVAL_MS;
    if (startAt > now) await new Promise((r) => setTimeout(r, startAt - now));
    const url = `${NOMINATIM_URL}?${new URLSearchParams({ q, format: 'jsonv2', limit: '1' })}`;
    const resp = await fetchImpl(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!resp.ok) throw new Error(`geocoder answered HTTP ${resp.status ?? 'error'}`);
    const rows = (await resp.json()) as Array<{ lat?: string; lon?: string; addresstype?: string; importance?: number }>;
    const latitude = Number(rows?.[0]?.lat);
    const longitude = Number(rows?.[0]?.lon);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
    if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
    return { latitude, longitude, guessed: isWeakVenueMatch(rows[0]) };
  }

  /** Resolve a festival location to coordinates, or null when nothing matches. Rejects when the lookup fails (network, timeout, HTTP error), so callers can tell a failure from a miss. */
  function geocodeVenue(location: string | null | undefined): Promise<VenueCoords | null> {
    const run = async () => {
      if (!location?.trim()) return null;
      for (const q of venueQueries(location)) {
        try {
          const hit = await search(q);
          if (hit) return hit;
        } catch (error: any) {
          log?.warn?.('venue geocode failed', { query: q, error: error?.message });
          throw error;
        }
      }
      return null;
    };
    const result = queue.then(run, run);
    queue = result.catch(() => null);
    return result;
  }

  return { geocodeVenue };
}

// A location Nominatim could not resolve is remembered this long, so each boot does not ask again.
// Only a definite miss is remembered. A failed lookup (network error, rate limit) is not, and it ends the pass,
// so an outage or a 429 does not hide the festival for a week. Saving the festival in the admin tools geocodes it again at once.
const MISS_TTL_SECONDS = 7 * 24 * 60 * 60;

const missKey = (location: string) => `geocode:miss:${createHash('sha256').update(location.trim().toLowerCase()).digest('hex')}`;

/**
 * One pass over festivals that have a location but no venue coordinates. Run once
 * at boot by the leader instance, so festivals saved before geocoding existed get
 * a map centre and weather. Requests are serialised by the geocoder (1 per second).
 * With Redis, a location that found nothing (not one that failed) is skipped on later boots until MISS_TTL_SECONDS pass.
 */
export async function backfillVenueCoords({ pool, geocodeVenue, redis, log, onUpdated }: any): Promise<number> {
  const { rows } = await pool.query(
    "SELECT id, location FROM festivals WHERE deleted_at IS NULL AND latitude IS NULL AND COALESCE(location, '') <> ''",
  );
  let filled = 0;
  for (const row of rows) {
    const key = missKey(row.location);
    if (redis && (await redis.get(key).catch(() => null))) continue;
    let coords;
    try {
      coords = await geocodeVenue(row.location);
    } catch (error: any) {
      log?.warn?.('venue backfill stopped: geocoder failed', { error: error?.message });
      break;
    }
    if (!coords) {
      if (redis) await redis.set(key, '1', 'EX', MISS_TTL_SECONDS).catch((error: any) => log?.warn?.('venue miss cache failed', { error: error?.message }));
      continue;
    }
    await pool.query('UPDATE festivals SET latitude = $1, longitude = $2 WHERE id = $3 AND latitude IS NULL', [
      coords.latitude,
      coords.longitude,
      row.id,
    ]);
    filled++;
  }
  if (filled) onUpdated?.();
  log?.info?.('venue backfill completed', { checked: rows.length, filled });
  return filled;
}
