import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  amenitiesToDraw,
  amenityChipTypes,
  amenityDiscsToKeep,
  mapPlaceRef,
  nextAmenityType,
  geoStateFromErrorCode,
  locationPromptCopy,
  nearestMissingCopy,
  placeFromPin,
  placeKindLine,
  placeShareText,
  placeTargetId,
  stageCoord,
  stageLineupDay,
  walkToStage,
  isFixRecent,
  metersPerPixel,
  nearestStep,
  nearestTarget,
  placeTarget,
  resolvePursueTarget,
  meetingPointPrefill,
  findMapPin,
  showingWayLabel,
  MAP_COPY,
  distanceFromFestivalM,
  farNoticeDistanceM,
  farFromFestivalCopy,
  placeWalkLine,
  meetingPointPrefillSearch,
  placeFromMeetingPointPrefill,
} from './mapPlace';
import { parseMeetingPointFocusId, parseMeetingPointPrefillSearch } from './meetingPointSearch';
import { buildPursuit } from './geo';
import type { MapPin } from './mapPins';
import type { PeerLocation, SosEntry } from '../types/domain';

const real = Intl.DateTimeFormat.prototype.resolvedOptions;
/** Makes the device locale `locale` until the mocks are restored. */
function deviceLocale(locale: string) {
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
    return { ...real.call(this), locale };
  });
}

// Metric unless a test says otherwise, whatever machine runs this.
beforeEach(() => deviceLocale('en-GB'));
afterEach(() => vi.restoreAllMocks());

describe('geoStateFromErrorCode', () => {
  it('maps 1 to denied and everything else to unavailable', () => {
    expect(geoStateFromErrorCode(1)).toBe('denied');
    expect(geoStateFromErrorCode(2)).toBe('unavailable');
    expect(geoStateFromErrorCode(3)).toBe('unavailable');
    expect(geoStateFromErrorCode(undefined)).toBe('unavailable');
  });
});

describe('locationPromptCopy', () => {
  it('returns each row of the copy table', () => {
    expect(locationPromptCopy('idle', 'Mainstage')).toBe('Turn on location to show the way to Mainstage');
    expect(locationPromptCopy('idle')).toBe('Turn on location to see how far it is');
    expect(locationPromptCopy('locating')).toBe('Finding you…');
    expect(locationPromptCopy('denied')).toBe(
      'Location is off or blocked. Turn it on for Festie in your device or browser settings, then try again.',
    );
    expect(locationPromptCopy('unavailable')).toBe("Can't get a GPS fix. Move into the open and try again.");
    expect(locationPromptCopy('on')).toBe('');
  });
});

describe('nearestMissingCopy', () => {
  it('matches the table', () => {
    expect(nearestMissingCopy('medical')).toBe('No medical tent is mapped. Ask any staff member.');
    expect(nearestMissingCopy('water')).toBe('No water point is mapped. Ask any staff member.');
    expect(nearestMissingCopy('toilet')).toBe('No restrooms are mapped. Ask any staff member.');
    expect(nearestMissingCopy('food')).toBe('None is mapped. Ask any staff member.');
  });
});

describe('placeFromPin', () => {
  const at = { latitude: 1, longitude: 2 };
  it('sets kindLabel per pin shape', () => {
    expect(placeFromPin({ id: 's', kind: 'stage', label: 'Main', ...at }).kindLabel).toBe('Stage');
    expect(placeFromPin({ id: 'm', kind: 'meeting-point', label: 'Gate', ...at }).kindLabel).toBe('Meeting point');
    expect(placeFromPin({ id: 'w', kind: 'amenity', label: 'Tap', amenityType: 'water', ...at }).kindLabel).toBe('Water');
    const atm = placeFromPin({ id: 'a', kind: 'amenity', label: 'Cash', amenityType: 'atm', ...at });
    expect(atm.kindLabel).toBe('ATM');
    expect(atm.amenityType).toBe('atm');
    expect(atm.coord).toEqual(at);
    expect(placeTargetId(atm)).toBe('place:amenity:a');
  });

  it('names the stages of a group and marks it, and marks nothing else', () => {
    const group: MapPin = {
      id: 'stages:a', kind: 'stage', label: '2 stages, locations TBA', memberIds: ['a', 'b'], memberNames: ['Basscon', 'Mutate'], ...at,
    };
    expect(placeFromPin(group)).toMatchObject({ name: 'Basscon, Mutate', kindLabel: 'Exact locations not announced yet', isGroup: true, memberIds: ['a', 'b'] });
    expect(placeFromPin({ id: 's', kind: 'stage', label: 'Main', ...at })).not.toHaveProperty('isGroup');
  });
});

