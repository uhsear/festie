import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';

import { loadInvitePreview, formatInviteDateRange, inviteCountdown } from '../lib/invite-preview';
import { avatarInk, getAvatarColor } from '../packages/shared/src/utils/colors';
import { festivalStartCopy } from '../packages/shared/src/utils/dayOf';

const CREW = {
  id: 'c1',
  name: 'Bass Gang',
  festivalId: 'fest-1',
  maxMembers: 8,
  inviteExpiresAt: '2026-12-01T00:00:00.000Z',
};
const MEMBERS = [
  { userId: 'u1', role: 'owner', username: 'dj', name: 'DJ Dana' },
  { userId: 'u2', role: 'member', username: 'x' },
];

function makeDeps(opts: { crew?: any; expired?: any; members?: any[]; festival?: any } = {}) {
  const crews = {
    getByInviteCode: mock.fn(async () => opts.crew ?? null),
    getExpiredByInviteCode: mock.fn(async () => opts.expired ?? null),
    getMembers: mock.fn(async () => opts.members ?? MEMBERS),
  };
  const getFestivalById = mock.fn(async () => opts.festival ?? null);
  return { deps: { stores: { crews }, getFestivalById }, crews, getFestivalById };
}

describe('loadInvitePreview', () => {
  it('shows no festival for a draft', async () => {
    const { deps } = makeDeps({ crew: CREW, festival: { id: 'fest-1', name: 'Secret', publishedAt: null, days: [{ date: '2026-11-06' }] } });
    const result = await loadInvitePreview(deps, 'ABC123');
    assert.equal(result.status, 'ok');
    if (result.status === 'ok') {
      assert.equal(result.preview.festivalId, null);
      assert.equal(result.preview.festivalName, null);
      assert.equal(result.preview.startDate, null);
    }
  });

  it('builds the contract shape from crew, members and festival', async () => {
    const { deps } = makeDeps({
      crew: CREW,
      festival: {
        id: 'fest-1',
        name: 'EDC Orlando',
        publishedAt: '2026-01-01T00:00:00.000Z',
        days: [{ date: '2026-11-08' }, { date: '2026-11-06' }, { date: '2026-11-07' }],
      },
    });
    const result = await loadInvitePreview(deps, 'ABC123');
    assert.deepEqual(result, {
      status: 'ok',
      memberInitials: ['D', 'X'],
      memberColors: ['DJ Dana', 'x'].map((name) => avatarInk(getAvatarColor(name)).background),
      festivalTimeZone: null,
      preview: {
        crewName: 'Bass Gang',
        ownerName: 'DJ Dana',
        memberCount: 2,
        maxMembers: 8,
        spotsLeft: 6,
        festivalId: 'fest-1',
        festivalName: 'EDC Orlando',
        startDate: '2026-11-06',
        endDate: '2026-11-08',
        expiresAt: '2026-12-01T00:00:00.000Z',
      },
    });
  });

  it('carries the festival time zone beside, not inside, the public preview', async () => {
    const { deps } = makeDeps({
      crew: CREW,
      festival: { id: 'fest-1', name: 'EDC', publishedAt: '2026-01-01T00:00:00.000Z', timeZone: 'America/New_York', days: [{ date: '2026-11-06' }] },
    });
    const result = await loadInvitePreview(deps, 'ABC123');
    assert.equal(result.status === 'ok' && result.festivalTimeZone, 'America/New_York');
    assert.equal(result.status === 'ok' && 'timeZone' in result.preview, false);
  });

  it('upper-cases and trims a lower-case code', async () => {
    const { deps, crews } = makeDeps({ crew: CREW });
    await loadInvitePreview(deps, '  abc123 ');
    assert.equal((crews.getByInviteCode.mock.calls[0] as any).arguments[0], 'ABC123');
  });

  it('treats a malformed code as invalid without touching the store', async () => {
    for (const code of ['AB', 'ABCDEFGHIJKLM', 'AB-C!23', '', null]) {
      const { deps, crews } = makeDeps({ crew: CREW });
      assert.deepEqual(await loadInvitePreview(deps, code), { status: 'invalid' });
      assert.equal(crews.getByInviteCode.mock.callCount(), 0);
    }
  });

  it('reports an expired code as expired and an unknown code as invalid', async () => {
    assert.deepEqual(await loadInvitePreview(makeDeps({ expired: { id: 'c1' } }).deps, 'OLD123'), { status: 'expired' });
    assert.deepEqual(await loadInvitePreview(makeDeps().deps, 'NOPE99'), { status: 'invalid' });
  });

  it('reports a locked crew as locked without reading its members', async () => {
    const { deps, crews, getFestivalById } = makeDeps({ crew: { ...CREW, inviteLocked: true } });
    assert.deepEqual(await loadInvitePreview(deps, 'ABC123'), { status: 'locked' });
    assert.equal(crews.getMembers.mock.callCount(), 0);
    assert.equal(getFestivalById.mock.callCount(), 0);
  });

  it('still says expired for an expired code of a locked crew', async () => {
    const { deps } = makeDeps({ expired: { id: 'c1', inviteLocked: true } });
    assert.deepEqual(await loadInvitePreview(deps, 'OLD123'), { status: 'expired' });
  });

  it('gives null dates and festival name when the festival has no days or is missing', async () => {
    const noDays = await loadInvitePreview(makeDeps({ crew: CREW, festival: { id: 'fest-1', name: 'F', publishedAt: '2026-01-01T00:00:00.000Z', days: [] } }).deps, 'ABC123');
    assert.equal(noDays.status, 'ok');
    if (noDays.status === 'ok') {
      assert.equal(noDays.preview.startDate, null);
      assert.equal(noDays.preview.endDate, null);
      assert.equal(noDays.preview.festivalName, 'F');
    }
    const missing = await loadInvitePreview(makeDeps({ crew: CREW }).deps, 'ABC123');
    if (missing.status === 'ok') {
      assert.equal(missing.preview.festivalName, null);
      assert.equal(missing.preview.startDate, null);
    }
  });

  it('never reports fewer than 0 spots left', async () => {
    const members = Array.from({ length: 10 }, (_, i) => ({ userId: `u${i}`, role: i ? 'member' : 'owner', username: `u${i}` }));
    const result = await loadInvitePreview(makeDeps({ crew: CREW, members }).deps, 'ABC123');
    assert.equal(result.status === 'ok' && result.preview.spotsLeft, 0);
    assert.equal(result.status === 'ok' && result.memberInitials.length, 5, 'faces stop at five');
    assert.equal(result.status === 'ok' && result.memberColors.length, 5, 'and so do their colours');
  });
});

