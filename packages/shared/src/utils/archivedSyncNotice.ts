import { ARCHIVED_SYNC_COPY } from '../constants/archivedSyncCopy';

/** A queued write the server refused with FESTIVAL_ARCHIVED and the queue dropped. */
export interface ArchivedDrop {
  clientId: string;
  /** Undefined when neither the refusal nor the request names a festival. */
  festivalId?: string;
}

const FESTIVAL_IN_URL = /\/festivals\/([^/?#]+)/;

/**
 * The festival a refused write belongs to: the id the server named in the refusal, else the one in the
 * request URL (/festivals/:id/...), else `body.festivalId`.
 */
export function archivedFestivalId(
  request: { url?: string; body?: unknown },
  err?: unknown,
): string | undefined {
  const refused = (err as { details?: { festivalId?: unknown } } | null)?.details?.festivalId;
  if (typeof refused === 'string' && refused) return refused;
  const fromUrl = request.url?.match(FESTIVAL_IN_URL)?.[1];
  if (fromUrl) {
    try {
      return decodeURIComponent(fromUrl);
    } catch {
      return fromUrl;
    }
  }
  const fromBody = (request.body as { festivalId?: unknown } | null | undefined)?.festivalId;
  return typeof fromBody === 'string' && fromBody ? fromBody : undefined;
}

/** One notice per festival, in the order each festival first appears. `nameOf` looks a name up by festival id. */
export function buildArchivedSyncNotices(
  drops: readonly ArchivedDrop[],
  nameOf: (festivalId: string) => string | undefined,
): string[] {
  const counts = new Map<string | undefined, number>();
  for (const drop of drops) counts.set(drop.festivalId, (counts.get(drop.festivalId) ?? 0) + 1);
  return [...counts].map(([festivalId, count]) =>
    ARCHIVED_SYNC_COPY.notice((festivalId && nameOf(festivalId)) || ARCHIVED_SYNC_COPY.unknownFestival, count),
  );
}
