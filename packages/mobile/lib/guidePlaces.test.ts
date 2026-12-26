import { describe, expect, it } from 'vitest';
import type { MapPin } from '@festie/shared/utils';
import { listPlaces, locate, placeTypeName, POINT_KEY, type GuideWorld } from './guidePlaces';

const NOW = Date.UTC(2027, 2, 6, 20);
const AT = { latitude: 35, longitude: -86 };
const iso = (ms: number) => new Date(ms).toISOString();

const pin = (id: string, latitude: number, over: Partial<MapPin> = {}) => ({ id, kind: 'stage', label: id, latitude, longitude: -86, ...over }) as MapPin;
const spot = (id: string, over: object = {}) => ({ id, crew_id: 'c1', label: `Spot ${id}`, latitude: 35.001, longitude: -86, ...over });
const peer = (userId: string, over: object = {}) => ({ userId, username: `${userId}_name`, lat: 35.002, lng: -86, accuracy: 5, capturedAt: iso(NOW - 4_000), serverAt: iso(NOW - 4_000), ...over });
const sos = (userId: string, position: object | null = { lat: 35.003, lng: -86, capturedAt: iso(NOW - 4_000) }) => ({ crewId: 'c1', userId, username: `${userId}_name`, raisedAt: iso(NOW - 4_000), position });

function world(over: object = {}): GuideWorld {
  return {
    stagePins: [pin('Mesa', 35.004), pin('Dune', 35.005)],
    amenityPins: [pin('w1', 35.009, { kind: 'amenity', amenityType: 'water', label: 'Water' }), pin('w2', 35.001, { kind: 'amenity', amenityType: 'water', label: 'Water' })],
    zones: [], sets: [], days: [], meetingPoints: [spot('m1')], peers: { ben: peer('ben') }, sos: [], members: [{ userId: 'ben', name: 'Ben' }, { userId: 'ann', name: 'Ann' }],
    selfUserId: 'me', blockedUserIds: [], lostContact: {}, readOnly: false, ...over,
  } as unknown as GuideWorld;
}
const keys = (w: GuideWorld, current: string | null = null) => listPlaces(w, current, NOW).map((p) => p.key);
const find = (w: GuideWorld, key: string, last: Parameters<typeof locate>[3] = null) => locate(w, listPlaces(w, last?.key ?? key, NOW), { key }, last, AT, NOW);

describe('the list of places', () => {
  it('keeps the meeting spot that you walk to after its time ran out', () => {
    const w = world({ meetingPoints: [spot('old', { expires_at: iso(NOW - 60_000) }), spot('m1')] });
    expect(keys(w)).not.toContain('mp:old');
    expect(keys(w, 'mp:old')).toContain('mp:old');
  });

  it('has only people at an archived festival, and the spot of a tapped link', () => {
    const w = world({ readOnly: true });
    expect(keys(w)).toEqual(['peer:ben']);
    expect(keys(w, 'mp:m1').sort()).toEqual(['mp:m1', 'peer:ben']);
  });
});

describe('the target of a key', () => {
  it.each(['mp:m1', 'peer:ben', 'stage:Mesa', 'amenity:w1'])('finds %s', (key) => expect(find(world(), key)).toMatchObject({ place: { key }, lost: null }));

  it('opens the list for a key that nobody knows', () => {
    for (const key of ['mp:nope', 'stage:nope', 'amenity:nope', 'zone:nope', 'sos:nope', 'near:medical']) expect(find(world(), key)).toBeNull();
    expect(locate(world(), [], null, null, AT, NOW)).toBeNull();
  });

  it('names a friend who does not share, and never leads to yourself or for a guest', () => {
    expect(find(world(), 'peer:ann')).toMatchObject({ place: { kind: 'peer', name: 'Ann' }, lost: 'ended' });
    expect(find(world({ lostContact: { ann: 'x' } }), 'peer:ann')).toMatchObject({ lost: 'no-position' });
    expect(find(world(), 'peer:me')).toBeNull();
    expect(find(world({ selfUserId: null }), 'peer:ann')).toBeNull();
  });

  it('says that an SOS or a spot has no position', () => {
    expect(find(world({ sos: [sos('ann', null)] }), 'sos:ann')).toMatchObject({ place: { kind: 'sos', name: 'Ann' }, lost: 'no-position' });
    expect(find(world({ meetingPoints: [spot('m2', { latitude: null, longitude: null })] }), 'mp:m2')).toMatchObject({ place: { name: 'Spot m2' }, lost: 'no-position' });
  });

  it('takes the nearest place of a type once a position is there, and keeps it', () => {
    const w = world();
    const places = listPlaces(w, null, NOW);
    expect(locate(w, places, { key: 'near:water' }, null, null, NOW)).toMatchObject({ place: { key: 'near:water' }, lost: null });
    const first = locate(w, places, { key: 'near:water' }, null, AT, NOW)!.place;
    expect(first.key).toBe('amenity:w2');
    expect(locate(w, places, { key: 'near:water' }, first, { latitude: 35.009, longitude: -86 }, NOW)!.place.key).toBe('amenity:w2');
  });
});

