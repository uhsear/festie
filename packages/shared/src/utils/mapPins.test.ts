// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { describe, it, expect } from 'vitest';
import {
  extractMeetingPointPins,
  extractStagePins,
  extractAmenityPins,
  groupStagePins,
  pinsCentroid,
  pickFestivalCamera,
  type MapPin,
  amenityGlyph,
  humanizeAmenityType,
  shadeForDaylight,
} from './mapPins';
import { amenitiesToDraw } from './mapPlace';
import type { AmenityType, CrewMeetingPoint, Stage, Festival, FestivalMapConfig } from '../types/domain';

function mp(overrides: Partial<CrewMeetingPoint>): CrewMeetingPoint {
  return {
    id: 'm1',
    crew_id: 'c1',
    created_by: 'u1',
    label: 'Front gate',
    location: 'By the ferris wheel',
    type: 'meetup',
    meet_at: null,
    stage_reference: null,
    latitude: null,
    longitude: null,
    active: true,
    created_at: '2026-06-03T00:00:00Z',
    ...overrides,
  };
}

function stage(overrides: Partial<Stage>): Stage {
  return {
    id: 's1',
    name: 'Main Stage',
    color: '#ff3366',
    festivalId: 'f1',
    latitude: null,
    longitude: null,
    createdAt: '2026-06-03T00:00:00Z',
    updatedAt: '2026-06-03T00:00:00Z',
    ...overrides,
  };
}

function festival(overrides: Partial<Festival & { stages?: Stage[] }>): Festival & { stages?: Stage[] } {
  return {
    id: 'f1',
    name: 'Festie Fest',
    startDate: '2026-07-01',
    endDate: '2026-07-03',
    createdAt: '2026-06-03T00:00:00Z',
    updatedAt: '2026-06-03T00:00:00Z',
    ...overrides,
  };
}

describe('extractMeetingPointPins', () => {
  it('keeps only active points with valid finite coords', () => {
    const points: CrewMeetingPoint[] = [
      mp({ id: 'a', latitude: 41.88, longitude: -87.62 }),
      mp({ id: 'b', latitude: null, longitude: null }), // no coords -> dropped
      mp({ id: 'c', latitude: 41.9, longitude: -87.6, active: false }), // inactive -> dropped
      mp({ id: 'd', latitude: Number.NaN, longitude: -87.6 }), // NaN -> dropped
    ];
    const pins = extractMeetingPointPins(points);
    expect(pins.map((p) => p.id)).toEqual(['a']);
    expect(pins[0]).toMatchObject({
      kind: 'meeting-point',
      label: 'Front gate',
      sublabel: 'By the ferris wheel',
      latitude: 41.88,
      longitude: -87.62,
    });
  });

  it('handles null/undefined/non-array input', () => {
    expect(extractMeetingPointPins(null)).toEqual([]);
    expect(extractMeetingPointPins(undefined)).toEqual([]);
    expect(extractMeetingPointPins([] as CrewMeetingPoint[])).toEqual([]);
  });

  it('falls back to a default label when label is empty', () => {
    const pins = extractMeetingPointPins([mp({ id: 'x', label: '', latitude: 1, longitude: 2 })]);
    expect(pins[0]?.label).toBe('Meeting point');
    expect(pins[0]?.sublabel).toBe('By the ferris wheel');
  });
});

describe('extractStagePins', () => {
  it('returns [] for a zero-arg call (legacy back-compat)', () => {
    expect(extractStagePins()).toEqual([]);
  });

  it('returns [] for null/undefined festival or a festival with no stages', () => {
    expect(extractStagePins(null)).toEqual([]);
    expect(extractStagePins(festival({}))).toEqual([]);
  });

  it('keeps only stages with valid finite coords and carries name + color', () => {
    const f = festival({
      stages: [
        stage({ id: 'a', name: 'Main', color: '#abc', latitude: 41.88, longitude: -87.62 }),
        stage({ id: 'b', latitude: null, longitude: null }), // no coords -> dropped
        stage({ id: 'c', latitude: 41.9, longitude: Number.NaN }), // NaN -> dropped
        stage({ id: 'd', latitude: Number.POSITIVE_INFINITY, longitude: 1 }), // Infinity -> dropped
      ],
    });
    const pins = extractStagePins(f);
    expect(pins.map((p) => p.id)).toEqual(['a']);
    expect(pins[0]).toMatchObject({
      kind: 'stage',
      label: 'Main',
      color: '#abc',
      latitude: 41.88,
      longitude: -87.62,
    });
  });

  it('falls back to a default label when stage name is empty', () => {
    const f = festival({ stages: [stage({ id: 'x', name: '', latitude: 1, longitude: 2 })] });
    expect(extractStagePins(f)[0]?.label).toBe('Stage');
  });
});