describe('placeShareText', () => {
  it('builds name, kind and a 6-decimal map link', () => {
    expect(
      placeShareText({
        id: 's',
        kind: 'stage',
        name: 'Mainstage',
        kindLabel: 'Stage',
        coord: { latitude: 28.5383355, longitude: -81.3792365 },
      }),
    ).toBe('Mainstage (Stage): https://maps.google.com/?q=28.538336,-81.379237');
  });

  it('leaves out the kind when the name says it in whole words', () => {
    const line = (name: string, kindLabel: string) => placeKindLine({ name, kindLabel });
    expect(line('Water station (40 taps)', 'Water')).toBeNull();
    expect(line('North meeting-point', 'Meeting point')).toBeNull();
    expect(line('Main Stage', 'Stage')).toBeNull();
    expect(line('Mainstage', 'Stage')).toBe('Stage');
    expect(line('First aid', 'Medical')).toBe('Medical');
    const water: MapPin = { id: 'w', kind: 'amenity', label: 'Water station (40 taps)', amenityType: 'water', latitude: 1, longitude: 2 };
    expect(placeShareText(placeFromPin(water))).toMatch(/^Water station \(40 taps\): https/);
  });

  it('leaves out the bracket when the kind repeats the name', () => {
    const restroom: MapPin = { id: 't', kind: 'amenity', label: 'Restrooms', amenityType: 'toilet', latitude: 1, longitude: 2 };
    expect(placeShareText(placeFromPin(restroom))).toBe('Restrooms: https://maps.google.com/?q=1.000000,2.000000');
    expect(placeShareText(placeFromPin({ ...restroom, label: 'North block' }))).toMatch(/^North block \(Restrooms\): /);
  });
});

describe('stageLineupDay', () => {
  const sets = [
    { stageId: 'main', dayIndex: 2 },
    { stageId: 'main', dayIndex: 1 },
    { stageId: 'side', dayIndex: 0 },
    { stageId: 'tba' },
  ];

  it('keeps the chosen day when the stage plays then, else takes its first day', () => {
    expect(stageLineupDay('main', 2, sets, 2)).toBe(2);
    expect(stageLineupDay('main', 2, sets, 0)).toBe(1);
    expect(stageLineupDay('side', 2, sets, 2)).toBe(0);
  });

  it('is null for a stage with no set on a day, and for the only stage', () => {
    expect(stageLineupDay('empty', 2, sets, 0)).toBeNull();
    expect(stageLineupDay('tba', 2, sets, 0)).toBeNull();
    expect(stageLineupDay('main', 1, sets, 2)).toBeNull();
  });

  it('takes the first day of any stage in a group, and is null when the group is every stage', () => {
    expect(stageLineupDay(['main', 'side'], 3, sets, 2)).toBe(2);
    expect(stageLineupDay(['main', 'side'], 3, sets, 3)).toBe(0);
    expect(stageLineupDay(['empty', 'tba'], 3, sets, 0)).toBeNull();
    expect(stageLineupDay(['main', 'side'], 2, sets, 2)).toBeNull();
  });
});

