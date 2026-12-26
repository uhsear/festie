import 'dotenv/config';
/**
 * What the festival editor tells the person when a save is refused or a festival is gone: a problem names the stage
 * or set the form sent, and only a person who could edit a festival learns that it was deleted.
 * Needs TEST_DATABASE_URL.
 */

import assert from 'node:assert/strict';
import { after, afterEach, describe, test } from 'node:test';
import { skip } from './_test-schema';
import type { TestServer } from './_boot-server';

const h: any = skip ? null : await import('./_integration-helpers');
const o: any = skip ? null : await import('./_organizer-helpers');

const servers: TestServer[] = [];
afterEach(async () => {
  while (servers.length > 0) await servers.pop()?.close();
});
after(() => {
  if (skip) console.log('organizer-editor-problems: skipped (TEST_DATABASE_URL not set)');
});

const MINE = '/api/v1/manage/festivals';
const FAR_FUTURE = '2999-01-01T00:00:00.000Z';
const MAIN = { id: 'main', name: 'Main', color: '#ff3366' };

async function boot() {
  const server: TestServer = await h.startServer({ AUTH_RATE_LIMIT_MAX: 1000 });
  servers.push(server);
  return { server, users: await o.seedScenario(server) };
}
const saved = (stages: any[], sets: any[]) => ({
  name: 'Mine',
  expectedUpdatedAt: FAR_FUTURE,
  stages,
  days: [{ label: 'Friday', date: '2027-06-04', sets }],
});
const issuesOf = (res: any) => res.body.error?.issues?.map((i: any) => [i.code, i.target?.stageId ?? i.target?.setId, i.target?.relatedSetId]);

describe('the festival editor names what is wrong', { skip }, () => {
  test('a stage without a name is refused with the stage named, for an organizer and an admin', async () => {
    const { server, users } = await boot();
    const body = saved([MAIN, { id: 'stage-new', name: '', color: '#00e8d0' }], []);
    const asOwner = await o.as(server, users.ownerA.token).put(`${MINE}/f-a`, body);
    const asAdmin = await o.as(server, await h.loginAdmin(server)).put('/api/v1/admin/festivals/f-a', body);
    for (const res of [asOwner, asAdmin]) {
      assert.equal(res.status, 400);
      assert.equal(res.body.error.message, 'Every stage requires a name');
      assert.deepEqual(issuesOf(res), [['stage_name_required', 'stage-new', undefined]]);
    }
  });

  test("an organizer's new set keeps the id the form sent in every problem, and still gets a server id when it is saved", async () => {
    const { server, users } = await boot();
    const owner = o.as(server, users.ownerA.token);
    const at = (id: string, artist: string, stageId: string, startTime: string, endTime: string) => ({ id, artist, artists: artist ? [{ name: artist, links: {} }] : [], stageId, startTime, endTime });

    const noArtist = await owner.put(`${MINE}/f-a`, saved([MAIN], [at('set-form-1', '', 'main', '20:00', '21:00')]));
    assert.equal(noArtist.status, 400);
    assert.deepEqual(issuesOf(noArtist), [['set_artist_required', 'set-form-1', undefined]]);

    const overlap = await owner.put(`${MINE}/f-a`, saved([MAIN], [at('set-form-1', 'One', 'main', '20:00', '21:00'), at('set-form-2', 'Two', 'main', '20:30', '21:30')]));
    assert.deepEqual(issuesOf(overlap), [['stage_overlap', 'set-form-2', 'set-form-1']]);

    await owner.put(`${MINE}/f-a`, saved([MAIN], [at('set-form-1', 'One', 'main', '20:00', '21:00')])).expect(200);
    const { rows } = await o.sql(server, "SELECT id FROM festival_sets WHERE festival_id = 'f-a'");
    assert.equal(rows.length, 1);
    assert.notEqual(rows[0].id, 'set-form-1');
  });
});

describe('who learns that a festival was deleted', { skip }, () => {
  test('its owner and editors do, a viewer and other organizations do not', async () => {
    const { server, users } = await boot();
    await o.sql(server, "UPDATE festivals SET deleted_at = NOW() WHERE id = 'f-a-live'");
    const listed = async (token: string) =>
      (await o.as(server, token).get(MINE).expect(200)).body.data.find((f: any) => f.id === 'f-a-live')?.deleted;
    assert.equal(await listed(users.ownerA.token), true);
    assert.equal(await listed(users.editorA.token), true);
    assert.equal(await listed(users.viewerA.token), undefined);
    assert.equal(await listed(users.ownerB.token), undefined);
    assert.equal((await o.as(server, users.viewerA.token).get(MINE)).body.data.length, 1, 'a viewer still sees the festivals that are there');
    // The page itself gives every one of them the same answer.
    for (const user of [users.ownerA, users.viewerA, users.ownerB]) {
      assert.equal((await o.as(server, user.token).get(`${MINE}/f-a-live`)).status, 404);
    }
  });
});
