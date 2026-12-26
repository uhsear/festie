// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeMap, SCREEN, fakeGl, stubBrowser, type FakeAnimation } from '../test-fixtures/fakeGl';
import type { FriendMark, MapMarks } from '../utils/mapDock';
import type { Box } from '../utils/mapLayout';
import { mountMap, type FestivalMapPage, type MapPageOptions } from './mapPage';

const LAT = 28.53;
const LNG = -81.4;
const at = (north: number, east: number) => ({ latitude: LAT + north / 1000, longitude: LNG + east / 1000 });

const friend = (id: string, name: string, north: number, east: number, age: string | null = null): FriendMark => ({
  id, name, first: name.split(' ')[0]!, age, ...at(north, east),
});
const MAYA = friend('u1', 'Maya Cruz', 1.5, -2.5);
const FINN = friend('u2', 'Finn Moore', -1.5, 2);
const MARKS: MapMarks = {
  stages: [
    { id: 'main', label: 'Main Stage', color: '#ff5533', now: { artist: 'Volt', until: '10:30' }, ...at(-3, -1) },
    { id: 'sub', label: 'Sub', color: null, next: { artist: 'Marlow', at: '11:00' }, ...at(3, 1.5) },
  ],
  places: [{ id: 'aid1', type: 'medical', label: 'First aid', typeName: 'First aid', ...at(0, -1) }],
  friends: [MAYA, FINN],
  meets: [{ id: 'm1', label: 'Totem', time: '11:00', ...at(0.2, 1) }],
  zones: [], sos: [], self: null, chosen: null, selected: null, plan: null, venue: null,
};
const COVERS: Box[] = [{ l: 0, t: 0, r: SCREEN.w, b: 100 }, { l: 0, t: 620, r: SCREEN.w, b: SCREEN.h }];

let calm: { matches: boolean };
let started: FakeAnimation[];
let root: HTMLElement;
let page: FestivalMapPage;
const on = { onPick: vi.fn(), onEmpty: vi.fn(), onAway: vi.fn(), onStreets: vi.fn(), onDrawn: vi.fn() };

