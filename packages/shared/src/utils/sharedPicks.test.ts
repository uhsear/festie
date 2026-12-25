import { describe, it, expect } from 'vitest';
import type { Festival, FestivalSet, Priority } from '../types/domain';
import type { SharedPicksPayload } from '../services/sharedPicks';
import {
  parseSharedPicksRef,
  compareSharedPicks,
  planSharedPicksAdd,
  defaultSharedPickTicks,
  sharedPicksErrorText,
  isSharedPicksFestivalOver,
  isSharedPicksRetryable,
  SHARED_PICKS_BAD_LINK,
} from './sharedPicks';
import { ApiClientError } from '../services/apiError';

const set = (id: string, startTime: string, stageId = 'st'): FestivalSet => ({
  id, festivalId: 'f', stageId, startTime, endTime: '', artist: id.toUpperCase(), createdAt: '', updatedAt: '',
});

function payload(picks: Record<string, Priority>): SharedPicksPayload {
  return {
    username: 'alice',
    festivalName: 'Fest',
    festivalId: 'f',
    picks,
    festival: {
      stages: [{ id: 'st', name: 'Main', color: '#abc', festivalId: 'f', createdAt: '', updatedAt: '' }],
      days: [
        { label: 'Saturday', date: '2026-09-05', sets: [set('a', '20:00'), set('b', ''), set('c', '21:00'), set('d', '19:00')] },
      ],
    },
  };
}

describe('isSharedPicksFestivalOver', () => {
  const other = { id: 'other', name: 'Other', timeZone: 'UTC' } as Festival;
  const linked = { id: 'f', name: 'Fest', timeZone: 'America/Los_Angeles' } as Festival;

  it("turns true at 06:00 after the last day, in the linked festival's zone", () => {
    expect(isSharedPicksFestivalOver(payload({}), [other, linked], new Date('2026-09-06T12:59:00Z'))).toBe(false);
    expect(isSharedPicksFestivalOver(payload({}), [other, linked], new Date('2026-09-06T13:00:00Z'))).toBe(true);
  });
  it('reads the days of the link when the list lacks the festival', () => {
    expect(isSharedPicksFestivalOver(payload({}), [other], new Date('2026-09-01T12:00:00Z'))).toBe(false);
    expect(isSharedPicksFestivalOver(payload({}), [other], new Date('2026-09-09T12:00:00Z'))).toBe(true);
  });
});

describe('parseSharedPicksRef', () => {
  it('accepts tokens and vanity refs', () => {
    expect(parseSharedPicksRef('abcdefghijklmnopqrstuv')).toBe('abcdefghijklmnopqrstuv');
    expect(parseSharedPicksRef(' u/Alice ')).toBe('u/alice');
  });
  it('accepts usernames with single spaces between words, up to 30 characters', () => {
    expect(parseSharedPicksRef('u/Jane Doe')).toBe('u/jane doe');
    expect(parseSharedPicksRef('u/a b c')).toBe('u/a b c');
    const longest = `u/${'a'.repeat(14)} ${'b'.repeat(15)}`;
    expect(parseSharedPicksRef(longest)).toBe(longest);
  });
  it('rejects vanity refs that are not a valid username', () => {
    for (const bad of ['u/a  b', 'u/ a', `u/${'a'.repeat(31)}`, `u/${'a'.repeat(15)} ${'b'.repeat(15)}`, 'u/a/b', 'u/a?b', 'u/../x']) {
      expect(parseSharedPicksRef(bad)).toBeNull();
    }
  });
  it('rejects bad refs', () => {
    for (const bad of ['../x', 'u/', 'a b', 'a'.repeat(101), 5, null, undefined]) {
      expect(parseSharedPicksRef(bad)).toBeNull();
    }
  });
});

describe('compareSharedPicks', () => {
  const theirs: Record<string, Priority> = { a: 'must', b: 'maybe', c: 'want-to-see', zz: 'must' };
  it('buckets, counts, orders TBA last and counts missing', () => {
    const r = compareSharedPicks(payload(theirs), { a: 'must', c: 'must', d: 'maybe' });
    expect(r.counts).toEqual({ both: 2, theirsOnly: 1, mineOnly: 1 });
    expect(r.missing).toBe(1);
    expect(r.days).toHaveLength(1);
    expect(r.days[0]!.label).toBe('Saturday');
    expect(r.days[0]!.rows.map((x) => x.setId)).toEqual(['d', 'a', 'c', 'b']);
    expect(r.days[0]!.rows.at(-1)!.time).toBe('TBA');
    const byId = Object.fromEntries(r.days[0]!.rows.map((x) => [x.setId, x]));
    expect(byId.a!.bucket).toBe('both');
    expect(byId.b!.bucket).toBe('theirs');
    expect(byId.d!.bucket).toBe('mine');
    expect(byId.a!.stageColor).toBe('#abc');
  });
  it('treats every row as theirs when mine is undefined', () => {
    const r = compareSharedPicks(payload(theirs), undefined);
    expect(r.days[0]!.rows.every((x) => x.bucket === 'theirs' && x.addable)).toBe(true);
  });
  it('is not addable when mine is stronger or equal', () => {
    const r = compareSharedPicks(payload(theirs), { a: 'must', c: 'must', b: 'want-to-see' });
    const byId = Object.fromEntries(r.days[0]!.rows.map((x) => [x.setId, x]));
    expect(byId.a!.addable).toBe(false);
    expect(byId.c!.addable).toBe(false);
    expect(byId.b!.addable).toBe(false);
    const r2 = compareSharedPicks(payload(theirs), { c: 'maybe' });
    expect(r2.days[0]!.rows.find((x) => x.setId === 'c')!.addable).toBe(true);
  });
});

describe('defaultSharedPickTicks', () => {
  it('ticks only the addable Must See picks', () => {
    const cmp = compareSharedPicks(payload({ a: 'must', b: 'maybe', d: 'must' }), { a: 'must' });
    expect([...defaultSharedPickTicks(cmp)]).toEqual(['d']);
    expect(defaultSharedPickTicks(null).size).toBe(0);
  });
});

describe('shared picks errors', () => {
  const cases: Array<[unknown, string, boolean]> = [
    [new ApiClientError('nope', 404), 'This link no longer works. Ask your friend for a new one.', false],
    [new ApiClientError('bad', 0, 'INVALID_INPUT'), SHARED_PICKS_BAD_LINK, false],
    [new ApiClientError('net', 0, undefined, null, true), 'Connect to the internet to see these picks.', true],
    [new ApiClientError('boom', 500), 'Something went wrong on our side. Try again in a minute.', true],
    [null, 'Something went wrong. Try again.', true],
  ];
  it('gives each failure its own words and offers a retry only when one can help', () => {
    for (const [err, text, retry] of cases) {
      expect(sharedPicksErrorText(err)).toBe(text);
      expect(isSharedPicksRetryable(err)).toBe(retry);
    }
  });
});

describe('planSharedPicksAdd', () => {
  it('groups by priority, skips non-addable, keeps previous values', () => {
    const cmp = compareSharedPicks(payload({ a: 'must', b: 'maybe', c: 'want-to-see' }), { c: 'maybe', a: 'must' });
    const plan = planSharedPicksAdd(cmp, new Set(['a', 'b', 'c']));
    expect(plan.byPriority).toEqual({ maybe: ['b'], 'want-to-see': ['c'] });
    expect(plan.previous).toEqual({ b: undefined, c: 'maybe' });
    expect('b' in plan.previous).toBe(true);
    expect(plan.total).toBe(2);
  });
});