describe('amenity chips', () => {
  const pin = (id: string, amenityType: MapPin['amenityType']): MapPin => ({
    id,
    kind: 'amenity',
    label: id,
    amenityType,
    latitude: 1,
    longitude: 2,
  });
  const pins = [pin('c', 'charging'), pin('f', 'food'), pin('w', 'water'), pin('m', 'medical'), pin('f:2', 'food')];
  const ids = (drawn: MapPin[]) => drawn.map((p) => p.id);

  it('lists the three Nearest types first, then only the mapped types', () => {
    expect(amenityChipTypes(pins, { readOnly: false })).toEqual(['medical', 'water', 'toilet', 'food', 'charging']);
    // First aid is always drawn and read-only has no route, so its chip would do nothing.
    expect(amenityChipTypes(pins, { readOnly: true })).toEqual(['water', 'food', 'charging']);
    expect(amenityChipTypes([pin('m', 'medical')], { readOnly: true })).toEqual([]);
    expect(amenityChipTypes([], { readOnly: false })).toEqual([]);
  });

  it('always draws first aid, with nothing or anything chosen', () => {
    expect(ids(amenitiesToDraw(pins, { chosen: null, all: false }))).toEqual(['m']);
    expect(ids(amenitiesToDraw(pins, { chosen: 'food', all: false }))).toEqual(['f', 'm', 'f:2']);
  });

  it('keeps the pin of an open card or a route, and draws every pin for an editor', () => {
    expect(ids(amenitiesToDraw(pins, { chosen: null, keepId: 'f:2', all: false }))).toEqual(['m', 'f:2']);
    expect(amenitiesToDraw(pins, { chosen: null, all: true })).toEqual(pins);
  });

  describe('discs that would sit on each other', () => {
    const at = (id: string, amenityType: MapPin['amenityType'], x: number) => ({ id, amenityType, x });
    const kept = (discs: ReturnType<typeof at>[], selectedId: string | null = null) => {
      const keep = amenityDiscsToKeep(discs, selectedId, (a, b) => Math.abs(a.x - b.x));
      return discs.filter((_, i) => keep[i]).map((d) => d.id);
    };

    it('keeps the first of a crowded pair and both when they only touch', () => {
      expect(kept([at('a', 'toilet', 0), at('b', 'toilet', 23.9)])).toEqual(['a']);
      expect(kept([at('a', 'toilet', 0), at('b', 'toilet', 24)])).toEqual(['a', 'b']);
    });

    it('measures from the discs that stay, so a row of close ones thins out instead of leaving one', () => {
      expect(kept([at('a', 'toilet', 0), at('b', 'toilet', 20), at('c', 'toilet', 40)])).toEqual(['a', 'c']);
    });

    it('never hides first aid, or a disc of another type', () => {
      expect(kept([at('a', 'medical', 0), at('b', 'medical', 1), at('c', 'toilet', 2), at('d', 'water', 3)])).toEqual(['a', 'b', 'c', 'd']);
    });

    it('gives the spot to the selected place, whatever its order', () => {
      const pair = [at('a', 'toilet', 0), at('b', 'toilet', 10)];
      expect(kept(pair, 'a')).toEqual(['a']);
      expect(kept(pair, 'b')).toEqual(['b']);
    });
  });

  it('clears on a second tap only when no route or location request is active', () => {
    expect(nextAmenityType(null, 'food', false)).toBe('food');
    expect(nextAmenityType('food', 'water', false)).toBe('water');
    expect(nextAmenityType('water', 'water', false)).toBeNull();
    expect(nextAmenityType('water', 'water', true)).toBe('water');
  });
});

describe('mapPlaceRef', () => {
  const card = placeFromPin({ id: 'a1', kind: 'amenity', label: 'Tap', amenityType: 'water', latitude: 1, longitude: 2 });
  it('prefers the open card over the way bar', () => {
    expect(mapPlaceRef(card, 'amenity:other')).toEqual({ kind: 'amenity', id: 'a1' });
  });
  it('reads the way bar ids, and an id may hold a colon', () => {
    expect(mapPlaceRef(null, 'amenity:a:1')).toEqual({ kind: 'amenity', id: 'a:1' });
    expect(mapPlaceRef(null, placeTargetId({ ...card, kind: 'meeting-point', id: 'm:1' }))).toEqual({ kind: 'meeting-point', id: 'm:1' });
    expect(mapPlaceRef(null, 'place:stage:s1')).toEqual({ kind: 'stage', id: 's1' });
  });
  it('is null for a peer, an SOS or no target', () => {
    for (const id of ['peer:u1', 'sos:u1', '', null, undefined]) expect(mapPlaceRef(null, id)).toBeNull();
  });
});

