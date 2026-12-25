/**
 * guideRoute.ts: the one way into "Guide me". Every button gives a place key, and the route reads it back. The links from
 * before the guide (`/compass?mpId=`, `?peer=`, `?label=&latitude=&longitude=`) still work.
 */
import type { Coord } from '@festie/shared/utils';
import type { AmenityType } from '@festie/shared/types';

export const GUIDE_PATH = '/compass';

/** What the guide starts with: a key of guideTargets(), a point that has no key, or null for "Where to?". */
export type GuideStart = { key: string } | { name: string; coord: Coord } | null;

type Params = Readonly<Record<string, string | string[] | undefined>>;

const KEY = /^(?:mp|peer|sos|stage|amenity|zone|near):./;
const NEAR = 'near:';

/** `key` is a GuidePlace key, or `near:<type>` for the nearest place of a type. */
export function guideHref(key: string): { pathname: string; params: Record<string, string> } {
  return { pathname: GUIDE_PATH, params: { to: key } };
}

/** The type of a `near:` key, else null. The guide works it out one time, with the first position. */
export const nearType = (key: string): AmenityType | null => (key.startsWith(NEAR) ? (key.slice(NEAR.length) as AmenityType) : null);

const text = (v: Params[string]): string => ((Array.isArray(v) ? v[0] : v) ?? '').trim();

function within(value: string, most: number): number | null {
  const n = value === '' ? NaN : Number(value);
  return Math.abs(n) <= most ? n : null;
}

/** A broken link opens "Where to?" and never points somewhere. */
export function readGuideStart(params: Params): GuideStart {
  const to = text(params.to);
  if (KEY.test(to)) return { key: to };
  const latitude = within(text(params.latitude), 90);
  const longitude = within(text(params.longitude), 180);
  if (latitude !== null && longitude !== null) return { name: text(params.label) || 'Meeting point', coord: { latitude, longitude } };
  const [peer, mpId] = [text(params.peer), text(params.mpId)];
  if (peer) return { key: `peer:${peer}` };
  return mpId ? { key: `mp:${mpId}` } : null;
}
