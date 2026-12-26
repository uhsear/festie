import { describe, it, expect } from 'vitest';
import {
  beginInFlight,
  endInFlight,
  hasInFlight,
  isInFlight,
  keepUnsent,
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

describe('a waiting create whose answer was lost', () => {
  const T = Date.parse('2026-06-01T12:00:00.000Z');
  const MIN = 60_000;
  const at = (ms: number) => new Date(T + ms).toISOString();
  let n = 0;
  type Any = { id: string; _optimistic?: boolean } & Record<string, unknown>;
  /** One waiting row, its write, and a maker of server rows. Ids are new each time, because the pairs are remembered. */
  const make = (content: object, write: object = { maybeSent: true, sentAt: T }) => {
    const id = `w-${n++}`;
    return {
      row: { id, created_at: at(0), _optimistic: true, ...content } as Any,
      write: { clientId: id, ...write },
      server: (over: object = {}): Any => ({ id: `s-${n++}`, created_by: 'me', created_at: at(MIN), ...content, ...over }),
    };
  };
  const fuel = { description: 'Fuel', amount: 10, category: 'gas', planned: false, paid_by: 'me', split_with: ['me', 'ben'], split_amounts: null };
  const ids = (rows: Any[]) => rows.map((x) => x.id);
  const read = (list: Any[], shown: Any[], writes: { clientId: string }[]) => ids(keepUnsent(list, shown, writes, 'me'));

  // Left: as this device builds the row. Right: what the server sends for it.
  it.each<[string, object, object]>([
    ['an expense', { ...fuel, split_amounts: { me: 300, ben: 700 } }, { amount: '10.00', split_amounts: { ben: 700, me: 300 }, updated_at: null }],
    ['a payment', { ...fuel, description: 'Settlement payment', category: 'settlement', split_with: ['ben'], split_amounts: undefined, planned: undefined }, { amount: '10.00', split_amounts: null, planned: false, confirmed_at: at(2 * MIN) }],
    ['a poll', { question: 'Where? ', options: ['A', 'B'], closes_at: '2026-06-02T10:00:00Z', multi_answer: false, set_refs: [{ setId: 's1', dayIndex: 0 }, null], votes: [], closed: false }, { question: 'Where?', closes_at: '2026-06-02T10:00:00.000Z', set_refs: [{ dayIndex: 0, setId: 's1' }, null], votes: [{ option: 0 }], closed: true }],
    ['a meeting point', { label: '<Gate>', location: 'North', type: 'during', meet_at: null, stage_reference: null, latitude: 41.5, longitude: -87.25, recurs_daily: false, active: true }, { label: 'Gate', coming: ['ben'], creator_name: 'Me' }],
    ['a packing item', { label: 'Lamp', brought_by: null, claimed: false }, { brought_by: 'ben', claimed: true, packed: true }],
    ['a ride', { driver: 'Me', seats: 3, depart_from: 'Home', depart_at: null, note: null, direction: 'home', depart_time: '2026-06-02T10:00:00Z', passenger_ids: [] }, { depart_time: '2026-06-02T10:00:00.000Z', passenger_ids: ['ben'] }],
  ])('shows %s once', (_n, content, fromServer) => {
    const { row, write, server } = make(content);
    const real = server(fromServer);
    expect(read([real], [row], [write])).toEqual([real.id]);
    expect(rowKey(real)).toBe(row.id);
  });

  it.each<[string, object]>([
    ['other text', { description: 'Food' }],
    ['another amount', { amount: '10.01' }],
    ['another category', { category: 'food' }],
    ['a plan', { planned: true }],
    ['another split', { split_with: ['me'] }],
    ['uneven shares', { split_amounts: { me: 1, ben: 999 } }],
    ['another creator', { created_by: 'ben' }],
    ['an older one', { created_at: at(-6 * MIN) }],
  ])('stays beside a row with %s', (_n, over) => {
    const { row, write, server } = make(fuel);
    const other = server(over);
    expect(read([other], [row], [write])).toEqual([row.id, other.id]);
  });

  it('is found when the clock of this device runs ahead by minutes, or behind by a day', () => {
    for (const created of [-4 * MIN, 24 * 60 * MIN]) {
      const { row, write, server } = make(fuel);
      const real = server({ created_at: at(created) });
      expect(read([real], [row], [write])).toEqual([real.id]);
    }
  });

  it('counts from the tap when the queue does not know when the first attempt left', () => {
    const { row, write, server } = make(fuel, { maybeSent: true, madeAt: T, createdAt: T + 60 * MIN });
    const real = server();
    expect(read([real], [row], [write])).toEqual([real.id]);
  });

  it('leaves a list that holds both, and a list with nothing to change stays the same one', () => {
    const { row, write, server } = make(fuel);
    const real = server();
    expect(read([row, real], [row], [write])).toEqual([real.id]);
    const list = [real];
    expect(keepUnsent(list, [row], [write], 'me')).toBe(list);
  });

  it('is always shown when no attempt left', () => {
    const { row, write, server } = make(fuel, { createdAt: T });
    const other = server();
    expect(read([other], [row], [write])).toEqual([row.id, other.id]);
  });

  it('gives way to one row only, so two equal ones both stay, also at the next read', () => {
    const [a, b] = [make(fuel), make(fuel)];
    const real = a.server();
    const writes = [a.write, b.write];
    expect(read([real], [a.row, b.row], writes)).toEqual([b.row.id, real.id]);
    expect(read([real], [b.row], writes)).toEqual([b.row.id, real.id]);
    const second = a.server();
    expect(read([second, real], [b.row], writes)).toEqual([second.id, real.id]);
  });

  it('does not take a row that another create of this device made', () => {
    const { row, write, server } = make(fuel);
    const other = server();
    rememberKey(other.id, 'sent-before');
    expect(read([other], [row], [write])).toEqual([row.id, other.id]);
  });

  it('stays away when somebody edits or removes the row that stands for it', () => {
    const { row, write, server } = make(fuel);
    const real = server();
    read([real], [row], [write]);
    expect(read([{ ...real, amount: '12.00' }], [row], [write])).toEqual([real.id]);
    expect(read([], [row], [write])).toEqual([]);
  });

  it('that failed gives way only when the server may have it', () => {
    for (const [write, shown] of [[{ error: 'x', maybeSent: true }, false], [{ error: 'may be saved', maybeSent: false, sentAt: T }, false], [{ error: 'refused', maybeSent: false }, true]] as const) {
      const made = make(fuel, { madeAt: T, ...write });
      const real = made.server();
      expect(read([real], [made.row], [made.write])).toEqual(shown ? [made.row.id, real.id] : [real.id]);
    }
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
