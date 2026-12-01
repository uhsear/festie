import 'dotenv/config';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, describe, test } from 'node:test';
import { Pool } from 'pg';
import { ensureTestSchema, TEST_DATABASE_URL, skip } from './_test-schema';
import { createRatingsStore } from '../lib/db/stores/ratings';
import { festivalMapConfigSchema } from '../lib/schemas';
import {
  CREW_FIXES,
  MAP_CONFIG,
  MEETING_POINT,
  PAST_HISTORY,
  PEOPLE,
  STAGES,
  addDays,
  assertStagingDatabase,
  joinPastFestival,
  localNow,
  pastHistory,
  removeDemo,
  seedDemo,
  todaySchedule,
} from '../scripts/staging/seed-demo-festival';

// scripts/staging/seed-demo-festival.ts builds the fictional demo festival on staging.

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

function run(databaseUrl: string | undefined, args: string[] = []) {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.SEED_DATABASE_URL;
  if (databaseUrl) env.SEED_DATABASE_URL = databaseUrl;
  return spawnSync(process.execPath, ['--import', 'tsx/esm', 'scripts/staging/seed-demo-festival.ts', ...args], { cwd: ROOT, encoding: 'utf8', timeout: 60_000, env });
}

describe('seed-demo-festival database guard', () => {
  // The port is closed: a refusal that connects first would fail with ECONNREFUSED instead.
  test('refuses the production database name before connecting', () => {
    const r = run('postgresql://u:p@127.0.0.1:1/festival_planner');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Refusing to seed "festival_planner"/);
  });

  test('refuses every name that does not end in _staging', () => {
    for (const url of ['postgresql://u:p@127.0.0.1:1/festival_planner_prod', 'postgresql://u:p@127.0.0.1:1/festie_test', 'postgresql://u:p@127.0.0.1:1/', 'not a url']) {
      assert.throws(() => assertStagingDatabase(url), /must end in _staging|Refusing/, url);
      const r = run(url);
      assert.equal(r.status, 1, url);
      assert.match(r.stderr, /must end in _staging/, url);
    }
    assert.doesNotThrow(() => assertStagingDatabase('postgresql://u:p@127.0.0.1:1/example_staging'));
  });

  test('refuses to run without SEED_DATABASE_URL, even when DATABASE_URL is set', () => {
    const r = spawnSync(process.execPath, ['--import', 'tsx/esm', 'scripts/staging/seed-demo-festival.ts'], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 60_000,
      env: { ...process.env, SEED_DATABASE_URL: '', DATABASE_URL: 'postgresql://u:p@127.0.0.1:1/x_staging' },
    });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Set SEED_DATABASE_URL/);
  });
});

describe('seed-demo-festival schedule', () => {
  test('places ended, live and imminent sets around the capture minute', () => {
    const now = 12 * 60;
    const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
    const sets = todaySchedule(now).map(([, , s, e]) => [toMin(s), toMin(e)]);
    assert.ok(sets.some(([, e]) => e! <= now), 'an ended set');
    assert.ok(sets.filter(([s, e]) => s! <= now && now < e!).length >= 2, 'live sets');
    assert.ok(sets.some(([s]) => s! > now && s! - now <= 30), 'an imminent set');
    assert.ok(sets.some(([s]) => s! - now > 60), 'a later set');
  });

  test('refuses a window that would cross midnight', () => {
    assert.throws(() => todaySchedule(60), /crosses midnight/);
    assert.throws(() => todaySchedule(23 * 60), /crosses midnight/);
  });

  test('reads the festival-local date and rounds the minute down to 5', () => {
    // 03:07Z in January is 22:07 the evening before in New York.
    assert.deepEqual(localNow(new Date('2026-01-15T03:07:00Z')), { date: '2026-01-14', minute: 22 * 60 + 5 });
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  });
});

