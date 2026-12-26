// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { describe, expect, it } from 'vitest';
import { COPY } from '../constants/copy';
import { LIST_COPY, LINE_COPY, MARK_COPY } from '../constants/mapCopy';
import { makeFestivalSet } from '../test-fixtures/festivalSet';
import type { AmenityType, CrewMeetingPoint, FestivalDay, FestivalMapConfig, PeerLocation, SosEntry, Stage } from '../types/domain';
import { buildMapDock, dockShape, viewForPick, type DockCard, type DockSection, type MapDockInput, type MapView } from './mapDock';

const ZONE = 'America/Chicago';
/** Saturday, August 1, 10:00 PM at the festival. */
const NOW = Date.parse('2026-08-02T03:00:00Z');
const MIN = 60_000;
const iso = (ms: number) => new Date(ms).toISOString();

/** Metres north and east of the middle of the festival. */
const spot = (north: number, east = 0) => ({
  latitude: 41.87 + north / 111_195,
  longitude: -87.62 + east / (111_195 * Math.cos((41.87 * Math.PI) / 180)),
});
const lngLat = (north: number, east = 0): [number, number] => [spot(north, east).longitude, spot(north, east).latitude];

const stage = (id: string, name: string, at: { latitude: number; longitude: number } | null, color?: string): Stage => ({
  id, name, color, festivalId: 'f1', ...(at ?? {}), createdAt: '', updatedAt: '',
});
const STAGES = [
  stage('main', 'Kinetic Field', spot(0), '#ff5fa2'),
  stage('forest', 'Forest Stage', spot(400), '#39ff14'),
  stage('neon', 'Neon Garden', spot(0, 500)),
];
const DAYS = ['2026-08-01', '2026-08-02'].map(
  (date, dayIndex): FestivalDay => ({ id: date, festivalId: 'f1', date, dayIndex, createdAt: '', updatedAt: '' }),
);
const set = (id: string, stageId: string, artist: string, startTime: string, endTime: string, dayIndex = 0) =>
  makeFestivalSet({ id, stageId, artist, startTime, endTime, dayIndex });
const SETS = [
  set('low', 'main', 'Low Tide', '21:00', '22:30'),
  set('pulse', 'main', 'Neon Pulse', '22:30', '23:30'),
  set('legs', 'forest', 'Sea Legs', '22:45', '23:45'),
  set('owl', 'forest', 'Night Owl', '00:30', '01:30'),
  set('sunday', 'neon', 'Sun Day', '15:00', '16:00', 1),
];

type Place = [id: string, type: AmenityType, label: string, north: number, east?: number];
const mapConfig = (places: Place[] = [], more: Partial<FestivalMapConfig> = {}): FestivalMapConfig => ({
  version: 1,
  amenities: {
    type: 'FeatureCollection',
    features: places.map(([id, amenityType, label, north, east]) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: lngLat(north, east) },
      properties: { id, amenityType, label },
    })),
  },
  ...more,
});
const PLACES: Place[] = [
  ['w1', 'water', 'Water', 40],
  ['w2', 'water', 'Water', 380],
  ['wc', 'toilet', 'Restrooms', 60],
  ['aid', 'medical', 'Medical', 90],
  ['x1', 'exit', 'North exit', 500],
  ['in', 'entrance', 'Main gate', -300],
  ['eat', 'food', 'Taco Casa', 30, 30],
];

const peer = (id: string, username: string, north: number, east = 0, more: Partial<PeerLocation> = {}): PeerLocation => {
  const { latitude: lat, longitude: lng } = spot(north, east);
  return { crewId: 'c1', userId: id, username, lat, lng, capturedAt: iso(NOW - 5000), serverAt: iso(NOW - 5000), expiresAt: iso(NOW + 180 * MIN), ...more };
};
const call = (id: string, username: string, at: [number, number] | null, ago = 0, more: Partial<SosEntry> = {}): SosEntry => ({
  crewId: 'c1',
  userId: id,
  username,
  raisedAt: iso(NOW - ago),
  ...(at ? { position: { lat: spot(...at).latitude, lng: spot(...at).longitude, capturedAt: iso(NOW - ago) } } : {}),
  ...more,
});
const meeting = (id: string, label: string, at: [number, number] | null, inMin: number | null, more: Partial<CrewMeetingPoint> = {}) => ({
  id, crew_id: 'c1', created_by: 'u1', label, location: '', type: 'custom', stage_reference: null,
  meet_at: inMin === null ? null : iso(NOW + inMin * MIN),
  ...(at ? spot(...at) : {}),
  active: true, created_at: iso(NOW), ...more,
}) as CrewMeetingPoint;

const FESTIVAL: MapDockInput['festival'] = {
  id: 'f1', name: 'Demo Fest', startDate: '2026-08-01', endDate: '2026-08-02', location: 'Grant Park · 337 E Randolph St, Chicago', timeZone: ZONE,
  mapConfig: mapConfig(PLACES),
};
const fixAt = (north: number, east = 0, accuracyM = 10, ago = 0) => ({ ...spot(north, east), accuracyM, atMs: NOW - ago });

const input = (more: Partial<MapDockInput> = {}): MapDockInput => ({
  nowMs: NOW,
  festival: FESTIVAL,
  days: DAYS,
  stages: STAGES,
  sets: SETS,
  picks: {},
  who: 'crew',
  selfUserId: 'me',
  peers: [],
  sos: [],
  meetingPoints: [],
  share: null,
  fix: fixAt(-200),
  location: 'on',
  asked: false,
  offline: false,
  mapSaved: false,
  save: null,
  view: { kind: 'rest' },
  screen: { width: 390, height: 844, textScale: 1, sosInDock: true },
  ...more,
});
const dock = (more: Partial<MapDockInput> = {}) => buildMapDock(input(more));
const card = (view: MapView, more: Partial<MapDockInput> = {}): DockCard => {
  const model = dock({ view, ...more });
  const open = model.card ?? model.crew;
  if (!open) throw new Error(`no card for ${JSON.stringify(view)}`);
  return open;
};
const tiles = (more: Partial<MapDockInput> = {}) => dock(more).tiles.map((t) => `${t.label} ${t.value}`);
const rows = (c: DockCard | DockSection) => c.rows.map((r) => [r.lead, r.title, r.detail, r.value].filter(Boolean).join(' | '));
const section = (key: DockSection['key'], more: Partial<MapDockInput> = {}) => dock(more).sections.find((s) => s.key === key);
const NO_FIX = { fix: null, location: 'idle' as const };
const festival = (more: Partial<MapDockInput['festival']>) => ({ festival: { ...FESTIVAL, ...more } });

