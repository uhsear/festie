import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { pickFestivalCamera, type Coord, type MapPin } from '@festie/shared/utils';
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

describe('OfflineMap lone-stage flight', () => {
  const src = read('components/OfflineMap.tsx');
  const start = src.indexOf('// The page opens at docCenter');
  const block = ts.transpileModule(src.slice(start, src.indexOf('// Push the authoring mode into', start)), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const far = pin('far', 28.6, -81.5);
  const meeting: MapPin = { ...pin('m', 28.62, -81.52), kind: 'meeting-point' };

  // Runs OfflineMap's own block on a minimal hook host; the document centre stays latched.
  function openMap(docCenter: Coord | null) {
    const flights: [number, number][] = [];
    const ref = { current: undefined as unknown };
    let mounted = false;
    let last: unknown[] = [];
    const run = new Function(
      'useRef', 'useEffect', 'loneStageOffScreen', 'phase', 'docGen', 'camera', 'docCenter', 'stagePins', 'hasStages', 'flyTo',
      block,
    );
    const flyTo = (longitude: number, latitude: number) => flights.push([longitude, latitude]);
    return {
      flights,
      render: (stagePins: MapPin[], others: MapPin[] = [], docGen = 1) => {
        run(
          (initial: unknown) => {
            if (!mounted) ref.current = initial;
            mounted = true;
            return ref;
          },
          (fn: () => void, deps: unknown[]) => {
            if (deps.length !== last.length || deps.some((d, i) => d !== last[i])) fn();
            last = deps;
          },
          loneStageOffScreen,
          'map',
          docGen,
          pickFestivalCamera(festival, [...others, ...stagePins]),
          docCenter,
          stagePins,
          stagePins.length > 0,
          flyTo,
        );
      },
    };
  }
  const midpoint = pickFestivalCamera(festival, [meeting, far]).center;
  const venue = pickFestivalCamera(festival, []).center;

  it('stays put when a far meeting point or another stage goes away', () => {
    const crew = openMap(midpoint);
    crew.render([far], [meeting]);
    crew.render([far]);
    expect(crew.flights).toEqual([]);

    const editor = openMap(venue);
    editor.render([...STAGES, far]);
    editor.render([far]);
    expect(editor.flights).toEqual([]);
  });

  it('flies to a first stage and again when its coordinates change', () => {
    const map = openMap(venue);
    map.render([]);
    map.render([far]);
    map.render([{ ...far, label: 'Renamed' }]);
    expect(map.flights).toEqual([[-81.5, 28.6]]);
    map.render([{ ...far, latitude: 28.7 }]);
    expect(map.flights).toEqual([[-81.5, 28.6], [-81.5, 28.7]]);
  });

  it('flies again in a reloaded document, which opens at the old centre', () => {
    const map = openMap(midpoint);
    map.render([far], [meeting]);
    map.render([far]);
    map.render([far], [], 2);
    expect(map.flights).toEqual([[-81.5, 28.6]]);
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
