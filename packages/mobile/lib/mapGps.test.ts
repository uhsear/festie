import { describe, expect, it } from 'vitest';
import { mapGpsWanted } from './mapGps';

describe('mapGpsWanted', () => {
  it('runs only for a focused map, foreground app and a requested fix', () => {
    expect(mapGpsWanted({ focused: true, appActive: true, wantsLocation: true })).toBe(true);
  });

  it('stays off with the map blurred', () => {
    expect(mapGpsWanted({ focused: false, appActive: true, wantsLocation: true })).toBe(false);
  });

  it('stays off with the app in the background', () => {
    expect(mapGpsWanted({ focused: true, appActive: false, wantsLocation: true })).toBe(false);
  });

  it('stays off until the user asks for a fix', () => {
    expect(mapGpsWanted({ focused: true, appActive: true, wantsLocation: false })).toBe(false);
  });
});
