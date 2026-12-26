import { describe, it, expect } from 'vitest';
import {
  setEngagementLabel,
  parseLatLng,
  farMapPoints,
  swapPointLabel,
  mapSaveBlocker,
  mapFormFrom,
  mapDetailAfterSave,
  mapFormRequest,
  rebaseMapForm,
  MAP_CONFLICT_COPY,
  type MapFestivalDetail,
} from './adminFestivalTools';
import { colors } from '../tokens/colors';
import { SITEPLAN_DEFAULT_OPACITY } from './mapSiteplan';

describe('mapFormFrom and mapFormRequest', () => {
  const newId = (index: number) => `new-${index}`;
  const pinned = { id: 'st1', name: 'Main', color: '#fff', latitude: 28.5, longitude: 0 };
  const festival: MapFestivalDetail = {
    id: 'f1',
    name: ' Fest ',
    location: ' Orlando ',
    timeZone: 'America/New_York',
    updatedAt: 'v1',
    latitude: 0,
    longitude: -81.3,
    mapConfig: { version: 1 },
    stages: [pinned],
  };

  it('fills the editor, a venue on the equator included', () => {
    expect(mapFormFrom(festival, newId)).toEqual({
      stages: [pinned],
      mapConfig: { version: 1 },
      venue: { latitude: 0, longitude: -81.3 },
      siteplanUrl: '',
      siteplanOpacity: SITEPLAN_DEFAULT_OPACITY,
    });
  });

  it('reads the site-plan fields from the map config', () => {
    const mapConfig: MapFestivalDetail['mapConfig'] = {
      version: 1,
      siteplan: {
        imageUrl: 'https://example.com/plan.png',
        corners: [[-81.4, 28.6], [-81.3, 28.6], [-81.3, 28.5], [-81.4, 28.5]],
        opacity: 0.3,
      },
    };
    expect(mapFormFrom({ ...festival, mapConfig }, newId)).toMatchObject({
      siteplanUrl: 'https://example.com/plan.png',
      siteplanOpacity: 0.3,
    });
  });

  it('fills an empty festival, and gives each stage without an id its own', () => {
    expect(mapFormFrom({ id: 'f1' }, newId)).toMatchObject({ stages: [], mapConfig: null, venue: null });
    const blank = { name: '', color: colors.stage.fallback, latitude: null, longitude: null };
    expect(mapFormFrom({ id: 'f1', stages: [{}, {}] }, newId).stages).toEqual([
      { id: 'new-0', ...blank },
      { id: 'new-1', ...blank },
    ]);
  });

  it('builds the save body from the festival and the edited map, and nothing else', () => {
    const form = { ...mapFormFrom(festival, newId), venueDirty: false };
    expect(mapFormRequest(festival, { ...form, stages: [{ ...pinned, name: ' Main ' }] })).toEqual({
      name: 'Fest',
      location: 'Orlando',
      timeZone: 'America/New_York',
      stages: [pinned],
      expectedUpdatedAt: 'v1',
      mapConfig: { version: 1 },
    });
    expect(mapFormRequest({ id: 'f1' }, { ...form, mapConfig: null })).toMatchObject({ location: '', timeZone: null, mapConfig: null });
  });

  it('sends the venue only when it changed, so a save keeps the server geocode', () => {
    const form = mapFormFrom(festival, newId);
    expect(mapFormRequest(festival, { ...form, venueDirty: true })).toMatchObject({ latitude: 0, longitude: -81.3 });
    for (const same of [{ ...form, venueDirty: false }, { ...form, venue: null, venueDirty: true }]) {
      const body = mapFormRequest(festival, same);
      expect('latitude' in body).toBe(false);
      expect('longitude' in body).toBe(false);
    }
  });

  it('makes the saved map the base of the next save, so only a later save by a teammate comes in', () => {
    const form = { ...mapFormFrom(festival, newId), stages: [{ ...pinned, latitude: 5 }], venue: { latitude: 1, longitude: 2 }, venueDirty: true };
    const detail = mapDetailAfterSave(festival, mapFormRequest(festival, form), 'v2');
    expect(detail).toEqual({ ...festival, name: 'Fest', location: 'Orlando', stages: form.stages, latitude: 1, longitude: 2, updatedAt: 'v2' });
    const theirs = mapFormFrom({ ...detail, stages: [{ ...pinned, name: 'Main 2', latitude: 6 }] }, newId);
    expect(rebaseMapForm(mapFormFrom(detail, newId), form, theirs)).toEqual({
      form: { stages: theirs.stages, mapConfig: theirs.mapConfig, venue: theirs.venue },
      conflicts: [],
    });
  });
});

