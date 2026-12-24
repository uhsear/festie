import { describe, expect, it } from 'vitest';
import { trackArrival, type Arrivals } from '../lib/compass';
import { read } from './read-source';

/** Feeds fixes in order and returns, for each one, the place whose arrival plays. */
function walk(...fixes: [place: string, inside: boolean][]): (string | null)[] {
  let arrivals: Arrivals = { planting: null, seen: {} };
  return fixes.map(([place, inside]) => (arrivals = trackArrival(arrivals, place, inside)).planting);
}

describe('the flag is planted once, by someone who walked there', () => {
  it('stands still when the compass opens at the place', () => {
    expect(walk(['a', true], ['a', true])).toEqual([null, null]);
  });

  it('plays when a fix outside is followed by one inside, and lasts while inside', () => {
    expect(walk(['a', false], ['a', true], ['a', true])).toEqual([null, 'a', 'a']);
  });

  it('stops on the way out, and GPS noise out and in again does not repeat it', () => {
    expect(walk(['a', false], ['a', true], ['a', false], ['a', true])).toEqual([null, 'a', null, null]);
  });

  it('keeps each place apart when the target changes', () => {
    expect(walk(['a', false], ['b', true])).toEqual([null, null]);
    expect(walk(['a', false], ['a', true], ['b', true], ['a', true])).toEqual([null, 'a', null, null]);
    expect(walk(['a', false], ['a', true], ['b', false], ['b', true])).toEqual([null, 'a', null, 'b']);
  });

  it('returns the same record when nothing changed, so a render never loops', () => {
    const outside = trackArrival({ planting: null, seen: {} }, 'a', false);
    expect(trackArrival(outside, 'a', false)).toBe(outside);
    const inside = trackArrival(outside, 'a', true);
    expect(trackArrival(inside, 'a', true)).toBe(inside);
  });

  it('is only for a crew meeting point: an SOS, a crewmate and explicit coordinates keep the tick', () => {
    expect(read('components/CrewSos.tsx')).not.toContain('planted');
    expect(read('components/MeetingPointCompass.tsx')).toContain('planted = false');
    expect(read('app/compass.tsx')).toContain(
      "planted={!hasExplicit && !usePeer && (mp != null || targets[0]?.kind === 'meeting-point')}",
    );
  });
});

const FILES = ['app/compass.tsx', 'components/MeetingPointCompass.tsx', 'components/PeerNudge.tsx'];
const ALLOWED = [
  'react',
  'react-native',
  'expo-router',
  'expo-location',
  '@expo/vector-icons',
];

describe('T52 mobile compass points at people', () => {
  it('compass.tsx uses the shared targets, staleness check, clock and nudge', () => {
    const src = read('app/compass.tsx');
    expect(src).toContain('compassTargets(');
    expect(src).toContain('isPeerStale(');
    expect(src).toContain('useNow(');
    expect(src).toContain('PeerNudge');
    expect(src).not.toContain('pickActiveWithCoords');
  });

  it('bare /compass with only a live peer treats that peer as the ?peer= target', () => {
    const src = read('app/compass.tsx');
    expect(src).toMatch(/targets\[0\]\?\.kind === 'peer' \? targets\[0\]\.id/);
    expect(src).toContain('const peerId = peerParam ?? fallbackPeerId');
    expect(src).toContain('router.setParams({ peer: fallbackPeerId })');
  });

  it('an archived festival drops old points from the targets but still opens a tapped ?mpId=', () => {
    const src = read('app/compass.tsx');
    expect(src).toContain('const readOnly = useFestivalReadOnly();');
    expect(src).toContain('meetingPoints: readOnly ? [] : meetingPoints');
    expect(src).toContain('[meetingPoints, readOnly, peers, selfId, now]');
    expect(src).toContain('meetingPoints.find((p) => p.id === mpId');
    expect(src).toContain('action={readOnly ? undefined : {');
  });

  it('a peer missing from crewMembers is not named Someone', () => {
    const src = read('app/compass.tsx');
    expect(src).toContain("member ? crewMemberName(member) : ''");
  });

  it('MeetingPointCompass uses buildPursuit and does not restart watchers on target moves', () => {
    const src = read('components/MeetingPointCompass.tsx');
    expect(src).toContain('buildPursuit(');
    expect(src).not.toMatch(/import[^;]*\betaMinutes\b/);
    const deps = src.match(/\}, \[([^\]]*\bretry\b[^\]]*)\]\)/);
    expect(deps?.[1]).toBeDefined();
    expect(deps![1]).not.toContain('targetCoord');
  });

  it('MeetingPointCompass works out the distance label per position, not per heading reading', () => {
    const src = read('components/MeetingPointCompass.tsx');
    expect(src).toContain('useMemo(() => buildPursuit(origin, targetCoord), [origin, targetCoord])');
    expect(src).not.toContain('formatDistance');
  });

  it('PeerNudge uses the shared hook and a polite live region', () => {
    const src = read('components/PeerNudge.tsx');
    expect(src).toContain('useNudge(');
    expect(src).toContain('accessibilityLiveRegion');
  });

  it('imports stay relative, declared mobile deps, or @festie/shared', () => {
    for (const f of FILES) {
      const specs = [...read(f).matchAll(/from '([^']+)'/g)].map((m) => m[1]!);
      for (const spec of specs) {
        const ok = spec.startsWith('.') || ALLOWED.includes(spec) || spec.startsWith('@festie/shared/');
        expect(ok, `${f}: ${spec}`).toBe(true);
      }
    }
  });

  it('uses no raw fontSize', () => {
    for (const f of FILES) {
      expect(read(f), f).not.toMatch(/fontSize:/);
    }
  });
});
