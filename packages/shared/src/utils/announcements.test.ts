import { describe, it, expect } from 'vitest';
import {
  ANNOUNCEMENT_SCREENS,
  announcementStatus,
  announcementBlockReason,
  announcementCanCancel,
  announcementCanTakeDown,
  announcementNeedsConfirm,
  announcementSendAt,
  announcementTarget,
  announcementWebPath,
  pickBannerAnnouncement,
} from './announcements';
import { resolvePushTarget } from './pushTarget';
import type { AdminAnnouncement, AnnouncementScreen, FestivalAnnouncement } from '../types/announcement';

const PATHS: Record<AnnouncementScreen, string> = {
  home: '/',
  map: '/map',
  timeline: '/timeline',
  picks: '/picks',
  'festival-mode': '/festival-mode',
  crew: '/crew',
};

// Deep links as lib/announcements.ts builds them.
function deepLink(screen: AnnouncementScreen, festivalId: string): string {
  const origin = 'https://festie.us';
  return screen === 'home' ? `${origin}/?festival=${encodeURIComponent(festivalId)}` : `${origin}/${screen}`;
}

const fa = (id: string, severity: 'info' | 'urgent' = 'info'): FestivalAnnouncement => ({
  id,
  festivalId: 'f1',
  severity,
  title: 't',
  body: 'b',
  screen: 'home',
  sentAt: '2026-11-01T10:00:00Z',
});

const admin = (over: Partial<AdminAnnouncement>): AdminAnnouncement => ({
  ...fa('a'),
  sendAt: '2026-11-01T10:00:00Z',
  sentAt: null,
  cancelledAt: null,
  recipientCount: null,
  createdBy: null,
  createdAt: '2026-11-01T09:00:00Z',
  ...over,
});

describe('announcement screens', () => {
  it.each(ANNOUNCEMENT_SCREENS)('maps %s to a web path and a target', (screen) => {
    expect(announcementWebPath(screen)).toBe(PATHS[screen]);
    const target = announcementTarget({ screen, festivalId: 'f1' });
    expect(resolvePushTarget({ festivalId: 'f1', deepLink: deepLink(screen, 'f1') })).toEqual(target);
  });

  it('uses the expected target kinds', () => {
    expect(announcementTarget({ screen: 'home', festivalId: 'f1' })).toEqual({ kind: 'festival', festivalId: 'f1' });
    expect(announcementTarget({ screen: 'crew', festivalId: 'f1' })).toEqual({ kind: 'crew' });
    expect(announcementTarget({ screen: 'map', festivalId: 'f1' })).toEqual({ kind: 'screen', screen: 'map' });
  });
});

describe('pickBannerAnnouncement', () => {
  it('prefers urgent over a newer info', () => {
    expect(pickBannerAnnouncement([fa('new'), fa('old', 'urgent')], [])?.id).toBe('old');
  });
  it('falls back to the newest non-dismissed', () => {
    expect(pickBannerAnnouncement([fa('new'), fa('old')], ['new'])?.id).toBe('old');
  });
  it('skips dismissed urgent', () => {
    expect(pickBannerAnnouncement([fa('new'), fa('old', 'urgent')], ['old'])?.id).toBe('new');
  });
  it('returns null when all are dismissed or empty', () => {
    expect(pickBannerAnnouncement([fa('a')], ['a'])).toBeNull();
    expect(pickBannerAnnouncement([], [])).toBeNull();
  });
});

describe('announcementStatus', () => {
  it('scheduled', () => expect(announcementStatus(admin({}))).toBe('scheduled'));
  it('sent', () => expect(announcementStatus(admin({ sentAt: '2026-11-01T10:00:05Z' }))).toBe('sent'));
  it('cancelled', () => {
    expect(announcementStatus(admin({ cancelledAt: '2026-11-01T09:30:00Z' }))).toBe('cancelled');
    expect(
      announcementStatus(admin({ sentAt: '2026-11-01T10:00:05Z', cancelledAt: '2026-11-01T12:00:00Z' })),
    ).toBe('cancelled');
  });
  it('expired when cancelled unsent more than 30 minutes after send time', () => {
    expect(announcementStatus(admin({ cancelledAt: '2026-11-01T10:31:00Z' }))).toBe('expired');
    expect(announcementStatus(admin({ cancelledAt: '2026-11-01T10:29:00Z' }))).toBe('cancelled');
  });
});

describe('announcement form helpers', () => {
  const form = { loadFailed: false, title: 't', message: 'm', when: 'now' as const, sendAtIso: null };
  it('names why Send is off, in order', () => {
    expect(announcementBlockReason({ ...form, loadFailed: true })).toBe('Reload the list first.');
    expect(announcementBlockReason({ ...form, title: ' ' })).toBe('Add a title.');
    expect(announcementBlockReason({ ...form, message: '' })).toBe('Add a message.');
    expect(announcementBlockReason({ ...form, when: 'later' })).toBe('Pick a send time.');
    expect(announcementBlockReason({ ...form, when: 'later', sendAtIso: 'x' })).toBeNull();
    expect(announcementBlockReason(form)).toBeNull();
  });
  it('builds an ISO instant from local date and time and rejects bad input', () => {
    expect(announcementSendAt('2026-12-20', '18:30')).toBe(new Date(2026, 11, 20, 18, 30).toISOString());
    expect(announcementSendAt('', '18:30')).toBeNull();
    expect(announcementSendAt('2026-02-31', '18:30')).toBeNull();
    expect(announcementSendAt('2026-12-20', '24:00')).toBeNull();
    expect(announcementSendAt('2026-12-20', 'TBA')).toBeNull();
  });
  it('confirms for now and for a time under five minutes away', () => {
    const now = Date.parse('2026-12-20T12:00:00Z');
    expect(announcementNeedsConfirm(null, now)).toBe(true);
    expect(announcementNeedsConfirm('2026-12-20T12:04:00Z', now)).toBe(true);
    expect(announcementNeedsConfirm('2026-12-20T12:06:00Z', now)).toBe(false);
  });
  it('lets an organizer cancel only a row an organization sent, and an admin every row', () => {
    expect(announcementCanCancel(admin({ organizationId: null }), true)).toBe(false);
    expect(announcementCanCancel(admin({}), true)).toBe(false);
    expect(announcementCanCancel(admin({ organizationId: 'o1' }), true)).toBe(true);
    expect(announcementCanCancel(admin({ organizationId: null }), false)).toBe(true);
  });
  it('allows take down only for a sent banner under 24 hours old', () => {
    const base = { id: 'a', festivalId: 'f', severity: 'info', title: 't', body: 'b', screen: 'home', sendAt: '2026-12-20T00:00:00Z', cancelledAt: null, recipientCount: 1, createdBy: null, createdAt: '' } as const;
    const now = Date.parse('2026-12-20T12:00:00Z');
    expect(announcementCanTakeDown({ ...base, sentAt: '2026-12-20T00:00:00Z' }, now)).toBe(true);
    expect(announcementCanTakeDown({ ...base, sentAt: '2026-12-18T00:00:00Z' }, now)).toBe(false);
    expect(announcementCanTakeDown({ ...base, sentAt: null }, now)).toBe(false);
  });
});