describe('groupStagePins', () => {
  const at = (id: string, latitude: number | null, longitude: number | null = -81.4) =>
    stage({ id, name: id.toUpperCase(), latitude, longitude });
  const group = (...stages: Stage[]) => groupStagePins(extractStagePins(festival({ stages })));

  it('returns the same pins when every stage has its own spot, however close', () => {
    const pins = extractStagePins(festival({ stages: [at('a', 28.5), at('b', 28.5000001), at('c', 28.5, -81.4000001)] }));
    const { placed, groups } = groupStagePins(pins);
    expect(placed).toEqual(pins);
    expect(placed[0]).toBe(pins[0]);
    expect(groups).toEqual([]);
    expect(group(at('a', 28.5))).toMatchObject({ placed: [{ id: 'a' }], groups: [] });
  });

  it('makes one colourless pin of three stages on one point, and leaves the others placed', () => {
    const { placed, groups } = group(at('a', 28.5), at('main', 28.6), at('b', 28.5), at('c', 28.5));
    expect(placed.map((p) => p.id)).toEqual(['main']);
    expect(groups).toEqual([
      {
        id: 'stages:a',
        kind: 'stage',
        label: '3 stages, locations TBA',
        latitude: 28.5,
        longitude: -81.4,
        memberIds: ['a', 'b', 'c'],
        memberNames: ['A', 'B', 'C'],
      },
    ]);
  });

  it('keeps two shared points apart', () => {
    const { placed, groups } = group(at('a', 28.5), at('b', 28.6), at('c', 28.5), at('d', 28.6));
    expect(placed).toEqual([]);
    expect(groups.map((g) => g.memberIds)).toEqual([['a', 'c'], ['b', 'd']]);
  });

  it('never groups stages without coordinates', () => {
    expect(group(at('a', null, null), at('b', null, null))).toEqual({ placed: [], groups: [] });
  });
});

describe('extractAmenityPins', () => {
  function cfgWith(features: NonNullable<FestivalMapConfig['amenities']>['features']): FestivalMapConfig {
    return { version: 1, amenities: { type: 'FeatureCollection', features } };
  }

  it('returns [] for null/undefined config or absent amenities', () => {
    expect(extractAmenityPins(null)).toEqual([]);
    expect(extractAmenityPins(undefined)).toEqual([]);
    expect(extractAmenityPins({ version: 1 })).toEqual([]);
  });

  it('maps GeoJSON [lng,lat] points to {latitude,longitude} pins with amenityType', () => {
    const cfg = cfgWith([
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [-87.62, 41.88] },
        properties: { id: 'w1', amenityType: 'water', label: 'Water station' },
      },
    ]);
    const pins = extractAmenityPins(cfg);
    expect(pins).toHaveLength(1);
    expect(pins[0]).toMatchObject({
      id: 'w1',
      kind: 'amenity',
      amenityType: 'water',
      label: 'Water station',
      latitude: 41.88,
      longitude: -87.62,
    });
  });

  it('drops features with non-finite coordinates', () => {
    const cfg = cfgWith([
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [Number.NaN, 41.88] },
        properties: { id: 'bad', amenityType: 'toilet', label: 'Restroom' },
      },
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [-87.6, 41.9] },
        properties: { id: 'ok', amenityType: 'medical', label: 'Medical' },
      },
    ]);
    expect(extractAmenityPins(cfg).map((p) => p.id)).toEqual(['ok']);
  });

  it('falls back to a default label when amenity label is empty', () => {
    const cfg = cfgWith([
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [1, 2] },
        properties: { id: 'x', amenityType: 'food', label: '' },
      },
    ]);
    expect(extractAmenityPins(cfg)[0]?.label).toBe('Amenity');
  });
});

