// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * mapLayout.ts — where every mark, friend and name stands on the festival map. Pure arithmetic: no DOM, no map
 * library, no clock. All numbers are screen px.
 *
 * Order: marks on their exact points, then people beside their exact points, then names round all of them.
 * Import it by its own path (`@festie/shared/utils/mapLayout`). It is not in the barrel, so the start of the apps
 * never loads it.
 */

export interface Box {
  l: number;
  t: number;
  r: number;
  b: number;
}
export interface Size {
  w: number;
  h: number;
}
export type Kind = 'sos' | 'you' | 'stage' | 'meet' | 'aid' | 'place' | 'quiet' | 'face' | 'zone' | 'venue';
/** A place a mark can stand: its box round the exact point. Cost 0 is the best one. */
export interface Stand {
  id: string;
  box: Box;
  cost: number;
}
export type Side =
  | 'below' | 'above' | 'right' | 'left'
  | 'rightDown' | 'leftDown' | 'rightUp' | 'leftUp'
  | 'aboveL' | 'aboveR' | 'belowL' | 'belowR';

export interface Item {
  id: string;
  kind: Kind;
  x: number;
  y: number;
  /** Lower goes first when names want the same ground. */
  rank: number;
  /** At least one, the exact point first. Empty for zones only. */
  stands: Stand[];
  /** Name sizes, shortest form first. Empty for no name. */
  names: Size[];
  sides?: Side[];
  /** Zones only: the part of the zone on screen. Its name stays inside, except a no-go zone's, which must show. */
  room?: Box;
  must?: boolean;
}
export interface View extends Size {
  /** Header, dock, buttons and notes: nothing is placed under them. */
  covers: readonly Box[];
}
export interface Placed {
  show: boolean;
  /** The `id` of the stand it took. */
  stand: string;
  box: Box;
  /** Index into `names`, or -1 when no name shows. */
  form: number;
  side: string | null;
  name: Box | null;
  /** Its point when it was last laid out in full. */
  from?: [x: number, y: number];
}
export type Memory = ReadonlyMap<string, Placed> | null;

// ---------- what a zoom shows, in metres of ground per px. True at every latitude, which a zoom number is not.

/** Above this many metres per px the festival is far: marks are smaller. */
export const FAR_M_PER_PX = 2.2;
/** At or below this, the view is near: all other places show as quiet plates, with their names. */
export const NEAR_M_PER_PX = 0.62;

/** Size factors: `mark` for the zoom, `text` for the system text size. From far away only the words grow. */
export function markScale(metersPerPx: number, textScale: number): { mark: number; text: number } {
  const far = metersPerPx > FAR_M_PER_PX;
  return { mark: far ? 0.84 : 1, text: far ? 1 : Math.min(textScale, 1.2) };
}

/** Friends join in one row under 30 px and part again over 40. The gap stops flicker. Multiply by both scales. */
export const FACE_JOIN = 30;
export const FACE_SPLIT = 40;
/** GPS noise is in metres, so zoomed in 10 px are not enough: the gap is at least 10 m of ground. */
export const faceSplit = (metersPerPx: number) => Math.max(FACE_SPLIT, FACE_JOIN + 10 / metersPerPx);
export const PLACE_JOIN = 26;
export const SOS_JOIN = 44;
export const SOS_SPLIT = 52;

const around = (x: number, y: number, s: Size): Box => ({
  l: x - s.w / 2,
  r: x + s.w / 2,
  t: y - s.h / 2,
  b: y + s.h / 2,
});

/**
 * Stands of something that never covers its point: above it with a tip, or right beside it with a short line.
 * Never farther, because a far face stands at a wrong stage. `w` and `r` are half its width and height.
 */
export function nearStands(w: number, r: number, gap = 9): Stand[] {
  const at = (id: string, x: number, y: number, cost: number): Stand => ({ id, cost, box: around(x, y, { w: 2 * w, h: 2 * r }) });
  const q = gap * 0.8;
  return [
    at('n', 0, -r - gap, 0),
    at('e', w + gap, 0, 40),
    at('w', -w - gap, 0, 40),
    at('s', 0, r + gap, 60),
    at('ne', w + q, -r - q, 50),
    at('nw', -w - q, -r - q, 50),
    at('se', w + q, r + q, 70),
    at('sw', -w - q, r + q, 70),
  ];
}

