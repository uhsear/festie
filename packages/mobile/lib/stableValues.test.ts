import { describe, expect, it } from 'vitest';
import type { FestivalSet, LineupEntry } from '@festie/shared/types';
import type { ListRow } from '../components/schedule/listRow';
import { reuseFlatMap, reuseItems, reuseRows, sameItems } from './stableValues';

const set = (id: string) => ({ id }) as FestivalSet;
const entry = (id: string) => ({ id, artists: [] }) as unknown as LineupEntry;

describe('reuseItems', () => {
  it('returns the previous array for the same elements in the same order', () => {
    const a = set('a');
    const b = set('b');
    const prev = [a, b];
    expect(reuseItems(prev, [a, b])).toBe(prev);
  });

  it('returns the new array when an element, the order or the length differs', () => {
    const a = set('a');
    const b = set('b');
    const prev = [a, b];
    for (const next of [[b, a], [a], [a, b, set('c')], [a, set('b')]]) expect(reuseItems(prev, next)).toBe(next);
  });

  it('sameItems compares by identity, not content', () => {
    expect(sameItems([set('a')], [set('a')])).toBe(false);
  });
});

describe('reuseFlatMap', () => {
  const badge = (label: string, extra = {}) => ({ otherSetId: 'o', otherName: 'O', overlapMinutes: 10, more: 0, tight: false, base: label, label, ...extra });

  it('keeps the previous map when keys and every badge field match', () => {
    const prev = new Map([['a', badge('Clashes with O')]]);
    expect(reuseFlatMap(prev, new Map([['a', badge('Clashes with O')]]))).toBe(prev);
  });

  it('takes the new map when a label, another field, a key or the size differs', () => {
    const prev = new Map([['a', badge('x')]]);
    for (const next of [
      new Map([['a', badge('y')]]),
      new Map([['a', badge('x', { more: 1 })]]),
      new Map([['b', badge('x')]]),
      new Map([['a', badge('x')], ['b', badge('x')]]),
      new Map<string, ReturnType<typeof badge>>(),
    ]) {
      expect(reuseFlatMap(prev, next)).toBe(next);
    }
  });
});

describe('reuseRows', () => {
  const a = set('a');
  const b = set('b');
  const build = (): ListRow[] => [
    { kind: 'earlier', key: 'earlier', count: 2 },
    { kind: 'groupHeader', key: 'group-1', label: '8 PM', stageColor: undefined },
    { kind: 'set', key: 'a', set: a },
    { kind: 'set', key: 'b', set: b },
    { kind: 'entry', key: 'e1', entry: entry('e1'), set: set('lineup:e1') },
  ];

  it('returns the previous array when every row has the same content', () => {
    const prev = build();
    const next = build();
    // The entry card object differs by identity, so it counts as changed: reuse the rest.
    const merged = reuseRows(prev, next);
    expect(merged).not.toBe(prev);
    expect(merged.slice(0, 4).every((row, i) => row === prev[i])).toBe(true);
    expect(merged[4]).toBe(next[4]);
    const same = [...prev];
    expect(reuseRows(prev, same)).toBe(prev);
  });

  it('keeps an entry row when its placeholder set has the same fields, and replaces it when one differs', () => {
    const act = entry('e1');
    const card = (dayIndex?: number) => ({ id: 'lineup:e1', festivalId: 'f', stageId: '', artists: act.artists, dayIndex }) as FestivalSet;
    const prev: ListRow[] = [{ kind: 'entry', key: 'e1', entry: act, set: card(1) }];
    expect(reuseRows(prev, [{ kind: 'entry', key: 'e1', entry: act, set: card(1) }])).toBe(prev);
    const moved: ListRow[] = [{ kind: 'entry', key: 'e1', entry: act, set: card(2) }];
    expect(reuseRows(prev, moved)[0]).toBe(moved[0]);
  });

  it('keeps each unchanged row object and replaces only the changed ones', () => {
    const prev = build();
    const c = set('c');
    const next: ListRow[] = [prev[0]!, { kind: 'groupHeader', key: 'group-1', label: '9 PM' }, prev[2]!, { kind: 'set', key: 'c', set: c }];
    const merged = reuseRows(prev, next);
    expect(merged[0]).toBe(prev[0]);
    expect(merged[1]).toBe(next[1]);
    expect(merged[2]).toBe(prev[2]);
    expect(merged[3]).toEqual({ kind: 'set', key: 'c', set: c });
  });

  it('treats a set row with a different set object as changed', () => {
    const prev = build();
    const next = build();
    next[2] = { kind: 'set', key: 'a', set: set('a') };
    expect(reuseRows(prev, next)[2]).toBe(next[2]);
  });
});
