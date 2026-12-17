import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ACCOUNT_REACTIVATED_MESSAGE } from '@festie/shared/stores';
import { afterSignedIn } from './discordSignedIn';
import { setPendingInvite } from './pendingInvite';
import { setReturnTo, takeReturnTo } from './returnTo';

const showToast = vi.hoisted(() => vi.fn());

vi.mock('@festie/shared/stores', () => ({
  ACCOUNT_REACTIVATED_MESSAGE: 'Welcome back',
  useUIStore: { getState: () => ({ showToast }) },
}));

beforeEach(() => {
  showToast.mockReset();
  setPendingInvite(null);
  setReturnTo(null);
});

describe('afterSignedIn', () => {
  it('toasts a reactivated account and does not navigate without an invite', () => {
    const replace = vi.fn();
    expect(afterSignedIn(true, replace)).toBe(false);
    expect(showToast).toHaveBeenCalledWith(ACCOUNT_REACTIVATED_MESSAGE, { kind: 'success' });
    expect(replace).not.toHaveBeenCalled();
  });

  it('stays quiet for an account that was not reactivated', () => {
    afterSignedIn(false, vi.fn());
    expect(showToast).not.toHaveBeenCalled();
  });

  it('finishes the invite join the guest started and clears the return path', () => {
    const replace = vi.fn();
    setPendingInvite('ABCD1234');
    setReturnTo('/join/ABCD1234');
    expect(afterSignedIn(false, replace)).toBe(true);
    expect(replace).toHaveBeenCalledWith('/join/ABCD1234');
    expect(takeReturnTo()).toBeNull();
  });
});