/** Stands of a row of faces: up to 3 faces, or 2 faces and a count. */
export function faceStands(people: number, scale: { mark: number; text: number }): Stand[] {
  const k = scale.mark;
  const face = 32 * scale.text * k;
  const width = face + (Math.min(people, 3) - 1) * (face - 8 * k);
  return nearStands(width / 2 + (people > 3 ? 4 * k : 0), face / 2, 9 * k);
}

/** Stands of a place plate, `half` its half size. `extra` is the room for a count. It may step aside a little. */
export function plateStands(half: number, extra = 0): Stand[] {
  const d = half + 7;
  const at = (id: string, x: number, y: number, cost: number): Stand => ({
    id,
    cost,
    box: { l: x - half, t: y - half, r: x + half + extra, b: y + half },
  });
  return [at('on', 0, 0, 0), at('e', d, 0, 50), at('w', -d - extra, 0, 50), at('n', 0, -d, 50), at('s', 0, d, 50)];
}

/** One stand, on the exact point. */
export const exactStand = (w: number, h: number): Stand[] => [{ id: 'on', box: around(0, 0, { w, h }), cost: 0 }];

/** The meeting flag: its foot is always on the point, and the cloth may fly to the other side. */
export const flagStands = (k: number): Stand[] => [
  { id: 'on', box: { l: -4 * k, t: -31 * k, r: 26 * k, b: 3 * k }, cost: 0 },
  { id: 'flip', box: { l: -26 * k, t: -31 * k, r: 4 * k, b: 3 * k }, cost: 40 },
];

// ---------- the layout

const PAD = 2;
/** How far a place from the last run may overlap before it is given up. Without this, GPS noise makes names jump. */
const KEEP_SLACK = 5;
const EDGE = 4;
const SIDES: Side[] = [
  'below', 'above', 'right', 'left',
  'rightDown', 'leftDown', 'rightUp', 'leftUp',
  'aboveL', 'aboveR', 'belowL', 'belowR',
];

const hit = (a: Box, b: Box, pad: number) => a.l - pad < b.r && a.r + pad > b.l && a.t - pad < b.b && a.b + pad > b.t;
const area = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
const move = (b: Box, x: number, y: number): Box => ({ l: b.l + x, r: b.r + x, t: b.t + y, b: b.b + y });
const widen = (b: Box, by: number): Box => ({ l: b.l - by, r: b.r + by, t: b.t - by, b: b.b + by });
const onScreen = (i: Item, view: Size) => i.x > 0 && i.y > 0 && i.x < view.w && i.y < view.h;
const byRank = (a: Item, b: Item) => a.rank - b.rank || (a.id < b.id ? -1 : 1);

/** Where a name of this size goes on one side of a mark. */
export function besideMark(side: Side, m: Box, s: Size, gap = 3): Box {
  // A long name may sit a quarter to one side and still clearly belong to the mark under it.
  const x = (m.l + m.r) / 2 + (side.endsWith('L') ? -s.w / 4 : side.endsWith('R') ? s.w / 4 : 0);
  if (side.startsWith('below')) return { l: x - s.w / 2, r: x + s.w / 2, t: m.b + gap, b: m.b + gap + s.h };
  if (side.startsWith('above')) return { l: x - s.w / 2, r: x + s.w / 2, t: m.t - gap - s.h, b: m.t - gap };
  const mid = side.endsWith('Up') ? m.t + 2 : side.endsWith('Down') ? m.b - 2 : (m.t + m.b) / 2;
  const l = side.startsWith('right') ? m.r + gap + 1 : m.l - gap - 1 - s.w;
  return { l, r: l + s.w, t: mid - s.h / 2, b: mid + s.h / 2 };
}

/** Which stage a point belongs to, so a face is never drawn at another one. */
function stageAt(x: number, y: number, stages: readonly Item[]): string | null {
  let best: string | null = null;
  let low = Infinity;
  for (const s of stages) {
    const d = Math.hypot(s.x - x, s.y - y);
    if (d < low) {
      low = d;
      best = s.id;
    }
  }
  return best;
}