describe('stageCoord', () => {
  const stages = [
    { id: 'a', latitude: 1, longitude: 2 },
    { id: 'b', latitude: null, longitude: 2 },
    { id: 'c', latitude: NaN, longitude: 2 },
  ];
  it('returns the coord or null', () => {
    expect(stageCoord(stages, 'a')).toEqual({ latitude: 1, longitude: 2 });
    expect(stageCoord(stages, 'zzz')).toBeNull();
    expect(stageCoord(stages, 'b')).toBeNull();
    expect(stageCoord(stages, 'c')).toBeNull();
  });
});

describe('walkToStage', () => {
  const origin = { latitude: 0, longitude: 0 };
  // ~450 m north: 450 / 1.25 / 60 = 6 min
  const stage = { latitude: 450 / 111_194.93, longitude: 0 };
  const now = 1_000_000;
  it('flags late against minutes left', () => {
    const ok = walkToStage(origin, stage, now + 10 * 60_000, now);
    expect(ok).toMatchObject({ minutes: 6, late: false, label: '6 min walk' });
    expect(walkToStage(origin, stage, now + 3 * 60_000, now)?.late).toBe(true);
  });
  it('returns null without an origin', () => {
    expect(walkToStage(null, stage, now, now)).toBeNull();
  });
  it('returns null when the stage is beyond walking range', () => {
    expect(walkToStage({ latitude: 1, longitude: 0 }, stage, now, now)).toBeNull();
  });
});

describe('isFixRecent', () => {
  it('is true at 5:00 and false at 5:01', () => {
    expect(isFixRecent(0, 300_000)).toBe(true);
    expect(isFixRecent(0, 301_000)).toBe(false);
    expect(isFixRecent(null, 0)).toBe(false);
  });
});

describe('metersPerPixel', () => {
  it('is about 78271.5 at zoom 0 and halves per zoom step', () => {
    expect(metersPerPixel(0, 0)).toBeCloseTo(78271.5, 1);
    expect(metersPerPixel(0, 1)).toBeCloseTo(metersPerPixel(0, 0) / 2, 6);
  });
});

describe('nearestStep and targets', () => {
  const amen = (id: string, amenityType: MapPin['amenityType'], latitude: number, label = ''): MapPin => ({
    id,
    kind: 'amenity',
    label,
    amenityType,
    latitude,
    longitude: 0,
  });
  const pins = [amen('far', 'medical', 1), amen('near', 'medical', 0.001), amen('w', 'water', 0.0001)];
  const self = { latitude: 0, longitude: 0 };

  it('returns missing, need-fix, then go with the closer pin of the type', () => {
    expect(nearestStep('toilet', pins, null)).toEqual({ kind: 'missing', type: 'toilet' });
    expect(nearestStep('medical', pins, null)).toEqual({ kind: 'need-fix', type: 'medical' });
    const step = nearestStep('medical', pins, self);
    expect(step.kind === 'go' && step.pin.id).toBe('near');
  });

  it('builds the nearest target id and label fallback', () => {
    const step = nearestStep('medical', pins, self);
    if (step.kind !== 'go') throw new Error('expected go');
    expect(nearestTarget(step)).toEqual({ id: 'amenity:near', label: 'Medical', coord: { latitude: 0.001, longitude: 0 } });
  });

  it('builds the place target id', () => {
    const place = placeFromPin({ id: 's1', kind: 'stage', label: 'Main', latitude: 1, longitude: 2 });
    expect(placeTarget(place).id).toBe('place:stage:s1');
    expect(placeTarget(place).label).toBe('Main');
  });
});

