import { describe, it, expect } from 'vitest';
import { makeFestivalSet } from '../test-fixtures/festivalSet';
import {
  pluralize,
  localIsoDate,
  localShortDate,
  localDateTime,
  localDateWithYear,
  formatFestivalDate,
  formatDateSpan,
  formatClock,
  formatTime,
  formatTimeOrRaw,
  formatTimeCompact,
  formatTimeParts,
  uses24HourClock,
  timeToMinutes,
  minutesToTime,
  artistDisplayName,
  artistSubtitle,
  getSetLinks,
  platformLabel,
  artistLinkEntries,
  isSafeExternalUrl,
  formatFestivalDateRange,
  festivalVenue,
} from './format';
import { formatDate } from './analyticsNormalize';
import type { FestivalSet } from '../types/domain';

function makeSet(overrides: Partial<FestivalSet> = {}): FestivalSet {
  return makeFestivalSet(overrides);
}

describe('formatFestivalDateRange', () => {
  it('formats a multi-day range with a single trailing year', () => {
    expect(formatFestivalDateRange('2026-09-04', '2026-09-06')).toBe('Sep 4–6, 2026');
  });

  it('collapses a one-day festival to a single date', () => {
    expect(formatFestivalDateRange('2026-09-04', '2026-09-04')).toBe('Sep 4, 2026');
  });

  it('keeps both years across New Year', () => {
    expect(formatFestivalDateRange('2026-12-30', '2027-01-02')).toBe('Dec 30, 2026 – Jan 2, 2027');
  });

  it('accepts ISO datetime strings (uses the date portion)', () => {
    expect(formatFestivalDateRange('2026-09-04T12:00:00Z', '2026-09-06T00:00:00Z')).toBe('Sep 4–6, 2026');
  });

  it('returns null when either date is missing', () => {
    expect(formatFestivalDateRange(undefined, '2026-09-06')).toBeNull();
    expect(formatFestivalDateRange('2026-09-04', null)).toBeNull();
  });

  it('returns null for unparseable input', () => {
    expect(formatFestivalDateRange('not-a-date', 'also-bad')).toBeNull();
  });

  it('renders the calendar day in the local frame (no UTC off-by-one)', () => {
    // A bare YYYY-MM-DD parsed as UTC midnight would shift to the previous day
    // for any user west of UTC. createDateInLocalFrame anchors it locally, so the
    // day in the label must always match the input day regardless of TZ offset.
    const result = formatFestivalDateRange('2026-09-04', '2026-09-06');
    expect(result).toBe('Sep 4–6, 2026');
    expect(result).toContain('Sep 4');
  });
});

describe('formatTime', () => {
  it('returns empty string for undefined', () => {
    expect(formatTime(undefined, 'en-US')).toBe('');
  });

  it('converts 24h morning time to 12h AM', () => {
    expect(formatTime('09:30', 'en-US')).toBe('9:30 AM');
  });

  it('converts noon to 12 PM', () => {
    expect(formatTime('12:00', 'en-US')).toBe('12:00 PM');
  });

  it('converts afternoon time to 12h PM', () => {
    expect(formatTime('14:30', 'en-US')).toBe('2:30 PM');
  });

  it('converts midnight to 12 AM', () => {
    expect(formatTime('00:00', 'en-US')).toBe('12:00 AM');
  });

  it('converts 23:59 to 11:59 PM', () => {
    expect(formatTime('23:59', 'en-US')).toBe('11:59 PM');
  });
});