interface Taken extends Box {
  id: string;
  name?: boolean;
  heavy: number;
}

const HEAVY: Record<Kind, number> = {
  sos: 80, aid: 16, stage: 5, meet: 5, you: 5, face: 4, place: 2, quiet: 1, zone: 0, venue: 5,
};
const NAME_HEAVY = 6;
/** For ground reserved for a name that would else be lost: people leave it, but never for the disc of an SOS. */
const LOST_NAME_HEAVY = 18;
/** Stands beside its point, so it must not stand at another stage. */
const standsBeside = (i: Item) => i.kind === 'face' || i.kind === 'sos';
const STAND_ORDER: Kind[] = ['stage', 'venue', 'you', 'meet', 'sos', 'aid', 'place', 'face'];

/** One layout run in progress. */
interface Run {
  items: readonly Item[];
  view: View;
  last: Memory;
  out: Map<string, Placed>;
  taken: Taken[];
  /** Ground that people keep off, for names that found none. */
  reserve: ReadonlyMap<string, Box>;
  reserveHeavy: number;
}

const seen = (i: Item, view: View) =>
  onScreen(i, view) && !view.covers.some((c) => hit({ l: i.x, r: i.x, t: i.y, b: i.y }, c, 0));

/** The cheapest stand: off other marks, on the screen, and never nearer to another stage than the person is. */
function cheapestStand(i: Item, run: Run, stages: readonly Item[]): Stand {
  const { view, taken } = run;
  let best = i.stands[0]!;
  if (i.stands.length === 1) return best;
  const was = run.last?.get(i.id);
  const home = standsBeside(i) ? stageAt(i.x, i.y, stages) : null;
  const visible = seen(i, view);
  const outside = (b: Box) =>
    Math.max(0, EDGE - b.l) + Math.max(0, b.r - view.w + EDGE) + Math.max(0, EDGE - b.t) + Math.max(0, b.b - view.h + EDGE);
  let low = Infinity;
  for (const s of i.stands) {
    const b = move(s.box, i.x, i.y);
    let cost = s.cost + (was?.stand && was.stand !== s.id ? 60 : 0);
    for (const t of taken) cost += area(b, t) * t.heavy * 0.25;
    if (visible) {
      cost += outside(b) * 12;
      for (const c of view.covers) cost += area(b, c) * 2;
    }
    if (home && stageAt((b.l + b.r) / 2, (b.t + b.b) / 2, stages) !== home) cost += 5000;
    if (cost < low) {
      low = cost;
      best = s;
    }
  }
  return best;
}

/** Marks and people. Each takes the cheapest of its stands; the first stand is its exact point. */
function placeMarks(run: Run): void {
  const { items, out, taken, reserve, reserveHeavy } = run;
  const stages = items.filter((i) => i.kind === 'stage');
  for (const kind of STAND_ORDER) {
    if (kind === 'face') for (const [id, b] of reserve) taken.push({ ...b, id, name: true, heavy: reserveHeavy });
    for (const i of items.filter((item) => item.kind === kind).sort(byRank)) {
      const stand = cheapestStand(i, run, stages);
      const box = move(stand.box, i.x, i.y);
      taken.push({ ...box, id: i.id, heavy: HEAVY[i.kind] });
      out.set(i.id, { show: true, stand: stand.id, box, form: -1, side: null, name: null });
    }
  }
  // Quiet places only use ground nobody wants.
  for (const i of items) {
    if (i.kind !== 'quiet') continue;
    const box = move(i.stands[0]!.box, i.x, i.y);
    const show = !taken.some((t) => !t.name && hit(box, t, 1));
    if (show) taken.push({ ...box, id: i.id, heavy: HEAVY.quiet });
    out.set(i.id, { show, stand: 'on', box, form: -1, side: null, name: null });
  }
  for (const i of items) {
    if (i.kind === 'zone') out.set(i.id, { show: true, stand: 'on', box: i.room!, form: -1, side: null, name: null });
  }
}

