import { describe, it, expect } from 'vitest';
import {
  AUDIT_ACTION_FILTERS,
  bulkConfirmCopy,
  maskEmail,
  orgStatusLabel,
  summarizeBulkResults,
  toggleSelection,
  filterAdminCrews,
  buildFestivalPreview,
  roleChangeCopy,
  BULK_LIMIT,
  type FestivalPreviewInput,
} from './admin';

describe('maskEmail', () => {
  it('keeps the first letter and the domain tail', () => {
    expect(maskEmail('asir@example.com')).toBe('a@…e.com');
  });
  it('never returns the full address for short domains', () => {
    expect(maskEmail('bo@x.io')).toBe('b@…x.io');
  });
  it('hides malformed values completely', () => {
    expect(maskEmail('not-an-email')).toBe('…');
    expect(maskEmail('@x.com')).toBe('…');
  });
  it('says No email for null and empty', () => {
    expect(maskEmail(null)).toBe('No email');
    expect(maskEmail('')).toBe('No email');
  });
});

describe('summarizeBulkResults', () => {
  it('reports all ok', () => {
    expect(summarizeBulkResults('force-logout', [{ status: 'logged_out' }, { status: 'logged_out' }])).toBe(
      'Signed out 2 of 2 users.',
    );
  });
  it('adds the failed count', () => {
    expect(summarizeBulkResults('archive', [{ status: 'archived' }, { status: 'error' }])).toBe(
      'Deleted 1 of 2 festivals. 1 failed.',
    );
  });
  it('uses singular for one', () => {
    expect(summarizeBulkResults('force-logout', [{ status: 'logged_out' }])).toBe('Signed out 1 of 1 user.');
  });
});

describe('bulkConfirmCopy', () => {
  it('calls the bulk festival action a delete and states the 90-day limit', () => {
    const copy = bulkConfirmCopy('archive', 2);
    expect(copy).toMatchObject({ title: 'Delete 2 festivals?', confirmLabel: 'Delete' });
    expect(copy.message).toContain('You can restore it from Deleted. After 90 days it is deleted permanently');
  });
});

describe('toggleSelection', () => {
  const full = new Set(Array.from({ length: BULK_LIMIT }, (_, i) => `u${i}`));
  it('refuses the 51st add', () => {
    const { next, limited } = toggleSelection(full, 'extra');
    expect(limited).toBe(true);
    expect(next.size).toBe(BULK_LIMIT);
    expect(next.has('extra')).toBe(false);
  });
  it('removes at the limit', () => {
    const { next, limited } = toggleSelection(full, 'u0');
    expect(limited).toBe(false);
    expect(next.size).toBe(BULK_LIMIT - 1);
  });
});

describe('filterAdminCrews', () => {
  const crews = [
    { name: 'Alpha', creatorUsername: 'alice', festivalName: 'EDC', inviteCode: 'ABC123' },
    { name: 'Beta', creatorUsername: null, festivalName: null, inviteCode: 'ZZZ999' },
  ];
  it('matches an invite code in lower case', () => {
    expect(filterAdminCrews(crews, 'abc1')).toEqual([crews[0]]);
  });
  it('matches a creator username', () => {
    expect(filterAdminCrews(crews, 'ALIC')).toEqual([crews[0]]);
  });
  it('returns the input for an empty query', () => {
    expect(filterAdminCrews(crews, '')).toBe(crews);
  });
});

describe('roleChangeCopy', () => {
  it('names the user in grant and revoke titles', () => {
    expect(roleChangeCopy('bob', true).title).toBe('Grant admin to @bob?');
    expect(roleChangeCopy('bob', false).title).toBe('Revoke admin from @bob?');
  });
});

