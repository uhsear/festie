import { ARCHIVE_COPY } from '../constants/copy';
import { ApiClientError } from './apiError';

/** The error code of a write to an archived festival (409 from the server). */
export const FESTIVAL_ARCHIVED_CODE = 'FESTIVAL_ARCHIVED';

/** True when a call failed because the festival is archived and read-only. */
export function isFestivalArchivedError(err: unknown): boolean {
  return err instanceof ApiClientError && err.code === FESTIVAL_ARCHIVED_CODE;
}

/** The error a client write throws before it calls the server, when the festival on screen is already known to be archived. */
export function festivalArchivedError(): ApiClientError {
  return new ApiClientError(ARCHIVE_COPY.readOnly, 409, FESTIVAL_ARCHIVED_CODE);
}

type ArchivedListener = (festivalId: string | undefined) => void;
const listeners = new Set<ArchivedListener>();

/** Subscribe to "a write hit an archived festival". The festival store uses it to flip the festival on screen to read-only. */
export function onFestivalArchivedConflict(listener: ArchivedListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Called by the API client when a response carries FESTIVAL_ARCHIVED. `festivalId` is the festival the server refused the write for. */
export function noticeFestivalArchived(festivalId?: string): void {
  listeners.forEach((listener) => listener(festivalId));
}