describe('tiles', () => {
  it('walk times from a fresh position, "~" when the fix is wide, counts without one', () => {
    expect(tiles()).toEqual(['Crew None live', 'Water 4 min', 'Restrooms 4 min', 'First aid 4 min', 'Way out 10 min']);
    expect(tiles({ fix: fixAt(-200, 0, 51) })[1]).toBe('Water ~4 min');
    expect(tiles(NO_FIX)).toEqual(['Crew None live', 'Water 2 spots', 'Restrooms 1 spot', 'First aid 1 spot', 'Way out 1 spot']);
  });

  it('an old, useless or refused position counts as none', () => {
    expect(tiles({ fix: fixAt(-200, 0, 10, 6 * MIN) })[1]).toBe('Water 2 spots');
    expect(tiles({ fix: fixAt(-200, 0, 1500) })[1]).toBe('Water 2 spots');
    expect(tiles({ location: 'denied' })[1]).toBe('Water 2 spots');
  });

  it('crew: live friends, sharing, no crew, guest', () => {
    const peers = [peer('u1', 'Maya Cruz', 10), peer('u2', 'Jo', 20), peer('u3', 'Finn', 20, 0, { serverAt: iso(NOW - 60_000) })];
    expect(tiles({ peers })[0]).toBe('Crew 2 live');
    expect(tiles({ share: { expiresAt: iso(NOW + 40 * MIN), paused: false } })[0]).toBe('Crew Sharing');
    expect(tiles({ share: { expiresAt: iso(NOW + 40 * MIN), paused: true } })[0]).toBe('Crew None live');
    expect(tiles({ share: { expiresAt: iso(NOW - 1), paused: false } })[0]).toBe('Crew None live');
    expect(dock({ who: 'no-crew' }).tiles[0]).toMatchObject({ value: 'Add', act: { do: 'add-crew' } });
    expect(dock({ who: 'guest' }).tiles[0]).toMatchObject({ value: 'Sign in', act: { do: 'sign-in' } });
  });

  it('first aid that nobody mapped stays and says whom to ask', () => {
    const none = festival({ mapConfig: mapConfig([['w1', 'water', '', 0]]) });
    expect(tiles(none)).toEqual(['Crew None live', 'Water 3 min', 'First aid Ask staff']);
    const c = card({ kind: 'near', key: 'medical' }, none);
    expect(c).toMatchObject({ title: 'No first aid is mapped', sub: 'Ask any staff member', main: { label: 'Call 911', act: { do: 'call-911' } } });
    expect(rows(section('places', none)!)[0]).toBe('First aid | Ask any staff member');
  });

  it('"Way out" means the exits, and the gates only when no exit is mapped', () => {
    expect(dock().tiles[4]).toMatchObject({ label: 'Way out', type: 'exit' });
    const gates = festival({ mapConfig: mapConfig(PLACES.filter((p) => p[1] !== 'exit')) });
    expect(dock(gates).tiles[4]).toMatchObject({ label: 'Way out', type: 'entrance', value: '2 min' });
    expect(card({ kind: 'near', key: 'exit' }, gates).title).toBe('Main gate');
  });

  it('nothing mapped: two wide tiles', () => {
    expect(tiles(festival({ mapConfig: null }))).toEqual(['Crew None live', 'Stages 3 named']);
    expect(tiles({ ...festival({ mapConfig: null }), stages: [] })).toEqual(['Crew None live', 'Stages Not out yet']);
  });

  it('320 px shows 4 tiles beside SOS, large text 6 with the list', () => {
    expect(tiles({ screen: { width: 320, height: 568, textScale: 1, sosInDock: true } })).toHaveLength(4);
    const large = dock({ screen: { width: 390, height: 844, textScale: 1.4, sosInDock: true } }).tiles;
    expect(large).toHaveLength(6);
    expect(large[5]).toMatchObject({ label: 'List', act: { do: 'view', view: { kind: 'list' } } });
  });
});

describe('dockShape', () => {
  const shape = (width: number, height: number, textScale = 1, sosInDock = true) => {
    const s = dockShape({ width, height, textScale, sosInDock });
    return [s.form, s.panelWidth, s.room, s.large];
  };
  it.each([
    [390, 844, ['phone', null, 5, false]],
    [360, 640, ['phone', null, 5, false]],
    [430, 932, ['phone', null, 5, false]],
    [320, 844, ['compact', null, 4, false]],
    [390, 639, ['compact', null, 4, false]],
    [700, 900, ['panel', 360, 5, false]],
    [1280, 800, ['panel', 360, 5, false]],
    [844, 390, ['panel', 320, 5, false]],
  ])('%i x %i', (w, h, expected) => expect(shape(w, h)).toEqual(expected));

  it('the web keeps 5 tiles at 320, because SOS is in the tab bar', () => {
    expect(shape(320, 568, 1, false)).toEqual(['compact', null, 5, false]);
  });
  it('large text starts at 1.3', () => {
    expect(shape(390, 844, 1.29)).toEqual(['phone', null, 5, false]);
    expect(shape(320, 568, 1.3)).toEqual(['compact', null, 6, true]);
    expect(shape(390, 844, 2)).toEqual(['phone', null, 6, true]);
  });
});