describe('rebaseMapForm', () => {
  const pin = (id: string, name: string, latitude: number | null) => ({ id, name, color: '#fff', latitude, longitude: latitude });
  const water = (id: string) => ({ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [0, 0] as [number, number] }, properties: { id, amenityType: 'water' as const, label: 'Water' } });
  const amenities = (...ids: string[]) => ({ type: 'FeatureCollection' as const, features: ids.map(water) });
  const base = { stages: [pin('a', 'Main', null), pin('b', 'Pod', 1)], mapConfig: { version: 1 as const, amenities: amenities('w1') }, venue: null };

  it('puts the map edits on the newer festival and keeps its stage names and list', () => {
    const mine = { ...base, stages: [pin('a', 'Main', 5), pin('b', 'Pod', 1)], mapConfig: { ...base.mapConfig, amenities: amenities('w1', 'w2') } };
    const theirs = { ...base, stages: [pin('a', 'Main 2', null), pin('b', 'Pod', 2), pin('c', 'New', null)], venue: { latitude: 9, longitude: 9 } };
    expect(rebaseMapForm(base, mine, theirs)).toEqual({
      form: { stages: [pin('a', 'Main 2', 5), pin('b', 'Pod', 2), pin('c', 'New', null)], mapConfig: mine.mapConfig, venue: theirs.venue },
      conflicts: [],
    });
    expect(rebaseMapForm({ ...base, mapConfig: null }, { ...base, mapConfig: null }, { ...base, mapConfig: null }).form.mapConfig).toBeNull();
  });

  it('sees no conflict when the server returned the same amenities with their keys in another order', () => {
    const reordered = (...ids: string[]) => ({
      features: ids.map((id) => ({ properties: { label: 'Water', amenityType: 'water' as const, id }, geometry: { coordinates: [0, 0] as [number, number], type: 'Point' as const }, type: 'Feature' as const })),
      type: 'FeatureCollection' as const,
    });
    const saved = { ...base, mapConfig: { amenities: reordered('w1'), version: 1 as const } };
    const mine = { ...base, stages: [pin('a', 'Main', 5), pin('b', 'Pod', 1)] };
    const theirs = { ...base, mapConfig: { amenities: reordered('w1', 'theirs'), version: 1 as const } };
    const { form, conflicts } = rebaseMapForm(saved, mine, theirs);
    expect(conflicts).toEqual([]);
    expect(form.mapConfig?.amenities).toEqual(amenities('w1', 'theirs'));
    expect(form.stages[0]).toMatchObject({ latitude: 5 });
  });

  it('keeps their first amenity when the editor added one and removed it again', () => {
    const empty = { ...base, mapConfig: { version: 1 as const } };
    const mine = { ...empty, stages: [pin('a', 'Main', 5), pin('b', 'Pod', 1)], mapConfig: { version: 1 as const, amenities: amenities() } };
    const theirs = { ...empty, mapConfig: { version: 1 as const, amenities: amenities('theirs') } };
    const { form, conflicts } = rebaseMapForm(empty, mine, theirs);
    expect(conflicts).toEqual([]);
    expect(form.mapConfig?.amenities).toEqual(amenities('theirs'));
    expect(form.stages[0]).toMatchObject({ latitude: 5 });
  });

  it('still asks when the editor removed the last amenity and they added one', () => {
    const mine = { ...base, mapConfig: { ...base.mapConfig, amenities: amenities() } };
    const theirs = { ...base, mapConfig: { ...base.mapConfig, amenities: amenities('w1', 'theirs') } };
    const { form, conflicts } = rebaseMapForm(base, mine, theirs);
    expect(conflicts).toEqual(['the amenities']);
    expect(form.mapConfig?.amenities).toEqual(amenities());
  });

  it('names each part both sides changed', () => {
    const mine = { ...base, stages: [pin('a', 'Main', 5), pin('b', 'Pod', 1)], mapConfig: { ...base.mapConfig, amenities: amenities('w1', 'w2') } };
    const theirs = { ...base, stages: [pin('a', 'Main', 6), pin('b', 'Pod', 1)], mapConfig: { ...base.mapConfig, amenities: amenities() } };
    const { form, conflicts } = rebaseMapForm(base, mine, theirs);
    expect(conflicts).toEqual(['the pin of Main', 'the amenities']);
    expect(form.stages[0]).toMatchObject({ latitude: 5 });
    expect(MAP_CONFLICT_COPY.message(conflicts)).toBe('They also changed the pin of Main, the amenities. If you keep your version, your next save replaces theirs.');
  });
});

