import { describe, it, expect } from 'vitest';
import {
  setEngagementLabel,
  parseLatLng,
  mapSaveBlocker,
} from './adminFestivalTools';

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