describe('seed-demo-festival store-shot data', () => {
  test('every crew member has a plain name that no screen shows as a demo handle', () => {
    const names = PEOPLE.map((p) => p.name);
    assert.deepEqual(names, ['Ava', 'Ben', 'Cleo', 'Mika', 'Tomas']);
    for (const p of PEOPLE) {
      assert.match(p.name, /^[A-Z][a-z]+$/);
      assert.ok(CREW_FIXES[p.key], `${p.name} has a position`);
    }
  });

  test('the site map passes the API schema and holds every pin', () => {
    assert.equal(festivalMapConfigSchema.safeParse(MAP_CONFIG).success, true);
    const [[west, south], [east, north]] = MAP_CONFIG.bounds as [[number, number], [number, number]];
    for (const point of [...STAGES, MEETING_POINT, ...Object.values(CREW_FIXES)]) {
      assert.ok(point.longitude! > west && point.longitude! < east && point.latitude! > south && point.latitude! < north, JSON.stringify(point));
    }
    assert.equal(STAGES.length, 4);
  });

  test('the Wrap history has picks, caught marks and ratings for every member', () => {
    assert.equal(PAST_HISTORY.length, 8);
    assert.equal(PAST_HISTORY.filter((p) => p.priority === 'must').length, 5);
    assert.equal(PAST_HISTORY.filter((p) => p.caught).length, 7);
    assert.deepEqual(PEOPLE.map((_, i) => pastHistory(i).length), [8, 6, 5, 5, 6]);
    assert.ok(PEOPLE.every((_, i) => pastHistory(i).some((p) => p.rating)));
  });
});