describe('formatInviteDateRange', () => {
  it('formats a range in the shared festival-date style', () => {
    assert.equal(formatInviteDateRange('2026-11-06', '2026-11-08'), 'Nov 6–8, 2026');
  });

  it('shows one date for a single-day festival and both years across a year change', () => {
    assert.equal(formatInviteDateRange('2026-07-17', '2026-07-17'), 'Jul 17, 2026');
    assert.equal(formatInviteDateRange('2026-12-30', '2027-01-02'), 'Dec 30, 2026 – Jan 2, 2027');
  });

  it('returns null when either end is missing or invalid', () => {
    assert.equal(formatInviteDateRange(null, '2026-11-08'), null);
    assert.equal(formatInviteDateRange('2026-11-06', null), null);
    assert.equal(formatInviteDateRange('nope', '2026-11-08'), null);
  });
});

describe('inviteCountdown', () => {
  const NY = 'America/New_York';
  const at = (day: string) => new Date(`${day}T15:30:00Z`);
  it('counts days to the first day', () => {
    assert.equal(inviteCountdown('2026-11-06', '2026-11-08', at('2026-10-28'), NY), 'In 9 days');
    assert.equal(inviteCountdown('2026-11-06', '2026-11-08', at('2026-11-05'), NY), 'Starts tomorrow');
  });
  it('says Happening now from the first day, including a festival already running', () => {
    assert.equal(inviteCountdown('2026-11-06', '2026-11-08', at('2026-11-06'), NY), 'Happening now');
    assert.equal(inviteCountdown('2026-11-06', '2026-11-08', at('2026-11-07'), NY), 'Happening now');
    assert.equal(inviteCountdown('2026-11-06', '2026-11-08', at('2026-11-08'), NY), 'Happening now');
  });
  it('says Ended once the last night is over', () => {
    assert.equal(inviteCountdown('2026-11-06', '2026-11-08', new Date('2026-11-09T12:00:00Z'), NY), 'Ended');
    assert.equal(inviteCountdown('2026-11-06', '2026-11-08', new Date('2026-11-09T10:00:00Z'), NY), 'Happening now');
  });
  it('places now in the festival zone, not in UTC', () => {
    // 03:00 UTC on Nov 6 is 22:00 on Nov 5 in New York: the festival has not started.
    assert.equal(inviteCountdown('2026-11-06', '2026-11-08', new Date('2026-11-06T03:00:00Z'), NY), 'Starts tomorrow');
    assert.equal(inviteCountdown('2026-11-06', '2026-11-08', new Date('2026-11-06T06:00:00Z'), NY), 'Happening now');
    // One instant, two zones on different days.
    const night = new Date('2026-11-05T03:00:00Z');
    assert.equal(inviteCountdown('2026-11-06', '2026-11-08', night, NY), 'In 2 days');
    assert.equal(inviteCountdown('2026-11-06', '2026-11-08', night, 'UTC'), 'Starts tomorrow');
  });
  it('counts the same days as Now & Next, at any hour, in any zone and over a clock change', () => {
    // [first day, 2 PM on it, zone]: New York and Los Angeles turn their clocks back on Nov 1.
    const starts = [
      ['2026-12-30', '2026-12-30T14:00:00Z', 'UTC'],
      ['2026-11-03', '2026-11-03T19:00:00Z', NY],
      ['2026-11-03', '2026-11-03T22:00:00Z', 'America/Los_Angeles'],
      ['2026-12-30', '2026-12-30T08:30:00Z', 'Asia/Kolkata'],
    ] as const;
    for (const [day, startsAt, zone] of starts) {
      for (let hours = 13; hours <= 24 * 6; hours++) {
        const now = new Date(Date.parse(startsAt) - hours * 3_600_000);
        const invite = inviteCountdown(day, day, now, zone);
        const lead = festivalStartCopy(Date.parse(startsAt), true, now.getTime(), zone).lead;
        const expected = { Today: 'Happening now', '1 day': 'Starts tomorrow' }[lead!] ?? `In ${lead}`;
        assert.equal(invite, expected, `${zone}, ${hours} hours before`);
      }
    }
  });
  it('returns null without usable dates', () => {
    assert.equal(inviteCountdown(null, '2026-11-08'), null);
    assert.equal(inviteCountdown('nope', '2026-11-08'), null);
  });
});
