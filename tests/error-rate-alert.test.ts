import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type RequestListener } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { makeTempDir, repoRoot } from './_backup-stubs.js';

const require = createRequire(import.meta.url);
const { advance, countErrors, readyObservations, diskObservations, normalizeState, sendAlert } = require('../scripts/error-rate-alert.cjs');

const COOLDOWN = 30 * 60_000;
const MIN = 60_000;
const T0 = 1_700_000_000_000;

const ok = (status: string, redis?: string) => ({
  status: 200,
  body: { data: { status, checks: redis ? { database: 'ok', redis } : undefined } },
});

// Runs polls through advance() and returns the per-poll results.
function run(polls: Array<Record<string, { bad: boolean; msg: string }>>, startState: unknown = null, step = 5 * MIN) {
  let state = startState;
  return polls.map((observations, i) => {
    const result = advance(state, observations, T0 + i * step, COOLDOWN);
    state = result.state;
    return result;
  });
}

describe('error-rate-alert: readyObservations', () => {
  it('is quiet when ready and redis ok', () => {
    const o = readyObservations(ok('ready', 'ok'));
    assert.equal(o.ready.bad, false);
    assert.equal(o.redis.bad, false);
  });

  it('treats redis disabled as fine', () => {
    assert.equal(readyObservations(ok('ready', 'disabled')).redis.bad, false);
  });

  it('flags redis degraded even though /api/ready is 200', () => {
    const o = readyObservations(ok('ready', 'degraded'));
    assert.equal(o.redis.bad, true);
    assert.equal(o.ready.bad, false);
    assert.match(o.redis.msg, /degraded/);
  });

  it('flags a 503 not_ready response without a redis verdict', () => {
    const o = readyObservations({ status: 503, body: { data: { status: 'not_ready' } } });
    assert.equal(o.ready.bad, true);
    assert.equal(o.redis.bad, undefined);
  });

  it('flags an unreachable server as not ready', () => {
    const o = readyObservations({ status: 0, error: 'ECONNREFUSED' });
    assert.equal(o.ready.bad, true);
    assert.match(o.ready.msg, /ECONNREFUSED/);
    assert.equal(o.redis.bad, undefined);
  });

  it('flags a 200 with a non-JSON body as not ready', () => {
    assert.equal(readyObservations({ status: 200, body: '<html>' }).ready.bad, true);
  });
});

describe('error-rate-alert: diskObservations', () => {
  it('alerts below 10% free', () => {
    assert.equal(diskObservations({ freeRatio: 0.099, probeError: '' })['disk-space'].bad, true);
  });

  it('does not alert at exactly 10% free', () => {
    assert.equal(diskObservations({ freeRatio: 0.1, probeError: '' })['disk-space'].bad, false);
  });

  it('alerts on a failed probe write and names the error', () => {
    const o = diskObservations({ freeRatio: 0.5, probeError: 'ENOSPC: no space left on device' });
    assert.equal(o['disk-write'].bad, true);
    assert.match(o['disk-write'].msg, /ENOSPC/);
  });
});

