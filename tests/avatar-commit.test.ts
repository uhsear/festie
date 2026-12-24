import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, mock, test } from 'node:test';

import { commitAvatar } from '../lib/auth/avatar-commit';
import { avatarStorage } from '../lib/avatar-storage';
import { createBackgroundTasks } from '../lib/background-tasks';

const KEY = 'a'.repeat(24);
const FAILED = { message: 'Avatar write failed during upload' };

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-commit-'));
});
afterEach(() => {
  mock.timers.reset();
  fs.rmSync(root, { recursive: true, force: true });
});

const fileFor = (key: string) => path.join(root, `${key}.webp`);
const read = (key: string) => fs.readFileSync(fileFor(key), 'utf8');

type Overrides = { avatarKey: string | null; update: (userId: string, fields: any) => Promise<unknown>; [dep: string]: unknown };

function commit({ avatarKey, update, ...overrides }: Overrides) {
  return commitAvatar('u1', Buffer.from('new'), {
    stores: { users: { update } },
    log: { warn() {} },
    runUserTask: (_userId: string, task: () => Promise<unknown>) => task(),
    getUserById: async () => ({ id: 'u1', avatarKey }),
    invalidateUserCache() {},
    writeAvatarFile: (key: string, buffer: Buffer) => avatarStorage.writeFileAtomic(fileFor(key), buffer),
    removeAvatarFile: async (key: string | null) => {
      if (key) await avatarStorage.removeFile(fileFor(key));
    },
    createVersionToken: () => 'v2',
    ...overrides,
  });
}

const saved = async (_userId: string, fields: any) => ({ id: 'u1', ...fields });
const dbDown = async () => {
  throw new Error('db down');
};

describe('commitAvatar: a saved upload', () => {
  test('writes the new photo under a new key and removes the old file', async () => {
    fs.writeFileSync(fileFor(KEY), 'old');
    const user: any = await commit({ avatarKey: KEY, update: saved });
    assert.match(user.avatarKey, /^[a-f0-9]{24}$/);
    assert.notEqual(user.avatarKey, KEY);
    assert.deepEqual(fs.readdirSync(root), [`${user.avatarKey}.webp`]);
    assert.equal(read(user.avatarKey), 'new');
  });

  test('succeeds and logs when the old file cannot be removed', async () => {
    const warn = mock.fn();
    const removeAvatarFile = async () => {
      throw new Error('EACCES');
    };
    const user: any = await commit({ avatarKey: KEY, update: saved, removeAvatarFile, log: { warn } });
    assert.equal(read(user.avatarKey), 'new');
    assert.equal(warn.mock.callCount(), 1);
  });

  test('drops the cached user before the next task of that user reads the key', async () => {
    let cached: any = { id: 'u1', avatarKey: null };
    let row = cached;
    const deps = {
      getUserById: async () => (cached ??= row),
      invalidateUserCache: () => {
        cached = null;
      },
    };
    const update = async (_userId: string, fields: any) => (row = { ...row, ...fields });
    let keyInNextTask: string | null = null;
    await commit({
      avatarKey: null,
      update,
      ...deps,
      runUserTask: async (_userId: string, task: () => Promise<unknown>) => {
        const result = await task();
        keyInNextTask = (await deps.getUserById()).avatarKey;
        return result;
      },
    });
    assert.ok(row.avatarKey);
    assert.equal(keyInNextTask, row.avatarKey);
  });
});

describe('commitAvatar: a failed upload', () => {
  test('keeps the old photo when users.update fails, and leaves the new file to the sweep', async () => {
    fs.writeFileSync(fileFor(KEY), 'old');
    await assert.rejects(commit({ avatarKey: KEY, update: dbDown }), FAILED);
    assert.equal(read(KEY), 'old');
    // The database may have committed before the error, so the row can point at the new file.
    assert.equal(fs.readdirSync(root).length, 2);
  });

  test('keeps the old photo when the write fails', async () => {
    fs.writeFileSync(fileFor(KEY), 'old');
    const writeAvatarFile = async () => {
      throw new Error('ENOSPC');
    };
    await assert.rejects(commit({ avatarKey: KEY, update: saved, writeAvatarFile }), FAILED);
    assert.equal(read(KEY), 'old');
    assert.deepEqual(fs.readdirSync(root), [`${KEY}.webp`]);
  });

  test('keeps the old photo and removes the new file when the account is deleted during the upload', async () => {
    fs.writeFileSync(fileFor(KEY), 'old');
    assert.equal(await commit({ avatarKey: KEY, update: async () => null }), null);
    assert.equal(read(KEY), 'old');
    assert.deepEqual(fs.readdirSync(root), [`${KEY}.webp`]);
  });
});

test('the orphan sweep keeps the file of an upload that is not in the database yet', async () => {
  fs.writeFileSync(fileFor('orphan'), 'x');
  mock.timers.enable({ apis: ['setInterval'] });
  const state = {
    timers: [], rateLimits: new Map(), routeRateLimits: new Map(), authRateLimits: new Map(),
    socketRateLimits: new Map(), onlineUsers: new Map(),
  };
  createBackgroundTasks(
    {
      config: { SESSION_TTL: 1, SESSION_CLEANUP_INTERVAL_MS: 1e9, MEMORY_CHECK_INTERVAL_MS: 1e9 },
      state,
      stores: {
        sessions: { deleteExpiredUserSessions: async () => {} },
        pool: { query: async () => ({ rows: [], rowCount: 0 }) },
        auditLog: { cleanup: async () => 0 },
        crews: { meetingPoints: { expireStale: async () => ({ rowCount: 0 }) } },
      },
      log: { info() {}, warn() {}, error() {}, debug() {} },
      avatarDirPath: () => root,
    },
    { io: { of: () => ({ sockets: new Map() }), engine: { clientsCount: 0 } } },
  );
  const update = async (_userId: string, fields: any) => {
    mock.timers.tick(6 * 60 * 60 * 1000);
    // The sweep runs on real file system calls, so wait until it has removed the true orphan and a little longer.
    for (let i = 0; i < 200 && fs.existsSync(fileFor('orphan')); i++) await new Promise((r) => setTimeout(r, 10));
    await new Promise((r) => setTimeout(r, 100));
    return { id: 'u1', ...fields };
  };
  const user: any = await commit({ avatarKey: null, update });
  assert.deepEqual(fs.readdirSync(root), [`${user.avatarKey}.webp`]);
});
