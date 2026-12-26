import type { TestServer } from './_boot-server';
import { afterEach, describe, test } from 'node:test';
import { createStores } from '../lib/db/index.js';
import { assert, startServer, registerUser, joinFestivalProfile, Pool, TEST_DATABASE_URL } from './_integration-helpers';

const servers: TestServer[] = [];

afterEach(async () => {
  while (servers.length > 0) {
    const server = servers.pop();
    await server?.close();
  }
});

// Alice owns the crew; Bob and Charlie join it. All three are on fest-1.
async function crewOfThree() {
  const server = await startServer();
  servers.push(server);
  const alice = await registerUser(server, 'alice');
  const bob = await registerUser(server, 'bob');
  const charlie = await registerUser(server, 'charlie');
  for (const u of [alice, bob, charlie]) await joinFestivalProfile(server, u.token, 'fest-1');
  const crew = (
    await server.request
      .post('/api/v1/crews')
      .set('x-user-token', alice.token)
      .send({ name: 'Money Crew', festivalId: 'fest-1' })
      .expect(201)
  ).body.data;
  for (const u of [bob, charlie]) {
    await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', u.token)
      .send({ inviteCode: crew.inviteCode })
      .expect(200);
  }
  return { server, crew, alice, bob, charlie };
}

async function plan(server: TestServer, crewId: string, token: string) {
  return (
    await server.request.get(`/api/v1/crews/${crewId}/expenses/settlement-plan`).set('x-user-token', token).expect(200)
  ).body.data;
}

const sumCents = (balances: { balance: number }[]) => balances.reduce((sum, b) => sum + Math.round(b.balance * 100), 0);