describe('humanizeAmenityType', () => {
  it('title-cases the value', () => {
    expect(humanizeAmenityType('water')).toBe('Water');
    expect(humanizeAmenityType('charging')).toBe('Charging');
  });
  it('upper-cases atm', () => {
    expect(humanizeAmenityType('atm')).toBe('ATM');
  });
  it('calls a toilet Restrooms', () => {
    expect(humanizeAmenityType('toilet')).toBe('Restrooms');
  });
  it('falls back to Amenity for empty', () => {
    expect(humanizeAmenityType('')).toBe('Amenity');
  });
});

describe('pinsCentroid', () => {
  it('returns null for no pins', () => {
    expect(pinsCentroid([])).toBeNull();
  });

  it('averages lat/lng across pins', () => {
    const pins: MapPin[] = [
      { id: 'a', kind: 'meeting-point', label: 'A', latitude: 0, longitude: 0 },
      { id: 'b', kind: 'meeting-point', label: 'B', latitude: 2, longitude: 4 },
    ];
    expect(pinsCentroid(pins)).toEqual({ latitude: 1, longitude: 2 });
  });
});

describe('pickFestivalCamera', () => {
  const pins: MapPin[] = [
    { id: 'a', kind: 'stage', label: 'A', latitude: 0, longitude: 0 },
    { id: 'b', kind: 'stage', label: 'B', latitude: 2, longitude: 4 },
  ];

  it('prefers mapConfig.bounds and derives center from the box midpoint', () => {
    const f = festival({
      mapConfig: {
        version: 1,
        bounds: [
          [-88, 41],
          [-86, 43],
        ],
        center: [10, 10], // present but bounds win
      },
    });
    const cam = pickFestivalCamera(f, pins);
    expect(cam.bounds).toEqual([
      [-88, 41],
      [-86, 43],
    ]);
    expect(cam.center).toEqual({ latitude: 42, longitude: -87 });
  });

  it('uses mapConfig.center (no bounds) when bounds absent', () => {
    const f = festival({ mapConfig: { version: 1, center: [-87.62, 41.88] } });
    const cam = pickFestivalCamera(f, pins);
    expect(cam.bounds).toBeNull();
    expect(cam.center).toEqual({ latitude: 41.88, longitude: -87.62 });
  });

  it('falls back to the pins bounding box (fit) when ≥2 distinct pins and no config', () => {
    const cam = pickFestivalCamera(festival({}), pins);
    expect(cam.bounds).toEqual([
      [0, 0],
      [4, 2],
    ]);
    expect(cam.center).toEqual({ latitude: 1, longitude: 2 });
  });

  it('falls back to the centroid (no bounds) for a single pin', () => {
    const one: MapPin[] = [{ id: 'a', kind: 'stage', label: 'A', latitude: 5, longitude: 7 }];
    const cam = pickFestivalCamera(festival({}), one);
    expect(cam.bounds).toBeNull();
    expect(cam.center).toEqual({ latitude: 5, longitude: 7 });
  });

  it('falls back to the geocoded venue when there is no map-config camera and no pins', () => {
    const f = festival({ latitude: 28.538, longitude: -81.405 });
    expect(pickFestivalCamera(f, [])).toEqual({ center: { latitude: 28.538, longitude: -81.405 }, bounds: null });
    // Pins still win over the venue point.
    expect(pickFestivalCamera(f, pins).bounds).not.toBeNull();
  });

  it('returns center: null, bounds: null when there is nothing to show', () => {
    expect(pickFestivalCamera(null)).toEqual({ center: null, bounds: null });
    expect(pickFestivalCamera(festival({}), [])).toEqual({ center: null, bounds: null });
  });
});

