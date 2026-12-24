// planInterestConversion is the pure core of server conversion (lib/lineup.ts): which marks become
// converted, which picks are added, when a converted mark reopens and when a profile is full.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { createInterestConversion, planInterestConversion, type LineupCover } from '../lib/lineup';

const NOW = '2027-01-05T12:00:00.000Z';
const cover = (state: LineupCover['state'], setIds: string[] = []): LineupCover => ({ setIds, state, dayIndex: 0 });

const plan = (input: Partial<Parameters<typeof planInterestConversion>[0]>) =>
  planInterestConversion({
    marks: {},
    picks: {},
    cover: {},
    existingSetIds: new Set<string>(),
    maxPicks: 500,
    now: NOW,
    ...input,
  });

describe('planInterestConversion', () => {
  test('an open mark on a covered act becomes converted with want-to-see picks on every covering set', () => {
    const result = plan({
      marks: { a: { state: 'open' } },
      cover: { a: cover('scheduled', ['s1', 's2']) },
      existingSetIds: new Set(['s1', 's2']),
    });
    assert.deepEqual(result.added, { s1: 'want-to-see', s2: 'want-to-see' });
    assert.deepEqual(result.marks.a, { state: 'converted', sets: ['s1', 's2'], added: ['s1', 's2'], at: NOW });
    assert.equal(result.changed, true);
  });

  test('a mark with a priority converts to picks at that priority, and a reopened mark keeps it', () => {
    const result = plan({
      marks: { a: { state: 'open', priority: 'must' } },
      picks: { s2: 'maybe' },
      cover: { a: cover('scheduled', ['s1', 's2']) },
      existingSetIds: new Set(['s1', 's2']),
    });
    // The existing maybe pick is never touched.
    assert.deepEqual(result.added, { s1: 'must' });
    assert.deepEqual(result.marks.a, { state: 'converted', sets: ['s1', 's2'], added: ['s1'], at: NOW, priority: 'must' });
    const reopened = plan({ marks: { a: { state: 'converted', sets: ['gone'], priority: 'maybe' } }, cover: { a: cover('announced') } });
    assert.deepEqual(reopened.marks.a, { state: 'open', priority: 'maybe' });
  });

  test('a mark lists as `added` only the picks conversion made, not ones the profile already had', () => {
    const result = plan({
      marks: { a: { state: 'open' } },
      picks: { s1: 'want-to-see' },
      cover: { a: cover('scheduled', ['s1', 's2']) },
      existingSetIds: new Set(['s1', 's2']),
    });
    assert.deepEqual(result.marks.a, { state: 'converted', sets: ['s1', 's2'], added: ['s2'], at: NOW });
  });

  test('an act with no set, or a cancelled one, stays open and changes nothing', () => {
    const result = plan({
      marks: { a: { state: 'open' }, b: { state: 'open' } },
      cover: { a: cover('announced'), b: cover('cancelled', ['s9']) },
      existingSetIds: new Set(['s9']),
    });
    assert.equal(result.changed, false);
    assert.deepEqual(result.added, {});
    assert.deepEqual(result.marks.a, { state: 'open' });
    assert.deepEqual(result.marks.b, { state: 'open' });
  });

  test('a pick the profile already has stays as it is and is not added again', () => {
    const result = plan({
      marks: { a: { state: 'open' } },
      picks: { s1: 'must' },
      cover: { a: cover('scheduled', ['s1', 's2']) },
      existingSetIds: new Set(['s1', 's2']),
    });
    assert.deepEqual(result.added, { s2: 'want-to-see' });
    assert.deepEqual(result.marks.a?.sets, ['s1', 's2']);
  });

  test('a second run changes nothing', () => {
    const first = plan({
      marks: { a: { state: 'open' } },
      cover: { a: cover('scheduled', ['s1']) },
      existingSetIds: new Set(['s1']),
    });
    const second = plan({
      marks: first.marks,
      picks: first.added,
      cover: { a: cover('scheduled', ['s1']) },
      existingSetIds: new Set(['s1']),
    });
    assert.equal(second.changed, false);
    assert.deepEqual(second.added, {});
  });

  test('a converted mark stays converted while any of its sets exists, even with no pick left', () => {
    const result = plan({
      marks: { a: { state: 'converted', sets: ['s1', 's2'], at: NOW } },
      picks: {},
      cover: { a: cover('scheduled', ['s1', 's2']) },
      existingSetIds: new Set(['s2']),
    });
    assert.equal(result.changed, false);
    assert.deepEqual(result.added, {});
  });

  test('a converted mark reopens when none of its sets exists, then converts onto the new set', () => {
    const result = plan({
      marks: { a: { state: 'converted', sets: ['old'], at: '2027-01-01T00:00:00.000Z' } },
      cover: { a: cover('scheduled', ['new']) },
      existingSetIds: new Set(['new']),
    });
    assert.deepEqual(result.added, { new: 'want-to-see' });
    assert.deepEqual(result.marks.a, { state: 'converted', sets: ['new'], added: ['new'], at: NOW });
  });

  test('a converted mark whose sets are gone and that nothing covers goes back to open', () => {
    const result = plan({
      marks: { a: { state: 'converted', sets: ['old'], at: NOW } },
      cover: { a: cover('announced') },
    });
    assert.deepEqual(result.marks.a, { state: 'open' });
    assert.equal(result.changed, true);
  });

  test('conversion stops at maxPicks: the act that does not fit stays open', () => {
    const result = plan({
      marks: { a: { state: 'open' }, b: { state: 'open' } },
      picks: { x: 'must' },
      cover: { a: cover('scheduled', ['s1']), b: cover('scheduled', ['s2', 's3']) },
      existingSetIds: new Set(['s1', 's2', 's3']),
      maxPicks: 3,
    });
    assert.deepEqual(result.added, { s1: 'want-to-see' });
    assert.equal(result.marks.a?.state, 'converted');
    assert.deepEqual(result.marks.b, { state: 'open' });
  });

  test('a mark on an entry that left the lineup is kept as it is', () => {
    const result = plan({ marks: { gone: { state: 'open' } }, cover: {} });
    assert.equal(result.changed, false);
    assert.deepEqual(result.marks.gone, { state: 'open' });
  });

  test('at most ten covering sets are picked and recorded', () => {
    const ids = Array.from({ length: 12 }, (_, i) => `s${i}`);
    const result = plan({
      marks: { a: { state: 'open' } },
      cover: { a: cover('scheduled', ids) },
      existingSetIds: new Set(ids),
    });
    assert.equal(Object.keys(result.added).length, 10);
    assert.equal(result.marks.a?.sets?.length, 10);
  });
});

