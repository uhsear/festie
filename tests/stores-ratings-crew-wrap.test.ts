import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRatingsStore } from '../lib/db/stores/ratings.js';
import { aggregateCrewWrap } from '../lib/db/stores/ratings-crew-wrap.js';
import type { CrewWrapMember, CrewHighRating, CrewWrapExpense, CrewMemberCount } from '../lib/db/stores/ratings-crew-wrap.js';

// ---------------------------------------------------------------------------
// aggregateCrewWrap — pure superlative math (no DB)
// ---------------------------------------------------------------------------

const members: CrewWrapMember[] = [
  { userId: 'a', name: 'Alice' },
  { userId: 'b', name: 'Bob' },
  { userId: 'c', name: 'Cara' },
];

// Alice: s1(5), s2(4), s3(4)
// Bob:   s1(5), s2(5)            → shares s1,s2 with Alice (overlap 2)
// Cara:  s3(4)                   → shares s3 with Alice (overlap 1)
const highRatings: CrewHighRating[] = [
  { userId: 'a', setId: 's1', artist: 'Aphex', rating: 5 },
  { userId: 'a', setId: 's2', artist: 'Bonobo', rating: 4 },
  { userId: 'a', setId: 's3', artist: 'Caribou', rating: 4 },
  { userId: 'b', setId: 's1', artist: 'Aphex', rating: 5 },
  { userId: 'b', setId: 's2', artist: 'Bonobo', rating: 5 },
  { userId: 'c', setId: 's3', artist: 'Caribou', rating: 4 },
];

const expenses: CrewWrapExpense[] = [
  { amount: '25.50', paid_by: 'a' },
  { amount: 10, paid_by: 'b' },
  { amount: '4.49', paid_by: 'a' },
];

