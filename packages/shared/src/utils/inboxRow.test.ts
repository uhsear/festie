import { describe, expect, it } from 'vitest';
import type { InboxItem } from '../stores/inboxStore';
import type { FestivalAnnouncement } from '../types/announcement';
import { INBOX_COPY, inboxRowLabel, inboxRowLine } from '../constants/inboxCopy';
import { NOTIFICATION_TYPE_CHANNEL } from '../constants/notificationRouting';
import { inboxAge, inboxAgo, inboxRowPerson, inboxRowSign, isUrgentInboxItem } from './inboxRow';
import { groupActivityByDay } from './manageActivity';

const item = (over: Partial<InboxItem> = {}): InboxItem => ({
  id: 'a',
  type: 'crew_update',
  title: 'Night Owls',
  body: 'jordan joined',
  createdAt: '2026-11-02T10:00:00.000Z',
  data: { crewId: 'c1' },
  ...over,
});

const crew = { id: 'c1', festivalId: 'f1' };
const members = [
  { userId: 'u1', name: 'sam' },
  { userId: 'u2', name: 'sam smith' },
  { userId: 'u3', username: 'jordan' },
];

describe('inboxRowPerson', () => {
  it('finds the member the message starts with, by name or username', () => {
    expect(inboxRowPerson(item(), members, crew)?.userId).toBe('u3');
    expect(inboxRowPerson(item({ body: 'sam joined' }), members, crew)?.userId).toBe('u1');
  });

  it('takes the longest name, so "sam smith" is not "sam"', () => {
    expect(inboxRowPerson(item({ body: 'sam smith joined' }), members, crew)?.userId).toBe('u2');
  });

  it('never matches a part of a word', () => {
    expect(inboxRowPerson(item({ body: 'samantha joined' }), members, crew)).toBeNull();
  });

  it('shows nobody when two members share the name', () => {
    expect(inboxRowPerson(item({ body: 'sam joined' }), [...members, { userId: 'u4', name: 'sam' }], crew)).toBeNull();
  });

  it('shows nobody for a row of another crew, or without a crew', () => {
    expect(inboxRowPerson(item(), members, { ...crew, id: 'c2' })).toBeNull();
    expect(inboxRowPerson(item(), members, undefined)).toBeNull();
    expect(inboxRowPerson(item({ data: {} }), members, undefined)).toBeNull();
    expect(inboxRowPerson(item({ data: {} }), members, { id: 'c1' })).toBeNull();
  });

  it('finds the member whose picks changed, by the festival of the crew: that news names no crew', () => {
    const picks = item({ title: 'Crew update', body: 'jordan updated their picks.', data: { festivalId: 'f1' } });
    expect(inboxRowPerson(picks, members, crew)?.userId).toBe('u3');
    expect(inboxRowPerson(picks, members, { ...crew, festivalId: 'f2' })).toBeNull();
    expect(inboxRowPerson({ ...picks, data: { festivalId: 'f1', crewId: 'c2' } }, members, crew)).toBeNull();
  });

  it('shows nobody for a new poll, also when a member is called "New"', () => {
    const withNew = [...members, { userId: 'u5', name: 'New' }];
    expect(inboxRowPerson(item({ body: 'New poll: Where do we eat?' }), withNew, crew)).toBeNull();
    expect(inboxRowPerson(item({ body: 'New joined' }), withNew, crew)?.userId).toBe('u5');
  });

  it('gives an SOS and money their sign, not a face', () => {
    expect(inboxRowPerson(item({ type: 'crew_sos' }), members, crew)).toBeNull();
    expect(inboxRowPerson(item({ data: { crewId: 'c1', deepLink: 'https://festie.us/crew?tab=money' } }), members, crew)).toBeNull();
  });
});

describe('inboxRowSign', () => {
  it('has a sign for every kind of news the server sends', () => {
    for (const type of Object.keys(NOTIFICATION_TYPE_CHANNEL)) expect(inboxRowSign(item({ type })), type).not.toBeNull();
  });

  it('is red for an SOS and for urgent news only', () => {
    expect(inboxRowSign(item({ type: 'crew_sos' }))?.tone).toBe('danger');
    expect(inboxRowSign(item({ type: 'festival_announcement' }), true)?.tone).toBe('danger');
    const red = Object.keys(NOTIFICATION_TYPE_CHANNEL).filter((type) => inboxRowSign(item({ type }))?.tone === 'danger');
    expect(red).toEqual(['crew_sos']);
  });

  it('reads money from the link, since the type says only "crew update"', () => {
    expect(inboxRowSign(item({ data: { deepLink: 'https://festie.us/crew?tab=money' } }))?.name).toBe('wallet');
  });

  it('gives none for news this version does not know', () => {
    expect(inboxRowSign(item({ type: 'brand_new' }))).toBeNull();
    expect(inboxRowSign(item({ type: 'constructor' }))).toBeNull();
  });
});

