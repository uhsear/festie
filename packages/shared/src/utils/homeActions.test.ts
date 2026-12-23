import { describe, it, expect } from 'vitest';
import { getHomeActions } from './homeActions';

type Input = Parameters<typeof getHomeActions>[0];
const actionsFor = (i: Omit<Input, 'myBalance'> & Partial<Input>) => getHomeActions({ myBalance: null, ...i });
const keys = (i: Parameters<typeof actionsFor>[0]) => actionsFor(i).map((a) => a.key);

describe('getHomeActions', () => {
  it('returns nothing for signed-out users or an unknown phase', () => {
    expect(keys({ phase: 'pre', signedIn: false, pickCount: 0, hasCrew: false })).toEqual([]);
    expect(keys({ phase: null, signedIn: true, pickCount: 0, hasCrew: false })).toEqual([]);
  });
  it('pre: first pick hint, then crew', () => {
    const actions = actionsFor({ phase: 'pre', signedIn: true, pickCount: 0, hasCrew: false });
    expect(actions.map((a) => [a.key, a.kind])).toEqual([
      ['first-pick', 'hint'],
      ['crew', 'link'],
    ]);
    expect(keys({ phase: 'pre', signedIn: true, pickCount: 2, hasCrew: false })).toEqual(['crew']);
    expect(keys({ phase: 'pre', signedIn: true, pickCount: 2, hasCrew: true })).toEqual([]);
  });
  it('live: crew or find', () => {
    expect(keys({ phase: 'live', signedIn: true, pickCount: 0, hasCrew: false })).toEqual(['crew']);
    const [find] = actionsFor({ phase: 'live', signedIn: true, pickCount: 0, hasCrew: true });
    expect(find).toMatchObject({ key: 'find', label: 'Find your crew', a11y: 'Find your crew on the map' });
  });
  it('post: wrap, plus settle while I owe or am owed', () => {
    const post = { phase: 'post', signedIn: true, pickCount: 0, hasCrew: true } as const;
    expect(keys({ ...post, hasCrew: false })).toEqual(['wrap']);
    expect(keys({ ...post, myBalance: -24.5 })).toEqual(['wrap', 'settle']);
    expect(keys({ ...post, myBalance: 0.01 })).toEqual(['wrap', 'settle']);
  });
  it('post: no settle when the balance is zero or not known', () => {
    const post = { phase: 'post', signedIn: true, pickCount: 0, hasCrew: true } as const;
    expect(keys({ ...post, myBalance: 0 })).toEqual(['wrap']);
    expect(keys({ ...post, myBalance: -0.004 })).toEqual(['wrap']);
    expect(keys({ ...post, myBalance: null })).toEqual(['wrap']);
  });
  it('post: does not call the wrap mine when I have no picks or interest marks', () => {
    const post = { phase: 'post', signedIn: true, hasCrew: true } as const;
    expect(actionsFor({ ...post, pickCount: 0 })[0]).toMatchObject({ label: 'See the Festival Wrap', a11y: 'See the Festival Wrap' });
    expect(actionsFor({ ...post, pickCount: 1 })[0]).toMatchObject({ label: 'See your Festival Wrap', a11y: 'See your Festival Wrap' });
  });
  it('every link accessible name starts with its visible label (WCAG 2.5.3)', () => {
    const all = [
      ...actionsFor({ phase: 'live', signedIn: true, pickCount: 0, hasCrew: true }),
      ...actionsFor({ phase: 'post', signedIn: true, pickCount: 0, hasCrew: true, myBalance: 12 }),
      ...actionsFor({ phase: 'pre', signedIn: true, pickCount: 0, hasCrew: false }),
    ];
    expect(all.map((a) => a.key)).toContain('settle');
    for (const a of all) expect(a.a11y.startsWith(a.label), a.key).toBe(true);
  });
});
