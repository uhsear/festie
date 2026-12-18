import { describe, it, expect, vi, beforeEach } from 'vitest';

const state = { checkSession: vi.fn() };
vi.mock('@festie/shared', () => ({ useAuthStore: { getState: () => state } }));

import { probeSession } from './sessionProbe';

describe('probeSession', () => {
  beforeEach(() => {
    state.checkSession = vi.fn();
  });

  it('shares one GET /auth/me between callers that ask while it is in flight', async () => {
    let finish: (ok: boolean) => void = () => {};
    state.checkSession.mockReturnValue(new Promise<boolean>((resolve) => (finish = resolve)));
    const first = probeSession();
    const second = probeSession();
    expect(state.checkSession).toHaveBeenCalledTimes(1);
    finish(true);
    await expect(Promise.all([first, second])).resolves.toEqual([true, true]);
  });

  it('asks again once the earlier answer is in, so a later check is never stale', async () => {
    state.checkSession.mockResolvedValue(false);
    await probeSession();
    await probeSession();
    expect(state.checkSession).toHaveBeenCalledTimes(2);
  });

  it('frees the slot after a failure', async () => {
    state.checkSession.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(true);
    await expect(probeSession()).rejects.toThrow('offline');
    await expect(probeSession()).resolves.toBe(true);
  });
});
