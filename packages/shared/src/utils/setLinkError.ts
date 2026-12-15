export type SetLinkFailure = 'offline' | 'error' | 'gone';

/** Classifies a failed set deep-link lookup: only a 404 means the set is gone; a 5xx or timeout is transient. */
export function classifySetLinkError(err: unknown): SetLinkFailure {
  const e = err as { isNetworkError?: boolean; status?: number } | null;
  if (e?.isNetworkError === true) return 'offline';
  return e?.status === 404 ? 'gone' : 'error';
}
