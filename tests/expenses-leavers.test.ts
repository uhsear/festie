/**
 * What a crew's balances do when people leave, are removed, come back or delete the account.
 * The store runs for real over rows held in memory, so thousands of random crews fit in one test.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Pool } from 'pg';
import { createExpensesStore, simplifyDebts } from '../lib/db/stores/expenses.js';

interface Row {
  paid_by: string;
  created_by: string;
  creator_gone?: boolean;
  amount: string;
  split_with: string[];
  split_amounts?: Record<string, number>;
  category: string;
  created_at: Date;
}

// Every row and every exit gets its own second, in the order the test writes them.
let clock = Date.UTC(2027, 4, 1);
const tick = () => new Date((clock += 1000));
const row = (payer: string, cents: number, rest: Partial<Row>): Row => ({
  paid_by: payer,
  created_by: payer,
  amount: (cents / 100).toFixed(2),
  split_with: [],
  category: 'food',
  created_at: tick(),
  ...rest,
});
const spent = (payer: string, cents: number, split: string[], amounts?: Record<string, number>) =>
  row(payer, cents, { split_with: split, split_amounts: amounts });
const paid = (from: string, to: string, cents: number) => row(from, cents, { split_with: [to], category: 'settlement' });
// What users.hardDelete leaves of an account: the splits and created_by keep the id, and no user has it any more.
const purged = (rows: Row[], id: string) =>
  rows.map((r) => ({
    ...r,
    paid_by: r.paid_by === id ? 'deleted-user' : r.paid_by,
    creator_gone: r.creator_gone || r.created_by === id,
  }));

/** `exits` holds when each person left, as the crew's activity records it. */
async function ledger(rows: Row[], memberIds: string[], exits: Record<string, Date> = {}) {
  const answers = [
    { rows },
    {
      rows: [
        ...memberIds.map((id) => ({ user_id: id, username: id, left_at: null })),
        ...Object.entries(exits).map(([user_id, left_at]) => ({ user_id, username: null, left_at })),
      ],
    },
  ];
  const pool = { query: async () => answers.shift() };
  return createExpensesStore(pool as unknown as Pool).computeLedger('crew-1');
}
const cents = (list: { userId: string; balanceCents: number }[]) =>
  Object.fromEntries(list.map((b) => [b.userId, b.balanceCents]));
const balances = async (rows: Row[], memberIds: string[]) => cents((await ledger(rows, memberIds)).balances);

