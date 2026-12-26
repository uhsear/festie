import { MANAGE_ACTIVITY_COPY as COPY } from '../constants/manageActivityCopy';
import type { ManageActivityEntry } from '../services/organizer';

// How web and mobile lay out the organizer Activity list.

/** The festival or organization an entry names; a Festie row carries no details. */
export const activityTargetName = (entry: ManageActivityEntry): string => {
  const name = entry.details?.name;
  return typeof name === 'string' ? name : '';
};

const dayKey = (ms: number) => new Date(ms).toDateString();

/** "Today", "Yesterday" or the date, in the viewer's zone (an entry names no festival, so no festival zone applies). */
const dayHeading = (ms: number, now: number) => {
  if (dayKey(ms) === dayKey(now)) return COPY.today;
  if (dayKey(ms) === dayKey(now - 86_400_000)) return COPY.yesterday;
  return new Date(ms).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
};

export const activityTime = (ms: number) =>
  new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });

/** Runs of entries under one day heading, in the order given. `ms` is NaN for an unreadable date. The inbox uses it too. */
export function groupActivityByDay<T extends { createdAt: string }>(entries: readonly T[], now = Date.now()) {
  const groups: { heading: string; items: { entry: T; ms: number }[] }[] = [];
  for (const entry of entries) {
    const ms = Date.parse(entry.createdAt);
    const heading = Number.isNaN(ms) ? COPY.earlier : dayHeading(ms, now);
    const last = groups[groups.length - 1];
    if (last?.heading === heading) last.items.push({ entry, ms });
    else groups.push({ heading, items: [{ entry, ms }] });
  }
  return groups;
}
