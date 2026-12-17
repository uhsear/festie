import 'dotenv/config';
/**
 * The festival list (GET /festivals, /festivals/past and the admin list) is built from the cached festival map
 * (routes/festival-reads.ts), so a request no longer reads the whole schedule from the database. These tests
 * prove the cache serves repeat reads and that each write that changes a list field shows up on the next read:
 * create, update, publish, archive, unarchive and delete.
 */

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { skip } from './_test-schema';

const h: any = skip ? null : await import('./_integration-helpers');
const o: any = skip ? null : await import('./_organizer-helpers');

const draft = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: `Fest ${id}`,
  location: 'Field',
  timeZone: 'America/New_York',
  stages: [{ id: 'main', name: 'Main', color: '#ff3366' }],
  days: [
    {
      label: 'Friday',
      date: '2027-06-04',
      sets: [{ id: `${id}-s1`, artist: 'Alpha', stageId: 'main', startTime: '20:00', endTime: '21:00' }],
    },
  ],
  ...extra,
});

describe('festival list cache', { skip }, () => {
  let server: any;
  let token: string;
  const asAdmin = () => o.as(server, token);
  const list = (path = '/api/v1/festivals', etag?: string) => {
    const req = server.request.get(path);
    return etag ? req.set('If-None-Match', etag) : req;
  };
  const adminList = async () => (await asAdmin().get('/api/v1/admin/festivals').expect(200)).body.data as any[];
  const publicIds = async () => ((await list().expect(200)).body.data as any[]).map((f) => f.id);

  before(async () => {
    server = await h.startServer({ AUTH_RATE_LIMIT_MAX: 1000, RATE_LIMIT_MAX: 100000 });
    token = await h.loginAdmin(server);
  });
  after(async () => {
    await server?.close();
  });

  test('repeat reads come from the cache: a write that skips invalidation is not read back', async () => {
    const first = await list().expect(200);
    const etag = first.headers.etag;
    const name = first.body.data.find((f: any) => f.id === 'fest-1').name;
    await o.sql(server, `UPDATE festivals SET name = 'Sneaky' WHERE id = 'fest-1'`);
    try {
      const again = await list().expect(200);
      assert.equal(again.body.data.find((f: any) => f.id === 'fest-1').name, name, 'served from the cache, not the table');
      await list('/api/v1/festivals', etag).expect(304);
    } finally {
      await o.sql(server, `UPDATE festivals SET name = $1 WHERE id = 'fest-1'`, [name]);
    }
  });

  test('create, update and publish show on the next read, and the old ETag stops matching', async () => {
    await adminList();
    const etagBefore = (await list().expect(200)).headers.etag;

    await asAdmin().post('/api/v1/admin/festivals', draft('flc-a')).expect(201);
    assert.equal((await adminList()).find((f) => f.id === 'flc-a')?.published, false, 'a draft is on the admin list');
    assert.ok(!(await publicIds()).includes('flc-a'), 'a draft is not on the public list');

    await asAdmin().put('/api/v1/admin/festivals/flc-a', draft('flc-a', { name: 'Renamed' })).expect(200);
    assert.equal((await adminList()).find((f) => f.id === 'flc-a')?.name, 'Renamed');

    await asAdmin().post('/api/v1/admin/festivals/flc-a/publish').expect(200);
    const afterPublish = await list().expect(200);
    const item = afterPublish.body.data.find((f: any) => f.id === 'flc-a');
    assert.equal(item?.name, 'Renamed');
    assert.equal(item?.dayCount, 1);
    assert.equal(item?.startDate, '2027-06-04');
    assert.notEqual(afterPublish.headers.etag, etagBefore);
    const stale = await list('/api/v1/festivals', etagBefore).expect(200);
    assert.equal(stale.headers.etag, afterPublish.headers.etag, 'the old ETag gets the new list, not a 304');
    await list('/api/v1/festivals', afterPublish.headers.etag).expect(304);
  });

  test('a set edit changes the list fields that read the schedule', async () => {
    const progressBefore = ((await adminList()).find((f) => f.id === 'flc-a') as any).scheduleProgress;
    const edited = draft('flc-a', {
      name: 'Renamed',
      days: [{ label: 'Friday', date: '2027-06-04', sets: [{ id: 'flc-a-s1', artist: 'Alpha', stageId: 'main', startTime: null, endTime: null }] }],
    });
    await asAdmin().put('/api/v1/admin/festivals/flc-a', edited).expect(200);
    const progressAfter = ((await adminList()).find((f) => f.id === 'flc-a') as any).scheduleProgress;
    assert.notEqual(progressAfter, progressBefore, 'scheduleProgress follows the edit');
  });

  test('archive and unarchive move a festival between the list and /past at once', async () => {
    await o.reauth(server, token, 'test-admin-password');
    await asAdmin().post('/api/v1/admin/festivals/flc-a/archive').expect(200);
    assert.ok(!(await publicIds()).includes('flc-a'), 'archived festivals leave the main list');
    const past = await list('/api/v1/festivals/past').expect(200);
    assert.ok(past.body.data.some((f: any) => f.id === 'flc-a' && f.archivedAt));

    await asAdmin().post('/api/v1/admin/festivals/flc-a/unarchive').expect(200);
    assert.ok((await publicIds()).includes('flc-a'));
    const pastAfter = await list('/api/v1/festivals/past').expect(200);
    assert.ok(!pastAfter.body.data.some((f: any) => f.id === 'flc-a'));
  });

  test('a deleted draft leaves the admin list at once', async () => {
    await asAdmin().post('/api/v1/admin/festivals', draft('flc-del')).expect(201);
    assert.ok((await adminList()).some((f) => f.id === 'flc-del'));
    await o.reauth(server, token, 'test-admin-password');
    await asAdmin().delete('/api/v1/admin/festivals/flc-del').expect(200);
    assert.ok(!(await adminList()).some((f) => f.id === 'flc-del'));
  });
});
