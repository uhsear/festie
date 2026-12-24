interface QueuedWrite { method?: string; url?: string; body?: unknown; idempotencyKey?: string }

const RATING_URL = /^\/ratings\/[^/]+$/;
const CREW_STATUS_URL = /^\/crews\/[^/]+\/status$/;

const hasNote = (body: unknown): body is { note: unknown } => typeof body === 'object' && body !== null && 'note' in body;

type StatusBody = { position?: { capturedAt?: string } | null; capturedAt?: string } | undefined;

/**
 * The server keeps its stored position when a crew status has none, but a queued one never reached it, so
 * `next` must carry it. It moves with the time it was captured, or the server would date it on arrival.
 */
function keepQueuedPosition<T extends QueuedWrite>(next: T, queued: QueuedWrite): T {
  if (!next.url || next.url !== queued.url || !CREW_STATUS_URL.test(next.url)) return next;
  const unsent = queued.body as StatusBody;
  const capturedAt = unsent?.position?.capturedAt ?? unsent?.capturedAt;
  if ((next.body as StatusBody)?.position || !unsent?.position || !capturedAt) return next;
  const merged = { ...next, body: { ...(next.body as object), position: { ...unsent.position, capturedAt } } };
  return next.idempotencyKey ? { ...merged, idempotencyKey: `${next.idempotencyKey}:position` } : merged;
}

/**
 * The write to store when `next` replaces `queued` in an offline queue. The server keeps its stored note
 * when a rating has none, but a queued note never reached it, so `next` must carry that note. A queued
 * DELETE never reached it either, so `next` must clear the stored note that went with the old rating.
 * A crew status keeps a queued position the same way.
 */
export function keepQueuedNote<T extends QueuedWrite>(next: T, queued: QueuedWrite | undefined): T {
  if (next.method === 'PUT' && queued) return keepQueuedPosition(next, queued);
  if (next.method !== 'POST' || !queued) return next;
  if (!next.url || next.url !== queued.url || !RATING_URL.test(next.url)) return next;
  const unsent = queued.method === 'DELETE' ? { note: '' } : queued.body;
  if (hasNote(next.body) || !hasNote(unsent)) return next;
  const merged = { ...next, body: { ...(next.body as object), note: unsent.note } };
  // `next` may have reached the server without the note. Its key would then replay that cached response.
  return next.idempotencyKey ? { ...merged, idempotencyKey: `${next.idempotencyKey}:note` } : merged;
}
