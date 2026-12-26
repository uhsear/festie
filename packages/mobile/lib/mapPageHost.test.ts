import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapPageOptions } from '@festie/shared/map/mapPage';
import { MAP_INK } from '@festie/shared/utils/mapStyle';
import { openMapPage } from './mapPageHost';
import { buildSetAuthoringScript, mapPageScript, type AuthoringMode, type MapPageStart } from './webviewBridge';

// The page side of the bridge on a stub of the shared page: this harness has no DOM. Scripts go in as the app sends
// them, and `posted` is what the app gets.

const mount = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock('@festie/shared/map/mapPage', () => ({ mountMap: mount.fn }));

const MAIN = { id: 'main', label: 'Main', color: null, latitude: 28.5, longitude: -81.4 };
const HERE = { latitude: 1, longitude: 2 };
const START: MapPageStart = {
  marks: { stages: [MAIN], places: [], friends: [], meets: [], zones: [], sos: [], self: null, chosen: null, selected: null, plan: null, venue: null },
  home: { bounds: null, center: HERE },
  covers: [],
  theme: 'stage',
  textScale: 1,
};

function setUp() {
  const posted: Record<string, unknown>[] = [];
  const canvas = { style: { cursor: '' } };
  const map = { zoom: 15, getZoom: () => map.zoom, getCanvas: () => canvas, setMaxZoom: vi.fn(), addControl: vi.fn() };
  const page = { map, set: vi.fn(), covers: vi.fn(), setLook: vi.fn(), show: vi.fn(), focus: vi.fn(() => true), retry: vi.fn() };
  const options: { now?: MapPageOptions } = {};
  mount.fn.mockReset().mockImplementation((o: MapPageOptions) => {
    options.now = o;
    return page;
  });
  const dots = new Set<object>();
  const library = {
    Map: vi.fn(),
    AttributionControl: vi.fn(),
    NavigationControl: class {},
    Marker: class {
      setLngLat = () => this;
      addTo = () => (dots.add(this), this);
      remove = () => dots.delete(this);
    },
  } as unknown as Parameters<ReturnType<typeof openMapPage>>[0];
  const win = {};
  const body = { style: { background: '' }, classList: { toggle: vi.fn() } };
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', { body, getElementById: () => ({}), createElement: () => ({ setAttribute: () => {} }) });
  const send = (script: string) => new Function('window', script)(win);
  const loaded = openMapPage((m) => posted.push(m as Record<string, unknown>), { ground: { base: 'online', url: 'u', saved: false }, exact: true });
  return {
    posted, page, map, dots, body, send, options, canvas,
    load: () => loaded(library),
    start: () => {
      loaded(library);
      send(mapPageScript('start', START));
    },
    arm: (mode: AuthoringMode) => {
      send(buildSetAuthoringScript(mode));
      send(`window.__festieSetPlacement(${mode !== 'off'});`);
    },
    of: (type: string) => posted.filter((m) => m.type === type),
  };
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('the start', () => {
  it('says ready at once, and mounts when it has both MapLibre and the first data, in either order', () => {
    const a = setUp();
    expect(a.posted).toEqual([{ type: 'ready' }]);
    a.load();
    expect(mount.fn).not.toHaveBeenCalled();
    a.send(mapPageScript('start', START));
    expect(mount.fn).toHaveBeenCalledTimes(1);
    expect(a.options.now).toMatchObject({ ...START, exact: true, ground: { url: 'u' } });

    const b = setUp();
    b.send(mapPageScript('start', START));
    expect(mount.fn).not.toHaveBeenCalled();
    b.load();
    expect(mount.fn).toHaveBeenCalledTimes(1);
  });

  it('keeps every call that comes before the map, in order', () => {
    const { page, send, load } = setUp();
    send(mapPageScript('start', START));
    send(mapPageScript('set', { selected: 'stage:main' }));
    send(mapPageScript('show', { points: [HERE] }, true));
    load();
    expect(page.set).toHaveBeenCalledWith({ selected: 'stage:main' }, undefined);
    expect(page.show).toHaveBeenCalledWith({ points: [HERE] }, true);
    expect(page.set.mock.invocationCallOrder[0]).toBeLessThan(page.show.mock.invocationCallOrder[0]!);
  });

  it('says that there is no map when it cannot start', () => {
    const a = setUp();
    mount.fn.mockImplementation(() => {
      throw new Error('no WebGL');
    });
    a.start();
    expect(a.of('error')).toEqual([{ type: 'error', reason: 'init-throw' }]);
  });

  it('keeps the map when one call fails', () => {
    const { page, send, start, of } = setUp();
    start();
    page.set.mockImplementationOnce(() => {
      throw new Error('bad data');
    });
    send(mapPageScript('set', { selected: 'stage:x' }));
    expect(of('error')).toEqual([{ type: 'error', reason: 'call' }]);
    send(mapPageScript('retry'));
    expect(page.retry).toHaveBeenCalled();
  });

  it('gives the ground behind the map the colour of the theme', () => {
    const { body, start, send } = setUp();
    start();
    expect(body.style.background).toBe(MAP_INK.stage.ground);
    send(mapPageScript('setLook', 'daylight', 1));
    expect(body.style.background).toBe(MAP_INK.daylight.ground);
  });
});

describe('taps', () => {
  it('reports what the page reports', () => {
    const { options, start, posted } = setUp();
    start();
    const o = options.now!;
    expect(o.onTap!(HERE)).toBe(false);
    o.onPick(['stage:main'], 'stage');
    o.onEmpty();
    o.onAway(true);
    o.onStreets(false);
    o.onDrawn();
    expect(posted.slice(1)).toEqual([
      { type: 'pick', ids: ['stage:main'], kind: 'stage' },
      { type: 'empty' },
      { type: 'away', away: true },
      { type: 'streets', on: false },
      { type: 'drawn' },
    ]);
  });

  it.each(['stage', 'amenity'] as const)('places one %s with one tap, and nothing with the next', (mode) => {
    const { options, start, arm, of } = setUp();
    start();
    arm(mode);
    expect(options.now!.onTap!(HERE)).toBe(true);
    expect(options.now!.onTap!(HERE)).toBe(true);
    expect(of('map-longpress')).toEqual([{ type: 'map-longpress', longitude: 2, latitude: 1 }]);
    options.now!.onPick(['stage:main'], 'stage');
    expect(of('pick')).toEqual([]);
  });

  it.each(['zone', 'siteplan'] as const)('takes a tap for each corner of a %s', (mode) => {
    const { options, start, arm, of } = setUp();
    start();
    arm(mode);
    for (let i = 0; i < 4; i++) options.now!.onTap!(HERE);
    expect(of('map-longpress')).toHaveLength(4);
    arm('off');
    expect(options.now!.onTap!(HERE)).toBe(false);
    expect(of('map-longpress')).toHaveLength(4);
  });

  it('places a crew meeting point without the editor, and tells the app that placement is armed', () => {
    const { options, start, send, of, canvas } = setUp();
    start();
    send('window.__festieSetPlacement(true);');
    expect(of('placement')).toEqual([{ type: 'placement', on: true }]);
    expect(canvas.style.cursor).toBe('crosshair');
    expect(options.now!.onTap!(HERE)).toBe(true);
    expect(options.now!.onTap!(HERE)).toBe(false);
    expect(of('map-longpress')).toHaveLength(1);
    expect(canvas.style.cursor).toBe('');
  });

  it('places at a mark that a screen reader opens, where the mark is now', () => {
    const { options, start, arm, send, of } = setUp();
    start();
    send(mapPageScript('set', { stages: [{ ...MAIN, latitude: 28.6 }] }));
    arm('stage');
    options.now!.onPick(['stage:main'], 'stage');
    expect(of('map-longpress')).toEqual([{ type: 'map-longpress', longitude: -81.4, latitude: 28.6 }]);
    expect(of('pick')).toEqual([]);
  });
});

describe('the editor', () => {
  it('may zoom closer, and the end of a target does not pull a close view back out', () => {
    const { map, start, arm } = setUp();
    start();
    arm('stage');
    expect(map.setMaxZoom).toHaveBeenLastCalledWith(22);
    map.zoom = 21;
    arm('off');
    expect(map.setMaxZoom).toHaveBeenLastCalledWith(21);
    map.zoom = 15;
    arm('off');
    expect(map.setMaxZoom).toHaveBeenLastCalledWith(19);
  });

  it('shows the dots of today only, also when they came before the map', () => {
    const { dots, start, send } = setUp();
    send(`window.__festieSetDraftPoints(${JSON.stringify([HERE, HERE])});`);
    start();
    expect(dots.size).toBe(2);
    send(`window.__festieSetDraftPoints(${JSON.stringify([HERE])});`);
    expect(dots.size).toBe(1);
    send('window.__festieSetDraftPoints([]);');
    expect(dots.size).toBe(0);
  });
});
