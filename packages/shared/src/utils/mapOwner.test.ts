import { describe, expect, it } from 'vitest';
import type { MapDockModel } from './mapDock';
import { locateFits, mapHome } from './mapOwner';

const at = (latitude: number) => ({ latitude, longitude: -81.4 });
const model = (home: Partial<MapDockModel['home']>, sos: object[] = [], friends: object[] = []) =>
  ({ home: { bounds: null, center: null, ...home }, marks: { sos, friends } }) as unknown as MapDockModel;

describe('mapHome', () => {
  it('opens on the festival when its place is known, whoever shares', () => {
    const home = { bounds: null, center: at(28.5) };
    expect(mapHome(model(home, [at(1)], [at(2)]))).toEqual(home);
  });

  it('opens where the crew is when the festival has no place, on an SOS first', () => {
    expect(mapHome(model({}, [at(1)], [at(2)]))?.center).toEqual(at(1));
    expect(mapHome(model({}, [], [at(2), at(3)]))?.center).toEqual(at(2));
  });

  it('is null when nothing says where', () => {
    expect(mapHome(model({}))).toBeNull();
  });
});

describe('locateFits', () => {
  it('shows the button at rest as long as it does not touch the header', () => {
    expect([47, 48].map((free) => locateFits(free, 48, false))).toEqual([false, true]);
    expect(locateFits(90, 96, false)).toBe(false);
  });
  it('keeps it off an open mark, at the normal size and with text at 200 %', () => {
    // The mark takes 32 on each side of the middle of the free part.
    for (const button of [48, 96]) {
      const least = 2 * button + 64;
      expect([least - 1, least].map((free) => locateFits(free, button, true))).toEqual([false, true]);
      expect(least / 2 - 32).toBeGreaterThanOrEqual(button);
    }
  });
});
