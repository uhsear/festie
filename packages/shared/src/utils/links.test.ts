import { describe, it, expect } from 'vitest';
import {
  FESTIE_ORIGIN,
  FESTIE_SCHEME,
  buildJoinUrl,
  buildSetUrl,
  buildPicksShareUrl,
  buildPublicScheduleUrl,
  buildHomeUrl,
  buildFestivalPageUrl,
  buildAppDeepLink,
  primarySpotifyArtist,
  buildPlanQrUrl,
  extractPlanSnapshotText,
  buildCalendarLinks,
  safeReturnPath,
} from './links';
import { FESTIVAL_SHARE_COPY } from '../constants/copy';
import type { FestivalSet } from '../types/domain';
import { encodePlanSnapshot, decodePlanSnapshot, isPlanQrTooLong } from './planSnapshot';

describe('links — buildJoinUrl', () => {
  it('builds the production join link by default', () => {
    expect(buildJoinUrl('ABC123')).toBe('https://festie.us/join/ABC123');
  });

  it('uses a runtime origin override (web dev/preview hosts)', () => {
    expect(buildJoinUrl('ABC123', 'http://localhost:5173')).toBe(
      'http://localhost:5173/join/ABC123',
    );
  });

  it('percent-encodes the invite code', () => {
    expect(buildJoinUrl('a b/c?')).toBe('https://festie.us/join/a%20b%2Fc%3F');
  });

  it('collapses a trailing slash on the origin so there is no double slash', () => {
    expect(buildJoinUrl('X', 'https://festie.us/')).toBe('https://festie.us/join/X');
  });
});

describe('links — buildSetUrl', () => {
  it('builds the production set deep link by default', () => {
    expect(buildSetUrl('set-42')).toBe('https://festie.us/set/set-42');
  });

  it('honours an origin override and encodes the id', () => {
    expect(buildSetUrl('a/b', 'https://staging.festie.us')).toBe(
      'https://staging.festie.us/set/a%2Fb',
    );
  });
});

describe('links — buildPicksShareUrl', () => {
  it('mirrors the GET /s/:profileId server route', () => {
    expect(buildPicksShareUrl('p1')).toBe('https://festie.us/s/p1');
  });

  it('encodes the profile id', () => {
    expect(buildPicksShareUrl('p 1')).toBe('https://festie.us/s/p%201');
  });
});

describe('links — buildHomeUrl', () => {
  it('returns the production origin by default', () => {
    expect(buildHomeUrl()).toBe('https://festie.us');
    expect(buildHomeUrl()).toBe(FESTIE_ORIGIN);
  });

  it('strips a trailing slash from a passed origin', () => {
    expect(buildHomeUrl('http://localhost:5173/')).toBe('http://localhost:5173');
  });
});

describe('links — buildAppDeepLink', () => {
  it('preserves an absolute path (festie:///find)', () => {
    expect(buildAppDeepLink('/find')).toBe('festie:///find');
  });

  it('preserves a scheme-relative path (festie://set/123)', () => {
    expect(buildAppDeepLink('set/123')).toBe('festie://set/123');
  });

  it('uses the exported scheme constant', () => {
    expect(buildAppDeepLink('').startsWith(FESTIE_SCHEME)).toBe(true);
  });
});

describe('links — buildPublicScheduleUrl', () => {
  it('builds the vanity schedule URL and encodes the username', () => {
    expect(buildPublicScheduleUrl('raver_1')).toBe('https://festie.us/s/u/raver_1');
    expect(buildPublicScheduleUrl('a b', 'http://localhost:5173/')).toBe('http://localhost:5173/s/u/a%20b');
  });
});

describe('links — primarySpotifyArtist', () => {
  const set = (artists: Array<{ name: string; links?: Record<string, string> }>) =>
    ({ id: 's', festivalId: 'f', stageId: 'st', startTime: '', endTime: '', createdAt: '', updatedAt: '', artists }) as FestivalSet;
  it('skips a Spotify link that is not an artist URL', () => {
    const s = set([
      { name: 'A', links: { spotify: 'https://open.spotify.com/user/abc' } },
      { name: 'B', links: { spotify: 'https://open.spotify.com/artist/xyz789' } },
    ]);
    expect(primarySpotifyArtist(s)).toEqual({ name: 'B', url: 'https://open.spotify.com/artist/xyz789' });
  });
  it('returns null when no artist qualifies', () => {
    expect(primarySpotifyArtist(set([{ name: 'A' }, { name: 'B', links: { instagram: 'x' } }]))).toBeNull();
    expect(primarySpotifyArtist({ ...set([]), artists: undefined })).toBeNull();
  });
});

