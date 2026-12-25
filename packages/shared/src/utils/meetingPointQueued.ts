// What the crew store needs on the first page load. meetingPointEdit.ts re-exports it.
import type { CrewMeetingPoint, UpdateCrewMeetingPointRequest } from '../types/domain';
import { mergeMeetingPointEdit } from './writeOutcome';

/**
 * The row to show while an edit waits in the offline queue. A time or repeat change also moves `expires_at`,
 * by the server's rule (lib/meeting-point-expiry.ts), or the old expiry would file the point under Past.
 */
export function queuedMeetingPointEdit(point: CrewMeetingPoint, edit: UpdateCrewMeetingPointRequest): CrewMeetingPoint {
  const row = mergeMeetingPointEdit(point, edit);
  if (edit.meetAt === undefined && edit.recursDaily === undefined) return row;
  const expires = row.meet_at && !row.recurs_daily ? new Date(Date.parse(row.meet_at) + 30 * 60_000).toISOString() : null;
  return { ...row, expires_at: expires };
}