it('calls each type what the map calls it', () => {
  expect(['medical', 'exit', 'entrance', 'toilet', 'atm'].map(placeTypeName)).toEqual(['First aid', 'Way out', 'Entrance', 'Restrooms', 'ATM']);
});

describe('a target that goes away', () => {
  const ben = find(world(), 'peer:ben')!.place;

  it('keeps the name and the last spot of a friend who stopped, and finds a friend who is back', () => {
    expect(find(world({ peers: {} }), 'peer:ben', ben)).toEqual({ place: ben, lost: 'ended' });
    expect(find(world({ peers: {}, lostContact: { ben: 'x' } }), 'peer:ben', ben)).toEqual({ place: ben, lost: 'no-position' });
    expect(find(world(), 'peer:ben', ben)!.lost).toBeNull();
  });

  it('closes the way to a friend who is blocked now', () => {
    expect(find(world({ blockedUserIds: ['ben'] }), 'peer:ben', ben)!.lost).toBe('ended');
    expect(find(world({ blockedUserIds: ['ben'], peers: {}, lostContact: { ben: 'x' } }), 'peer:ben', ben)!.lost).toBe('ended');
  });

  it('says that a friend who is only quiet lost contact, before and after the store notices it', () => {
    const old = { capturedAt: iso(NOW - 121_000), serverAt: iso(NOW - 121_000) };
    const lost = (over: object, more: object = {}) => find(world({ peers: { ben: peer('ben', { ...old, ...over }) }, ...more }), 'peer:ben', ben)!.lost;
    expect(lost({})).toBe('no-position');
    expect(lost({ expiresAt: iso(NOW + 60_000) })).toBe('no-position');
    expect(lost({ expiresAt: iso(NOW - 1) })).toBe('ended');
    expect(lost({}, { blockedUserIds: ['ben'] })).toBe('ended');
    // Also when the guide opens only now.
    expect(find(world({ peers: { ben: peer('ben', old) } }), 'peer:ben')!.lost).toBe('no-position');
  });

  it('tells a cleared SOS from one that lost its position', () => {
    const call = find(world({ sos: [sos('ann')] }), 'sos:ann')!.place;
    expect(find(world(), 'sos:ann', call)!.lost).toBe('ended');
    expect(find(world({ sos: [sos('ann', null)] }), 'sos:ann', call)!.lost).toBe('no-position');
  });

  it('leads on to a friend while another member sends an SOS, and to the SOS of that friend', () => {
    expect(find(world({ sos: [sos('ann')] }), 'peer:ben', ben)).toMatchObject({ place: { key: 'peer:ben' }, lost: null });
    expect(find(world({ sos: [sos('ann'), sos('ben')] }), 'peer:ben', ben)).toMatchObject({ place: { key: 'sos:ben' }, lost: null });
  });

  it('finds a deleted meeting spot gone', () => {
    const { place } = find(world(), 'mp:m1')!;
    expect(find(world({ meetingPoints: [] }), 'mp:m1', place)!.lost).toBe('ended');
  });
});

describe('a point from an old link', () => {
  const w = world();
  const places = listPlaces(w, null, NOW);

  it('is the place that stands on it', () => {
    expect(locate(w, places, { name: 'Somewhere', coord: { latitude: 35.004, longitude: -86 } }, null, AT, NOW)).toMatchObject({ place: { key: 'stage:Mesa' }, lost: null });
  });

  it('is a plain spot elsewhere, and never gets lost', () => {
    const start = { name: 'My tent', coord: { latitude: 35.5, longitude: -86 } };
    const { place } = locate(w, places, start, null, AT, NOW)!;
    expect(place).toMatchObject({ key: POINT_KEY, kind: 'meeting-point', name: 'My tent' });
    expect(locate(w, places, start, place, AT, NOW)).toEqual({ place, lost: null });
  });

  it('does not stick to a friend who happens to stand there', () => {
    expect(locate(w, places, { name: 'My tent', coord: { latitude: 35.002, longitude: -86 } }, null, AT, NOW)!.place.key).toBe(POINT_KEY);
  });

  it('is closed anywhere inside a no-go area, and at the middle of one that lies outside it', () => {
    // A U that is open to the north: its middle lies in the bay.
    const rings = [[[-86, 35.1], [-85.997, 35.1], [-85.997, 35.103], [-85.998, 35.103], [-85.998, 35.101], [-85.999, 35.101], [-85.999, 35.103], [-86, 35.103]]];
    const centroid = { latitude: 35.10175, longitude: -85.9985 };
    const closed = world({ zones: [{ id: 'pit', label: '', color: '#ff5277', rings, centroid }], isNoGo: (z: { color: string }) => z.color === '#ff5277' });
    const at = (latitude: number, longitude: number) => locate(closed, listPlaces(closed, null, NOW), { name: 'Link', coord: { latitude, longitude } }, null, AT, NOW);
    expect(at(35.1005, -85.9999)).toBeNull();
    expect(at(centroid.latitude, centroid.longitude)).toBeNull();
    expect(at(35.1025, -85.9985)!.place.key).toBe(POINT_KEY);
    expect(at(35.0999, -85.9985)!.place.key).toBe(POINT_KEY);
  });
});