describe('error-rate-alert: advance', () => {
  const bad = (msg: string) => ({ bad: true, msg });
  const good = { bad: false, msg: '' };

  it('pages ready only on the 2nd consecutive bad poll', () => {
    const [p1, p2] = run([{ ready: bad('r') }, { ready: bad('r') }]);
    assert.deepEqual(p1.alerts, []);
    assert.deepEqual(p2.alerts, ['r']);
  });

  it('resets the 2-poll count when a good poll intervenes', () => {
    const results = run([{ redis: bad('x') }, { redis: good }, { redis: bad('x') }]);
    assert.deepEqual(results.flatMap((r) => r.alerts), []);
  });

  it('pages a single-poll kind such as health immediately', () => {
    const [p1] = run([{ health: bad('h') }]);
    assert.deepEqual(p1.alerts, ['h']);
  });

  it('suppresses a repeat of the same kind inside the cooldown', () => {
    const [p1, p2, p3] = run([{ health: bad('h') }, { health: bad('h') }, { health: bad('h') }], null, 10 * MIN);
    assert.equal(p1.alerts.length, 1);
    assert.equal(p2.suppressed, 1);
    assert.equal(p3.suppressed, 1);
  });

  it('alerts again once the cooldown has passed', () => {
    const results = run([{ health: bad('h') }, { health: bad('h') }], null, 31 * MIN);
    assert.equal(results[1].alerts.length, 1);
  });

  it('keeps a separate cooldown per kind', () => {
    const [p1, p2] = run([{ health: bad('h') }, { health: bad('h'), 'disk-space': bad('d') }]);
    assert.deepEqual(p1.alerts, ['h']);
    assert.deepEqual(p2.alerts, ['d']);
    assert.equal(p2.suppressed, 1);
  });

  it('sends a recovery notice when an alerted kind clears, once', () => {
    const [, p2, p3] = run([{ health: bad('h') }, { health: good }, { health: good }]);
    assert.deepEqual(p2.recoveries, ['Recovered: health']);
    assert.deepEqual(p3.recoveries, []);
  });

  it('sends no recovery for a kind that never alerted', () => {
    const results = run([{ ready: bad('r') }, { ready: good }]);
    assert.deepEqual(results.flatMap((r) => r.recoveries), []);
  });

  it('sends no recovery for an alert that was only suppressed', () => {
    // Cooldown still runs from a sent alert 1 min ago, so this bad poll is suppressed.
    const prev = { lastAlertAt: { health: T0 - MIN }, active: {}, strikes: {} };
    const [p1, p2] = run([{ health: bad('h') }, { health: good }], prev);
    assert.equal(p1.suppressed, 1);
    assert.deepEqual(p2.recoveries, []);
  });

  it('pages the first failure after a recovery even inside the cooldown', () => {
    const results = run([{ health: bad('h') }, { health: good }, { health: bad('h') }]);
    assert.deepEqual(results[2].alerts, ['h']);
    assert.equal(results[2].suppressed, 0);
  });

  it('keeps a kind alerted and sends no recovery when a poll has no verdict', () => {
    const unknown = readyObservations({ status: 0, error: 'ECONNREFUSED' });
    const [, p2, p3, p4] = run([{ redis: bad('x') }, { redis: bad('x') }, { redis: unknown.redis }, { redis: good }], null, MIN);
    assert.deepEqual(p2.alerts, ['x']);
    assert.deepEqual(p3.recoveries, []);
    assert.deepEqual(p4.recoveries, ['Recovered: redis']);
  });

  it('migrates the old single-number lastAlertAt state', () => {
    const state = normalizeState({ lastAlertAt: T0, lastErrorCount: 3 });
    assert.deepEqual(state.lastAlertAt, {});
    assert.equal(state.lastErrorCount, 3);
    const [p1] = run([{ health: bad('h') }], { lastAlertAt: T0, lastErrorCount: 3 });
    assert.equal(p1.alerts.length, 1);
  });
});

describe('error-rate-alert: countErrors', () => {
  const cutoff = T0 - 5 * MIN;
  const iso = (ms: number) => new Date(ms).toISOString();
  // PM2 (`time: true`) prefixes each line with a local timestamp that has no zone.
  const local = (ms: number) => iso(ms - new Date(ms).getTimezoneOffset() * MIN).slice(0, 19);
  const pino = (level: string, ms: number, extra = {}) =>
    `${local(ms)}: ${JSON.stringify({ level, time: iso(ms), service: 'festie', ...extra, msg: 'request' })}`;

  it('counts recent error and fatal lines that pino wrote to stdout', () => {
    const stdout = [pino('info', T0), pino('warn', T0), pino('error', T0), pino('fatal', T0), pino('error', T0 - 6 * MIN)].join('\n');
    assert.equal(countErrors('', stdout, cutoff), 2);
  });

  it('reads the pino time as UTC, also on a line without the PM2 prefix', (t) => {
    // West of UTC, so a time read as local differs from UTC on every runner.
    const tz = process.env.TZ;
    process.env.TZ = 'America/New_York';
    t.after(() => { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; });
    const line = (ms: number) => JSON.stringify({ level: 'error', time: iso(ms), msg: 'x' });
    assert.equal(countErrors('', [line(T0), line(T0 - 120 * MIN)].join('\n'), cutoff), 1);
  });

  it('counts one failed request once, however many error lines it logs', () => {
    const stdout = [pino('error', T0, { reqId: 'a' }), pino('error', T0, { reqId: 'a' }), pino('error', T0, { reqId: 'b' })].join('\n');
    assert.equal(countErrors('', stdout, cutoff), 2);
  });

  it('still counts raw stderr lines and skips a line cut by the tail read', () => {
    const stderr = [`${local(T0)}: Error: boom`, `${local(T0 - 6 * MIN)}: Error: old`].join('\n');
    assert.equal(countErrors(stderr, `x","level":"error"}\n${pino('error', T0)}\n`, cutoff), 2);
  });
});

