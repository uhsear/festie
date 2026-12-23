import { describe, it, expect } from 'vitest';
import {
  setEngagementLabel,
  parseLatLng,
  mapSaveBlocker,
  mapFormFrom,
  mapFormRequest,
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