const map = () => page.map as FakeMap;
function mount(change: Partial<MapPageOptions> = {}): void {
  page = mountMap({
    root, gl: fakeGl, theme: 'stage', textScale: 1, marks: MARKS, covers: COVERS, ...on,
    ground: { base: 'online', url: 'https://tiles.test/planet', face: 'SG', saved: false },
    home: { bounds: [[LNG - 0.004, LAT - 0.004], [LNG + 0.004, LAT + 0.004]], center: null },
    ...change,
  });
}
function open(change: Partial<MapPageOptions> = {}): void {
  mount(change);
  map().fire('style.load');
  vi.advanceTimersByTime(50);
  started.length = 0;
}
const names = () => [...root.querySelectorAll('.fm-hit')].map((e) => e.getAttribute('aria-label'));
const button = (name: string) => {
  const found = [...root.querySelectorAll<HTMLElement>('.fm-hit')].find((e) => e.getAttribute('aria-label') === name);
  if (!found) throw new Error(`No mark "${name}" in ${names().join(' | ')}`);
  return found;
};
const markerOf = (name: string) => [...map().markers].find((m) => m.element.contains(button(name)))!;
const beats = () => started.filter((a) => a.node.classList.contains('fm-beat'));
const glides = () => started.filter((a) => a.steps.some((s) => 'translate' in s));
const middle = (id: string) => {
  const { box } = page.placed().get(id)!;
  return { x: (box.l + box.r) / 2, y: (box.t + box.b) / 2 };
};
const tap = (point: { x: number; y: number }) => {
  const lngLat = map().unproject([point.x, point.y]);
  map().fire('click', { point, lngLat, originalEvent: new MouseEvent('click', { detail: 1 }) });
};
const tile = (x: number) => ({ sourceId: 'base', tile: { tileID: { canonical: { z: 14, x, y: 6834 } } } });
/** The tile of zoom 14 in the middle of the screen. */
const HERE = Math.floor(((LNG + 180) / 360) * 2 ** 14);

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  calm = { matches: false };
  started = stubBrowser(calm);
  root = document.createElement('div');
  Object.defineProperties(root, { clientWidth: { value: SCREEN.w }, clientHeight: { value: SCREEN.h } });
  document.body.append(root);
});
afterEach(() => {
  page.destroy();
  root.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('names', () => {
  it('each mark says what it is, and only once', () => {
    open({ marks: { ...MARKS, self: { ...at(0, 0), accuracy: 8 } } });
    expect(names().sort()).toEqual([
      'Finn Moore, live',
      'First aid',
      'Main Stage. Playing now: Volt, until 10:30',
      'Maya Cruz, live',
      'Meeting point: Totem, meet at 11:00',
      'Sub. Next: Marlow at 11:00',
    ]);
    expect(root.querySelector('[aria-label="Map marker"]')).toBeNull();
    expect(root.querySelector('.fm-self')!.getAttribute('aria-label')).toMatch(/^You are here, accurate to about/);
    for (const seen of root.querySelectorAll('.fm-name, .fm-art')) expect(seen.getAttribute('aria-hidden')).toBe('true');
  });

  it('what strangers typed is text, never markup', () => {
    const evil = '<img src=x onerror=alert(1)>';
    open({
      marks: {
        ...MARKS,
        stages: [{ ...MARKS.stages[0]!, label: evil, now: { artist: evil, until: evil } }],
        friends: [{ ...MAYA, name: evil, first: evil }],
        meets: [{ ...MARKS.meets[0]!, label: evil }],
        zones: [{ id: 'z', label: evil, color: '#ff0000', noGo: true, rings: [[[LNG, LAT], [LNG + 0.002, LAT], [LNG, LAT + 0.002]]] }],
        sos: [{ id: 'u9', name: evil, ...at(1, 1) }],
      },
    });
    expect(root.querySelector('img, script')).toBeNull();
    expect(root.textContent!.split(evil).length).toBeGreaterThan(5);
  });

  it('every row finds its own reading direction', () => {
    open({ marks: { ...MARKS, stages: [{ ...MARKS.stages[0]!, label: 'مسرح النجوم' }] } });
    const rows = [...root.querySelectorAll<HTMLElement>('.fm-name > *')];
    expect(rows.length).toBeGreaterThan(3);
    expect(rows.every((row) => row.dir === 'auto')).toBe(true);
  });

  it('a festival without spots shows its address, and an empty one stays quiet', () => {
    const empty = { ...MARKS, stages: [], places: [], friends: [], meets: [] };
    open({ marks: { ...empty, venue: { label: 'Fairgrounds', ...at(0, 0) } } });
    expect(names()).toEqual(['Fairgrounds, around here. Exact spots are not announced yet.']);
    page.set({ venue: null });
    expect(names()).toEqual([]);
    tap({ x: 195, y: 300 });
    expect(on.onEmpty).toHaveBeenCalledOnce();
  });
});

describe('people', () => {
  const walk = (north: number) => page.set({ friends: [{ ...MAYA, ...at(1.5 + north, -2.5) }, FINN] });
  const latOf = (name: string) => markerOf(name).at[1];

  it('move at most once a second', () => {
    open();
    vi.advanceTimersByTime(2000);
    walk(0.1);
    expect(latOf('Maya Cruz, live')).toBeCloseTo(at(1.6, 0).latitude, 6);
    const timers = vi.getTimerCount();
    walk(0.2);
    walk(0.3);
    expect(vi.getTimerCount()).toBe(timers + 1);
    expect(latOf('Maya Cruz, live')).toBeCloseTo(at(1.6, 0).latitude, 6);
    vi.advanceTimersByTime(1000);
    expect(latOf('Maya Cruz, live')).toBeCloseTo(at(1.8, 0).latitude, 6);
  });

  it('the same data does nothing', () => {
    open();
    const spy = vi.spyOn(map(), 'project');
    page.set({ friends: [{ ...MAYA }, { ...FINN }], stages: MARKS.stages.map((s) => ({ ...s })) });
    vi.advanceTimersByTime(3000);
    expect(spy).not.toHaveBeenCalled();
  });

  it('who stops sharing or is blocked goes at once, also right after an update and under a finger', () => {
    open();
    walk(0.1);
    page.set({ friends: [FINN] });
    expect(root.textContent).not.toContain('Maya');
    expect(root.innerHTML).not.toContain('Maya');
    map().fire('movestart', { originalEvent: new Event('touchmove') });
    page.set({ friends: [] });
    expect(root.innerHTML).not.toContain('Finn');
  });

  it('who goes while the phone has taken the graphics away is gone too', () => {
    open();
    map().fire('webglcontextlost');
    page.set({ friends: [FINN], zones: [] });
    expect(root.innerHTML).not.toContain('Maya');
    map().fire('style.load');
    expect(on.onDrawn).toHaveBeenCalledOnce();
  });

  it('a walk waits while a finger moves the map', () => {
    open();
    vi.advanceTimersByTime(2000);
    map().fire('movestart', { originalEvent: new Event('touchmove') });
    walk(0.1);
    vi.advanceTimersByTime(3000);
    expect(latOf('Maya Cruz, live')).toBeCloseTo(at(1.5, 0).latitude, 6);
    map().fire('moveend');
    expect(latOf('Maya Cruz, live')).toBeCloseTo(at(1.6, 0).latitude, 6);
  });

  it('a silent friend stays with an age, and comes back with the next fix', () => {
    open();
    page.set({ friends: [MAYA, { ...FINN, age: '12 min' }] });
    vi.advanceTimersByTime(1000);
    const old = button('Finn Moore, Seen 12 min ago').parentElement!;
    expect(old.querySelector('.fm-old')).not.toBeNull();
    expect(old.querySelector('.fm-name')!.textContent).toBe('Finn 12 min');
    page.set({ friends: [MAYA, FINN] });
    vi.advanceTimersByTime(1000);
    expect(button('Finn Moore, live').parentElement!.querySelector('.fm-old')).toBeNull();
  });

  it('glide to their new place, but jump with Reduce Motion and in low power mode', () => {
    open();
    const step = (north: number) => {
      started.length = 0;
      walk(north);
      vi.advanceTimersByTime(1000);
      return glides().length;
    };
    expect(step(0.4)).toBe(1);
    page.lowPower(true);
    expect(step(0)).toBe(0);
    page.lowPower(false);
    expect(step(0.4)).toBe(1);
    calm.matches = true;
    expect(step(0)).toBe(0);
  });

  it('you have a dot only while there is a position', () => {
    open();
    expect(root.querySelector('.fm-self')).toBeNull();
    page.set({ self: { ...at(0, 0), accuracy: 200 } });
    expect(root.querySelector<HTMLElement>('.fm-doubt')!.style.display).toBe('');
    page.set({ self: null });
    expect(root.querySelector('.fm-self')).toBeNull();
  });
});

it('zoomed in, a friend halfway between two stages keeps their place while GPS is 4 m off', () => {
  const stage = (id: string, east: number) => ({ id, label: id, color: null, ...at(0, east) });
  open({ marks: { ...MARKS, stages: [stage('West', -0.4), stage('East', 0.4)], places: [], meets: [], friends: [] } });
  page.show({ points: [at(0, 0)], maxZoom: 17 });
  const meter = 0.00001;
  const places = new Set<string>();
  let seed = 3;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 8 * meter;
  for (let i = 0; i < 100; i++) {
    page.set({ friends: [{ ...MAYA, latitude: LAT + noise(), longitude: LNG + noise() }] });
    vi.advanceTimersByTime(1000);
    places.add(page.placed().get('peer:u1')!.stand);
  }
  expect(places.size).toBe(1);
});

describe('SOS', () => {
  const call = { id: 'u1', name: 'Maya Cruz', ...at(1.5, -2.5) };

  it('replaces the friend at once and beats three times, and nothing starts it again', () => {
    open();
    page.set({ sos: [call] });
    expect(names()).toContain('SOS from Maya Cruz');
    expect(names()).not.toContain('Maya Cruz, live');
    expect(beats().map((b) => b.options.iterations)).toEqual([3]);
    page.set({ sos: [{ ...call, ...at(1.9, -2.5) }] });
    vi.advanceTimersByTime(1000);
    map().zoom -= 1;
    map().fire('zoom');
    map().fire('moveend');
    page.set({ selected: 'sos:u1' });
    expect(beats()).toHaveLength(1);
  });

  it('a second caller beats too, and a cleared call beats again when it comes back', () => {
    open();
    page.set({ sos: [call] });
    page.set({ sos: [call, { id: 'u2', name: 'Finn Moore', ...at(1.5, -2.5) }] });
    expect(names()).toContain('SOS from Finn Moore and Maya Cruz');
    expect(beats()).toHaveLength(2);
    page.set({ sos: [] });
    expect(names()).toContain('Maya Cruz, live');
    page.set({ sos: [call] });
    expect(beats()).toHaveLength(3);
  });

  it('two callers 44 px apart keep one disc while their positions shake', () => {
    open();
    const px = 360 / (512 * 2 ** map().zoom);
    const shake = (i: number) => Math.sin(i * 7) * 3 * px;
    const discs = new Set<number>();
    for (let i = 0; i < 60; i++) {
      const second = { id: 'u2', name: 'Finn Moore', latitude: call.latitude + shake(i + 1), longitude: call.longitude + 44 * px + shake(i) };
      page.set({ sos: [{ ...call, longitude: call.longitude - shake(i) }, second] });
      vi.advanceTimersByTime(1000);
      if (i > 5) discs.add(names().filter((name) => name?.startsWith('SOS')).length);
    }
    expect([...discs]).toEqual([1]);
  });

  it('stands still with Reduce Motion, and shows under a moving finger', () => {
    calm.matches = true;
    open();
    map().fire('movestart', { originalEvent: new Event('touchmove') });
    page.set({ sos: [call] });
    expect(names()).toContain('SOS from Maya Cruz');
    expect(started).toEqual([]);
  });

  it('a tap opens the call with everyone in it', () => {
    open({ marks: { ...MARKS, sos: [call, { id: 'u2', name: 'Finn Moore', ...at(1.5, -2.5) }] } });
    const id = [...page.placed().keys()].find((key) => key.startsWith('sos:'))!;
    tap(middle(id));
    expect(on.onPick).toHaveBeenCalledOnce();
    expect([...on.onPick.mock.calls[0]![0]].sort()).toEqual(['sos:u1', 'sos:u2']);
    expect(on.onPick.mock.calls[0]![1]).toBe('sos');
  });
});

describe('a tap', () => {
  it('opens the mark under it, and empty ground closes', () => {
    open();
    tap(middle('stage:main'));
    expect(on.onPick).toHaveBeenCalledWith(['stage:main'], 'stage');
    tap({ x: 380, y: 590 });
    expect(on.onEmpty).toHaveBeenCalledOnce();
  });

  it('on a zone is a tap on the ground', () => {
    const d = 0.003;
    const rings: [number, number][][] = [[[LNG - d, LAT - d], [LNG + d, LAT - d], [LNG + d, LAT + d], [LNG - d, LAT + d]]];
    const empty = { ...MARKS, stages: [], places: [], friends: [], meets: [] };
    open({ marks: { ...empty, zones: [{ id: 'z', label: 'VIP', color: '#ffaa00', noGo: false, rings }] } });
    expect(button('VIP').tagName).toBe('DIV');
    tap(middle('zone:z'));
    expect(on.onPick).not.toHaveBeenCalled();
    expect(on.onEmpty).toHaveBeenCalledOnce();
  });

  it('goes to the caller first while a new spot is set', () => {
    const onTap = vi.fn(() => true);
    open({ onTap });
    tap(middle('stage:main'));
    expect(onTap).toHaveBeenCalledWith({ latitude: expect.any(Number), longitude: expect.any(Number) });
    expect(on.onPick).not.toHaveBeenCalled();
  });

  it('from the keyboard opens the mark that has focus, once', () => {
    open();
    const event = new MouseEvent('click', { bubbles: true, detail: 0 });
    button('First aid').dispatchEvent(event);
    map().fire('click', { point: middle('stage:main'), originalEvent: event });
    expect(on.onPick.mock.calls).toEqual([[['place:aid1'], 'aid']]);
  });

  it('on friends in one place opens their card, and on a loose group zooms in', () => {
    open({ marks: { ...MARKS, friends: [MAYA, { ...FINN, ...at(1.5, -2.5) }] } });
    tap(middle('crew:u2'));
    expect(on.onPick).toHaveBeenCalledWith(['peer:u2', 'peer:u1'], 'face');
    map().eases.length = 0;
    page.set({ friends: [MAYA, { ...FINN, ...at(1.88, -2.5) }] });
    vi.advanceTimersByTime(1000);
    tap(middle('crew:u2'));
    expect(on.onPick).toHaveBeenCalledOnce();
    expect(map().eases).toHaveLength(1);
  });
});

describe('an open card', () => {
  it('takes the marks under it out of the way of the keyboard, and gives them back when it closes', () => {
    open();
    const stops = () => [...root.querySelectorAll<HTMLElement>('.fm-hit')].filter((e) => e.tabIndex === 0).length;
    expect(stops()).toBe(names().length);
    const main = 'Main Stage. Playing now: Volt, until 10:30';
    page.covers([{ l: 0, t: middle('stage:main').y - 30, r: SCREEN.w, b: SCREEN.h }]);
    expect(button(main).tabIndex).toBe(-1);
    expect(button('Sub. Next: Marlow at 11:00').tabIndex).toBe(0);
    // Whoever closes the card can still give the focus back to its mark.
    expect(page.focus('stage:main')).toBe(true);
    page.covers([{ l: 0, t: 0, r: SCREEN.w, b: SCREEN.h }]);
    expect(stops()).toBe(0);
    page.covers(COVERS);
    expect(stops()).toBe(names().length);
  });

  it('whose mark goes away leaves the focus on the map', () => {
    open();
    button('Sub. Next: Marlow at 11:00').focus();
    page.set({ stages: MARKS.stages.slice(0, 1), selected: 'stage:sub' });
    expect(names().join()).not.toContain('Sub');
    expect(document.activeElement).toBe(map().getCanvas());
    expect(page.focus('stage:sub')).toBe(false);
  });

  it('gives the focus back when it closes', () => {
    open();
    expect(page.focus('stage:main')).toBe(true);
    expect(document.activeElement).toBe(button('Main Stage. Playing now: Volt, until 10:30'));
  });

  it('keeps focus on a friend who joins a group or calls for help', () => {
    open();
    button('Maya Cruz, live').focus();
    page.set({ friends: [MAYA, { ...FINN, ...at(1.5, -2.5) }] });
    vi.advanceTimersByTime(1000);
    expect(document.activeElement!.getAttribute('aria-label')).toBe('2 friends here: Finn Moore, Maya Cruz');
    page.set({ sos: [{ id: 'u1', name: 'Maya Cruz', ...at(1.5, -2.5) }] });
    expect(document.activeElement!.getAttribute('aria-label')).toMatch(/Maya Cruz|Finn Moore/);
  });

  it('comes back to the same view, unless the person moved the map', () => {
    open();
    const view = () => [map().center.lng.toFixed(6), map().center.lat.toFixed(6), map().zoom.toFixed(3)].join();
    const before = view();
    page.keepView();
    page.show({ points: [at(3, 1.5)], target: at(3, 1.5) });
    expect(view()).not.toBe(before);
    page.back();
    expect(view()).toBe(before);
    page.keepView();
    page.show({ points: [at(3, 1.5)] });
    const there = view();
    map().fire('movestart', { originalEvent: new Event('touchmove') });
    map().fire('moveend');
    page.back();
    expect(view()).toBe(there);
  });
});

describe('a view under a dock that changes its height', () => {
  const SUB = { points: [at(3, 1.5)], target: at(3, 1.5) };
  const CALL = { points: [at(-2, -2)], maxZoom: 16 };
  /** The header, and a dock from this height down. */
  const dockAt = (top: number, header = 100): Box[] => [{ l: 0, t: 0, r: SCREEN.w, b: header }, { l: 0, t: top, r: SCREEN.w, b: SCREEN.h }];
  const eases = () => map().eases.length;
  const y = ({ latitude, longitude } = SUB.target) => map().project([longitude, latitude]).y;
  /** The order of the phone and of the web: the camera is asked first, and the dock tells its new height after that. */
  function choose(): void {
    open();
    page.credit(null);
    page.set({}, dockAt(130));
    page.credit({ x: 14, y: 214 });
    page.keepView();
    page.show(SUB);
  }
  const drag = () => {
    map().fire('movestart', { originalEvent: new Event('touchmove') });
    map().fire('moveend');
  };
  /** Another camera than that of the page: the zoom buttons and the guide. */
  const other = (zoom: number) => map().easeTo({ center: map().center, zoom, duration: 0 });

  it.each([20, 250, 400, 800])('ends in the middle between header and card when the dock is %i ms late', (late) => {
    choose();
    expect(eases(), 'it moves at once').toBe(1);
    expect(y()).toBeLessThan(130);
    vi.advanceTimersByTime(late);
    page.set({}, dockAt(500));
    expect(eases()).toBe(2);
    expect(Math.abs(y() - 300)).toBeLessThan(5);
  });

  it('aims anew in the middle of its own animation', () => {
    open();
    page.set({}, dockAt(130));
    const ease = vi.spyOn(map(), 'easeTo');
    page.show(SUB);
    map().center = { ...map().center, lat: LAT };
    map().fire('move', ease.mock.lastCall![1]);
    page.covers(dockAt(500));
    expect(Math.abs(y() - 300)).toBeLessThan(5);
  });

  it('takes the header first and the dock after it, and nothing after a second', () => {
    choose();
    page.covers(dockAt(130, 116));
    vi.advanceTimersByTime(300);
    page.covers(dockAt(500, 116));
    expect(Math.abs(y() - 308)).toBeLessThan(5);
    expect(eases()).toBe(3);
    // A button over the map is no new height.
    page.covers([...dockAt(500, 116), { l: 326, t: 400, r: 374, b: 448 }]);
    expect(eases()).toBe(3);
    vi.advanceTimersByTime(700);
    page.covers(dockAt(400, 116));
    expect(eases()).toBe(3);
  });

  it('jumps with Reduce Motion', () => {
    calm.matches = true;
    choose();
    page.covers(dockAt(500));
    expect(map().eases.map((ease) => ease.duration)).toEqual([0, 0]);
  });

  it('brings an SOS into view at once, and again after the banner made the map smaller', () => {
    for (const keep of [() => page.keepView(), () => {}]) {
      open();
      keep();
      drag();
      page.show(CALL);
      expect(eases()).toBe(1);
      map().resize();
      page.set({}, dockAt(400));
      expect(eases()).toBe(2);
      expect(Math.abs(y(CALL.points[0]) - 250)).toBeLessThan(5);
      page.destroy();
    }
  });

  it('keeps an SOS in view when the map gets another size before the camera came to rest', () => {
    open();
    map().listeners = map().listeners.filter(({ type }) => type !== 'moveend');
    page.show(CALL);
    map().resize();
    expect(Math.abs(y(CALL.points[0]) - 360)).toBeLessThan(5);
  });

  it.each([
    ['a drag', drag],
    ['the wheel', () => map().fire('wheel')],
    ['a zoom button', () => other(map().zoom + 1)],
    ['the guide', () => page.show(null)],
    ['a card that closed', () => page.back()],
    ['the list', () => page.credit(null)],
    ['the end of the map', () => page.destroy()],
  ])('leaves the map alone after %s', (_name, then) => {
    choose();
    then();
    const before = eases();
    page.covers(dockAt(500));
    page.set({}, dockAt(520));
    expect(eases()).toBe(before);
  });

  it('leaves the map alone after a second card closed on a map that the person moved', () => {
    open();
    page.keepView();
    drag();
    page.show(SUB);
    page.back();
    page.covers(dockAt(500));
    expect(eases()).toBe(1);
  });

  it('follows the last card or SOS, not the one before it', () => {
    choose();
    page.show(CALL);
    page.covers(dockAt(500));
    expect(Math.abs(y(CALL.points[0]) - 300)).toBeLessThan(5);
  });

  it('leaves the map to a group that a tap opens', () => {
    open({ marks: { ...MARKS, friends: [MAYA, { ...FINN, ...at(1.88, -2.5) }] } });
    page.goHome();
    tap(middle('crew:u2'));
    expect(eases()).toBe(2);
    page.covers(dockAt(500));
    expect(eases()).toBe(2);
  });

  it('opening and closing the list moves nothing', () => {
    open();
    page.credit(null);
    page.set({}, dockAt(130));
    page.credit({ x: 14, y: 214 });
    page.set({}, COVERS);
    expect(eases()).toBe(0);
  });

  it('shows the whole festival over the dock of a new meeting point', () => {
    open();
    const whole = map().center;
    page.set({}, dockAt(130));
    page.goHome();
    page.set({}, COVERS);
    expect(map().center.lat).toBeCloseTo(whole.lat, 6);
  });
});

describe('the view', () => {
  it('opens on the whole festival, and tells when it left it', () => {
    open();
    for (const [north, east] of [[-4, -4], [4, 4]] as const) {
      const p = map().project([LNG + east / 1000, LAT + north / 1000]);
      expect(p.x > 0 && p.x < SCREEN.w && p.y > 100 && p.y < 620, `${p.x} ${p.y}`).toBe(true);
    }
    expect(on.onAway).not.toHaveBeenCalled();
    page.show({ points: [at(3, 1.5)], maxZoom: 17 });
    expect(on.onAway).toHaveBeenLastCalledWith(true);
    page.goHome();
    expect(on.onAway).toHaveBeenLastCalledWith(false);
  });

  it('opens on the caller when that was asked for before the style was there', () => {
    mount();
    page.keepView();
    page.show({ points: [at(3, 1.5)], maxZoom: 16.8 });
    map().fire('style.load');
    vi.advanceTimersByTime(50);
    expect(map().zoom).toBeCloseTo(16.8);
    const { x, y } = map().project([LNG + 0.0015, LAT + 0.003]);
    expect([x > 100 && x < 290, y > 100 && y < 620]).toEqual([true, true]);
    expect(map().eases).toEqual([]);
    expect(on.onAway).toHaveBeenLastCalledWith(true);
    // The opening view is still known.
    page.goHome();
    expect(on.onAway).toHaveBeenLastCalledWith(false);
  });

  it('opens on the festival when an early view was taken back before the style was there', () => {
    for (const undo of [() => page.goHome(), () => page.back()]) {
      mount();
      page.show({ points: [at(3, 1.5)], maxZoom: 16.8 });
      undo();
      map().fire('style.load');
      vi.advanceTimersByTime(50);
      expect(map().zoom).toBeLessThan(16);
      expect(on.onAway).not.toHaveBeenCalled();
      page.destroy();
    }
  });

  it('jumps with Reduce Motion', () => {
    calm.matches = true;
    open();
    page.show({ points: [at(3, 1.5)] });
    expect(map().eases.at(-1)!.duration).toBe(0);
  });

  it('a festival with no known place does not throw', () => {
    open({ home: { bounds: null, center: null }, marks: { ...MARKS, stages: [], places: [], friends: [], meets: [] } });
    page.goHome();
    page.show('home');
    page.show(null);
    page.show({ points: [] });
    expect(on.onDrawn).toHaveBeenCalledOnce();
  });

  it('a new look keeps the view, the marks and the sources', () => {
    open();
    const sources = [...map().sources.keys()];
    const before = names();
    page.setLook('daylight', 1.4);
    expect(root.classList.contains('fm-day')).toBe(true);
    expect(map().eases).toEqual([]);
    expect([...map().sources.keys()]).toEqual(sources);
    expect(names().sort()).toEqual(before.sort());
    page.setLook('stage', 3);
    expect(root.style.getPropertyValue('--fs')).toBe('1.4');
  });

  it('editor and preview maps group nothing', () => {
    open({ exact: true, marks: { ...MARKS, friends: [MAYA, { ...FINN, ...at(1.5, -2.5) }] } });
    expect(names()).toEqual(expect.arrayContaining(['Maya Cruz, live', 'Finn Moore, live']));
  });
});

describe('streets', () => {
  const now = () => on.onStreets.mock.calls.map(([value]) => value);

  it('that never answer: our own picture is there, and the note comes after four seconds', () => {
    open();
    expect(on.onDrawn).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(3000);
    expect(now()).toEqual([]);
    vi.advanceTimersByTime(1000);
    expect(now()).toEqual([false]);
  });

  it('that fail: the note comes at once, and signal asks for the whole source again', () => {
    open();
    map().fire('error', { sourceId: 'base', error: { message: 'Failed to fetch' } });
    expect(now()).toEqual([false]);
    window.dispatchEvent(new Event('online'));
    expect(map().setUrl).toHaveBeenCalledWith('https://tiles.test/planet');
    map().fire('data', tile(HERE));
    expect(now()).toEqual([false, true]);
  });

  it('of which some are missing: only those are asked for again', () => {
    open();
    map().zoom = 14.5;
    map().center = { lng: LNG, lat: LAT };
    const y = Math.floor(((1 - Math.asinh(Math.tan((LAT * Math.PI) / 180)) / Math.PI) / 2) * 2 ** 14);
    const lost = { z: 14, x: HERE, y };
    map().fire('data', tile(HERE + 40));
    map().fire('error', { sourceId: 'base', tile: { tileID: { canonical: lost } } });
    expect(now()).toEqual([true, false]);
    page.retry();
    expect(map().setUrl).not.toHaveBeenCalled();
    expect(map().refreshTiles).toHaveBeenCalledWith('base', [lost]);
    map().fire('data', { sourceId: 'base', tile: { tileID: { canonical: lost } } });
    expect(now()).toEqual([true, false, true]);
  });

  it('that are missing are asked for again when the map moves, but not more than every ten seconds', () => {
    open();
    map().fire('error', { sourceId: 'base' });
    map().fire('moveend');
    expect(map().setUrl).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10_001);
    map().fire('moveend');
    map().fire('moveend');
    expect(map().setUrl).toHaveBeenCalledOnce();
  });

  it('a site plan that failed is asked for again too', () => {
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const plan = { url: 'https://img.test/plan.png', opacity: 0.8, coordinates: [[LNG, LAT], [LNG + 0.001, LAT], [LNG + 0.001, LAT - 0.001], [LNG, LAT - 0.001]] as [number, number][] };
    open({ marks: { ...MARKS, plan } });
    const add = vi.spyOn(map(), 'addSource');
    page.retry();
    expect(add).not.toHaveBeenCalled();
    map().fire('error', { sourceId: 'festie-plan', error: { message: 'offline' } });
    page.retry();
    expect(add).toHaveBeenCalledWith('festie-plan', expect.objectContaining({ url: plan.url }));
    expect(quiet).toHaveBeenCalledOnce();
  });
});

describe('the street names', () => {
  type Room = { features: { properties: { room: string } }[] };
  const room = () => map().sources.get('festie-room')?.data as Room;
  const north = (px: number) => (px * 360) / (512 * 2 ** map().zoom);
  const withLetters = (marks: Partial<MapMarks>) => {
    open({ marks: { ...MARKS, ...marks } });
    map().fire('data', tile(HERE));
    map().fire('idle');
  };

  it('keep off the names of friends and the disc and plate of an SOS', () => {
    withLetters({ friends: [] });
    const alone = room().features.length;
    page.set({ friends: [MAYA] });
    vi.advanceTimersByTime(1000);
    expect(room().features).toHaveLength(alone + 1);
    page.set({ sos: [{ id: 'u1', name: 'Maya Cruz', ...at(1.5, -2.5) }] });
    expect(room().features).toHaveLength(alone + 2);
    // Who stops sharing leaves nothing behind.
    page.set({ sos: [], friends: [] });
    expect(room().features).toHaveLength(alone);
  });

  it('are not laid out again while a friend only shakes, and give way anew when they walk', () => {
    withLetters({ friends: [MAYA] });
    const first = room();
    for (let i = 0; i < 20; i++) {
      page.set({ friends: [{ ...MAYA, latitude: MAYA.latitude + north(4) * Math.sin(i * 7) }] });
      vi.advanceTimersByTime(1000);
    }
    expect(room()).toBe(first);
    page.set({ friends: [{ ...MAYA, latitude: MAYA.latitude - north(60) }] });
    vi.advanceTimersByTime(1000);
    expect(room()).not.toBe(first);
  });
});

describe('the map credit', () => {
  it('starts folded, also when streets come late, and stays open once a person opened it', () => {
    open();
    const credit = document.createElement('details');
    credit.className = 'maplibregl-ctrl-attrib maplibregl-compact maplibregl-compact-show';
    root.append(credit);
    map().fire('sourcedata');
    expect(credit.classList.contains('maplibregl-compact-show')).toBe(false);
    credit.classList.add('maplibregl-compact-show');
    map().fire('sourcedata');
    expect(credit.classList.contains('maplibregl-compact-show')).toBe(true);
    credit.remove();
  });

  it('opens its words over every button and note on its row, and under none', () => {
    open();
    const words = () => [root.style.getPropertyValue('--credit-up'), root.style.getPropertyValue('--credit-w')];
    // Alone on its row: just over the round button of 24.
    page.credit({ x: 14, y: SCREEN.h - 606 });
    expect(words()).toEqual(['30px', '300px']);
    // "Show festival" beside it, and a second note over that one.
    const note = { l: 52, t: 562, r: 200, b: 606 };
    page.covers([...COVERS, note]);
    expect(words()[0]).toBe('50px');
    page.covers([...COVERS, { l: 52, t: 510, r: 200, b: 554 }, note]);
    expect(words()[0]).toBe('102px');
    // What stands left of it, as the panel of a wide screen, is not in its way.
    page.covers([...COVERS, { l: 0, t: 200, r: 14, b: 606 }]);
    expect(words()[0]).toBe('30px');
  });

  it('puts its words left of the round button when the header leaves no room over the notes', () => {
    open();
    page.credit({ x: 14, y: SCREEN.h - 606 });
    const words = () => ['--credit-up', '--credit-w', '--credit-fs'].map((name) => root.style.getPropertyValue(name));
    const [locate, note] = [{ l: 192, t: 512, r: 288, b: 608 }, { l: 52, t: 420, r: 280, b: 500 }];
    const header = (b: number) => ({ l: 0, t: 0, r: SCREEN.w, b });
    page.covers([header(300), locate, note]);
    expect(words()).toEqual(['192px', '300px', 'var(--fs)']);
    page.covers([header(400), locate, note]);
    expect(words()).toEqual(['30px', '172px', '1']);
  });
});

describe('the end', () => {
  it('leaves nothing behind, and a new map can start', () => {
    const removed = vi.spyOn(window, 'removeEventListener');
    const [fontsOn, fontsOff] = [vi.spyOn(document.fonts, 'addEventListener'), vi.spyOn(document.fonts, 'removeEventListener')];
    open({ marks: { ...MARKS, self: { ...at(0, 0), accuracy: 200 }, sos: [{ id: 'u1', name: 'Maya', ...at(1, 1) }] } });
    const old = map();
    page.destroy();
    expect([root.childElementCount, root.className, root.style.length, old.markers.size, old.removed]).toEqual([0, '', 0, 0, true]);
    expect(removed).toHaveBeenCalledWith('online', page.retry);
    expect(fontsOn).toHaveBeenCalledExactlyOnceWith('loadingdone', expect.any(Function));
    expect(fontsOff.mock.calls).toEqual(fontsOn.mock.calls);
    expect(vi.getTimerCount()).toBe(0);
    open();
    expect(names()).toHaveLength(6);
  });

  it('makes every later call silent', () => {
    open();
    const spy = vi.spyOn(map(), 'project');
    page.set({ friends: [{ ...MAYA, ...at(0, 0) }, FINN] });
    page.set({ friends: [MAYA, FINN] });
    page.destroy();
    expect(vi.getTimerCount()).toBe(0);
    spy.mockClear();
    page.set({ friends: [] });
    page.live({ sos: [{ id: 'u1', name: 'Maya', ...at(1, 1) }] });
    page.covers([]);
    page.setLook('daylight', 2);
    page.show('home');
    page.goHome();
    page.keepView();
    page.back();
    page.retry();
    page.heading(90);
    page.credit({ x: 1, y: 2 });
    page.credit(null);
    page.destroy();
    vi.advanceTimersByTime(20_000);
    expect(spy).not.toHaveBeenCalled();
    expect(root.childElementCount).toBe(0);
    expect([root.className, root.getAttribute('style') ?? '']).toEqual(['', '']);
    expect(on.onStreets).not.toHaveBeenCalled();
  });

  it('before the first picture draws none', () => {
    mount();
    map().fire('style.load');
    page.destroy();
    vi.advanceTimersByTime(5000);
    expect(on.onDrawn).not.toHaveBeenCalled();
    expect(on.onStreets).not.toHaveBeenCalled();
  });
});