describe('createInterestConversion coalescing', () => {
  test('concurrent converts for one festival run at most twice: one in flight plus one trailing', async () => {
    let runs = 0;
    const pool = {
      connect: async () => ({
        query: async (sql: string) => {
          if (sql.includes('FOR UPDATE')) {
            runs++;
            await new Promise((resolve) => setTimeout(resolve, 20));
          }
          return { rows: [] };
        },
        release() {},
      }),
    };
    const { convert } = createInterestConversion({ pool, stores: {}, emitter: {}, log: { warn() {} }, config: {} });
    await Promise.all(Array.from({ length: 10 }, () => convert('fest-1')));
    assert.equal(runs, 2);
    await convert('fest-1');
    assert.equal(runs, 3, 'a later call after the burst starts a fresh run');
  });
});

describe('createInterestConversion announce', () => {
  test('120 changed profiles cost three profile reads, and each one still there gets one event', async () => {
    const ids = Array.from({ length: 120 }, (_, i) => `p${i}`);
    const reads: string[][] = [];
    const events: any[] = [];
    const stores = {
      profiles: {
        // p7 was deleted after the conversion, so the store leaves it out.
        getByIds: async (chunk: string[]) => {
          reads.push(chunk);
          return chunk.filter((id) => id !== 'p7').map((id) => ({ id, userId: `user-${id}` }));
        },
      },
      users: { getByIds: async (userIds: string[]) => new Map(userIds.map((id) => [id, { id }])) },
    };
    const emitter = { profileUpdated: (event: any) => void events.push(event) };
    const warn = (message: string, meta: any) => assert.fail(`${message}: ${meta?.error}`);
    const { announce } = createInterestConversion({ pool: {}, stores, emitter, log: { warn }, config: {} });
    await announce(ids);
    assert.deepEqual(reads.map((chunk) => chunk.length), [50, 50, 20]);
    assert.deepEqual(events.map((e) => e.profile.id), ids.filter((id) => id !== 'p7'));
    assert.ok(events.every((e) => e.user.id === `user-${e.profile.id}` && e.changedFields.interests === true));
  });
});
