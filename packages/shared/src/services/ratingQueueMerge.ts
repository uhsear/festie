interface QueuedWrite { method?: string; url?: string; body?: unknown; idempotencyKey?: string }

const RATING_URL = /^\/ratings\/[^/]+$/;

const hasNote = (body: unknown): body is { note: unknown } => typeof body === 'object' && body !== null && 'note' in body;

/**
 * The write to store when `next` replaces `queued` in an offline queue. The server keeps its stored note
 * when a rating has none, but a queued note never reached it, so `next` must carry that note.
 */
export function keepQueuedNote<T extends QueuedWrite>(next: T, queued: QueuedWrite | undefined): T {
  if (next.method !== 'POST' || queued?.method !== 'POST') return next;
  if (!next.url || next.url !== queued.url || !RATING_URL.test(next.url)) return next;
  if (hasNote(next.body) || !hasNote(queued.body)) return next;
  const merged = { ...next, body: { ...(next.body as object), note: queued.body.note } };
  // `next` may have reached the server without the note. Its key would then replay that cached response.
  return next.idempotencyKey ? { ...merged, idempotencyKey: `${next.idempotencyKey}:note` } : merged;
}
