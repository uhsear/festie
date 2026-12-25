// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { describe, expect, it } from 'vitest';
import narrow from '../test-fixtures/busyMap360.json';
import phone375 from '../test-fixtures/busyMap375.json';
import busy from '../test-fixtures/busyMap390.json';
import phone393 from '../test-fixtures/busyMap393.json';
import {
  FACE_JOIN,
  FACE_SPLIT,
  exactStand,
  faceStands,
  flagStands,
  groupUp,
  layout,
  markScale,
  nearStands,
  pick,
  plateStands,
  type Box,
  type Item,
  type Kind,
  type Placed,
  type View,
} from './mapLayout';

const box = (l: number, t: number, r: number, b: number): Box => ({ l, t, r, b });
const PLAIN = { mark: 1, text: 1 };

const stage = (id: string, x: number, y: number, w = 80): Item => ({
  id,
  kind: 'stage',
  x,
  y,
  rank: 4,
  stands: exactStand(40, 28),
  names: [{ w, h: 16 }, { w: Math.max(w, 110), h: 32 }],
});
const face = (id: string, x: number, y: number, people = 1): Item => ({
  id,
  kind: 'face',
  x,
  y,
  rank: 6,
  stands: people > 1 ? nearStands(40, 16) : faceStands(1, PLAIN),
  names: people > 1 ? [] : [{ w: 32, h: 16 }],
  sides: ['right', 'left', 'above', 'below'],
});

/** Eight stages as shares of the site, with the width of each name. */
const SITE: [x: number, y: number, name: number][] = [
  [0.5, 0.93, 70], [0.82, 0.6, 76], [0.2, 0.62, 92], [0.74, 0.34, 24],
  [0.86, 0.16, 52], [0.22, 0.36, 42], [0.28, 0.12, 80], [0.52, 0.5, 72],
];
const view = (w: number, h: number): View => ({ w, h, covers: [box(0, 0, w, 100), box(0, h - 230, w, h)] });
const site = (w: number, h: number, list = SITE): Item[] => {
  const wide = Math.min(w - 60, (h - 390) * 0.62);
  const x0 = (w - wide) / 2;
  return list.map(([x, y, name], i) => stage(`stage:${i}`, x0 + x * wide, 120 + y * (h - 390), name));
};

const crosses = (a: Box, b: Box) => a.l < b.r - 5 && a.r > b.l + 5 && a.t < b.b - 5 && a.b > b.t + 5;
const shared = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
const middle = (b: Box): [number, number] => [(b.l + b.r) / 2, (b.t + b.b) / 2];
const nearest = (x: number, y: number, list: readonly Item[]) =>
  list.reduce((a, b) => (Math.hypot(a.x - x, a.y - y) <= Math.hypot(b.x - x, b.y - y) ? a : b)).id;
const unnamed = (items: readonly Item[], out: ReadonlyMap<string, Placed>) =>
  items.filter((i) => i.kind === 'stage' && !out.get(i.id)!.name).map((i) => i.id);

/** Every face stands nearer to its own stage than to any other. */
function expectTruth(faces: readonly Item[], stages: readonly Item[], out: ReadonlyMap<string, Placed>) {
  for (const f of faces) expect(nearest(...middle(out.get(f.id)!.box), stages), f.id).toBe(nearest(f.x, f.y, stages));
}
function expectNamesClear(out: ReadonlyMap<string, Placed>, v: View) {
  const boxes = [...out].filter(([, p]) => p.show).flatMap(([id, p]) => [{ id, b: p.box }, ...(p.name ? [{ id, b: p.name }] : [])]);
  for (const [id, p] of out) {
    if (!p.name) continue;
    for (const o of boxes) if (o.id !== id) expect(crosses(p.name, o.b), `${id} over ${o.id}`).toBe(false);
    for (const c of v.covers) expect(crosses(p.name, c), `${id} under a cover`).toBe(false);
  }
}

const { items: busyItems, view: busyView } = busy as unknown as { items: Item[]; view: View };

