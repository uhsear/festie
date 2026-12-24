import 'dotenv/config';
import assert from 'node:assert/strict';
import { after, before, describe, mock, test } from 'node:test';
import express from 'express';
import request from 'supertest';
import { Pool } from 'pg';
import createAccountRoutes from '../routes/account.js';
import { createStores } from '../lib/db/index.js';
import { accountDeleteSchema } from '../lib/schemas.js';
import { sendSuccess, sendError, ErrorCodes } from '../lib/response.js';
import { ensureTestSchema, TEST_DATABASE_URL, skip } from './_test-schema';

// DELETE /account hands every crew the account owns to another member before it
// soft-deletes the user, so a crew never sits without a visible owner for the
// 30-day grace period (account-30).

const noop = () => {};
const pass = (_req: any, _res: any, next: any) => next();

function buildApp(stores: any, emitter?: any) {
  const deps: any = {
    express,
    config: { NODE_ENV: 'test' },
    log: { info: noop, warn: noop, error: noop, debug: noop },
    userAuth: (req: any, _res: any, next: any) => {
      req.user = { userId: 'owner-a', username: 'owner-a' };
      next();
    },
    handleAvatarUpload: pass,
    requireRecentAuth: pass,
    rateLimit: () => pass,
    validate: () => (req: any, _res: any, next: any) => {
      req.validatedBody = req.body;
      next();
    },
    schemas: {},
    sendSuccess,
    sendError,
    ErrorCodes,
    getUserById: async () => ({ id: 'owner-a', username: 'owner-a', passwordHash: 'h', deletedAt: null }),
    verifyPassword: async () => true,
    invalidateUserSessions: async () => {},
    disconnectUserSockets: noop,
    getRequestIp: () => '127.0.0.1',
    clearUserSessionCookie: noop,
    invalidateUserCache: noop,
    emitter,
    stores: {
      organizations: { lastOwnerOrganizationNames: async () => [] },
      crews: { listByUser: async () => [], handOverOwnedCrews: async () => [] },
      refreshTokens: { revokeAll: async () => {} },
      deviceTokens: { deleteByUser: async () => {} },
      emailTokens: { invalidatePendingEmailChanges: async () => {} },
      profiles: { deleteByUserId: async () => [] },
      ...stores,
    },
  };
  const app = express();
  app.use(express.json());
  app.use('/', createAccountRoutes(deps));
  return app;
}

