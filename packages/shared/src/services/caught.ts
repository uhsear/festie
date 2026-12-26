import { api } from './api';
import { sendAsMember } from './ratings';

/**
 * Mark a set as seen (true), skipped (false) or unknown (null). Any set, picked or not; the first mark joins the festival.
 * Queues offline; the deterministic clientId collapses repeated taps on one set.
 */
export function markCaught(setId: string, caught: boolean | null, userId: string): Promise<unknown> {
  return sendAsMember(setId, () =>
    api.put(
      `/ratings/${setId}/caught`,
      { caught },
      { clientId: `caught-${userId}-${setId}`, offlineLabel: 'Mark a set as seen' },
    ),
  );
}
