import 'dotenv/config';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { Pool } from 'pg';
import { createStores } from '../lib/db/index.js';
import { TEST_DATABASE_URL, skip } from './_test-schema';

// The newest migration that issues retention_cleanup(), so these tests follow every later re-issue.
const MIGRATIONS = new URL('../migrations/', import.meta.url);
const RETENTION_SQL = fs
  .readdirSync(MIGRATIONS)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => fs.readFileSync(new URL(f, MIGRATIONS), 'utf8'))
  .filter((sql) => sql.includes('CREATE OR REPLACE FUNCTION retention_cleanup()'))
  .at(-1)!;

// Real-DB test (skip-gated like the other integration suites): verifies that
// deleting a user who CREATED a crew transfers ownership to the longest-standing
// remaining member, or deletes the crew only if they were its sole member — for
// BOTH the interactive path (users.hardDelete) and the batch path
// (retention_cleanup(), migration 060). crews.created_by is ON DELETE RESTRICT
// (migration 031), so without this handling the user delete aborts on the FK.

describe('GDPR delete — owned-crew ownership handling', { skip }, () => {
  let pool: Pool;
  let stores: ReturnType<typeof createStores>;

  before(async () => {
    pool = new Pool({ connectionString: TEST_DATABASE_URL });
    stores = createStores(pool);
    // The migration-1xx suites leave their older retention_cleanup() behind on a reused database.
    await pool.query(RETENTION_SQL);
    // Other suites truncate users, which removes the placeholder migration 116 seeds.
    await pool.query(
      "INSERT INTO users (id, username, display_name, created_at, deleted_at) VALUES ('deleted-user', '[deleted user]', 'Deleted user', NOW(), '9999-12-31T00:00:00Z') ON CONFLICT (id) DO NOTHING",
    );
  });

  after(async () => {
    // Festival delete cascades to any surviving crews/members; users are removed
    // by the code under test, but sweep any leftovers on failure paths.
    await pool.query("DELETE FROM crew_members WHERE user_id LIKE 'gdpr-test-%'").catch(() => {});
    await pool.query("DELETE FROM crews WHERE id LIKE 'gdpr-test-%'").catch(() => {});
    await pool.query("DELETE FROM festivals WHERE id LIKE 'gdpr-test-%'").catch(() => {});
    await pool.query("DELETE FROM users WHERE id LIKE 'gdpr-test-%'").catch(() => {});
    await pool.end();
  });

  const mkUser = (id: string) => stores.users.create({ id, username: id, passwordHash: 'x' });
  const mkFestival = (id: string) =>
    pool.query('INSERT INTO festivals (id, name) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, 'GDPR Test Fest']);
  const mkCrew = (id: string, festivalId: string, createdBy: string, reformedFrom: string | null = null) =>
    stores.crews.create({
      id,
      festivalId,
      name: `Crew ${id}`,
      createdBy,
      inviteCode: `${id}-inv`,
      maxMembers: 10,
      reformedFrom,
    });
  const addMember = (crewId: string, userId: string, role: string, joinedAt: string) =>
    pool.query('INSERT INTO crew_members (crew_id, user_id, role, joined_at) VALUES ($1, $2, $3, $4)', [
      crewId,
      userId,
      role,
      joinedAt,
    ]);

  test('hardDelete transfers ownership to the longest-standing remaining member', async () => {
    await mkFestival('gdpr-test-f1');
    await mkUser('gdpr-test-owner');
    await mkUser('gdpr-test-b');
    await mkUser('gdpr-test-c');
    await mkCrew('gdpr-test-crew1', 'gdpr-test-f1', 'gdpr-test-owner');
    await addMember('gdpr-test-crew1', 'gdpr-test-owner', 'owner', '2020-01-01T00:00:00Z');
    await addMember('gdpr-test-crew1', 'gdpr-test-c', 'member', '2020-03-01T00:00:00Z');
    await addMember('gdpr-test-crew1', 'gdpr-test-b', 'member', '2020-02-01T00:00:00Z'); // earliest non-owner

    await stores.users.hardDelete('gdpr-test-owner');

    const { rows } = await pool.query("SELECT created_by FROM crews WHERE id = 'gdpr-test-crew1'");
    assert.equal(rows.length, 1, 'crew with other members survives the owner deletion');
    assert.equal(rows[0].created_by, 'gdpr-test-b', 'ownership goes to the earliest-joined remaining member');
    const { rows: role } = await pool.query(
      "SELECT role FROM crew_members WHERE crew_id = 'gdpr-test-crew1' AND user_id = 'gdpr-test-b'",
    );
    assert.equal(role[0].role, 'owner', 'new owner is promoted in crew_members');
    const { rows: gone } = await pool.query("SELECT 1 FROM users WHERE id = 'gdpr-test-owner'");
    assert.equal(gone.length, 0, 'the user row is actually deleted (no FK abort)');
  });

  test('hardDelete skips soft-deleted members when choosing the heir', async () => {
    await mkFestival('gdpr-test-f5');
    await mkUser('gdpr-test-sd-owner');
    await mkUser('gdpr-test-sd-gone');
    await mkUser('gdpr-test-sd-live');
    await mkCrew('gdpr-test-crew5', 'gdpr-test-f5', 'gdpr-test-sd-owner');
    await addMember('gdpr-test-crew5', 'gdpr-test-sd-owner', 'owner', '2020-01-01T00:00:00Z');
    await addMember('gdpr-test-crew5', 'gdpr-test-sd-gone', 'member', '2020-02-01T00:00:00Z'); // earliest, soft-deleted
    await addMember('gdpr-test-crew5', 'gdpr-test-sd-live', 'member', '2020-03-01T00:00:00Z');
    await pool.query("UPDATE users SET deleted_at = NOW() WHERE id = 'gdpr-test-sd-gone'");

    await stores.users.hardDelete('gdpr-test-sd-owner');

    const { rows } = await pool.query("SELECT created_by FROM crews WHERE id = 'gdpr-test-crew5'");
    assert.equal(rows[0].created_by, 'gdpr-test-sd-live', 'a soft-deleted member never inherits the crew');
  });

  test('hardDelete deletes a crew whose creator was its sole member', async () => {
    await mkFestival('gdpr-test-f2');
    await mkUser('gdpr-test-solo');
    await mkCrew('gdpr-test-crew2', 'gdpr-test-f2', 'gdpr-test-solo');
    await addMember('gdpr-test-crew2', 'gdpr-test-solo', 'owner', '2020-01-01T00:00:00Z');

    await stores.users.hardDelete('gdpr-test-solo');

    const { rows } = await pool.query("SELECT 1 FROM crews WHERE id = 'gdpr-test-crew2'");
    assert.equal(rows.length, 0, 'sole-member crew is deleted with the user');
  });

  test('hardDelete returns the mapped user, so the caller can remove the photo', async () => {
    await mkUser('gdpr-test-photo');
    await stores.users.update('gdpr-test-photo', { avatarKey: 'b'.repeat(24), displayName: 'Dana' });

    const removed = await stores.users.hardDelete('gdpr-test-photo');

    assert.equal(removed.avatarKey, 'b'.repeat(24));
    assert.equal(removed.displayName, 'Dana');
  });

  test('hardDelete and retention_cleanup keep the expenses a deleted user paid', async () => {
    await mkFestival('gdpr-test-f6');
    await mkUser('gdpr-test-px-a');
    await mkUser('gdpr-test-px-b');
    await mkUser('gdpr-test-px-c');
    await mkCrew('gdpr-test-crew6', 'gdpr-test-f6', 'gdpr-test-px-c');
    await addMember('gdpr-test-crew6', 'gdpr-test-px-c', 'owner', '2020-01-01T00:00:00Z');
    const mkExpense = (id: string, paidBy: string) =>
      pool.query(
        "INSERT INTO crew_expenses (id, crew_id, paid_by, description, amount, split_with) VALUES ($1, 'gdpr-test-crew6', $2, 'Food', 10, '[]')",
        [id, paidBy],
      );
    await mkExpense('gdpr-test-exp-a', 'gdpr-test-px-a');
    await mkExpense('gdpr-test-exp-b', 'gdpr-test-px-b');
    await pool.query("UPDATE users SET deleted_at = now() - interval '40 days' WHERE id = 'gdpr-test-px-b'");

    await stores.users.hardDelete('gdpr-test-px-a');
    await pool.query('SELECT retention_cleanup()');

    const { rows } = await pool.query(
      "SELECT id, paid_by FROM crew_expenses WHERE id LIKE 'gdpr-test-exp-%' ORDER BY id",
    );
    assert.deepEqual(
      rows.map((r: any) => r.paid_by),
      ['deleted-user', 'deleted-user'],
      'both paths keep the expense and re-point it at the placeholder',
    );
    const { rows: placeholder } = await pool.query("SELECT 1 FROM users WHERE id = 'deleted-user'");
    assert.equal(placeholder.length, 1, 'retention_cleanup never purges the placeholder user');
    await pool.query("DELETE FROM crews WHERE id = 'gdpr-test-crew6'");
  });

  test('retention_cleanup transfers/deletes owned crews for users soft-deleted > 30 days', async () => {
    await mkFestival('gdpr-test-f3');
    await mkUser('gdpr-test-rc-owner');
    await mkUser('gdpr-test-rc-heir');
    await mkUser('gdpr-test-rc-solo');
    await mkCrew('gdpr-test-crew3', 'gdpr-test-f3', 'gdpr-test-rc-owner');
    await addMember('gdpr-test-crew3', 'gdpr-test-rc-owner', 'owner', '2020-01-01T00:00:00Z');
    await addMember('gdpr-test-crew3', 'gdpr-test-rc-heir', 'member', '2020-02-01T00:00:00Z');
    await mkCrew('gdpr-test-crew4', 'gdpr-test-f3', 'gdpr-test-rc-solo');
    await addMember('gdpr-test-crew4', 'gdpr-test-rc-solo', 'owner', '2020-01-01T00:00:00Z');
    // Purge window: both owners soft-deleted 40 days ago; the heir stays active.
    await pool.query(
      "UPDATE users SET deleted_at = now() - interval '40 days' WHERE id IN ('gdpr-test-rc-owner', 'gdpr-test-rc-solo')",
    );

    await pool.query('SELECT retention_cleanup()');

    const { rows: transferred } = await pool.query("SELECT created_by FROM crews WHERE id = 'gdpr-test-crew3'");
    assert.equal(transferred.length, 1, 'crew with an active member survives the batch purge');
    assert.equal(transferred[0].created_by, 'gdpr-test-rc-heir', 'batch transfers ownership to the active member');
    const { rows: deleted } = await pool.query("SELECT 1 FROM crews WHERE id = 'gdpr-test-crew4'");
    assert.equal(deleted.length, 0, 'sole-owner crew is deleted in the batch purge');
    const { rows: usersGone } = await pool.query(
      "SELECT 1 FROM users WHERE id IN ('gdpr-test-rc-owner', 'gdpr-test-rc-solo')",
    );
    assert.equal(usersGone.length, 0, 'purged users are deleted (retention_cleanup no longer aborts on the crews FK)');
  });

  // Both members of <p>-src reformed it, so the heir may already hold the
  // (created_by, festival_id, reformed_from) key of crews_reform_idem_uidx.
  const purgePaths = {
    hardDelete: (userId: string) => stores.users.hardDelete(userId),
    retention_cleanup: async (userId: string) => {
      await pool.query("UPDATE users SET deleted_at = now() - interval '40 days' WHERE id = $1", [userId]);
      await pool.query('SELECT retention_cleanup()');
    },
  };
  for (const [name, purge] of Object.entries(purgePaths)) {
    const mkReforms = async (p: string, heirFestival: string) => {
      for (const f of ['src', 'next', 'other']) await mkFestival(`${p}-${f}`);
      await mkUser(`${p}-leaver`);
      await mkUser(`${p}-heir`);
      await mkCrew(`${p}-src`, `${p}-src`, `${p}-heir`);
      await mkCrew(`${p}-by-heir`, heirFestival, `${p}-heir`, `${p}-src`);
      await mkCrew(`${p}-by-leaver`, `${p}-next`, `${p}-leaver`, `${p}-src`);
      await addMember(`${p}-by-leaver`, `${p}-leaver`, 'owner', '2020-01-01T00:00:00Z');
      await addMember(`${p}-by-leaver`, `${p}-heir`, 'member', '2020-02-01T00:00:00Z');
    };
    const reforms = async (p: string) =>
      (
        await pool.query('SELECT id, created_by, reformed_from FROM crews WHERE id = ANY ($1) ORDER BY id', [
          [`${p}-by-heir`, `${p}-by-leaver`],
        ])
      ).rows;
    const userGone = async (id: string) =>
      (await pool.query('SELECT 1 FROM users WHERE id = $1', [id])).rows.length === 0;

    test(`${name} hands over a crew whose heir reformed the same source, without its reform link`, async () => {
      const p = `gdpr-test-clash-${name}`;
      await mkReforms(p, `${p}-next`);

      await purge(`${p}-leaver`);

      assert.deepEqual(await reforms(p), [
        { id: `${p}-by-heir`, created_by: `${p}-heir`, reformed_from: `${p}-src` },
        { id: `${p}-by-leaver`, created_by: `${p}-heir`, reformed_from: null },
      ]);
      assert.ok(await userGone(`${p}-leaver`), 'the user row is deleted');
    });

    test(`${name} keeps the reform link when the heir reformed the source for another festival`, async () => {
      const p = `gdpr-test-noclash-${name}`;
      await mkReforms(p, `${p}-other`);

      await purge(`${p}-leaver`);

      assert.deepEqual(await reforms(p), [
        { id: `${p}-by-heir`, created_by: `${p}-heir`, reformed_from: `${p}-src` },
        { id: `${p}-by-leaver`, created_by: `${p}-heir`, reformed_from: `${p}-src` },
      ]);
      assert.ok(await userGone(`${p}-leaver`), 'the user row is deleted');
    });

    test(`${name} takes the purged member's names out of the stored crew activity`, async () => {
      const p = `gdpr-test-names-${name}`;
      const [gone, keep, twin] = [`${p}-gone`, `${p}-keep`, `${p}-twin`];
      await mkFestival(p);
      for (const id of [gone, keep, twin]) await mkUser(id);
      await pool.query("UPDATE users SET display_name = 'Dana (DJ)' WHERE id = ANY ($1)", [[gone, twin]]);
      const [crew, left, twins, stranger] = [`${p}-crew`, `${p}-left`, `${p}-twins`, `${p}-stranger`];
      for (const c of [crew, left, twins, stranger]) {
        await mkCrew(c, p, keep);
        await addMember(c, keep, 'owner', '2020-01-01T00:00:00Z');
      }
      await addMember(crew, gone, 'member', '2020-02-01T00:00:00Z');
      await addMember(twins, gone, 'member', '2020-02-01T00:00:00Z');
      await addMember(twins, twin, 'member', '2020-02-01T00:00:00Z');
      await stores.activity.log({ crewId: left, userId: gone, type: 'member-left' });
      // The fourth value is the text after the purge; a line without one must not change.
      const lines: [crewId: string, type: string, before: string, after?: string][] = [
        [crew, 'expense-added', 'Gas $90.00 (paid by Dana (DJ))', 'Gas $90.00 (paid by a crewmate)'],
        [crew, 'expense-settled', '$1,200.00 to Dana (DJ)', '$1,200.00 to a crewmate'],
        [crew, 'expense_settled', `$12.00 to ${gone}`, '$12.00 to a crewmate'],
        [crew, 'settlement-undone', '$12.00 to Dana (DJ)', '$12.00 to a crewmate'],
        [crew, 'payment-confirmed', '$12.00 from Dana (DJ)', '$12.00 from a crewmate'],
        [crew, 'payment-disputed', '$12.00 from Dana (DJ)', '$12.00 from a crewmate'],
        [crew, 'owner-changed', 'Dana (DJ)', 'a crewmate'],
        [crew, 'sos_cleared', gone, 'a crewmate'],
        [left, 'owner-changed', 'Dana (DJ)', 'a crewmate'],
        [twins, 'sos_cleared', gone, 'a crewmate'],
        // Text a member typed, another name around the same words, and a crew the member was never in.
        [crew, 'expense-added', `Lunch 5.00 (paid by Dana (DJ)) $9.00 (paid by ${keep})`],
        [crew, 'expense-added', 'Gift 5 to Dana (DJ)'],
        [crew, 'expense-edited', 'Refund 5.00 (paid by Dana (DJ))'],
        [crew, 'meeting-point-added', 'Dana (DJ)'],
        [crew, 'payment-confirmed', '$12.00 from 5 to Dana (DJ)'],
        [crew, 'owner-changed', 'Dana (DJ) 2'],
        [stranger, 'owner-changed', 'Dana (DJ)'],
        // The name still belongs to a current member of this crew.
        [twins, 'owner-changed', 'Dana (DJ)'],
      ];
      for (const [crewId, type, detail] of lines) await stores.activity.log({ crewId, userId: keep, type, detail });

      await purge(gone);

      const { rows } = await pool.query(
        'SELECT crew_id, type, detail FROM crew_activity WHERE crew_id = ANY ($1)',
        [[crew, left, twins, stranger]],
      );
      assert.deepEqual(
        rows.map((r: any) => `${r.crew_id} ${r.type}: ${r.detail}`).sort(),
        lines.map(([crewId, type, was, now = was]) => `${crewId} ${type}: ${now}`).sort(),
        "names replaced where a name stands, the member's own lines deleted, all other text untouched",
      );
    });
  }
});

// The avatar orphan sweep in lib/background-tasks.ts deletes any file in the avatar
// directory whose key is not in `users.avatar_key`. It used to build that set
// from getUsers(), which filters `WHERE deleted_at IS NULL`, so a soft-deleted
// account lost its avatar file on the next sweep — within six hours, not at the
// end of the 30-day grace period. Restoring inside the window then pointed at a
// missing file, and packages/mobile/app/privacy.tsx promises the avatar survives
// until day 30. This pins the query the sweep now uses.
describe('avatar orphan sweep — soft-deleted accounts keep their file', { skip }, () => {
  let pool: Pool;
  let stores: ReturnType<typeof createStores>;

  before(async () => {
    pool = new Pool({ connectionString: TEST_DATABASE_URL });
    stores = createStores(pool);
  });

  after(async () => {
    await pool.query("DELETE FROM users WHERE id LIKE 'avatar-sweep-%'").catch(() => {});
    await pool.end();
  });

  test('a soft-deleted user still protects its avatar key', async () => {
    await stores.users.create({ id: 'avatar-sweep-1', username: 'avatar-sweep-1', passwordHash: 'x' });
    await pool.query("UPDATE users SET avatar_key = 'abc123deadbeef' WHERE id = $1", ['avatar-sweep-1']);

    // Exactly the query lib/background-tasks.ts runs to build the valid-key set.
    const live = await pool.query('SELECT avatar_key FROM users WHERE avatar_key IS NOT NULL');
    assert.ok(
      live.rows.some((r: any) => r.avatar_key === 'abc123deadbeef'),
      'active account must protect its avatar',
    );

    await pool.query('UPDATE users SET deleted_at = NOW() WHERE id = $1', ['avatar-sweep-1']);

    const afterSoftDelete = await pool.query('SELECT avatar_key FROM users WHERE avatar_key IS NOT NULL');
    assert.ok(
      afterSoftDelete.rows.some((r: any) => r.avatar_key === 'abc123deadbeef'),
      'soft-deleted account must STILL protect its avatar until the 30-day purge removes the row',
    );

    // And the old behaviour, kept explicit so the regression is unmistakable:
    // the filtered query is what dropped the key early.
    const filtered = await pool.query(
      'SELECT avatar_key FROM users WHERE avatar_key IS NOT NULL AND deleted_at IS NULL',
    );
    assert.ok(
      !filtered.rows.some((r: any) => r.avatar_key === 'abc123deadbeef'),
      'the deleted_at-filtered query is the one that used to orphan the file',
    );
  });
});
