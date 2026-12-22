import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';

import { ensureFestivalProfile, profileRefusal } from '../lib/festival-profile';

const REQ_USER = { userId: 'user-1', username: 'testuser' };
const USER = { id: 'user-1', username: 'testuser' };

function makeDeps(opts: { published?: boolean; existing?: any; orphan?: any; count?: number; max?: number; user?: any } = {}) {
  const profileCreated = mock.fn();
  const create = mock.fn(async (p: any) => p);
  const claimOrphan = mock.fn(async () => opts.orphan ?? null);
  const countByFestival = mock.fn(async () => opts.count ?? 0);
  const deps = {
    config: { MAX_PROFILES_PER_FESTIVAL: opts.max ?? 100 },
    log: { info: mock.fn(), warn: mock.fn(), error: mock.fn() },
    getUserFestivalProfile: mock.fn(async () => opts.existing ?? null),
    getUserById: mock.fn(async () => (opts.user === undefined ? USER : opts.user)),
    getProfiles: mock.fn(async () => []),
    createOpaqueId: (prefix: string) => `${prefix}-new`,
    emitter: { profileCreated },
    stores: {
      profiles: { claimOrphan, countByFestival, create },
      pool: { query: mock.fn(async () => ({ rows: opts.published === false ? [] : [{ '?column?': 1 }] })) },
    },
  };
  return { deps, profileCreated, create, claimOrphan };
}

describe('ensureFestivalProfile', () => {
  it('returns the existing profile without creating or re-announcing it', async () => {
    const existing = { id: 'prof-1', userId: 'user-1', festivalId: 'fest-1' };
    const { deps, create, claimOrphan, profileCreated } = makeDeps({ existing });
    const result = await ensureFestivalProfile(deps, REQ_USER, 'fest-1');
    assert.deepEqual(result, { profile: existing, user: USER });
    assert.equal(create.mock.callCount(), 0);
    assert.equal(claimOrphan.mock.callCount(), 0);
    assert.equal(profileCreated.mock.callCount(), 0);
  });

  it('claims an orphan profile matching the username', async () => {
    const orphan = { id: 'prof-orphan', userId: 'user-1', festivalId: 'fest-1' };
    const { deps, create, claimOrphan, profileCreated } = makeDeps({ orphan });
    const result = await ensureFestivalProfile(deps, REQ_USER, 'fest-1');
    assert.deepEqual(result, { profile: orphan, user: USER });
    assert.deepEqual((claimOrphan.mock.calls[0] as any).arguments, ['fest-1', 'user-1', 'testuser']);
    assert.equal(create.mock.callCount(), 0);
    assert.equal(profileCreated.mock.callCount(), 1);
  });

  it('returns limit when the festival is at its profile cap', async () => {
    const { deps, create } = makeDeps({ count: 5, max: 5 });
    assert.deepEqual(await ensureFestivalProfile(deps, REQ_USER, 'fest-1'), { error: 'limit' });
    assert.equal(create.mock.callCount(), 0);
  });

  it('creates a new profile and emits profileCreated', async () => {
    const { deps, create, profileCreated } = makeDeps();
    const result = await ensureFestivalProfile(deps, REQ_USER, 'fest-1');
    assert.equal(create.mock.callCount(), 1);
    const created = (create.mock.calls[0] as any).arguments[0];
    assert.equal(created.id, 'prof-new');
    assert.equal(created.festivalId, 'fest-1');
    assert.equal(created.userId, 'user-1');
    assert.equal(created.name, 'testuser');
    assert.ok(!('error' in result) || result.error === undefined);
    assert.equal(profileCreated.mock.callCount(), 1);
    assert.deepEqual((profileCreated.mock.calls[0] as any).arguments[0], { festivalId: 'fest-1', profile: created, user: USER });
  });

  it('reuses the winner profile when a concurrent create hits the unique index', async () => {
    const winner = { id: 'prof-winner', userId: 'user-1', festivalId: 'fest-1' };
    const { deps, create, profileCreated } = makeDeps();
    create.mock.mockImplementationOnce(async () => {
      throw Object.assign(new Error('duplicate key'), { code: '23505' });
    });
    deps.getUserFestivalProfile.mock.mockImplementationOnce(async () => winner, 1);
    assert.deepEqual(await ensureFestivalProfile(deps, REQ_USER, 'fest-1'), { profile: winner, user: USER });
    assert.equal(profileCreated.mock.callCount(), 0);
    assert.equal(create.mock.callCount(), 1);
    assert.equal(deps.getUserFestivalProfile.mock.callCount(), 2);
  });

  it('rethrows the unique violation when the re-read finds no profile', async () => {
    const { deps, create } = makeDeps();
    create.mock.mockImplementationOnce(async () => {
      throw Object.assign(new Error('duplicate key'), { code: '23505' });
    });
    await assert.rejects(ensureFestivalProfile(deps, REQ_USER, 'fest-1'), /duplicate key/);
  });

  it('returns user-missing when the winner profile user is gone', async () => {
    const winner = { id: 'prof-winner', userId: 'user-1', festivalId: 'fest-1' };
    const { deps, create } = makeDeps({ user: null });
    create.mock.mockImplementationOnce(async () => {
      throw Object.assign(new Error('duplicate key'), { code: '23505' });
    });
    deps.getUserFestivalProfile.mock.mockImplementationOnce(async () => winner, 1);
    assert.deepEqual(await ensureFestivalProfile(deps, REQ_USER, 'fest-1'), { error: 'user-missing' });
  });

  it('rethrows other create errors', async () => {
    const { deps, create } = makeDeps();
    create.mock.mockImplementationOnce(async () => {
      throw new Error('boom');
    });
    await assert.rejects(ensureFestivalProfile(deps, REQ_USER, 'fest-1'), /boom/);
  });

  it('returns festival-unavailable for a draft, even when the profile already exists', async () => {
    const existing = { id: 'prof-1', userId: 'user-1', festivalId: 'fest-1' };
    const { deps, create } = makeDeps({ published: false, existing });
    assert.deepEqual(await ensureFestivalProfile(deps, REQ_USER, 'fest-1'), { error: 'festival-unavailable' });
    assert.equal(create.mock.callCount(), 0);
  });

  it('returns user-missing when the user row is gone', async () => {
    const { deps } = makeDeps({ user: null });
    assert.deepEqual(await ensureFestivalProfile(deps, REQ_USER, 'fest-1'), { error: 'user-missing' });
  });
});

describe('profileRefusal', () => {
  it('gives crew create, reform and join the same reply for each error', () => {
    assert.deepEqual(profileRefusal('festival-unavailable'), { status: 404, code: 'NOT_FOUND', message: 'Festival not found' });
    assert.deepEqual(profileRefusal('limit'), {
      status: 400,
      code: 'MAX_LIMIT_REACHED',
      message: 'This festival has reached its member limit on Festie.',
    });
    assert.deepEqual(profileRefusal('user-missing'), { status: 404, code: 'NOT_FOUND', message: 'User not found' });
  });
});