describe('mapSaveBlocker', () => {
  const clean = { draftVertices: [], draftCorners: [], venueText: '', stageText: {} };
  const point = { latitude: 1, longitude: 1 };

  it('lets a map with nothing pending save, blank fields included', () => {
    expect(mapSaveBlocker(clean)).toBeNull();
    expect(mapSaveBlocker({ ...clean, venueText: '  ', stageText: { st1: '', st2: ' ' } })).toBeNull();
  });

  it('blocks an unfinished zone', () => {
    expect(mapSaveBlocker({ ...clean, draftVertices: [point] })).toBe('Finish or cancel the zone you are drawing, then save the map.');
  });

  it('blocks site-plan corners that were never applied, all four included', () => {
    const message = 'Place and apply all 4 site-plan corners, or cancel them, then save the map.';
    expect(mapSaveBlocker({ ...clean, draftCorners: [point] })).toBe(message);
    expect(mapSaveBlocker({ ...clean, draftCorners: [point, point, point, point] })).toBe(message);
  });

  it('blocks venue or stage coordinates that were typed but never applied', () => {
    const message = 'You typed coordinates that are not on the map yet. Apply them or clear the field, then save the map.';
    expect(mapSaveBlocker({ ...clean, venueText: '28.5, -81.3' })).toBe(message);
    expect(mapSaveBlocker({ ...clean, stageText: { st1: '', st2: 'x' } })).toBe(message);
  });
});

