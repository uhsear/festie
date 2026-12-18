// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Each child plays one test file: it loads the preload, prints its REDIS_URL, then stays up for holdMs.
// The children's parent is this process, so they share one lock root, like files under one runner.
const lockRoot = path.join(tmpdir(), `festie-redis-slots-${process.pid}`);
const env = { ...process.env, TEST_DB_PER_FILE: '1', REDIS_URL: 'redis://localhost:6379', NODE_TEST_CONTEXT: 'child-v8' };

function runFile(holdMs: number, overrides: NodeJS.ProcessEnv = {}): Promise<string> {
  const code = `await import('./tests/_redis-slot-preload.mjs'); console.log(process.env.REDIS_URL); setTimeout(() => {}, ${holdMs});`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], { env: { ...env, ...overrides }, stdio: ['ignore', 'pipe', 'inherit'] });
  return new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (chunk) => (out += chunk));
    child.on('error', reject);
    child.on('close', (status) => (status === 0 ? resolve(out.trim()) : reject(new Error(`preload child exited ${status}`))));
  });
}

test('files running at once get different Redis db slots', async () => {
  const urls = await Promise.all(Array.from({ length: 6 }, () => runFile(300)));
  assert.equal(new Set(urls).size, 6, urls.join(' '));
  for (const url of urls) assert.match(url, /^redis:\/\/localhost:6379\/(?:[1-9]|1[0-5])$/);
});

test('a slot is free again once its file has exited', async () => {
  const first = await runFile(0);
  const second = await runFile(0);
  assert.equal(first, 'redis://localhost:6379/1');
  assert.equal(second, 'redis://localhost:6379/1');
});

test('a slot left behind by a dead process is taken over', async () => {
  mkdirSync(path.join(lockRoot, '1'), { recursive: true });
  writeFileSync(path.join(lockRoot, '1', 'pid'), '2147483646');
  try {
    assert.equal(await runFile(0), 'redis://localhost:6379/1');
  } finally {
    rmSync(lockRoot, { recursive: true, force: true });
  }
});

test('without TEST_DB_PER_FILE=1 or REDIS_URL the URL is left alone', async () => {
  assert.equal(await runFile(0, { TEST_DB_PER_FILE: '' }), 'redis://localhost:6379');
  assert.equal(await runFile(0, { REDIS_URL: '' }), '');
});