describe('aggregateCrewWrap — superlative math', () => {
  it('picks the most-overlapping pair (shared ≥4★ sets)', () => {
    const wrap = aggregateCrewWrap('crew-1', 'fest-1', members, highRatings, expenses);
    assert.ok(wrap.topOverlap);
    assert.strictEqual(wrap.topOverlap!.shared, 2);
    const pair = [wrap.topOverlap!.aName, wrap.topOverlap!.bName].sort();
    assert.deepStrictEqual(pair, ['Alice', 'Bob']);
    assert.deepStrictEqual(wrap.topOverlap!.sharedSets.sort(), ['Aphex', 'Bonobo']);
  });

  it('lists all non-zero overlap pairs sorted by shared desc', () => {
    const wrap = aggregateCrewWrap('crew-1', 'fest-1', members, highRatings, expenses);
    // Alice-Bob (2), Alice-Cara (1). Bob-Cara share nothing.
    assert.strictEqual(wrap.overlapMatrix.length, 2);
    assert.strictEqual(wrap.overlapMatrix[0]!.shared, 2);
    assert.strictEqual(wrap.overlapMatrix[1]!.shared, 1);
  });

  it('computes sets seen together (≥2 members rated ≥4★)', () => {
    const wrap = aggregateCrewWrap('crew-1', 'fest-1', members, highRatings, expenses);
    // s1 (Alice,Bob), s2 (Alice,Bob), s3 (Alice,Cara) → all 3 sets, count 2.
    assert.strictEqual(wrap.setsSeenTogether.length, 3);
    assert.ok(wrap.setsSeenTogether.every((s) => s.count === 2));
  });

  it('sums totalSplit in cents (no float drift)', () => {
    const wrap = aggregateCrewWrap('crew-1', 'fest-1', members, highRatings, expenses);
    assert.strictEqual(wrap.totalSplit, 39.99);
  });

  it('names the biggest spender (most paid)', () => {
    const wrap = aggregateCrewWrap('crew-1', 'fest-1', members, highRatings, expenses);
    assert.ok(wrap.biggestSpender);
    assert.strictEqual(wrap.biggestSpender!.userId, 'a');
    assert.strictEqual(wrap.biggestSpender!.name, 'Alice');
    assert.strictEqual(wrap.biggestSpender!.amount, 29.99);
  });

  it('a settled-up crew still names the biggest spender; settlements do not count', () => {
    // A paid $90 for all three. B and C each settled $30 with A, so every balance is 0.
    const settled: CrewWrapExpense[] = [
      { amount: '90.00', paid_by: 'a', category: 'food' },
      { amount: '30.00', paid_by: 'b', category: 'settlement' },
      { amount: '30.00', paid_by: 'c', category: 'settlement' },
    ];
    const wrap = aggregateCrewWrap('crew-1', 'fest-1', members, highRatings, settled);
    assert.deepStrictEqual(wrap.biggestSpender, { userId: 'a', name: 'Alice', amount: 90 });
    assert.strictEqual(wrap.totalSplit, 90);
  });

  it('planned rows do not count', () => {
    const withPlanned: CrewWrapExpense[] = [
      { amount: '20.00', paid_by: 'a' },
      { amount: '500.00', paid_by: 'b', planned: true },
    ];
    const wrap = aggregateCrewWrap('crew-1', 'fest-1', members, highRatings, withPlanned);
    assert.strictEqual(wrap.totalSplit, 20);
    assert.strictEqual(wrap.biggestSpender!.userId, 'a');
  });

  it('only planned or settlement rows → no biggest spender', () => {
    const wrap = aggregateCrewWrap('crew-1', 'fest-1', members, highRatings, [
      { amount: '50.00', paid_by: 'a', planned: true },
      { amount: '25.00', paid_by: 'b', category: 'settlement' },
    ]);
    assert.strictEqual(wrap.totalSplit, 0);
    assert.strictEqual(wrap.biggestSpender, null);
  });

  it('names a top payer who left the crew by their username, never the user id', () => {
    const wrap = aggregateCrewWrap('crew-1', 'fest-1', members, highRatings, [
      { amount: '80.00', paid_by: 'gone', paid_by_name: 'dana' },
      { amount: '10.00', paid_by: 'a', paid_by_name: 'alice' },
    ]);
    assert.deepStrictEqual(wrap.biggestSpender, { userId: 'gone', name: 'dana', amount: 80 });
    const noName = aggregateCrewWrap('crew-1', 'fest-1', members, highRatings, [{ amount: '80.00', paid_by: 'gone' }]);
    assert.strictEqual(noName.biggestSpender!.name, 'A crewmate');
  });

  it('counts what a deleted account paid, but never names it the biggest spender', () => {
    const deleted = { amount: '80.00', paid_by: 'deleted-user', paid_by_name: 'Deleted member' };
    const wrap = aggregateCrewWrap('crew-1', 'fest-1', members, highRatings, [
      deleted,
      { amount: '10.00', paid_by: 'a', paid_by_name: 'alice' },
    ]);
    assert.strictEqual(wrap.totalSplit, 90);
    assert.deepStrictEqual(wrap.biggestSpender, { userId: 'a', name: 'Alice', amount: 10 });
    assert.strictEqual(aggregateCrewWrap('crew-1', 'fest-1', members, highRatings, [deleted]).biggestSpender, null);
  });

  it('breaks a spending tie by name', () => {
    const wrap = aggregateCrewWrap('crew-1', 'fest-1', members, highRatings, [
      { amount: '10.00', paid_by: 'c' },
      { amount: '10.00', paid_by: 'b' },
    ]);
    assert.strictEqual(wrap.biggestSpender!.name, 'Bob');
  });

  it('gives each member their top-3 high-rated sets', () => {
    const wrap = aggregateCrewWrap('crew-1', 'fest-1', members, highRatings, expenses);
    const alice = wrap.perMember.find((m) => m.userId === 'a')!;
    assert.strictEqual(alice.topSets.length, 3);
    assert.strictEqual(alice.topSets[0]!.rating, 5); // sorted rating desc
    const cara = wrap.perMember.find((m) => m.userId === 'c')!;
    assert.strictEqual(cara.topSets.length, 1);
  });

  it('ignores ratings from non-members (defensive)', () => {
    const withStranger: CrewHighRating[] = [...highRatings, { userId: 'zzz', setId: 's1', artist: 'Aphex', rating: 5 }];
    const wrap = aggregateCrewWrap('crew-1', 'fest-1', members, withStranger, expenses);
    // s1 still only has 2 member raters, not 3.
    const s1 = wrap.setsSeenTogether.find((s) => s.setId === 's1')!;
    assert.strictEqual(s1.count, 2);
  });
});

