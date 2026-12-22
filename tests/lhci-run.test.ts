// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

// Runs scripts/lhci-run.sh with a stub npx, which keeps each Lighthouse config and audits nothing.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { hasCommand, makeTempDir, runScript, stubEnv, writeStub } from './_backup-stubs';

const HTTPS_AUDITS = ['is-on-https', 'redirects-http', 'uses-http2'];

function lhciConfigs(args: string[]) {
  const work = makeTempDir('lhci-run-');
  const bin = path.join(work, 'bin');
  const log = path.join(work, 'calls');
  // The script stops when the Playwright cache folder is missing.
  mkdirSync(path.join(work, '.cache', 'ms-playwright'), { recursive: true });
  writeStub(bin, 'npx', `for a in "$@"; do case "$a" in --config=*) cp "\${a#--config=}" "$STUB_LOG.$(wc -l < "$STUB_LOG" | tr -d " ")";; esac; done`);
  const result = runScript('scripts/lhci-run.sh', args, stubEnv(bin, log, { HOME: work }));
  assert.equal(result.status, 0, result.stderr);
  const [desktop, mobile] = [1, 2].map((n) => JSON.parse(readFileSync(`${log}.${n}`, 'utf8')).ci);
  return { desktop, mobile };
}

describe('scripts/lhci-run.sh', { skip: hasCommand('bash') ? false : 'needs bash' }, () => {
  it('audits only the local backend for "localhost", with the HTTPS audits off', () => {
    const { desktop, mobile } = lhciConfigs(['localhost']);
    for (const config of [desktop, mobile]) {
      assert.deepEqual(config.collect.url, ['http://127.0.0.1:4000/', 'http://127.0.0.1:4000/login', 'http://127.0.0.1:4000/cards']);
      for (const audit of HTTPS_AUDITS) assert.equal(config.assert.assertions[audit], 'off', audit);
    }
    assert.equal(desktop.collect.settings.preset, 'desktop');
    assert.equal(mobile.collect.settings.preset, undefined);
  });

  it('audits festie.us without an argument, with the HTTPS audits on', () => {
    const { desktop, mobile } = lhciConfigs([]);
    for (const config of [desktop, mobile]) {
      assert.deepEqual(config.collect.url, ['https://festie.us/', 'https://festie.us/login', 'https://festie.us/cards']);
      for (const audit of HTTPS_AUDITS) assert.equal(config.assert.assertions[audit], undefined, audit);
    }
  });
});
