import { afterEach, describe, test } from 'node:test';
import { assert, DEFAULT_PASSWORD, startServer } from './_integration-helpers';
import type { TestServer } from './_boot-server';

const servers: TestServer[] = [];

afterEach(async () => {
  while (servers.length > 0) {
    const server = servers.pop();
    await server?.close();
  }
});

const body = (username: string) => ({
  username,
  email: `${username}@example.com`,
  password: DEFAULT_PASSWORD,
  dateOfBirth: '1995-01-01',
  tosAccepted: true,
});

describe('Integration — register without confirmPassword', { concurrency: 1 }, () => {
  test('registers with no confirmPassword', async () => {
    const server = await startServer();
    servers.push(server);
    await server.request.post('/api/v1/auth/register').send(body('noconfirm')).expect(201);
  });

  test('still registers when a matching confirmPassword is sent', async () => {
    const server = await startServer();
    servers.push(server);
    await server.request
      .post('/api/v1/auth/register')
      .send({ ...body('withconfirm'), confirmPassword: DEFAULT_PASSWORD })
      .expect(201);
  });

  test('rejects a confirmPassword that does not match', async () => {
    const server = await startServer();
    servers.push(server);
    await server.request
      .post('/api/v1/auth/register')
      .send({ ...body('mismatch'), confirmPassword: 'something-else-99' })
      .expect(400);
  });
});

describe('Integration — register username length', { concurrency: 1 }, () => {
  test('rejects a 38-char username instead of truncating it to 30', async () => {
    const server = await startServer();
    servers.push(server);
    const res = await server.request
      .post('/api/v1/auth/register')
      .send({ ...body('x'.repeat(38)), email: 'longname@example.com' })
      .expect(400);
    assert.match(res.body.error.message, /2-30 characters/);
  });
});