describe('formatTime follows the locale hour cycle', () => {
  it.each([
    ['en-US', '21:30', '9:30 PM'],
    ['en-US', '00:05', '12:05 AM'],
    ['en-US', '12:00', '12:00 PM'],
    ['en-GB', '21:30', '21:30'],
    ['en-GB', '09:05', '09:05'],
    ['de-DE', '21:30', '21:30'],
    ['de-DE', '00:05', '00:05'],
  ])('%s shows %s as %s', (locale, hhmm, expected) => {
    expect(formatTime(hhmm, locale)).toBe(expected);
  });

  it('reads the runtime locale when none is given', () => {
    const runtime = new Intl.DateTimeFormat().resolvedOptions().locale;
    expect(formatTime('21:30')).toBe(formatTime('21:30', runtime));
  });

  it('never uses a no-break space and returns non-time input unchanged', () => {
    expect(formatTime('21:30', 'en-US')).not.toMatch(/[\u00a0\u202f]/);
    expect(formatTime('soon', 'en-US')).toBe('soon');
    expect(formatTimeOrRaw('21:30', 'de-DE')).toBe('21:30');
    expect(formatTimeOrRaw('after sunset', 'de-DE')).toBe('after sunset');
  });

  it('does not move with the host time zone', () => {
    // formatTime builds a UTC date, so no zone can shift a wall-clock time. Run the check in two zones.
    const original = process.env.TZ;
    try {
      const seen = ['Pacific/Kiritimati', 'Pacific/Pago_Pago'].map((tz) => {
        process.env.TZ = tz;
        return [formatTime('23:30', 'en-US'), formatTime('23:30', 'de-DE')];
      });
      expect(seen[0]).toEqual(['11:30 PM', '23:30']);
      expect(seen[1]).toEqual(seen[0]);
    } finally {
      if (original === undefined) delete process.env.TZ;
      else process.env.TZ = original;
    }
  });
});

describe('formatTimeCompact and formatTimeParts', () => {
  it.each([
    ['en-US', '21:00', '9 PM'],
    ['en-US', '21:30', '9:30 PM'],
    ['en-GB', '13:00', '13:00'],
    ['de-DE', '00:00', '00:00'],
  ])('%s compacts %s to %s', (locale, hhmm, expected) => {
    expect(formatTimeCompact(hhmm, locale)).toBe(expected);
  });

  it.each([
    ['en-US', '21:30', { time: '9:30', period: 'PM' }],
    ['en-GB', '21:30', { time: '21:30', period: '' }],
    ['de-DE', '00:05', { time: '00:05', period: '' }],
  ])('%s splits %s into its clock and marker', (locale, hhmm, expected) => {
    expect(formatTimeParts(hhmm, locale)).toEqual(expected);
  });

  it('keeps the marker apart from the clock when the locale writes it first or with dots', () => {
    const ko = formatTimeParts('21:30', 'ko-KR');
    expect(ko.time).toBe('9:30');
    expect(ko.period).not.toBe('');
    const ca = formatTimeParts('21:30', 'en-CA');
    expect(ca.time).toBe('9:30');
    expect(ca.period).toMatch(/^p\.?m\.?$/i);
  });

  it('passes unreadable input through with no marker', () => {
    expect(formatTimeParts('soon', 'en-US')).toEqual({ time: 'soon', period: '' });
    expect(formatTimeParts(undefined, 'en-US')).toEqual({ time: '', period: '' });
  });
});

describe('formatClock', () => {
  it('follows the device zone when none is given, even after the zone changes', () => {
    const original = process.env.TZ;
    const instant = Date.UTC(2026, 6, 11, 1, 30);
    try {
      process.env.TZ = 'America/Los_Angeles';
      expect(formatClock(instant, undefined, 'en-US')).toBe('6:30 PM');
      process.env.TZ = 'Asia/Tokyo';
      expect(formatClock(instant, undefined, 'en-US')).toBe('10:30 AM');
      expect(formatClock(instant, undefined, 'de-DE')).toBe('10:30');
    } finally {
      if (original === undefined) delete process.env.TZ;
      else process.env.TZ = original;
    }
  });

  // 2026-07-11 01:30 UTC is 6:30 PM on Jul 10 in Los Angeles and 10:30 AM in Tokyo.
  const instant = Date.UTC(2026, 6, 11, 1, 30);

  it('shows the festival zone clock, not the host clock', () => {
    expect(formatClock(instant, 'America/Los_Angeles', 'en-US')).toBe('6:30 PM');
    expect(formatClock(instant, 'America/Los_Angeles', 'en-GB')).toBe('18:30');
    expect(formatClock(instant, 'Asia/Tokyo', 'en-US')).toBe('10:30 AM');
    expect(formatClock(instant, 'Asia/Tokyo', 'de-DE')).toBe('10:30');
  });
});

describe('uses24HourClock', () => {
  it('tells 12-hour locales from 24-hour ones', () => {
    expect(uses24HourClock('en-US')).toBe(false);
    expect(uses24HourClock('en-GB')).toBe(true);
    expect(uses24HourClock('de-DE')).toBe(true);
  });
});

