import type { NOTIFICATION_TYPE_CHANNEL } from '../constants/notificationRouting';
import type { InboxItem } from '../stores/inboxStore';
import type { FestivalAnnouncement } from '../types/announcement';
import type { Crew, CrewMember } from '../types/domain';
import { crewMemberName } from './polls';
import { formatSpan } from './formatSpan';

// What an inbox row starts with and how old it is. Web and mobile both draw it.

type NotificationType = keyof typeof NOTIFICATION_TYPE_CHANNEL;

/** The names of the shared signs. `flag` is Festie's own flag. */
export type InboxSignName =
  | 'bell'
  | 'calendar-days'
  | 'car'
  | 'circle-alert'
  | 'clock'
  | 'flag'
  | 'megaphone'
  | 'users'
  | 'vote'
  | 'wallet';

export interface InboxSign {
  name: InboxSignName;
  tone?: 'danger' | 'warning';
}

const SIGNS: Record<NotificationType, InboxSign> = {
  crew_sos: { name: 'circle-alert', tone: 'danger' },
  crew_update: { name: 'users' },
  crew_reformed: { name: 'users' },
  crew_meeting_point: { name: 'flag' },
  crew_poll: { name: 'vote' },
  crew_money: { name: 'wallet' },
  crew_ride: { name: 'car' },
  crew_nudge: { name: 'users' },
  set_reminder: { name: 'bell' },
  schedule_change: { name: 'clock', tone: 'warning' },
  festival_announcement: { name: 'megaphone' },
  lineup_drop: { name: 'calendar-days' },
  days_out: { name: 'calendar-days' },
  set_times_out: { name: 'clock' },
  wrap_ready: { name: 'flag' },
  rate_prompt: { name: 'calendar-days' },
};

// Money news comes as a crew update; only its link tells it apart.
const isMoney = (item: InboxItem) => item.type === 'crew_money' || /[?&]tab=money\b/.test(item.data.deepLink ?? '');

/** The sign of a row about a thing. Null for a kind of news this version does not know. */
export function inboxRowSign(item: InboxItem, urgent = false): InboxSign | null {
  if (urgent) return SIGNS.crew_sos;
  if (isMoney(item)) return SIGNS.crew_money;
  return Object.hasOwn(SIGNS, item.type) ? SIGNS[item.type as NotificationType] : null;
}

const PERSON_NEWS = new Set(['crew_update', 'crew_meeting_point', 'crew_nudge', 'crew_poll', 'crew_ride']);

// "New poll: Where?" names nobody, also when a member is called "New".
const NEW_POLL = 'New poll: ';

/**
 * The member a crew row is about: the one whose name its message starts with. The server sends no id, so the members
 * must be those of the same crew, and two members with one name give nobody. News of a member's picks names only the
 * festival, because all their crews there get it: then the crew must be of that festival.
 */
export function inboxRowPerson<M extends Pick<CrewMember, 'name' | 'username'>>(
  item: InboxItem,
  members: readonly M[],
  crew: Pick<Crew, 'id' | 'festivalId'> | null | undefined,
): M | null {
  if (!crew || !PERSON_NEWS.has(item.type) || isMoney(item) || item.body.startsWith(NEW_POLL)) return null;
  const { crewId, festivalId } = item.data;
  if (crewId ? crewId !== crew.id : !festivalId || festivalId !== crew.festivalId) return null;
  const named = members
    .filter((m) => (m.name || m.username) && item.body.startsWith(`${crewMemberName(m)} `))
    .sort((a, b) => crewMemberName(b).length - crewMemberName(a).length);
  const [first, second] = named;
  if (!first || (second && crewMemberName(second) === crewMemberName(first))) return null;
  return first;
}

/** True while an urgent announcement still shows as a banner. The row itself does not carry its importance. */
export function isUrgentInboxItem(item: InboxItem, announcements: readonly FestivalAnnouncement[]): boolean {
  return (
    item.type === 'festival_announcement' &&
    announcements.some(
      (a) => a.severity === 'urgent' && a.festivalId === item.data.festivalId && a.title === item.title && a.body === item.body,
    )
  );
}

/** Age at the end of a row: "now", "4 min", "3 h", "6 d". */
export function inboxAge(ms: number, now = Date.now()): string {
  const min = Math.floor((now - ms) / 60_000);
  if (!(min >= 1)) return 'now';
  if (min < 60) return formatSpan(min);
  const hours = Math.floor(min / 60);
  return hours < 24 ? formatSpan(hours * 60) : `${Math.floor(hours / 24)} d`;
}

/** The same age as a sentence for screen readers: "just now", "4 min ago". */
export const inboxAgo = (age: string): string => (age === 'now' ? 'just now' : `${age} ago`);
