import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

const script = join(__dirname, '..', 'ota.sh');
const workflow = join(__dirname, '..', '..', '..', '.github', 'workflows', 'mobile-ota.yml');
// The fake npx prints this first. A run that reaches the publish line without it
// ran something other than the fake, so every publish run asserts it.
const SENTINEL = 'FAKE_NPX_RAN';
const hasBash = spawnSync('bash', ['-c', 'true']).status === 0;

describe.skipIf(!hasBash)('ota.sh', () => {
  let fakeBin: string;

  beforeAll(() => {
    fakeBin = mkdtempSync(join(tmpdir(), 'ota-fake-npx-'));
    const fake = join(fakeBin, 'npx');
    writeFileSync(fake, `#!/usr/bin/env bash\nprintf "%s\\n" ${SENTINEL} "$@"\n`);
    chmodSync(fake, 0o755);
  });
  afterAll(() => rmSync(fakeBin, { recursive: true, force: true }));

  const run = (args: string[], env: Record<string, string> = {}) => {
    const r = spawnSync('bash', [script, ...args], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${fakeBin}${delimiter}${process.env.PATH}`,
        // Fail closed: even if the real eas-cli ran, it would find no token and no login.
        EXPO_TOKEN: '',
        HOME: fakeBin,
        USERPROFILE: fakeBin,
        FESTIE_APPLE_SIGNIN: '1',
        GOOGLE_IOS_URL_SCHEME: 'com.example.app',
        FESTIE_LIVE_ACTIVITY: '0',
        ...env,
      },
    });
    const out = r.stdout.split('\n');
    if (r.status === 0 && !args.includes('--check')) expect(out[0]).toBe(SENTINEL);
    return { code: r.status, out, err: r.stderr };
  };
  const flag = (out: string[], name: string) => out[out.indexOf(name) + 1];

  it('--check exits 0 when both flags are set', () => {
    expect(run(['--check']).code).toBe(0);
  });

  it('--check exits 1 when FESTIE_APPLE_SIGNIN is not 1', () => {
    expect(run(['--check'], { FESTIE_APPLE_SIGNIN: '0' }).code).toBe(1);
  });

  it('defaults to platform all and environment production for branch production', () => {
    const { code, out } = run(['production', 'msg']);
    expect(code).toBe(0);
    expect(flag(out, '--platform')).toBe('all');
    expect(flag(out, '--environment')).toBe('production');
    expect(out).toContain('--non-interactive');
  });

  it('maps branch staging to environment preview', () => {
    expect(flag(run(['staging', 'msg']).out, '--environment')).toBe('preview');
    expect(flag(run(['preview', 'msg']).out, '--environment')).toBe('preview');
  });

  it('passes --platform ios when asked', () => {
    expect(flag(run(['--platform', 'ios', 'staging', 'msg']).out, '--platform')).toBe('ios');
  });

  it('rejects an unknown platform with exit 2', () => {
    expect(run(['--platform', 'web', 'staging', 'msg']).code).toBe(2);
  });

  it('mobile-ota.yml keeps the same branch-to-environment map as ota.sh', () => {
    const yml = readFileSync(workflow, 'utf8');
    expect(yml).toContain('production) ENVIRONMENT=production ;;');
    expect(yml).toContain('staging|preview) ENVIRONMENT=preview ;;');
    expect(yml).toContain('--environment "$ENVIRONMENT"');
  });

  it('rejects an unknown branch without --environment', () => {
    expect(run(['feature-x', 'msg']).code).toBe(2);
    const { code, out } = run(['--environment', 'preview', 'feature-x', 'msg']);
    expect(code).toBe(0);
    expect(flag(out, '--environment')).toBe('preview');
  });
});