describe('formatTimeOrRaw', () => {
  it('formats HH:MM values', () => {
    expect(formatTimeOrRaw('14:30', 'en-US')).toBe('2:30 PM');
  });

  it('passes free text through unchanged', () => {
    expect(formatTimeOrRaw('after sunset')).toBe('after sunset');
    expect(formatTimeOrRaw('9:30')).toBe('9:30');
  });
});

describe('timeToMinutes', () => {
  it('returns 0 for undefined', () => {
    expect(timeToMinutes(undefined)).toBe(0);
  });

  it('converts midnight to 0', () => {
    expect(timeToMinutes('00:00')).toBe(0);
  });

  it('converts 14:30 to 870', () => {
    expect(timeToMinutes('14:30')).toBe(870);
  });

  it('converts 23:59 to 1439', () => {
    expect(timeToMinutes('23:59')).toBe(1439);
  });

  it('converts 01:00 to 60', () => {
    expect(timeToMinutes('01:00')).toBe(60);
  });
});

describe('minutesToTime', () => {
  it('converts 0 to 00:00', () => {
    expect(minutesToTime(0)).toBe('00:00');
  });

  it('converts 870 to 14:30', () => {
    expect(minutesToTime(870)).toBe('14:30');
  });

  it('converts 60 to 01:00', () => {
    expect(minutesToTime(60)).toBe('01:00');
  });

  it('converts 1439 to 23:59', () => {
    expect(minutesToTime(1439)).toBe('23:59');
  });
});

describe('artistDisplayName', () => {
  it('prefers the billed display name over the joined artists', () => {
    const set = makeSet({ displayName: 'Skull Machine', artists: [{ name: 'A' }, { name: 'B' }] as never });
    expect(artistDisplayName(set, 'B2B')).toBe('Skull Machine');
    expect(artistSubtitle(set, 'B2B')).toBe('A B2B B');
  });

  it('returns artist field when no artists array', () => {
    const set = makeSet({ artist: 'Daft Punk' });
    expect(artistDisplayName(set)).toBe('Daft Punk');
  });

  it('returns Unknown when no artist and no artists', () => {
    const set = makeSet({});
    expect(artistDisplayName(set)).toBe('Unknown');
  });

  it('returns joined artists when artist matches joined', () => {
    const set = makeSet({
      artist: 'A b2b B',
      artists: [{ name: 'A' }, { name: 'B' }],
    });
    expect(artistDisplayName(set)).toBe('A b2b B');
  });

  it('returns artist field when it differs from joined artists', () => {
    const set = makeSet({
      artist: 'Custom Name',
      artists: [{ name: 'A' }, { name: 'B' }],
    });
    expect(artistDisplayName(set)).toBe('Custom Name');
  });

  it('uses custom separator', () => {
    const set = makeSet({
      artists: [{ name: 'A' }, { name: 'B' }],
    });
    expect(artistDisplayName(set, 'vs')).toBe('A vs B');
  });

  it('returns joined artists when artist field is empty', () => {
    const set = makeSet({
      artist: '',
      artists: [{ name: 'Solo' }],
    });
    expect(artistDisplayName(set)).toBe('Solo');
  });
});

describe('artistSubtitle', () => {
  it('returns empty string for single artist', () => {
    const set = makeSet({ artists: [{ name: 'Solo' }] });
    expect(artistSubtitle(set)).toBe('');
  });

  it('returns empty string when no artists', () => {
    const set = makeSet({});
    expect(artistSubtitle(set)).toBe('');
  });

  it('returns joined artists when artist field differs', () => {
    const set = makeSet({
      artist: 'Custom',
      artists: [{ name: 'A' }, { name: 'B' }],
    });
    expect(artistSubtitle(set)).toBe('A b2b B');
  });

  it('returns empty string when artist matches joined', () => {
    const set = makeSet({
      artist: 'A b2b B',
      artists: [{ name: 'A' }, { name: 'B' }],
    });
    expect(artistSubtitle(set)).toBe('');
  });

  it('uses custom separator', () => {
    const set = makeSet({
      artist: 'Custom',
      artists: [{ name: 'A' }, { name: 'B' }],
    });
    expect(artistSubtitle(set, 'vs')).toBe('A vs B');
  });
});

