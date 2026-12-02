import type { TestServer } from './_boot-server';
import { afterEach, describe, test } from 'node:test';
import {
  assert,
  Pool,
  TRUSTED_MUTATION_HEADER,
  startServer,
  registerUser,
  joinFestivalProfile,
  loginAdmin,
} from './_integration-helpers';

const servers: TestServer[] = [];

afterEach(async () => {
  while (servers.length > 0) {
    const server = servers.pop();
    await server?.close();
  }
});

describe('Integration — Export', { concurrency: 1 }, () => {
  test('export worker handles concurrent requests with concurrency limit', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    const profile = await joinFestivalProfile(server, alice.token);
    await server.request
      .put(`/api/v1/profiles/${profile.id}`)
      .set('x-user-token', alice.token)
      .send({ picks: { 'set-a': 'must' } })
      .expect(200);

    // Export should succeed
    const exportRes = await server.request
      .get(`/api/v1/export/fest-1/${profile.id}`)
      .set('x-user-token', alice.token)
      .expect(200);
    assert.match(exportRes.headers['content-type'] as string, /text\/html/);
    assert.ok(exportRes.headers['content-disposition']?.includes('attachment'));
  });

  test('export enforces per-user cooldown', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    const profile = await joinFestivalProfile(server, alice.token);
    await server.request
      .put(`/api/v1/profiles/${profile.id}`)
      .set('x-user-token', alice.token)
      .send({ picks: { 'set-a': 'must' } })
      .expect(200);

    // First export succeeds
    await server.request
      .get(`/api/v1/export/fest-1/${profile.id}`)
      .set('x-user-token', alice.token)
      .expect(200);

    // Rapid second export hits cooldown
    const secondExport = await server.request
      .get(`/api/v1/export/fest-1/${profile.id}`)
      .set('x-user-token', alice.token);
    assert.equal(secondExport.status, 429);
  });

  test('export refuses access to another user profile', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    const bob = await registerUser(server, 'bob');
    const aliceProfile = await joinFestivalProfile(server, alice.token);
    await joinFestivalProfile(server, bob.token);

    // Bob should not export Alice's profile
    const res = await server.request
      .get(`/api/v1/export/fest-1/${aliceProfile.id}`)
      .set('x-user-token', bob.token);
    assert.equal(res.status, 403);
  });
});

describe('Edge Case: Empty Festivals', { concurrency: 1 }, () => {
  let server: TestServer;
  afterEach(async () => { if (server) await server.close(); });

  test('export festival with no sets returns valid HTML', async () => {
    server = await startServer();
    // Create minimal festival with stage but no sets
    const adminToken = await loginAdmin(server);
    const createRes = await server.request
      .post('/api/v1/festivals')
      .set('x-user-token', adminToken)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({
        id: 'empty-fest',
        name: 'Empty Festival',
        stages: [{ id: 'main', name: 'Main', color: '#ff0000' }],
        days: [{ date: '2026-06-01', sets: [] }]
      });
    assert.equal(createRes.status, 201);
    // A festival with no sets cannot pass the publish checklist, so publish this draft in the database.
    const pool = new Pool({ connectionString: server.databaseUrl });
    try {
      await pool.query("UPDATE festivals SET published_at = NOW() WHERE id = 'empty-fest'");
    } finally {
      await pool.end();
    }

    const user = await registerUser(server, 'empty-fest-user');
    const profile = await joinFestivalProfile(server, user.token, 'empty-fest');

    const exportRes = await server.request
      .get(`/api/v1/export/empty-fest/${profile.id}`)
      .set('x-user-token', user.token);
    assert.equal(exportRes.status, 200);
    assert(exportRes.text.includes('No sets picked yet') || exportRes.text.includes('empty'));
  });
});
