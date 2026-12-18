import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, it } from 'node:test';

const root = path.join(import.meta.dirname, '..');
const modulePath = path.join(root, 'lib', 'threadpool-size.ts');

// Runs the module in a fresh process, because libuv reads the variable once, when the pool starts.
function sizeAfterImport(env: Record<string, string | undefined>) {
  const childEnv = { ...process.env, ...env };
  if (env.UV_THREADPOOL_SIZE === undefined) delete childEnv.UV_THREADPOOL_SIZE;
  return execFileSync(
    process.execPath,
    ['--import', 'tsx/esm', '--input-type=module', '-e', `await import(${JSON.stringify(pathToFileURL(modulePath).href)}); process.stdout.write(String(process.env.UV_THREADPOOL_SIZE));`],
    { cwd: root, env: childEnv, encoding: 'utf8' },
  );
}

describe('threadpool size preload', () => {
  it('sets 8 when UV_THREADPOOL_SIZE is unset', () => {
    assert.equal(sizeAfterImport({ UV_THREADPOOL_SIZE: undefined }), '8');
  });

  it('keeps the value the operator set', () => {
    assert.equal(sizeAfterImport({ UV_THREADPOOL_SIZE: '2' }), '2');
  });

  it('is the first import of the Sentry preload, so it runs before any module that can start the pool', () => {
    const source = fs.readFileSync(path.join(root, 'lib', 'instrument.ts'), 'utf8');
    assert.equal(source.split(/\r?\n/).find((line) => line.startsWith('import ')), "import './threadpool-size';");
  });
});