describe('platformLabel', () => {
  it('maps known link keys to display names and passes unknown keys through', () => {
    expect(platformLabel('soundcloud')).toBe('SoundCloud');
    expect(platformLabel('apple_music')).toBe('Apple Music');
    expect(platformLabel('youtube')).toBe('YouTube');
    expect(platformLabel('website')).toBe('Website');
    expect(platformLabel('twitter')).toBe('X (Twitter)');
    expect(platformLabel('bandcamp')).toBe('bandcamp');
  });
});

describe('getSetLinks', () => {
  it('returns empty array when no artists and no linkUrl', () => {
    const set = makeSet({});
    expect(getSetLinks(set)).toEqual([]);
  });

  it('returns linkUrl as spotify link when no artists but linkUrl present', () => {
    const set = makeSet({
      artist: 'Solo',
      linkUrl: 'https://spotify.com/track/123',
    });
    expect(getSetLinks(set)).toEqual([{ name: 'Solo', links: { spotify: 'https://spotify.com/track/123' } }]);
  });

  it('returns artists with links, filtering out those without', () => {
    const set = makeSet({
      artists: [
        { name: 'A', links: { spotify: 'https://sp/a' } },
        { name: 'B' },
        { name: 'C', links: { soundcloud: 'https://sc/c' } },
      ],
    });
    const result = getSetLinks(set);
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({ name: 'A', links: { spotify: 'https://sp/a' } });
    expect(result[1]).toEqual({ name: 'C', links: { soundcloud: 'https://sc/c' } });
  });

  it('returns empty array for artists with empty link objects', () => {
    const set = makeSet({
      artists: [{ name: 'A', links: {} }],
    });
    expect(getSetLinks(set)).toEqual([]);
  });
});

describe('formatFestivalDate', () => {
  it('formats a YYYY-MM-DD date without a timezone shift', () => {
    expect(formatFestivalDate('2025-06-21')).toBe('Jun 21, 2025');
  });
  it('reads the calendar parts off a full ISO timestamp', () => {
    expect(formatFestivalDate('2025-12-01T23:30:00.000Z')).toBe('Dec 1, 2025');
  });
  it('returns null for empty input and echoes an unparseable string', () => {
    expect(formatFestivalDate(null)).toBeNull();
    expect(formatFestivalDate('not-a-date')).toBe('not-a-date');
  });
});

describe('formatDateSpan', () => {
  it('collapses a single-day festival to one date', () => {
    expect(formatDateSpan('2025-06-21', '2025-06-21')).toBe('Jun 21, 2025');
  });
  it('drops the repeated month and year inside a same-month span', () => {
    expect(formatDateSpan('2025-06-21', '2025-06-23')).toBe('Jun 21–23, 2025');
  });
  it('drops only the repeated year when the month changes', () => {
    expect(formatDateSpan('2027-01-30', '2027-02-01')).toBe('Jan 30 – Feb 1, 2027');
  });
  it('keeps both years for the same month in different years', () => {
    expect(formatDateSpan('2025-06-21', '2026-06-23')).toBe('Jun 21, 2025 – Jun 23, 2026');
  });
  it('keeps both years when they differ', () => {
    expect(formatDateSpan('2024-12-31', '2025-01-01')).toBe('Dec 31, 2024 – Jan 1, 2025');
  });
  it('returns null when both ends are missing', () => {
    expect(formatDateSpan(null, null)).toBeNull();
  });
});

describe('festivalVenue', () => {
  it('keeps the text before the first separator, or the whole text without one', () => {
    expect(festivalVenue('Tinker Field · 1610 W Church St · Orlando')).toBe('Tinker Field');
    expect(festivalVenue('Orlando, FL')).toBe('Orlando, FL');
    expect(festivalVenue(' · Orlando')).toBe(' · Orlando');
  });
});

describe('isSafeExternalUrl', () => {
  it('allows only http and https', () => {
    expect(isSafeExternalUrl('https://open.spotify.com/artist/1')).toBe(true);
    expect(isSafeExternalUrl('HTTP://example.com')).toBe(true);
    expect(isSafeExternalUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeExternalUrl('data:text/html,hi')).toBe(false);
    expect(isSafeExternalUrl('intent://x#Intent;end')).toBe(false);
    expect(isSafeExternalUrl('')).toBe(false);
  });
});