describe('resolvePursueTarget', () => {
  const captured = { latitude: 9, longitude: 9 };
  const peerTarget = { id: 'peer:u1', label: 'Captured name', coord: captured };
  const sosTarget = { id: 'sos:u1', label: '', coord: captured };
  const peer: PeerLocation = {
    crewId: 'c1',
    userId: 'u1',
    username: 'Dana',
    lat: 1,
    lng: 2,
    capturedAt: '2026-01-01T00:00:00.000Z',
    serverAt: '2026-01-01T00:00:00.000Z',
  };
  const sos: SosEntry = {
    crewId: 'c1',
    userId: 'u1',
    username: 'Dana',
    position: { lat: 3, lng: 4, capturedAt: '2026-01-01T00:00:00.000Z' },
    raisedAt: '2026-01-01T00:00:00.000Z',
  };

  it('follows the live position of the pursued peer', () => {
    const other = { ...peer, userId: 'u2', username: 'Sam', lat: 7, lng: 8 };
    expect(resolvePursueTarget(peerTarget, [other, peer], [sos])).toEqual({
      id: 'peer:u1',
      label: 'Dana',
      coord: { latitude: 1, longitude: 2 },
    });
  });

  it('is null when the peer is gone or has no usable coordinate', () => {
    expect(resolvePursueTarget(peerTarget, [], [sos])).toBeNull();
    expect(resolvePursueTarget(peerTarget, [{ ...peer, lat: NaN }], [])).toBeNull();
    expect(resolvePursueTarget(peerTarget, [{ ...peer, lng: Infinity }], [])).toBeNull();
  });

  it('keeps the captured label when the peer has no username', () => {
    expect(resolvePursueTarget(peerTarget, [{ ...peer, username: '' }], [])?.label).toBe('Captured name');
  });

  it('follows an SOS, and is null when it cleared or has no position', () => {
    const other = { ...sos, userId: 'u2', username: 'Sam', position: { ...sos.position!, lat: 7 } };
    expect(resolvePursueTarget(sosTarget, [peer], [other, sos])).toEqual({
      id: 'sos:u1',
      label: 'Dana — SOS',
      coord: { latitude: 3, longitude: 4 },
    });
    expect(resolvePursueTarget(sosTarget, [peer], [{ ...sos, position: undefined }])).toBeNull();
    expect(resolvePursueTarget(sosTarget, [peer], [])).toBeNull();
  });

  it('returns a fixed place by the same reference, and null for no target', () => {
    const place = { id: 'place:stage:s1', label: 'Main', coord: captured };
    expect(resolvePursueTarget(place, [peer], [sos])).toBe(place);
    expect(resolvePursueTarget(null, [peer], [sos])).toBeNull();
  });
});

describe('meetingPointPrefill', () => {
  const at = { latitude: 1, longitude: 2 };
  it('prefills a stage and an amenity', () => {
    const stage = placeFromPin({ id: 's', kind: 'stage', label: 'Main', ...at });
    expect(meetingPointPrefill(stage)).toEqual({ label: 'Meet at Main', location: 'Main', stageReference: 'Main' });
    const amenity = placeFromPin({ id: 'w', kind: 'amenity', label: 'Tap', amenityType: 'water', ...at });
    expect(meetingPointPrefill(amenity).stageReference).toBe('');
  });

  it('clamps a 150-character stage name', () => {
    const long = placeFromPin({ id: 's', kind: 'stage', label: 'x'.repeat(150), ...at });
    const p = meetingPointPrefill(long);
    expect(p.label).toHaveLength(100);
    expect(p.stageReference).toHaveLength(100);
  });
});