describe('who stands where', () => {
  it('a face stands at its own stage, never at another one', () => {
    for (const [w, h] of [[320, 640], [390, 844], [430, 932]] as const) {
      for (const sites of [SITE, SITE.slice(0, 5)]) {
        const stages = site(w, h, sites);
        const faces = stages.flatMap((s, i) => [face(`peer:${i}`, s.x + 6, s.y + 4), face(`crew:${i}`, s.x - 12, s.y - 6, 3)]);
        expectTruth(faces, stages, layout([...stages, ...faces], view(w, h)));
      }
    }
  });

  it('every stage name shows on a site of 8 stages with friends at four of them', () => {
    for (const [w, h] of [[390, 844], [430, 932]] as const) {
      const stages = site(w, h);
      const faces = [0, 1, 2, 6].map((i) => face(`crew:${i}`, stages[i]!.x + 5, stages[i]!.y + 3, 3));
      expect(unnamed(stages, layout([...stages, ...faces], view(w, h))), String(w)).toEqual([]);
    }
  });

  it('friends stand around the names when both want the same ground (a real screen, 360 wide)', () => {
    const { items, view: small } = narrow as unknown as { items: Item[]; view: View };
    const out = layout(items, small);
    const silent = items.filter((i) => (i.kind === 'stage' || i.kind === 'meet') && !out.get(i.id)!.name);
    expect(silent.map((i) => i.id)).toEqual([]);
    expectTruth(items.filter((i) => i.kind === 'face'), items.filter((i) => i.kind === 'stage'), out);
    // The same picture again: nobody changes sides.
    const again = layout(items, small, out);
    for (const [id, p] of out) expect([again.get(id)!.stand, again.get(id)!.side], id).toEqual([p.stand, p.side]);
  });

  it.each([['375 x 812', phone375], ['393 x 852', phone393]])('every name shows on a real busy screen of %s, and friends keep off an SOS', (_, screen) => {
    const { items, view: v } = screen as unknown as { items: Item[]; view: View };
    const out = layout(items, v);
    expect(items.filter((i) => (i.kind === 'stage' || i.kind === 'meet') && !out.get(i.id)!.name).map((i) => i.id)).toEqual([]);
    const [faces, stages] = [items.filter((i) => i.kind === 'face'), items.filter((i) => i.kind === 'stage')];
    expect(faces.length).toBeGreaterThan(5);
    expectTruth(faces, stages, out);
    // A call right where the crowd is: names may give way, the disc may not.
    for (const { x, y } of stages) {
      const call: Item = { id: 'sos:a', kind: 'sos', x: x + 4, y: y + 4, rank: 0, stands: nearStands(23, 23), names: [{ w: 90, h: 22 }], must: true };
      const withCall = layout([...items, call], v);
      expectTruth([call], stages, withCall);
      for (const f of faces) expect(crosses(withCall.get(f.id)!.box, withCall.get('sos:a')!.box), f.id).toBe(false);
    }
  });

  it.each([['beside', [52, 0]], ['above', [0, -52]]] as const)('an SOS between two close stages, one %s the other, stands where the caller is', (_, [gapX, gapY]) => {
    const stages = [stage('stage:a', 180, 380), stage('stage:b', 180 + gapX, 380 + gapY)];
    for (let dx = -14; dx <= 14; dx += 4) {
      for (let dy = -14; dy <= 14; dy += 4) {
        const call: Item = { id: 'sos:a', kind: 'sos', x: 180 + dx, y: 380 + dy, rank: 0, stands: nearStands(23, 23), names: [{ w: 90, h: 22 }], must: true };
        const first = layout([...stages, call], view(390, 844));
        expectTruth([call], stages, first);
        // The caller walks over to the other stage: the disc does not stay behind.
        const there = { ...call, x: call.x + gapX * 0.73, y: call.y + gapY * 0.73 };
        const { l, r, t, b } = layout([...stages, there], view(390, 844), first, true).get('sos:a')!.box;
        const far = (s: Item) => Math.hypot(s.x - (l + r) / 2, s.y - (t + b) / 2);
        const own = stages.find((s) => s.id === nearest(there.x, there.y, stages))!;
        expect(far(own) - Math.min(...stages.map(far)), `${dx} ${dy}`).toBeLessThanOrEqual(8);
      }
    }
  });

  it('a crowd steps aside for a long stage name (boxes from a real screen)', () => {
    const named = (id: string, x: number, y: number, w: number, h = 16) => ({ ...stage(id, x, y, w), names: [{ w, h }] });
    const items: Item[] = [
      named('stage:forest', 251, 381, 77),
      named('stage:neon', 117, 391, 98, 31),
      named('stage:disco', 186, 334, 73),
      { id: 'you', kind: 'you', x: 156, y: 439, rank: 1, stands: exactStand(20, 20), names: [] },
      { ...face('crew:u2', 250, 374, 3), stands: nearStands(44, 16) },
      face('peer:u7', 105, 410),
      face('peer:u12', 130, 390),
    ];
    expect(layout(items, view(390, 844)).get('stage:neon')!.name).not.toBeNull();
  });

  it('names never cross a mark, a name or a cover', () => {
    const stages = site(390, 844);
    const faces = [0, 1, 2, 3].map((i) => face(`peer:${i}`, stages[i]!.x + 14, stages[i]!.y - 9));
    expectNamesClear(layout([...stages, ...faces], view(390, 844)), view(390, 844));
  });

  it('SOS and first aid always show, and people keep off them', () => {
    const stages = site(390, 844);
    const { x, y } = stages[1]!;
    const sos: Item = { id: 'sos:a', kind: 'sos', x, y, rank: 0, stands: nearStands(23, 23), names: [{ w: 90, h: 22 }], must: true };
    const aid: Item = { id: 'place:aid', kind: 'aid', x: x + 24, y: y - 30, rank: 8, stands: exactStand(24, 24), names: [] };
    const crowd = [0, 1, 2, 3].map((i) => face(`peer:${i}`, x + i * 9, y - 6 * i));
    const out = layout([...stages, sos, aid, ...crowd], view(390, 844));
    expect(out.get('sos:a')).toMatchObject({ show: true, name: expect.any(Object) });
    // Two long names on the smallest phone with stages all around: the call still says who.
    const walls = Array.from({ length: 40 }, (_, i) => stage(`stage:w${i}`, 20 + (i % 5) * 70, 110 + Math.floor(i / 5) * 32));
    const long: Item = { ...sos, x: 160, y: 220, names: [{ w: 168, h: 46 }] };
    const small = view(320, 568);
    const name = layout([...walls, long], small).get('sos:a')!.name!;
    expect(name.l >= 0 && name.r <= 320 && !small.covers.some((c) => crosses(name, c))).toBe(true);
    expect(out.get('place:aid')!.show).toBe(true);
    for (const c of crowd) expect(crosses(out.get(c.id)!.box, out.get('sos:a')!.box), c.id).toBe(false);
  });

  it('a friend whose point is on the screen is never cut off by its edge, also where a name wants that ground', () => {
    const phone = view(390, 844);
    for (const [people, x] of [[1, 6], [3, 4], [3, 14], [30, 20], [1, 384], [3, 386], [3, 372], [30, 380]] as const) {
      for (const [near, y] of [[50, 340], [40, 300], [350, 320]] as const) {
        const stages = [stage('stage:a', near, y, 98), stage('stage:b', near, y + 60, 98), stage('stage:c', 195, 500)];
        const row = { ...face('crew:a', x, y + 20, people), stands: faceStands(people, PLAIN) };
        const { box: b } = layout([...stages, row], phone).get('crew:a')!;
        expect(Math.max(-b.l, b.r - 390), `${people} at ${x}, stage at ${near}`).toBeLessThanOrEqual(4);
      }
    }
  });

  it('a crowd leaves first aid and the own dot in sight wherever the edge and the right stage allow it', () => {
    const covered = (a: Box, b: Box) => shared(a, b) / shared(b, b);
    const phone = view(320, 640);
    let seed = 9;
    let checked = 0;
    const random = (from: number, to: number) => from + ((seed = (seed * 16807) % 2147483647) / 2147483647) * (to - from);
    for (let n = 0; n < 40; n++) {
      const stages = site(320, 640, SITE.slice(0, 5));
      const { x, y } = stages[n % 5]!;
      const you: Item = { id: 'you', kind: 'you', x: x + random(-30, 30), y: y + random(-30, 30), rank: 1, stands: exactStand(20, 20), names: [] };
      const aid: Item = { id: 'place:aid', kind: 'aid', x: x + random(-40, 40), y: y + random(-40, 40), rank: 8, stands: exactStand(24, 24), names: [] };
      const crowd = [0, 1, 2, 3].map((i) => face(`crew:${i}`, x + random(-35, 35), y + random(-35, 35), 1 + (i % 3)));
      const out = layout([...stages, you, aid, ...crowd], phone);
      const marks = [out.get('you')!.box, out.get('place:aid')!.box];
      const clear = (b: Box) => marks.every((m) => covered(b, m) <= 0.3);
      for (const f of crowd) {
        const free = f.stands.some((s) => {
          const b = box(s.box.l + f.x, s.box.t + f.y, s.box.r + f.x, s.box.b + f.y);
          const allowed = b.l >= 0 && b.r <= 320 && phone.covers.every((c) => covered(c, b) === 0);
          return allowed && clear(b) && nearest(...middle(b), stages) === nearest(f.x, f.y, stages);
        });
        if (!free) continue;
        checked++;
        expect(clear(out.get(f.id)!.box), `${n} ${f.id}`).toBe(true);
      }
    }
    expect(checked).toBeGreaterThan(120);
  });

  it('three stages on one spot keep their names: a last look asks the friends to step aside', () => {
    const stages = [stage('stage:a', 174, 420, 50), stage('stage:b', 170, 364, 80), stage('stage:c', 161, 404, 50)];
    const rows = ([[177, 410, 3], [180, 401, 2]] as const).map(([x, y, n]) => ({ ...face(`crew:${x}`, x, y, n), stands: faceStands(n, PLAIN) }));
    expect(unnamed(stages, layout([...stages, ...rows], view(390, 844)))).toEqual([]);
  });

  it('a no-go name shows even when its zone is smaller than the word', () => {
    const zone: Item = {
      id: 'zone:n', kind: 'zone', x: 200, y: 300, rank: 2, stands: [], names: [{ w: 40, h: 16 }], room: box(188, 294, 212, 306), must: true,
    };
    const nameOf = (items: Item[]) => layout(items, view(390, 844)).get('zone:n')!.name;
    expect(nameOf([zone])).not.toBeNull();
    // A stage right on the zone: the name goes round it instead of away.
    expect(nameOf([zone, stage('stage:x', 200, 300)])).not.toBeNull();
    expect(nameOf([zone, stage('stage:x', 200, 324)])).not.toBeNull();
    expect(nameOf([{ ...zone, must: false }])).toBeNull();
  });
});