describe('isUrgentInboxItem', () => {
  const news = item({ type: 'festival_announcement', title: 'Gates open late', body: 'One hour.', data: { festivalId: 'f1' } });
  const live: FestivalAnnouncement = {
    id: 'n1', festivalId: 'f1', severity: 'urgent', title: 'Gates open late', body: 'One hour.', screen: 'home', sentAt: '',
  };

  it('is urgent only for the same urgent announcement of the same festival', () => {
    expect(isUrgentInboxItem(news, [live])).toBe(true);
    expect(isUrgentInboxItem(news, [{ ...live, severity: 'info' }])).toBe(false);
    expect(isUrgentInboxItem(news, [{ ...live, festivalId: 'f2' }])).toBe(false);
    expect(isUrgentInboxItem(news, [{ ...live, body: 'Two hours.' }])).toBe(false);
    expect(isUrgentInboxItem({ ...news, type: 'crew_update' }, [live])).toBe(false);
    expect(isUrgentInboxItem(news, [])).toBe(false);
  });

  it('is written and spoken as "Urgent, from Festie", and the message stays', () => {
    const row = { ...news, festivalName: 'Demo Fest 2027' };
    expect(INBOX_COPY.urgent).toBe('Urgent, from Festie');
    expect(inboxRowLine(row, true)).toBe('Urgent, from Festie. One hour. Demo Fest 2027');
    expect(inboxRowLabel({ title: row.title, body: inboxRowLine(row, true) }, '4 min ago', true)).toBe(
      'Gates open late. Urgent, from Festie. One hour. Demo Fest 2027. 4 min ago. Unread.',
    );
  });
});

describe('inboxRowLine', () => {
  it('leaves a message alone when nothing follows it', () => {
    expect(inboxRowLine({ title: 'Set soon', body: 'Starts in 15' })).toBe('Starts in 15');
    expect(inboxRowLine({ title: 'Third', body: 'Bloom.' })).toBe('Bloom.');
  });

  it('ends the message once before the festival', () => {
    expect(inboxRowLine({ title: 'T', body: 'Bloom', festivalName: 'EDC' })).toBe('Bloom. EDC');
    expect(inboxRowLine({ title: 'T', body: 'Bloom.', festivalName: 'EDC' })).toBe('Bloom. EDC');
    expect(inboxRowLine({ title: 'T', body: 'Open?', festivalName: 'EDC' })).toBe('Open? EDC');
  });
});

describe('inboxAge', () => {
  const now = Date.parse('2026-11-10T12:00:00.000Z');
  const min = 60_000;
  it.each([
    [0, 'now', 'just now'],
    [59_999, 'now', 'just now'],
    [min, '1 min', '1 min ago'],
    [59 * min, '59 min', '59 min ago'],
    [60 * min, '1 h', '1 h ago'],
    [119 * min, '1 h', '1 h ago'],
    [1439 * min, '23 h', '23 h ago'],
    [1440 * min, '1 d', '1 d ago'],
    [90 * 1440 * min, '90 d', '90 d ago'],
    [-5 * min, 'now', 'just now'],
    [Number.NaN, 'now', 'just now'],
  ])('%d ms reads %s', (age, shown, spoken) => {
    expect(inboxAge(now - age, now)).toBe(shown);
    expect(inboxAgo(shown)).toBe(spoken);
  });
});

describe('inbox days', () => {
  it('puts two rows of one day of this device under one heading', () => {
    // Built from local parts: the first and last minute of a local day are one day in every zone.
    const at = (day: number, hour: number, minute = 0) => new Date(2026, 10, day, hour, minute).toISOString();
    const rows = [at(15, 23, 59), at(15, 0), at(14, 23, 59)].map((createdAt, i) => item({ id: String(i), createdAt }));
    const groups = groupActivityByDay(rows, new Date(2026, 10, 15, 23, 59).getTime());
    expect(groups.map((g) => [g.heading, g.items.map((x) => x.entry.id)])).toEqual([
      ['Today', ['0', '1']],
      ['Yesterday', ['2']],
    ]);
  });
});