describe('aggregateCrewWrap — graceful degradation', () => {
  it('empty crew → zeroed counts, null superlatives, no NaN', () => {
    const wrap = aggregateCrewWrap('crew-1', 'fest-1', [], [], []);
    assert.strictEqual(wrap.memberCount, 0);
    assert.strictEqual(wrap.topOverlap, null);
    assert.deepStrictEqual(wrap.overlapMatrix, []);
    assert.deepStrictEqual(wrap.setsSeenTogether, []);
    assert.strictEqual(wrap.totalSplit, 0);
    assert.strictEqual(wrap.biggestSpender, null);
    assert.deepStrictEqual(wrap.perMember, []);
    assert.ok(!Number.isNaN(wrap.totalSplit));
  });

  it('single-member crew → no overlap, no sets-seen-together', () => {
    const solo: CrewWrapMember[] = [{ userId: 'a', name: 'Alice' }];
    const soloRatings: CrewHighRating[] = [{ userId: 'a', setId: 's1', artist: 'Aphex', rating: 5 }];
    const wrap = aggregateCrewWrap('crew-1', 'fest-1', solo, soloRatings, []);
    assert.strictEqual(wrap.memberCount, 1);
    assert.strictEqual(wrap.topOverlap, null);
    assert.deepStrictEqual(wrap.setsSeenTogether, []);
    assert.strictEqual(wrap.perMember[0]!.topSets.length, 1);
  });

  it('no expenses → totalSplit 0 and no biggest spender', () => {
    const wrap = aggregateCrewWrap('crew-1', 'fest-1', members, highRatings, []);
    assert.strictEqual(wrap.totalSplit, 0);
    assert.strictEqual(wrap.biggestSpender, null);
  });

  it('drops a non-finite expense amount instead of poisoning the sum', () => {
    const wrap = aggregateCrewWrap('crew-1', 'fest-1', members, highRatings, [
      { amount: '10.00' },
      { amount: 'not-a-number' },
    ]);
    assert.strictEqual(wrap.totalSplit, 10);
  });
});

describe('aggregateCrewWrap — crew awards', () => {
  const roster: CrewWrapMember[] = [
    { userId: 'a', name: 'Alice' },
    { userId: 'b', name: 'Bob' },
    { userId: 'c', name: 'Cara' },
  ];
  const awardsFor = (counts: CrewMemberCount[], ratings: CrewHighRating[] = []) =>
    aggregateCrewWrap('crew-1', 'fest-1', roster, ratings, [], counts).awards;

  it('gives each member at most one award and each kind to at most one member', () => {
    const awards = awardsFor([
      { userId: 'a', kind: 'most_must_sees', count: 6 },
      { userId: 'a', kind: 'most_picks', count: 20 },
      { userId: 'b', kind: 'most_picks', count: 9 },
      { userId: 'b', kind: 'rides', count: 2 },
    ]);
    assert.deepStrictEqual(
      awards.map((x) => [x.userId, x.kind, x.count]),
      [
        ['a', 'most_must_sees', 6],
        ['b', 'most_picks', 9],
      ],
    );
    assert.strictEqual(new Set(awards.map((x) => x.userId)).size, awards.length);
  });

  it('skips a kind nobody reaches the threshold for, and awards nothing for no data', () => {
    assert.deepStrictEqual(awardsFor([{ userId: 'a', kind: 'most_must_sees', count: 2 }]), []);
    assert.deepStrictEqual(awardsFor([]), []);
  });

  it('breaks a tie toward the name that sorts first', () => {
    const awards = awardsFor([
      { userId: 'c', kind: 'polls', count: 3 },
      { userId: 'b', kind: 'polls', count: 3 },
    ]);
    assert.deepStrictEqual(awards.map((x) => x.userId), ['b']);
  });

  it('takes most_loved from the counts, not the high ratings, and ignores counts from non-members', () => {
    const loved: CrewHighRating[] = ['s1', 's2', 's3'].map((setId) => ({ userId: 'a', setId, artist: setId, rating: 4 }));
    const awards = awardsFor(
      [
        { userId: 'zz', kind: 'rides', count: 9 },
        { userId: 'c', kind: 'most_loved', count: 3 },
      ],
      loved,
    );
    assert.deepStrictEqual(awards.map((x) => [x.userId, x.kind, x.count]), [['c', 'most_loved', 3]]);
  });

  it('gives a one-member and an empty crew no awards without throwing', () => {
    assert.deepStrictEqual(
      aggregateCrewWrap('c', 'f', [{ userId: 'a', name: 'Alice' }], [], [], []).awards,
      [],
    );
    assert.deepStrictEqual(aggregateCrewWrap('c', 'f', [], [], [], []).awards, []);
  });
});

