// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { describe, it, expect } from 'vitest';
import {
  AMENITY_PALETTE,
  isValidLatLng,
  makeAmenityId,
  buildAmenityFeature,
  humanizeAmenityType,
  appendAmenity,
  removeAmenity,
  moveAmenity,
  setAmenityLabel,
  stageCoordFromTap,
  amenityCount,
  buildZoneFeature,
  appendZone,
  setZoneLabel,
  moveZone,
  applyMapTap,
  previewMapConfig,
  type AmenityFeature,
  type ArmedTarget,
  type Vertex,
} from './mapAuthoring';
import type { FestivalMapConfig } from '../types/domain';

function feature(over: Partial<{ id: string; lng: number; lat: number; label: string }> = {}): AmenityFeature {
  const { id = 'a1', lng = 10, lat = 20, label = 'Water' } = over;
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [lng, lat] },
    properties: { id, amenityType: 'water', label },
  };
}

describe('AMENITY_PALETTE', () => {
  it('contains all nine amenity types in display order', () => {
    expect(AMENITY_PALETTE).toEqual([
      'water',
      'medical',
      'toilet',
      'food',
      'atm',
      'entrance',
      'exit',
      'info',
      'charging',
    ]);
  });
});

describe('isValidLatLng', () => {
  it('accepts in-range finite coords', () => {
    expect(isValidLatLng({ latitude: 0, longitude: 0 })).toBe(true);
    expect(isValidLatLng({ latitude: -90, longitude: 180 })).toBe(true);
  });
  it('rejects out-of-range, non-finite, and nullish', () => {
    expect(isValidLatLng({ latitude: 91, longitude: 0 })).toBe(false);
    expect(isValidLatLng({ latitude: 0, longitude: 181 })).toBe(false);
    expect(isValidLatLng({ latitude: NaN, longitude: 0 })).toBe(false);
    expect(isValidLatLng({ latitude: null, longitude: null })).toBe(false);
    expect(isValidLatLng(null)).toBe(false);
    expect(isValidLatLng(undefined)).toBe(false);
  });
});

