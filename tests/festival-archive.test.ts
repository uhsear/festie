import 'dotenv/config';
/**
 * Archived festivals: kept for good, hidden from the main list, read-only (migration 130).
 * Covers the auto-archive job, retention survival, the admin routes, the list and detail reads, and the 409 on
 * writes. Runs the real app on the throwaway test database.
 */

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { Pool } from 'pg';
import createAuditStore from '../lib/db/stores/audit';
import { autoArchivePastFestivals, festivalEndMs } from '../lib/festival-archive';
import { lookupFor } from '../lib/archived-guard';
import { skip } from './_test-schema';
import { pollAuditRows } from './_audit-rows';

const h: any = skip ? null : await import('./_integration-helpers');
const o: any = skip ? null : await import('./_organizer-helpers');

const DAY = 24 * 60 * 60 * 1000;
const isoDate = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY).toISOString().slice(0, 10);

describe('festivalEndMs', () => {
  test('a day ends at 06:00 the next calendar day, in the festival zone', () => {
    assert.equal(festivalEndMs('2026-06-06', 'UTC'), Date.UTC(2026, 5, 7, 6, 0, 0));
    // New York is UTC-4 in June, so 06:00 local is 10:00 UTC.
    assert.equal(festivalEndMs('2026-06-06', 'America/New_York'), Date.UTC(2026, 5, 7, 10, 0, 0));
  });
  test('a bad zone falls back to UTC and a bad date is null', () => {
    assert.equal(festivalEndMs('2026-06-06', 'Not/AZone'), Date.UTC(2026, 5, 7, 6, 0, 0));
    assert.equal(festivalEndMs('', 'UTC'), null);
    assert.equal(festivalEndMs('June 6', 'UTC'), null);
  });
});

describe('archived guard lookup', () => {
  test('finds the festival from the path or the body', () => {
    assert.equal(lookupFor('PUT', '/manage/festivals/f1', {})?.param, 'f1');
    assert.equal(lookupFor('POST', '/crews', { festivalId: 'f2' })?.param, 'f2');
    assert.equal(lookupFor('POST', '/crews/join', { inviteCode: 'abcd12' })?.param, 'ABCD12');
    assert.equal(lookupFor('POST', '/crews/c1/polls', {})?.param, 'c1');
    assert.equal(lookupFor('POST', '/profiles', { festivalId: 'f3' })?.param, 'f3');
    assert.equal(lookupFor('PUT', '/profiles/p1', {})?.param, 'p1');
    assert.equal(lookupFor('DELETE', '/ratings/s1', {})?.param, 's1');
    assert.equal(lookupFor('POST', '/auth/login', {}), null);
  });

  test('matches the way Express routes: any case, percent-encoded ids, an encoded join', () => {
    assert.equal(lookupFor('POST', '/crews/%63rew-1/polls', {})?.param, 'crew-1');
    assert.equal(lookupFor('POST', '/Crews/c1/polls', {})?.param, 'c1');
    assert.equal(lookupFor('PUT', '/Profiles/p1', {})?.param, 'p1');
    assert.equal(lookupFor('PUT', '/MANAGE/Festivals/%66-1', {})?.param, 'f-1');
    assert.equal(lookupFor('DELETE', '/RATINGS/s%31', {})?.param, 's1');
    assert.equal(lookupFor('POST', '/crews/%4AOIN', { inviteCode: 'abcd12' })?.param, 'ABCD12');
    assert.equal(lookupFor('POST', '/crews/%E0%A4%A/polls', {}), null, 'a bad escape finds nothing: the route answers 400');
  });

  test('a reform checks the target festival, because it only reads the source crew', () => {
    const body = { targetFestivalId: 'f-next' };
    const target = lookupFor('POST', '/crews/c1/reform', body);
    assert.equal(target?.param, 'f-next');
    assert.equal(target?.sql, lookupFor('POST', '/crews', { festivalId: 'f-next' })?.sql, 'looked up as a festival, not as a crew');
    assert.equal(lookupFor('POST', '/Crews/c1/Reform/', body)?.param, 'f-next');
    // The route trims the id, so the guard must check the same festival.
    assert.equal(lookupFor('POST', '/crews/c1/reform', { targetFestivalId: ' f-next ' })?.param, 'f-next');
  });

  test('a reform without a usable target, or any other method or path, still checks the source crew', () => {
    const source = lookupFor('POST', '/crews/c1/polls', {});
    for (const targetFestivalId of [undefined, null, '', '  ', 7, ['f-next'], { id: 'f-next' }, 'f next', "f'--"]) {
      assert.deepEqual(lookupFor('POST', '/crews/c1/reform', { targetFestivalId }), source, JSON.stringify(targetFestivalId));
    }
    assert.deepEqual(lookupFor('POST', '/crews/c1/reform', undefined), source);
    const body = { targetFestivalId: 'f-next' };
    assert.deepEqual(lookupFor('PUT', '/crews/c1/reform', body), source);
    for (const path of ['/crews/c1', '/crews/c1/polls', '/crews/c1/reform/x', '/crews/c1/reformed', '/crews/c1/polls/reform']) {
      assert.deepEqual(lookupFor('POST', path, body), source, path);
    }
  });
});

