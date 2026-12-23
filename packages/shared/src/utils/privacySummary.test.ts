import { describe, it, expect } from 'vitest';
import { buildPrivacySummary } from './privacySummary';
import { PRIVACY_COPY as C } from '../constants/privacyCopy';
import { DISCORD_COPY } from '../constants/discordCopy';

type Input = Parameters<typeof buildPrivacySummary>[0];
const input = (over: Partial<Input> = {}): Input => ({
  user: {},
  shareIntent: null,
  statusLocations: [],
  myStatus: null,
  crewNameById: (id: string) => (id === 'c1' ? 'Crew One' : null),
  activeCrewName: 'Crew One',
  formatClock: (iso: string) => `T(${iso})`,
  ...over,
});
const row = (r: ReturnType<typeof buildPrivacySummary>, key: string) => r.rows.find((x) => x.key === key)!;
const loc = (crewName: string, capturedAt: string | null = null) => ({ crewId: crewName, crewName, capturedAt });

describe('buildPrivacySummary', () => {
  it('all off', () => {
    const r = buildPrivacySummary(input());
    expect(r.canStop).toBe(false);
    expect(r.rows.map((x) => x.key)).toEqual([
      'publicPage',
      'picksLinks',
      'paymentHandles',
      'liveLocation',
      'statusLocation',
      'profile',
    ]);
    expect(row(r, 'publicPage').value).toBe(C.publicPage.off);
    expect(row(r, 'paymentHandles').value).toBe(C.paymentHandles.none);
    expect(row(r, 'liveLocation').value).toBe(C.liveLocation.off);
    expect(row(r, 'statusLocation').value).toBe(C.statusLocation.off);
    expect(row(r, 'statusLocation').active).toBe(false);
  });

  it('Discord sharing alone is listed and can be stopped', () => {
    const r = buildPrivacySummary(input({ discordSharing: true }));
    expect(row(r, 'discordPicks').label).toBe(DISCORD_COPY.shareRowLabel);
    expect(row(r, 'discordPicks').value).toBe(C.discordPicks.on);
    expect(row(r, 'discordPicks').active).toBe(true);
    expect(r.canStop).toBe(true);
    const off = buildPrivacySummary(input({ discordSharing: false }));
    expect(row(off, 'discordPicks').value).toBe(C.discordPicks.off);
    expect(off.canStop).toBe(false);
  });

  it('public page and two handles', () => {
    const r = buildPrivacySummary(input({ user: { publicSchedule: true, venmoHandle: 'v', paypalHandle: 'p' } }));
    expect(r.canStop).toBe(true);
    expect(row(r, 'publicPage').active).toBe(true);
    expect(row(r, 'paymentHandles').value).toBe('Your crews see Venmo · PayPal.');
  });

  it('live share and paused share', () => {
    const on = buildPrivacySummary(input({ shareIntent: { crewId: 'c1', expiresAt: 'X', paused: false } }));
    expect(row(on, 'liveLocation').value).toBe('Sharing with Crew One until T(X).');
    expect(on.canStop).toBe(true);
    const paused = buildPrivacySummary(input({ shareIntent: { crewId: 'c1', expiresAt: 'X', paused: true } }));
    expect(row(paused, 'liveLocation').value).toBe('Paused for Crew One until T(X).');
  });

  it('an unknown crew id in shareIntent says your crew', () => {
    const r = buildPrivacySummary(input({ shareIntent: { crewId: 'zz', expiresAt: 'X', paused: false } }));
    expect(row(r, 'liveLocation').value).toBe('Sharing with your crew until T(X).');
  });

  it('statusLocations with one entry, with and without a capture time', () => {
    const a = buildPrivacySummary(input({ statusLocations: [loc('Desert Crew', 'Y')] }));
    expect(row(a, 'statusLocation').value).toBe('Desert Crew sees where you were at T(Y).');
    expect(row(a, 'statusLocation').active).toBe(true);
    expect(a.canStop).toBe(true);
    const b = buildPrivacySummary(input({ statusLocations: [loc('Desert Crew')] }));
    expect(row(b, 'statusLocation').value).toBe('Desert Crew sees where you were recently.');
  });

  it('statusLocations with two entries counts the crews', () => {
    const r = buildPrivacySummary(input({ statusLocations: [loc('A', 'Y'), loc('B')] }));
    expect(row(r, 'statusLocation').value).toBe('2 crews see where you were last.');
    expect(r.canStop).toBe(true);
  });

  it('null statusLocations falls back to myStatus', () => {
    const a = buildPrivacySummary(input({ statusLocations: null, myStatus: { latitude: 1, location_captured_at: 'Y' } }));
    expect(row(a, 'statusLocation').value).toBe('Crew One sees where you were at T(Y).');
    expect(a.canStop).toBe(true);
    const b = buildPrivacySummary(
      input({ statusLocations: null, myStatus: { latitude: 1, location_captured_at: null }, activeCrewName: null }),
    );
    expect(row(b, 'statusLocation').value).toBe('Your crew sees where you were recently.');
    expect(buildPrivacySummary(input({ statusLocations: null, myStatus: { latitude: null } })).canStop).toBe(false);
  });

  it('an empty statusLocations array wins over a stale myStatus', () => {
    const r = buildPrivacySummary(input({ statusLocations: [], myStatus: { latitude: 1 } }));
    expect(r.canStop).toBe(false);
  });

  it('keeps Stop all sharing available and never says nothing is shared when the status fetch failed', () => {
    const r = buildPrivacySummary(input({ statusLocations: null, statusFailed: true }));
    expect(r.canStop).toBe(true);
    expect(r.statusKnown).toBe(false);
    expect(row(r, 'statusLocation').value).toBe(C.statusLocation.unknown);
  });

  it('is not known while the status fetch is loading', () => {
    const r = buildPrivacySummary(input({ statusLocations: null, statusLoading: true }));
    expect(r.statusKnown).toBe(false);
    expect(row(r, 'statusLocation').value).toBe(C.statusLocation.checking);
    expect(buildPrivacySummary(input()).statusKnown).toBe(true);
  });

  const shorts = (r: ReturnType<typeof buildPrivacySummary>) =>
    Object.fromEntries(r.rows.map((x) => [x.key, x.short]));

  it('gives a short word only to rows that lose no fact by it', () => {
    expect(shorts(buildPrivacySummary(input({ discordSharing: false })))).toEqual({
      publicPage: undefined,
      picksLinks: undefined,
      paymentHandles: 'None',
      liveLocation: 'Off on this device',
      statusLocation: undefined,
      discordPicks: 'Off',
      profile: undefined,
    });
  });

  it('keeps the full sentence on every row when everything is shared', () => {
    const r = buildPrivacySummary(
      input({
        user: { publicSchedule: true, venmoHandle: 'v' },
        shareIntent: { crewId: 'c1', expiresAt: 'X', paused: true },
        statusLocations: [loc('A', 'Y')],
        discordSharing: true,
      }),
    );
    expect(r.rows.filter((x) => x.short !== undefined)).toEqual([]);
  });

  it('says on the row itself who sees picks and what an offline status can carry', () => {
    const r = buildPrivacySummary(input());
    expect(row(r, 'publicPage').value).toBe(C.publicPage.off);
    expect(row(r, 'publicPage').short).toBeUndefined();
    expect(row(r, 'statusLocation').value).toBe(C.statusLocation.off);
    expect(row(r, 'statusLocation').short).toBeUndefined();
  });
});