describe('meeting-point prefill search', () => {
  const at = { latitude: 28.5, longitude: -81.4 };
  it('round-trips a stage and an amenity through the search', () => {
    const stage = placeFromPin({ id: 's', kind: 'stage', label: 'Main', ...at });
    const search = meetingPointPrefillSearch(stage);
    expect(search).toEqual({ mpLat: 28.5, mpLng: -81.4, mpLabel: 'Meet at Main', mpLocation: 'Main', mpStage: 'Main' });
    const back = placeFromMeetingPointPrefill(parseMeetingPointPrefillSearch({ ...search })!);
    expect(meetingPointPrefill(back)).toEqual(meetingPointPrefill(stage));
    expect(back.coord).toEqual(at);
    const amenity = placeFromPin({ id: 'w', kind: 'amenity', label: 'Tap', amenityType: 'water', ...at });
    expect(meetingPointPrefillSearch(amenity)).not.toHaveProperty('mpStage');
    expect(meetingPointPrefill(placeFromMeetingPointPrefill(meetingPointPrefillSearch(amenity))).stageReference).toBe('');
  });

  it('drops a search with a bad coordinate or no location', () => {
    const ok = { mpLat: 1, mpLng: 2, mpLocation: 'Gate' };
    expect(parseMeetingPointPrefillSearch(ok)).not.toBeNull();
    expect(parseMeetingPointPrefillSearch({ ...ok, mpLat: 91 })).toBeNull();
    expect(parseMeetingPointPrefillSearch({ ...ok, mpLng: -181 })).toBeNull();
    expect(parseMeetingPointPrefillSearch({ ...ok, mpLat: Number.NaN })).toBeNull();
    expect(parseMeetingPointPrefillSearch({ ...ok, mpLng: 'abc' })).toBeNull();
    expect(parseMeetingPointPrefillSearch({ ...ok, mpLocation: '   ' })).toBeNull();
    expect(parseMeetingPointPrefillSearch({ mpLng: 2, mpLocation: 'Gate' })).toBeNull();
  });

  it('trims and caps strings, and reads a numeric stage name', () => {
    const p = parseMeetingPointPrefillSearch({
      mpLat: '10', mpLng: 20, mpLocation: `  ${'x'.repeat(300)} `, mpLabel: 'y'.repeat(300), mpStage: 5,
    })!;
    expect(p.mpLat).toBe(10);
    expect(p.mpLocation).toHaveLength(200);
    expect(p.mpLabel).toHaveLength(100);
    expect(p.mpStage).toBe('5');
  });

  it('reads a meeting-point focus id, trimmed and capped', () => {
    expect(parseMeetingPointFocusId(' mp1 ')).toBe('mp1');
    expect(parseMeetingPointFocusId('')).toBeNull();
    expect(parseMeetingPointFocusId({})).toBeNull();
    expect(parseMeetingPointFocusId('z'.repeat(150))).toHaveLength(100);
  });
});

describe('findMapPin', () => {
  it('matches kind and id', () => {
    const pin: MapPin = { id: 'a', kind: 'stage', label: 'A', latitude: 1, longitude: 2 };
    expect(findMapPin('stage', 'a', [pin])).toBe(pin);
    expect(findMapPin('amenity', 'a', [pin])).toBeNull();
  });
});

describe('showingWayLabel and MAP_COPY', () => {
  it('drops the ETA clause when the ETA is a dash', () => {
    const p = buildPursuit({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 0.003 });
    expect(showingWayLabel('Main', p)).toMatch(/^Showing the way to Main, .+, about .+ walk$/);
    expect(showingWayLabel('Main', { ...p, etaLabel: '—' })).not.toContain('about');
  });

  it('exposes the copy table', () => {
    expect(MAP_COPY.showWay).toBe('Show the way');
    expect(MAP_COPY.call911).toBe('Call 911');
  });
});

describe('distanceFromFestivalM', () => {
  const camera = {
    center: { latitude: 28.538, longitude: -81.402 },
    bounds: [
      [-81.41, 28.532],
      [-81.394, 28.544],
    ] as [[number, number], [number, number]],
  };
  it('is 0 inside the bounds', () => {
    expect(distanceFromFestivalM({ latitude: 28.538, longitude: -81.402 }, camera)).toBe(0);
  });
  it('is 0 within the margin just outside the edge', () => {
    // ~1.1 km north of the north edge
    expect(distanceFromFestivalM({ latitude: 28.554, longitude: -81.402 }, camera)).toBe(0);
  });
  it('is the centre distance about 5 km away', () => {
    const d = distanceFromFestivalM({ latitude: 28.538 + 5000 / 111_320, longitude: -81.402 }, camera);
    expect(d).toBeGreaterThan(4900);
    expect(d).toBeLessThan(5100);
  });
  it('is about 1.5e6 from New York', () => {
    const d = distanceFromFestivalM({ latitude: 40.71, longitude: -74.0 }, camera) as number;
    expect(d).toBeGreaterThan(1.4e6);
    expect(d).toBeLessThan(1.6e6);
  });
  it('is null without a camera centre or a fix', () => {
    expect(distanceFromFestivalM({ latitude: 1, longitude: 1 }, { center: null, bounds: null })).toBeNull();
    expect(distanceFromFestivalM(null, camera)).toBeNull();
  });
  it('uses the centre alone when there are no bounds', () => {
    expect(distanceFromFestivalM({ latitude: 28.538, longitude: -81.402 }, { center: camera.center, bounds: null })).toBe(0);
  });
});

