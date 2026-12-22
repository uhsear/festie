import { describe, it, expect } from 'vitest';
import {
  beginInFlight,
  endInFlight,
  hasInFlight,
  isInFlight,
  mergeInFlight,
  placeFirst,
  placeMeetingPoint,
  placePacking,
  rememberKey,
  removeRow,
  rowKey,
  settledHere,
  settleRow,
  whenInFlightSettled,
  withoutFlag,
  withoutInFlight,
} from './inFlightRows';

type R = { id: string };
const r = (id: string): R => ({ id });

describe('rememberKey', () => {
  it('settles the server row under the key its queued row already had', () => {
    settleRow([r('inflight-x')], 'inflight-x', r('queued-x'), placeFirst);
    rememberKey('real-x', 'queued-x');
    expect(rowKey(r('real-x'))).toBe('inflight-x');
    expect(settledHere('real-x')).toBe(true);
  });
});

describe('placePacking', () => {
  const rows = [
    { id: 'u1', claimed: false },
    { id: 'u2', claimed: false },
    { id: 'c1', claimed: true },
  ];
  it('puts an unclaimed row after the last unclaimed one', () => {
    expect(placePacking(rows, { id: 'n', claimed: false }).map((x) => x.id)).toEqual(['u1', 'u2', 'n', 'c1']);
  });
  it('puts a claimed row last', () => {
    expect(placePacking(rows, { id: 'n', claimed: true }).map((x) => x.id)).toEqual(['u1', 'u2', 'c1', 'n']);
  });
  it('appends when nothing is claimed', () => {
    expect(placePacking(rows.slice(0, 2), { id: 'n', claimed: false }).map((x) => x.id)).toEqual(['u1', 'u2', 'n']);
  });
});

describe('placeMeetingPoint', () => {
  const mp = (id: string, type: string, meet_at: string | null = null) => ({ id, type, meet_at });
  it('ranks by type, then meet time with untimed last, newest last among ties', () => {
    const list = [mp('e', 'emergency'), mp('d1', 'during', '2026-07-01T10:00:00Z'), mp('d2', 'during'), mp('x', 'custom')];
    expect(placeMeetingPoint(list, mp('n', 'during', '2026-07-01T09:00:00Z')).map((p) => p.id)).toEqual(['e', 'n', 'd1', 'd2', 'x']);
    expect(placeMeetingPoint(list, mp('n', 'during', '2026-07-01T10:00:00Z')).map((p) => p.id)).toEqual(['e', 'd1', 'n', 'd2', 'x']);
    expect(placeMeetingPoint(list, mp('n', 'during')).map((p) => p.id)).toEqual(['e', 'd1', 'd2', 'n', 'x']);
    expect(placeMeetingPoint(list, mp('n', 'pre-show')).map((p) => p.id)).toEqual(['e', 'n', 'd1', 'd2', 'x']);
  });
});

describe('in-flight registry', () => {
  it('registers a flagged row and clears it again', () => {
    const row = beginInFlight('t:one', (id) => ({ id }));
    expect(isInFlight(row)).toBe(true);
    expect(hasInFlight('t:one')).toBe(true);
    endInFlight('t:one', row.id);
    expect(hasInFlight('t:one')).toBe(false);
  });

  it('mergeInFlight re-adds a live row a reload dropped and is a no-op otherwise', () => {
    const row = beginInFlight('t:merge', (id) => ({ id }));
    const reloaded = [r('a')];
    expect(mergeInFlight('t:merge', reloaded, placeFirst).map((x) => x.id)).toEqual([row.id, 'a']);
    const held = [row, r('a')];
    expect(mergeInFlight('t:merge', held, placeFirst)).toBe(held);
    endInFlight('t:merge', row.id);
    expect(mergeInFlight('t:merge', reloaded, placeFirst)).toBe(reloaded);
  });

  it('whenInFlightSettled waits for the last row, and gives up after the cap', async () => {
    const row = beginInFlight('t:wait', (id) => ({ id }));
    let woke = false;
    const waiting = whenInFlightSettled('t:wait').then(() => (woke = true));
    await Promise.resolve();
    expect(woke).toBe(false);
    endInFlight('t:wait', row.id);
    await waiting;
    expect(woke).toBe(true);

    const stuck = beginInFlight('t:cap', (id) => ({ id }));
    await whenInFlightSettled('t:cap', 5);
    endInFlight('t:cap', stuck.id);
  });
});

describe('settleRow', () => {
  it('puts the real row at the placeholder index under the placeholder key', () => {
    const placeholder = beginInFlight('t:settle', (id) => ({ id }));
    const list = [r('a'), placeholder, r('b')];
    endInFlight('t:settle', placeholder.id);
    const next = settleRow(list, placeholder.id, r('real'), placeFirst);
    expect(next.map((x) => x.id)).toEqual(['a', 'real', 'b']);
    expect(rowKey(next[1]!)).toBe(placeholder.id);
  });

  it('places the real row by the rule when a reload dropped the placeholder', () => {
    expect(settleRow([r('a')], 'gone', r('real'), placeFirst).map((x) => x.id)).toEqual(['real', 'a']);
  });

  it('does not duplicate a row the list already holds', () => {
    const placeholder = beginInFlight('t:dup', (id) => ({ id }));
    endInFlight('t:dup', placeholder.id);
    const next = settleRow([r('real'), placeholder], placeholder.id, r('real'), placeFirst);
    expect(next.map((x) => x.id)).toEqual(['real']);
  });

  it('keeps one key through placeholder, queued and server rows', () => {
    const placeholder = beginInFlight('t:chain', (id) => ({ id }));
    endInFlight('t:chain', placeholder.id);
    const queued = settleRow([placeholder], placeholder.id, r('queued-1'), placeFirst);
    const server = settleRow(queued, 'queued-1', r('server-1'), placeFirst);
    expect(rowKey(server[0]!)).toBe(placeholder.id);
  });
});

describe('list helpers', () => {
  it('removeRow drops one id', () => {
    expect(removeRow([r('a'), r('b')], 'a')).toEqual([r('b')]);
    expect(removeRow(undefined, 'a')).toEqual([]);
  });
  it('withoutInFlight strips placeholders and returns the same list when it holds none', () => {
    const row = beginInFlight('t:strip', (id) => ({ id }));
    expect(withoutInFlight([r('a'), row])).toEqual([r('a')]);
    const clean = [r('a')];
    expect(withoutInFlight(clean)).toBe(clean);
    endInFlight('t:strip', row.id);
  });
  it('withoutFlag copies the row without the flag', () => {
    const row = beginInFlight('t:flag', (id) => ({ id, label: 'x' }));
    expect(withoutFlag(row)).toEqual({ id: row.id, label: 'x' });
    endInFlight('t:flag', row.id);
  });
});