/** The side of the run in progress first, then the one from the last run, then the rest in order. */
function sidesToTry(i: Item, now: string | null, was: string | null | undefined): string[] {
  const rest =
    i.kind === 'zone'
      ? ['mid', 'top', 'bottom', 'l', 'r', ...(i.must ? ['over', 'under', ...SIDES] : [])]
      : (i.sides ?? SIDES);
  return [...new Set([now, was, ...rest])].filter((s): s is string => !!s);
}

/** A zone's name inside its room, or null when it does not fit there. A no-go name may stand outside. */
function zoneNameBox(i: Item, side: string, size: Size): Box | null {
  const z = i.room!;
  // A stage stands right on a small no-go zone: its name goes round both.
  if ((SIDES as string[]).includes(side)) return besideMark(side as Side, widen(z, 14), size);
  const dx = size.w / 2 + 4;
  const dy = size.h / 2 + 4;
  const x = side === 'l' ? z.l + dx : side === 'r' ? z.r - dx : (z.l + z.r) / 2;
  const ys: Record<string, number> = { top: z.t + dy, bottom: z.b - dy, over: z.t - dy, under: z.b + dy };
  const b = around(x, ys[side] ?? (z.t + z.b) / 2, size);
  const inside = b.l >= z.l && b.r <= z.r && b.t >= z.t && b.b <= z.b;
  return inside || i.must ? b : null;
}

/** A name above or below may slide sideways to stay on the screen. Null when it does not fit there. */
function keepOnScreen(b: Box, side: string, i: Item, view: View): Box | null {
  if (!seen(i, view) && i.kind !== 'zone') return b;
  const dx = b.l < EDGE ? EDGE - b.l : b.r > view.w - EDGE ? view.w - EDGE - b.r : 0;
  const slides = side === 'below' || side === 'above' || i.kind === 'zone';
  if (dx && (!slides || Math.abs(dx) > (b.r - b.l) / 2 - 6)) return null;
  return b.t < EDGE || b.b > view.h - EDGE ? null : move(b, dx, 0);
}

/** Tries to write one form of a name. True when it found free ground. */
function writeName(i: Item, form: number, run: Run): boolean {
  const { view, taken, out } = run;
  const p = out.get(i.id)!;
  const size = i.names[form];
  if (!size || !p.show) return false;
  const was = run.last?.get(i.id);
  for (const side of sidesToTry(i, p.side, was?.side)) {
    const wanted = i.kind === 'zone' ? zoneNameBox(i, side, size) : besideMark(side as Side, p.box, size);
    const b = wanted && keepOnScreen(wanted, side, i, view);
    if (!b) continue;
    const pad = side === was?.side && p.stand === was.stand ? PAD - KEEP_SLACK : PAD;
    if (taken.some((t) => t.id !== i.id && hit(b, t, pad)) || view.covers.some((c) => hit(b, c, pad))) continue;
    const old = taken.findIndex((t) => t.name && t.id === i.id);
    if (old >= 0) taken.splice(old, 1);
    taken.push({ ...b, id: i.id, name: true, heavy: NAME_HEAVY });
    out.set(i.id, { ...p, form, side, name: b });
    return true;
  }
  return false;
}

/** Who calls for help must read, also where all ground is taken: the name goes where it covers the least. */
function forceName(i: Item, { view, taken, out }: Run): void {
  const p = out.get(i.id)!;
  let low = Infinity;
  for (const side of i.sides ?? SIDES) {
    const b = keepOnScreen(besideMark(side, p.box, i.names[0]!), side, i, view);
    if (!b) continue;
    let cost = 0;
    for (const t of taken) if (t.id !== i.id) cost += area(b, t) * t.heavy;
    for (const c of view.covers) cost += area(b, c) * 100;
    if (cost < low) {
      low = cost;
      out.set(i.id, { ...p, form: 0, side, name: b });
    }
  }
  const { name } = out.get(i.id)!;
  if (name) taken.push({ ...name, id: i.id, name: true, heavy: NAME_HEAVY });
}

