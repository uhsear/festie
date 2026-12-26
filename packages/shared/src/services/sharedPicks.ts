import { ApiClientError, getApiBase } from './api';
import type { FestivalSet, Priority, Stage } from '../types/domain';
import { isRecord } from '../utils/isRecord';

export interface SharedPicksPayload {
  username: string;
  festivalName: string;
  festivalId: string;
  picks: Record<string, Priority>;
  festival: {
    stages: Stage[];
    days: Array<{ label?: string; date?: string; sets: FestivalSet[] }>;
    b2bSeparator?: string | null;
  };
}

export function sharedPicksJsonUrl(ref: string, apiBase?: string): string {
  const path = ref.split('/').map(encodeURIComponent).join('/');
  return `${(apiBase ?? getApiBase()).replace(/\/api\/v1\/?$/, '')}/s/${path}/json`;
}

const isText = (v: unknown): v is string => typeof v === 'string';
const isOptionalText = (v: unknown) => v === undefined || isText(v);

/** A JSON object, without a `__proto__` key: a later copy could make that key the prototype. */
function isSafeRecord(v: unknown): v is Record<string, unknown> {
  if (!isRecord(v)) return false;
  delete v['__proto__'];
  return true;
}

const isItemList = (v: unknown) => Array.isArray(v) && v.every((item) => isSafeRecord(item) && isText(item.id));
const isDay = (v: unknown) => isRecord(v) && isOptionalText(v.label) && isOptionalText(v.date) && isItemList(v.sets);
const isPriority = (v: unknown) => v === 'must' || v === 'want-to-see' || v === 'maybe';

/** The payload with only its known fields, or null when a field has the wrong shape. Stages and sets keep their extra fields. */
function parseSharedPicks(body: unknown): SharedPicksPayload | null {
  if (!isRecord(body) || !isSafeRecord(body.picks) || !isRecord(body.festival)) return null;
  const { username, festivalName, festivalId, picks } = body;
  const { stages, days, b2bSeparator } = body.festival;
  if (!isText(username) || !isText(festivalName) || !isText(festivalId)) return null;
  if (!Object.values(picks as object).every(isPriority)) return null;
  if (!isItemList(stages) || !Array.isArray(days) || !days.every(isDay)) return null;
  if (b2bSeparator !== null && !isOptionalText(b2bSeparator)) return null;
  const festival = { stages, days: days.map(({ label, date, sets }) => ({ label, date, sets })), b2bSeparator };
  return { username, festivalName, festivalId, picks, festival } as SharedPicksPayload;
}

/** Public, unauthenticated read of a friend's shared picks. Validates the payload before returning it. */
export async function fetchSharedPicks(ref: string): Promise<SharedPicksPayload> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);
  try {
    let response: Response;
    try {
      response = await fetch(sharedPicksJsonUrl(ref), { signal: controller.signal, credentials: 'omit' });
    } catch (err) {
      const aborted = err instanceof Error && err.name === 'AbortError';
      throw new ApiClientError(
        aborted ? 'Request timed out' : err instanceof Error ? err.message : 'Network request failed',
        0,
        undefined,
        undefined,
        true,
      );
    }
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      const info = body?.error ?? {};
      throw new ApiClientError(info.message || response.statusText || 'Request failed', response.status, info.code);
    }
    const payload = parseSharedPicks(body?.data ?? body);
    if (!payload) throw new ApiClientError("This link can't be read.", 0, 'INVALID_INPUT');
    return payload;
  } finally {
    clearTimeout(timeoutId);
  }
}
