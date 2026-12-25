import { describe, expect, it } from 'vitest';
import type { MapDockModel } from './mapDock';
import { mapHome } from './mapOwner';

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