describe('error-rate-alert: delivery', () => {
  async function serve(t: { after: (fn: () => void) => void }, handler: RequestListener) {
    const server = createServer(handler);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(() => { server.closeAllConnections(); server.close(); });
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  }

  it('retries a rejected alert at the next poll and sends no recovery for it', async (t) => {
    let readyStatus = 503;
    let hookStatus = 500;
    let posts: string[] = [];
    const readyUrl = await serve(t, (_req, res) => {
      res.writeHead(readyStatus).end(JSON.stringify({ data: { status: readyStatus === 200 ? 'ready' : 'not_ready' } }));
    });
    const hookUrl = await serve(t, (req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => { posts.push(body); res.writeHead(hookStatus).end(); });
    });
    // The script keeps its state beside itself, so it runs from a copy. That also keeps it away from the repo's .env.
    const dir = makeTempDir('festie-alert-');
    const script = path.join(dir, 'scripts', 'error-rate-alert.cjs');
    const stateFile = path.join(dir, 'logs', '.alert-state.json');
    mkdirSync(path.dirname(script));
    copyFileSync(path.join(repoRoot, 'scripts', 'error-rate-alert.cjs'), script);
    const readState = () => JSON.parse(readFileSync(stateFile, 'utf8'));
    const poll = async () => {
      posts = [];
      const env = { ...process.env, PATH: '', READY_URL: readyUrl, ALERT_WEBHOOK_URL: hookUrl, BACKUP_DIR: dir };
      const child = spawn(process.execPath, [script], { env, stdio: 'ignore' });
      return new Promise<number | null>((resolve) => child.on('close', resolve));
    };

    await poll();
    assert.equal(await poll(), 1);
    assert.match(posts.join(), /not ready/);
    assert.equal(readState().lastAlertAt.ready, undefined);
    assert.equal(readState().active.ready, undefined);

    readyStatus = 200;
    await poll();
    assert.doesNotMatch(posts.join(), /Recovered: ready/);

    readyStatus = 503;
    await poll();
    hookStatus = 204;
    assert.equal(await poll(), 0);
    assert.match(posts.join(), /not ready/);

    // A rejected repeat keeps the record of the alert that did arrive, so its recovery is still sent.
    const delivered = readState();
    delivered.lastAlertAt.ready -= 31 * MIN;
    writeFileSync(stateFile, JSON.stringify(delivered));
    hookStatus = 500;
    assert.equal(await poll(), 1);
    assert.equal(readState().lastAlertAt.ready, delivered.lastAlertAt.ready);
    hookStatus = 204;
    readyStatus = 200;
    assert.equal(await poll(), 0);
    assert.match(posts.join(), /Recovered: ready/);
  });

  it('gives up on a webhook that never answers', { timeout: 15_000 }, async (t) => {
    assert.equal(await sendAlert('x', await serve(t, () => {})), false);
  });

  it('treats log-only mode as delivered', async () => {
    assert.equal(await sendAlert('x', ''), true);
  });
});

describe('error-rate-alert: monitor roles', () => {
  it('leaves the /api/health poll to health-check.sh but keeps the ready check', () => {
    const src = readFileSync(new URL('../scripts/error-rate-alert.cjs', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /checkHealth|observations\.health\b/);
    assert.match(src, /readyObservations\(await fetchJson\(cfg\.readyUrl\)\)/);
  });
});
