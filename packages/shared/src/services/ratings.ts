import { api } from './api';
import { isApiClientError } from './errors';
import { readQueueRaw } from './offlineQueue';
import { getOfflineQueue } from './offlineQueueRegistry';
import { cache, mine, type MyRating } from './ratingsMemory';
import { useFestivalDataStore } from '../stores/festivalDataStore';
import { useUIStore } from '../stores/uiStore';
import type { CrewWrapResponse } from '../types/crewWrap';
import type { LifetimeResponse, WrapResponse } from '../types/wrap';

export { clearRatingsCache } from './ratingsMemory';

export interface CrowdRating { avg: number; count: number }
export interface CrewRating { userId: string; username: string; rating: number }

const TTL_MS = 5 * 60 * 1000;
const MAX_PAGES = 20;
const PAGE_LIMIT = 100;

interface RatingsPage<T> { ratings: T[]; nextCursor: string | null }

async function fetchAllPages<T>(basePath: string): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const qs = `limit=${PAGE_LIMIT}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const res: RatingsPage<T> = await api.get<RatingsPage<T>>(`${basePath}?${qs}`);
    items.push(...(res.ratings ?? []));
    cursor = res.nextCursor ?? null;
    if (!cursor) break;
  }
  return items;
}

/** One request chain per key per 5 minutes. A failed chain is dropped so the next call retries. */
function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.promise as Promise<T>;
  const promise = load();
  cache.set(key, { at: Date.now(), promise });
  promise.catch(() => {
    if (cache.get(key)?.promise === promise) cache.delete(key);
  });
  return promise;
}

export function fetchCrowdRatings(festivalId: string): Promise<Map<string, CrowdRating>> {
  const path = `/ratings/festival/${encodeURIComponent(festivalId)}/all`;
  return cached(path, async () => {
    const rows = await fetchAllPages<{ setId: string; avgRating: number | string; totalRatings: number | string }>(path);
    return new Map(rows.map((r) => [r.setId, { avg: Number(r.avgRating), count: Number(r.totalRatings) }]));
  });
}

export function fetchCrewRatings(crewId: string, festivalId: string): Promise<Map<string, CrewRating[]>> {
  const path = `/ratings/crew/${encodeURIComponent(crewId)}/festival/${encodeURIComponent(festivalId)}`;
  return cached(path, async () => {
    const rows = await fetchAllPages<{ setId: string; userId: string; username: string; rating: number }>(path);
    const bySet = new Map<string, CrewRating[]>();
    for (const r of rows) {
      const list = bySet.get(r.setId) ?? [];
      list.push({ userId: r.userId, username: r.username, rating: r.rating });
      bySet.set(r.setId, list);
    }
    return bySet;
  });
}

interface FestivalRating { setId: string; rating: number; note?: string | null }

const CLEARED: MyRating = { rating: null, note: '' };

let writes = 0;

function saveWrite({ saved, unsent, savedAt }: typeof mine, setId: string, write: MyRating): void {
  saved.set(setId, { ...saved.get(setId), ...write });
  unsent.delete(setId);
  savedAt.set(setId, ++writes);
}

const inFestival = (write: MyRating, festivalId?: string): MyRating => (festivalId ? { ...write, festivalId } : write);

const RATE_ID = 'rate-';
const ratingKey = (setId: string) => ({ clientId: `${RATE_ID}${setId}` });

let watching = false;

/** When the server refuses a queued write, or it expires, the saved rating counts again. Starts with the first queued one. */
function watchRefusals(): void {
  if (watching) return;
  watching = true;
  useUIStore.subscribe(({ failedSync }, prev) => {
    if (failedSync === prev.failedSync) return;
    for (const f of failedSync) {
      if (f.clientId.startsWith(RATE_ID) && !prev.failedSync.includes(f)) mine.unsent.delete(f.clientId.slice(RATE_ID.length));
    }
  });
}

/** Read `unsent` from the phone queue, which outlives a restart. What has left the queue and was not refused is saved. */
async function syncUnsent(memory: typeof mine): Promise<void> {
  const { unsent } = memory;
  const before = [...unsent];
  const queue = await readQueueRaw().catch(() => null);
  if (!queue) return;
  const queued = new Map(
    queue
      .filter((q) => q.clientId.startsWith(RATE_ID))
      .map((q) => [q.clientId.slice(RATE_ID.length), q.method === 'DELETE' ? CLEARED : (q.body as MyRating)]),
  );
  for (const [setId, write] of before) {
    if (!queued.has(setId) && unsent.get(setId) === write) saveWrite(memory, setId, write);
  }
  if (queued.size > 0) watchRefusals();
  // The queue does not store the festival.
  for (const [setId, write] of queued) unsent.set(setId, inFestival(write, unsent.get(setId)?.festivalId));
}

export async function fetchFestivalRatings(festivalId: string): Promise<FestivalRating[]> {
  const memory = mine;
  if (!getOfflineQueue()) await syncUnsent(memory);
  const { saved, savedAt } = memory;
  const startedAt = writes;
  const res = await api.get<{ ratings: FestivalRating[] }>(`/ratings/festival/${encodeURIComponent(festivalId)}`);
  const ratings = Array.isArray(res) ? res : res?.ratings || [];
  // A write that finished during the read is newer than its answer.
  const isNewer = (setId: string) => (savedAt.get(setId) ?? 0) > startedAt;
  for (const [setId, r] of saved) if (!isNewer(setId) && (r.festivalId ?? festivalId) === festivalId) saved.delete(setId);
  for (const { setId, rating, note } of ratings) if (!isNewer(setId)) saved.set(setId, { rating, note, festivalId });
  return ratings;
}

/** Your rating of a set as last read, saved or queued. Call it after fetchFestivalRatings, whether that worked or not. */
export function lastKnownRating(setId: string): MyRating {
  return { rating: null, ...mine.saved.get(setId), ...mine.unsent.get(setId) };
}

/** Remember a write once the api layer has sent or queued it. A refused one throws first. */
async function remembered<T>(setId: string, write: MyRating, send: Promise<T>): Promise<T> {
  const memory = mine;
  const res = await send;
  const next = { ...memory.unsent.get(setId), ...write };
  if ((res as { _optimistic?: boolean } | undefined)?._optimistic) {
    watchRefusals();
    memory.unsent.set(setId, next);
  } else {
    saveWrite(memory, setId, next);
  }
  return res;
}

// The api layer queues these offline; the clientId collapses repeated toggles of one set into one replayed call.
// Pass the festival when you know it: without it, a read of another festival forgets the rating.
export const rateSet = (setId: string, rating: number, note?: string, festivalId?: string) => {
  const body = { rating, ...(note !== undefined ? { note } : {}) };
  const send = () => api.post(`/ratings/${encodeURIComponent(setId)}`, body, ratingKey(setId));
  return remembered(setId, inFestival(body, festivalId), sendAsMember(setId, send));
};

export const clearSetRating = (setId: string, festivalId?: string) =>
  remembered(setId, inFestival(CLEARED, festivalId), api.delete(`/ratings/${encodeURIComponent(setId)}`, ratingKey(setId)));

/** The wrap payload; `crewId` adds the crew context (the crew tab and `crewAlso` counts). */
export const fetchWrap = (festivalId: string, crewId?: string | null) =>
  api.get<WrapResponse>(`/ratings/wrap/${encodeURIComponent(festivalId)}${crewId ? `?crewId=${encodeURIComponent(crewId)}` : ''}`);

export const fetchCrewWrap = (crewId: string, festivalId: string) =>
  api.get<CrewWrapResponse>(`/ratings/crew-wrap/${encodeURIComponent(crewId)}/${encodeURIComponent(festivalId)}`);

export const fetchLifetime = () => api.get<LifetimeResponse>('/ratings/lifetime');

/** Which festival a set belongs to; the set-link deep-link flow uses it to switch festivals. */
export const locateSet = (setId: string) =>
  api.get<{ festivalId: string }>(`/festivals/locate-set/${encodeURIComponent(setId)}`);

/**
 * Send a mark or a rating of a set. The server answers 404 to a person who never joined the festival, so this joins it, as
 * a first pick does, and sends once more. A set the person may not see cannot be located either, and that 404 is the answer.
 */
export async function sendAsMember<T>(setId: string, send: () => Promise<T>): Promise<T> {
  try {
    return await send();
  } catch (err) {
    if (!isApiClientError(err) || err.status !== 404) throw err;
  }
  const { festivalId } = await locateSet(setId);
  await useFestivalDataStore.getState().joinFestival(festivalId);
  return send();
}