describe('Integration — crew money', { concurrency: 1 }, () => {
  test('an uneven expense stays zero-sum after a member leaves', async () => {
    const { server, crew, alice, bob, charlie } = await crewOfThree();
    const ids = [alice.user.id, bob.user.id, charlie.user.id];

    // Charlie logs a $100.01 dinner that Alice paid, split 30.00 / 30.00 / 40.01.
    const created = await server.request
      .post(`/api/v1/crews/${crew.id}/expenses`)
      .set('x-user-token', charlie.token)
      .send({
        description: 'Dinner',
        amount: 100.01,
        splitWith: ids,
        paidBy: alice.user.id,
        shares: [
          { userId: ids[0], cents: 3000 },
          { userId: ids[1], cents: 3000 },
          { userId: ids[2], cents: 4001 },
        ],
      })
      .expect(201);
    assert.equal(created.body.data.paid_by, alice.user.id);
    assert.equal(created.body.data.created_by, charlie.user.id);

    const before = await plan(server, crew.id, alice.token);
    assert.equal(sumCents(before.balances), 0);

    await server.request.delete(`/api/v1/crews/${crew.id}/leave`).set('x-user-token', charlie.token).expect(200);

    const after = await plan(server, crew.id, alice.token);
    assert.equal(after.balances.length, 2);
    assert.equal(sumCents(after.balances), 0);
    // Charlie's 4001 cents are pooled over Alice and Bob as 2001 + 2000. The odd
    // cent goes to the first JSONB key, and JSONB orders keys itself.
    const bobBalance = after.balances.find((b: any) => b.userId === bob.user.id);
    assert.ok([-5000, -5001].includes(Math.round(bobBalance.balance * 100)));
  });

  for (const how of ['leaves', 'is removed', 'is deleted']) {
    test(`the plan stays empty when a settled member ${how}`, async () => {
      const { server, crew, alice, bob, charlie } = await crewOfThree();
      const base = `/api/v1/crews/${crew.id}`;
      await server.request
        .post(`${base}/expenses`)
        .set('x-user-token', alice.token)
        .send({ description: 'Gas', amount: 90, splitWith: [alice, bob, charlie].map((u) => u.user.id) })
        .expect(201);
      for (const u of [bob, charlie]) {
        await server.request
          .post(`${base}/expenses/settle`)
          .set('x-user-token', u.token)
          .send({ toUserId: alice.user.id, amount: 30 })
          .expect(201);
      }
      assert.deepEqual((await plan(server, crew.id, alice.token)).settlements, []);

      if (how === 'leaves') {
        await server.request.delete(`${base}/leave`).set('x-user-token', charlie.token).expect(200);
      } else if (how === 'is removed') {
        await server.request
          .delete(`${base}/members/${charlie.user.id}`)
          .set('x-user-token', alice.token)
          .expect(200);
      } else {
        const pool = new Pool({ connectionString: TEST_DATABASE_URL });
        try {
          // startServer truncates users, which removes the placeholder migration 116 seeds.
          await pool.query(
            "INSERT INTO users (id, username, created_at, deleted_at) VALUES ('deleted-user', '[deleted user]', NOW(), '9999-12-31T00:00:00Z') ON CONFLICT (id) DO NOTHING",
          );
          await createStores(pool).users.hardDelete(charlie.user.id);
        } finally {
          await pool.end();
        }
      }

      const after = await plan(server, crew.id, alice.token);
      assert.deepEqual(after.balances.map((b: any) => b.balance), [0, 0]);
      assert.deepEqual(after.settlements, []);
    });
  }

  test('$1 is forgiven, not the $30 that was paid, and the screen can say whose it was', async () => {
    const { server, crew, alice, bob, charlie } = await crewOfThree();
    const base = `/api/v1/crews/${crew.id}`;
    const splitWith = [alice, bob, charlie].map((u) => u.user.id);
    const send = (path: string, who: typeof alice, body: object) =>
      server.request.post(`${base}/expenses${path}`).set('x-user-token', who.token).send(body).expect(201);
    const nets = async () => {
      const { balances, left } = await plan(server, crew.id, alice.token);
      assert.equal(sumCents(balances), 0);
      return { cents: Object.fromEntries(balances.map((b: any) => [b.userId, Math.round(b.balance * 100)])), left };
    };

    await send('', alice, { description: 'Campsite', amount: 90, splitWith });
    await send('/settle', bob, { toUserId: alice.user.id, amount: 30 });
    await send('', alice, { description: 'Ice', amount: 3, splitWith });
    const before = await nets();
    assert.deepEqual(before.cents, { [alice.user.id]: 3200, [bob.user.id]: -100, [charlie.user.id]: -3100 });
    assert.equal(before.left, undefined);

    await server.request.delete(`${base}/leave`).set('x-user-token', bob.token).expect(200);
    const after = await nets();
    assert.deepEqual(after.cents, { [alice.user.id]: 3150, [charlie.user.id]: -3150 });
    assert.deepEqual(after.left.map((l: any) => [l.userId, l.balance]), [[bob.user.id, -1]]);

    await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', bob.token)
      .send({ inviteCode: crew.inviteCode })
      .expect(200);
    assert.deepEqual(await nets(), before);

    // Bob deletes the account while in the crew, and the account is purged later: the $30 still counts.
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      await pool.query('UPDATE users SET deleted_at = NOW() WHERE id = $1', [bob.user.id]);
      const deleted = await nets();
      assert.deepEqual(deleted.cents, after.cents);
      assert.equal(deleted.left[0].username, 'A deleted member');
      await pool.query(
        "INSERT INTO users (id, username, created_at, deleted_at) VALUES ('deleted-user', '[deleted user]', NOW(), '9999-12-31T00:00:00Z') ON CONFLICT (id) DO NOTHING",
      );
      await createStores(pool).users.hardDelete(bob.user.id);
      assert.deepEqual(await nets(), deleted);
    } finally {
      await pool.end();
    }
  });

  test('two people go in the order of their last exit, whether they left or were removed', async () => {
    const { server, crew, alice, bob, charlie } = await crewOfThree();
    const base = `/api/v1/crews/${crew.id}`;
    const dan = await registerUser(server, 'dan');
    await joinFestivalProfile(server, dan.token, 'fest-1');
    const join = (who: typeof alice) =>
      server.request
        .post('/api/v1/crews/join')
        .set('x-user-token', who.token)
        .send({ inviteCode: crew.inviteCode })
        .expect(200);
    const leave = (who: typeof alice) =>
      server.request.delete(`${base}/leave`).set('x-user-token', who.token).expect(200);
    const send = (path: string, who: typeof alice, body: object) =>
      server.request.post(`${base}/expenses${path}`).set('x-user-token', who.token).send(body).expect(201);
    const money = async () => {
      const { balances, left } = await plan(server, crew.id, alice.token);
      const byId = (list: any[]) => Object.fromEntries(list.map((b) => [b.userId, Math.round(b.balance * 100)]));
      return { balances: byId(balances), left: byId(left) };
    };
    await join(dan);
    // Each share is $30, and Charlie has paid one of his two.
    await send('', alice, { description: 'Tent', amount: 60, splitWith: [bob.user.id, charlie.user.id] });
    await send('', alice, { description: 'Gas', amount: 60, splitWith: [charlie.user.id, dan.user.id] });
    await send('/settle', charlie, { toUserId: alice.user.id, amount: 30 });

    // Bob first: Charlie takes over Bob's $30, so $60 is open when Alice removes him. $20 of it falls on Dan.
    await leave(bob);
    await server.request
      .delete(`${base}/members/${charlie.user.id}`)
      .set('x-user-token', alice.token)
      .expect(200);
    assert.deepEqual(await money(), {
      balances: { [alice.user.id]: 5000, [dan.user.id]: -5000 },
      left: { [bob.user.id]: -3000, [charlie.user.id]: -6000 },
    });

    // Bob comes back and leaves again, so now Charlie went first: his $30 is shared by Bob and Dan.
    await join(bob);
    await leave(bob);
    assert.deepEqual(await money(), {
      balances: { [alice.user.id]: 4500, [dan.user.id]: -4500 },
      left: { [charlie.user.id]: -3000, [bob.user.id]: -4500 },
    });
  });

  test('a purge moves nobody when the purged person had paid for the crew', async () => {
    const { server, crew, alice, bob, charlie } = await crewOfThree();
    const base = `/api/v1/crews/${crew.id}`;
    const send = (path: string, who: typeof alice, body: object) =>
      server.request.post(`${base}/expenses${path}`).set('x-user-token', who.token).send(body).expect(201);
    await send('', bob, { description: 'Cabin', amount: 90, splitWith: [alice, bob, charlie].map((u) => u.user.id) });
    await send('', alice, { description: 'Gas', amount: 120, splitWith: [alice.user.id, bob.user.id] });
    await server.request.delete(`${base}/leave`).set('x-user-token', bob.token).expect(200);
    const before = (await plan(server, crew.id, alice.token)).balances;
    // Bob was square: $60 for the gas against $60 the others owed for the cabin.
    assert.deepEqual(before.map((b: any) => Math.round(b.balance * 100)).sort(), [-3000, 3000]);
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      await pool.query(
        "INSERT INTO users (id, username, created_at, deleted_at) VALUES ('deleted-user', '[deleted user]', NOW(), '9999-12-31T00:00:00Z') ON CONFLICT (id) DO NOTHING",
      );
      await createStores(pool).users.hardDelete(bob.user.id);
    } finally {
      await pool.end();
    }
    assert.deepEqual((await plan(server, crew.id, alice.token)).balances, before);
  });

  test('a purge does not credit the member who wrote down what the purged person paid', async () => {
    const { server, crew, alice, bob, charlie } = await crewOfThree();
    await server.request
      .post(`/api/v1/crews/${crew.id}/expenses`)
      .set('x-user-token', charlie.token)
      .send({
        description: 'Cabin',
        amount: 90,
        paidBy: bob.user.id,
        splitWith: [alice, bob, charlie].map((u) => u.user.id),
      })
      .expect(201);
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      await pool.query(
        "INSERT INTO users (id, username, created_at, deleted_at) VALUES ('deleted-user', '[deleted user]', NOW(), '9999-12-31T00:00:00Z') ON CONFLICT (id) DO NOTHING",
      );
      await createStores(pool).users.hardDelete(bob.user.id);
    } finally {
      await pool.end();
    }
    const { balances, left } = await plan(server, crew.id, alice.token);
    const byId = Object.fromEntries(balances.map((b: any) => [b.userId, Math.round(b.balance * 100)]));
    assert.deepEqual(byId, { [alice.user.id]: 0, [charlie.user.id]: 0 });
    assert.deepEqual(left.map((l: any) => [l.userId, l.balance]), [['deleted-user', 90]]);
  });

  test('the owner can set USD, a member gets 403, and any other currency is refused', async () => {
    const { server, crew, alice, bob } = await crewOfThree();

    assert.equal((await plan(server, crew.id, alice.token)).currency, 'USD');

    await server.request
      .put(`/api/v1/crews/${crew.id}/expenses/currency`)
      .set('x-user-token', bob.token)
      .send({ currency: 'USD' })
      .expect(403);

    await server.request
      .put(`/api/v1/crews/${crew.id}/expenses/currency`)
      .set('x-user-token', alice.token)
      .send({ currency: 'EUR' })
      .expect(400);

    await server.request
      .put(`/api/v1/crews/${crew.id}/expenses/currency`)
      .set('x-user-token', alice.token)
      .send({ currency: 'USD' })
      .expect(200);

    assert.equal((await plan(server, crew.id, bob.token)).currency, 'USD');
  });

  test('settling, undoing and planned rows move the stored ledger and plan', async () => {
    const { server, crew, alice, bob, charlie } = await crewOfThree();
    const ids = [alice.user.id, bob.user.id, charlie.user.id];
    const base = `/api/v1/crews/${crew.id}/expenses`;

    await server.request
      .post(base)
      .set('x-user-token', alice.token)
      .send({ description: 'Cabin', amount: 90, splitWith: ids })
      .expect(201);
    // A planned budget row must never reach the ledger.
    await server.request
      .post(base)
      .set('x-user-token', bob.token)
      .send({ description: 'Forecast', amount: 500, splitWith: ids, planned: true })
      .expect(201);

    const owed = await plan(server, crew.id, alice.token);
    assert.equal(sumCents(owed.balances), 0);
    assert.deepEqual(
      owed.settlements.map((s: any) => [s.fromUserId, s.toUserId, s.amountCents]).sort(),
      [
        [bob.user.id, alice.user.id, 3000],
        [charlie.user.id, alice.user.id, 3000],
      ].sort(),
    );

    const settled = await server.request
      .post(`${base}/settle`)
      .set('x-user-token', bob.token)
      .send({ toUserId: alice.user.id, amount: 30 })
      .expect(201);
    const afterSettle = await plan(server, crew.id, alice.token);
    assert.equal(sumCents(afterSettle.balances), 0);
    assert.deepEqual(
      afterSettle.settlements.map((s: any) => [s.fromUserId, s.toUserId, s.amountCents]),
      [[charlie.user.id, alice.user.id, 3000]],
    );

    await server.request.delete(`${base}/${settled.body.data.id}`).set('x-user-token', bob.token).expect(200);
    const afterUndo = await plan(server, crew.id, alice.token);
    assert.equal(afterUndo.settlements.length, 2);
    assert.equal(sumCents(afterUndo.balances), 0);
  });
});
