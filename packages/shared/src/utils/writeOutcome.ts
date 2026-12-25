// The parts of crew write honesty that the stores, the toast and the offline banner need on the first page load.
// crewWrites.ts re-exports them and holds the rest, which loads with the crew screens.
import type { CrewMeetingPoint, UpdateCrewMeetingPointRequest } from '../types';
import { pluralize } from './format';

export type WriteOutcome = 'sent' | 'queued';

/**
 * api.ts returns a synthetic `{ ..., _optimistic: true }` result when it queued
 * the write instead of sending it. Anything else came back from the server.
 */
export function writeOutcomeOf(result: unknown): WriteOutcome {
  return result != null && typeof result === 'object' && (result as { _optimistic?: unknown })._optimistic === true
    ? 'queued'
    : 'sent';
}

/**
 * Words for the offline status row, with the queued count in the sentence (not a bare number). They name what the queue
 * takes: account and organizer edits are never queued, so "changes" would promise too much. Keep them short: with large
 * text on a small phone every line of this bar takes space from the page.
 */
export function offlineBarText(pending: number): string {
  return pending > 0
    ? `Offline, ${pluralize(pending, 'change')} waiting. They send when you reconnect.`
    : 'Offline, showing your saved schedule. Picks and crew changes send later.';
}

/** What a screen reader says for that row. Without the count, so each new change is not another announcement. */
export const OFFLINE_SPOKEN_COPY = 'No connection. Picks and crew changes send when you reconnect.';

/** Words for the failed bar. While offline it keeps the offline state and the waiting count, so Retry is not misleading. */
export function failedBarText(failed: number, offline: boolean, pending: number): string {
  const base = `${pluralize(failed, 'change')} couldn't sync`;
  if (!offline) return base;
  return pending > 0 ? `${base}. You're offline, ${pending} waiting` : `${base}. You're offline`;
}

/** The row with an edit applied. Only the keys the request holds change; the server's own fields keep their old values. */
export function mergeMeetingPointEdit(point: CrewMeetingPoint, edit: UpdateCrewMeetingPointRequest): CrewMeetingPoint {
  return {
    ...point,
    ...(edit.label !== undefined ? { label: edit.label } : {}),
    ...(edit.location !== undefined ? { location: edit.location } : {}),
    ...(edit.type !== undefined ? { type: edit.type } : {}),
    ...(edit.meetAt !== undefined ? { meet_at: edit.meetAt } : {}),
    ...(edit.stageReference !== undefined ? { stage_reference: edit.stageReference } : {}),
    ...(edit.latitude !== undefined ? { latitude: edit.latitude } : {}),
    ...(edit.longitude !== undefined ? { longitude: edit.longitude } : {}),
    ...(edit.recursDaily !== undefined ? { recurs_daily: edit.recursDaily } : {}),
  };
}

/**
 * How long a delete stays undoable before the API call is made. Long enough for a keyboard or
 * screen-reader user to reach the Undo control (WCAG 2.2.1); the pending delete waits the same time.
 */
export const UNDO_WINDOW_MS = 15_000;