describe('a picture that stays calm', () => {
  it('60 noisy positions make nothing jump', () => {
    let seed = 7;
    const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 6;
    const stages = site(390, 844);
    const people = [0, 1, 2, 3, 6].map((i) => face(`peer:${i}`, stages[i]!.x + 12, stages[i]!.y + 6));
    let last = layout([...stages, ...people], view(390, 844));
    let jumps = 0;
    for (let n = 0; n < 60; n++) {
      const moved = people.map((f) => ({ ...f, x: f.x + noise(), y: f.y + noise() }));
      const next = layout([...stages, ...moved], view(390, 844), last, true);
      for (const [id, p] of next) {
        const q = last.get(id)!;
        if (p.stand !== q.stand || (q.side && p.side && p.side !== q.side)) jumps++;
      }
      last = next;
    }
    expect(jumps).toBe(0);
  });

  it('the busy screen: every stage name shows, and noise moves nothing', () => {
    let last = layout(busyItems, busyView);
    expect(unnamed(busyItems, last)).toEqual([]);
    let jumps = 0;
    for (let n = 0; n < 60; n++) {
      const moved = busyItems.map((i, j) =>
        i.kind === 'face' ? { ...i, x: i.x + Math.sin(n * 7 + j * 3) * 2, y: i.y + Math.cos(n * 5 + j) * 2 } : i,
      );
      const next = layout(moved, busyView, last, true);
      for (const [id, p] of next) {
        const q = last.get(id)!;
        if (p.stand !== q.stand || p.side !== q.side || p.form !== q.form) jumps++;
      }
      last = next;
    }
    expect(jumps).toBe(0);
  });

  it('a trip to another zoom and back costs no stage name', () => {
    for (let k = 0.4; k < 1.8; k += 0.1) {
      for (const dy of [-120, -60, 0, 60]) {
        const there = layout(busyItems.map((i) => ({ ...i, x: 195 + (i.x - 195) * k, y: 380 + (i.y - 380) * k + dy })), busyView);
        expect(unnamed(busyItems, layout(busyItems, busyView, there)), `${k.toFixed(1)} ${dy}`).toEqual([]);
      }
    }
  });

  it('in crowds on a small phone hardly anybody changes sides in 100 updates with 2 m of noise', () => {
    let seed = 21;
    const random = (from: number, to: number) => from + ((seed = (seed * 16807) % 2147483647) / 2147483647) * (to - from);
    const phone = view(360, 640);
    const stages = site(360, 640);
    const many: string[] = [];
    for (let crowd = 0; crowd < 40; crowd++) {
      const people: Item[] = [];
      while (people.length < 9) {
        const [x, y] = [random(4, 356), random(110, 420)];
        // Any nearer and they would be one row.
        if (people.some((p) => Math.hypot(p.x - x, p.y - y) < FACE_SPLIT)) continue;
        people.push(face(`peer:${people.length}`, x, y, 1 + (people.length % 3)));
      }
      let last = layout([...stages, ...people], phone);
      let changed = 0;
      for (let n = 0; n < 100; n++) {
        const moved = people.map((f) => ({ ...f, x: f.x + random(-2, 2), y: f.y + random(-2, 2) }));
        const next = layout([...stages, ...moved], phone, last, true);
        if ([...next].some(([id, q]) => q.stand !== last.get(id)!.stand || q.side !== last.get(id)!.side)) changed++;
        last = next;
      }
      if (changed > 1) many.push(`crowd ${crowd}: ${changed}`);
    }
    // Nine rows on so small a screen: now and then two of them want the same free spot.
    expect(many.length, many.join(', ')).toBeLessThanOrEqual(1);
  });

  it('somebody who comes far away moves nobody else, also when a better place is free by then', () => {
    const phone = view(390, 844);
    const far = face('peer:new', 60, 500);
    const call: Item = { id: 'sos:z', kind: 'sos', x: 200, y: 290, rank: 0, stands: exactStand(46, 46), names: [] };
    const items = [stage('stage:a', 200, 400), face('peer:a', 200, 330)];
    const before = layout([...items, call], phone);
    expect(before.get('peer:a')!.stand).not.toBe('n');
    const after = layout([...items, far], phone, before, true);
    expect(after.get('peer:a')!.stand).toBe(before.get('peer:a')!.stand);
  });

  it('a name that found no ground comes back when there is clear room, not when it just fits', () => {
    const phone = view(390, 844);
    const named = { ...face('peer:a', 100, 300), sides: ['right' as const] };
    const at = (x: number) => [stage('stage:a', 200, 480), named, { ...face('peer:b', x, 300), names: [] }];
    const crowded = layout(at(150), phone);
    expect(crowded.get('peer:a')!.name).toBeNull();
    // The name ends at 152. The face of the other one starts 16 px left of their point.
    const newcomer = face('peer:new', 60, 500);
    expect(layout([...at(172), newcomer], phone, crowded, true).get('peer:a')!.name).toBeNull();
    expect(layout([...at(190), newcomer], phone, crowded, true).get('peer:a')!.name).not.toBeNull();
  });

  it('nothing blinks while GPS is 2 m off: at the edge of the screen, round an SOS, over first aid', () => {
    const whole: View = { w: 390, h: 844, covers: [] };
    const button: View = { ...whole, covers: [box(310, 768, 374, 832)] };
    const aid: Item = { id: 'place:aid', kind: 'aid', x: 188, y: 264, rank: 8, stands: exactStand(24, 24), names: [] };
    const sos: Item = { id: 'sos:a', kind: 'sos', x: 215, y: 295, rank: 0, stands: nearStands(23, 23), names: [{ w: 120, h: 22 }] };
    const row = (id: string, x: number, y: number) => ({ ...face(id, x, y, 3), stands: faceStands(3, PLAIN) });
    const plain = (id: string, x: number, y: number, w: number) => ({ ...stage(id, x, y, w), names: [{ w, h: 16 }] });
    const screens: Record<string, Item[]> = {
      edge: [stage('stage:a', 195, 500), face('peer:a', 371, 844)],
      sos: [plain('stage:a', 162, 338, 64), plain('stage:b', 201, 297, 86), plain('stage:c', 244, 266, 71), sos, face('peer:a', 163, 256), row('crew:b', 259, 356)],
      aid: [plain('stage:a', 239, 266, 66), plain('stage:b', 164, 331, 50), plain('stage:c', 243, 287, 71), aid, row('crew:a', 223, 271), face('peer:b', 153, 285)],
    };
    for (const [name, items] of Object.entries(screens)) {
      let seed = 7;
      const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 4;
      const screen = name === 'edge' ? button : whole;
      let last = layout(items, screen);
      let changes = 0;
      for (let n = 0; n < 100; n++) {
        const moved = items.map((i) => (i.kind === 'face' || i.kind === 'sos' ? { ...i, x: i.x + noise(), y: i.y + noise() } : i));
        const newcomer = face('peer:new', 40 + n, 700);
        const next = layout(name === 'edge' && n % 2 ? [...moved, newcomer] : moved, screen, last, true);
        const place = (id: string, of: typeof next) => [of.get(id)!.stand, of.get(id)!.side].join();
        if (items.some(({ id }) => place(id, next) !== place(id, last))) changes++;
        for (const f of items.filter((i) => i.kind === 'face' && name === 'aid')) {
          expect(shared(next.get(f.id)!.box, next.get('place:aid')!.box), `${f.id} ${n}`).toBeLessThanOrEqual(0.3 * 24 * 24);
        }
        last = next;
      }
      expect(changes, name).toBeLessThanOrEqual(1);
    }
  });

  it('a friend whose point is under the header does not make the picture new at every update', () => {
    const header: View = { w: 390, h: 844, covers: [box(0, 0, 390, 56)] };
    const items = [stage('stage:a', 195, 400), face('peer:a', 200, 31)];
    const first = layout(items, header);
    const next = layout([items[0]!, { ...items[1]!, y: 27 }], header, first, true);
    expect(next.get('peer:a')!.from).toEqual([200, 31]);
  });

  it('a friend halfway between two stages keeps their place, and goes over when they walk there', () => {
    let seed = 7;
    const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 4;
    const phone = view(390, 844);
    for (const [gapX, gapY] of [[60, 0], [0, 70], [50, 40]] as const) {
      const stages = [stage('stage:a', 160, 330), stage('stage:b', 160 + gapX, 330 + gapY)];
      const between = face('peer:a', 160 + gapX / 2, 330 + gapY / 2);
      let last = layout([...stages, between], phone);
      let changes = 0;
      for (let n = 0; n < 120; n++) {
        const next = layout([...stages, { ...between, x: between.x + noise(), y: between.y + noise() }], phone, last, true);
        for (const [id, p] of next) if (p.stand !== last.get(id)!.stand || p.side !== last.get(id)!.side) changes++;
        last = next;
      }
      expect(changes, `${gapX} ${gapY}`).toBe(0);
      for (const own of stages) {
        const there = { ...between, x: own.x + 4, y: own.y + 4 };
        last = layout([...stages, there], phone, last, true);
        expectTruth([there], stages, last);
      }
    }
  });

  describe('a slow walk of small steps', () => {
    const DOCK: View = { w: 390, h: 844, covers: [box(0, 0, 390, 100), box(8, 620, 382, 844)] };
    /** The picture after each step of `dx`, `dy` from the start. */
    const walk = (items: Item[], who: string, [dx, dy]: [number, number], steps: number, v = DOCK) => {
      let last = layout(items, v);
      return Array.from({ length: steps }, (_, n) => {
        const now = items.map((i) => (i.id === who ? { ...i, x: i.x + dx * (n + 1), y: i.y + dy * (n + 1) } : i));
        last = layout(now, v, last, true);
        return last;
      });
    };
    it('never takes a face under the dock', () => {
      // Beside its point, because a stage is right above.
      const items = [stage('stage:a', 195, 545), face('peer:a', 195, 578)];
      const dock = DOCK.covers[1]!;
      expect(shared(layout(items, DOCK).get('peer:a')!.box, dock)).toBe(0);
      for (const out of walk(items, 'peer:a', [0, 2], 18)) expect(shared(out.get('peer:a')!.box, dock)).toBeLessThan(300);
    });

    it('never takes a face onto a mark', () => {
      const items = [stage('stage:a', 195, 380), face('peer:a', 195, 358)];
      expect(shared(layout(items, DOCK).get('peer:a')!.box, layout(items, DOCK).get('stage:a')!.box)).toBe(0);
      for (const out of walk(items, 'peer:a', [0, 2], 19)) expect(shared(out.get('peer:a')!.box, out.get('stage:a')!.box)).toBeLessThan(300);
    });

    it('never takes a face past the edge of the screen', () => {
      const items = [stage('stage:a', 195, 380), face('peer:a', 60, 300, 3)];
      for (const out of walk(items, 'peer:a', [-2, 0], 28)) expect(out.get('peer:a')!.box.l).toBeGreaterThanOrEqual(-4);
      // Somebody who comes in from outside, where it was allowed.
      const outside = [stage('stage:a', 195, 380), face('peer:a', -3, 300)];
      for (const out of walk(outside, 'peer:a', [2, 0], 10).slice(1)) expect(out.get('peer:a')!.box.l).toBeGreaterThanOrEqual(-4);
    });

    it('never takes a face over first aid or the own dot', () => {
      const aid: Item = { id: 'place:aid', kind: 'aid', x: 195, y: 330, rank: 8, stands: exactStand(24, 24), names: [] };
      const you: Item = { id: 'you', kind: 'you', x: 195, y: 330, rank: 1, stands: exactStand(20, 20), names: [] };
      for (const [mark, most] of [[aid, 173], [you, 120]] as const) {
        const items = [stage('stage:a', 60, 480), mark, face('peer:a', 195, 400)];
        for (const out of walk(items, 'peer:a', [0, -2], 34)) {
          expect(shared(out.get('peer:a')!.box, out.get(mark.id)!.box), mark.id).toBeLessThanOrEqual(most);
        }
      }
    });

    it('never takes a name under the dock', () => {
      const items = [stage('stage:a', 60, 300), { ...face('peer:a', 195, 585), sides: ['below' as const, 'right' as const, 'left' as const] }];
      const first = layout(items, DOCK).get('peer:a')!;
      expect(first.name).not.toBeNull();
      for (const out of walk(items, 'peer:a', [0, 2], 17)) {
        const { name } = out.get('peer:a')!;
        if (name) expect(DOCK.covers.some((c) => crosses(name, { ...c, t: c.t + 3 }))).toBe(false);
      }
    });
  });

  it('a long walk or a new friend lays out again, and the face still stands at the right stage', () => {
    const stages = site(390, 844);
    const walker = face('peer:a', stages[1]!.x + 6, stages[1]!.y + 4);
    const first = layout([...stages, walker], view(390, 844));
    const there = { ...walker, x: stages[6]!.x + 5, y: stages[6]!.y + 3 };
    const after = layout([...stages, there], view(390, 844), first, true);
    expect(after.get('peer:a')!.from).toEqual([there.x, there.y]);
    expectTruth([there], stages, after);
    const joined = layout([...stages, walker, face('peer:b', stages[2]!.x, stages[2]!.y)], view(390, 844), first, true);
    expect(joined.get('peer:b')!.show).toBe(true);
  });
});

