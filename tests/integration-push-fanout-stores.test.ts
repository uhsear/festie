/**
 * The batched store reads and writes behind the push fan-out: notificationCounts.incrementMany and
 * moderation.blockedIdsByBlockers, and notificationLog.insertMany. Real SQL against TEST_DATABASE_URL, because the casts and the
 * ON CONFLICT upsert only show their faults in Postgres. Skips without a test database.
 */

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Pool } from 'pg';

import createNotificationsStore from '../lib/db/stores/notifications.js';
import { createModerationStore } from '../lib/db/stores/moderation.js';
import { ensureTestSchema, TEST_DATABASE_URL, skip } from './_test-schema';

describe('push fan-out stores (database)', { skip }, () => {
  let pool: Pool;
  const run = `pf${Date.now().toString(36)}`;
  const users = ['a', 'b', 'c'].map((n) => `${run}-${n}`);
  const festivalId = `${run}-fest`;

  before(async () => {
    await ensureTestSchema(TEST_DATABASE_URL!);
    pool = new Pool({ connectionString: TEST_DATABASE_URL });
    await pool.query(`INSERT INTO festivals (id, name, time_zone, created_at, updated_at) VALUES ($1, 'F', 'UTC', NOW(), NOW())`, [festivalId]);
    for (const id of users) await pool.query(`INSERT INTO users (id, username, created_at) VALUES ($1, $2, NOW())`, [id, id]);
  });

  after(async () => {
    await pool.query('DELETE FROM notification_log WHERE user_id = ANY($1)', [users]);
    await pool.query('DELETE FROM notification_counts WHERE festival_id = $1', [festivalId]);
    await pool.query('DELETE FROM user_blocks WHERE blocker_id = ANY($1)', [users]);
    await pool.query('DELETE FROM users WHERE id = ANY($1)', [users]);
    await pool.query('DELETE FROM festivals WHERE id = $1', [festivalId]);
    await pool.end();
  });

  const unread = async () =>
    Object.fromEntries((await pool.query('SELECT user_id, unread_updates FROM notification_counts WHERE festival_id = $1', [festivalId])).rows.map((r) => [r.user_id, r.unread_updates]));

  it('incrementMany adds one per user, creates missing rows, and counts a repeated id once', async () => {
    const { notificationCounts } = createNotificationsStore(pool, {});
    await notificationCounts.increment(users[0]!, festivalId, 'updates');
    await notificationCounts.incrementMany([users[0]!, users[1]!, users[1]!, users[2]!], festivalId, 'updates');
    assert.deepEqual(await unread(), { [users[0]!]: 2, [users[1]!]: 1, [users[2]!]: 1 });
    await notificationCounts.incrementMany([], festivalId, 'updates');
    await notificationCounts.incrementMany([users[2]!], festivalId, 'chat');
    assert.deepEqual(await unread(), { [users[0]!]: 2, [users[1]!]: 1, [users[2]!]: 1 }, 'an empty list and a non-update field add nothing');
  });

  it('notificationLog.insertMany writes the same rows as insert, jsonb and nulls included', async () => {
    const { notificationLog } = createNotificationsStore(pool, {});
    const row = (n: number, over: any = {}) => ({
      id: `${run}-log-${n}`, userId: users[n % 3]!, type: 'festival_announcement', title: `t${n}`, body: 'b',
      dataJson: n % 2 ? JSON.stringify({ festivalId, n }) : null, status: 'inbox', platform: 'inbox', errorMessage: null, ...over,
    });
    await notificationLog.insertMany([row(0), row(1), row(2, { status: 'held' })]);
    await notificationLog.insertMany([row(1, { title: 'again' }), row(3)]);
    await notificationLog.insertMany([]);
    const { rows } = await pool.query('SELECT id, user_id, title, data_json, status, platform, error_message FROM notification_log WHERE id LIKE $1 ORDER BY id', [`${run}-log-%`]);
    assert.deepEqual(rows.map((r) => [r.id.slice(-1), r.title, r.status, r.data_json?.n ?? null, r.user_id.slice(-1)]), [
      ['0', 't0', 'inbox', null, 'a'],
      ['1', 't1', 'inbox', 1, 'b'],
      ['2', 't2', 'held', null, 'c'],
      ['3', 't3', 'inbox', 3, 'a'],
    ]);
    assert.ok(rows.every((r) => r.platform === 'inbox' && r.error_message === null));
  });

  it('blockedIdsByBlockers returns each blocker\'s set and an empty set for no blocks', async () => {
    const moderation = createModerationStore(pool);
    await moderation.block(users[0]!, users[1]!);
    await moderation.block(users[0]!, users[2]!);
    await moderation.block(users[1]!, users[2]!);
    const byBlocker = await moderation.blockedIdsByBlockers(users);
    assert.deepEqual([...byBlocker.get(users[0]!)!].sort(), [users[1], users[2]]);
    assert.deepEqual([...byBlocker.get(users[1]!)!], [users[2]]);
    assert.equal(byBlocker.get(users[2]!)!.size, 0);
    assert.equal((await moderation.blockedIdsByBlockers([])).size, 0);
  });
});
