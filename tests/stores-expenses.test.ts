import 'dotenv/config';
import { after, before, describe, it, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { createStores } from '../lib/db/index.js';
import { createExpensesStore, simplifyDebts } from '../lib/db/stores/expenses.js';
import type { BalanceCents } from '../lib/db/stores/expenses.js';
import { TEST_DATABASE_URL, ensureTestSchema, skip } from './_test-schema';

// ---------------------------------------------------------------------------
// Helper: mock pool factory
// ---------------------------------------------------------------------------
const asPool = (pool: unknown) => pool as Pool;

function makePool(queryResults: Record<string, unknown>[] = []) {
  let callIdx = 0;
  return {
    query: mock.fn(async (_sql: string, _params: unknown[]) => {
      const result = queryResults[callIdx] || { rows: [] };
      callIdx++;
      return result;
    }),
  };
}

function makeErrorPool(error: Error) {
  return {
    query: mock.fn(async () => {
      throw error;
    }),
  };
}

// Normalize SQL whitespace so substring assertions are robust to the
// multi-line formatting of the store queries.
const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------------------
// 1. create()
// ---------------------------------------------------------------------------
describe('expenses store — create()', () => {
  it('inserts an expense and returns the created row', async () => {
    const createdRow = {
      id: 'exp-1',
      crew_id: 'crew-1',
      paid_by: 'user-1',
      description: 'Pizza',
      amount: 25.5,
      split_with: '["user-1","user-2"]',
      category: 'food',
      created_at: '2026-05-01T12:00:00Z',
    };
    const pool = makePool([{ rows: [createdRow] }]);
    const store = createExpensesStore(asPool(pool));

    const result = await store.create({
      crewId: 'crew-1',
      paidBy: 'user-1',
      description: 'Pizza',
      amount: 25.5,
      splitWith: ['user-1', 'user-2'],
      category: 'food',
    });

    assert.deepStrictEqual(result, createdRow);
    assert.strictEqual(pool.query.mock.calls.length, 1);

    const [sql, params] = pool.query.mock.calls[0]!.arguments;
    assert.ok(sql.includes('INSERT INTO crew_expenses'));
    assert.ok(sql.includes('RETURNING'));
    // params: [id, crewId, paidBy, description, amount, splitJson, category]
    assert.strictEqual(params[1], 'crew-1');
    assert.strictEqual(params[2], 'user-1');
    assert.strictEqual(params[3], 'Pizza');
    assert.strictEqual(params[4], 25.5);
    assert.strictEqual(params[5], '["user-1","user-2"]');
    assert.strictEqual(params[6], 'food');
    // planned defaults to false when not passed (actual expense).
    assert.strictEqual(params[7], false);
    assert.ok(sql.includes('planned'));
  });

  it('passes planned=true through to the insert when marked as a budget row', async () => {
    const pool = makePool([{ rows: [{ id: 'exp-planned' }] }]);
    const store = createExpensesStore(asPool(pool));

    await store.create({
      crewId: 'crew-1',
      paidBy: 'user-1',
      description: 'Hotel (forecast)',
      amount: 300,
      splitWith: [],
      category: 'hotel',
      planned: true,
    });

    const params = pool.query.mock.calls[0]!.arguments[1];
    assert.strictEqual(params[7], true);
  });

  it('defaults category to "other" when not provided', async () => {
    const pool = makePool([{ rows: [{ id: 'exp-2' }] }]);
    const store = createExpensesStore(asPool(pool));

    await store.create({
      crewId: 'crew-1',
      paidBy: 'user-1',
      description: 'Misc',
      amount: 10,
      splitWith: [],
    });

    const params = pool.query.mock.calls[0]!.arguments[1];
    assert.strictEqual(params[6], 'other');
  });

  it('serializes null splitWith as empty array JSON', async () => {
    const pool = makePool([{ rows: [{ id: 'exp-3' }] }]);
    const store = createExpensesStore(asPool(pool));

    await store.create({
      crewId: 'crew-1',
      paidBy: 'user-1',
      description: 'Solo',
      amount: 5,
      splitWith: null,
    });

    const params = pool.query.mock.calls[0]!.arguments[1];
    assert.strictEqual(params[5], '[]');
  });

  it('generates a UUID for the expense id', async () => {
    const pool = makePool([{ rows: [{ id: 'will-be-overridden' }] }]);
    const store = createExpensesStore(asPool(pool));

    await store.create({
      crewId: 'crew-1',
      paidBy: 'user-1',
      description: 'Test',
      amount: 1,
      splitWith: [],
    });

    const params = pool.query.mock.calls[0]!.arguments[1];
    // UUID v4 format: 8-4-4-4-12 hex characters
    assert.match(String(params[0]), /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });

  it('propagates database errors', async () => {
    const pool = makeErrorPool(new Error('connection refused'));
    const store = createExpensesStore(asPool(pool));

    await assert.rejects(
      () =>
        store.create({
          crewId: 'crew-1',
          paidBy: 'user-1',
          description: 'Fail',
          amount: 10,
          splitWith: [],
        }),
      { message: 'connection refused' },
    );
  });
});

// ---------------------------------------------------------------------------
// 2. getByCrew()
// ---------------------------------------------------------------------------
describe('expenses store — getByCrew()', () => {
  it('returns expenses ordered by created_at DESC with paid_by_name', async () => {
    const rows = [
      {
        id: 'exp-2',
        crew_id: 'crew-1',
        paid_by: 'user-1',
        description: 'Drinks',
        amount: 30,
        split_with: '["user-1","user-2"]',
        category: 'food',
        created_at: '2026-05-02T00:00:00Z',
        paid_by_name: 'alice',
      },
      {
        id: 'exp-1',
        crew_id: 'crew-1',
        paid_by: 'user-2',
        description: 'Gas',
        amount: 50,
        split_with: '["user-1","user-2","user-3"]',
        category: 'transport',
        created_at: '2026-05-01T00:00:00Z',
        paid_by_name: 'bob',
      },
    ];
    const pool = makePool([{ rows }]);
    const store = createExpensesStore(asPool(pool));

    const result = await store.getByCrew('crew-1');

    assert.strictEqual(result.length, 2);
    // split_with should be parsed from JSON string to array
    assert.deepStrictEqual(result[0].split_with, ['user-1', 'user-2']);
    assert.deepStrictEqual(result[1].split_with, ['user-1', 'user-2', 'user-3']);

    const sql = norm(pool.query.mock.calls[0]!.arguments[0]);
    assert.ok(sql.includes('ORDER BY e.created_at DESC'));
    assert.ok(sql.includes('JOIN users u'));
    assert.deepStrictEqual(pool.query.mock.calls[0]!.arguments[1], ['crew-1']);
  });

  it('returns empty array when crew has no expenses', async () => {
    const pool = makePool([{ rows: [] }]);
    const store = createExpensesStore(asPool(pool));

    const result = await store.getByCrew('crew-empty');
    assert.deepStrictEqual(result, []);
  });

  it('handles split_with that is already an array (not a string)', async () => {
    const rows = [
      {
        id: 'exp-arr',
        crew_id: 'crew-1',
        paid_by: 'user-1',
        description: 'Pre-parsed',
        amount: 10,
        split_with: ['user-1', 'user-2'],
        category: 'other',
        created_at: '2026-05-01T00:00:00Z',
        paid_by_name: 'alice',
      },
    ];
    const pool = makePool([{ rows }]);
    const store = createExpensesStore(asPool(pool));

    const result = await store.getByCrew('crew-1');
    assert.deepStrictEqual(result[0].split_with, ['user-1', 'user-2']);
  });

  it('handles malformed JSON in split_with by falling back to empty array', async () => {
    const rows = [
      {
        id: 'exp-bad',
        crew_id: 'crew-1',
        paid_by: 'user-1',
        description: 'Bad JSON',
        amount: 10,
        split_with: '{not valid json[',
        category: 'other',
        created_at: '2026-05-01T00:00:00Z',
        paid_by_name: 'alice',
      },
    ];
    const pool = makePool([{ rows }]);
    const store = createExpensesStore(asPool(pool));

    const result = await store.getByCrew('crew-1');
    assert.deepStrictEqual(result[0].split_with, []);
  });

  it('handles null split_with by defaulting to empty array', async () => {
    const rows = [
      {
        id: 'exp-null',
        crew_id: 'crew-1',
        paid_by: 'user-1',
        description: 'Null split',
        amount: 10,
        split_with: null,
        category: 'other',
        created_at: '2026-05-01T00:00:00Z',
        paid_by_name: 'alice',
      },
    ];
    const pool = makePool([{ rows }]);
    const store = createExpensesStore(asPool(pool));

    const result = await store.getByCrew('crew-1');
    assert.deepStrictEqual(result[0].split_with, []);
  });

  it('propagates database errors', async () => {
    const pool = makeErrorPool(new Error('timeout'));
    const store = createExpensesStore(asPool(pool));

    await assert.rejects(() => store.getByCrew('crew-1'), { message: 'timeout' });
  });
});

describe('expenses store — getByCrew() with a deleted payer', { skip }, () => {
  let pool: Pool;
  let stores: ReturnType<typeof createStores>;
  const removeRows = async () => {
    await pool.query("DELETE FROM crews WHERE id LIKE 'deleted-payer-%'");
    await pool.query("DELETE FROM festivals WHERE id LIKE 'deleted-payer-%'");
    await pool.query("DELETE FROM users WHERE id LIKE 'deleted-payer-%'");
  };

  before(async () => {
    await ensureTestSchema(TEST_DATABASE_URL!);
    pool = new Pool({ connectionString: TEST_DATABASE_URL });
    stores = createStores(pool);
    await removeRows();
    // Other suites truncate users, which removes the placeholder migration 116 seeds.
    await pool.query(
      "INSERT INTO users (id, username, display_name, created_at, deleted_at) VALUES ('deleted-user', '[deleted user]', 'Deleted user', NOW(), '9999-12-31T00:00:00Z') ON CONFLICT (id) DO NOTHING",
    );
  });
  after(async () => {
    await removeRows();
    await pool.end();
  });

  for (const [how, remove] of [
    ['soft-deleted', (id: string) => pool.query('UPDATE users SET deleted_at = NOW() WHERE id = $1', [id])],
    ['purged', (id: string) => stores.users.hardDelete(id)],
  ] as const) {
    it(`lists the rows of a ${how} payer without the name or id, and leaves a live payer's row alone`, async () => {
      const prefix = `deleted-payer-${how}`;
      const [alice, gone, crewId] = [`${prefix}-alice`, `${prefix}-gone`, `${prefix}-crew`];
      for (const id of [alice, gone]) await stores.users.create({ id, username: id, passwordHash: 'x' });
      await pool.query("INSERT INTO festivals (id, name) VALUES ($1, 'Deleted payer fest')", [prefix]);
      await stores.crews.create({ id: crewId, festivalId: prefix, name: 'C', createdBy: alice, inviteCode: prefix, maxMembers: 5 });
      const add = (description: string, paidBy: string, createdBy: string | null, splitAmounts: object | null = null) =>
        stores.expenses.create({ crewId, paidBy, createdBy, description, amount: 90, splitWith: [alice, gone], splitAmounts });
      const edit = (row: any, updatedBy: string) =>
        stores.expenses.update(row.id, { ...row, paidBy: row.paid_by, splitWith: row.split_with, updatedBy });
      await add('Gas', gone, gone, { [alice]: 4000, [gone]: 5000 });
      await edit(await add('Food', gone, alice), gone);
      await edit(await add('Ice', gone, null), alice);
      await edit(await add('Tent', alice, gone), gone);
      const list = async () =>
        Object.fromEntries((await stores.expenses.getByCrew(crewId)).map((r: any) => [r.description, r]));

      const stored = await list();
      await remove(gone);
      const listed = await list();

      const hidden = { paid_by: 'deleted-user', paid_by_name: 'Deleted member' };
      assert.deepEqual(listed, {
        Gas: { ...stored.Gas, ...hidden, created_by: 'deleted-user' },
        Food: { ...stored.Food, ...hidden, updated_by: 'deleted-user' },
        Ice: { ...stored.Ice, ...hidden },
        Tent: stored.Tent,
      });
      assert.deepEqual(listed.Gas.split_amounts, { [alice]: 4000, [gone]: 5000 });
      assert.deepEqual([listed.Ice.created_by, listed.Ice.updated_by], [null, alice]);
      assert.equal(listed.Tent.paid_by_name, alice);
    });

    it(`takes the name and id of a ${how} member out of the expense lines in the activity feed`, async () => {
      const prefix = `deleted-payer-${how}-feed`;
      const [alice, gone, crewId] = [`${prefix}-alice`, `${prefix}-gone`, `${prefix}-crew`];
      for (const id of [alice, gone]) await stores.users.create({ id, username: id, passwordHash: 'x' });
      await stores.users.update(gone, { displayName: 'Dana (DJ)' });
      await stores.users.update(alice, { displayName: 'Alice (DJ)' });
      await pool.query("INSERT INTO festivals (id, name) VALUES ($1, 'Deleted payer fest')", [prefix]);
      await stores.crews.create({ id: crewId, festivalId: prefix, name: 'C', createdBy: alice, inviteCode: prefix, maxMembers: 5 });
      await stores.crews.addMember({ crewId, userId: alice, role: 'owner' });
      await stores.crews.addMember({ crewId, userId: gone, role: 'member' });
      const rows: [type: string, before: string, after: string][] = [
        ['expense-added', 'Gas $90.00 (paid by Dana (DJ))', 'Gas $90.00 (paid by a crewmate)'],
        ['expense-added', 'Ice $9.00 (paid by Alice (DJ))', 'Ice $9.00 (paid by Alice (DJ))'],
        ['expense-added', 'Ride to camp $5.00', 'Ride to camp $5.00'],
        ['expense-settled', '$1,200.00 to Dana (DJ)', '$1,200.00 to a crewmate'],
        ['expense_settled', `$12.00 to ${gone}`, '$12.00 to a crewmate'],
        ['expense_settled', `$12.00 to ${alice}`, `$12.00 to ${alice}`],
        ['settlement-undone', `€12.00 to ${gone}`, '€12.00 to a crewmate'],
        ['payment-confirmed', '$12.00 from Dana (DJ)', '$12.00 from a crewmate'],
        ['payment-disputed', '$12.00 from Dana (DJ)', '$12.00 from a crewmate'],
        ['payment-confirmed', '$12.00 from Alice (DJ)', '$12.00 from Alice (DJ)'],
        ['meeting-point-added', '5 to Dana (DJ)', '5 to Dana (DJ)'],
        ['owner-changed', 'Dana (DJ)', 'a crewmate'],
        ['owner-changed', 'Alice (DJ)', 'Alice (DJ)'],
        ['sos_cleared', gone, 'a crewmate'],
        ['sos_cleared', alice, alice],
        [
          'expense-added',
          'Lunch 5.00 (paid by Dana (DJ)) $9.00 (paid by Alice (DJ))',
          'Lunch 5.00 (paid by Dana (DJ)) $9.00 (paid by Alice (DJ))',
        ],
      ];
      for (const [type, detail] of rows) await stores.activity.log({ crewId, userId: alice, type, detail });
      const feed = async () => (await stores.activity.getByCrew(crewId)).items.map((r: any) => `${r.type}: ${r.detail}`).sort();

      assert.deepEqual(await feed(), rows.map(([type, detail]) => `${type}: ${detail}`).sort());
      await remove(gone);
      assert.deepEqual(await feed(), rows.map(([type, , detail]) => `${type}: ${detail}`).sort());
    });
  }
});

// ---------------------------------------------------------------------------
// 3. getById()
// ---------------------------------------------------------------------------
describe('expenses store — getById()', () => {
  it('returns the expense when found', async () => {
    const row = {
      id: 'exp-1',
      crew_id: 'crew-1',
      paid_by: 'user-1',
      description: 'Tickets',
      amount: 100,
      split_with: '[]',
      category: 'tickets',
      created_at: '2026-05-01T00:00:00Z',
    };
    const pool = makePool([{ rows: [row] }]);
    const store = createExpensesStore(asPool(pool));

    const result = await store.getById('exp-1');
    assert.deepStrictEqual(result, row);
    assert.deepStrictEqual(pool.query.mock.calls[0]!.arguments[1], ['exp-1']);
  });

  it('returns null when expense not found', async () => {
    const pool = makePool([{ rows: [] }]);
    const store = createExpensesStore(asPool(pool));

    const result = await store.getById('nonexistent');
    assert.strictEqual(result, null);
  });

  it('propagates database errors', async () => {
    const pool = makeErrorPool(new Error('relation does not exist'));
    const store = createExpensesStore(asPool(pool));

    await assert.rejects(() => store.getById('exp-1'), { message: 'relation does not exist' });
  });
});

// ---------------------------------------------------------------------------
// 4. delete()
// ---------------------------------------------------------------------------
describe('expenses store — delete()', () => {
  it('executes DELETE with the correct expense id', async () => {
    const pool = makePool([{ rows: [] }]);
    const store = createExpensesStore(asPool(pool));

    await store.delete('exp-to-delete');

    assert.strictEqual(pool.query.mock.calls.length, 1);
    const [sql, params] = pool.query.mock.calls[0]!.arguments;
    assert.ok(sql.includes('DELETE FROM crew_expenses'));
    assert.ok(sql.includes('WHERE id = $1'));
    assert.deepStrictEqual(params, ['exp-to-delete']);
  });

  it('does not throw when expense does not exist (no-op)', async () => {
    const pool = makePool([{ rows: [] }]);
    const store = createExpensesStore(asPool(pool));

    await assert.doesNotReject(() => store.delete('nonexistent'));
  });

  it('returns undefined (no return value)', async () => {
    const pool = makePool([{ rows: [] }]);
    const store = createExpensesStore(asPool(pool));

    const result = await store.delete('exp-1');
    assert.strictEqual(result, undefined);
  });

  it('propagates database errors', async () => {
    const pool = makeErrorPool(new Error('permission denied'));
    const store = createExpensesStore(asPool(pool));

    await assert.rejects(() => store.delete('exp-1'), { message: 'permission denied' });
  });
});

// ---------------------------------------------------------------------------
// 5. getBalances() — settlement calculations
// ---------------------------------------------------------------------------
describe('expenses store — getBalances()', () => {
  it('calculates balances for a simple two-person split', async () => {
    // user-1 paid $100, split between user-1 and user-2
    const expenses = [
      {
        id: 'exp-1',
        crew_id: 'crew-1',
        paid_by: 'user-1',
        description: 'Dinner',
        amount: '100.00', // pg returns NUMERIC as a string — must not string-concat
        split_with: '["user-1","user-2"]',
        category: 'food',
        created_at: '2026-05-01T00:00:00Z',
      },
    ];
    const members = [
      { user_id: 'user-1', username: 'alice' },
      { user_id: 'user-2', username: 'bob' },
    ];
    const pool = makePool([{ rows: expenses }, { rows: members }]);
    const store = createExpensesStore(asPool(pool));

    const result = await store.getBalances('crew-1');

    assert.strictEqual(result.length, 2);
    // user-1 paid 100, owes 50 => balance = +50
    const alice = result.find((r) => r.userId === 'user-1');
    assert.strictEqual(alice!.balance, 50);
    assert.strictEqual(alice!.username, 'alice');
    // user-2 paid 0, owes 50 => balance = -50
    const bob = result.find((r) => r.userId === 'user-2');
    assert.strictEqual(bob!.balance, -50);
    assert.strictEqual(bob!.username, 'bob');
  });

  it('splits among all members when splitWith is empty', async () => {
    // user-1 paid $90, split_with is empty => split among all 3 members
    const expenses = [
      {
        id: 'exp-1',
        crew_id: 'crew-1',
        paid_by: 'user-1',
        description: 'Parking',
        amount: '90.00',
        split_with: '[]',
        category: 'transport',
        created_at: '2026-05-01T00:00:00Z',
      },
    ];
    const members = [
      { user_id: 'user-1', username: 'alice' },
      { user_id: 'user-2', username: 'bob' },
      { user_id: 'user-3', username: 'charlie' },
    ];
    const pool = makePool([{ rows: expenses }, { rows: members }]);
    const store = createExpensesStore(asPool(pool));

    const result = await store.getBalances('crew-1');

    // user-1: paid 90, share 30 => +60
    const alice = result.find((r) => r.userId === 'user-1');
    assert.strictEqual(alice!.balance, 60);
    // user-2: paid 0, share 30 => -30
    const bob = result.find((r) => r.userId === 'user-2');
    assert.strictEqual(bob!.balance, -30);
    // user-3: paid 0, share 30 => -30
    const charlie = result.find((r) => r.userId === 'user-3');
    assert.strictEqual(charlie!.balance, -30);
  });

  it('handles multiple expenses from different payers', async () => {
    const expenses = [
      {
        id: 'exp-1',
        crew_id: 'crew-1',
        paid_by: 'user-1',
        description: 'Uber',
        amount: '40.00',
        split_with: '["user-1","user-2"]',
        category: 'transport',
        created_at: '2026-05-01T00:00:00Z',
      },
      {
        id: 'exp-2',
        crew_id: 'crew-1',
        paid_by: 'user-2',
        description: 'Food',
        amount: '60.00',
        split_with: '["user-1","user-2"]',
        category: 'food',
        created_at: '2026-05-02T00:00:00Z',
      },
    ];
    const members = [
      { user_id: 'user-1', username: 'alice' },
      { user_id: 'user-2', username: 'bob' },
    ];
    const pool = makePool([{ rows: expenses }, { rows: members }]);
    const store = createExpensesStore(asPool(pool));

    const result = await store.getBalances('crew-1');

    // user-1: paid 40, share (20 + 30) = 50 => balance = 40 - 50 = -10
    const alice = result.find((r) => r.userId === 'user-1');
    assert.strictEqual(alice!.balance, -10);
    // user-2: paid 60, share (20 + 30) = 50 => balance = 60 - 50 = +10
    const bob = result.find((r) => r.userId === 'user-2');
    assert.strictEqual(bob!.balance, 10);
  });

  it('distributes remainder pennies so an uneven split is exactly zero-sum ($10/3)', async () => {
    const expenses = [
      {
        id: 'exp-1',
        crew_id: 'crew-1',
        paid_by: 'user-1',
        description: 'Snacks',
        amount: '10.00',
        split_with: '["user-1","user-2","user-3"]',
        category: 'food',
        created_at: '2026-05-01T00:00:00Z',
      },
    ];
    const members = [
      { user_id: 'user-1', username: 'alice' },
      { user_id: 'user-2', username: 'bob' },
      { user_id: 'user-3', username: 'charlie' },
    ];
    const pool = makePool([{ rows: expenses }, { rows: members }]);
    const store = createExpensesStore(asPool(pool));

    const result = await store.getBalances('crew-1');
    // 1000c / 3 = 334 + 333 + 333. Payer: +1000 - 334 = +6.66; others -3.33.
    const total = result.reduce((s: number, r) => s + r.balance, 0);
    assert.ok(Math.abs(total) < 1e-9, `balances must be zero-sum, got ${total}`);
    assert.strictEqual(result.find((r) => r.userId === 'user-1')!.balance, 6.66);
    assert.strictEqual(result.find((r) => r.userId === 'user-2')!.balance, -3.33);
    assert.strictEqual(result.find((r) => r.userId === 'user-3')!.balance, -3.33);
  });

  it('returns all zero balances when no expenses exist', async () => {
    const members = [
      { user_id: 'user-1', username: 'alice' },
      { user_id: 'user-2', username: 'bob' },
    ];
    const pool = makePool([{ rows: [] }, { rows: members }]);
    const store = createExpensesStore(asPool(pool));

    const result = await store.getBalances('crew-1');

    assert.strictEqual(result.length, 2);
    assert.strictEqual(result[0]!.balance, 0);
    assert.strictEqual(result[1]!.balance, 0);
  });

  it('returns empty array when crew has no members', async () => {
    const pool = makePool([{ rows: [] }, { rows: [] }]);
    const store = createExpensesStore(asPool(pool));

    const result = await store.getBalances('crew-empty');
    assert.deepStrictEqual(result, []);
  });

  it('handles zero-amount expense without error', async () => {
    const expenses = [
      {
        id: 'exp-zero',
        crew_id: 'crew-1',
        paid_by: 'user-1',
        description: 'Free item',
        amount: 0,
        split_with: '["user-1","user-2"]',
        category: 'other',
        created_at: '2026-05-01T00:00:00Z',
      },
    ];
    const members = [
      { user_id: 'user-1', username: 'alice' },
      { user_id: 'user-2', username: 'bob' },
    ];
    const pool = makePool([{ rows: expenses }, { rows: members }]);
    const store = createExpensesStore(asPool(pool));

    const result = await store.getBalances('crew-1');

    // Zero amount: payer gets +0, each share is 0 => all balances 0
    assert.strictEqual(result[0]!.balance, 0);
    assert.strictEqual(result[1]!.balance, 0);
  });

  it('handles single-member crew (payer is sole member)', async () => {
    const expenses = [
      {
        id: 'exp-solo',
        crew_id: 'crew-1',
        paid_by: 'user-1',
        description: 'Solo expense',
        amount: 50,
        split_with: '["user-1"]',
        category: 'other',
        created_at: '2026-05-01T00:00:00Z',
      },
    ];
    const members = [{ user_id: 'user-1', username: 'alice' }];
    const pool = makePool([{ rows: expenses }, { rows: members }]);
    const store = createExpensesStore(asPool(pool));

    const result = await store.getBalances('crew-1');

    // user-1: paid 50, owes 50 => balance 0
    assert.strictEqual(result.length, 1);
    assert.strictEqual(result[0]!.balance, 0);
    assert.strictEqual(result[0]!.username, 'alice');
  });

  it('rounds balances to 2 decimal places and stays zero-sum on an odd split', async () => {
    // $100 split 3 ways: cent-accurate distribution keeps the ledger zero-sum
    // (the old float math left a stray penny: 66.67 - 33.33 - 33.33 = 0.01).
    const expenses = [
      {
        id: 'exp-round',
        crew_id: 'crew-1',
        paid_by: 'user-1',
        description: 'Odd split',
        amount: '100.00',
        split_with: '["user-1","user-2","user-3"]',
        category: 'other',
        created_at: '2026-05-01T00:00:00Z',
      },
    ];
    const members = [
      { user_id: 'user-1', username: 'alice' },
      { user_id: 'user-2', username: 'bob' },
      { user_id: 'user-3', username: 'charlie' },
    ];
    const pool = makePool([{ rows: expenses }, { rows: members }]);
    const store = createExpensesStore(asPool(pool));

    const result = await store.getBalances('crew-1');

    // 10000c/3 = 3334 + 3333 + 3333. user-1: +10000 - 3334 = +66.66; others -33.33.
    const alice = result.find((r) => r.userId === 'user-1');
    assert.strictEqual(alice!.balance, 66.66);
    const bob = result.find((r) => r.userId === 'user-2');
    assert.strictEqual(bob!.balance, -33.33);
    const charlie = result.find((r) => r.userId === 'user-3');
    assert.strictEqual(charlie!.balance, -33.33);
    const total = result.reduce((s: number, r) => s + r.balance, 0);
    assert.ok(Math.abs(total) < 1e-9, `balances must be zero-sum, got ${total}`);
  });

  it('parses split_with from JSON string in expenses', async () => {
    const expenses = [
      {
        id: 'exp-str',
        crew_id: 'crew-1',
        paid_by: 'user-1',
        description: 'Parsed',
        amount: 80,
        split_with: '["user-1","user-2"]',
        category: 'other',
        created_at: '2026-05-01T00:00:00Z',
      },
    ];
    const members = [
      { user_id: 'user-1', username: 'alice' },
      { user_id: 'user-2', username: 'bob' },
    ];
    const pool = makePool([{ rows: expenses }, { rows: members }]);
    const store = createExpensesStore(asPool(pool));

    const result = await store.getBalances('crew-1');

    // user-1: 80 - 40 = 40
    const alice = result.find((r) => r.userId === 'user-1');
    assert.strictEqual(alice!.balance, 40);
    // user-2: 0 - 40 = -40
    const bob = result.find((r) => r.userId === 'user-2');
    assert.strictEqual(bob!.balance, -40);
  });

  it('falls back to empty split when split_with is malformed JSON', async () => {
    // Malformed JSON => splitWith becomes [] => splits among all members
    const expenses = [
      {
        id: 'exp-bad',
        crew_id: 'crew-1',
        paid_by: 'user-1',
        description: 'Bad split',
        amount: 60,
        split_with: 'not-json!!!',
        category: 'other',
        created_at: '2026-05-01T00:00:00Z',
      },
    ];
    const members = [
      { user_id: 'user-1', username: 'alice' },
      { user_id: 'user-2', username: 'bob' },
    ];
    const pool = makePool([{ rows: expenses }, { rows: members }]);
    const store = createExpensesStore(asPool(pool));

    const result = await store.getBalances('crew-1');

    // Malformed => splitWith=[] => splits among all members (2)
    // user-1: paid 60, share 30 => +30
    const alice = result.find((r) => r.userId === 'user-1');
    assert.strictEqual(alice!.balance, 30);
    // user-2: paid 0, share 30 => -30
    const bob = result.find((r) => r.userId === 'user-2');
    assert.strictEqual(bob!.balance, -30);
  });

  it('skips the whole expense if payer is not a crew member', async () => {
    // Payer user-99 is not in the members list
    const expenses = [
      {
        id: 'exp-ext',
        crew_id: 'crew-1',
        paid_by: 'user-99',
        description: 'External payer',
        amount: 100,
        split_with: '["user-1","user-2"]',
        category: 'other',
        created_at: '2026-05-01T00:00:00Z',
      },
    ];
    const members = [
      { user_id: 'user-1', username: 'alice' },
      { user_id: 'user-2', username: 'bob' },
    ];
    const pool = makePool([{ rows: expenses }, { rows: members }]);
    const store = createExpensesStore(asPool(pool));

    const result = await store.getBalances('crew-1');

    // user-99 has no balance row to credit, so the expense is skipped: nobody
    // is left owing a payer who is gone (crediting no one left the ledger at -100).
    const alice = result.find((r) => r.userId === 'user-1');
    assert.strictEqual(alice!.balance, 0);
    const bob = result.find((r) => r.userId === 'user-2');
    assert.strictEqual(bob!.balance, 0);
  });

  it('redistributes shares for split members not in the crew (zero-sum)', async () => {
    // split_with includes user-99 who is not a crew member; their share must
    // not silently vanish (old behavior left the ledger +$30 non-zero-sum) —
    // it redistributes across the current members.
    const expenses = [
      {
        id: 'exp-ghost',
        crew_id: 'crew-1',
        paid_by: 'user-1',
        description: 'Ghost split',
        amount: '90.00',
        split_with: '["user-1","user-2","user-99"]',
        category: 'other',
        created_at: '2026-05-01T00:00:00Z',
      },
    ];
    const members = [
      { user_id: 'user-1', username: 'alice' },
      { user_id: 'user-2', username: 'bob' },
    ];
    const pool = makePool([{ rows: expenses }, { rows: members }]);
    const store = createExpensesStore(asPool(pool));

    const result = await store.getBalances('crew-1');

    // user-99 dropped; 9000c/2 = 4500 each. user-1: +9000 - 4500 = +45; user-2: -45.
    const alice = result.find((r) => r.userId === 'user-1');
    assert.strictEqual(alice!.balance, 45);
    const bob = result.find((r) => r.userId === 'user-2');
    assert.strictEqual(bob!.balance, -45);
    const total = result.reduce((s: number, r) => s + r.balance, 0);
    assert.ok(Math.abs(total) < 1e-9, `balances must be zero-sum, got ${total}`);
  });

  it('skips an expense whose payer left the crew so the ledger stays zero-sum', async () => {
    const expenses = [
      {
        id: 'exp-gone',
        crew_id: 'crew-1',
        paid_by: 'user-99',
        description: 'Paid by departed',
        amount: '90.01',
        split_with: '["user-1","user-2","user-99"]',
        category: 'other',
        created_at: '2026-05-01T00:00:00Z',
      },
      {
        id: 'exp-kept',
        crew_id: 'crew-1',
        paid_by: 'user-1',
        description: 'Paid by member',
        amount: '10.00',
        split_with: '["user-1","user-2"]',
        category: 'other',
        created_at: '2026-05-02T00:00:00Z',
      },
    ];
    const members = [
      { user_id: 'user-1', username: 'alice' },
      { user_id: 'user-2', username: 'bob' },
    ];
    const store = createExpensesStore(asPool(makePool([{ rows: expenses }, { rows: members }])));

    const result = await store.getBalancesCents('crew-1');

    assert.strictEqual(result.find((r) => r.userId === 'user-1')!.balanceCents, 500);
    assert.strictEqual(result.find((r) => r.userId === 'user-2')!.balanceCents, -500);
    assert.strictEqual(
      result.reduce((s, r) => s + r.balanceCents, 0),
      0,
    );
  });

  it('EXCLUDES planned (budget/forecast) expenses from the balance ledger', async () => {
    // Two rows: one actual ($100), one planned ($1000). The planned row is a
    // forecast and MUST NOT enter the who-owes-whom ledger. The mock pool would
    // happily return both if the query didn't filter — but the store's SQL
    // carries `planned IS NOT TRUE`, and we assert both: the SQL guard AND that
    // only the actual row drives the resulting balances.
    const expenses = [
      {
        id: 'exp-actual',
        crew_id: 'crew-1',
        paid_by: 'user-1',
        description: 'Dinner',
        amount: '100.00',
        split_with: '["user-1","user-2"]',
        category: 'food',
        planned: false,
        created_at: '2026-05-01T00:00:00Z',
      },
    ];
    const members = [
      { user_id: 'user-1', username: 'alice' },
      { user_id: 'user-2', username: 'bob' },
    ];
    const pool = makePool([{ rows: expenses }, { rows: members }]);
    const store = createExpensesStore(asPool(pool));

    const result = await store.getBalances('crew-1');

    // The expenses query must filter out planned rows at the DB level.
    const expSql = norm(pool.query.mock.calls[0]!.arguments[0]);
    assert.ok(expSql.includes('planned IS NOT TRUE'), `expected planned filter in: ${expSql}`);

    // Only the $100 actual expense counts: alice +50, bob -50. A leaked $1000
    // planned row would have made these ±550.
    const alice = result.find((r) => r.userId === 'user-1');
    assert.strictEqual(alice!.balance, 50);
    const bob = result.find((r) => r.userId === 'user-2');
    assert.strictEqual(bob!.balance, -50);
  });

  it('issues the expenses and members queries together, before either resolves', async () => {
    const pending: Array<(value: { rows: unknown[] }) => void> = [];
    const pool = {
      query: mock.fn((_sql: string, _params: unknown[]) => new Promise<{ rows: unknown[] }>((resolve) => pending.push(resolve))),
    };
    const store = createExpensesStore(asPool(pool));

    const result = store.computeBalanceCents('crew-1');
    assert.strictEqual(pool.query.mock.callCount(), 2, 'both reads start without waiting for each other');
    assert.ok(norm(pool.query.mock.calls[0]!.arguments[0]).includes('planned IS NOT TRUE'));
    assert.ok(norm(pool.query.mock.calls[1]!.arguments[0]).includes('crew_members'));

    // Resolve in the reverse order: each result must still land in its own variable.
    pending[1]!({ rows: [{ user_id: 'user-1', username: 'alice' }, { user_id: 'user-2', username: 'bob' }] });
    pending[0]!({
      rows: [
        {
          id: 'e1',
          crew_id: 'crew-1',
          paid_by: 'user-1',
          description: 'Dinner',
          amount: '10.00',
          split_with: '["user-1","user-2"]',
          category: 'food',
          planned: false,
          created_at: '2026-05-01T00:00:00Z',
        },
      ],
    });
    const balances = await result;
    assert.deepStrictEqual(
      balances.map((b) => [b.userId, b.balanceCents]).sort(),
      [['user-1', 500], ['user-2', -500]],
    );
    assert.strictEqual(balances.reduce((sum, b) => sum + b.balanceCents, 0), 0);
  });

  it('makes two SQL queries: expenses then members', async () => {
    const pool = makePool([{ rows: [] }, { rows: [] }]);
    const store = createExpensesStore(asPool(pool));

    await store.getBalances('crew-1');

    assert.strictEqual(pool.query.mock.calls.length, 2);
    const [expSql, expParams] = pool.query.mock.calls[0]!.arguments;
    assert.ok(norm(expSql).includes('FROM crew_expenses'));
    assert.deepStrictEqual(expParams, ['crew-1']);
    const [memSql, memParams] = pool.query.mock.calls[1]!.arguments;
    assert.ok(norm(memSql).includes('FROM crew_members'));
    assert.deepStrictEqual(memParams, ['crew-1']);
  });

  it('propagates database errors', async () => {
    const pool = makeErrorPool(new Error('deadlock detected'));
    const store = createExpensesStore(asPool(pool));

    await assert.rejects(() => store.getBalances('crew-1'), { message: 'deadlock detected' });
  });
});

// ---------------------------------------------------------------------------
// 6. simplifyDebts() — pure greedy min-cash-flow over integer cents
// ---------------------------------------------------------------------------
describe('simplifyDebts()', () => {
  const b = (userId: string, username: string, balanceCents: number): BalanceCents => ({
    userId,
    username,
    balanceCents,
  });

  // Every settlement is a real debtor→creditor transfer with a positive amount,
  // and netting all of them returns each member to zero. This is the invariant
  // the whole feature rests on, so assert it generically.
  function assertResolvesLedger(balances: BalanceCents[]) {
    const settlements = simplifyDebts(balances);
    const net: Record<string, number> = {};
    for (const x of balances) net[x.userId] = x.balanceCents;
    for (const s of settlements) {
      assert.ok(s.amountCents > 0, 'transfer amount must be positive');
      assert.notStrictEqual(s.fromUserId, s.toUserId, 'cannot pay yourself');
      net[s.fromUserId] = (net[s.fromUserId] ?? 0) + s.amountCents; // debtor pays down
      net[s.toUserId] = (net[s.toUserId] ?? 0) - s.amountCents; // creditor receives
    }
    // After applying every transfer, all balances land within a 1-cent rounding
    // tolerance of zero.
    for (const userId of Object.keys(net)) {
      assert.ok(Math.abs(net[userId]!) <= 1, `${userId} not settled: ${net[userId]}`);
    }
    return settlements;
  }

  it('nets a 3-way split to ≤2 transfers, zero-sum, no stray penny', () => {
    // alice fronted everything: +$66.66 (6666c); bob & charlie each owe $33.33.
    const balances = [b('u1', 'alice', 6666), b('u2', 'bob', -3333), b('u3', 'charlie', -3333)];
    const settlements = assertResolvesLedger(balances);

    // N=3 non-zero members ⇒ at most N-1 = 2 transfers.
    assert.ok(settlements.length <= 2, `expected ≤2 transfers, got ${settlements.length}`);
    // Both transfers must flow TO the sole creditor (alice).
    for (const s of settlements) {
      assert.strictEqual(s.toUserId, 'u1');
      assert.strictEqual(s.toName, 'alice');
    }
    // The sum of transfers equals what the debtors owe (6666c), no stray penny.
    const totalMoved = settlements.reduce((sum, s) => sum + s.amountCents, 0);
    assert.strictEqual(totalMoved, 6666);
  });

  it('returns no transfers when everyone is square', () => {
    const settlements = simplifyDebts([b('u1', 'a', 0), b('u2', 'b', 0)]);
    assert.deepStrictEqual(settlements, []);
  });

  it('matches a single debtor to a single creditor', () => {
    const settlements = simplifyDebts([b('u1', 'a', 5000), b('u2', 'b', -5000)]);
    assert.strictEqual(settlements.length, 1);
    assert.deepStrictEqual(
      { from: settlements[0]!.fromUserId, to: settlements[0]!.toUserId, amt: settlements[0]!.amountCents },
      { from: 'u2', to: 'u1', amt: 5000 },
    );
  });

  it('greedily matches largest creditor to largest debtor (≤N-1 transfers)', () => {
    // 2 creditors, 2 debtors. Greedy min-cash-flow yields ≤3 transfers.
    const balances = [b('u1', 'a', 7000), b('u2', 'b', 3000), b('u3', 'c', -6000), b('u4', 'd', -4000)];
    const settlements = assertResolvesLedger(balances);
    assert.ok(settlements.length <= 3, `expected ≤3 transfers, got ${settlements.length}`);
  });

  it('ignores a sub-2-cent rounding residual instead of emitting a phantom transfer', () => {
    // A 1-cent imbalance is a zero-sum rounding artifact, not a real debt.
    const settlements = simplifyDebts([b('u1', 'a', 1), b('u2', 'b', -1)]);
    assert.deepStrictEqual(settlements, []);
  });
});

// ---------------------------------------------------------------------------
// 7. T30 money: uneven shares, edit trail, confirmation, currency, reminders.
// The split fixtures match packages/shared/src/utils/expenseSplit.test.ts
// (expenseShareCents), which mirrors computeBalanceCents on the client.
// ---------------------------------------------------------------------------
describe('expenses store — uneven shares (split_amounts)', () => {
  const memberRows = (ids: string[]) => ids.map((id) => ({ user_id: id, username: id }));
  const byId = (rows: BalanceCents[]) => Object.fromEntries(rows.map((r) => [r.userId, r.balanceCents]));
  const total = (rows: BalanceCents[]) => rows.reduce((sum, r) => sum + r.balanceCents, 0);

  it('charges each person their own share on a 40/60 split', async () => {
    const expenses = [
      { id: 'e1', paid_by: 'a', amount: '100.00', split_with: ['a', 'b'], split_amounts: { a: 4000, b: 6000 } },
    ];
    const store = createExpensesStore(asPool(makePool([{ rows: expenses }, { rows: memberRows(['a', 'b', 'c']) }])));

    assert.deepStrictEqual(byId(await store.getBalancesCents('crew-1')), { a: 6000, b: -6000, c: 0 });
  });

  it('spreads a removed member share over the rest and stays zero-sum', async () => {
    const expenses = [
      {
        id: 'e1',
        paid_by: 'a',
        amount: '10.00',
        split_with: ['a', 'b', 'gone'],
        split_amounts: { a: 500, b: 300, gone: 200 },
      },
      // Odd pool: 101 cents over two people gives the extra cent to the first key.
      {
        id: 'e2',
        paid_by: 'b',
        amount: '3.01',
        split_with: ['a', 'b', 'gone'],
        split_amounts: { a: 100, b: 100, gone: 101 },
      },
    ];
    const store = createExpensesStore(asPool(makePool([{ rows: expenses }, { rows: memberRows(['a', 'b']) }])));

    const rows = await store.getBalancesCents('crew-1');
    // e1: a +1000 - 600, b -400. e2: b +301 - 150, a -151.
    assert.deepStrictEqual(byId(rows), { a: 400 - 151, b: -400 + 151 });
    assert.strictEqual(total(rows), 0);
  });

  it('skips an uneven expense when nobody in the map is still a member', async () => {
    const expenses = [{ id: 'e1', paid_by: 'a', amount: '10.00', split_with: ['x'], split_amounts: { x: 1000 } }];
    const store = createExpensesStore(asPool(makePool([{ rows: expenses }, { rows: memberRows(['a', 'b']) }])));

    assert.deepStrictEqual(byId(await store.getBalancesCents('crew-1')), { a: 0, b: 0 });
  });

  it('falls back to the equal split over the map keys when the map does not add up', async () => {
    const expenses = [
      { id: 'e1', paid_by: 'a', amount: '10.00', split_with: ['a', 'b'], split_amounts: '{"a":100,"b":100}' },
    ];
    const store = createExpensesStore(asPool(makePool([{ rows: expenses }, { rows: memberRows(['a', 'b', 'c']) }])));

    const rows = await store.getBalancesCents('crew-1');
    assert.deepStrictEqual(byId(rows), { a: 500, b: -500, c: 0 });
    assert.strictEqual(total(rows), 0);
  });

  it('getByCrew selects the new columns and parses split_amounts sent as a string', async () => {
    const pool = makePool([{ rows: [{ id: 'e1', split_with: '["a"]', split_amounts: '{"a":1000}' }] }]);
    const store = createExpensesStore(asPool(pool));

    const [row] = await store.getByCrew('crew-1');
    assert.deepStrictEqual(row.split_amounts, { a: 1000 });
    const sql = norm(pool.query.mock.calls[0]!.arguments[0]);
    assert.ok(sql.includes('e.split_amounts, e.created_by, e.updated_by, e.updated_at, e.confirmed_at, e.disputed_at'));
  });
});

// ---------------------------------------------------------------------------
// 8. A person who left moves the others by their own open balance only. One who
// was square moves nobody. More cases are in tests/expenses-leavers.test.ts.
// ---------------------------------------------------------------------------
describe('expenses store — settled members who left', () => {
  type Row = {
    paid_by: string;
    amount: string;
    split_with: string[];
    split_amounts?: Record<string, number>;
    category?: string;
    created_by?: string | null;
  };
  const dollars = (cents: number) => (cents / 100).toFixed(2);
  const spent = (paidBy: string, cents: number, splitWith: string[], splitAmounts?: Record<string, number>): Row => ({
    paid_by: paidBy,
    amount: dollars(cents),
    split_with: splitWith,
    split_amounts: splitAmounts,
    category: 'food',
    created_by: paidBy,
  });
  const paid = (from: string, to: string, cents: number): Row => ({
    paid_by: from,
    amount: dollars(cents),
    split_with: [to],
    category: 'settlement',
    created_by: from,
  });
  // users.hardDelete and retention_cleanup() rewrite paid_by only.
  const hardDeleted = (rows: Row[], id: string) =>
    rows.map((r) => (r.paid_by === id ? { ...r, paid_by: 'deleted-user' } : r));

  const ledger = async (rows: Row[], memberIds: string[]) => {
    const members = memberIds.map((id) => ({ user_id: id, username: id }));
    return createExpensesStore(asPool(makePool([{ rows }, { rows: members }]))).getBalancesCents('crew-1');
  };
  const balances = async (rows: Row[], memberIds: string[]) =>
    Object.fromEntries((await ledger(rows, memberIds)).map((b) => [b.userId, b.balanceCents]));

  const cabin = [spent('a', 9000, ['a', 'b', 'c']), paid('b', 'a', 3000), paid('c', 'a', 3000)];

  it('keeps the plan empty when one of three settled members leaves or is deleted', async () => {
    assert.deepStrictEqual(await balances(cabin, ['a', 'b', 'c']), { a: 0, b: 0, c: 0 });
    for (const rows of [cabin, hardDeleted(cabin, 'c')]) {
      const after = await ledger(rows, ['a', 'b']);
      assert.deepStrictEqual(after.map((b) => b.balanceCents), [0, 0]);
      assert.deepStrictEqual(simplifyDebts(after), []);
    }
  });

  it('keeps an open debt between the others unchanged', async () => {
    const rows = [spent('a', 9000, ['a', 'b', 'c']), paid('c', 'a', 3000)];
    assert.deepStrictEqual(await balances(rows, ['a', 'b']), { a: 3000, b: -3000 });
  });

  it('charges only the new cost when a plan becomes real without the settled leaver it named', async () => {
    const kept = [...cabin, spent('a', 3000, ['a', 'b', 'c'])];
    const dropped = [...cabin, spent('a', 3000, ['a', 'b'])];
    assert.deepStrictEqual(await balances(dropped, ['a', 'b']), { a: 1500, b: -1500 });
    // The edit form and the PUT route drop c. If a row still names c, only c's new share falls on a and b, not the cabin.
    assert.deepStrictEqual(await balances(kept, ['a', 'b']), { a: 1500, b: -1500 });
  });

  it('counts an expense that the settled leaver paid', async () => {
    const rows = [spent('c', 9000, ['a', 'b', 'c']), paid('a', 'c', 3000), paid('b', 'c', 3000)];
    assert.deepStrictEqual(await balances(rows, ['a', 'b']), { a: 0, b: 0 });
  });

  it('keeps balances with two settled leavers, also when both are deleted', async () => {
    const rows = [
      spent('a', 10001, ['c', 'a', 'd', 'b']),
      paid('c', 'a', 2501),
      paid('d', 'a', 2500),
      spent('b', 500, ['a']),
    ];
    const expected = { a: 2000, b: -2000 };
    assert.deepStrictEqual(await balances(rows, ['a', 'b', 'c', 'd']), { ...expected, c: 0, d: 0 });
    assert.deepStrictEqual(await balances(rows, ['a', 'b']), expected);
    assert.deepStrictEqual(await balances(hardDeleted(hardDeleted(rows, 'c'), 'd'), ['a', 'b']), expected);
  });

  it('keeps the uneven share of a settled leaver', async () => {
    const rows = [spent('a', 10001, ['a', 'b', 'c'], { a: 3000, b: 3000, c: 4001 }), paid('c', 'a', 4001)];
    assert.deepStrictEqual(await balances(rows, ['a', 'b']), { a: 3000, b: -3000 });
  });

  it('spreads only the unsettled leaver share when a settled member left too', async () => {
    const people = ['a', 'b', 'c', 'x'];
    const settled = [paid('b', 'a', 3000), paid('c', 'a', 3000)];
    const uneven = { a: 3000, b: 3000, c: 3000, x: 3000 };
    // x never paid 3000: a and b carry it, and c, who paid in full, does not.
    for (const rows of [
      [spent('a', 12000, people), ...settled],
      [spent('a', 12000, people, uneven), ...settled],
    ]) {
      assert.deepStrictEqual(await balances(rows, ['a', 'b']), { a: 1500, b: -1500 });
    }
  });

  it('keeps the payment of a leaver who is square only through another leaver', async () => {
    // c paid a $60: $30 for the cabin and $30 that c owed x. x is gone and still owed, so x's $30 stays with a.
    const rows = [spent('x', 6000, ['x', 'c']), spent('a', 9000, ['a', 'b', 'c']), paid('c', 'a', 6000)];
    assert.deepStrictEqual(await balances(rows, ['a', 'b', 'x']), { a: 0, b: -3000, x: 3000 });
    assert.deepStrictEqual(await balances(rows, ['a', 'b']), { a: 3000, b: -3000 });
  });

  it('counts the payments of a leaver whatever else the data leaves open', async () => {
    // A deleted payer of an ordinary expense is unknown: it could be c. What b owes that payer is no longer owed.
    const treat = { ...spent('deleted-user', 1000, ['b']), created_by: 'c' };
    // An empty split means the whole crew, and nobody recorded whether c was in it.
    const wholeCrew = spent('a', 1000, []);
    assert.deepStrictEqual(await balances([...hardDeleted(cabin, 'c'), treat], ['a', 'b']), { a: 0, b: 0 });
    assert.deepStrictEqual(await balances([...cabin, wholeCrew], ['a', 'b']), { a: 500, b: -500 });
    // c still exists as a payer, so the deleted payer is someone else and c is provably settled.
    assert.deepStrictEqual(await balances([...cabin, treat], ['a', 'b']), { a: 0, b: 0 });
  });

  describe('random ledgers', () => {
    // Park-Miller generator, so a failure names a seed that reproduces it.
    const randomFrom = (seed: number) => {
      let state = seed;
      return (max: number) => {
        state = (state * 48271) % 2147483647;
        return state % max;
      };
    };
    const even = (cents: number, ids: string[]): Array<[string, number]> =>
      ids.map((id, i) => [id, Math.floor(cents / ids.length) + (i < cents % ids.length ? 1 : 0)]);
    const centsOf = (r: Row) => Math.round(Number(r.amount) * 100);

    // The ledger as it was before settled leavers were kept. It ignores everything a leaver paid.
    function oldLedger(rows: Row[], memberIds: string[]) {
      const net = Object.fromEntries(memberIds.map((id) => [id, 0]));
      const isMember = (id: string) => memberIds.includes(id);
      for (const r of rows) {
        const map = r.split_amounts;
        const ids = map ? Object.keys(map) : r.split_with;
        const staying = ids.filter(isMember);
        if (staying.length === 0 || !isMember(r.paid_by)) continue;
        const adds = map && Object.values(map).reduce((s, v) => s + v, 0) === centsOf(r);
        const pool = adds ? ids.filter((id) => !isMember(id)).reduce((s, id) => s + map[id]!, 0) : centsOf(r);
        net[r.paid_by]! += centsOf(r);
        for (const [id, share] of even(pool, staying)) net[id]! -= share + (adds ? map[id]! : 0);
      }
      return net;
    }

    function randomLedger(pick: (max: number) => number) {
      const people = ['a', 'b', 'c', 'd', 'e', 'f'].slice(0, 3 + pick(4));
      const rows = Array.from({ length: 1 + pick(8) }, () => {
        const payer = people[pick(people.length)]!;
        const split = people.filter(() => pick(3) > 0);
        if (split.length === 0) split.push(payer);
        if (pick(4) === 0) return paid(payer, people[pick(people.length)]!, 1 + pick(9000));
        if (pick(2) === 0) return spent(payer, 1 + pick(20000), split);
        const map = Object.fromEntries(split.map((id) => [id, 1 + pick(5000)]));
        const sum = Object.values(map).reduce((s, v) => s + v, 0);
        // One map in five does not add up and falls back to the equal split.
        return spent(payer, pick(5) === 0 ? sum + 1 : sum, split, map);
      });
      return { people, rows, stay: 1 + pick(people.length - 1) };
    }

    it('matches the old ledger exactly when nobody who left had a zero net or had paid part of what they owed', async () => {
      let compared = 0;
      for (let seed = 1; seed <= 9000; seed += 1) {
        const { people, rows, stay } = randomLedger(randomFrom(seed));
        const everyone = oldLedger(rows, people);
        if (people.slice(stay).some((id) => everyone[id] === 0)) continue;
        const paidPart = (id: string) =>
          rows.some((r) => r.paid_by === id && r.split_with.some((other) => other !== id)) &&
          rows.some((r) => r.paid_by !== id && r.split_with.includes(id));
        if (people.slice(stay).some(paidPart)) continue;
        compared += 1;
        const members = people.slice(0, stay);
        assert.deepStrictEqual(await balances(rows, members), oldLedger(rows, members), `seed ${seed}`);
      }
      assert.ok(compared > 1500, `only ${compared} ledgers compared`);
    });

    it('moves no balance when every leaver is settled, and always stays zero-sum in whole cents', async () => {
      for (let seed = 1; seed <= 3000; seed += 1) {
        const pick = randomFrom(seed);
        const { people, rows, stay } = randomLedger(pick);
        const members = people.slice(0, stay);
        const leavers = people.slice(stay);
        const net = oldLedger(rows, people);
        const settleUp = (id: string) => {
          const other = members[pick(stay)]!;
          if (net[id]! < 0) rows.push(paid(id, other, -net[id]!));
          if (net[id]! > 0) rows.push(paid(other, id, net[id]!));
        };

        leavers.slice(1).forEach(settleUp);
        const mixed = await ledger(rows, members);
        assert.ok(mixed.every((b) => Number.isInteger(b.balanceCents)), `seed ${seed}`);
        assert.strictEqual(mixed.reduce((sum, b) => sum + b.balanceCents, 0), 0, `seed ${seed}`);

        settleUp(leavers[0]!);
        const before = oldLedger(rows, people);
        assert.ok(leavers.every((id) => before[id] === 0), `seed ${seed}`);
        assert.deepStrictEqual(
          await balances(rows, members),
          Object.fromEntries(members.map((id) => [id, before[id]])),
          `seed ${seed}`,
        );
      }
    });
  });
});

describe('expenses store — T30 writes', () => {
  it('create stores created_by and the uneven shares as JSON', async () => {
    const pool = makePool([{ rows: [{ id: 'e1' }] }]);
    const store = createExpensesStore(asPool(pool));

    await store.create({
      crewId: 'crew-1',
      paidBy: 'a',
      description: 'Tent',
      amount: 100,
      splitWith: ['a', 'b'],
      createdBy: 'c',
      splitAmounts: { a: 4000, b: 6000 },
    });

    const [sql, params] = pool.query.mock.calls[0]!.arguments;
    assert.ok(sql.includes('created_by, split_amounts'));
    assert.ok(norm(sql).includes('RETURNING id, crew_id, paid_by'));
    assert.ok(sql.includes('disputed_at'));
    assert.strictEqual(params[8], 'c');
    assert.strictEqual(params[9], '{"a":4000,"b":6000}');
  });

  it('create stores null shares and null created_by by default', async () => {
    const pool = makePool([{ rows: [{ id: 'e1' }] }]);
    const store = createExpensesStore(asPool(pool));

    await store.create({ crewId: 'crew-1', paidBy: 'a', description: 'x', amount: 1, splitWith: ['a'] });

    const params = pool.query.mock.calls[0]!.arguments[1];
    assert.strictEqual(params[8], null);
    assert.strictEqual(params[9], null);
  });

  it('update replaces the fields and sets updated_by and updated_at', async () => {
    const pool = makePool([{ rows: [{ id: 'e1', updated_by: 'b' }] }]);
    const store = createExpensesStore(asPool(pool));

    const row = await store.update('e1', {
      paidBy: 'a',
      description: 'Gas',
      amount: 40,
      splitWith: ['a', 'b'],
      splitAmounts: null,
      category: 'transport',
      planned: false,
      updatedBy: 'b',
    });

    assert.deepStrictEqual(row, { id: 'e1', updated_by: 'b' });
    const [sql, params] = pool.query.mock.calls[0]!.arguments;
    const s = norm(sql);
    assert.ok(s.startsWith('UPDATE crew_expenses'));
    assert.ok(s.includes('updated_by = $9'));
    assert.ok(s.includes('updated_at = NOW()'));
    assert.ok(s.includes('WHERE id = $1'));
    assert.deepStrictEqual(params, ['e1', 'a', 'Gas', 40, '["a","b"]', null, 'transport', false, 'b']);
  });

  it('update returns null when the row is gone', async () => {
    const store = createExpensesStore(asPool(makePool([{ rows: [] }])));
    assert.strictEqual(await store.update('e1', { splitWith: [] }), null);
  });

  it('setConfirmation sets one timestamp and clears the other', async () => {
    const pool = makePool([{ rows: [{ id: 'e1' }] }]);
    const store = createExpensesStore(asPool(pool));

    await store.setConfirmation('e1', false);

    const [sql, params] = pool.query.mock.calls[0]!.arguments;
    const s = norm(sql);
    assert.ok(s.includes('confirmed_at = CASE WHEN $2::boolean THEN NOW() ELSE NULL END'));
    assert.ok(s.includes('disputed_at = CASE WHEN $2::boolean THEN NULL ELSE NOW() END'));
    assert.deepStrictEqual(params, ['e1', false]);
  });

  it('getCurrency defaults to USD and returns the stored code', async () => {
    const missing = createExpensesStore(asPool(makePool([{ rows: [] }])));
    assert.strictEqual(await missing.getCurrency('crew-1'), 'USD');

    const pool = makePool([{ rows: [{ currency: 'EUR' }] }]);
    const store = createExpensesStore(asPool(pool));
    assert.strictEqual(await store.getCurrency('crew-1'), 'EUR');
    assert.deepStrictEqual(pool.query.mock.calls[0]!.arguments[1], ['crew-1']);
  });

  it('setCurrency updates the crew row with parameters', async () => {
    const pool = makePool([{ rows: [] }]);
    await createExpensesStore(asPool(pool)).setCurrency('crew-1', 'GBP');

    const [sql, params] = pool.query.mock.calls[0]!.arguments;
    assert.ok(sql.includes('UPDATE crews SET currency = $2 WHERE id = $1'));
    assert.deepStrictEqual(params, ['crew-1', 'GBP']);
  });

  it('recordReminder is true for the first reminder of the UTC day and false after', async () => {
    const pool = makePool([
      { rows: [], rowCount: 1 },
      { rows: [], rowCount: 0 },
    ]);
    const store = createExpensesStore(asPool(pool));

    assert.strictEqual(await store.recordReminder('crew-1', 'a', 'b'), true);
    assert.strictEqual(await store.recordReminder('crew-1', 'a', 'b'), false);
    const [sql, params] = pool.query.mock.calls[0]!.arguments;
    assert.ok(norm(sql).includes('ON CONFLICT DO NOTHING'));
    assert.ok(sql.includes("AT TIME ZONE 'UTC'"));
    assert.deepStrictEqual(params, ['crew-1', 'a', 'b']);
  });
});