// ---------------------------------------------------------------------------
// getCrewWrap — store wiring (mock pool)
// ---------------------------------------------------------------------------

function mockPool(queryResults: any[] = []): any {
  let callIndex = 0;
  const queries: any[] = [];
  const query = async (sql: any, params: any) => {
    queries.push({ sql, params });
    const result = queryResults[callIndex] || { rows: [], rowCount: 0 };
    callIndex++;
    return result;
  };
  const state = { connects: 0, releases: 0 };
  return {
    queries,
    state,
    query,
    connect: async () => {
      state.connects++;
      return { query, release: () => state.releases++ };
    },
  };
}

describe('createRatingsStore.getCrewWrap — SQL wiring', () => {
  it('fetches roster + high ratings, scopes to crew + festival, filters ≥4★', async () => {
    const pool = mockPool([
      {
        rows: [
          { userId: 'a', name: 'Alice' },
          { userId: 'b', name: 'Bob' },
        ],
      },
      {
        rows: [
          { userId: 'a', setId: 's1', artist: 'Aphex', rating: 5 },
          { userId: 'b', setId: 's1', artist: 'Aphex', rating: 4 },
        ],
      },
    ]);
    const store = createRatingsStore(pool);
    const wrap = await store.getCrewWrap('crew-1', 'fest-1', {
      expenses: [{ amount: '12.00', paid_by: 'a' }],
    });

    assert.strictEqual(wrap.memberCount, 2);
    assert.strictEqual(wrap.totalSplit, 12);
    assert.strictEqual(wrap.biggestSpender!.userId, 'a');
    // s1 rated ≥4 by both → seen together, and an overlap pair.
    assert.strictEqual(wrap.setsSeenTogether.length, 1);
    assert.strictEqual(wrap.topOverlap!.shared, 1);

    // Roster query scopes by crew; ratings query scopes by crew+festival and
    // filters rating >= 4.
    assert.deepStrictEqual(pool.queries[0].params, ['crew-1']);
    assert.deepStrictEqual(pool.queries[1].params, ['crew-1', 'fest-1']);
    assert.ok(pool.queries[1].sql.includes('r.rating >= 4'));
    // The counts query is parameterized and tied to this crew and festival.
    assert.deepStrictEqual(pool.queries[2].params, ['crew-1', 'fest-1']);
    assert.ok(pool.queries[2].sql.includes('c.festival_id = $2'));
    assert.ok(pool.queries[2].sql.includes("'most_loved'"));
  });

  it('hides a member the viewer blocked, but keeps the crew size and the spender name', async () => {
    const pool = mockPool([
      {
        rows: [
          { userId: 'a', name: 'Alice', visible: true },
          { userId: 'b', name: 'Bobby', visible: false },
        ],
      },
    ]);
    const wrap = await createRatingsStore(pool).getCrewWrap('crew-1', 'fest-1', {
      expenses: [{ amount: '12.00', paid_by: 'b', paid_by_name: 'bob-login' }],
      viewerId: 'a',
    });

    assert.deepStrictEqual(wrap.members, [{ userId: 'a', name: 'Alice' }]);
    assert.deepStrictEqual(wrap.perMember.map((m) => m.userId), ['a']);
    assert.strictEqual(wrap.memberCount, 2);
    assert.strictEqual(wrap.biggestSpender!.name, 'Bobby');
    assert.deepStrictEqual(pool.queries.map((q: any) => q.params), [['crew-1', 'a'], ['crew-1', 'fest-1', 'a'], ['crew-1', 'fest-1', 'a']]);
    for (const q of pool.queries) assert.match(q.sql, /ub\.blocker_id = \$[23]/);
  });

  it('defaults expenses to empty when omitted', async () => {
    const pool = mockPool([{ rows: [] }, { rows: [] }]);
    const store = createRatingsStore(pool);
    const wrap = await store.getCrewWrap('crew-1', 'fest-1');
    assert.strictEqual(wrap.totalSplit, 0);
    assert.strictEqual(wrap.biggestSpender, null);
  });
});