describe('seed-demo-festival on the test database', { skip }, () => {
  let pool: Pool;
  const count = async (sql: string) => Number((await pool.query(sql)).rows[0].n);

  before(async () => {
    await ensureTestSchema(TEST_DATABASE_URL!);
    pool = new Pool({ connectionString: TEST_DATABASE_URL });
  });

  after(async () => {
    await removeDemo(pool);
    await pool.end();
  });

  test('seeds the demo festival, rebuilds it on a rerun and leaves no demo rows after removal', async () => {
    const noon = new Date('2026-06-10T16:00:00Z'); // 12:00 in New York
    const first = await seedDemo(pool, noon);
    assert.equal(first.crewMembers, 5);
    assert.equal(await count("SELECT count(*) AS n FROM festival_sets WHERE festival_id = 'demo-hush-harbor' AND start_time IS NULL"), 4);
    assert.equal(await count("SELECT count(*) AS n FROM festival_sets WHERE festival_id = 'demo-moonlit-orchard'"), 18);
    assert.equal(await count("SELECT count(*) AS n FROM crew_members WHERE crew_id = 'demo-crew-orchard'"), 5);
    assert.equal(await count("SELECT count(*) AS n FROM festival_profile_picks WHERE profile_id LIKE 'demo-profile-%' AND profile_id NOT LIKE 'demo-profile-past-%'"), 18);
    assert.equal(await count("SELECT count(*) AS n FROM users WHERE id LIKE 'demo-user-%' AND (username ILIKE 'demo%' OR display_name IS DISTINCT FROM username::text)"), 0);

    await seedDemo(pool, noon);
    assert.equal(await count("SELECT count(*) AS n FROM festival_sets WHERE festival_id = 'demo-moonlit-orchard'"), 18);
    assert.equal(await count("SELECT count(*) AS n FROM users WHERE id LIKE 'demo-user-%'"), 5);
  });

  test('seeds what the Map tab reads: stage pins, a map config, a meeting point and member positions', async () => {
    await seedDemo(pool, new Date('2026-06-10T16:02:00Z'));
    assert.equal(await count("SELECT count(*) AS n FROM festival_stages WHERE festival_id = 'demo-moonlit-orchard' AND latitude IS NOT NULL AND longitude IS NOT NULL"), 4);
    assert.equal(await count("SELECT count(*) AS n FROM festivals WHERE id = 'demo-moonlit-orchard' AND map_config->>'version' = '1' AND latitude IS NOT NULL"), 1);
    assert.equal(await count("SELECT count(*) AS n FROM festivals WHERE id = 'demo-hush-harbor' AND map_config IS NULL"), 1);
    const { rows } = await pool.query("SELECT latitude, longitude, meet_at FROM crew_meeting_points WHERE crew_id = 'demo-crew-orchard' AND active");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].latitude, MEETING_POINT.latitude);
    assert.equal(rows[0].meet_at.toISOString(), '2026-06-10T17:00:00.000Z');
    assert.equal(await count("SELECT count(*) AS n FROM crew_member_status WHERE crew_id = 'demo-crew-orchard' AND latitude IS NOT NULL AND location_captured_at IS NOT NULL"), 5);
  });

  test('seeds an ended festival whose Wrap queries return real numbers', async () => {
    await seedDemo(pool, new Date('2026-06-10T16:00:00Z'));
    const past = 'demo-parkade-weekender';
    assert.equal(await count(`SELECT count(*) AS n FROM festival_days WHERE festival_id = '${past}' AND date < '2026-06-10'`), 2);
    const ratings = createRatingsStore(pool);
    assert.deepEqual(await ratings.getWrapStats('demo-user-ava', past), { totalRated: 7, avgRating: 4.3, stagesVisited: 3, daysAttended: 2, totalHours: 8 });
    const planned = await ratings.getPlannedForWrap('demo-user-ava', past, 'demo-crew-parkade');
    assert.equal(planned.length, 8);
    assert.equal(planned.filter((s: any) => s.caught === true).length, 7);
    assert.ok(planned.filter((s: any) => s.crewAlso >= 1).length >= 5, 'the crew agreed on sets');
    const crewWrap = await ratings.getCrewWrap('demo-crew-parkade', past, {});
    assert.equal(crewWrap.members.length, 5);
    assert.equal(await count("SELECT count(*) AS n FROM crew_expenses WHERE crew_id = 'demo-crew-parkade'"), 3);
  });

  test('a signed-in account joins the ended festival, and removal clears its rows but keeps the account', async () => {
    await seedDemo(pool, new Date('2026-06-10T16:00:00Z'));
    await pool.query("INSERT INTO users (id, username, created_at) VALUES ('seedtest-riley', 'seedtest_riley', now())");
    try {
      await joinPastFestival(pool, 'seedtest-riley', 'Riley');
      const stats = await createRatingsStore(pool).getWrapStats('seedtest-riley', 'demo-parkade-weekender');
      assert.equal(stats.totalRated, 7);
      await removeDemo(pool);
      assert.equal(await count("SELECT count(*) AS n FROM festival_profiles WHERE user_id = 'seedtest-riley'"), 0);
      assert.equal(await count("SELECT count(*) AS n FROM set_caught WHERE user_id = 'seedtest-riley'"), 0);
      assert.equal(await count("SELECT count(*) AS n FROM users WHERE id = 'seedtest-riley'"), 1);
    } finally {
      await pool.query("DELETE FROM users WHERE id = 'seedtest-riley'");
    }
  });

  test('refuses to seed over a real account that holds a demo name, and keeps the demo rows', async () => {
    await seedDemo(pool, new Date('2026-06-10T16:00:00Z'));
    await removeDemo(pool);
    await pool.query("INSERT INTO users (id, username, created_at) VALUES ('seedtest-ben', 'BEN', now())");
    try {
      await assert.rejects(seedDemo(pool, new Date('2026-06-10T16:00:00Z')), /"BEN" belongs to an account that is not a demo account/);
      assert.equal(await count("SELECT count(*) AS n FROM festivals WHERE id LIKE 'demo-%'"), 0);
    } finally {
      await pool.query("DELETE FROM users WHERE id = 'seedtest-ben'");
    }
  });

  test('removal succeeds after a demo user signed in and created rows', async () => {
    await seedDemo(pool, new Date('2026-06-10T16:00:00Z'));
    await pool.query("INSERT INTO user_sessions (token, user_id) VALUES ('demo-test-token', 'demo-user-ava')");
    await removeDemo(pool);
    assert.equal(await count("SELECT count(*) AS n FROM users WHERE id LIKE 'demo-user-%'"), 0);
    assert.equal(await count("SELECT count(*) AS n FROM user_sessions WHERE token = 'demo-test-token'"), 0);
  });

  test('a failed rebuild rolls back the delete and keeps the demo rows', async () => {
    const noon = new Date('2026-06-10T16:00:00Z');
    await seedDemo(pool, noon);
    const failing = {
      connect: async () => {
        const client = await pool.connect();
        const query = client.query.bind(client) as (...args: unknown[]) => Promise<unknown>;
        (client as any).query = (sql: unknown, ...rest: unknown[]) =>
          typeof sql === 'string' && /INSERT INTO\s+festival_sets/.test(sql) ? Promise.reject(new Error('insert failed')) : query(sql, ...rest);
        return client;
      },
    } as unknown as Pool;
    await assert.rejects(seedDemo(failing, noon), /insert failed/);
    assert.equal(await count("SELECT count(*) AS n FROM festival_sets WHERE festival_id = 'demo-moonlit-orchard'"), 18);
  });

  test('removal deletes every demo row and no other user', async () => {
    const others = await count("SELECT count(*) AS n FROM users WHERE id NOT LIKE 'demo-user-%'");
    await removeDemo(pool);
    assert.equal(await count("SELECT count(*) AS n FROM users WHERE id LIKE 'demo-user-%'"), 0);
    assert.equal(await count("SELECT count(*) AS n FROM festivals WHERE id LIKE 'demo-%'"), 0);
    assert.equal(await count("SELECT count(*) AS n FROM crews WHERE id LIKE 'demo-%'"), 0);
    assert.equal(await count("SELECT count(*) AS n FROM users WHERE id NOT LIKE 'demo-user-%'"), others);
  });
});