describe('pickFestivalCamera with a wild point', () => {
  const at = (id: string, latitude: number, longitude: number): MapPin => ({ id, kind: 'stage', label: id, latitude, longitude });
  const lake = at('lake', 28.539, -81.38);
  const hill = at('hill', 28.541, -81.377);
  const swapped = at('wood', -81.378, 28.5375); // Wood Stage, typed the wrong way round: Antarctica
  const orlando = festival({ latitude: 28.5383, longitude: -81.3792 });
  const site = [[-81.38, 28.539], [-81.377, 28.541]];

  it('frames the points near the venue and leaves the wild one out', () => {
    expect(pickFestivalCamera(orlando, [lake, swapped, hill]).bounds).toEqual(site);
    expect(pickFestivalCamera(orlando, [swapped, lake])).toEqual({ center: { latitude: 28.539, longitude: -81.38 }, bounds: null });
  });

  it('opens at the venue when the only point is swapped', () => {
    expect(pickFestivalCamera(orlando, [swapped])).toEqual({ center: { latitude: 28.5383, longitude: -81.3792 }, bounds: null });
  });

  it('frames the larger group when the venue is unknown, or wrong', () => {
    expect(pickFestivalCamera(festival({}), [swapped, lake, hill]).bounds).toEqual(site);
    expect(pickFestivalCamera(festival({ latitude: 51.5, longitude: -0.12 }), [swapped, lake, hill]).bounds).toEqual(site);
  });

  it('never frames two points on two continents', () => {
    expect(pickFestivalCamera(festival({}), [lake, swapped])).toEqual({ center: { latitude: 28.539, longitude: -81.38 }, bounds: null });
  });
});

describe('EDC-shaped camera fit and opening amenities', () => {
  // Stage pins spanning an EDC-sized site (~1.4 km wide), no mapConfig.
  const edcPins: MapPin[] = [
    { id: 'kinetic', kind: 'stage', label: 'Kinetic Field', latitude: 28.3395, longitude: -81.4535 },
    { id: 'circuit', kind: 'stage', label: 'Circuit Grounds', latitude: 28.3462, longitude: -81.4402 },
    { id: 'neon', kind: 'stage', label: 'Neon Garden', latitude: 28.3431, longitude: -81.4471 },
  ];

  it('fits the pin bounding box when mapConfig is absent', () => {
    const cam = pickFestivalCamera(festival({}), edcPins);
    expect(cam.bounds).toEqual([
      [-81.4535, 28.3395],
      [-81.4402, 28.3462],
    ]);
  });

  it('opens on first aid only, and one chosen type never hides it', () => {
    const feature = (id: string, amenityType: AmenityType) => ({
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: [-81.447, 28.343] as [number, number] },
      properties: { id, amenityType, label: id },
    });
    const pins = extractAmenityPins({
      version: 1,
      amenities: {
        type: 'FeatureCollection',
        features: [feature('aid', 'medical'), feature('wc', 'toilet'), feature('tap', 'water'), feature('aid2', 'medical')],
      },
    });
    const drawn = (chosen: AmenityType | null) => amenitiesToDraw(pins, { chosen, all: false }).map((p) => p.id);
    expect(drawn(null)).toEqual(['aid', 'aid2']);
    expect(drawn('water')).toEqual(['aid', 'tap', 'aid2']);
  });
});

describe('amenityGlyph on the Daylight map', () => {
  const lum = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const f = (v: number) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f((n >> 16) & 255) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255);
  };
  const ratio = (a: string, b: string) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi! + 0.05) / (lo! + 0.05);
  };

  it('keeps the stage colours and shades the daylight ones to 3:1 on #f2f0eb', () => {
    for (const t of ['water', 'medical', 'toilet', 'food', 'atm', 'entrance', 'exit', 'info', 'charging']) {
      const day = amenityGlyph(t, 'daylight');
      expect(ratio(day.color, '#f2f0eb')).toBeGreaterThanOrEqual(3);
    }
  });

  it('leaves non-hex colours alone', () => {
    expect(shadeForDaylight('var(--x)')).toBe('var(--x)');
    expect(shadeForDaylight('#fff')).toBe('#999999');
  });
});
