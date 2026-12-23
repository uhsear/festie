import type {
  AdminAnnouncement,
  AnnouncementScreen,
  AnnouncementStatus,
  FestivalAnnouncement,
} from '../types/announcement';
import type { PushTarget } from './pushTarget';

/** Order used by the admin "Opens" select. */
export const ANNOUNCEMENT_SCREENS: readonly AnnouncementScreen[] = [
  'home',
  'map',
  'timeline',
  'picks',
  'festival-mode',
  'crew',
];

export function announcementWebPath(screen: AnnouncementScreen): string {
  return screen === 'home' ? '/' : `/${screen}`;
}

export function announcementTarget(a: { screen: AnnouncementScreen; festivalId: string }): PushTarget {
  if (a.screen === 'home') return { kind: 'festival', festivalId: a.festivalId };
  if (a.screen === 'crew') return { kind: 'crew' };
  return { kind: 'screen', screen: a.screen };
}

/** Items are newest first. Urgent wins over newer info. */
export function pickBannerAnnouncement(
  items: FestivalAnnouncement[],
  dismissed: readonly string[],
): FestivalAnnouncement | null {
  const open = items.filter((i) => !dismissed.includes(i.id));
  return open.find((i) => i.severity === 'urgent') ?? open[0] ?? null;
}

const LATE_MS = 30 * 60 * 1000;

export function announcementStatus(a: AdminAnnouncement): AnnouncementStatus {
  if (a.cancelledAt) {
    const late = !a.sentAt && Date.parse(a.sendAt) < Date.parse(a.cancelledAt) - LATE_MS;
    return late ? 'expired' : 'cancelled';
  }
  return a.sentAt ? 'sent' : 'scheduled';
}

export const ANNOUNCEMENT_TITLE_MAX = 80;
export const ANNOUNCEMENT_BODY_MAX = 200;
/** A scheduled time this close to now goes out almost at once, so it asks for the same confirmation as Send now. */
export const ANNOUNCEMENT_SOON_MS = 5 * 60_000;
const BANNER_MS = 24 * 60 * 60 * 1000;

/** Why Send is off, in words, or null when the form can go. */
export function announcementBlockReason(f: {
  loadFailed: boolean;
  title: string;
  message: string;
  when: 'now' | 'later';
  sendAtIso: string | null;
}): string | null {
  if (f.loadFailed) return 'Reload the list first.';
  if (f.title.trim() === '') return 'Add a title.';
  if (f.message.trim() === '') return 'Add a message.';
  if (f.when === 'later' && f.sendAtIso === null) return 'Pick a send time.';
  return null;
}

/** ISO instant for a local `YYYY-MM-DD` date and `HH:MM` time, or null when either is blank or invalid. */
export function announcementSendAt(date: string, time: string): string | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  const t = /^(\d{2}):(\d{2})$/.exec(time.trim());
  if (!d || !t) return null;
  const [y, mo, day, h, mi] = [d[1], d[2], d[3], t[1], t[2]].map(Number) as [number, number, number, number, number];
  const local = new Date(y, mo - 1, day, h, mi);
  const valid = local.getFullYear() === y && local.getMonth() === mo - 1 && local.getDate() === day && h < 24 && mi < 60;
  return valid ? local.toISOString() : null;
}

/** Send now, or a time within five minutes, asks for the confirmation; a later time schedules directly. */
export function announcementNeedsConfirm(sendAtIso: string | null, now: number): boolean {
  return sendAtIso === null || Date.parse(sendAtIso) - now < ANNOUNCEMENT_SOON_MS;
}

/** A sent announcement can be taken down while its banner still shows (24 hours). */
export function announcementCanTakeDown(a: AdminAnnouncement, now: number): boolean {
  return announcementStatus(a) === 'sent' && !!a.sentAt && now - Date.parse(a.sentAt) < BANNER_MS;
}

/** Only Festie cancels or takes down an announcement it sent. The server refuses an organizer the same way. */
export function announcementCanCancel(a: AdminAnnouncement, organizer: boolean): boolean {
  return !organizer || !!a.organizationId;
}
