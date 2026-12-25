// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { describe, expect, it } from 'vitest';
import type { MapMarks } from '../utils/mapDock';
import type { LngLatPair } from './mapGl';
import { collectMarks, type Scene } from './mapMarks';

const NONE: MapMarks = {
  stages: [], places: [], friends: [], meets: [], zones: [], sos: [], self: null, chosen: null, selected: null, plan: null, venue: null,
};
/** A person `x` and `y` metres from the middle. One degree is 100 km here. */
const spot = (x: number, y = 0) => ({ longitude: x / 100_000, latitude: -y / 100_000 });
const friend = (id: string, x: number, y = 0, age: string | null = null) => ({ id, name: id, first: id, age, ...spot(x, y) });

function scene(metersPerPx: number, marks: Partial<MapMarks>, groups: Scene['groups'] = null): Scene {
  const px = 100_000 / metersPerPx;
  return {
    marks: { ...NONE, ...marks }, theme: 'stage', textScale: 1, exact: false, quiet: true, size: { w: 390, h: 844 }, metersPerPx, groups,
    project: ([lng, lat]: LngLatPair) => ({ x: 195 + lng * px, y: 422 - lat * px }),
  };
}

/** How often the picture gets one more or one fewer mark of a kind in 60 updates with GPS noise of `noise` metres. */
function changes(metersPerPx: number, noise: number, marksAt: (shift: (n: number) => [number, number]) => Partial<MapMarks>): number {
  let seed = 11;
  const next = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * noise;
  let groups: Scene['groups'] = null;
  let was = '';
  let count = -1;
  for (let i = 0; i < 60; i++) {
    const shifts = new Map<number, [number, number]>();
    const shift = (n: number) => shifts.get(n) ?? shifts.set(n, [next(), next()]).get(n)!;
    const out = collectMarks(scene(metersPerPx, marksAt(shift), groups));
    groups = out.groups;
    const now = out.draws.map((d) => d.ids.join('+')).sort().join(' ');
    if (now !== was) count++;
    was = now;
  }
  return count;
}

describe('friends who stand near each other', () => {
  // 30 to 40 px apart at each zoom: right in the gap between joining and parting.
  it.each([1, 0.8, 0.6, 0.45, 0.4, 0.3])('do not join and part with 4 m of noise at %f m per px', (metersPerPx) => {
    for (const px of [28, 32, 36, 40]) {
      const marks = (shift: (n: number) => [number, number]) => {
        const [ax, ay] = shift(0);
        const [bx, by] = shift(1);
        return { friends: [friend('jo', ax, ay), friend('maya', px * metersPerPx + bx, by)] };
      };
      expect(changes(metersPerPx, 2, marks), `${px} px`).toBeLessThanOrEqual(1);
    }
  });

  it('part again when one walks away', () => {
    const together = collectMarks(scene(0.45, { friends: [friend('jo', 0), friend('maya', 5)] }));
    expect(together.draws.map((d) => d.ids)).toEqual([['peer:jo', 'peer:maya']]);
    const apart = collectMarks(scene(0.45, { friends: [friend('jo', 0), friend('maya', 25)] }, together.groups));
    expect(apart.draws).toHaveLength(2);
  });
});