describe('groups', () => {
  const pair = (d: number) => [{ id: 'a', x: 100, y: 100 }, { id: 'b', x: 100 + d, y: 100 }];

  it('form at one distance and part at a longer one', () => {
    expect(groupUp(pair(34), FACE_JOIN, FACE_SPLIT, null)).toHaveLength(2);
    const joined = new Map([['a', 'a'], ['b', 'a']]);
    expect(groupUp(pair(34), FACE_JOIN, FACE_SPLIT, joined)).toHaveLength(1);
    expect(groupUp(pair(41), FACE_JOIN, FACE_SPLIT, joined)).toHaveLength(2);
  });

  it('of two stand on the first one, whatever rounding does to their middle', () => {
    for (let i = 0; i < 200; i++) {
      const two = [{ id: 'a', x: 201.3 + Math.sin(i) / 3, y: 300.7 }, { id: 'b', x: 219.9, y: 310.1 + Math.cos(i) / 3 }];
      const [row] = groupUp(two, FACE_JOIN, FACE_SPLIT, null);
      expect([row!.x, row!.y]).toEqual([two[0]!.x, two[0]!.y]);
    }
  });

  it('stand on a real member and list all of 15 and of 30 friends', () => {
    for (const n of [15, 30]) {
      const crowd = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, x: 200 + (i % 4), y: 300 + (i % 3) }));
      const groups = groupUp(crowd, FACE_JOIN, FACE_SPLIT, null);
      expect(groups).toHaveLength(1);
      expect(groups[0]!.members).toHaveLength(n);
      expect(crowd.some((m) => m.x === groups[0]!.x && m.y === groups[0]!.y)).toBe(true);
    }
  });

  it('leave the open friend alone, and never mix two kinds', () => {
    const [a, b] = pair(5) as [{ id: string; x: number; y: number }, { id: string; x: number; y: number }];
    expect(groupUp([a, { ...b, alone: true }], 30, 40, null)).toHaveLength(2);
    expect(groupUp([{ ...a, key: 'water' }, { ...b, key: 'food' }], 30, 40, null)).toHaveLength(2);
    expect(groupUp([], 30, 40, null)).toEqual([]);
  });
});

