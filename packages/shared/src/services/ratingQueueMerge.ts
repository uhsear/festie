interface QueuedWrite { method?: string; url?: string; body?: unknown; idempotencyKey?: string }
interface InterestBody { interestAdd?: string[]; interestRemove?: string[]; interestPriority?: Record<string, string> }

const RATING_URL = /^\/ratings\/[^/]+$/;
export const CREW_STATUS_URL = /^\/crews\/[^/]+\/status$/;

const hasNote = (body: unknown): body is { note: unknown } => typeof body === 'object' && body !== null && 'note' in body;

type StatusBody = { position?: { capturedAt?: string } | null; capturedAt?: string } | undefined;

/**
 * The position that a crew status without one must carry. It moves with the time it was captured, or the
 * server would date it on arrival.
 */
function unsentPosition(next: QueuedWrite, queued: QueuedWrite): object | null {
  if (next.method !== 'PUT' || !CREW_STATUS_URL.test(next.url!)) return null;
  const unsent = queued.body as StatusBody;
  const capturedAt = unsent?.position?.capturedAt ?? unsent?.capturedAt;
  if ((next.body as StatusBody)?.position || !unsent?.position || !capturedAt) return null;
  return { position: { ...unsent.position, capturedAt } };
}

/** The note that a rating without one must carry: the queued one, or '' after a queued DELETE. */
function unsentNote(next: QueuedWrite, queued: QueuedWrite): object | null {
  if (next.method !== 'POST' || !RATING_URL.test(next.url!)) return null;
  const unsent = queued.method === 'DELETE' ? { note: '' } : queued.body;
  return hasNote(next.body) || !hasNote(unsent) ? null : { note: unsent.note };
}

/**
 * The priority that a new mark must carry after a queued un-mark of the same act, or after a write that already
 * carries that reset. Want is how the apps read a mark without one.
 */
function unsentUnmark(next: QueuedWrite, queued: QueuedWrite): object | null {
  const { interestAdd = [], interestPriority } = (next.body ?? {}) as InterestBody;
  const { interestRemove = [], interestPriority: queuedPriority } = (queued.body ?? {}) as InterestBody;
  const again = interestAdd.filter((id) => interestRemove.includes(id) || queuedPriority?.[id] === 'want-to-see');
  if (interestPriority || again.length === 0) return null;
  return { interestPriority: Object.fromEntries(again.map((id) => [id, 'want-to-see'])) };
}

/**
 * The write to store when `next` replaces `queued` in an offline queue. The server keeps its stored note
 * when a rating has none, its stored mark when an act is added again, and its stored position when a crew
 * status has none. The queued note, DELETE, un-mark or position never reached it, so `next` must carry what
 * that write would have changed.
 */
export function mergeWithQueued<T extends QueuedWrite>(next: T, queued: QueuedWrite | undefined): T {
  if (!queued || !next.url || next.url !== queued.url) return next;
  const unsent = unsentNote(next, queued) ?? unsentPosition(next, queued) ?? unsentUnmark(next, queued);
  if (!unsent) return next;
  const merged = { ...next, body: { ...(next.body as object), ...unsent } };
  // `next` may have reached the server without this. Its key would then replay that cached response.
  return next.idempotencyKey ? { ...merged, idempotencyKey: `${next.idempotencyKey}:note` } : merged;
}
