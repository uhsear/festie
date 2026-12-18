// Preload for parallel backend test runs (TEST_DB_PER_FILE=1, see scripts/test-parallel.mjs).
// Redis pub/sub channels are shared by every client on the server, but the app suffixes its own
// channels and the Socket.IO adapter key with the Redis db index (lib/redis.ts pubsubName). So each
// test file process claims a free db slot (1..15) and points REDIS_URL at it; files that run side by
// side then never see each other's events. Without TEST_DB_PER_FILE=1 or REDIS_URL it does nothing.
//
// A claim is a directory under one lock root per test runner (the parent pid), made with mkdir, which
// is atomic. The claim is removed at exit; a claim whose process died (killed) is taken over.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { URL } from 'node:url';

const SLOTS = 15;
const WAIT_LIMIT_MS = 60_000;

// NODE_TEST_CONTEXT is set only in the child that runs one test file, never in the runner.
if (process.env.TEST_DB_PER_FILE === '1' && process.env.REDIS_URL && process.env.NODE_TEST_CONTEXT) {
  const root = path.join(tmpdir(), `festie-redis-slots-${process.ppid}`);
  mkdirSync(root, { recursive: true });
  const slot = await claimSlot(root);
  const target = new URL(process.env.REDIS_URL);
  target.pathname = `/${slot}`;
  process.env.REDIS_URL = target.href;
}

async function claimSlot(root) {
  const deadline = Date.now() + WAIT_LIMIT_MS;
  for (;;) {
    for (let slot = 1; slot <= SLOTS; slot++) {
      const dir = path.join(root, String(slot));
      if (tryClaim(dir)) {
        process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
        return slot;
      }
    }
    if (Date.now() > deadline) {
      throw new Error(`No free Redis db slot after ${WAIT_LIMIT_MS} ms: more than ${SLOTS} test files run at once.`);
    }
    await sleep(25);
  }
}

function tryClaim(dir) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      mkdirSync(dir);
      writeFileSync(path.join(dir, 'pid'), String(process.pid));
      return true;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      // An empty or unreadable pid file means its owner is between mkdir and write: treat as alive.
      const pid = Number(readPid(dir));
      if (!pid || isAlive(pid)) return false;
      rmSync(dir, { recursive: true, force: true });
    }
  }
  return false;
}

function readPid(dir) {
  try {
    return readFileSync(path.join(dir, 'pid'), 'utf8');
  } catch {
    return '';
  }
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}