describe('buildFestivalPreview', () => {
  const ts = '2026-01-01T00:00:00Z';
  const set = (id: string, stageId: string, startTime: string, endTime: string, artist: string) => ({
    id,
    festivalId: 'f',
    stageId,
    startTime,
    endTime,
    artist,
    createdAt: ts,
    updatedAt: ts,
  });
  const detail = {
    id: 'f',
    name: 'Fest',
    startDate: '2026-05-01',
    endDate: '2026-05-02',
    stages: [
      { id: 's1', name: 'Main', color: '#f00', festivalId: 'f', latitude: 1, longitude: 2, createdAt: ts, updatedAt: ts },
      { id: 's2', name: 'Tent', festivalId: 'f', createdAt: ts, updatedAt: ts },
    ],
    days: [
      {
        dayIndex: 0,
        date: '2026-05-01',
        label: 'Fri',
        sets: [
          set('b', 's2', '20:00', '21:00', 'Later'),
          set('a', 's1', '18:00', '', 'Early'),
          set('c', 's1', '', '', 'Nope'),
        ],
      },
      { dayIndex: 1, date: '2026-05-02', label: 'Sat', sets: [] },
    ],
  } as unknown as FestivalPreviewInput;

  it('sorts sets, looks up stage names and formats times', () => {
    const p = buildFestivalPreview(detail);
    expect(p.days[0]!.sets.map((s) => s.artist)).toEqual(['Early', 'Later', 'Nope']);
    expect(p.days[0]!.sets[0]).toMatchObject({ time: '6:00 PM', stageName: 'Main', stageColor: '#f00' });
    expect(p.days[0]!.sets[1]!.time).toBe('8:00 PM – 9:00 PM');
    expect(p.days[0]!.sets[2]!.time).toBe('Time TBA');
  });
  it('lists the announced lineup with its resolved day and scheduled state', () => {
    const entry = (id: string, names: string[], extra = {}) => ({
      id, artists: names.map((name) => ({ name })), displayName: null, tier: null, dayDate: null,
      status: 'announced', announcedAt: '2026-11-01', linkedSetIds: [], ...extra,
    });
    const p = buildFestivalPreview({
      ...detail,
      lineup: [entry('1', ['Early'], { dayDate: '2026-05-01' }), entry('2', ['Zed', 'Kai'], { displayName: 'Poster', dayDate: '2026-06-01' })],
    } as unknown as FestivalPreviewInput);
    expect(p.lineup).toEqual([
      { id: '1', name: 'Early', tier: null, dayLabel: 'Fri', status: 'announced', scheduled: true },
      { id: '2', name: 'Poster', tier: null, dayLabel: '', status: 'announced', scheduled: false },
    ]);
    expect(buildFestivalPreview(detail).lineup).toEqual([]);
  });
  it('derives the date range from the days when the payload has no start or end date', () => {
    const { startDate: _s, endDate: _e, ...bare } = detail as unknown as Record<string, unknown>;
    const withDays = (dates: string[]) =>
      ({ ...bare, days: dates.map((date, dayIndex) => ({ dayIndex, date, sets: [] })) }) as unknown as FestivalPreviewInput;
    expect(buildFestivalPreview(withDays(['2027-03-06'])).dateRange).toBe('Mar 6, 2027');
    expect(buildFestivalPreview(withDays(['2026-05-02', '', '2026-05-01'])).dateRange).toBe('May 1–2, 2026');
    expect(buildFestivalPreview(withDays([])).dateRange).toBeNull();
  });
  it('keys days by dayIndex because the server sends no day id', () => {
    const keys = buildFestivalPreview(detail).days.map((d) => d.key);
    expect(keys).toEqual(['0', '1']);
  });
  it('warns about unpinned stages, untimed sets and empty days', () => {
    const p = buildFestivalPreview(detail);
    expect(p.stages.map((s) => s.pinned)).toEqual([true, false]);
    expect(p.warnings).toEqual(['1 stage has no map pin: Tent.', '1 set has no start time.', 'Sat has no sets.']);
  });
});

describe('AUDIT_ACTION_FILTERS', () => {
  it('Passwords matches reset links too; Reset links stays narrow', () => {
    const by = (l: string) => AUDIT_ACTION_FILTERS.find((f) => f.label === l)?.prefix;
    expect(by('Passwords')).toBe('user.password.*,user.password_reset_link.*');
    expect(by('Reset links')).toBe('user.password_reset_link.*');
  });
});

describe('orgStatusLabel', () => {
  it('words each organization status', () => {
    expect(orgStatusLabel('pending')).toBe('Waiting for activation');
    expect(orgStatusLabel('active')).toBe('Active');
    expect(orgStatusLabel('suspended')).toBe('Suspended');
  });
});