describe('makeAmenityId', () => {
  it('is prefixed and reasonably unique', () => {
    const a = makeAmenityId();
    const b = makeAmenityId();
    expect(a.startsWith('amenity-')).toBe(true);
    expect(a).not.toBe(b);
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

describe('buildAmenityFeature', () => {
  it('builds a GeoJSON Point in [lng, lat] order from {lat, lng}', () => {
    const f = buildAmenityFeature({ latitude: 20, longitude: 10 }, 'medical', 'First aid', 'fixed-id');
    expect(f).toEqual({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [10, 20] },
      properties: { id: 'fixed-id', amenityType: 'medical', label: 'First aid' },
    });
  });
  it('trims the label and falls back to the humanized type when blank', () => {
    const f = buildAmenityFeature({ latitude: 1, longitude: 2 }, 'toilet', '   ', 'id');
    expect(f?.properties.label).toBe('Restrooms');
    expect(f?.properties.amenityType).toBe('toilet');
    const g = buildAmenityFeature({ latitude: 1, longitude: 2 }, 'food', '  Pizza  ', 'id');
    expect(g?.properties.label).toBe('Pizza');
  });
  it('returns null for an out-of-range coord', () => {
    expect(buildAmenityFeature({ latitude: 200, longitude: 0 }, 'water', 'x', 'id')).toBeNull();
  });
  it('auto-generates an id when none is given', () => {
    const f = buildAmenityFeature({ latitude: 1, longitude: 2 }, 'atm', 'Cash');
    expect(f?.properties.id.startsWith('amenity-')).toBe(true);
  });
});

describe('appendAmenity', () => {
  it('starts a fresh version:1 config when none exists', () => {
    const cfg = appendAmenity(null, feature({ id: 'a1' }));
    expect(cfg.version).toBe(1);
    expect(cfg.amenities?.features.map((f) => f.properties.id)).toEqual(['a1']);
  });
  it('appends to an existing collection without disturbing other keys', () => {
    const prior: FestivalMapConfig = {
      version: 1,
      center: [5, 6],
      bounds: [
        [0, 0],
        [1, 1],
      ],
      amenities: { type: 'FeatureCollection', features: [feature({ id: 'a1' })] },
    };
    const cfg = appendAmenity(prior, feature({ id: 'a2' }));
    expect(cfg.amenities?.features.map((f) => f.properties.id)).toEqual(['a1', 'a2']);
    expect(cfg.center).toEqual([5, 6]);
    expect(cfg.bounds).toEqual([
      [0, 0],
      [1, 1],
    ]);
  });
  it('does not mutate the input config', () => {
    const prior: FestivalMapConfig = {
      version: 1,
      amenities: { type: 'FeatureCollection', features: [feature({ id: 'a1' })] },
    };
    appendAmenity(prior, feature({ id: 'a2' }));
    expect(prior.amenities?.features).toHaveLength(1);
  });
});

describe('removeAmenity', () => {
  it('drops only the matching id', () => {
    const prior = appendAmenity(appendAmenity(null, feature({ id: 'a1' })), feature({ id: 'a2' }));
    const cfg = removeAmenity(prior, 'a1');
    expect(cfg.amenities?.features.map((f) => f.properties.id)).toEqual(['a2']);
  });
  it('is a no-op for an absent id (keeps the collection)', () => {
    const prior = appendAmenity(null, feature({ id: 'a1' }));
    const cfg = removeAmenity(prior, 'nope');
    expect(cfg.amenities?.features.map((f) => f.properties.id)).toEqual(['a1']);
  });
  it('yields an empty collection (not undefined) on null config', () => {
    const cfg = removeAmenity(null, 'x');
    expect(cfg.amenities?.features).toEqual([]);
  });
});

describe('moveAmenity', () => {
  it('replaces the matching feature coordinate (in [lng, lat])', () => {
    const prior = appendAmenity(null, feature({ id: 'a1', lng: 1, lat: 2 }));
    const cfg = moveAmenity(prior, 'a1', { latitude: 40, longitude: 30 });
    expect(cfg.amenities?.features[0]!.geometry.coordinates).toEqual([30, 40]);
  });
  it('leaves other features and the label/type untouched', () => {
    const prior = appendAmenity(appendAmenity(null, feature({ id: 'a1', label: 'Keep' })), feature({ id: 'a2' }));
    const cfg = moveAmenity(prior, 'a2', { latitude: 5, longitude: 6 });
    expect(cfg.amenities?.features[0]!.properties.label).toBe('Keep');
    expect(cfg.amenities?.features[1]!.geometry.coordinates).toEqual([6, 5]);
  });
  it('rejects an out-of-range coord (config unchanged)', () => {
    const prior = appendAmenity(null, feature({ id: 'a1', lng: 1, lat: 2 }));
    const cfg = moveAmenity(prior, 'a1', { latitude: 999, longitude: 0 });
    expect(cfg.amenities?.features[0]!.geometry.coordinates).toEqual([1, 2]);
  });
});

describe('setAmenityLabel', () => {
  it('replaces the matching feature label (trimmed)', () => {
    const prior = appendAmenity(null, feature({ id: 'a1', label: 'old' }));
    const cfg = setAmenityLabel(prior, 'a1', '  New  ');
    expect(cfg.amenities?.features[0]!.properties.label).toBe('New');
  });
  it('falls back to the humanized type for a blank label', () => {
    const prior = appendAmenity(null, feature({ id: 'a1', label: 'old' }));
    const cfg = setAmenityLabel(prior, 'a1', '   ');
    expect(cfg.amenities?.features[0]!.properties.label).toBe('Water');
  });
});

describe('stageCoordFromTap', () => {
  it('passes through a valid coord', () => {
    expect(stageCoordFromTap({ latitude: 12, longitude: 34 })).toEqual({ latitude: 12, longitude: 34 });
  });
  it('clears to nulls for an invalid coord', () => {
    expect(stageCoordFromTap({ latitude: 999, longitude: 0 })).toEqual({ latitude: null, longitude: null });
    expect(stageCoordFromTap(null)).toEqual({ latitude: null, longitude: null });
  });
});

describe('amenityCount', () => {
  it('counts amenities; 0 for null', () => {
    expect(amenityCount(null)).toBe(0);
    expect(amenityCount(appendAmenity(null, feature({ id: 'a1' })))).toBe(1);
  });
});

describe('setZoneLabel and moveZone', () => {
  const sq = (id: string, lat: number, lng: number) =>
    buildZoneFeature(
      [
        { latitude: lat, longitude: lng },
        { latitude: lat, longitude: lng + 2 },
        { latitude: lat + 2, longitude: lng + 2 },
        { latitude: lat + 2, longitude: lng },
      ],
      { label: 'x' },
      id,
    )!;
  const cfg = (): FestivalMapConfig =>
    appendZone(appendZone({ version: 1, center: [1, 2] }, sq('z1', 10, 10)), sq('z2', 20, 20));

  it('setZoneLabel changes only the target zone and trims', () => {
    const next = setZoneLabel(cfg(), 'z1', '  VIP  ');
    expect(next.zones!.features.map((f) => (f.properties as { label: string }).label)).toEqual(['VIP', 'x']);
    expect(next.center).toEqual([1, 2]);
    expect(setZoneLabel(cfg(), 'z1', '   ').zones!.features[0]!.properties).toMatchObject({ label: '' });
    expect(setZoneLabel(cfg(), 'nope', 'a')).toEqual(cfg());
  });

  it('moveZone centres the ring on the target, stays closed, and does not mutate', () => {
    const input = cfg();
    const snapshot = JSON.parse(JSON.stringify(input));
    const next = moveZone(input, 'z1', { latitude: 50, longitude: 60 });
    expect(input).toEqual(snapshot);
    const geom = next.zones!.features[0]!.geometry as { coordinates: [number, number][][] };
    const ring = geom.coordinates[0]!;
    expect(ring[0]).toEqual(ring[ring.length - 1]);
    const open = ring.slice(0, -1);
    expect(open.reduce((s, p) => s + p[0], 0) / open.length).toBeCloseTo(60);
    expect(open.reduce((s, p) => s + p[1], 0) / open.length).toBeCloseTo(50);
    expect(next.zones!.features[1]).toEqual(input.zones!.features[1]);
  });

  it('moveZone ignores an invalid target or a shift out of range', () => {
    expect(moveZone(cfg(), 'z1', { latitude: 91, longitude: 0 })).toEqual(cfg());
    expect(moveZone(cfg(), 'z1', { latitude: 90, longitude: 0 })).toEqual(cfg());
    expect(moveZone(cfg(), 'nope', { latitude: 1, longitude: 1 })).toEqual(cfg());
  });
});

describe('applyMapTap', () => {
  const at = { latitude: 28.5, longitude: -81.3 };
  const outOfRange = { latitude: 91, longitude: 0 };
  const other = { latitude: 1, longitude: 2 };
  const stage = { id: 's1', name: 'Main', color: '#fff', ...other };
  const config = (): FestivalMapConfig =>
    appendZone(appendAmenity(null, feature()), buildZoneFeature([at, other, { latitude: 9, longitude: 9 }], {}, 'z1')!);

  it('does nothing while no tool is armed', () => {
    expect(applyMapTap(null, at, 'Bar')).toEqual({ done: false });
  });

  it('adds each zone tap to the points so far and keeps the tool armed', () => {
    const { draftVertices, ...rest } = applyMapTap({ kind: 'zone' }, at, '');
    expect(draftVertices!([])).toEqual([at]);
    expect(draftVertices!([other])).toEqual([other, at]);
    expect(rest).toEqual({ done: false });
  });

  it('takes four site-plan corners, ignores more, and keeps the tool armed', () => {
    const { draftCorners, ...rest } = applyMapTap({ kind: 'siteplan' }, at, '');
    expect(draftCorners!([other, other, other])).toEqual([other, other, other, at]);
    const full = [other, other, other, other];
    expect(draftCorners!(full)).toBe(full);
    expect(rest).toEqual({ done: false });
  });

  it('sets the venue once, and keeps the old venue on a point out of range', () => {
    expect(applyMapTap({ kind: 'venue' }, at, '')).toEqual({ venue: at, done: true });
    expect(applyMapTap({ kind: 'venue' }, outOfRange, '')).toEqual({ done: true });
  });

  it('pins only the armed stage, and clears its pin on a point out of range', () => {
    const second = { ...stage, id: 's2' };
    const { stages, ...rest } = applyMapTap({ kind: 'stage', stageId: 's1' }, at, '');
    expect(stages!([stage, second])).toEqual([{ ...stage, ...at }, second]);
    expect(rest).toEqual({ done: true });
    const bad = applyMapTap({ kind: 'stage', stageId: 's1' }, outOfRange, '');
    expect(bad.stages!([stage])).toEqual([{ ...stage, latitude: null, longitude: null }]);
  });

  it('drops one amenity with the typed label and empties the label field', () => {
    const { mapConfig, ...rest } = applyMapTap({ kind: 'amenity', amenityType: 'food' }, at, ' Tacos ');
    const features = mapConfig!(config()).amenities!.features;
    expect(features).toHaveLength(2);
    expect(features[1]).toMatchObject({
      geometry: { coordinates: [-81.3, 28.5] },
      properties: { amenityType: 'food', label: 'Tacos' },
    });
    expect(rest).toEqual({ amenityLabel: '', done: true });
    expect(applyMapTap({ kind: 'amenity', amenityType: 'food' }, outOfRange, 'Tacos')).toEqual({ amenityLabel: '', done: true });
  });

  it.each<[Exclude<ArmedTarget, null>, FestivalMapConfig]>([
    [{ kind: 'move-amenity', id: 'a1' }, moveAmenity(config(), 'a1', at)],
    [{ kind: 'move-zone', id: 'z1' }, moveZone(config(), 'z1', at)],
  ])('moves the item of %o once', (armed, expected) => {
    const { mapConfig, ...rest } = applyMapTap(armed, at, 'Bar');
    expect(expected).not.toEqual(config());
    expect(mapConfig!(config())).toEqual(expected);
    expect(rest).toEqual({ done: true });
  });
});

describe('previewMapConfig', () => {
  const points: Vertex[] = [
    { latitude: 2, longitude: 1 },
    { latitude: 2, longitude: 3 },
    { latitude: 0, longitude: 3 },
    { latitude: 0, longitude: 1 },
  ];
  const saved: FestivalMapConfig = { version: 1, center: [1, 2] };
  const draft = {
    isDrawingZone: false,
    draftVertices: points,
    zoneColor: '#ff0000',
    zoneLabel: '',
    isPlacingSiteplan: false,
    draftCorners: points,
    siteplanUrl: 'https://example.com/plan.png',
    siteplanOpacity: 0.4,
  };

  it('is the config itself while nothing is being drawn', () => {
    expect(previewMapConfig(saved, draft)).toBe(saved);
    expect(previewMapConfig(null, draft)).toBeNull();
  });

  it('shows the zone from its third point, without changing the config', () => {
    const drawing = { ...draft, isDrawingZone: true };
    expect(previewMapConfig(saved, { ...drawing, draftVertices: points.slice(0, 2) })).toBe(saved);
    const shown = previewMapConfig(saved, { ...drawing, draftVertices: points.slice(0, 3) })!;
    expect(shown.center).toEqual([1, 2]);
    expect(shown.zones!.features.map((f) => f.properties)).toEqual([{ id: 'zone-draft', color: '#ff0000', label: 'Drawing…' }]);
    expect(previewMapConfig(null, { ...drawing, zoneLabel: 'VIP' })!.zones!.features[0]!.properties).toMatchObject({ label: 'VIP' });
    expect(saved).toEqual({ version: 1, center: [1, 2] });
  });

  it('shows the site plan once it has four corners and an https image', () => {
    const placing = { ...draft, isPlacingSiteplan: true };
    expect(previewMapConfig(saved, { ...placing, draftCorners: points.slice(0, 3) })).toBe(saved);
    expect(previewMapConfig(saved, { ...placing, siteplanUrl: 'http://example.com/plan.png' })).toBe(saved);
    expect(previewMapConfig(saved, placing)).toEqual({
      ...saved,
      siteplan: { imageUrl: draft.siteplanUrl, corners: [[1, 2], [3, 2], [3, 0], [1, 0]], opacity: 0.4 },
    });
  });
});
