import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { Pool } from 'pg';

import { createIdentitiesStore } from '../lib/db/stores/identities.js';
import createUsersStore, { DELETED_USER_ID } from '../lib/db/stores/users';
import { TEST_DATABASE_URL, skip } from './_test-schema';

// Needs the Docker test DB (port 5433, a *_test database) with migrations applied.

const MIGRATION = path.join(import.meta.dirname, '..', 'migrations', '083_user_identities.sql');

describe('identities store (database)', { skip }, () => {
  let pool: Pool;
  let identities: ReturnType<typeof createIdentitiesStore>;

  const mkUser = (id: string, passwordHash: string | null) =>
    pool.query('INSERT INTO users (id, username, password_hash, created_at) VALUES ($1, $2, $3, NOW())', [
      id,
      id,
      passwordHash,
    ]);

  const cleanup = async () => {
    await pool.query("DELETE FROM users WHERE id LIKE 'idt-test-%'");
    await pool.query("DELETE FROM auth_oauth_states WHERE key_hash LIKE 'idt-test-%'");
  };

  before(async () => {
    pool = new Pool({ connectionString: TEST_DATABASE_URL });
    identities = createIdentitiesStore(pool);
    // Running the migration here also proves it is idempotent: the harness already applied it once.
    const sql = fs.readFileSync(MIGRATION, 'utf8');
    await pool.query(sql);
    await pool.query(sql);
    await cleanup();
    await mkUser('idt-test-a', 'hash');
    await mkUser('idt-test-b', null);
    await mkUser('idt-test-c', null);
  });

  after(async () => {
    await cleanup().catch(() => {});
    await pool.end();
  });

  test('create, find and list never expose the encrypted Apple token', async () => {
    const created = await identities.create({
      userId: 'idt-test-a',
      provider: 'apple',
      subject: 'idt-test-apple-1',
      email: 'x@privaterelay.appleid.com',
      emailVerified: true,
      isPrivateEmail: true,
      appleRefreshTokenEnc: 'v1.sealed',
    });
    assert.equal(created.userId, 'idt-test-a');
    assert.equal(created.isPrivateEmail, true);
    assert.ok(!('appleRefreshTokenEnc' in created));
    const found = await identities.findBySubject('apple', 'idt-test-apple-1');
    assert.equal(found?.id, created.id);
    assert.ok(!('appleRefreshTokenEnc' in (found as object)));
    const listed = await identities.listByUser('idt-test-a');
    assert.deepEqual(
      listed.map((i) => i.provider),
      ['apple'],
    );
    assert.deepEqual(await identities.appleTokensForUser('idt-test-a'), [
      { id: created.id, appleRefreshTokenEnc: 'v1.sealed' },
    ]);
  });

  test('a duplicate (provider, subject) raises 23505', async () => {
    await assert.rejects(
      identities.create({ userId: 'idt-test-b', provider: 'apple', subject: 'idt-test-apple-1' }),
      (err: any) => err.code === '23505',
    );
  });

  test('a duplicate (user_id, provider) raises 23505', async () => {
    await assert.rejects(
      identities.create({ userId: 'idt-test-a', provider: 'apple', subject: 'idt-test-apple-2' }),
      (err: any) => err.code === '23505',
    );
  });

  test('touch stamps last_used_at and only replaces the token when given', async () => {
    const row = await identities.findBySubject('apple', 'idt-test-apple-1');
    await identities.touch(row!.id);
    assert.ok((await identities.findBySubject('apple', 'idt-test-apple-1'))?.lastUsedAt);
    assert.equal((await identities.appleTokensForUser('idt-test-a'))[0]?.appleRefreshTokenEnc, 'v1.sealed');
    await identities.touch(row!.id, 'v1.newer');
    assert.equal((await identities.appleTokensForUser('idt-test-a'))[0]?.appleRefreshTokenEnc, 'v1.newer');
  });

  test('countSignInMethods returns 0, 1 and 2', async () => {
    await identities.create({ userId: 'idt-test-c', provider: 'google', subject: 'idt-test-google-c' });
    const count = async (userId: string) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const n = await identities.countSignInMethods(client, userId);
        await client.query('COMMIT');
        return n;
      } finally {
        client.release();
      }
    };
    assert.equal(await count('idt-test-b'), 0); // no password, no identity
    assert.equal(await count('idt-test-c'), 1); // one identity
    assert.equal(await count('idt-test-a'), 2); // password + Apple
    assert.equal(await count('idt-test-missing'), 0);
  });

  test('deleteForUser returns the row with its encrypted token, then null', async () => {
    const deleted = await identities.deleteForUser('idt-test-a', 'apple');
    assert.equal(deleted?.subject, 'idt-test-apple-1');
    assert.equal(deleted?.appleRefreshTokenEnc, 'v1.newer');
    assert.equal(await identities.deleteForUser('idt-test-a', 'apple'), null);
  });

  test('deleting the user cascades to its identities', async () => {
    await pool.query("DELETE FROM users WHERE id = 'idt-test-c'");
    assert.equal(await identities.findBySubject('google', 'idt-test-google-c'), null);
  });

  describe('Discord sharing consent', () => {
    const shareFlag = async (id: string) =>
      (await pool.query('SELECT share_picks_discord AS f FROM users WHERE id = $1', [id])).rows[0].f;
    const users = () => createUsersStore(pool, { toISOString: (v: any) => (v ? new Date(v).toISOString() : null) });
    const setFlag = (id: string, v: boolean) => pool.query('UPDATE users SET share_picks_discord = $2 WHERE id = $1', [id, v]);

    test('creating a Discord identity resets a stale sharing flag, so consent is per link', async () => {
      await mkUser('idt-test-share-a', null);
      await setFlag('idt-test-share-a', true);
      await identities.create({ userId: 'idt-test-share-a', provider: 'discord', subject: 'idt-test-dc-1' });
      assert.equal(await shareFlag('idt-test-share-a'), false);
    });

    const record = async (id: string) =>
      (await pool.query('SELECT share_picks_discord_at AS at, share_picks_discord_copy_version AS v FROM users WHERE id = $1', [id])).rows[0] as {
        at: Date | null;
        v: string | null;
      };

    test('enabling records when and under which consent version; disabling clears both', async () => {
      await mkUser('idt-test-rec-a', null);
      await identities.create({ userId: 'idt-test-rec-a', provider: 'discord', subject: 'idt-test-dc-rec-a' });
      assert.deepEqual(await record('idt-test-rec-a'), { at: null, v: null }, 'a new link starts with no record');
      const startedAt = Date.now();
      assert.equal(await users().setDiscordSharing('idt-test-rec-a', true, 'v-one'), true);
      const granted = await record('idt-test-rec-a');
      assert.equal(granted.v, 'v-one');
      assert.ok(granted.at && granted.at.getTime() >= startedAt - 5000 && granted.at.getTime() <= Date.now() + 5000);
      assert.equal(await users().setDiscordSharing('idt-test-rec-a', true, 'v-two'), true, 'a second grant replaces the record');
      assert.equal((await record('idt-test-rec-a')).v, 'v-two');
      assert.equal(await users().setDiscordSharing('idt-test-rec-a', false, 'v-two'), true);
      assert.deepEqual(await record('idt-test-rec-a'), { at: null, v: null });
    });

    test('a refused enable (no Discord link) records nothing', async () => {
      await mkUser('idt-test-rec-b', null);
      assert.equal(await users().setDiscordSharing('idt-test-rec-b', true, 'v-one'), false);
      assert.deepEqual(await record('idt-test-rec-b'), { at: null, v: null });
    });

    test('creating a Discord identity clears the record along with the flag', async () => {
      await mkUser('idt-test-rec-c', null);
      await pool.query("UPDATE users SET share_picks_discord = TRUE, share_picks_discord_at = NOW(), share_picks_discord_copy_version = 'old' WHERE id = 'idt-test-rec-c'");
      await identities.create({ userId: 'idt-test-rec-c', provider: 'discord', subject: 'idt-test-dc-rec-c' });
      assert.equal(await shareFlag('idt-test-rec-c'), false);
      assert.deepEqual(await record('idt-test-rec-c'), { at: null, v: null });
    });

    test('creating a Google identity keeps the record', async () => {
      await mkUser('idt-test-rec-d', null);
      await pool.query("UPDATE users SET share_picks_discord = TRUE, share_picks_discord_at = NOW(), share_picks_discord_copy_version = 'keep' WHERE id = 'idt-test-rec-d'");
      await identities.create({ userId: 'idt-test-rec-d', provider: 'google', subject: 'idt-test-g-rec-d' });
      assert.equal((await record('idt-test-rec-d')).v, 'keep');
    });

    test('Stop all sharing (update sharePicksDiscord=false) clears the flag and the record', async () => {
      await mkUser('idt-test-rec-e', null);
      await identities.create({ userId: 'idt-test-rec-e', provider: 'discord', subject: 'idt-test-dc-rec-e' });
      await users().setDiscordSharing('idt-test-rec-e', true, 'v-one');
      const updated = await users().update('idt-test-rec-e', { publicSchedule: false, sharePicksDiscord: false });
      assert.equal(updated.sharePicksDiscord, false);
      assert.deepEqual(await record('idt-test-rec-e'), { at: null, v: null });
    });

    test('soft delete (update deletedAt) clears sharing and its record, and a restore stays off', async () => {
      await mkUser('idt-test-rec-f', null);
      await identities.create({ userId: 'idt-test-rec-f', provider: 'discord', subject: 'idt-test-dc-rec-f' });
      assert.equal(await users().setDiscordSharing('idt-test-rec-f', true, 'v-one'), true);
      await users().update('idt-test-rec-f', { deletedAt: new Date().toISOString() });
      assert.equal(await shareFlag('idt-test-rec-f'), false);
      assert.deepEqual(await record('idt-test-rec-f'), { at: null, v: null });
      await users().reactivate('idt-test-rec-f');
      assert.equal(await shareFlag('idt-test-rec-f'), false, 'stays off after a restore');
    });

    test('findDeletedById returns only a user deleted in the last 30 days, never the placeholder', async () => {
      const deletedDaysAgo = (id: string, days: number) =>
        pool.query("UPDATE users SET deleted_at = NOW() - INTERVAL '1 day' * $2::int WHERE id = $1", [id, days]);
      await mkUser('idt-test-del', null);
      assert.equal(await users().findDeletedById('idt-test-del'), null, 'a live user');
      await deletedDaysAgo('idt-test-del', 29);
      assert.equal((await users().findDeletedById('idt-test-del')).username, 'idt-test-del');
      await deletedDaysAgo('idt-test-del', 31);
      assert.equal(await users().findDeletedById('idt-test-del'), null, 'past the grace window');
      // Other suites truncate users, which removes the placeholder migration 116 seeds.
      await pool.query(
        "INSERT INTO users (id, username, display_name, created_at) VALUES ($1, '[deleted user]', 'Deleted user', NOW()) ON CONFLICT (id) DO NOTHING",
        [DELETED_USER_ID],
      );
      await deletedDaysAgo(DELETED_USER_ID, 1);
      const placeholder = await users().findDeletedById(DELETED_USER_ID);
      // Migration 116 keeps this row out of the purge with a far date; a kept test database needs it back.
      await pool.query("UPDATE users SET deleted_at = '9999-12-31T00:00:00Z' WHERE id = $1", [DELETED_USER_ID]);
      assert.equal(placeholder, null, 'the placeholder');
    });

    test('creating a Google identity leaves the sharing flag alone', async () => {
      await mkUser('idt-test-share-b', null);
      await setFlag('idt-test-share-b', true);
      await identities.create({ userId: 'idt-test-share-b', provider: 'google', subject: 'idt-test-g-1' });
      assert.equal(await shareFlag('idt-test-share-b'), true);
    });

    test('a duplicate Discord link raises 23505 and does not touch the flag', async () => {
      await mkUser('idt-test-share-c', null);
      await mkUser('idt-test-share-d', null);
      await identities.create({ userId: 'idt-test-share-c', provider: 'discord', subject: 'idt-test-dc-2' });
      await setFlag('idt-test-share-d', true);
      await assert.rejects(
        identities.create({ userId: 'idt-test-share-d', provider: 'discord', subject: 'idt-test-dc-2' }),
        (err: any) => err.code === '23505',
      );
      assert.equal(await shareFlag('idt-test-share-d'), true);
    });

    test('setDiscordSharing needs a Discord identity to turn on, and turns off without one', async () => {
      await mkUser('idt-test-share-e', null);
      assert.equal(await users().setDiscordSharing('idt-test-share-e', true, 'v-test'), false);
      assert.equal(await shareFlag('idt-test-share-e'), false);
      await identities.create({ userId: 'idt-test-share-e', provider: 'discord', subject: 'idt-test-dc-3' });
      assert.equal(await users().setDiscordSharing('idt-test-share-e', true, 'v-test'), true);
      assert.equal(await shareFlag('idt-test-share-e'), true);
      assert.equal(await users().setDiscordSharing('idt-test-share-e', false, 'v-test'), true);
      assert.equal(await shareFlag('idt-test-share-e'), false);
      assert.equal(await users().setDiscordSharing('idt-test-share-missing', false, 'v-test'), false);
    });

    test('users.update refuses to turn Discord sharing on, so setDiscordSharing stays the only way', async () => {
      await mkUser('idt-test-share-g', null);
      await identities.create({ userId: 'idt-test-share-g', provider: 'discord', subject: 'idt-test-dc-5' });
      await assert.rejects(() => users().update('idt-test-share-g', { sharePicksDiscord: true }), /setDiscordSharing/);
      assert.equal(await shareFlag('idt-test-share-g'), false);
    });

    test('an enable that waits on a concurrent unlink writes nothing once the unlink commits', async () => {
      await mkUser('idt-test-share-f', null);
      await identities.create({ userId: 'idt-test-share-f', provider: 'discord', subject: 'idt-test-dc-4' });
      const unlink = await pool.connect();
      try {
        // The same steps as DELETE /identities/discord: lock the users row, delete the identity, clear the flag.
        await unlink.query('BEGIN');
        await identities.countSignInMethods(unlink as any, 'idt-test-share-f');
        await identities.deleteForUser('idt-test-share-f', 'discord', unlink as any);
        await unlink.query('UPDATE users SET share_picks_discord = FALSE WHERE id = $1', ['idt-test-share-f']);
        const { rows: [{ pid }] } = await unlink.query('SELECT pg_backend_pid() AS pid');
        const enable = users().setDiscordSharing('idt-test-share-f', true, 'v-test');
        // Commit only once the enable is blocked behind the unlink's row lock, so the test cannot pass without the race.
        let waiting = 0;
        while (waiting === 0) {
          await new Promise((resolve) => setTimeout(resolve, 20));
          const res = await pool.query('SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [pid]);
          waiting = res.rows[0].n;
        }
        await unlink.query('COMMIT');
        assert.equal(await enable, false);
      } finally {
        unlink.release();
      }
      assert.equal(await shareFlag('idt-test-share-f'), false);
    });
  });

  test('takeState returns the payload once, then null', async () => {
    await identities.putState('signup', 'idt-test-s1', { provider: 'google', subject: 's' }, 900);
    assert.deepEqual(await identities.takeState('signup', 'idt-test-s1'), { provider: 'google', subject: 's' });
    assert.equal(await identities.takeState('signup', 'idt-test-s1'), null);
  });

  test('a nonce with no payload is still taken exactly once', async () => {
    await identities.putState('nonce', 'idt-test-n1', null, 600);
    assert.notEqual(await identities.takeState('nonce', 'idt-test-n1'), null);
    assert.equal(await identities.takeState('nonce', 'idt-test-n1'), null);
  });

  test('takeState ignores the wrong kind and expired rows', async () => {
    await identities.putState('nonce', 'idt-test-n2', null, 600);
    assert.equal(await identities.takeState('signup', 'idt-test-n2'), null);
    await pool.query(
      "INSERT INTO auth_oauth_states (key_hash, kind, payload, expires_at) VALUES ('idt-test-old', 'signup', '{}', NOW() - INTERVAL '1 minute')",
    );
    assert.equal(await identities.takeState('signup', 'idt-test-old'), null);
  });

  test('markTokenUsed is true once, then false', async () => {
    const exp = Math.floor(Date.now() / 1000) + 600;
    assert.equal(await identities.markTokenUsed('idt-test-t1', exp), true);
    assert.equal(await identities.markTokenUsed('idt-test-t1', exp), false);
  });

  test('purgeExpiredStates removes only expired rows', async () => {
    assert.ok((await identities.purgeExpiredStates()) >= 1); // idt-test-old
    const { rows } = await pool.query("SELECT key_hash FROM auth_oauth_states WHERE key_hash = 'idt-test-t1'");
    assert.equal(rows.length, 1);
  });
});