describe('links - plan QR url', () => {
  it('puts the snapshot in the hash', () => {
    expect(buildPlanQrUrl('abc_-1')).toBe('https://festie.us/p#abc_-1');
    expect(buildPlanQrUrl('x', 'http://localhost:5173/')).toBe('http://localhost:5173/p#x');
  });

  it('flags a URL past the 2331 bytes of a level-M QR code', () => {
    const base = buildPlanQrUrl('');
    expect(isPlanQrTooLong(buildPlanQrUrl('a'.repeat(2331 - base.length)))).toBe(false);
    expect(isPlanQrTooLong(buildPlanQrUrl('a'.repeat(2332 - base.length)))).toBe(true);
  });

  it('extracts the hash text from the URL form', () => {
    expect(extractPlanSnapshotText('https://festie.us/p#abc_-1')).toBe('abc_-1');
    expect(extractPlanSnapshotText('  https://festie.us/p/#abc  ')).toBe('abc');
  });

  it('returns anything else unchanged', () => {
    expect(extractPlanSnapshotText('eyJ2IjoxfQ')).toBe('eyJ2IjoxfQ');
    expect(extractPlanSnapshotText('https://evil.example/x#abc')).toBe('https://evil.example/x#abc');
    expect(extractPlanSnapshotText('https://festie.us/p#abc?x=1')).toBe('https://festie.us/p#abc?x=1');
    expect(extractPlanSnapshotText(42)).toBe(42);
  });

  it('round-trips an encoded snapshot', () => {
    const encoded = encodePlanSnapshot({
      festivalId: 'f1',
      festivalName: 'Fest',
      picks: [{ setId: 's1', priority: 'must' }],
    });
    const decoded = decodePlanSnapshot(extractPlanSnapshotText(buildPlanQrUrl(encoded)));
    expect(decoded.ok).toBe(true);
  });
});

describe('links - buildCalendarLinks', () => {
  it('maps https and http feeds to webcal and Google', () => {
    for (const scheme of ['https', 'http']) {
      const feed = `${scheme}://festie.us/cal/tok.ics`;
      const links = buildCalendarLinks(feed);
      expect(links.httpsUrl).toBe(feed);
      expect(links.webcalUrl).toBe('webcal://festie.us/cal/tok.ics');
      expect(links.googleUrl).toBe(
        `https://calendar.google.com/calendar/render?cid=${encodeURIComponent('webcal://festie.us/cal/tok.ics')}`,
      );
    }
  });
});

describe('links — safeReturnPath', () => {
  it.each(['/set/abc', '/picks?day=2', '/(tabs)/picks'])('accepts the in-app path %s', (path) => {
    expect(safeReturnPath(path)).toBe(path);
  });

  it.each([
    '//evil.com',
    '/\\evil.com',
    'https://evil.com',
    'javascript:alert(1)',
    '',
    42,
    undefined,
    '/login',
    '/register?next=/x',
    '/forgot-password',
    '/(auth)/login',
    '/set/a\nb',
    `/${'a'.repeat(512)}`,
  ])('rejects %j', (raw) => {
    expect(safeReturnPath(raw)).toBeNull();
  });

  it('accepts a path of exactly 512 characters', () => {
    const path = `/${'a'.repeat(511)}`;
    expect(safeReturnPath(path)).toBe(path);
  });
});

describe('links — buildFestivalPageUrl', () => {
  it('builds the production page link by default', () => {
    expect(buildFestivalPageUrl('edc-orlando-2026')).toBe('https://festie.us/f/edc-orlando-2026');
  });

  it('uses an origin override and collapses its trailing slash', () => {
    expect(buildFestivalPageUrl('edc-orlando-2026', 'http://localhost:5173/')).toBe(
      'http://localhost:5173/f/edc-orlando-2026',
    );
  });

  it('percent-encodes the slug', () => {
    expect(buildFestivalPageUrl('a b')).toMatch(/\/f\/a%20b$/);
  });

  it('appends the share source as ?ref= only when given', () => {
    expect(buildFestivalPageUrl('edc', undefined, 'share-festival')).toBe('https://festie.us/f/edc?ref=share-festival');
    expect(buildFestivalPageUrl('edc', 'http://localhost:5173/', 'share-wrap')).toBe(
      'http://localhost:5173/f/edc?ref=share-wrap',
    );
    expect(buildFestivalPageUrl('edc', undefined, '')).toBe('https://festie.us/f/edc');
  });
});

describe('FESTIVAL_SHARE_COPY', () => {
  it('builds the share text and accessible name', () => {
    expect(FESTIVAL_SHARE_COPY.text('X')).toBe('X lineup and set times on Festie');
    expect(FESTIVAL_SHARE_COPY.a11y('X')).toBe('Share X');
  });
});