describe('a tap', () => {
  const at = (b: Box): Placed => ({ show: true, stand: 'on', box: b, form: -1, side: null, name: null });

  it('takes the nearest mark, SOS wins a close call, empty ground gives nothing', () => {
    const placed = new Map([
      ['stage:a', at(box(100, 100, 140, 128))],
      ['peer:b', at(box(150, 100, 182, 132))],
      ['sos:c', at(box(100, 200, 146, 246))],
      ['peer:d', at(box(150, 200, 182, 232))],
    ]);
    const kinds = new Map<string, Kind>([['stage:a', 'stage'], ['peer:b', 'face'], ['sos:c', 'sos'], ['peer:d', 'face']]);
    expect(pick(120, 90, placed, kinds)).toBe('stage:a');
    expect(pick(160, 115, placed, kinds)).toBe('peer:b');
    expect(pick(149, 220, placed, kinds)).toBe('sos:c');
    expect(pick(300, 400, placed, kinds)).toBeNull();
  });

  it('takes a name for its mark, and never a hidden mark, the own dot or a zone', () => {
    const placed = new Map<string, Placed>([
      ['stage:a', { ...at(box(100, 100, 140, 128)), name: box(60, 131, 180, 147) }],
      ['place:h', { ...at(box(200, 300, 222, 322)), show: false }],
      ['you', at(box(300, 300, 320, 320))],
      ['zone:z', at(box(40, 400, 340, 500))],
    ]);
    const kinds = new Map<string, Kind>([['stage:a', 'stage'], ['place:h', 'quiet'], ['you', 'you'], ['zone:z', 'zone']]);
    expect(pick(65, 140, placed, kinds)).toBe('stage:a');
    expect(pick(211, 311, placed, kinds)).toBeNull();
    expect(pick(310, 310, placed, kinds)).toBeNull();
    expect(pick(200, 450, placed, kinds)).toBeNull();
  });

  it('reaches every shown mark of the busy screen at its own middle', () => {
    const out = layout(busyItems, busyView);
    const kinds = new Map(busyItems.map((i) => [i.id, i.kind]));
    for (const i of busyItems) {
      const p = out.get(i.id)!;
      if (p.show && i.kind !== 'you' && i.kind !== 'zone' && i.kind !== 'venue') {
        expect(pick(...middle(p.box), out, kinds), i.id).toBe(i.id);
      }
    }
  });
});