describe('archived festivals', { skip }, () => {
  let server: any;
  let pool: Pool;
  let adminToken: string;
  let alice: any;
  let owner: any;

  const sql = (text: string, params: unknown[] = []) => pool.query(text, params);
  const asAdmin = () => o.as(server, adminToken);
  const asAlice = () => o.as(server, alice.token);
  const FESTIVAL = 'fest-1';

  async function seedDated(id: string, lastDayOffset: number, opts: { published?: boolean; exempt?: boolean; deleted?: boolean; zone?: string } = {}) {
    const { published = true, exempt = false, deleted = false, zone = 'UTC' } = opts;
    await sql(
      `INSERT INTO festivals (id, name, location, created_at, updated_at, published_at, archive_exempt, deleted_at, time_zone, slug)
       VALUES ($1, $2, 'Grounds', NOW(), NOW(), ${published ? 'NOW()' : 'NULL'}, $3, ${deleted ? 'NOW()' : 'NULL'}, $4, $5)`,
      [id, `Fest ${id}`, exempt, zone, `slug-${id}`],
    );
    await sql('INSERT INTO festival_days (festival_id, day_index, label, date) VALUES ($1, 0, $2, $3)', [id, 'Day', isoDate(lastDayOffset)]);
  }

  const archivedAt = async (id: string) => (await sql('SELECT archived_at FROM festivals WHERE id = $1', [id])).rows[0]?.archived_at ?? null;
  const quietLog = { warn: () => {}, info: () => {} };
  const runJob = (graceDays = 30) =>
    autoArchivePastFestivals({ pool: pool as any, auditLog: createAuditStore(pool, {}), log: quietLog, graceDays });

  before(async () => {
    // fest-1 (from the fixture) is the festival the API tests archive; it is published, exempt from the job (its dates are past) and owned by an organization
    // before the app starts, so the festival cache holds it.
    server = await h.startServer({ AUTH_RATE_LIMIT_MAX: 1000, ORGANIZER_PLATFORM_ENABLED: 'true' }, async () => {
      await h.truncateAllTables(h.TEST_DATABASE_URL);
      await h.seedTestData(h.TEST_DATABASE_URL);
      const setup = new Pool({ connectionString: h.TEST_DATABASE_URL });
      try {
        await setup.query(`INSERT INTO organizations (id, name, kind, status) VALUES ('org-arch', 'Org arch', 'venue', 'active')`);
        await setup.query(`UPDATE festivals SET published_at = NOW(), organization_id = 'org-arch', slug = 'fest-one', archive_exempt = TRUE WHERE id = $1`, [FESTIVAL]);
      } finally {
        await setup.end();
      }
    });
    pool = new Pool({ connectionString: server.databaseUrl });
    adminToken = await h.loginAdmin(server);
    alice = await o.makeUser(server, `alice-${Date.now()}`);
    owner = await o.makeUser(server, `owner-${Date.now()}`);
    await o.addMember(server, 'org-arch', owner.id, 'owner');
  });

  after(async () => {
    await pool?.end();
    await server?.close();
  });

  test('the job archives past grace, leaves inside grace, future, drafts, deleted and exempt festivals, and is idempotent', async () => {
    await seedDated('arch-old', -60);
    await seedDated('arch-inside', -5);
    await seedDated('arch-future', 20);
    await seedDated('arch-draft', -60, { published: false });
    await seedDated('arch-deleted', -60, { deleted: true });
    await seedDated('arch-exempt', -60, { exempt: true });
    const run = runJob;
    const first = await run();
    assert.ok(first.includes('arch-old'));
    for (const id of ['arch-inside', 'arch-future', 'arch-draft', 'arch-deleted', 'arch-exempt']) {
      assert.ok(!first.includes(id), `${id} must stay active`);
      assert.equal(await archivedAt(id), null);
    }
    assert.ok(await archivedAt('arch-old'));
    const stamp = String(await archivedAt('arch-old'));
    assert.ok(!(await run()).includes('arch-old'), 'a second run archives nothing again');
    assert.equal(String(await archivedAt('arch-old')), stamp);
    const audit = await sql(`SELECT actor_type, details_json FROM audit_log WHERE action = 'festival.auto_archived' AND target_id = 'arch-old'`);
    assert.equal(audit.rowCount, 1, 'one audit row, written once');
    assert.equal(audit.rows[0].actor_type, 'system');
    assert.equal(audit.rows[0].details_json.graceDays, 30);
  });

  test('the job archives at the grace boundary: the last day 30 days back, not 29', async () => {
    // Fixed clock at noon UTC on 2026-06-15. A UTC festival ends at 06:00 the day after its last date.
    const now = Date.UTC(2026, 5, 15, 12, 0, 0);
    const seedOn = async (id: string, lastDate: string) => {
      await seedDated(id, 0);
      await sql('UPDATE festival_days SET date = $2 WHERE festival_id = $1', [id, lastDate]);
    };
    await seedOn('bound-past', '2026-05-14');
    await seedOn('bound-edge', '2026-05-15');
    await seedOn('bound-inside', '2026-05-16');
    const archived = await autoArchivePastFestivals({ pool: pool as any, log: quietLog, graceDays: 30, now });
    assert.ok(archived.includes('bound-past'));
    assert.ok(archived.includes('bound-edge'), 'ended 30 days and 6 hours ago');
    assert.ok(!archived.includes('bound-inside'), 'ended 29 days and 6 hours ago');
  });

  test('retention_cleanup keeps an archived festival that is not deleted, and still purges a deleted one', async () => {
    await seedDated('ret-archived', -400);
    await sql(`UPDATE festivals SET archived_at = NOW() - INTERVAL '300 days' WHERE id = 'ret-archived'`);
    await seedDated('ret-deleted', -400);
    await sql(`UPDATE festivals SET archived_at = NOW() - INTERVAL '300 days', deleted_at = NOW() - INTERVAL '100 days' WHERE id = 'ret-deleted'`);
    await sql('SELECT retention_cleanup()');
    assert.equal((await sql(`SELECT 1 FROM festivals WHERE id = 'ret-archived'`)).rowCount, 1);
    assert.equal((await sql(`SELECT 1 FROM festivals WHERE id = 'ret-deleted'`)).rowCount, 0);
  });

  test('admin archives a festival: it leaves the main list, shows in /past, and detail still reads', async () => {
    const listBefore = await server.request.get('/api/v1/festivals').expect(200);
    assert.ok(listBefore.body.data.some((f: any) => f.id === FESTIVAL));
    await o.reauth(server, adminToken, 'test-admin-password');
    const res = await asAdmin().post(`/api/v1/admin/festivals/${FESTIVAL}/archive`).expect(200);
    assert.equal(res.body.data.id, FESTIVAL);
    assert.ok(res.body.data.archivedAt);

    const list = await server.request.get('/api/v1/festivals').expect(200);
    assert.ok(!list.body.data.some((f: any) => f.id === FESTIVAL), 'the main list leaves archived festivals out');
    const past = await server.request.get('/api/v1/festivals/past').expect(200);
    const item = past.body.data.find((f: any) => f.id === FESTIVAL);
    assert.ok(item?.archivedAt);
    assert.equal(item.published, undefined, 'the past list keeps the public item shape');
    const detail = await server.request.get(`/api/v1/festivals/${FESTIVAL}`).expect(200);
    assert.ok(detail.body.data.archivedAt);
    assert.ok(detail.body.data.days.length > 0);
    await server.request.get('/f/fest-one').expect(200);

    const audit = await pollAuditRows(() =>
      sql(`SELECT actor_type FROM audit_log WHERE action = 'festival.past_archived' AND target_id = $1`, [FESTIVAL]),
    );
    assert.equal(audit[0].actor_type, 'admin');
  });

  test('writes to an archived festival are 409 FESTIVAL_ARCHIVED: picks, crew create, crew join, an organizer edit', async () => {
    // The previous test archived the festival; reopen it to build the profile and crew, then archive it again.
    await sql(`UPDATE festivals SET archived_at = NULL, archive_exempt = TRUE WHERE id = $1`, [FESTIVAL]);
    const profile = await h.joinFestivalProfile(server, alice.token, FESTIVAL);
    const crew = (await asAlice().post('/api/v1/crews', { name: 'Keepers', festivalId: FESTIVAL }).expect(201)).body.data;
    await asAlice().put(`/api/v1/profiles/${profile.id}`, { picks: { 'set-a': 'must' } }).expect(200);
    await sql(`UPDATE festivals SET archived_at = NOW() WHERE id = $1`, [FESTIVAL]);

    const expect409 = (res: any) => {
      assert.equal(res.status, 409, JSON.stringify(res.body));
      assert.equal(res.body.error.code, 'FESTIVAL_ARCHIVED');
      assert.equal(res.body.error.message, 'This festival is archived and read-only.');
    };
    expect409(await asAlice().put(`/api/v1/profiles/${profile.id}`, { picks: { 'set-b': 'must' } }));
    expect409(await asAlice().post('/api/v1/crews', { name: 'Late crew', festivalId: FESTIVAL }));
    expect409(await asAlice().post('/api/v1/crews/join', { inviteCode: crew.inviteCode }));
    expect409(await asAlice().post(`/api/v1/crews/${crew.id}/polls`, { question: 'Where?', options: ['a', 'b'] }));
    expect409(await o.as(server, owner.token).put(`/api/v1/manage/festivals/${FESTIVAL}`, { name: 'Renamed' }));
    // The router matches any case and decodes percent-escapes, so the guard must not be dodged that way.
    expect409(await asAlice().post(`/api/v1/crews/%63${crew.id.slice(1)}/polls`, { question: 'Where?', options: ['a', 'b'] }));
    expect409(await asAlice().post(`/api/v1/CREWS/${crew.id}/polls`, { question: 'Where?', options: ['a', 'b'] }));
    expect409(await asAlice().put(`/api/v1/Profiles/${profile.id}`, { picks: { 'set-b': 'must' } }));
    expect409(await asAlice().put(`/api/v1/profiles/%${profile.id.charCodeAt(0).toString(16)}${profile.id.slice(1)}`, { picks: { 'set-b': 'must' } }));
    // No session: the route answers 401, and the guard does not reveal the festival is archived.
    assert.equal((await server.request.put(`/api/v1/profiles/${profile.id}`).send({ picks: {} })).status, 401);
    // Reads stay open.
    await asAlice().get(`/api/v1/crews/${crew.id}`).expect(200);
  });

  test('a crew reforms into an active festival after its own festival is archived', async () => {
    // The previous test left the festival archived, with a crew that alice owns.
    assert.ok(await archivedAt(FESTIVAL));
    const crew = (await sql(`SELECT id FROM crews WHERE festival_id = $1 AND created_by = $2`, [FESTIVAL, alice.id])).rows[0];
    await seedDated('reform-target', 20);
    await seedDated('reform-archived', 20);
    await sql(`UPDATE festivals SET archived_at = NOW() WHERE id = 'reform-archived'`);
    const reform = (token: string, body: object) => o.as(server, token).post(`/api/v1/crews/${crew.id}/reform`, body);
    const archived = (res: any) => {
      assert.equal(res.status, 409, JSON.stringify(res.body));
      assert.equal(res.body.error.code, 'FESTIVAL_ARCHIVED');
    };

    const res = await reform(alice.token, { targetFestivalId: 'reform-target' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.festivalId, 'reform-target');
    assert.equal(res.body.data.reformedFrom, crew.id);

    const outsider = await o.makeUser(server, `outsider-${Date.now()}`);
    assert.equal((await reform(outsider.token, { targetFestivalId: 'reform-target' })).status, 403, 'only a member reforms a crew');

    archived(await reform(alice.token, { targetFestivalId: 'reform-archived' }));
    archived(await reform(alice.token, { targetFestivalId: ' reform-archived ' }));
    archived(await reform(alice.token, {}));
    // The target id in the body opens nothing else under the archived crew.
    archived(await asAlice().put(`/api/v1/crews/${crew.id}`, { name: 'Renamed', targetFestivalId: 'reform-target' }));
    archived(await asAlice().post(`/api/v1/crews/${crew.id}/polls`, { question: 'Where?', options: ['a', 'b'], targetFestivalId: 'reform-target' }));
  });

  test('an admin still edits an archived festival, and unarchive reopens writes and exempts it from the job', async () => {
    const edit = await asAdmin().put(`/api/v1/admin/festivals/${FESTIVAL}`, {});
    assert.notEqual(edit.status, 409, 'the archived guard lets an admin through to the route');
    await o.reauth(server, adminToken, 'test-admin-password');
    const res = await asAdmin().post(`/api/v1/admin/festivals/${FESTIVAL}/unarchive`).expect(200);
    assert.equal(res.body.data.archivedAt, null);
    const list = await server.request.get('/api/v1/festivals').expect(200);
    assert.ok(list.body.data.some((f: any) => f.id === FESTIVAL));
    const profile = (await sql(`SELECT id FROM festival_profiles WHERE festival_id = $1 AND user_id = $2`, [FESTIVAL, alice.id])).rows[0];
    await asAlice().put(`/api/v1/profiles/${profile.id}`, { picks: { 'set-b': 'must' } }).expect(200);
    // fest-1 ended in 2026-06 and is published: only archive_exempt keeps the job off it.
    assert.ok(!(await runJob()).includes(FESTIVAL));
    assert.equal(await archivedAt(FESTIVAL), null);
    await asAdmin().post('/api/v1/admin/festivals/nope-nope/unarchive').expect(404);
  });
});
