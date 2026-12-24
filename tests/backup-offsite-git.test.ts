import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { dumpStamp, hasCommand, makeTempDir, runScript, stubEnv, writeStub } from './_backup-stubs';

const skip = hasCommand('flock') ? false : 'needs util-linux flock (Linux)';
const SCRIPT = 'scripts/backup-offsite-git.sh';

// A skipped suite is not counted in the summary, so report the skip as a skipped test too.
if (skip) it('scripts/backup-offsite-git.sh suite', { skip }, () => {});

describe('scripts/backup-offsite-git.sh', { skip }, () => {
  let work: string;
  let backupDir: string;
  let dumpsDir: string;
  let env: NodeJS.ProcessEnv;

  const log = () => readFileSync(path.join(backupDir, 'offsite-git.log'), 'utf8');
  const pushed = () => readdirSync(dumpsDir).sort();
  const run = (extra: Record<string, string> = {}) => runScript(SCRIPT, [], { ...env, ...extra });
  const counts = (gpgName: string) => gpgName.replace(/\.gpg$/, '.counts');

  function writeDump(hoursAgo: number, opts: { weekly?: boolean; counts?: boolean } = {}): string {
    // backup-pg.sh leaves dumps already encrypted: fp_<stamp>.dump.gpg, with fp_<stamp>.dump.counts beside it.
    const name = `fp_${dumpStamp(hoursAgo)}${opts.weekly ? '_weekly' : ''}.dump.gpg`;
    writeFileSync(path.join(backupDir, name), 'x'.repeat(300));
    if (opts.counts !== false && !opts.weekly) writeFileSync(path.join(backupDir, counts(name)), 'users|1|\n');
    return name;
  }

  beforeEach(() => {
    work = makeTempDir('festie-offsite-test-');
    backupDir = path.join(work, 'backups');
    dumpsDir = path.join(work, 'clone', 'dumps');
    mkdirSync(backupDir, { recursive: true });
    mkdirSync(path.join(work, 'clone', '.git'), { recursive: true }); // skips the first-run clone
    mkdirSync(dumpsDir, { recursive: true });
    const bin = path.join(work, 'bin');
    // diff exits 1 so the script sees changes; rm exits 1 so its plain rm -f fallback runs.
    writeStub(bin, 'git', 'case "$*" in "diff --cached --quiet"|"diff --quiet"|"rm "*) exit 1;; commit-tree*) echo c0ffee;; esac; exit 0');
    // Only the decrypt-to-verify step calls gpg now: the dump is already encrypted.
    writeStub(bin, 'gpg', 'while [ $# -gt 0 ]; do [ "$1" = "--output" ] && echo decrypted > "$2"; shift; done; exit "${GPG_RC:-0}"');
    writeStub(bin, 'pg_restore', 'echo "pg_restore: stub failure" >&2; exit "${PG_RESTORE_RC:-0}"');
    env = stubEnv(bin, path.join(work, 'stub.log'), {
      BACKUP_DIR: backupDir,
      BACKUP_GIT_CLONE: path.join(work, 'clone'),
      BACKUP_GIT_REPO: 'git@example.invalid:backups.git',
      BACKUP_GPG_PASSPHRASE: 'pw',
      FESTIVAL_MODE_FLAG: path.join(work, 'no-festival-mode'),
      HOME: work,
    });
    delete env.BACKUP_LOCK_WAIT;
    delete env.PG_RESTORE_RC;
  });

  it('pushes the newest dump with its sidecar', () => {
    const name = writeDump(1);
    const r = run();
    assert.equal(r.status, 0, r.stdout + r.stderr + log());
    assert.deepEqual(pushed(), [counts(name), name]);
    assert.match(readFileSync(path.join(work, 'stub.log'), 'utf8'), /^git push /m);
  });

  it('pushes a byte copy of the on-host file and never encrypts it again', () => {
    const name = writeDump(1);
    assert.equal(run().status, 0, log());
    assert.equal(readFileSync(path.join(dumpsDir, name), 'utf8'), 'x'.repeat(300));
    const calls = readFileSync(path.join(work, 'stub.log'), 'utf8');
    assert.doesNotMatch(calls, /--symmetric/);
    assert.match(calls, /^gpg .*--decrypt/m, 'gpg only decrypts, to check the dump');
  });

  it('exits 1 and leaves the dump alone when it cannot be decrypted', () => {
    const name = writeDump(1);
    const r = run({ GPG_RC: '2' });
    assert.equal(r.status, 1);
    assert.match(log(), /could not decrypt/);
    assert.ok(existsSync(path.join(backupDir, name)));
    assert.ok(!existsSync(path.join(backupDir, `${name}.bad`)));
    assert.deepEqual(pushed(), []);
    assert.deepEqual(readdirSync(backupDir).filter((f) => f.startsWith('.offsite-verify')), [], 'no plaintext temp file is left');
  });

  it('fails on a dump older than 26 h', () => {
    writeDump(27);
    assert.equal(run().status, 1);
    assert.match(log(), /older than 26 h/);
    assert.deepEqual(pushed(), []);
  });

  it('accepts a 25 h dump normally but fails a 3 h dump in festival mode', () => {
    writeDump(25);
    assert.equal(run().status, 0, log());

    writeFileSync(path.join(work, 'festival-mode'), '');
    const stale = writeDump(3);
    const r = run({ FESTIVAL_MODE_FLAG: path.join(work, 'festival-mode') });
    assert.equal(r.status, 1);
    assert.match(log(), new RegExp(`${stale} is older than 2 h`));
  });

  it('renames a corrupt dump to .bad and exits 1', () => {
    const name = writeDump(1);
    const r = run({ PG_RESTORE_RC: '1' });
    assert.equal(r.status, 1);
    assert.ok(existsSync(path.join(backupDir, `${name}.bad`)));
    assert.ok(!existsSync(path.join(backupDir, name)));
    assert.match(log(), /renamed to .*\.bad/);
    assert.match(log(), /stub failure/);
    assert.deepEqual(pushed(), []);
  });

  it('leaves the dump in place when pg_restore cannot run (exit 127)', () => {
    const name = writeDump(1);
    const r = run({ PG_RESTORE_RC: '127' });
    assert.equal(r.status, 1);
    assert.ok(existsSync(path.join(backupDir, name)));
    assert.ok(!existsSync(path.join(backupDir, `${name}.bad`)));
    assert.match(log(), /could not run/);
  });

  it('exits 75 without waiting when BACKUP_LOCK_WAIT=0 and the lock is held', async () => {
    writeDump(1);
    const holder = spawn('bash', ['-c', 'exec 9>"$1"; flock 9; sleep 4', '_', path.join(backupDir, '.backup.lock')], { stdio: 'ignore' });
    await new Promise((resolve) => setTimeout(resolve, 500));
    try {
      const r = run({ BACKUP_LOCK_WAIT: '0' });
      assert.equal(r.status, 75, r.stdout + r.stderr);
      assert.match(log(), /lock held, skipped/);
      assert.deepEqual(pushed(), []);
    } finally {
      holder.kill();
    }
  });

  it('never selects a _weekly copy, even when it is newer', () => {
    const daily = writeDump(5);
    writeDump(2, { weekly: true });
    const r = run();
    assert.equal(r.status, 0, r.stdout + r.stderr + log());
    assert.deepEqual(pushed(), [counts(daily), daily]);
  });

  it('prunes a sidecar together with its dump and keeps the pair of a kept dump', () => {
    const stems = new Map<number, string>(); // stamps taken once: dumpStamp moves with the clock
    for (let day = 2; day <= 121; day++) {
      const stem = `fp_${dumpStamp(day * 24)}.dump`;
      stems.set(day, stem);
      writeFileSync(path.join(dumpsDir, `${stem}.gpg`), 'old');
      writeFileSync(path.join(dumpsDir, `${stem}.counts`), 'users|1|\n');
    }
    const name = writeDump(1);
    const r = run();
    assert.equal(r.status, 0, r.stdout + r.stderr + log());
    const files = new Set(pushed());
    assert.ok(files.has(name) && files.has(counts(name)), 'the new pair is pushed');
    const kept = (day: number) => files.has(`${stems.get(day)}.gpg`);
    assert.ok(kept(5), 'a 5-day-old dump stays');
    assert.ok(!kept(100), 'a 100-day-old dump is pruned');
    for (const [day, stem] of stems) {
      assert.equal(files.has(`${stem}.gpg`), files.has(`${stem}.counts`), `day ${day}: dump and sidecar must agree`);
    }
  });

  it('pushes, then exits 1, when the retention step fails', () => {
    const name = writeDump(1);
    writeStub(path.join(work, 'bin'), 'node', 'exit 1');
    const r = run();
    assert.equal(r.status, 1);
    assert.match(log(), /retention prune failed/);
    assert.ok(pushed().includes(name), 'the new dump is still pushed');
    assert.match(readFileSync(path.join(work, 'stub.log'), 'utf8'), /^git push /m);
  });

  describe('with real git and a local remote', () => {
    let remote: string;
    const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    const tree = () => git(remote, 'ls-tree', '-r', '--name-only', 'main').split('\n').sort();
    const objects = (repo: string) => git(repo, 'cat-file', '--batch-all-objects', '--batch-check=%(objectname)').split('\n');

    beforeEach(() => {
      rmSync(path.join(work, 'bin', 'git'));
      rmSync(path.join(work, 'clone'), { recursive: true });
      remote = path.join(work, 'remote.git');
      git(work, 'init', '-q', '--bare', '-b', 'main', remote);
      env.BACKUP_GIT_REPO = `file://${remote}`;
    });

    it('fills an empty repo', () => {
      const name = writeDump(1);
      assert.equal(run().status, 0, log());
      assert.deepEqual(tree(), [`dumps/${counts(name)}`, `dumps/${name}`]);
    });

    it('leaves one commit, so a pruned dump is in neither the remote history nor the local clone', () => {
      const seed = path.join(work, 'seed');
      const old = `fp_${dumpStamp(100 * 24)}.dump.gpg`;
      const recent = `fp_${dumpStamp(5 * 24)}.dump.gpg`;
      git(work, 'clone', '-q', remote, seed);
      mkdirSync(path.join(seed, 'dumps'));
      for (const name of [old, recent]) {
        writeFileSync(path.join(seed, 'dumps', name), `data of ${name}`);
        git(seed, 'add', '-A');
        git(seed, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '-m', name);
      }
      git(seed, 'push', '-q', 'origin', 'HEAD:main');
      const oldBlob = git(seed, 'rev-parse', `HEAD:dumps/${old}`);

      const first = writeDump(2);
      assert.equal(run().status, 0, log());
      assert.equal(git(remote, 'rev-list', '--count', 'main'), '1');
      assert.deepEqual(tree(), [recent, first, counts(first)].map((n) => `dumps/${n}`).sort());
      const fresh = path.join(work, 'fresh');
      git(work, 'clone', '-q', `file://${remote}`, fresh);
      assert.ok(!objects(fresh).includes(oldBlob), 'a full clone does not hold the pruned dump');
      assert.ok(!objects(path.join(work, 'clone')).includes(oldBlob), 'the local clone does not hold it');

      const second = writeDump(1);
      assert.equal(run().status, 0, log());
      assert.equal(git(remote, 'rev-list', '--count', 'main'), '1', 'the next run replaces the commit');
      assert.ok(tree().includes(`dumps/${recent}`) && tree().includes(`dumps/${first}`) && tree().includes(`dumps/${second}`));
    });

    it('refuses to replace a repo it could not read', () => {
      writeDump(2);
      assert.equal(run().status, 0, log());
      const before = git(remote, 'rev-parse', 'main');
      rmSync(path.join(work, 'clone'), { recursive: true });
      writeDump(1);
      // Clone and fetch fail, push works: the run knows nothing about the remote's dumps.
      const real = execFileSync('bash', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
      writeStub(path.join(work, 'bin'), 'git', `case "$1" in clone|fetch) exit 1;; esac; exec ${real} "$@"`);
      assert.equal(run().status, 1);
      assert.match(log(), /git push failed/);
      assert.equal(git(remote, 'rev-parse', 'main'), before);
    });
  });
});
