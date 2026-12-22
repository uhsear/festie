import type { Response } from 'express';

import { isRetryableTxError } from '../db/connection.js';
import { ArtistError } from '../db/stores/artists.js';
import { ErrorCodes, sendError } from '../response.js';

/** The one answer for a failed artist route, admin or member. `what` completes "Failed to ..." and names the log line. */
export function createArtistErrorSender(log: { error: (message: string, meta: Record<string, unknown>) => void }) {
  return (res: Response, error: unknown, what: string) => {
    if (error instanceof ArtistError) {
      return sendError(res, error.status, error.message, ErrorCodes[error.code], error.details);
    }
    if ((error as NodeJS.ErrnoException)?.code === 'SPOTIFY_RATE_LIMITED') {
      return sendError(res, 503, 'Spotify is busy right now. Try again in a minute.', ErrorCodes.SPOTIFY_RATE_LIMITED);
    }
    // The database gave up on a deadlock or a serialization failure after the retries.
    if (isRetryableTxError(error)) {
      return sendError(res, 503, 'Festie is busy. Try again.', ErrorCodes.SERVICE_UNAVAILABLE);
    }
    log.error(what, { error: (error as NodeJS.ErrnoException)?.message });
    return sendError(res, 500, `Failed to ${what}`, ErrorCodes.INTERNAL_ERROR);
  };
}