function once(
  items: readonly Item[],
  view: View,
  last: Memory,
  reserve: ReadonlyMap<string, Box>,
  reserveHeavy = NAME_HEAVY,
): Map<string, Placed> {
  const run: Run = { items, view, last, out: new Map(), taken: [], reserve, reserveHeavy };
  placeMarks(run);
  // The reserved ground was only for people to keep off; the names now claim it for real.
  run.taken = run.taken.filter((t) => !(t.name && reserve.has(t.id)));
  const ranked = items.filter((i) => i.names.length).sort(byRank);
  for (const i of ranked) if (!writeName(i, 0, run) && i.kind === 'sos') forceName(i, run);
  // A longer form where it fits: who plays now, the meeting time.
  for (const i of ranked) {
    if (run.out.get(i.id)!.form !== 0) continue;
    for (let form = i.names.length - 1; form > 0; form--) if (writeName(i, form, run)) break;
  }
  return run.out;
}

const mustRead = (i: Item) => i.names.length > 0 && (i.kind === 'stage' || i.kind === 'meet' || i.kind === 'sos' || !!i.must);
/**
 * Names that must show and found no ground. A mark under the header or the dock does not count: no search can help it.
 * The name of a no-go zone may stand outside, so a zone counts.
 */
const lostNames = (items: readonly Item[], view: View, placed: ReadonlyMap<string, Placed>) =>
  items.filter((i) => mustRead(i) && !placed.get(i.id)!.name && (i.kind === 'zone' ? onScreen(i, view) : seen(i, view)));

/** A friend who walks this far in px has earned a fresh look at the whole picture. */
const WALKED = 40;
/** So much of a face in px² may slide onto a mark or under the dock before the picture is laid out again. */
const SLIDE = 150;
/** Six px over: about what 5 m of GPS noise does on the opening view. Letters are 16 px high, so it still reads. */
const NOISE = -6;

/** One mark moved along with its point, or null when its old place no longer fits what it shows. */
function carry(i: Item, was: Placed, stages: readonly Item[]): Placed | null {
  if (was.from && Math.hypot(i.x - was.from[0], i.y - was.from[1]) > WALKED) return null;
  if (i.kind === 'zone') return was;
  const stand = i.stands.find((s) => s.id === was.stand);
  if (!stand) return null;
  const box = move(stand.box, i.x, i.y);
  const size = i.names[was.form];
  if (was.name && (!size || Math.abs(size.w - (was.name.r - was.name.l)) > 1)) return null;
  if (standsBeside(i)) {
    // Halfway between two stages noise changes which one is nearer; only one clearly at the other stage is wrong.
    const x = (box.l + box.r) / 2;
    const y = (box.t + box.b) / 2;
    const far = (id: string | null) => {
      const s = stages.find((q) => q.id === id);
      return s ? Math.hypot(s.x - x, s.y - y) : 0;
    };
    if (far(stageAt(i.x, i.y, stages)) - far(stageAt(x, y, stages)) > 8) return null;
  }
  return { ...was, box, name: was.name && move(was.name, box.l - was.box.l, box.t - was.box.t) };
}

/** Where it stood when it was last laid out in full. */
function firstBox(i: Item, was: Placed): Box {
  const stand = i.stands.find((s) => s.id === was.stand);
  return stand && was.from ? move(stand.box, ...was.from) : was.box;
}

/**
 * The last picture, moved along with its points, when it still holds: no name on a mark or another name, no face
 * further over a mark or under a cover than when it was laid out, and every face still at its own stage. Null when it
 * does not hold.
 */
function keep(items: readonly Item[], view: View, last: ReadonlyMap<string, Placed>): Map<string, Placed> | null {
  const out = new Map<string, Placed>();
  const stages = items.filter((i) => i.kind === 'stage');
  for (const i of items) {
    const was = last.get(i.id);
    const now = was && carry(i, was, stages);
    if (!now) return null;
    out.set(i.id, now);
  }
  const all = items
    .filter((i) => out.get(i.id)!.show)
    .map((i) => {
      const was = last.get(i.id)!;
      return { i, zone: i.kind === 'zone', now: out.get(i.id)!, was, first: firstBox(i, was) };
    });
  /** True when this name now lies on something it did not lie on before. */
  const newlyOn = (name: Box, old: Box, now: Box | null, was: Box | null) =>
    !!now && !!was && hit(name, now, NOISE) && !hit(old, was, NOISE);
  for (const a of all) {
    const { name } = a.now;
    const old = a.was.name;
    if (name && old) {
      if (view.covers.some((c) => newlyOn(name, old, c, c))) return null;
      const covers = (b: (typeof all)[number]) =>
        (!b.zone && newlyOn(name, old, b.now.box, b.was.box)) || newlyOn(name, old, b.now.name, b.was.name);
      if (all.some((b) => b !== a && covers(b))) return null;
    }
    if (a.i.kind !== 'face') continue;
    // Against the first picture, not the last one: a slow walk is only a few px in each.
    const slides = (now: Box, first: Box) => area(a.now.box, now) > area(a.first, first) + SLIDE;
    if (all.some((b) => b !== a && !b.zone && slides(b.now.box, b.first))) return null;
    // Who walks under the dock with their point is out of sight anyway.
    if (seen(a.i, view) && view.covers.some((c) => slides(c, c))) return null;
  }
  return out;
}

