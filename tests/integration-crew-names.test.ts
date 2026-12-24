import { after, test } from 'node:test';
import { assert, startServer, registerUser, joinFestivalProfile } from './_integration-helpers';
import type { TestServer } from './_boot-server';

let server: TestServer | undefined;
after(async () => { await server?.close(); });

test('a crew sees the display name everywhere, and the username when none is set', async () => {
  server = await startServer();
  const alice = await registerUser(server, 'alice');
  const bob = await registerUser(server, 'bob');
  await joinFestivalProfile(server, alice.token);
  const call = (method: 'get' | 'post' | 'put', path: string, token = alice.token) =>
    server!.request[method](`/api/v1${path}`).set('x-user-token', token);
  await call('put', '/account/display-name').send({ displayName: 'Ally Cooper' }).expect(200);
  const crew = (await call('post', '/crews').send({ name: 'Pair', festivalId: 'fest-1' }).expect(201)).body.data;
  const joined = (await call('post', '/crews/join', bob.token).send({ inviteCode: crew.inviteCode }).expect(200)).body.data;
  assert.deepEqual(joined.members.map((m: any) => [m.username, m.name]), [['alice', 'Ally Cooper'], ['bob', 'bob']]);

  const at = `/crews/${crew.id}`;
  await call('post', `${at}/expenses`).send({ description: 'Ice', amount: 10, paidBy: joined.members[0].userId, splitWith: joined.members.map((m: any) => m.userId) }).expect((res: any) => assert.ok(res.status < 300, JSON.stringify(res.body)));
  await call('post', `${at}/packing`).send({ label: 'Tent' }).expect((res: any) => assert.ok(res.status < 300, JSON.stringify(res.body)));
  await call('post', `${at}/meeting-points`).send({ label: 'Gate', location: 'North gate' }).expect((res: any) => assert.ok(res.status < 300, JSON.stringify(res.body)));

  const read = async (path: string) => JSON.stringify((await call('get', `${at}${path}`, bob.token).expect(200)).body.data);
  for (const path of ['/expenses', '/expenses/balances', '/packing', '/meeting-points', '/activity']) {
    const body = await read(path);
    assert.match(body, /"Ally Cooper"/, `${path} shows the display name`);
    assert.doesNotMatch(body, /"alice"/, `${path} does not show the username`);
  }
});