describe('artistLinkEntries', () => {
  it('orders music services before socials, puts unknown keys last, and drops non-http(s) urls', () => {
    const out = artistLinkEntries({
      instagram: 'https://instagram.com/a',
      zzz: 'https://z.example',
      spotify: 'https://open.spotify.com/a',
      website: 'javascript:alert(1)',
      twitter: 'https://x.com/a',
    });
    expect(out.map((l) => l.key)).toEqual(['spotify', 'instagram', 'twitter', 'zzz']);
    expect(out[2]!.label).toBe('X (Twitter)');
  });

  it('returns an empty list for no links', () => {
    expect(artistLinkEntries(undefined)).toEqual([]);
  });
});

describe('pluralize', () => {
  it('uses the singular only for exactly one', () => {
    expect(pluralize(1, 'stage')).toBe('1 stage');
    expect(pluralize(0, 'stage')).toBe('0 stages');
    expect(pluralize(2, 'day')).toBe('2 days');
    expect(pluralize(2, 'entry', 'entries')).toBe('2 entries');
  });
});


describe('localIsoDate', () => {
  it('uses local calendar fields, zero-padded', () => {
    expect(localIsoDate(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
    expect(localIsoDate(new Date(2026, 11, 31, 0, 5))).toBe('2026-12-31');
  });
});

describe('localShortDate', () => {
  it('gives the month and day in the device zone, and nothing for an invalid date', () => {
    expect(localShortDate(new Date(2026, 1, 5, 23, 30).toISOString())).toBe(new Date(2026, 1, 5).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }));
    expect(localShortDate('')).toBe('');
    expect(localShortDate('not a date')).toBe('');
  });
});

describe('localDateTime', () => {
  const now = new Date(2026, 11, 25, 12, 0);
  const clock = (ms: number) => formatClock(ms);

  it('gives the date and the clock time in the device zone', () => {
    const at = new Date(2026, 11, 24, 19, 58);
    expect(localDateTime(at.toISOString(), now)).toBe(`Dec 24, ${clock(at.getTime())}`);
    expect(localDateWithYear(at.toISOString(), now)).toBe('Dec 24');
  });

  it('adds the year only when it is another year, over New Year too', () => {
    const lastYear = new Date(2025, 11, 24, 19, 58);
    expect(localDateWithYear(lastYear.toISOString(), now)).toBe('Dec 24, 2025');
    expect(localDateTime(lastYear.toISOString(), now)).toBe(`Dec 24, 2025, ${clock(lastYear.getTime())}`);
    expect(localDateWithYear(new Date(2026, 11, 31, 23, 0).toISOString(), new Date(2027, 0, 1, 1, 0))).toBe('Dec 31, 2026');
  });

  it('is empty for an invalid date', () => {
    expect(localDateTime('', now)).toBe('');
    expect(localDateWithYear('not a date', now)).toBe('');
  });

  it('follows the device zone', () => {
    const original = process.env.TZ;
    try {
      process.env.TZ = 'America/Los_Angeles';
      expect(localDateWithYear('2027-01-01T04:00:00.000Z', new Date('2027-01-02T12:00:00.000Z'))).toBe('Dec 31, 2026');
    } finally {
      if (original === undefined) delete process.env.TZ;
      else process.env.TZ = original;
    }
  });
});

// Here and not in analyticsNormalize.test.ts: that suite runs in vm worker threads, where setting TZ has no effect.
describe('formatDate', () => {
  it('shows the local calendar day of a timestamp and leaves a bare date alone', () => {
    const original = process.env.TZ;
    try {
      process.env.TZ = 'America/New_York';
      expect(formatDate('2026-12-22T02:30:00.000Z')).toBe('2026-12-21');
      expect(formatDate('2026-06-01')).toBe('2026-06-01');
      process.env.TZ = 'Asia/Tokyo';
      expect(formatDate('2026-12-22T20:30:00.000Z')).toBe('2026-12-23');
    } finally {
      if (original === undefined) delete process.env.TZ;
      else process.env.TZ = original;
    }
  });
});