// ---------------------------------------------------------------------------
// getLifetimeStats — cross-festival YoY history (mock pool)
// ---------------------------------------------------------------------------

describe('createRatingsStore.getLifetimeStats — SQL wiring', () => {
  it('returns totals + per-festival breakdown + top artists, scoped to the user', async () => {
    const pool = mockPool([
      {
        rows: [
          {
            totalRated: 12,
            avgRating: 4.2,
            festivalsAttended: 2,
            stagesVisited: 5,
            daysAttended: 4,
            totalHours: 18.5,
          },
        ],
      },
      {
        rows: [
          {
            festivalId: 'f2',
            festivalName: 'Coast 2025',
            startDate: '2025-08-29',
            endDate: '2025-08-31',
            totalRated: 7,
            avgRating: 4.4,
            stagesVisited: 3,
            daysAttended: 3,
            totalHours: 11,
          },
          {
            festivalId: 'f1',
            festivalName: 'Coast 2024',
            startDate: '2024-08-30',
            endDate: '2024-09-01',
            totalRated: 5,
            avgRating: 3.9,
            stagesVisited: 2,
            daysAttended: 1,
            totalHours: 7.5,
          },
        ],
      },
      {
        rows: [
          { artist: 'Aphex Twin', timesRated: 2, bestRating: 5, avgRating: 5 },
          { artist: 'Bonobo', timesRated: 3, bestRating: 5, avgRating: 4.3 },
        ],
      },
      { rows: [{ artist: 'Bonobo', festivals: 3 }] },
    ]);
    const store = createRatingsStore(pool);
    const result = await store.getLifetimeStats('user-1');

    assert.strictEqual(result.totals.totalRated, 12);
    assert.strictEqual(result.totals.festivalsAttended, 2);
    assert.strictEqual(result.totals.totalHours, 18.5);
    assert.strictEqual(result.byFestival.length, 2);
    assert.strictEqual(result.byFestival[0].festivalId, 'f2'); // newest first
    assert.strictEqual(result.topArtists.length, 2);
    assert.deepStrictEqual(result.seenMost, [{ artist: 'Bonobo', festivals: 3 }]);

    // Every query is scoped to the user id only — no festival param.
    assert.deepStrictEqual(pool.state, { connects: 1, releases: 1 });
    assert.deepStrictEqual(pool.queries[0].params, ['user-1']);
    assert.deepStrictEqual(pool.queries[1].params, ['user-1']);
    assert.deepStrictEqual(pool.queries[2].params, ['user-1']);
    assert.deepStrictEqual(pool.queries[3].params, ['user-1']);
    // seenMost guards a null or scalar `artists` and skips deleted festivals.
    assert.ok(pool.queries[3].sql.includes('jsonb_typeof(s.artists)'));
    assert.ok(pool.queries[3].sql.includes('f.deleted_at IS NULL'));
    // Totals query must NOT carry a festival filter (un-festival-scoped scan).
    assert.ok(!pool.queries[0].sql.includes('s.festival_id ='));
    // Soft-delete filters replicated from sibling queries.
    assert.ok(pool.queries[0].sql.includes('f.deleted_at IS NULL'));
    // Per-festival breakdown groups by festival.
    assert.ok(pool.queries[1].sql.includes('GROUP BY f.id'));
  });

  it('empty archive (zero ratings) → clean zeroed totals, empty arrays, no 500', async () => {
    // Postgres returns a single row of NULLs for the COUNT/AVG totals query
    // when there are no matching rows; byFestival / topArtists come back empty.
    const pool = mockPool([
      {
        rows: [
          { totalRated: 0, avgRating: null, festivalsAttended: 0, stagesVisited: 0, daysAttended: 0, totalHours: null },
        ],
      },
      { rows: [] },
      { rows: [] },
      { rows: [] },
    ]);
    const store = createRatingsStore(pool);
    const result = await store.getLifetimeStats('user-1');

    assert.strictEqual(result.totals.totalRated, 0);
    assert.strictEqual(result.totals.avgRating, 0); // null coalesced to 0
    assert.strictEqual(result.totals.totalHours, 0);
    assert.deepStrictEqual(result.byFestival, []);
    assert.deepStrictEqual(result.topArtists, []);
    assert.deepStrictEqual(result.seenMost, []);
  });

  it('runs its queries one at a time on the checked-out client', async () => {
    // pg warns (and pg 9 throws) when a client gets a query while one is still running.
    let inFlight = 0;
    let maxInFlight = 0;
    const sqls: string[] = [];
    const client = {
      query: async (sql: string) => {
        sqls.push(sql);
        maxInFlight = Math.max(maxInFlight, ++inFlight);
        await new Promise((resolve) => setImmediate(resolve));
        inFlight--;
        return { rows: [] };
      },
      release: () => {},
    };
    const warnings: string[] = [];
    const onWarning = (w: Error) => warnings.push(w.message);
    process.on('warning', onWarning);
    try {
      await createRatingsStore({ query: client.query, connect: async () => client } as any).getLifetimeStats('user-1');
      await new Promise((resolve) => setImmediate(resolve));
    } finally {
      process.off('warning', onWarning);
    }
    assert.strictEqual(maxInFlight, 1);
    // A stray ';' between CTEs is a Postgres syntax error that mock pools cannot catch.
    for (const sql of sqls) assert.doesNotMatch(sql, /;\s*\S/);
    assert.deepStrictEqual(
      warnings.filter((m) => m.includes('client is already executing a query')),
      [],
    );
  });

  it('handles a totally empty totals result set without throwing', async () => {
    const pool = mockPool([{ rows: [] }, { rows: [] }, { rows: [] }, { rows: [] }]);
    const store = createRatingsStore(pool);
    const result = await store.getLifetimeStats('user-1');
    assert.strictEqual(result.totals.totalRated, 0);
    assert.strictEqual(result.totals.festivalsAttended, 0);
    assert.deepStrictEqual(result.seenMost, []);
  });
});

describe('createRatingsStore.getAttendedFestivals — SQL wiring', () => {
  it('returns distinct festivals, scoped to the user, newest first', async () => {
    const pool = mockPool([
      {
        rows: [
          { festivalId: 'f2', festivalName: 'Coast 2025', startDate: '2025-08-29', endDate: '2025-08-31' },
          { festivalId: 'f1', festivalName: 'Coast 2024', startDate: '2024-08-30', endDate: '2024-09-01' },
        ],
      },
    ]);
    const store = createRatingsStore(pool);
    const rows = await store.getAttendedFestivals('user-1');
    assert.strictEqual(rows.length, 2);
    assert.strictEqual(rows[0].festivalId, 'f2');
    assert.deepStrictEqual(pool.queries[0].params, ['user-1']);
    assert.ok(pool.queries[0].sql.includes('f.deleted_at IS NULL'));
  });

  it('empty footprint → empty array, no throw', async () => {
    const pool = mockPool([{ rows: [] }]);
    const store = createRatingsStore(pool);
    const rows = await store.getAttendedFestivals('user-1');
    assert.deepStrictEqual(rows, []);
  });
});
