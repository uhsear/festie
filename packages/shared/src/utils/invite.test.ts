import { describe, it, expect } from 'vitest';
import {
  parseInviteCode,
  describeInvitePreview,
  inviteShareMessage,
  formatInviteExpiry,
  inviteErrorStatus,
  inviteStatusMessage,
  inviteIsDead,
  type InviteStatus,
} from './invite';
import { isValidInviteCode } from './inviteCode';
import type { InvitePreview } from '../types/api';

const preview: InvitePreview = {
  crewName: 'Tent 9',
  ownerName: 'asir',
  memberCount: 6,
  maxMembers: 30,
  spotsLeft: 24,
  festivalId: 'f1',
  festivalName: 'EDC Orlando',
  startDate: '2026-11-06',
  endDate: '2026-11-08',
  expiresAt: null,
};

describe('parseInviteCode', () => {
  it.each([
    ['k7xq2m', 'K7XQ2M'],
    [' https://festie.us/join/k7xq2m ', 'K7XQ2M'],
    ['festie.us/join/K7XQ2M', 'K7XQ2M'],
    ['https://festie.us/?joinCrew=k7xq2m', 'K7XQ2M'],
    ['festie://join/k7xq2m', 'K7XQ2M'],
    ['https://festie.us/join/k7xq2m?ref=abc', 'K7XQ2M'],
  ])('parses %s', (input, expected) => {
    expect(parseInviteCode(input)).toBe(expected);
  });

  it.each(['hello world', '', 'abc', 'https://festie.us/set/abc123', 'toolongcode12345'])('rejects %j', (input) => {
    expect(parseInviteCode(input)).toBeNull();
  });
});

describe('isValidInviteCode', () => {
  it.each(['ABC123', 'k7xq2m', 'abcd', 'A'.repeat(12)])('accepts %s', (code) => {
    expect(isValidInviteCode(code)).toBe(true);
  });

  it.each(['AB', 'A'.repeat(13), ' abcd', 'no way!', 'ſſſſ', '', null, undefined, 123456, ['ABC123']])(
    'rejects %j',
    (code) => {
      expect(isValidInviteCode(code)).toBe(false);
    },
  );
});

describe('describeInvitePreview', () => {
  it('describes a full preview', () => {
    expect(describeInvitePreview(preview)).toEqual({
      title: 'Tent 9',
      stateLine: 'Crew of 6, room for 24 more',
      festivalLine: 'EDC Orlando · Nov 6–8, 2026',
      ownerLine: 'Led by asir',
    });
  });

  it('says room for one more, and "full" for none', () => {
    expect(describeInvitePreview({ ...preview, spotsLeft: 1 }).stateLine).toBe('Crew of 6, room for 1 more');
    expect(describeInvitePreview({ ...preview, spotsLeft: 0 }).stateLine).toBe('Crew of 6, full');
    expect(describeInvitePreview({ ...preview, spotsLeft: -1 }).stateLine).toBe('Crew of 6, full');
  });

  it('leaves out missing festival and owner', () => {
    const d = describeInvitePreview({
      ...preview,
      festivalName: null,
      startDate: null,
      endDate: null,
      ownerName: null,
    });
    expect(d.festivalLine).toBeNull();
    expect(d.ownerLine).toBeNull();
  });

  it('keeps the festival name when dates are missing', () => {
    expect(describeInvitePreview({ ...preview, startDate: null, endDate: null }).festivalLine).toBe('EDC Orlando');
  });
});

describe('inviteShareMessage', () => {
  it('works with and without a url', () => {
    expect(inviteShareMessage('Tent 9')).toBe('Join "Tent 9" on Festie');
    expect(inviteShareMessage('Tent 9', 'https://festie.us/join/ABC123')).toBe(
      'Join "Tent 9" on Festie: https://festie.us/join/ABC123',
    );
  });
});

describe('formatInviteExpiry', () => {
  const now = Date.parse('2026-11-01T00:00:00Z');
  it('handles empty and invalid input', () => {
    expect(formatInviteExpiry(null, now)).toBeNull();
    expect(formatInviteExpiry(undefined, now)).toBeNull();
    expect(formatInviteExpiry('nope', now)).toBeNull();
  });
  it('formats past, minutes, hours and days', () => {
    expect(formatInviteExpiry('2026-10-31T00:00:00Z', now)).toBe('Expired');
    expect(formatInviteExpiry(new Date(now + 30_000).toISOString(), now)).toBe('Expires in 1 minute');
    expect(formatInviteExpiry(new Date(now + 10 * 60_000).toISOString(), now)).toBe('Expires in 10 minutes');
    expect(formatInviteExpiry(new Date(now + 3_600_000).toISOString(), now)).toBe('Expires in 1 hour');
    expect(formatInviteExpiry(new Date(now + 5 * 3_600_000).toISOString(), now)).toBe('Expires in 5 hours');
    expect(formatInviteExpiry(new Date(now + 86_400_000).toISOString(), now)).toBe('Expires in 1 day');
    expect(formatInviteExpiry(new Date(now + 46 * 86_400_000).toISOString(), now)).toBe('Expires in 46 days');
  });
});

describe('inviteErrorStatus', () => {
  it('maps statuses', () => {
    expect(inviteErrorStatus({ status: 404 })).toBe('invalid');
    expect(inviteErrorStatus({ status: 410 })).toBe('expired');
    expect(inviteErrorStatus({ status: 500 })).toBe('unreachable');
    expect(inviteErrorStatus({ status: 429 })).toBe('unreachable');
    expect(inviteErrorStatus(new TypeError('Failed to fetch'))).toBe('unreachable');
    expect(inviteErrorStatus(null)).toBe('unreachable');
  });
});

describe('locked invites', () => {
  it('maps 403 to locked with the locked message', () => {
    expect(inviteErrorStatus({ status: 403 })).toBe('locked');
    expect(inviteStatusMessage('locked', true)).toBe("This crew isn't taking new members.");
    expect(inviteStatusMessage('locked', false)).toBe("This crew isn't taking new members.");
  });
  it('inviteIsDead is true only for invalid, expired and locked', () => {
    const dead: InviteStatus[] = ['invalid', 'expired', 'locked'];
    const alive: InviteStatus[] = ['loading', 'ready', 'unreachable'];
    for (const s of dead) expect(inviteIsDead(s)).toBe(true);
    for (const s of alive) expect(inviteIsDead(s)).toBe(false);
  });
});

describe('inviteStatusMessage', () => {
  it('has copy for each status', () => {
    const statuses: InviteStatus[] = ['loading', 'ready', 'invalid', 'expired', 'unreachable'];
    const signedIn = statuses.map((s) => inviteStatusMessage(s, true));
    expect(signedIn[0]).toBeNull();
    expect(signedIn[1]).toBeNull();
    expect(signedIn[2]).toMatch(/couldn't find a crew/);
    expect(signedIn[3]).toMatch(/has expired/);
    expect(signedIn[4]).toMatch(/You can still join/);
  });
  it('asks guests to sign in when unreachable', () => {
    expect(inviteStatusMessage('unreachable', false)).toMatch(/Sign in or create an account/);
    expect(inviteStatusMessage('invalid', false)).toBe(inviteStatusMessage('invalid', true));
  });
});