describe('festivals of every size', () => {
  it('an empty map and one stage', () => {
    expect(layout([], view(390, 844)).size).toBe(0);
    expect(layout([stage('stage:one', 195, 380)], view(390, 844)).get('stage:one')).toMatchObject({ show: true, form: 1 });
  });

  it('20 stages: every mark shows, no name crosses another, and a closer look names them all', () => {
    const stages = Array.from({ length: 20 }, (_, i) => stage(`stage:${i}`, 50 + (i % 4) * 95, 130 + Math.floor(i / 4) * 105, 60 + (i % 3) * 20));
    const out = layout(stages, view(390, 844));
    expect(stages.every((s) => out.get(s.id)!.show)).toBe(true);
    expectNamesClear(out, view(390, 844));
    const closer = layout(stages.map((s) => ({ ...s, x: s.x * 2 - 195, y: s.y * 2 - 380 })), view(390, 844));
    const onScreen = stages.filter((s) => s.x * 2 - 195 > 0 && s.x * 2 - 195 < 390 && s.y * 2 - 380 > 110 && s.y * 2 - 380 < 600);
    expect(onScreen.length).toBeGreaterThan(3);
    expect(unnamed(onScreen, closer)).toEqual([]);
  });

  it('two stages on one point: both marks show and both names can be read', () => {
    const out = layout([stage('stage:a', 195, 380), stage('stage:b', 195, 380)], view(390, 844));
    expect(unnamed([stage('stage:a', 0, 0), stage('stage:b', 0, 0)], out)).toEqual([]);
    expect(crosses(out.get('stage:a')!.name!, out.get('stage:b')!.name!)).toBe(false);
  });

  it('a meeting spot on a stage keeps its foot on the point, and both names show', () => {
    const meet: Item = { id: 'meet:m', kind: 'meet', x: 195, y: 380, rank: 3, stands: flagStands(1), names: [{ w: 60, h: 16 }] };
    const out = layout([stage('stage:a', 195, 380), meet], view(390, 844));
    const { box: b, name } = out.get('meet:m')!;
    expect(b.b - 3).toBe(380);
    expect(b.l).toBeLessThan(195);
    expect(b.r).toBeGreaterThan(195);
    expect(name).not.toBeNull();
    expect(out.get('stage:a')!.name).not.toBeNull();
  });

  it('everybody at one stage: 15 and 30 friends are one row beside it, and the stage keeps its name', () => {
    for (const n of [15, 30]) {
      const stages = site(390, 844);
      const { x, y } = stages[2]!;
      const crowd = Array.from({ length: n }, (_, i) => ({ id: `peer:${i}`, x: x + (i % 5) * 3, y: y + (i % 6) * 2 }));
      const rows = groupUp(crowd, FACE_JOIN, FACE_SPLIT, null).map((g): Item => ({ ...face(g.id, g.x, g.y, g.members.length), stands: faceStands(g.members.length, PLAIN) }));
      expect(rows).toHaveLength(1);
      const out = layout([...stages, ...rows], view(390, 844));
      expect(crosses(out.get(rows[0]!.id)!.box, out.get(stages[2]!.id)!.box)).toBe(false);
      expect(unnamed(stages, out)).toEqual([]);
      expectTruth(rows, stages, out);
    }
  });

  it('large text and 320 px: marks stay, names give way instead of crossing', () => {
    const stages = site(320, 568).map((s) => ({ ...s, names: s.names.map((n) => ({ w: n.w * 1.4, h: n.h * 1.4 })) }));
    const out = layout(stages, view(320, 568));
    expect(stages.every((s) => out.get(s.id)!.show)).toBe(true);
    expectNamesClear(out, view(320, 568));
  });

  it('100 places and 12 friends are laid out in one frame of work', () => {
    const places = Array.from({ length: 100 }, (_, i): Item => ({
      id: `place:${i}`, kind: 'quiet', x: 20 + ((i * 53) % 390), y: 120 + ((i * 97) % 560), rank: 8, stands: plateStands(11).slice(0, 1), names: [{ w: 60, h: 14 }],
    }));
    const items = [...site(430, 932), ...Array.from({ length: 12 }, (_, i) => face(`peer:${i}`, 60 + i * 26, 200 + i * 30)), ...places];
    layout(items, view(430, 932));
    const times = Array.from({ length: 15 }, () => {
      const start = performance.now();
      layout(items, view(430, 932));
      return performance.now() - start;
    });
    // The fastest run: other work on the machine only ever adds time.
    expect(Math.min(...times)).toBeLessThan(16);
  });
});

describe('sizes of the marks', () => {
  it('from far away marks shrink and only words grow with the system text', () => {
    expect(markScale(1, 1)).toEqual({ mark: 1, text: 1 });
    expect(markScale(1, 2)).toEqual({ mark: 1, text: 1.2 });
    expect(markScale(3, 2)).toEqual({ mark: 0.84, text: 1 });
  });

  it('a friend stands above the point first and never on it', () => {
    for (const people of [1, 2, 3, 30]) {
      const stands = faceStands(people, PLAIN);
      expect(stands[0]).toMatchObject({ id: 'n', cost: 0 });
      for (const s of stands) expect(s.box.l < 0 && s.box.r > 0 && s.box.t < 0 && s.box.b > 0, `${people} ${s.id}`).toBe(false);
    }
  });

  it('a place stands on its point first and may step aside, with room for its count', () => {
    const [on, east, west] = plateStands(12, 10);
    expect(on).toEqual({ id: 'on', cost: 0, box: box(-12, -12, 22, 12) });
    expect(east!.box.l).toBe(7);
    expect(west!.box.r).toBe(-7);
  });
});
