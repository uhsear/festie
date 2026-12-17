import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { brotliCompressSync, brotliDecompressSync } from 'node:zlib';
import { afterEach, describe, it } from 'node:test';

// @ts-expect-error plain .mjs script with no type declarations
import { uploadSourceMaps } from '../scripts/ci/sentry-sourcemaps.mjs';

const roots: string[] = [];
function fixture(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'sourcemaps-'));
  roots.push(root);
  for (const dir of ['dist', path.join('packages', 'web', 'dist', 'assets')]) {
    mkdirSync(path.join(root, dir), { recursive: true });
  }
  writeFileSync(path.join(root, 'dist', 'server.js'), '');
  writeFileSync(path.join(root, 'dist', 'server.js.map'), '{}');
  writeFileSync(path.join(root, 'packages', 'web', 'dist', 'assets', 'index-a.js'), '');
  writeFileSync(path.join(root, 'packages', 'web', 'dist', 'assets', 'index-a.js.map'), '{}');
  return root;
}
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

const ENV = { SENTRY_AUTH_TOKEN: 'tok-secret', SENTRY_ORG: 'org', SENTRY_PROJECT: 'proj', SENTRY_RELEASE: 'abc123' };

describe('sentry-sourcemaps', () => {
  it('does nothing without SENTRY_AUTH_TOKEN', () => {
    const root = fixture();
    const calls: string[][] = [];
    const logs: string[] = [];
    const code = uploadSourceMaps({ env: {}, root, run: (a: string[]) => calls.push(a), log: (m: string) => logs.push(m) });
    assert.equal(code, 0);
    assert.equal(calls.length, 0);
    assert.match(logs.join(' '), /skipped/);
    assert.ok(existsSync(path.join(root, 'dist', 'server.js.map')));
  });

  it('injects then uploads each bundle, and removes only the web maps', () => {
    const root = fixture();
    const calls: string[][] = [];
    const logs: string[] = [];
    const code = uploadSourceMaps({ env: ENV, root, run: (a: string[]) => calls.push(a), log: (m: string) => logs.push(m) });
    assert.equal(code, 0);
    assert.deepEqual(
      calls.map((c) => c.slice(0, 2).join(' ')),
      ['sourcemaps inject', 'sourcemaps upload', 'sourcemaps inject', 'sourcemaps upload'],
    );
    assert.ok(calls[1]?.includes('abc123'));
    assert.ok(existsSync(path.join(root, 'dist', 'server.js.map')));
    const webAssets = readdirSync(path.join(root, 'packages', 'web', 'dist', 'assets'));
    assert.equal(webAssets.filter((f) => f.endsWith('.map')).length, 0);
    assert.ok(!logs.join('\n').includes('tok-secret'));
  });

  describe('web brotli files', () => {
    const body = (n: number) => `export const v${n}=${JSON.stringify('x'.repeat(4000))};\n`;
    function withBrotli(): { root: string; js: string; br: string } {
      const root = fixture();
      const js = path.join(root, 'packages', 'web', 'dist', 'assets', 'index-a.js');
      writeFileSync(js, body(1));
      const br = `${js}.br`;
      writeFileSync(br, brotliCompressSync(readFileSync(js)));
      return { root, js, br };
    }
    const inject = (js: string) => (a: string[]) => {
      if (a[1] === 'inject' && a[2]?.includes('web')) appendFileSync(js, '//# debugId=abc\n');
    };

    it('rebuilds .br files after inject rewrites the .js files', () => {
      const { root, js, br } = withBrotli();
      const code = uploadSourceMaps({ env: ENV, root, run: inject(js), log: () => {} });
      assert.equal(code, 0);
      assert.match(readFileSync(js, 'utf8'), /debugId=abc/);
      assert.deepEqual(brotliDecompressSync(readFileSync(br)), readFileSync(js));
    });

    it('rebuilds .br files even when the upload fails after inject', () => {
      const { root, js, br } = withBrotli();
      const code = uploadSourceMaps({
        env: ENV,
        root,
        log: () => {},
        run: (a: string[]) => {
          inject(js)(a);
          if (a[1] === 'upload' && a[a.length - 1]?.includes('web')) throw new Error('network down');
        },
      });
      assert.equal(code, 1);
      assert.deepEqual(brotliDecompressSync(readFileSync(br)), readFileSync(js));
    });
  });

  it('still removes the web maps when the upload fails', () => {
    const root = fixture();
    const code = uploadSourceMaps({
      env: ENV,
      root,
      log: () => {},
      run: () => {
        throw new Error('network down');
      },
    });
    assert.equal(code, 1);
    assert.ok(!existsSync(path.join(root, 'packages', 'web', 'dist', 'assets', 'index-a.js.map')));
  });

  it('fails when the org or project is missing, and still removes the web maps', () => {
    const root = fixture();
    const calls: string[][] = [];
    const code = uploadSourceMaps({ env: { SENTRY_AUTH_TOKEN: 'x' }, root, run: (a: string[]) => calls.push(a), log: () => {} });
    assert.equal(code, 1);
    assert.equal(calls.length, 0);
    assert.ok(!existsSync(path.join(root, 'packages', 'web', 'dist', 'assets', 'index-a.js.map')));
    assert.ok(existsSync(path.join(root, 'dist', 'server.js.map')));
  });

  it('removes the web maps when the git sha lookup throws', () => {
    const root = fixture();
    const env = { SENTRY_AUTH_TOKEN: 'x', SENTRY_ORG: 'org', SENTRY_PROJECT: 'proj' };
    assert.throws(() => uploadSourceMaps({ env, root, run: () => {}, log: () => {} }));
    assert.ok(!existsSync(path.join(root, 'packages', 'web', 'dist', 'assets', 'index-a.js.map')));
  });
});