describe('expenses ledger: a member leaves with an open balance', () => {
  const campsite = spent('ana', 9000, ['ana', 'ben', 'cleo']);
  const ice = spent('ana', 300, ['ana', 'ben', 'cleo']);
  const rows = [campsite, paid('ben', 'ana', 3000), ice];

  it('forgives only what is open: $1, not the $30 that was paid', async () => {
    assert.deepEqual(await balances(rows, ['ana', 'ben', 'cleo']), { ana: 3200, ben: -100, cleo: -3100 });
    const after = await ledger(rows, ['ana', 'cleo']);
    assert.deepEqual(cents(after.balances), { ana: 3150, cleo: -3150 });
    assert.deepEqual(after.left, [{ userId: 'ben', balanceCents: -100 }]);
  });

  it('keeps a part payment', async () => {
    // Ben paid $20 of his $30, so $10 is open.
    const after = await ledger([campsite, paid('ben', 'ana', 2000)], ['ana', 'cleo']);
    assert.deepEqual(cents(after.balances), { ana: 3500, cleo: -3500 });
    assert.deepEqual(after.left, [{ userId: 'ben', balanceCents: -1000 }]);
  });

  it('keeps what the leaver paid for others', async () => {
    // Ben owes Ana $30 and Cleo owes Ben $15 for gas: $15 is open.
    const gas = spent('ben', 3000, ['ben', 'cleo']);
    assert.deepEqual(await balances([campsite, gas], ['ana', 'ben', 'cleo']), { ana: 6000, ben: -1500, cleo: -4500 });
    assert.deepEqual(await balances([campsite, gas], ['ana', 'cleo']), { ana: 5250, cleo: -5250 });
  });

  it('forgives a debt to the leaver only for the people who still owe it', async () => {
    // Ana paid Ben back, Cleo did not.
    const cabin = [spent('ben', 9000, ['ana', 'ben', 'cleo']), paid('ana', 'ben', 3000)];
    const after = await ledger(cabin, ['ana', 'cleo']);
    assert.deepEqual(cents(after.balances), { ana: 0, cleo: 0 });
    assert.deepEqual(after.left, [{ userId: 'ben', balanceCents: 3000 }]);
  });

  it('leaves the others alone when someone settles a share taken over from an earlier leaver, then leaves', async () => {
    const all = ['ana', 'ben', 'cleo', 'dan'];
    const trip = [spent('ana', 12000, all)];
    assert.deepEqual(await balances(trip, ['ana', 'ben', 'cleo']), { ana: 8000, ben: -4000, cleo: -4000 });
    trip.push(paid('ben', 'ana', 4000));
    assert.deepEqual(await balances(trip, ['ana', 'ben', 'cleo']), { ana: 4000, ben: 0, cleo: -4000 });
    const after = await ledger(trip, ['ana', 'cleo']);
    assert.deepEqual(cents(after.balances), { ana: 4000, cleo: -4000 });
    assert.deepEqual(after.left, [{ userId: 'dan', balanceCents: -3000 }]);
  });

  it('brings the debt back when the person comes back, and returns what the others paid for them', async () => {
    const trip = [campsite, paid('cleo', 'ana', 4500)];
    assert.deepEqual(await balances(trip, ['ana', 'cleo']), { ana: 0, cleo: 0 });
    const after = await ledger(trip, ['ana', 'ben', 'cleo']);
    assert.deepEqual(cents(after.balances), { ana: 1500, ben: -3000, cleo: 1500 });
    assert.deepEqual(after.left, []);
  });

  it('moves nobody when the account of someone who left is purged', async () => {
    const trip = [
      spent('ben', 9000, ['ana', 'ben', 'cleo']),
      spent('ana', 12000, ['ana', 'ben']),
      paid('ana', 'ben', 3000),
      paid('ben', 'ana', 3000),
    ];
    const before = await balances(trip, ['ana', 'cleo']);
    assert.deepEqual(await balances(purged(trip, 'ben'), ['ana', 'cleo']), before);
  });

  it('does not credit a member who only wrote down what a purged person paid', async () => {
    const cabin = { ...spent('ben', 9000, ['ana', 'ben', 'cleo']), created_by: 'cleo' };
    const after = await ledger(purged([cabin], 'ben'), ['ana', 'cleo']);
    assert.deepEqual(cents(after.balances), { ana: 0, cleo: 0 });
    assert.deepEqual(after.left, [{ userId: 'deleted-user', balanceCents: 9000 }]);
  });

  it('counts a leaver in an old row for the whole crew only when they were still there', async () => {
    const wholeCrew = (total: number) => row('ana', total, {});
    const early = [spent('ana', 9000, ['ana', 'ben', 'cleo']), wholeCrew(3000)];
    const exits = { ben: tick() };
    const after = await ledger([...early, wholeCrew(6000)], ['ana', 'cleo'], exits);
    assert.deepEqual(after.left, [{ userId: 'ben', balanceCents: -4000 }]);
    assert.deepEqual(cents(after.balances), { ana: 9000, cleo: -9000 });
  });

  it('spreads the rest owed to the leaver in proportion over the people who owe it', async () => {
    // Ana owes Ben $30, Cleo owes him $60, and he owes Dan $45: half of what each owes is open.
    const trip = [
      spent('ben', 9000, ['ana', 'cleo'], { ana: 3000, cleo: 6000 }),
      spent('dan', 4500, ['ben']),
    ];
    const after = await ledger(trip, ['ana', 'cleo', 'dan']);
    assert.deepEqual(cents(after.balances), { ana: -1500, cleo: -3000, dan: 4500 });
    assert.deepEqual(after.left, [{ userId: 'ben', balanceCents: 4500 }]);
  });

  it('keeps a debt that came from a set-off with the people who shared the cost', async () => {
    // Eli leaves square, so Ben and Cleo owe Dan the $30 each they owed Eli. Then Ben leaves without paying.
    const trip = [spent('eli', 6000, ['ben', 'cleo']), spent('dan', 6000, ['eli'])];
    const exits = { eli: tick(), ben: tick() };
    assert.deepEqual(cents((await ledger(trip, ['ben', 'cleo', 'dan'], { eli: exits.eli })).balances), {
      ben: -3000,
      cleo: -3000,
      dan: 6000,
    });
    const after = await ledger(trip, ['cleo', 'dan'], exits);
    assert.deepEqual(cents(after.balances), { cleo: -6000, dan: 6000 });
    assert.deepEqual(after.left, [{ userId: 'ben', balanceCents: -3000 }]);
  });
});

