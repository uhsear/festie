import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { dumpStamp, hasCommand, makeTempDir, runScript, stubEnv, writeStub } from './_backup-stubs';

const skip = hasCommand('flock') ? false : 'needs util-linux flock (Linux)';
const SCRIPT = 'scripts/backup-offsite-git.sh';

// A skipped suite is not counted in the summary, so report the skip as a skipped test too.
if (skip) it('scripts/backup-offsite-git.sh suite', { skip }, () => {});

describe('scripts/backup-offsite-git.sh', { skip }, () => {
  let work: string;
  let backupDir: string;
  let remote: string;
  let env: NodeJS.ProcessEnv;

  const log = () => readFileSync(path.join(backupDir, 'offsite-git.log'), 'utf8');
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const commits = () => git(remote, 'rev-list', '--count', 'main');
  /** The files in the remote's dumps folder; none while the repo has no main branch. */
  const pushed = () =>
    git(remote, 'branch', '--list', 'main') === ''
      ? []
      : git(remote, 'ls-tree', '--name-only', 'main:dumps').split('\n').sort();
  /** Pushes one ordinary commit per name, as the job did before it dropped the history. */
  function seedRemote(names: string[]): string {
    const seed = path.join(work, 'seed');
    git(work, 'clone', '-q', remote, seed);
    mkdirSync(path.join(seed, 'dumps'));
    for (const name of names) {
      writeFileSync(path.join(seed, 'dumps', name), `data of ${name}`);
      git(seed, 'add', '-A');
      git(seed, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '-m', name);
    }
    git(seed, 'push', '-q', 'origin', 'HEAD:main');
    return seed;
  }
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
    remote = path.join(work, 'remote.git');
    mkdirSync(backupDir, { recursive: true });
    git(work, 'init', '-q', '--bare', '-b', 'main', remote);
    const bin = path.join(work, 'bin');
    // Only the decrypt-to-verify step calls gpg now: the dump is already encrypted.
    writeStub(bin, 'gpg', 'while [ $# -gt 0 ]; do [ "$1" = "--output" ] && echo decrypted > "$2"; shift; done; exit "${GPG_RC:-0}"');
    writeStub(bin, 'pg_restore', 'echo "pg_restore: stub failure" >&2; exit "${PG_RESTORE_RC:-0}"');
    env = stubEnv(bin, path.join(work, 'stub.log'), {
      BACKUP_DIR: backupDir,
      BACKUP_GIT_CLONE: path.join(work, 'clone'),
      BACKUP_GIT_REPO: `file://${remote}`,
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
  });

  it('pushes a byte copy of the on-host file and never encrypts it again', () => {
    const name = writeDump(1);
    assert.equal(run().status, 0, log());
    assert.equal(git(remote, 'show', `main:dumps/${name}`), 'x'.repeat(300));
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
    }
    seedRemote([...stems.values()].flatMap((stem) => [`${stem}.gpg`, `${stem}.counts`]));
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
  });

  it('leaves one commit, so a full clone no longer holds a pruned dump', () => {
    const old = `fp_${dumpStamp(100 * 24)}.dump.gpg`;
    const recent = `fp_${dumpStamp(5 * 24)}.dump.gpg`;
    const oldBlob = git(seedRemote([old, recent]), 'rev-parse', `HEAD:dumps/${old}`);
    const name = writeDump(1);
    assert.equal(run().status, 0, log());
    assert.equal(commits(), '1');
    assert.deepEqual(pushed(), [recent, name, counts(name)].sort());
    const fresh = path.join(work, 'fresh');
    git(work, 'clone', '-q', `file://${remote}`, fresh);
    const objects = git(fresh, 'cat-file', '--batch-all-objects', '--batch-check=%(objectname)').split('\n');
    assert.ok(!objects.includes(oldBlob));
  });

  it('starts from an empty repo and keeps the earlier dump on the next run', () => {
    const first = writeDump(2);
    assert.equal(run().status, 0, log());
    const second = writeDump(1);
    assert.equal(run().status, 0, log());
    assert.equal(commits(), '1');
    assert.deepEqual(pushed(), [first, counts(first), second, counts(second)].sort());
  });

  it('ignores what an interrupted run left in the local clone', () => {
    const first = writeDump(2);
    assert.equal(run().status, 0, log());
    const second = writeDump(1);
    const left = path.join(work, 'clone', 'dumps');
    writeFileSync(path.join(left, second), 'cut off');
    writeFileSync(path.join(left, first), 'cut off');
    assert.equal(run().status, 0, log());
    for (const name of [first, second]) assert.equal(git(remote, 'show', `main:dumps/${name}`), 'x'.repeat(300));
  });

  for (const broken of ['ls-remote', 'clone']) {
    it(`exits 1 and leaves the remote alone when git ${broken} fails`, () => {
      seedRemote([`fp_${dumpStamp(5 * 24)}.dump.gpg`]);
      const before = git(remote, 'rev-parse', 'main');
      writeDump(1);
      const real = execFileSync('bash', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
      writeStub(path.join(work, 'bin'), 'git', `[ "$1" = "${broken}" ] && exit 1; exec ${real} "$@"`);
      assert.equal(run().status, 1);
      assert.equal(git(remote, 'rev-parse', 'main'), before);
    });
  }

  it('does not overwrite a push that another host made during the run', () => {
    seedRemote([`fp_${dumpStamp(5 * 24)}.dump.gpg`]);
    writeDump(1);
    const other = `git -C ${path.join(work, 'seed')} -c user.name=t -c user.email=t@example.invalid commit -q --allow-empty -m other`;
    const real = execFileSync('bash', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
    writeStub(path.join(work, 'bin'), 'git', `if [ "$1" = push ]; then ${other.replace('git', real)}; ${real} -C ${path.join(work, 'seed')} push -q origin HEAD:main; fi; exec ${real} "$@"`);
    assert.equal(run().status, 1);
    assert.match(log(), /git push failed/);
    assert.equal(git(remote, 'log', '-1', '--format=%s', 'main'), 'other');
  });
});
