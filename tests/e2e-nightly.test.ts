/**
 * scripts/e2e-nightly.sh provisions its Playwright toolchain again when the pin
 * changes or when the last browser install failed. npm and playwright are stubs.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { makeTempDir, runScript, stubEnv, writeStub } from './_backup-stubs.js';

const NPM_STUB = `
mkdir -p node_modules/.bin
cat > node_modules/.bin/playwright <<'PW'
#!/usr/bin/env bash
echo "playwright $*" >> "$STUB_LOG"
if [ "$1" = install ]; then exit "\${BROWSER_INSTALL_EXIT:-0}"; fi
PW
chmod +x node_modules/.bin/playwright`;

describe('e2e-nightly.sh provisioning', () => {
  it('provisions once per pinned version and retries after a failed browser install', () => {
    const home = makeTempDir('festie-e2e-nightly-');
    const bin = path.join(home, 'bin');
    const log = path.join(home, 'calls.log');
    writeStub(bin, 'npm', NPM_STUB);

    const run = (extra: Record<string, string> = {}) => {
      writeFileSync(log, '');
      const { status } = runScript('scripts/e2e-nightly.sh', ['--list'], stubEnv(bin, log, { HOME: home, ...extra }));
      const calls = readFileSync(log, 'utf8');
      return { status, installed: calls.includes('playwright install chromium'), tested: calls.includes('playwright test') };
    };

    assert.deepEqual(run({ BROWSER_INSTALL_EXIT: '1' }), { status: 1, installed: true, tested: false });
    assert.deepEqual(run(), { status: 0, installed: true, tested: true });
    assert.deepEqual(run(), { status: 0, installed: false, tested: true });

    const stamp = path.join(home, '.festie-e2e', '.pw-version');
    assert.ok(existsSync(stamp));
    writeFileSync(stamp, '1.0.0\n');
    assert.deepEqual(run(), { status: 0, installed: true, tested: true });
  });
});