describe('DELETE /account — crew handover (no database)', () => {
  test('hands crews over before the soft-delete and returns the result', async () => {
    const calls: string[] = [];
    const handOverOwnedCrews = mock.fn(async () => {
      calls.push('handover');
      return [{ crewId: 'c1', newOwnerId: 'member-c' }];
    });
    const app = buildApp({
      crews: { handOverOwnedCrews },
      users: {
        update: async () => {
          calls.push('soft-delete');
        },
      },
    });

    const res = await request(app)
      .delete('/')
      .send({ password: 'pw', crewHandover: [{ crewId: 'c1', newOwnerId: 'member-c' }] });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.handedOver, [{ crewId: 'c1', newOwnerId: 'member-c' }]);
    assert.deepEqual((handOverOwnedCrews.mock.calls as any[])[0].arguments, [
      'owner-a',
      [{ crewId: 'c1', newOwnerId: 'member-c' }],
    ]);
    assert.deepEqual(calls, ['handover', 'soft-delete']);
  });

  test('refuses with LAST_ORG_OWNER while the user is the last owner of an organization', async () => {
    const update = mock.fn(async () => {});
    const app = buildApp({
      organizations: { lastOwnerOrganizationNames: async () => ['Venue X', 'Venue Y'] },
      users: { update },
    });

    const res = await request(app).delete('/').send({ password: 'pw' });

    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'LAST_ORG_OWNER');
    assert.match(res.body.error.message, /Venue X, Venue Y/);
    assert.match(res.body.error.message, /support@festie\.us/);
    assert.equal(update.mock.calls.length, 0);
  });

  test('deletes when the user is not the last owner of any organization', async () => {
    const app = buildApp({
      organizations: { lastOwnerOrganizationNames: async () => [] },
      users: { update: async () => {} },
    });

    const res = await request(app).delete('/').send({ password: 'pw' });

    assert.equal(res.status, 200);
  });

  test('a failed handover deletes nothing', async () => {
    const update = mock.fn(async () => {});
    const app = buildApp({
      crews: {
        handOverOwnedCrews: async () => {
          throw new Error('db down');
        },
      },
      users: { update },
    });

    const res = await request(app).delete('/').send({ password: 'pw' });

    assert.equal(res.status, 500);
    assert.equal(update.mock.calls.length, 0);
  });

  test('tells each crew once, after the delete succeeded, even when a deadlock forced a retry', async () => {
    const calls: any[] = [];
    const errors = [Object.assign(new Error('deadlock detected'), { code: '40P01' })];
    const app = buildApp(
      {
        crews: {
          listByUser: async () => {
            calls.push('list');
            return [{ id: 'c1' }, { id: 'c2' }];
          },
          handOverOwnedCrews: async () => [],
        },
        users: { update: async () => void calls.push('soft-delete') },
        profiles: {
          deleteByUserId: async () => {
            const error = errors.shift();
            if (error) throw error;
            return [];
          },
        },
      },
      { toCrew: (...args: any[]) => void calls.push(args) },
    );

    await request(app).delete('/').send({ password: 'pw' }).expect(200);

    const left = (crewId: string) => [crewId, 'crew:member-left', { crewId, userId: 'owner-a', username: 'owner-a' }];
    assert.deepEqual(calls, ['list', 'soft-delete', 'soft-delete', left('c1'), left('c2')]);
  });

  test('a failed deletion tells no crew', async () => {
    const toCrew = mock.fn();
    const app = buildApp(
      {
        crews: { listByUser: async () => [{ id: 'c1' }], handOverOwnedCrews: async () => [] },
        users: {
          update: async () => {
            throw new Error('db down');
          },
        },
      },
      { toCrew },
    );

    await request(app).delete('/').send({ password: 'pw' }).expect(500);
    assert.equal(toCrew.mock.calls.length, 0);
  });

  test('a failed crew read or a failed announcement does not fail the deletion', async () => {
    const update = mock.fn(async () => {});
    const unreadable = async () => {
      throw new Error('db down');
    };
    const toCrew = mock.fn(() => {
      throw new Error('adapter down');
    });
    const crews = { listByUser: async () => [{ id: 'c1' }, { id: 'c2' }], handOverOwnedCrews: async () => [] };

    const readFails = buildApp({ crews: { ...crews, listByUser: unreadable }, users: { update } }, { toCrew });
    await request(readFails).delete('/').send({ password: 'pw' }).expect(200);
    assert.equal(toCrew.mock.calls.length, 0);

    await request(buildApp({ crews, users: { update } }, { toCrew })).delete('/').send({ password: 'pw' }).expect(200);
    assert.equal(toCrew.mock.calls.length, 2, 'each crew is still tried');
    assert.equal(update.mock.calls.length, 2);
  });

  test('the schema accepts an optional crewHandover of at most 50 entries', () => {
    assert.ok(accountDeleteSchema.safeParse({ password: 'pw' }).success);
    const entry = { crewId: 'c1', newOwnerId: 'u1' };
    assert.ok(accountDeleteSchema.safeParse({ password: 'pw', crewHandover: [entry] }).success);
    assert.ok(!accountDeleteSchema.safeParse({ password: 'pw', crewHandover: Array(51).fill(entry) }).success);
    assert.ok(!accountDeleteSchema.safeParse({ password: 'pw', crewHandover: [{ crewId: '' }] }).success);
  });
});