describe('farNoticeDistanceM', () => {
  const camera = { center: { latitude: 28.538, longitude: -81.402 }, bounds: null };
  const northBy = (m: number) => ({ latitude: 28.538 + m / 111_320, longitude: -81.402 });
  it('gives the distance beyond 3 km and nothing nearer', () => {
    expect(farNoticeDistanceM(northBy(4000), camera, 20)).toBeGreaterThan(3900);
    expect(farNoticeDistanceM(northBy(2500), camera, 20)).toBeNull();
  });
  it('keeps a notice that shows until the fix is clearly nearer', () => {
    expect(farNoticeDistanceM(northBy(2950), camera, 20)).toBeNull();
    expect(farNoticeDistanceM(northBy(2950), camera, 20, true)).toBeGreaterThan(2900);
    expect(farNoticeDistanceM(northBy(2750), camera, 20, true)).toBeNull();
  });
  it('gives no notice when the error radius exceeds the distance', () => {
    expect(farNoticeDistanceM(northBy(4000), camera, 5000)).toBeNull();
    expect(farNoticeDistanceM(northBy(6000), camera, 5000)).toBeGreaterThan(5900);
  });
  it('treats an unknown accuracy as no gate', () => {
    expect(farNoticeDistanceM(northBy(4000), camera, null)).toBeGreaterThan(3900);
    expect(farNoticeDistanceM(northBy(4000), camera, undefined)).toBeGreaterThan(3900);
  });
  it('is null without a camera centre', () => {
    expect(farNoticeDistanceM(northBy(4000), { center: null, bounds: null }, 20)).toBeNull();
  });
});

describe('farFromFestivalCopy', () => {
  it('names the festival and the distance', () => {
    expect(farFromFestivalCopy(120_400, 'EDC Orlando')).toBe(
      "You're 120.4 km from EDC Orlando, so the map stays there.",
    );
    expect(farFromFestivalCopy(5000)).toBe("You're 5.0 km from the festival, so the map stays there.");
  });

  it('gives a US device miles', () => {
    deviceLocale('en-US');
    expect(farFromFestivalCopy(96_100, 'EDC Orlando')).toBe("You're 59.7 mi from EDC Orlando, so the map stays there.");
  });
});

describe('placeWalkLine far away', () => {
  const place = { id: 's', kind: 'stage', name: 'Kinetic Field', kindLabel: 'Stage', coord: { latitude: 28.538, longitude: -81.402 } } as const;
  it('shows distance only beyond walking range', () => {
    expect(placeWalkLine({ latitude: 40.71, longitude: -74.0 }, place)).toMatch(/ km away$/);
  });
  it('is null with no fix', () => {
    expect(placeWalkLine(null, place)).toBeNull();
  });
});

describe('MAP_COPY map labels', () => {
  it('names the crew map region for what it shows', () => {
    expect(MAP_COPY.crewMapLabel(false, false)).toBe('Crew map with meeting points');
    expect(MAP_COPY.crewMapLabel(true, true)).toBe('Crew map with meeting points and live locations');
    expect(MAP_COPY.crewMapLabel(false, true)).toBe('Crew map with meeting points and last seen locations');
  });
  it('names the nearest-amenity control in lower case', () => {
    expect(MAP_COPY.nearestWayLabel('Water')).toBe('Show the way to the nearest water');
    expect(MAP_COPY.nearestWayLabel('Restrooms')).toBe('Show the way to the nearest restroom');
  });
});