/**
 * Places everything. When a stage, a meeting spot or a no-go zone finds no ground for its name, that ground is
 * reserved and people stand elsewhere; the best of at most five runs wins. When that is not enough, the names go first
 * and people stand around them. Pass the last result as `last`, and `live` when only people moved and the camera did
 * not: then nothing changes place unless it has to.
 */
export function layout(items: readonly Item[], view: View, last: Memory = null, live = false): Map<string, Placed> {
  const kept = live && last ? keep(items, view, last) : null;
  if (kept) return kept;
  let out = search(items, view, last);
  // Places remembered from another zoom must not cost a name that a fresh look would show.
  const lost = lostNames(items, view, out).length;
  if (last && lost) {
    const fresh = search(items, view, null);
    if (lostNames(items, view, fresh).length < lost) out = fresh;
  }
  // Settle now: ground that was reserved is free again, and a face would step back to it at the next layout.
  out = search(items, view, out);
  for (const i of items) out.get(i.id)!.from = [i.x, i.y];
  return out;
}

function search(items: readonly Item[], view: View, last: Memory): Map<string, Placed> {
  let best = tryRuns(items, view, last);
  let lost = lostNames(items, view, best).length;
  if (!lost) return best;
  const consider = (next: Map<string, Placed>) => {
    const count = lostNames(items, view, next).length;
    if (count < lost) [best, lost] = [next, count];
  };
  // Friends took the ground: write the names as if nobody were there, then people stand around them.
  const marks = items.filter((i) => i.kind !== 'face').map((i) => ({ ...i, names: i.names.slice(0, 1) }));
  const empty = tryRuns(marks, view, last);
  const names = new Map<string, Box>();
  for (const i of marks) {
    const { name } = empty.get(i.id)!;
    if (name && mustRead(i)) names.set(i.id, name);
  }
  const settled = new Map([...(last ?? []), ...empty]);
  consider(once(items, view, settled, names));
  // Still lost: people now keep off that ground more strictly than off each other.
  if (lost) consider(tryRuns(items, view, last, LOST_NAME_HEAVY));
  if (lost) consider(once(items, view, settled, names, LOST_NAME_HEAVY));
  return best;
}

function tryRuns(items: readonly Item[], view: View, last: Memory, reserveHeavy?: number): Map<string, Placed> {
  const reserve = new Map<string, Box>();
  let best = new Map<string, Placed>();
  let low = Infinity;
  let work = items;
  for (let n = 0; n < 5; n++) {
    const run = once(work, view, last, reserve, reserveHeavy);
    const lost = lostNames(work, view, run);
    let score = lost.reduce((sum, i) => sum + (i.kind === 'meet' ? 12 : 30), 0);
    for (const [id, p] of run) {
      const was = last?.get(id);
      if (was?.show && p.show && (was.stand !== p.stand || (was.side && was.side !== p.side))) score += 1;
    }
    if (score < low) {
      low = score;
      best = run;
    }
    if (!lost.length) break;
    // Next run: the names that lost go first, and people keep off the ground they would like best.
    const lostIds = new Set(lost.map((i) => i.id));
    work = work.map((i) => (lostIds.has(i.id) ? { ...i, rank: i.rank - 0.7 } : i));
    for (const i of lost) if (i.kind !== 'zone') reserve.set(i.id, bestGround(i, work, run, view, reserve));
  }
  return best;
}

