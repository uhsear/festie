import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, test } from 'node:test';
import {
  assert,
  Pool,
  TEST_DATABASE_URL,
  startServer,
  registerUser,
} from './_integration-helpers';
import { seedFestival } from './_artist-helpers';
import type { TestServer } from './_boot-server';

const servers: TestServer[] = [];

afterEach(async () => {
  while (servers.length > 0) {
    const server = servers.pop();
    await server?.close();
  }
});

describe('Integration — Weather', { concurrency: 1 }, () => {
  test('returns 404 for a nonexistent festival', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'weather-alice-' + Date.now());

    const res = await server.request
      .get('/api/v1/weather/nonexistent-fest-' + Date.now())
      .set('x-user-token', alice.token)
      .expect(404);

    assert.ok(res.body.error, 'Should return an error');
  });

  test('returns available:false when festival has no coordinates', async () => {
    const server = await startServer();
    servers.push(server);

    const bob = await registerUser(server, 'weather-bob-' + Date.now());

    // The seed festival (fest-1) has no latitude/longitude by default
    const res = await server.request
      .get('/api/v1/weather/fest-1')
      .set('x-user-token', bob.token)
      .expect(200);

    assert.equal(res.body.error, null);
    assert.equal(res.body.data.available, false);
    assert.ok(res.body.data.reason, 'Should include a reason when coords missing');
  });

  test('fetches weather data for a festival with coordinates', async () => {
    const server = await startServer();
    servers.push(server);

    const charlie = await registerUser(server, 'weather-charlie-' + Date.now());

    // Add coordinates to fest-1 for this test
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      await pool.query(
        'UPDATE festivals SET latitude = $1, longitude = $2 WHERE id = $3',
        [29.2108, -81.0228, 'fest-1'] // Daytona Beach, FL
      );
    } finally {
      await pool.end();
    }

    // Stub Open-Meteo so the test never depends on the network.
    const realFetch = globalThis.fetch;
    const urls: string[] = [];
    globalThis.fetch = (async (input: any) => {
      urls.push(String(input));
      return new Response(
        JSON.stringify({
          timezone: 'America/New_York',
          daily: { time: ['2026-06-05'], temperature_2m_max: [30] },
          hourly: { time: ['2026-06-05T10:00'], temperature_2m: [25] },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }) as typeof fetch;
    try {
      const res = await server.request
        .get('/api/v1/weather/fest-1')
        .set('x-user-token', charlie.token)
        .expect(200);

      assert.equal(res.body.error, null);
      assert.equal(urls.length, 1);
      assert.ok(urls[0]?.startsWith('https://api.open-meteo.com/'));
      assert.equal(res.body.data.available, true);
      assert.deepEqual(res.body.data.daily.dates, ['2026-06-05']);
      assert.deepEqual(res.body.data.daily.maxTemp, [30]);
      assert.deepEqual(res.body.data.hourly.times, ['2026-06-05T10:00']);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  test('fetches weather for a festival at latitude 0 and longitude 0', async () => {
    const server = await startServer();
    servers.push(server);

    const dana = await registerUser(server, 'weather-dana-' + Date.now());
    const festivalId = 'weather-zero-' + Date.now();

    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      await seedFestival(pool, { id: festivalId, published: true, sets: [] });
      await pool.query('UPDATE festivals SET latitude = 0, longitude = 0 WHERE id = $1', [festivalId]);
    } finally {
      await pool.end();
    }

    const realFetch = globalThis.fetch;
    const urls: string[] = [];
    globalThis.fetch = (async (input: any) => {
      urls.push(String(input));
      return new Response(JSON.stringify({ timezone: 'GMT' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;
    try {
      const res = await server.request
        .get('/api/v1/weather/' + festivalId)
        .set('x-user-token', dana.token)
        .expect(200);

      assert.equal(res.body.data.available, true);
      assert.equal(urls.length, 1);
      assert.ok(urls[0]?.includes('latitude=0&longitude=0'));
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  test('overlapping requests share one upstream fetch, and a failed one is retried', async () => {
    const server = await startServer();
    servers.push(server);

    const erin = await registerUser(server, 'weather-erin-' + Date.now());
    const festivalId = 'weather-shared-' + Date.now();

    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      await seedFestival(pool, { id: festivalId, published: true, sets: [] });
      await pool.query('UPDATE festivals SET latitude = 10, longitude = 10 WHERE id = $1', [festivalId]);
    } finally {
      await pool.end();
    }

    const realFetch = globalThis.fetch;
    let calls = 0;
    let upstreamDown = true;
    globalThis.fetch = (async () => {
      calls++;
      await new Promise((resolve) => setTimeout(resolve, 200));
      if (upstreamDown) throw new TypeError('fetch failed');
      return new Response(JSON.stringify({ timezone: 'GMT' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;
    const getTwice = () =>
      Promise.all(
        [1, 2].map(() => server.request.get('/api/v1/weather/' + festivalId).set('x-user-token', erin.token))
      );
    try {
      const failed = await getTwice();
      assert.deepEqual(failed.map((r) => r.status), [500, 500]);

      upstreamDown = false;
      calls = 0;
      const ok = await getTwice();
      assert.deepEqual(ok.map((r) => r.body.data?.available), [true, true]);
      assert.equal(calls, 1);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  test('a stalled upstream body times out, and the next request fetches again', async () => {
    const server = await startServer({ WEATHER_API_TIMEOUT_MS: 1000 });
    servers.push(server);

    const frank = await registerUser(server, 'weather-frank-' + Date.now());
    const festivalId = 'weather-stalled-' + Date.now();

    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      await seedFestival(pool, { id: festivalId, published: true, sets: [] });
      await pool.query('UPDATE festivals SET latitude = 20, longitude = 20 WHERE id = $1', [festivalId]);
    } finally {
      await pool.end();
    }

    // A real local upstream, so the real fetch decides how an abort during the body rejects.
    let calls = 0;
    const upstream = createServer((_req, res) => {
      calls++;
      res.writeHead(200, { 'content-type': 'application/json' });
      if (calls === 1) res.write('{"timezone":');
      else res.end('{"timezone":"GMT"}');
    });
    await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
    const { port } = upstream.address() as AddressInfo;

    const realFetch = globalThis.fetch;
    globalThis.fetch = ((_input: any, init?: RequestInit) =>
      realFetch(`http://127.0.0.1:${port}/`, init)) as typeof fetch;
    const getWeather = () =>
      server.request.get('/api/v1/weather/' + festivalId).set('x-user-token', frank.token).timeout(5000);
    try {
      const stalled = await getWeather().expect(200);
      assert.deepEqual(stalled.body.data, { available: false, reason: 'Weather request timed out' });

      const retried = await getWeather().expect(200);
      assert.equal(retried.body.data.available, true);
      assert.equal(calls, 2);
    } finally {
      globalThis.fetch = realFetch;
      upstream.closeAllConnections();
      upstream.close();
    }
  });

  test('requires authentication', async () => {
    const server = await startServer();
    servers.push(server);

    // Weather endpoint requires auth — no auth header should get 401
    const res = await server.request
      .get('/api/v1/weather/fest-1');

    assert.equal(res.status, 401);
  });
});
