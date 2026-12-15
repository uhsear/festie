import { COPY } from '../constants/copy';
import { mapErrorToUserMessage } from '../services/errors';

/** Matches the `ApiClientError` shape from `@festie/shared/services/api`. */
interface ApiErrorLike {
  status: number;
  code?: string;
  isNetworkError?: boolean;
}

export type ErrorKind = 'network' | 'update' | 'not-found' | 'rate-limited' | 'server' | 'generic';

export interface ErrorPresentation {
  heading: string;
  description: string;
}

export interface DescribeErrorOptions {
  /** True when the device has no connection (web `navigator.onLine === false`, mobile `offlineMode`). */
  offline?: boolean;
}

function isApiError(err: unknown): err is Error & ApiErrorLike {
  return err instanceof Error && typeof (err as unknown as ApiErrorLike).status === 'number';
}

/** A failed lazy route chunk: the browser caches the rejected import, so only a reload can recover. */
function isChunkLoadError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return /dynamically imported module|Importing a module script failed|Loading chunk|ChunkLoadError/i.test(
    `${error.name} ${error.message}`,
  );
}

function classifyError(error: unknown, offline: boolean): ErrorKind {
  // Before the TypeError branch below: Chromium words a missing chunk as "Failed to fetch ...".
  if (isChunkLoadError(error) && !offline) return 'update';

  if (isApiError(error)) {
    if (error.isNetworkError || error.status === 0) return 'network';
    if (error.status === 404) return 'not-found';
    if (error.status === 429) return 'rate-limited';
    if (error.status >= 500) return 'server';
  }

  // Raw fetch / network failures (no response received)
  if (
    error instanceof TypeError &&
    /fetch|network|Failed to fetch|NetworkError|Load failed/.test(error.message)
  ) {
    return 'network';
  }

  return offline ? 'network' : 'generic';
}

function presentationFor(kind: ErrorKind, error: unknown, offline: boolean): ErrorPresentation {
  const errorId = isApiError(error) && error.code ? error.code : undefined;

  switch (kind) {
    case 'network':
      // Status 0 also means the server is unreachable while the device is online.
      return offline
        ? {
            heading: "You're offline",
            description: 'Check your connection and try again. Your data is safe; we’ll sync it when you reconnect.',
          }
        : {
            heading: "Can't reach Festie",
            description: 'Check your connection and try again. Your data is safe; we’ll sync it when we reconnect.',
          };
    case 'update':
      return {
        heading: 'Festie was updated',
        description: 'A new version is available. Reload to continue.',
      };
    case 'not-found':
      return { heading: COPY.notFound.title, description: COPY.notFound.description };
    case 'rate-limited':
      return {
        heading: 'Too many requests',
        description: mapErrorToUserMessage(error, 'Too many tries. Wait a moment and try again.'),
      };
    case 'server':
      return {
        heading: 'Server error',
        description: errorId
          ? `Our server hit an error (ref: ${errorId}). Try again shortly.`
          : 'Our server hit an error. Try again shortly.',
      };
    case 'generic':
    default:
      return {
        heading: 'Something broke',
        description: 'Try again. If it keeps happening, reload the page.',
      };
  }
}

/**
 * Classify `error` and return the copy to show for it. Never includes the raw
 * `error.message`, so a boundary can render it without leaking internals.
 * Shared by the web and mobile error boundaries so both say the same thing.
 */
export function describeError(
  error: unknown,
  { offline = false }: DescribeErrorOptions = {},
): ErrorPresentation & { kind: ErrorKind } {
  const kind = classifyError(error, offline);
  return { kind, ...presentationFor(kind, error, offline) };
}