describe('expenses ledger: random crews', () => {
  // Park-Miller generator, so a failure names a seed that reproduces it.
  const randomFrom = (seed: number) => {
    let state = seed;
    return (max: number) => {
      state = (state * 48271) % 2147483647;
      return state % max;
    };
  };

  it('moves money only as the screen said, to the cent, whoever comes and goes', async () => {
    const seen = { left: 0, leftOpen: 0, severalGone: 0, purged: 0, back: 0 };
    for (let seed = 1; seed <= 2000; seed += 1) {
      const pick = randomFrom(seed);
      const people = ['a', 'b', 'c', 'd', 'e', 'f'].slice(0, 3 + pick(4));
      let members = [...people];
      let rows: Row[] = [];
      const dead = new Set<string>();
      const exits: Record<string, Date> = {};
      let now = Object.fromEntries(members.map((id) => [id, 0]));
      const story: string[] = [];

      for (let step = 0; step < 14; step += 1) {
        const at = () => `seed ${seed}: ${story.join(', ')}`;
        const before = now;
        const any = (list: string[]) => list[pick(list.length)]!;
        const expected: Record<string, number> = { ...before };
        const move = pick(10);
        const gone = people.filter((id) => !members.includes(id));
        let leaver: string | null = null;
        let exact = true;

        if (move < 4) {
          const payer = any(members);
          const split = members.filter(() => pick(3) > 0);
          if (split.length === 0) split.push(payer);
          const uneven = pick(2) === 0;
          const amounts = Object.fromEntries(split.map((id) => [id, 1 + pick(5000)]));
          const total = uneven ? Object.values(amounts).reduce((s, v) => s + v, 0) : split.length + pick(20000);
          rows.push(spent(payer, total, split, uneven ? amounts : undefined));
          split.forEach((id, i) => {
            const share = uneven ? amounts[id]! : Math.floor(total / split.length) + (i < total % split.length ? 1 : 0);
            expected[id]! -= share;
            expected[payer]! += share;
          });
          story.push(`${payer} spends ${total} on ${split}`);
        } else if (move < 7) {
          const plan = simplifyDebts((await ledger(rows, members, exits)).balances);
          if (plan.length === 0) continue;
          const s = plan[pick(plan.length)]!;
          const amount = pick(3) === 0 ? 1 + pick(s.amountCents) : s.amountCents;
          rows.push(paid(s.fromUserId, s.toUserId, amount));
          expected[s.fromUserId]! += amount;
          expected[s.toUserId]! -= amount;
          story.push(`${s.fromUserId} pays ${s.toUserId} ${amount}`);
        } else if (move === 7) {
          // Only the payer can undo a payment, and only while in the crew.
          const mine = rows.filter((r) => r.category === 'settlement' && members.includes(r.paid_by));
          if (mine.length === 0) continue;
          const undone = mine[pick(mine.length)]!;
          rows = rows.filter((r) => r !== undone);
          const amount = Math.round(Number(undone.amount) * 100);
          story.push(`${undone.paid_by} undoes ${amount} to ${undone.split_with}`);
          if (members.includes(undone.split_with[0]!)) {
            expected[undone.paid_by]! -= amount;
            expected[undone.split_with[0]!]! += amount;
          } else exact = false;
        } else if (move === 8 && members.length > 1) {
          leaver = any(members);
          members = members.filter((id) => id !== leaver);
          delete expected[leaver];
          exits[leaver] = tick();
          story.push(`${leaver} leaves with ${before[leaver]}`);
        } else {
          const back = gone.filter((id) => !dead.has(id));
          if (back.length === 0) continue;
          const id = any(back);
          if (pick(2) === 0) {
            dead.add(id);
            rows = purged(rows, id);
            delete exits[id];
            // With several people gone, the order they left in is lost with the account, so odd shares can move.
            exact = gone.length === 1;
            seen.purged += 1;
            story.push(`${id} is purged`);
          } else {
            members = people.filter((p) => members.includes(p) || p === id);
            delete exits[id];
            seen.back += 1;
            exact = false;
            story.push(`${id} comes back`);
          }
        }

        const { balances: list, left } = await ledger(rows, members, exits);
        now = cents(list);
        assert.ok(list.every((b) => Number.isInteger(b.balanceCents)), at());
        assert.equal(list.reduce((sum, b) => sum + b.balanceCents, 0), 0, at());
        assert.ok(left.every((b) => b.balanceCents !== 0 && !members.includes(b.userId)), at());
        if (leaver) {
          // Exactly the open balance changes hands, all of it in one direction, and it is reported.
          const open = before[leaver]!;
          const moved = members.map((id) => now[id]! - before[id]!);
          assert.equal(moved.reduce((s, v) => s + v, 0), open, at());
          assert.ok(moved.every((v) => v * Math.sign(open) >= 0), `${at()}: moved ${moved}`);
          assert.equal(cents(left)[leaver] ?? 0, open, at());
          seen.left += 1;
          if (open !== 0) seen.leftOpen += 1;
          if (gone.length > 0) seen.severalGone += 1;
        } else if (exact) {
          assert.deepEqual(now, expected, at());
        }
      }
    }
    assert.ok(Object.values(seen).every((n) => n > 500), JSON.stringify(seen));
  });
});