describe('a row of three to eight', () => {
  let seed = 5;
  const random = (reach: number) => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * reach;

  /** The farthest that the point of a row moves in one of 60 updates, when everybody stands still and GPS is 2 m off. */
  const farthest = (marksOf: (at: ReturnType<typeof spot>[]) => Partial<MapMarks>) => {
    let far = 0;
    for (let count = 3; count <= 8; count++) {
      for (let row = 0; row < 8; row++) {
        const home = Array.from({ length: count }, () => [random(10), random(10)] as const);
        let groups: Scene['groups'] = null;
        let was: { x: number; y: number } | null = null;
        for (let update = 0; update < 60; update++) {
          const out = collectMarks(scene(1, marksOf(home.map(([x, y]) => spot(x + random(2), y + random(2)))), groups));
          expect(out.draws).toHaveLength(1);
          groups = out.groups;
          const { x, y } = out.draws[0]!.item;
          if (was) far = Math.max(far, Math.hypot(x - was.x, y - was.y));
          was = { x, y };
        }
      }
    }
    return far;
  };

  // From one end of the noise to the other, on both axes.
  const NOISE = Math.hypot(4, 4) + 0.01;

  it('friends stays on the same friend while GPS is 2 m off', () => {
    expect(farthest((at) => ({ friends: at.map((p, i) => ({ ...friend(`p${i}`, 0), ...p })) }))).toBeLessThan(NOISE);
  });

  it('calls for help stays on the same caller while GPS is 2 m off', () => {
    expect(farthest((at) => ({ sos: at.map((p, i) => ({ id: `p${i}`, name: `p${i}`, ...p })) }))).toBeLessThan(NOISE);
  });

  it('moves to the friend in the middle when the one it stood on walks to the edge', () => {
    const crew = (jo: number) => ({ friends: [friend('ari', 0, 6), friend('jo', jo), friend('maya', 0, -6), friend('zoe', 8)] });
    const first = collectMarks(scene(1, crew(2)));
    expect(first.draws[0]!.item.x).toBe(197);
    const after = collectMarks(scene(1, crew(-24), first.groups));
    expect(after.draws).toHaveLength(1);
    expect(after.draws[0]!.item.x).toBe(195);
  });
});

describe('people who call for help from one spot', () => {
  const call = (id: string, name: string, x: number, y = 0) => ({ id, name, ...spot(x, y) });
  const plate = (marks: Partial<MapMarks>) => collectMarks(scene(1, marks)).draws[0]!;

  it('stay on one disc, or on two, with 3 px of noise', () => {
    for (const px of [42, 44, 46]) {
      const marks = (shift: (n: number) => [number, number]) => {
        const [ax, ay] = shift(0);
        const [bx, by] = shift(1);
        return { sos: [call('u1', 'Maya', ax, ay), call('u2', 'Ari', px + bx, by)] };
      };
      expect(changes(1, 3, marks), `${px} px`).toBeLessThanOrEqual(1);
    }
  });

  it('two friends who stood together get two discs when they are too far apart for one', () => {
    const two = [spot(0), spot(46)];
    const sos = [{ id: 'u1', name: 'Maya', ...two[0]! }, { id: 'u2', name: 'Ari', ...two[1]! }];
    const wereFriends = new Map([['u1', 'u2'], ['u2', 'u2']]);
    expect(collectMarks(scene(1, { sos }, wereFriends)).draws).toHaveLength(2);
  });

  it('the plate names the newest call first, as the dock does, and the open call before it', () => {
    // Newest first, as `buildMapDock` sends them.
    const sos = [call('u1', 'Maya Cruz', 0), call('u2', 'Ari Stone', 3), call('u3', 'Jo Park', 5)];
    const words = (d: ReturnType<typeof plate>) => d.forms[0]![0]!.parts[0]![0];
    const closed = plate({ sos });
    expect(words(closed)).toBe('Maya Cruz, Ari Stone +1');
    const open = plate({ sos, selected: 'sos:u3' });
    expect(words(open)).toBe('Jo Park, Maya Cruz +1');
    // The disc itself stays the same one, and a screen reader hears everybody.
    expect([open.item.id, closed.item.id]).toEqual(['sos:u2', 'sos:u2']);
    expect(closed.aria).toBe('SOS from Ari Stone, Jo Park and Maya Cruz');
  });

  it('a right-to-left name cannot pull the count to its other side', () => {
    const sos = [call('u1', 'Maya', 0), call('u2', 'محمد', 3), call('u3', 'Jo', 5)];
    expect(plate({ sos }).forms[0]![0]!.parts[0]![0]).toBe('Maya, \u2068محمد\u2069 +1');
  });
});

it('the age of a silent friend is a part of its own, with the space outside it', () => {
  const [draw] = collectMarks(scene(1, { friends: [friend('محمد', 0, 0, '12 min')] })).draws;
  expect(draw!.forms[0]![0]!.parts).toEqual([['محمد'], [' '], ['12 min', 'fm-age']]);
});
