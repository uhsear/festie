import { describe, expect, it } from 'vitest';
import { plantsFlag } from '@festie/shared/utils/guide';
import { trackArrival, type Arrivals } from '../lib/compass';
import { listPlaces, locate, type GuideWorld } from '../lib/guidePlaces';
import { readGuideStart } from '../lib/guideRoute';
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

  it('is only for a place: an SOS and a friend get no flag', () => {
    expect(read('components/CrewSos.tsx')).not.toContain('planted');
    expect(read('components/MeetingPointCompass.tsx')).toContain('planted = false');
    expect((['peer', 'sos'] as const).map(plantsFlag)).toEqual([false, false]);
    expect((['meeting-point', 'stage', 'amenity', 'gate', 'zone'] as const).map(plantsFlag)).toEqual([true, true, true, true, true]);
    expect(read('components/guide/GuideView.tsx')).toContain('if (!plantsFlag(place.kind)) return <GuidePerson');
  });
});

const FILES = ['app/compass.tsx', 'components/guide/GuideView.tsx', 'hooks/useGuide.ts', 'components/MeetingPointCompass.tsx', 'components/PeerNudge.tsx'];
const ALLOWED = [
  'react',
  'react-native',
  'react-native-reanimated',
  'react-native-safe-area-context',
  'react-native-worklets',
  'expo-router',
  'expo-location',
  '@expo/vector-icons',
];

const NOW = Date.UTC(2027, 2, 6, 20);
const ago = (s: number) => new Date(NOW - s * 1000).toISOString();
const ben = (s: number) => ({ userId: 'ben', username: 'ben_b', lat: 35.002, lng: -86, accuracy: 5, capturedAt: ago(s), serverAt: ago(s) });
const world = (over: object = {}) => ({
  stagePins: [], amenityPins: [], zones: [], sets: [], days: [], sos: [], members: [], selfUserId: 'me', blockedUserIds: [], lostContact: {}, readOnly: false,
  meetingPoints: [{ id: 'm1', label: 'Cactus', latitude: 35.001, longitude: -86 }], peers: { ben: ben(5) }, ...over,
}) as unknown as GuideWorld;
const keysOf = (w: GuideWorld, current: string | null = null) => listPlaces(w, current, NOW).map((p) => p.key);

describe('T52 mobile guide leads to people', () => {
  it('uses the shared targets, drops a friend whose position is stale, and can nudge', () => {
    expect(keysOf(world())).toEqual(['mp:m1', 'peer:ben']);
    expect(keysOf(world({ peers: { ben: ben(130) } }))).toEqual(['mp:m1']);
    const src = read('hooks/useGuide.ts');
    expect(src).toContain('listPlaces(');
    expect(src).toContain('useNudge(');
  });

  it('says that a friend stopped sharing, or that only the position got too old', () => {
    const start = { key: 'peer:ben' };
    const last = locate(world(), listPlaces(world(), null, NOW), start, null, null, NOW)!.place;
    const lostIn = (w: GuideWorld) => locate(w, listPlaces(w, 'peer:ben', NOW), start, last, null, NOW)!.lost;
    expect(lostIn(world())).toBeNull();
    expect(lostIn(world({ peers: {} }))).toBe('ended');
    expect(lostIn(world({ peers: {}, lostContact: { ben: 'x' } }))).toBe('no-position');
  });

  it('bare /compass asks "Where to?" and picks nobody by itself', () => {
    expect(readGuideStart({})).toBeNull();
    expect(locate(world(), listPlaces(world(), null, NOW), null, null, null, NOW)).toBeNull();
    expect(readGuideStart({ peer: 'ben' })).toEqual({ key: 'peer:ben' });
  });

  it('an archived festival drops old points from the targets but still opens a tapped ?mpId=', () => {
    const archived = world({ readOnly: true });
    expect(keysOf(archived)).toEqual(['peer:ben']);
    const start = readGuideStart({ mpId: 'm1' }) as { key: string };
    expect(keysOf(archived, start.key)).toContain('mp:m1');
    expect(locate(archived, listPlaces(archived, start.key, NOW), start, null, null, NOW)).toMatchObject({ place: { name: 'Cactus' }, lost: null });
    expect(read('hooks/useGuide.ts')).toContain('const readOnly = useFestivalReadOnly();');
  });

  it('a peer missing from crewMembers is not named Someone', () => {
    const shares = locate(world(), listPlaces(world(), null, NOW), { key: 'peer:ben' }, null, null, NOW);
    expect(shares!.place.name).toBe('ben_b');
    const quiet = locate(world({ peers: {} }), [], { key: 'peer:ben' }, null, null, NOW);
    expect(quiet!.place.name).toBe('Crew member');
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