/** The side of a mark where its name would cover the least. */
function bestGround(
  i: Item,
  items: readonly Item[],
  run: ReadonlyMap<string, Placed>,
  view: View,
  reserve: ReadonlyMap<string, Box>,
): Box {
  const own = run.get(i.id)!.box;
  const fixed = items.filter((o) => o.id !== i.id && o.kind !== 'face' && o.kind !== 'quiet' && o.kind !== 'zone');
  const others = [...fixed.map((o) => run.get(o.id)!.box), ...view.covers, ...reserve.values()];
  let ground = own;
  let low = Infinity;
  for (const side of i.sides ?? SIDES) {
    const b = besideMark(side, own, i.names[0]!);
    // Measured with the same air the name needs later, or the ground kept free is refused by two pixels.
    const full = widen(b, PAD + 1);
    let cost = b.l < EDGE || b.r > view.w - EDGE ? 4000 : 0;
    for (const o of others) cost += area(full, o);
    if (cost < low) {
      low = cost;
      ground = b;
    }
  }
  return ground;
}

// ---------- groups

export interface Dot {
  id: string;
  x: number;
  y: number;
  /** Never joins a group: the open friend. */
  alone?: boolean;
  /** Only dots with the same key join. */
  key?: string;
}
export interface Group<T extends Dot> {
  id: string;
  x: number;
  y: number;
  members: T[];
}

/**
 * Marks that would sit on each other stand together. A pair splits later than it joins, so a walker at the edge does
 * not flicker. The group stands on the real point of the member nearest its middle, never on an invented one.
 * Pass the points in a stable order (by name): the first one leads. `before` maps each id to its last group's id.
 */
export function groupUp<T extends Dot>(
  points: readonly T[],
  join: number,
  split: number,
  before: ReadonlyMap<string, string> | null,
): Group<T>[] {
  const groups: Group<T>[] = [];
  for (const p of points) {
    const wasIn = before?.get(p.id);
    const home = groups.find((g) => {
      const lead = g.members[0]!;
      if (p.alone || lead.alone || lead.key !== p.key) return false;
      const together = wasIn !== undefined && wasIn === before?.get(lead.id);
      return Math.hypot(g.x - p.x, g.y - p.y) < (together ? split : join);
    });
    if (!home) {
      groups.push({ id: p.id, x: p.x, y: p.y, members: [p] });
      continue;
    }
    const n = home.members.length;
    home.x = (home.x * n + p.x) / (n + 1);
    home.y = (home.y * n + p.y) / (n + 1);
    home.members.push(p);
  }
  for (const g of groups) {
    const { x, y } = g;
    let low = Infinity;
    for (const p of g.members) {
      const d = Math.hypot(p.x - x, p.y - y);
      // Two friends are both as near to their middle. The first one wins, or rounding makes the row hop between them.
      if (d < low - 0.5) {
        low = d;
        g.x = p.x;
        g.y = p.y;
      }
    }
  }
  return groups;
}

// ---------- the tap rule

/** Radius round a finger in px: half of a 52 px target. */
export const TAP_REACH = 26;

/** One answer for each tap: the nearest mark or name. SOS wins a close call. Null on empty ground. */
export function pick(
  x: number,
  y: number,
  placed: ReadonlyMap<string, Placed>,
  kinds: ReadonlyMap<string, Kind>,
): string | null {
  const far = (b: Box) => Math.hypot(Math.max(b.l - x, 0, x - b.r), Math.max(b.t - y, 0, y - b.b));
  let best: string | null = null;
  let low = TAP_REACH;
  for (const [id, p] of placed) {
    const kind = kinds.get(id);
    if (!p.show || !kind || kind === 'you' || kind === 'zone') continue;
    let d = far(p.box) + Math.hypot((p.box.l + p.box.r) / 2 - x, (p.box.t + p.box.b) / 2 - y) / 1000;
    if (p.name) d = Math.min(d, far(p.name) + 0.5);
    if (kind === 'sos') d -= 6;
    if (d < low) {
      low = d;
      best = id;
    }
  }
  return best;
}
