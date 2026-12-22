import { describe, expect, it } from 'vitest';
import { pickFestivalCamera, type MapPin } from '@festie/shared/utils';
import type { Festival } from '@festie/shared/types';
import { read } from '../__tests__/read-source';
import { loneStageOffScreen, mapCenterKey } from './mapCenterKey';

const festival = { id: 'f1', latitude: 28.5, longitude: -81.4 } as Festival;
const pin = (id: string, latitude: number, longitude: number): MapPin => ({ id, kind: 'stage', label: id, latitude, longitude });
const STAGES = [pin('a', 28.5, -81.4), pin('b', 28.51, -81.41)];

describe('mapCenterKey', () => {
  it('keeps the key when a pin outside the stage box moves the centre', () => {
    const before = pickFestivalCamera(festival, STAGES).center;
    const after = pickFestivalCamera(festival, [...STAGES, pin('far', 28.6, -81.5)]).center;
    expect(after).not.toEqual(before);
    expect(mapCenterKey(festival, after)).toBe(mapCenterKey(festival, before));
  });

  it('changes for a venue change, another festival and a first centre', () => {
    const center = { latitude: 28.5, longitude: -81.4 };
    const key = mapCenterKey(festival, center);
    expect(mapCenterKey({ ...festival, latitude: 28.6 }, center)).not.toBe(key);
    expect(mapCenterKey({ ...festival, longitude: -81.5 }, center)).not.toBe(key);
    expect(mapCenterKey({ ...festival, id: 'f2' }, center)).not.toBe(key);
    expect(mapCenterKey(festival, null)).not.toBe(key);
  });
});

describe('loneStageOffScreen', () => {
  const venue = pickFestivalCamera(festival, []).center;
  const show = (pins: MapPin[], fest = festival) => loneStageOffScreen(pickFestivalCamera(fest, pins), venue, pins.length > 0);

  it('points at a first stage far from the venue, not at one beside it', () => {
    expect(show([pin('far', 28.6, -81.5)])).toEqual({ latitude: 28.6, longitude: -81.5 });
    expect(show([pin('near', 28.501, -81.4)])).toBeNull();
  });

  it('leaves the view alone with no stage, with bounds to fit, or with a configured centre', () => {
    expect(show([])).toBeNull();
    expect(show([...STAGES, pin('far', 28.6, -81.5)])).toBeNull();
    const configured = { ...festival, mapConfig: { version: 1, center: [-81.4, 28.5] } } as Festival;
    expect(show([pin('far', 28.6, -81.5)], configured)).toBeNull();
  });
});

describe('OfflineMap document centre', () => {
  it('builds the document from the latched centre only', () => {
    const src = read('components/OfflineMap.tsx');
    const html = src.slice(src.indexOf('const html = useMemo('), src.indexOf('const extraHosts = useMemo('));
    expect(html).toMatch(/buildMapHtml\(\s*docCenter,/);
    expect(html).toContain('[docCenter, mapStyle,');
    expect(html).not.toMatch(/\bcenter,/);
    expect(src).toContain('useMemo(() => center, [docKey])');
  });
});