describe('crews.handOverOwnedCrews (database)', { skip }, () => {
  let pool: Pool;
  let stores: any;
  let n = 0;

  before(async () => {
    await ensureTestSchema(TEST_DATABASE_URL!);
    pool = new Pool({ connectionString: TEST_DATABASE_URL });
    stores = createStores(pool);
    await pool.query("INSERT INTO festivals (id, name) VALUES ('hand-test-f1', 'Handover Fest') ON CONFLICT DO NOTHING");
  });

  after(async () => {
    await pool.query("DELETE FROM crews WHERE id LIKE 'hand-test-%'").catch(() => {});
    await pool.query("DELETE FROM festivals WHERE id LIKE 'hand-test-%'").catch(() => {});
    await pool.query("DELETE FROM users WHERE id LIKE 'hand-test-%'").catch(() => {});
    await pool.end();
  });

  /** A crew owned by A, with B (joined first) and C as members. Returns the ids. */
  async function ownedCrew(memberIds: string[] = ['b', 'c']) {
    n += 1;
    const id = (s: string) => `hand-test-${n}-${s}`;
    for (const u of ['a', ...memberIds]) await stores.users.create({ id: id(u), username: id(u), passwordHash: 'x' });
    await stores.crews.create({
      id: id('crew'),
      festivalId: 'hand-test-f1',
      name: 'Handover crew',
      createdBy: id('a'),
      inviteCode: id('inv'),
      maxMembers: 10,
    });
    const members = [['a', 'owner'], ...memberIds.map((u) => [u, 'member'])];
    for (const [i, [u, role]] of members.entries()) {
      await pool.query(
        "INSERT INTO crew_members (crew_id, user_id, role, joined_at) VALUES ($1, $2, $3, '2020-01-01'::timestamptz + make_interval(days => $4::int))",
        [id('crew'), id(u!), role, i],
      );
    }
    return id;
  }

  async function ownerOf(crewId: string) {
    const crew = await stores.crews.getById(crewId);
    const { rows } = await pool.query("SELECT user_id FROM crew_members WHERE crew_id = $1 AND role = 'owner'", [
      crewId,
    ]);
    return { createdBy: crew.createdBy, owners: rows.map((r: any) => r.user_id) };
  }

  test('with no choice, the first-joined member takes over', async () => {
    const id = await ownedCrew();
    const result = await stores.crews.handOverOwnedCrews(id('a'));
    assert.deepEqual(result, [{ crewId: id('crew'), newOwnerId: id('b') }]);
    assert.deepEqual(await ownerOf(id('crew')), { createdBy: id('b'), owners: [id('b')] });
  });

  test('a valid choice takes over', async () => {
    const id = await ownedCrew();
    await stores.crews.handOverOwnedCrews(id('a'), [{ crewId: id('crew'), newOwnerId: id('c') }]);
    assert.deepEqual(await ownerOf(id('crew')), { createdBy: id('c'), owners: [id('c')] });
  });

  test('a choice that is not a member falls back to the first-joined member', async () => {
    const id = await ownedCrew();
    await stores.crews.handOverOwnedCrews(id('a'), [{ crewId: id('crew'), newOwnerId: 'hand-test-stranger' }]);
    assert.deepEqual(await ownerOf(id('crew')), { createdBy: id('b'), owners: [id('b')] });
  });

  test('a soft-deleted member is skipped', async () => {
    const id = await ownedCrew();
    await pool.query('UPDATE users SET deleted_at = NOW() WHERE id = $1', [id('b')]);
    await stores.crews.handOverOwnedCrews(id('a'));
    assert.deepEqual(await ownerOf(id('crew')), { createdBy: id('c'), owners: [id('c')] });
  });

  test('a crew where the owner is the only member is left alone', async () => {
    const id = await ownedCrew([]);
    assert.deepEqual(await stores.crews.handOverOwnedCrews(id('a')), []);
    assert.deepEqual(await ownerOf(id('crew')), { createdBy: id('a'), owners: [id('a')] });
  });

  test('the new owner can kick after the old owner is soft-deleted', async () => {
    const id = await ownedCrew();
    await stores.crews.handOverOwnedCrews(id('a'));
    await pool.query('UPDATE users SET deleted_at = NOW() WHERE id = $1', [id('a')]);
    const members = await stores.crews.getMembers(id('crew'));
    assert.equal(members.find((m: any) => m.role === 'owner')?.userId, id('b'), 'B is the visible owner');
    assert.equal((await stores.crews.getMember(id('crew'), id('b'))).role, 'owner', 'B passes the owner check');
  });
});

describe('organizations.lastOwnerOrganizationNames (database)', { skip }, () => {
  let pool: Pool;
  let stores: any;

  before(async () => {
    await ensureTestSchema(TEST_DATABASE_URL!);
    pool = new Pool({ connectionString: TEST_DATABASE_URL });
    stores = createStores(pool);
    for (const id of ['lo-a', 'lo-b', 'lo-c']) {
      await pool.query(
        `INSERT INTO users (id, username, password_hash, email, email_verified_at, created_at) VALUES ($1, $2, 'h', $3, NOW(), NOW())
         ON CONFLICT DO NOTHING`,
        [id, id, `${id}@example.test`],
      );
    }
    await pool.query("INSERT INTO organizations (id, name, kind) VALUES ('lo-org-solo', 'Solo Venue', 'venue'), ('lo-org-duo', 'Duo Venue', 'venue') ON CONFLICT DO NOTHING");
    await pool.query(
      `INSERT INTO organization_members (organization_id, user_id, role) VALUES
         ('lo-org-solo', 'lo-a', 'owner'), ('lo-org-duo', 'lo-a', 'owner'), ('lo-org-duo', 'lo-b', 'owner'), ('lo-org-solo', 'lo-c', 'editor')
       ON CONFLICT DO NOTHING`,
    );
  });

  after(async () => {
    await pool.query("DELETE FROM organizations WHERE id IN ('lo-org-solo', 'lo-org-duo')");
    await pool.query("DELETE FROM users WHERE id IN ('lo-a', 'lo-b', 'lo-c')");
    await pool.end();
  });

  test('lists only organizations where the user is the sole active owner', async () => {
    assert.deepEqual(await stores.organizations.lastOwnerOrganizationNames('lo-a'), ['Solo Venue']);
    assert.deepEqual(await stores.organizations.lastOwnerOrganizationNames('lo-b'), []);
    assert.deepEqual(await stores.organizations.lastOwnerOrganizationNames('lo-c'), []);
  });
});