describe('the line', () => {
  it('SOS comes first, opens the friend, and names everybody', () => {
    const one = dock({ sos: [call('u1', 'Maya Cruz', [20, 0])], picks: { pulse: 'must' }, asked: true, location: 'denied' });
    expect(one.line).toMatchObject({ kind: 'sos', lead: 'SOS from your crew', title: 'Maya Cruz needs help', sub: 'by Kinetic Field', urgent: true });
    expect(one.line.act).toEqual({ do: 'view', view: { kind: 'friend', id: 'u1' } });
    expect(dock({ sos: [call('u1', 'Maya Cruz', [20, 0])] }).line.sub).toBe('by Kinetic Field, 3 min walk');
    const two = dock({ sos: [call('u1', 'Maya', [20, 0], 1000), call('u2', 'Jo', [400, 0])] }).line;
    expect(two).toMatchObject({ title: 'Jo and Maya need help', act: { do: 'view', view: { kind: 'crew' } } });
    expect(dock({ sos: ['Ana', 'Ben', 'Cy'].map((n, i) => call(n, n, [0, 0], i)) }).line.title).toBe('Ana and 2 more need help');
  });

  it('a right-to-left stage name keeps the walk time in order, and a shared title holds the plain name', () => {
    const name = 'مسرح النجوم';
    const more = { stages: STAGES.map((s) => (s.id === 'main' ? { ...s, name } : s)) };
    expect(dock({ ...more, sos: [call('u1', 'Maya Cruz', [20, 0])] }).line.sub).toBe(`by \u2068${name}\u2069, 3 min walk`);
    expect(dock({ ...more, picks: { pulse: 'must' } }).line.sub).toBe(`\u2068${name}\u2069, 3 min walk`);
    const water = card({ kind: 'place', id: 'w1' }, more);
    expect([water.title, water.share!.name]).toEqual([`Water by ${name}`, `Water by ${name}`]);
  });

  it('my own SOS is not "from your crew", and a call without a position says so', () => {
    expect(dock({ sos: [call('me', 'Me', [0, 0])] }).line.kind).toBe('now');
    expect(dock({ sos: [call('u1', 'Maya', null)] }).line.sub).toBe('Location not sent yet');
  });

  it('placing', () => {
    const model = dock({ view: { kind: 'placing' } });
    expect(model.line).toMatchObject({ kind: 'placing', cap: 'New meeting point', title: 'Tap the map where you want to meet', act: null });
    expect(model.card!.main).toEqual({ label: 'Use my spot', act: { do: 'use-my-spot' } });
    expect(model.frame).toBe('home');
  });

  it('a notice about location shows only after the person asked', () => {
    expect(dock({ ...NO_FIX, location: 'denied' }).line.kind).toBe('now');
    expect(dock({ ...NO_FIX, location: 'denied', asked: true }).line).toMatchObject({ title: 'Open Settings', act: { do: 'open-settings' } });
    expect(dock({ ...NO_FIX, location: 'unavailable', asked: true }).line).toMatchObject({ cap: 'No GPS here', act: { do: 'locate' } });
    const rough = { fix: fixAt(0, 0, 2500), asked: true };
    expect(dock(rough).line).toMatchObject({ kind: 'location', cap: 'Rough location only', title: 'Try again', sub: 'Turn on precise location' });
    expect(dock({ ...rough, view: { kind: 'placing' } }).card!.rows[0]).toMatchObject({ title: 'Rough location only' });
    expect(dock({ ...rough, view: { kind: 'stage', id: 'main' } }).card).toMatchObject({ sub: 'Rough location only', main: { label: 'Try again', act: { do: 'locate' } } });
    expect(dock({ ...NO_FIX, location: 'locating', asked: true }).line.kind).toBe('now');
  });

  it('a meeting within the hour, and half an hour after its time', () => {
    const line = (inMin: number, at: [number, number] | null = [400, 0], more = {}) =>
      dock({ meetingPoints: [meeting('m1', 'Totem', at, inMin, more)], picks: { pulse: 'must' } }).line;
    expect(line(12)).toMatchObject({ kind: 'meeting', lead: 'Meet in 12 min', title: 'Totem', sub: '8 min walk', urgent: true });
    expect(line(12).act).toEqual({ do: 'view', view: { kind: 'meet', id: 'm1' } });
    expect(line(61).kind).toBe('next');
    expect(line(-5).lead).toBe('Met 5 min ago');
    expect(line(-31).kind).toBe('next');
    expect(line(12, null, { location: 'Hotel lobby' }).sub).toBe('Hotel lobby');
    expect(line(12, null).sub).toBe('Not on the map yet');
  });

  it('far away: directions before the next set, on a festival day or after Locate', () => {
    const far = { fix: fixAt(96_600), picks: { pulse: 'must' as const } };
    const line = dock(far).line;
    expect(line.cap).toMatch(/^You're (60 mi|97 km) from the festival$/);
    expect(line).toMatchObject({ kind: 'far', title: 'Get directions', act: { do: 'directions' } });
    const weekBefore = { ...far, nowMs: NOW - 7 * 24 * 60 * MIN, fix: { ...far.fix, atMs: NOW - 7 * 24 * 60 * MIN } };
    expect(dock(weekBefore).line.kind).toBe('now');
    expect(dock({ ...weekBefore, asked: true }).line.kind).toBe('far');
    // A fix with a doubt wider than the distance does not prove that somebody is far.
    expect(dock({ fix: fixAt(5000, 0, 6000) }).line.kind).toBe('now');
  });

  it('the next picked set: in, leave in, leave now, and not "leave" when the person is there', () => {
    const line = (picks: MapDockInput['picks'], more: Partial<MapDockInput> = {}) => dock({ picks, ...more }).line;
    expect(line({ pulse: 'must' })).toMatchObject({ cap: 'Next for you', lead: 'in 30 min', title: 'Neon Pulse', sub: 'Kinetic Field, 3 min walk', color: '#ff5fa2' });
    expect(line({ pulse: 'must' }).act).toEqual({ do: 'view', view: { kind: 'stage', id: 'main' } });
    const at = (inMin: number) => ({ nowMs: NOW + (30 - inMin) * MIN, fix: { ...fixAt(-200), atMs: NOW + (30 - inMin) * MIN } });
    expect(line({ pulse: 'must' }, at(9)).lead).toBe('leave in 6 min');
    expect(line({ pulse: 'must' }, at(3)).lead).toBe('Leave now');
    const there = { ...at(3), fix: { ...fixAt(20), atMs: at(3).nowMs } };
    expect(line({ pulse: 'must' }, there)).toMatchObject({ lead: 'in 3 min', sub: 'Kinetic Field, 10:30 PM' });
    expect(line({ pulse: 'must' }, NO_FIX).sub).toBe('Kinetic Field, 10:30 PM');
  });

  it('a Must goes before a Maybe at the same minute, and a guest or a set of tomorrow gives no line', () => {
    const sets = [...SETS, set('b', 'neon', 'Other', '22:30', '23:00')];
    expect(dock({ sets, picks: { b: 'maybe', pulse: 'must' } }).line.title).toBe('Neon Pulse');
    expect(dock({ sets, picks: { b: 'must', pulse: 'maybe' } }).line.title).toBe('Other');
    expect(dock({ picks: { sunday: 'must' } }).line.kind).toBe('now');
    expect(dock({ picks: { pulse: 'must' }, who: 'guest' }).line.kind).toBe('now');
  });

  it('over, not saved, no spots, on now', () => {
    const after = NOW + 3 * 24 * 60 * MIN;
    expect(dock({ nowMs: after }).line).toMatchObject({ cap: 'Demo Fest is over', title: 'See your Festival Wrap', act: { do: 'wrap' } });
    expect(dock({ save: { bytes: 12 * 1024 * 1024 } }).line).toMatchObject({ kind: 'save', act: { do: 'save-map' } });
    expect(dock({ save: { bytes: 12 * 1024 * 1024 } }).line.sub).toMatch(/^1[23] MB, works with no signal$/);
    expect(dock({ save: { bytes: 1 }, offline: true }).line.kind).toBe('now');
    const unplaced = STAGES.map((s) => stage(s.id, s.name, null));
    expect(dock({ stages: unplaced }).line).toMatchObject({ kind: 'no-spots', title: 'Stage spots are not out yet', act: { do: 'view', view: { kind: 'list' } } });
    expect(dock().line).toMatchObject({ kind: 'now', cap: 'Playing now', title: '3 stages', sub: 'See who plays, closest first' });
    expect(dock({ sets: [] }).line).toMatchObject({ kind: 'now', sub: 'See stages and places' });
  });
});

describe('the card of a stage', () => {
  const main: MapView = { kind: 'stage', id: 'main' };

  it('who plays now and next, how far, and what to do', () => {
    const c = card(main, { picks: { pulse: 'must' } });
    expect(c).toMatchObject({ title: 'Kinetic Field', walk: '3 min walk' });
    expect(c.sub).toMatch(/^(660 ft|200 m) N$/);
    expect(rows(c)).toEqual(['Now | Low Tide | until 10:30 PM', 'Next | Neon Pulse | Must, 10:30 PM']);
    expect(c.rows[0]!.act).toEqual({ do: 'set', setId: 'low' });
    expect(c.main).toMatchObject({ label: 'Guide me', act: { do: 'guide', target: { id: 'place:stage:main', label: 'Kinetic Field' } } });
    expect(c.side).toMatchObject({ label: 'Meet here', name: 'Meet the crew here', act: { do: 'meet-here', place: { id: 'main', kind: 'stage' } } });
  });

  it('a set after midnight belongs to the night, and a farther one names its day', () => {
    expect(rows(card({ kind: 'stage', id: 'forest' }, { nowMs: NOW + 110 * MIN, fix: null }))).toEqual(['Next | Night Owl | 12:30 AM']);
    const during = NOW + 160 * MIN;
    expect(rows(card({ kind: 'stage', id: 'forest' }, { nowMs: during, fix: null }))).toEqual(['Now | Night Owl | until 1:30 AM']);
    expect(rows(card({ kind: 'stage', id: 'neon' }))).toEqual(['Next | Sun Day | Sun 3 PM']);
  });

  it('times are the ones of the festival, in whatever zone the phone is', () => {
    const at = (timeZone: string, nowMs: number) => rows(card(main, { ...festival({ timeZone }), nowMs, fix: null }))[0];
    expect(at('Asia/Tokyo', Date.parse('2026-08-01T13:00:00Z'))).toBe('Now | Low Tide | until 10:30 PM');
    expect(at('America/Los_Angeles', Date.parse('2026-08-02T05:00:00Z'))).toBe('Now | Low Tide | until 10:30 PM');
  });

  it('no times yet, and no more sets', () => {
    expect(rows(card(main, { sets: [] }))).toEqual(['Set times are not out yet']);
    expect(rows(card(main, { nowMs: NOW + 100 * MIN, fix: null }))).toEqual(['No more sets here today']);
  });

  it('friends at the stage: one, two, many, and never the ones who went silent', () => {
    const people = ['Maya Cruz', 'Jo Lee', 'Finn', 'Ada'].map((n, i) => peer(`u${i}`, n, 10 + i));
    const last = (peers: PeerLocation[]) => rows(card(main, { peers })).at(-1);
    expect(last(people.slice(0, 1))).toBe('Maya is here');
    expect(last(people.slice(0, 2))).toBe('Maya and Jo are here');
    expect(last(people)).toBe('Maya, Jo and 2 more are here');
    expect(last([peer('u9', 'Old', 10, 0, { serverAt: iso(NOW - 60_000) })])).toMatch(/^Next/);
    expect(last([peer('u9', 'Away', 95)])).toMatch(/^Next/);
    expect(card(main, { peers: people }).rows.at(-1)!.act).toEqual({ do: 'view', view: { kind: 'crew', ids: ['u0', 'u1', 'u2', 'u3'] } });
  });

  it('a stage without a spot has a card, without a way there', () => {
    const c = card(main, { stages: [stage('main', 'Kinetic Field', null)] });
    expect(c).toMatchObject({ sub: 'Spot not announced yet', main: null, side: null });
    expect(c.share).toBeUndefined();
  });
});

describe('the main button follows the position', () => {
  const main: MapView = { kind: 'stage', id: 'main' };
  it.each([
    ['on', { label: 'Guide me' }, undefined],
    ['idle', { label: 'Turn on location', act: { do: 'locate' } }, 'Turn on location to see how far'],
    ['locating', { label: 'Finding you…', act: null }, 'Finding you…'],
    ['denied', { label: 'Open Settings', act: { do: 'open-settings' } }, 'Turn on location to see how far'],
    ['unavailable', { label: 'Turn on location' }, 'Turn on location to see how far'],
  ] as const)('%s', (location, button, sub) => {
    const c = card(main, { location, fix: location === 'on' ? fixAt(-200) : null });
    expect(c.main).toMatchObject(button);
    if (sub) expect(c.sub).toBe(sub);
  });

  it('far away it opens directions, and says how far', () => {
    const c = card(main, { fix: fixAt(96_600) });
    expect(c.main).toMatchObject({ label: 'Get directions', act: { do: 'directions' } });
    expect(c.sub).toMatch(/^(60 mi|97 km) away$/);
    expect(c.walk).toBeUndefined();
  });

  it('right at the mark there is no walk time', () => {
    expect(card(main, { fix: fixAt(5) })).toMatchObject({ sub: "You're here" });
  });

  it('"Meet here" goes for guests, without a crew and after the festival, and becomes a row in large text', () => {
    expect(card(main, { who: 'guest' }).side).toBeNull();
    expect(card(main, { who: 'no-crew' }).side).toBeNull();
    expect(card(main, { nowMs: NOW + 3 * 24 * 60 * MIN, fix: null }).side).toBeNull();
    const large = card(main, { screen: { width: 390, height: 844, textScale: 1.4, sosInDock: true } });
    expect(large.side).toBeNull();
    expect(large.rows.at(-1)).toMatchObject({ title: 'Meet the crew here', act: { do: 'meet-here' } });
  });

  it('an archived festival has cards without "Guide me"', () => {
    const c = card(main, festival({ archivedAt: '2026-09-01' }));
    expect(c).toMatchObject({ title: 'Kinetic Field', main: null, side: null, rows: [] });
  });

  it.each([main, { kind: 'place', id: 'eat' } as const])('an archived festival asks nobody to turn on location, because no button does it: $kind', (view) => {
    const gone = festival({ archivedAt: '2026-09-01' });
    expect(card(view, { ...gone, ...NO_FIX }).sub).toBeUndefined();
    expect(card(view, { ...gone, fix: null, location: 'locating' }).sub).toBeUndefined();
    expect(card(view, NO_FIX).sub).toBe('Turn on location to see how far');
  });
});

describe('the card of a place', () => {
  it('the closest one, then the next closest', () => {
    const c = card({ kind: 'near', key: 'water' });
    expect(c).toMatchObject({ key: 'place:w1', title: 'Water by Kinetic Field', walk: '4 min walk' });
    expect(rows(c)).toEqual(['Next closest water | Water by Forest Stage | 8 min']);
    expect(c.rows[0]!.act).toEqual({ do: 'view', view: { kind: 'place', id: 'w2' } });
    expect(rows(card({ kind: 'place', id: 'w2' }))).toEqual(['Closest water | Water by Kinetic Field | 4 min']);
  });

  it('without a position it says how many there are', () => {
    expect(card({ kind: 'near', key: 'water' }, NO_FIX)).toMatchObject({
      title: '2 water spots on the map', sub: 'Turn on location to find the closest', main: { label: 'Turn on location' }, rows: [],
    });
    expect(card({ kind: 'near', key: 'toilet' }, NO_FIX).title).toBe('1 restroom on the map');
  });

  it('first aid says first aid, also under the default label of the organizer', () => {
    expect(card({ kind: 'near', key: 'medical' }).title).toBe('First aid by Kinetic Field');
  });

  it('an own name stands alone, and two places with the same name get their stage', () => {
    expect(card({ kind: 'place', id: 'eat' }).title).toBe('Taco Casa');
    const twins = festival({ mapConfig: mapConfig([['a', 'food', 'Taco Casa', 10], ['b', 'food', 'taco casa', 390]]) });
    expect(card({ kind: 'place', id: 'a' }, twins).title).toBe('Taco Casa by Kinetic Field');
    expect(card({ kind: 'place', id: 'b' }, twins).title).toBe('taco casa by Forest Stage');
  });
});

describe('the card of a friend', () => {
  const maya: MapView = { kind: 'friend', id: 'u1' };

  it('live: where, and the nudge', () => {
    const c = card(maya, { peers: [peer('u1', 'Maya Cruz', 20)] });
    expect(c).toMatchObject({ title: 'Maya Cruz', walk: '3 min walk', mark: { kind: 'face', old: false } });
    expect(rows(c)).toEqual(['by Kinetic Field, live now', 'sharing ends in 3 h', 'Looking for you']);
    expect(c.rows.at(-1)!.act).toEqual({ do: 'nudge', userId: 'u1', name: 'Maya Cruz' });
    expect(c.main!.act).toMatchObject({ do: 'guide', target: { id: 'peer:u1' } });
  });

  it('low battery and low power', () => {
    const phone = (more: Partial<PeerLocation>) => rows(card(maya, { peers: [peer('u1', 'Maya', 20, 0, more)] }))[1];
    expect(phone({ battery: 14, lowPower: true })).toBe('Battery 14%, Low power, sharing ends in 3 h');
    expect(phone({ battery: 80 })).toBe('sharing ends in 3 h');
  });

  it('silent while the share runs: stays, looks old, and says when', () => {
    const at = (seconds: number) => ({ peers: [peer('u1', 'Finn Oh', 20, 0, { serverAt: iso(NOW - seconds * 1000) })] });
    expect(dock(at(45)).marks.friends[0]).toMatchObject({ first: 'Finn', age: null });
    expect(dock(at(46)).marks.friends[0]).toMatchObject({ first: 'Finn', age: '1 min' });
    expect(dock(at(12 * 60)).marks.friends[0]!.age).toBe('12 min');
    expect(dock(at(130 * 60)).marks.friends[0]!.age).toBe('2 h');
    expect(rows(card(maya, at(12 * 60)))).toEqual(['Seen 12 min ago, by Kinetic Field', 'Looking for you']);
    expect(rows(card({ kind: 'crew' }, at(12 * 60)))[0]).toBe('Finn Oh | Seen 12 min ago, by Kinetic Field | 3 min');
  });

  it('goes at once when the share ends, also without a stop message', () => {
    const ended = { peers: [peer('u1', 'Maya', 20, 0, { expiresAt: iso(NOW) })] };
    expect(dock(ended).marks.friends).toEqual([]);
    expect(section('friends', ended)).toBeUndefined();
    expect(dock({ ...ended, view: maya }).view).toEqual({ kind: 'rest' });
  });

  it('stopped while the card is open: the card says so and holds no place', () => {
    const c = card(maya, { members: [{ userId: 'u1', name: 'Maya Cruz' }] });
    expect(c.title).toBe('Maya Cruz stopped sharing');
    expect(c).toMatchObject({ main: null, side: null });
    expect(c.sub ?? c.walk ?? c.share).toBeUndefined();
    expect(dock({ view: maya, members: [{ userId: 'u1', name: 'Maya' }] }).frame).toBeNull();
  });

  it('only out of signal: the card says "Lost contact", not that they stopped', () => {
    const members = [{ userId: 'u1', name: 'Maya' }] as MapDockInput['members'];
    expect(card(maya, { members, lostContact: { u1: iso(NOW - 3 * MIN) } }).title).toBe('Lost contact with Maya');
    // Their share still runs, but this position is broken.
    expect(card(maya, { members, peers: [{ ...peer('u1', 'Maya', 0), lat: NaN }] }).title).toBe('Lost contact with Maya');
  });

  it('blocked: neutral words, no push and no way, but their SOS keeps its way', () => {
    const more = { members: [{ userId: 'u1', name: 'Maya' }] as MapDockInput['members'], blockedUserIds: ['u1'], lostContact: { u1: iso(NOW) } };
    expect(card(maya, more)).toMatchObject({ title: 'Maya is gone from the map', rows: [], main: null });
    const live = card(maya, { ...more, peers: [peer('u1', 'Maya', 400)] });
    expect(live.main).toBeNull();
    expect(live.rows.some((r) => r.act?.do === 'nudge')).toBe(false);
    const called = { ...more, peers: [peer('u1', 'Maya', 20)], sos: [call('u1', 'Maya', [400, 0], 2 * MIN)] };
    expect(card(maya, called).main!.act).toMatchObject({ do: 'guide', target: { coord: spot(400) } });
    expect(card(maya, called).rows.some((r) => r.act?.do === 'nudge')).toBe(false);
  });

  it('"Meet here" offers the stage beside the friend, never the point where they stand', () => {
    expect(card(maya, { peers: [peer('u1', 'Maya', 20)] }).side!.act).toMatchObject({ do: 'meet-here', place: { kind: 'stage', id: 'main', coord: spot(0) } });
    expect(card(maya, { peers: [peer('u1', 'Maya', 200)] }).side).toBeNull();
  });

  it('SOS: the call, its words, and the newest place', () => {
    const sos = [call('u1', 'Maya Cruz', [400, 0], 2 * MIN, { message: 'Need water' })];
    const c = card(maya, { sos });
    expect(c.mark).toEqual({ kind: 'sos' });
    expect(rows(c)).toEqual(['Sent an SOS 2 min ago | Need water', 'by Forest Stage', 'Looking for you']);
    expect(c.main!.act).toMatchObject({ do: 'guide', target: { id: 'sos:u1' } });
    const moved = dock({ sos, peers: [peer('u1', 'Maya Cruz', 20)] }).marks;
    expect(moved.sos).toEqual([{ id: 'u1', name: 'Maya Cruz', latitude: peer('u1', '', 20).lat, longitude: peer('u1', '', 20).lng }]);
    // One person is one mark.
    expect(moved.friends).toEqual([]);
    const older = peer('u1', 'Maya Cruz', 20, 0, { capturedAt: iso(NOW - 5 * MIN) });
    expect(dock({ sos, peers: [older] }).marks.sos[0]!.latitude).toBeCloseTo(spot(400).latitude, 6);
  });

  it('SOS: says how old the position is when it is older than the call', () => {
    const from = (ago: number) => ({ position: { lat: spot(400).latitude, lng: spot(400).longitude, capturedAt: iso(NOW - ago) } });
    const near = (more: Partial<MapDockInput>) => rows(card(maya, more))[1];
    expect(near({ sos: [call('u1', 'Maya', [400, 0], 2 * MIN, from(40 * MIN))] })).toBe('Seen 40 min ago, by Forest Stage');
    // The last place that they shared live, from before the call.
    const live = peer('u1', 'Maya', 20, 0, { capturedAt: iso(NOW - 5 * MIN) });
    expect(near({ sos: [call('u1', 'Maya', null, 2 * MIN)], peers: [live] })).toBe('Seen 5 min ago, by Kinetic Field');
    // A few seconds are how long a phone takes to send.
    expect(near({ sos: [call('u1', 'Maya', [400, 0], 2 * MIN, from(2 * MIN + 20_000))] })).toBe('by Forest Stage');
  });

  it('SOS: an old or rough position has "About" and no walk time, on the card, in the list and in the line', () => {
    const from = (accuracy: number | null, ago: number) =>
      ({ sos: [call('u1', 'Maya', null, 2 * MIN, { position: { lat: spot(400).latitude, lng: spot(400).longitude, accuracy, capturedAt: iso(NOW - ago) } } as never)] });
    const firm = from(10, 2 * MIN);
    expect(card(maya, firm)).toMatchObject({ walk: '8 min walk', sub: expect.stringMatching(/^\d.* N$/) });
    for (const more of [from(3000, 2 * MIN), from(null, 2 * MIN), from(10, 120 * MIN)]) {
      const c = card(maya, more);
      expect(c.walk).toBeUndefined();
      expect(c.sub).toMatch(/^About \d.* N$/);
      expect(card({ kind: 'crew' }, more).rows[0]!.value).toBeUndefined();
      expect(JSON.stringify(dock(more).line)).not.toMatch(/\d min/);
    }
    expect(card({ kind: 'crew' }, firm).rows[0]!.value).toBe('8 min');
  });

  it('SOS of your own that ended: the card closes, and nobody is told to look for you', () => {
    const model = dock({ view: { kind: 'friend', id: 'me' }, members: [{ userId: 'me', name: 'Me' }] as MapDockInput['members'] });
    expect(model).toMatchObject({ view: { kind: 'rest' }, card: null });
  });

  it('SOS of your own: a mark and a card, no way to it, and not in what the crew sent', () => {
    const own = { view: { kind: 'friend', id: 'me' } as const, sos: [call('me', 'Me', [20, 0], 2 * MIN, { message: 'Lost' })] };
    const model = dock(own);
    expect(model.marks.sos).toEqual([{ id: 'me', name: 'You', own: true, ...spot(20) }]);
    expect(model.marks.selected).toBe('sos:me');
    expect(model.card).toMatchObject({ title: 'Your SOS', sub: 'by Kinetic Field', main: null, side: null });
    expect(rows(model.card!)).toEqual(['Sent an SOS 2 min ago | Lost']);
    expect(model.sections.some((s) => s.key === 'sos')).toBe(false);
  });

  it('SOS cleared: the friend is a friend again', () => {
    const model = dock({ peers: [peer('u1', 'Maya', 20)], view: maya });
    expect(model.marks.sos).toEqual([]);
    expect(model.marks.selected).toBe('peer:u1');
  });
});

describe('the card of a meeting spot', () => {
  const totem: MapView = { kind: 'meet', id: 'm1' };
  const open = (at: [number, number] | null, inMin: number | null, more = {}) => card(totem, { meetingPoints: [meeting('m1', 'Totem', at, inMin, more)] });

  it('when, where and the way there, without a second "Meet here"', () => {
    const c = open([400, 0], 60, { location: 'Left of the speakers' });
    expect(c).toMatchObject({ title: 'Totem', walk: '8 min walk', main: { label: 'Guide me' }, side: null });
    expect(rows(c)).toEqual(['Meet at 11 PM | in 1 h', 'Left of the speakers']);
    expect(rows(open([400, 0], null))).toEqual(['Meeting point, no time set']);
    expect(rows(open([400, 0], 0))).toEqual(['Meet at 10 PM | Meeting now']);
    expect(rows(open([400, 0], -20))).toEqual(['Met at 9:40 PM | 20 min ago']);
    expect(rows(open([400, 0], 17 * 60))).toEqual(['Meet at Sun 3 PM']);
  });

  it('without a spot on the map', () => {
    expect(open(null, 60)).toMatchObject({ sub: 'Not on the map yet', main: null });
  });

  it('every day: the time of today', () => {
    expect(rows(open([400, 0], 60 - 24 * 60 * 1, { recurs_daily: true }))[0]).toBe('Meet at 11 PM | in 1 h');
  });

  it('expired, inactive, deleted or over: gone, and the open card closes', () => {
    for (const more of [{ expires_at: iso(NOW - 1) }, { active: false }]) {
      const model = dock({ view: totem, meetingPoints: [meeting('m1', 'Totem', [0, 0], 60, more)] });
      expect(model.view).toEqual({ kind: 'rest' });
      expect(model.marks.meets).toEqual([]);
    }
    expect(dock({ view: totem }).card).toBeNull();
    expect(dock({ nowMs: NOW + 3 * 24 * 60 * MIN, meetingPoints: [meeting('m1', 'Totem', [0, 0], null)] }).marks.meets).toEqual([]);
  });
});

describe('the crew view', () => {
  const crew: MapView = { kind: 'crew' };
  const peers = [peer('u1', 'Maya Cruz', 390), peer('u2', 'Jo Lee', 10)];

  it('SOS first, then sharing, friends closest first, and meeting spots', () => {
    const c = card(crew, {
      peers, sos: [call('u1', 'Maya Cruz', [390, 0])], share: { expiresAt: iso(NOW + 40 * MIN), paused: false }, meetingPoints: [meeting('m1', 'Totem', null, 60)],
    });
    expect(c.title).toBe('Your crew');
    expect(rows(c)).toEqual([
      'Maya Cruz needs help | by Forest Stage | 8 min',
      'Sharing your spot | 40 min left',
      'Jo Lee | by Kinetic Field | 3 min',
      'Totem | Meet at 11 PM, Not on the map yet',
    ]);
    expect(c.rows[1]!.button).toEqual({ label: 'Stop', name: 'Stop sharing my live location', act: { do: 'stop-sharing' } });
    expect(c).toMatchObject({ main: { label: 'Add meeting point', act: { do: 'view', view: { kind: 'placing' } } }, side: null });
  });

  it('not sharing: share, or a new spot', () => {
    expect(card(crew, { peers })).toMatchObject({ main: { label: 'Share my live location', act: { do: 'share-spot' } }, side: { label: 'Meeting point' } });
    expect(rows(card(crew))).toEqual(['No one is sharing right now']);
  });

  it('sharing that is paused says so, here and in the status', () => {
    const share = { expiresAt: iso(NOW + 40 * MIN), paused: true };
    expect(rows(card(crew, { share }))[0]).toBe('Sharing paused | 40 min left');
    expect(dock({ share }).status!.text).toBe('Sharing paused, 40 min left');
  });

  it('a tapped group lists its people', () => {
    const c = card({ kind: 'crew', ids: ['u1', 'u3'] }, { peers: [...peers, peer('u3', 'Ada', 395)] });
    expect(c.title).toBe('2 friends by Forest Stage');
    expect(c.rows.map((r) => r.title)).toEqual(['Maya Cruz', 'Ada']);
    expect(dock({ view: { kind: 'crew', ids: ['gone'] } }).view).toEqual({ kind: 'rest' });
  });

  it('0, 1, 15 and 30 friends, all in one place', () => {
    for (const n of [0, 1, 15, 30]) {
      const all = Array.from({ length: n }, (_, i) => peer(`u${i}`, `Friend ${i}`, 5));
      const model = dock({ view: crew, peers: all });
      expect(model.marks.friends).toHaveLength(n);
      expect(model.crew!.rows).toHaveLength(Math.max(1, n));
      expect(model.tiles[0]!.value).toBe(n ? `${n} live` : 'None live');
    }
  });

  it('a guest and a person without a crew see nobody and get no crew view', () => {
    for (const who of ['guest', 'no-crew'] as const) {
      const model = dock({ who, view: crew, peers, sos: [call('u1', 'Maya', [0, 0])], meetingPoints: [meeting('m', 'Totem', [0, 0], 5)] });
      expect(model.crew).toBeNull();
      expect(model.marks).toMatchObject({ friends: [], sos: [], meets: [] });
      expect(model.line.kind).toBe('now');
    }
  });

  it('my own position in the crew feed is not a friend, and a broken position is nobody', () => {
    expect(dock({ peers: [peer('me', 'Me', 5), peer('u1', 'Bad', 0, 0, { lat: NaN })] }).marks.friends).toEqual([]);
  });
});

describe('the list', () => {
  it('SOS, stages closest first, friends, meeting spots, areas and every place', () => {
    const zones = { type: 'FeatureCollection' as const, features: [{ type: 'Feature' as const, geometry: { type: 'Polygon' as const, coordinates: [[lngLat(0), lngLat(50), lngLat(50, 50), lngLat(0)]] }, properties: { id: 'z', color: '#ff5277' } }] };
    const model = dock({
      ...festival({ mapConfig: mapConfig(PLACES, { zones }) }),
      peers: [peer('u1', 'Maya', 5)], sos: [call('u2', 'Jo', [0, 0])], meetingPoints: [meeting('m1', 'Totem', null, null)],
    });
    expect(model.sections.map((s) => s.key)).toEqual(['sos', 'stages', 'friends', 'meets', 'zones', 'places']);
    const [, stages, , meets, areas, places] = model.sections;
    expect(rows(stages!)).toEqual([
      'Kinetic Field | Now: Low Tide | 3 min',
      'Neon Garden | Sun 3 PM: Sun Day | 8 min',
      'Forest Stage | 10:45 PM: Sea Legs | 8 min',
    ]);
    expect(rows(meets!)).toEqual(['Totem | Meeting point, Not on the map yet']);
    // An area that nobody named still says that it is closed.
    expect(rows(areas!)).toEqual(['No-go']);
    expect(places!.rows).toHaveLength(PLACES.length);
    expect(rows(places!)).toContain('Taco Casa | Food | 4 min');
  });

  it('a person or a meeting spot inside a no-go area has the warning of the guide', () => {
    const area = (id: string, color: string, north: number) => ({
      type: 'Feature' as const, properties: { id, color, label: '' },
      geometry: { type: 'Polygon' as const, coordinates: [[lngLat(north, -20), lngLat(north + 40, -20), lngLat(north + 40, 20), lngLat(north, 20), lngLat(north, -20)]] },
    });
    const zones = { type: 'FeatureCollection' as const, features: [area('stop', '#ff5277', 100), area('camp', '#3ad29f', 200)] };
    const more = {
      ...festival({ mapConfig: mapConfig(PLACES, { zones }) }),
      peers: [peer('u1', 'Maya', 120), peer('u3', 'Ben', 220)],
      sos: [call('u2', 'Jo', [120, 0]), call('u4', 'Al', [220, 0]), call('u5', 'Kim', null)],
      meetingPoints: [meeting('m1', 'Totem', [120, 0], null), meeting('m2', 'Tent', [220, 0], null), meeting('m3', 'Nowhere', null, null)],
    };
    const warned = (['sos', 'friends', 'meets'] as const).flatMap((key) => section(key, more)!.rows.filter((r) => r.detail?.endsWith(', Inside a no-go area')).map((r) => r.key));
    expect(warned).toEqual(['sos:u2', 'peer:u1', 'meet:m1']);
    expect(JSON.stringify(dock(more).sections).match(/Inside a no-go area/g)).toHaveLength(3);
  });

  it('every mark on the map has its row, with 20 stages and 100 places', () => {
    const stages = Array.from({ length: 20 }, (_, i) => stage(`s${i}`, `Stage ${i}`, spot(i * 40)));
    const places = Array.from({ length: 100 }, (_, i): Place => [`p${i}`, 'water', 'Water', i * 7, 30]);
    const model = dock({ stages, ...festival({ mapConfig: mapConfig(places) }) });
    const keys = new Set(model.sections.flatMap((s) => s.rows.map((r) => r.key)));
    expect(model.marks.stages).toHaveLength(20);
    expect(model.marks.places).toHaveLength(100);
    for (const s of model.marks.stages) expect(keys.has(`stage:${s.id}`)).toBe(true);
    for (const p of model.marks.places) expect(keys.has(`place:${p.id}`)).toBe(true);
  });

  it('places with the same title say where they stand from the nearest stage, and others do not', () => {
    const places: Place[] = [['a', 'toilet', 'Restrooms', -90], ['b', 'toilet', 'Restrooms', 90], ['c', 'food', 'Taco Casa', 60]];
    const told = (more: Partial<MapDockInput> = {}) =>
      section('places', { ...NO_FIX, ...festival({ mapConfig: mapConfig(places) }), ...more })!.rows.filter((r) => r.key.startsWith('place:')).map((r) => r.detail?.replace(/[\u2066-\u2069]/g, ''));
    expect(told()).toEqual(['300 ft S of Kinetic Field', '300 ft N of Kinetic Field', 'Food']);
    expect(told({ stages: [] })).toEqual([undefined, undefined, 'Food']);
  });

  it('a stage without a spot is in the list and not on the map', () => {
    const stages = [STAGES[0]!, stage('x', 'Secret Stage', null)];
    expect(rows(section('stages', { stages })!)[1]).toBe('Secret Stage | Spot not announced yet');
    expect(dock({ stages }).marks.stages.map((s) => s.id)).toEqual(['main']);
  });
});

describe('marks', () => {
  it('a stage says who plays now, or who plays next within half a day', () => {
    const [main, forest, neon] = dock().marks.stages;
    expect(main).toMatchObject({ color: '#ff5fa2', now: { artist: 'Low Tide', until: '10:30' } });
    expect(forest).toMatchObject({ next: { artist: 'Sea Legs', at: '10:45' } });
    expect(neon).toMatchObject({ label: 'Neon Garden', color: null });
    expect(neon).not.toHaveProperty('next');
  });

  it('two stages on one point have no spot yet: the point is the venue', () => {
    const both = [stage('a', 'One', spot(0)), stage('b', 'Two', spot(0))];
    const { marks, line } = dock({ stages: both });
    expect(marks.stages).toEqual([]);
    expect(marks.venue).toEqual({ ...spot(0), label: 'Grant Park' });
    expect(line.kind).toBe('no-spots');
  });

  it('a festival with nothing on it stands at its address, or nowhere', () => {
    const empty = { stages: [], sets: [], days: [], fix: null };
    expect(dock({ ...empty, ...festival({ mapConfig: null, latitude: 41.87, longitude: -87.62 }) })).toMatchObject({
      marks: { venue: { latitude: 41.87, label: 'Grant Park' } }, home: { bounds: null, center: { latitude: 41.87 } },
    });
    expect(dock({ ...empty, ...festival({ mapConfig: null, location: undefined }) })).toMatchObject({ marks: { venue: null }, home: { bounds: null, center: null } });
  });

  it('meeting spots show their time only when it is near', () => {
    const times = (inMin: number | null) => dock({ meetingPoints: [meeting('m', 'Totem', [0, 0], inMin)] }).marks.meets[0]!.time;
    expect(times(60)).toBe('11:00');
    expect(times(null)).toBeUndefined();
    expect(times(17 * 60)).toBeUndefined();
    expect(times(-40)).toBeUndefined();
  });

  it('the own dot shows for a usable fix, and also from far away', () => {
    expect(dock().marks.self).toEqual({ ...spot(-200), accuracy: 10 });
    expect(dock({ fix: fixAt(96_600) }).marks.self).not.toBeNull();
    expect(dock({ fix: fixAt(0, 0, 10, 6 * MIN) }).marks.self).toBeNull();
    expect(dock({ location: 'denied' }).marks.self).toBeNull();
  });

  it('names what is open', () => {
    const chosen = (view: MapView, more = {}) => {
      const { marks } = dock({ view, ...more });
      return [marks.chosen, marks.selected];
    };
    expect(chosen({ kind: 'near', key: 'water' })).toEqual(['water', 'place:w1']);
    expect(chosen({ kind: 'near', key: 'water' }, NO_FIX)).toEqual(['water', null]);
    expect(chosen({ kind: 'place', id: 'eat' })).toEqual(['food', 'place:eat']);
    expect(chosen({ kind: 'stage', id: 'main' })).toEqual([null, 'stage:main']);
    expect(chosen({ kind: 'friend', id: 'u1' }, { sos: [call('u1', 'Maya', [0, 0])] })).toEqual([null, 'sos:u1']);
    expect(chosen({ kind: 'stage', id: 'deleted' })).toEqual([null, null]);
  });
});

describe('names that strangers type', () => {
  it.each([
    ['long', 'The Extraordinarily Long Name Of A Stage Beside The Old Observatory'],
    ['Arabic', 'مسرح الغابة'],
    ['Chinese', '森林舞台'],
    ['emoji', '🌲🔥 Forest 👩‍🚀'],
    ['markup', '<img src=x onerror=alert(1)>'],
  ])('%s stays as it was typed, everywhere', (_kind, name) => {
    const model = dock({ stages: [stage('main', name, spot(0))], peers: [peer('u1', name, 5)], view: { kind: 'stage', id: 'main' } });
    expect(model.card!.title).toBe(name);
    expect(model.marks.stages[0]!.label).toBe(name);
    expect(model.marks.friends[0]!.name).toBe(name);
    expect(name.startsWith(model.marks.friends[0]!.first)).toBe(true);
  });

  it('no name at all', () => {
    const model = dock({ stages: [stage('main', ' ', spot(0))], peers: [peer('u1', '', 5)], sos: [call('u2', '', [0, 0])] });
    expect(model.marks.stages[0]!.label).toBe('Stage');
    expect(model.marks.friends[0]!.name).toBe('Crew member');
    expect(model.marks.sos[0]!.name).toBe('A crew member');
  });

  it('a b2b set keeps the separator of the festival', () => {
    const b2b = makeFestivalSet({ id: 'b', stageId: 'main', artist: undefined, artists: [{ name: 'Ana' }, { name: 'Ben' }], startTime: '21:00', endTime: '23:00', dayIndex: 0 });
    expect(dock({ sets: [b2b], ...festival({ b2bSeparator: 'x' }) }).marks.stages[0]!.now!.artist).toBe('Ana x Ben');
  });
});

describe('before, during, after and archived', () => {
  const plays = (nowMs: number, more = {}) => {
    const model = dock({ nowMs, fix: null, ...more });
    return [model.line.kind, model.marks.stages.filter((s) => s.now).length, model.tiles.length];
  };
  it.each([
    ['a month before', NOW - 30 * 24 * 60 * MIN, {}, ['now', 0, 5]],
    ['during', NOW, {}, ['now', 1, 5]],
    ['after', NOW + 3 * 24 * 60 * MIN, {}, ['over', 0, 0]],
    ['archived', NOW, festival({ archivedAt: '2026-08-01' }), ['over', 0, 0]],
  ])('%s', (_when, nowMs, more, expected) => expect(plays(nowMs, more)).toEqual(expected));

  it('after the festival live friends keep the crew tile, and sharing is not offered', () => {
    const nowMs = NOW + 3 * 24 * 60 * MIN;
    const model = dock({ nowMs, fix: null, view: { kind: 'crew' }, peers: [peer('u1', 'Maya', 0, 0, { serverAt: iso(nowMs), expiresAt: iso(nowMs + MIN) })] });
    expect(model.tiles.map((t) => t.value)).toEqual(['1 live', '3 stages']);
    expect(model.crew).toMatchObject({ main: null, side: null });
  });
});

describe('status', () => {
  it('offline goes before sharing', () => {
    const share = { expiresAt: iso(NOW + 40 * MIN), paused: false };
    expect(dock().status).toBeNull();
    expect(dock({ share }).status).toEqual({ kind: 'sharing', text: 'Sharing your spot, 40 min left' });
    expect(dock({ share, offline: true }).status).toEqual({ kind: 'offline', text: 'Offline' });
    expect(dock({ offline: true, mapSaved: true }).status!.text).toBe('Offline, map saved');
  });
});

describe('the camera', () => {
  it('frames the person and the target, and the whole crew', () => {
    expect(dock({ view: { kind: 'stage', id: 'main' } }).frame).toEqual({ points: [spot(-200), spot(0)], target: spot(0) });
    expect(dock({ view: { kind: 'place', id: 'eat' } }).frame).toMatchObject({ maxZoom: 16.6 });
    expect(dock({ view: { kind: 'near', key: 'water' }, ...NO_FIX }).frame).toMatchObject({ points: [expect.anything(), expect.anything()] });
    const crew = dock({ view: { kind: 'crew' }, peers: [peer('u1', 'Maya', 5)], meetingPoints: [meeting('m', 'Totem', [9, 9], 5)] }).frame;
    expect(crew).toMatchObject({ points: [spot(-200), {}, {}] });
    expect(dock({ view: { kind: 'list' } }).frame).toBeNull();
  });

  it('opens on the festival, without a hotel across town', () => {
    const near = dock({ meetingPoints: [meeting('m', 'Totem', [700, 0], 5)] }).home.bounds!;
    const plain = dock().home.bounds!;
    expect(near[1][1]).toBeGreaterThan(plain[1][1]);
    expect(dock({ meetingPoints: [meeting('m', 'Hotel', [5000, 0], 5)] }).home.bounds).toEqual(plain);
  });

  it('opens on the festival, without a stage or a first aid tent whose place is a typing error', () => {
    const wood = stage('wood', 'Wood', { latitude: -87.6, longitude: 41.87 });
    const wild: Place = ['wild', 'medical', 'Aid', 9_000_000, 0];
    const { bounds } = dock().home;
    expect(dock({ stages: [...STAGES, wood] }).home.bounds).toEqual(bounds);
    expect(dock(festival({ mapConfig: mapConfig([...PLACES, wild]) })).home.bounds).toEqual(bounds);
  });
});

describe('viewForPick', () => {
  it('turns a tap on the map into a view', () => {
    expect(viewForPick(['stage:main'], 'stage')).toEqual({ kind: 'stage', id: 'main' });
    expect(viewForPick(['place:a:b'], 'aid')).toEqual({ kind: 'place', id: 'a:b' });
    expect(viewForPick(['meet:m1'], 'meet')).toEqual({ kind: 'meet', id: 'm1' });
    expect(viewForPick(['peer:u1'], 'face')).toEqual({ kind: 'friend', id: 'u1' });
    expect(viewForPick(['peer:u1', 'peer:u2'], 'face')).toEqual({ kind: 'crew', ids: ['u1', 'u2'] });
    expect(viewForPick(['venue'], 'venue')).toBeNull();
    expect(viewForPick([], 'face')).toBeNull();
  });
});

describe('words', () => {
  it('the Wrap has one name in the app', () => {
    expect(LINE_COPY.wrap).toBe(COPY.wrap.open);
    expect(LIST_COPY.noGo).toBe('No-go');
  });

  it('a screen reader hears the whole mark', () => {
    expect(MARK_COPY.stageName({ label: 'Forest Stage', now: { artist: 'Low Tide', until: '10:00' } })).toBe('Forest Stage. Playing now: Low Tide, until 10:00');
    expect(MARK_COPY.stageName({ label: 'Forest Stage' })).toBe('Forest Stage');
    expect(MARK_COPY.sosName(['Ana', 'Ben', 'Cy'])).toBe('SOS from Ana, Ben and Cy');
    expect(MARK_COPY.sosPlate(['Ana', 'Ben', 'Cy'])).toBe('Ana, Ben +1');
    expect(MARK_COPY.friendName('Finn', '12 min')).toBe('Finn, Seen 12 min ago');
    expect(MARK_COPY.placeName('First aid', 'First aid')).toBe('First aid');
  });
});

it('a festival of 500 sets answers a live update fast', () => {
  const sets = Array.from({ length: 500 }, (_, i) => set(`s${i}`, `st${i % 20}`, `Act ${i}`, `${10 + (i % 13)}:00`, `${11 + (i % 13)}:00`, i % 2));
  const stages = Array.from({ length: 20 }, (_, i) => stage(`st${i}`, `Stage ${i}`, spot(i * 30)));
  const peers = Array.from({ length: 30 }, (_, i) => peer(`u${i}`, `Friend ${i}`, i * 9));
  const big = input({ sets, stages, peers });
  buildMapDock(big);
  const times = Array.from({ length: 15 }, () => {
    const start = performance.now();
    buildMapDock({ ...big, peers: [...peers] });
    return performance.now() - start;
  });
  // The fastest run: other work on the machine only ever adds time.
  expect(Math.min(...times)).toBeLessThan(8);
});