describe('farMapPoints', () => {
  const venue = { latitude: 28.5383, longitude: -81.3792 };
  const stage = (id: string, latitude: number | null, longitude: number | null) => ({ id, name: id, color: '#fff', latitude, longitude });
  const lake = stage('lake', 28.539, -81.38);
  const wood = stage('wood', -81.378, 28.5375); // typed the wrong way round
  const zoneAt = (lng: number, lat: number): MapFestivalDetail['mapConfig'] => ({
    version: 1,
    zones: {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[lng, lat], [lng + 0.01, lat], [lng, lat + 0.01], [lng, lat]]] }, properties: { id: 'z1', label: 'Camping' } },
      ],
    },
  });

  it('says nothing while every point is near the venue, or there is nothing to compare with', () => {
    expect(farMapPoints({ venue, stages: [lake, stage('later', null, null)], mapConfig: null })).toEqual({ venue: null, byId: {}, draft: null });
    expect(farMapPoints({ venue: null, stages: [wood], mapConfig: null })).toEqual({ venue: null, byId: {}, draft: null });
    expect(farMapPoints({ venue, stages: [], mapConfig: null })).toEqual({ venue: null, byId: {}, draft: null });
  });

  it('offers the swapped pair for a stage in Antarctica, and leaves the points as they are', () => {
    const { venue: atVenue, byId } = farMapPoints({ venue, stages: [lake, wood], mapConfig: null });
    expect(atVenue).toBeNull();
    expect(Object.keys(byId)).toEqual(['wood']);
    expect(byId.wood!.swap).toEqual({ latitude: 28.5375, longitude: -81.378 });
    expect(byId.wood!.text).toMatch(/^This point is \d+ (km|mi) from the venue\. Latitude and longitude look swapped\.$/);
    expect(swapPointLabel(byId.wood!.swap!)).toBe('Swap to 28.53750, -81.37800');
    expect(wood.latitude).toBe(-81.378);
  });

  it('has no swap to offer when the other way round is just as far', () => {
    expect(farMapPoints({ venue, stages: [stage('paris', 48.85, 2.35)], mapConfig: null }).byId.paris).toEqual({
      text: expect.stringMatching(/from the venue\. Move it, or check its coordinates\.$/),
      swap: null,
    });
  });

  it('names the venue when the venue is the swapped one', () => {
    const swapped = { latitude: venue.longitude, longitude: venue.latitude };
    const far = farMapPoints({ venue: swapped, stages: [lake, stage('hill', 28.541, -81.377)], mapConfig: null });
    expect(far.venue).toEqual({ text: expect.stringContaining('from every other point. Latitude and longitude look swapped.'), swap: venue });
  });

  it('compares with the other points when there is no venue', () => {
    const far = farMapPoints({ venue: null, stages: [lake, stage('hill', 28.541, -81.377), wood], mapConfig: null });
    expect(Object.keys(far.byId)).toEqual(['wood']);
    expect(far.byId.wood!.text).toContain('from every other point');
  });

  it('checks amenities, zones and the points being drawn', () => {
    const water = { type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [28.5375, -81.378] as [number, number] }, properties: { id: 'a1', amenityType: 'water' as const, label: 'Water' } };
    const mapConfig = { ...zoneAt(2.35, 48.85)!, amenities: { type: 'FeatureCollection' as const, features: [water] } };
    const far = farMapPoints({ venue, stages: [], mapConfig }, [venue, { latitude: -81.378, longitude: 28.5375 }]);
    expect(far.byId.a1!.swap).toEqual({ latitude: 28.5375, longitude: -81.378 });
    expect(far.byId.z1).toEqual({ text: expect.stringMatching(/^This zone is \d+ (km|mi) from the venue\. Move or remove it\.$/), swap: null });
    expect(far.draft).toMatchObject({ index: 1, swap: { latitude: 28.5375, longitude: -81.378 } });
    expect(farMapPoints({ venue, stages: [], mapConfig: zoneAt(-81.38, 28.54) ?? null }).byId).toEqual({});
  });
});

describe('setEngagementLabel', () => {
  it('formats counts', () => {
    expect(setEngagementLabel(undefined)).toBe('');
    expect(setEngagementLabel({ picks: 0, reminders: 0 })).toBe('No picks or reminders yet');
    expect(setEngagementLabel({ picks: 3, reminders: 1 })).toBe('Picked by 3 · 1 reminder');
    expect(setEngagementLabel({ picks: 214, reminders: 61 })).toBe('Picked by 214 · 61 reminders');
  });
});

describe('parseLatLng', () => {
  it('parses valid and rejects invalid text', () => {
    expect(parseLatLng('28.53834, -81.37923')).toEqual({ latitude: 28.53834, longitude: -81.37923 });
    expect(parseLatLng('28.5 -81.3')).toEqual({ latitude: 28.5, longitude: -81.3 });
    expect(parseLatLng('+28.5,-81.3')).toEqual({ latitude: 28.5, longitude: -81.3 });
    expect(parseLatLng('91, 0')).toBeNull();
    expect(parseLatLng('abc')).toBeNull();
    expect(parseLatLng('')).toBeNull();
  });
});
