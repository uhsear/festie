import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useResendVerification, useVerificationSent } from './useResendVerification';
import { useAuthStore } from '../stores/authStore';
import { useUIStore } from '../stores/uiStore';
import { ACCOUNT_COPY } from '../constants/accountSettings';

const resendVerification = vi.fn();
// The persisted setState returns a promise, which would make a plain `act` asynchronous.
const setEmail = (email: string) => void useAuthStore.setState({ user: { id: 'me', email } } as never);

describe('useResendVerification', () => {
  beforeEach(() => {
    resendVerification.mockReset();
    useAuthStore.setState({ resendVerification } as never);
  });

  it('is busy during the request and sent after it', async () => {
    let finish!: () => void;
    resendVerification.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    const { result } = renderHook(() => useResendVerification());
    let done!: Promise<void>;
    act(() => void (done = result.current.resend()));
    expect(result.current).toMatchObject({ busy: true, sent: false, error: '' });
    await act(async () => {
      finish();
      await done;
    });
    expect(result.current).toMatchObject({ busy: false, sent: true, error: '' });
  });

  it('keeps the failure message until the next try', async () => {
    resendVerification.mockRejectedValueOnce('offline').mockResolvedValueOnce(undefined);
    const { result } = renderHook(() => useResendVerification());
    await act(() => result.current.resend());
    expect(result.current).toMatchObject({ busy: false, sent: false, error: ACCOUNT_COPY.emailSendFailed });
    await act(() => result.current.resend());
    expect(result.current).toMatchObject({ busy: false, sent: true, error: '' });
  });

  // What another control's send does to the shared record.
  const sendElsewhere = () => useUIStore.setState({ verificationSent: { email: 'a@b.co', at: Date.now() } });

  it('drops a failure once another control sends the link, and shows a newer one', async () => {
    useUIStore.setState({ verificationSent: null });
    resendVerification.mockRejectedValue('offline');
    const { result } = renderHook(() => useResendVerification());
    await act(() => result.current.resend());
    expect(result.current.error).toBe(ACCOUNT_COPY.emailSendFailed);
    act(sendElsewhere);
    expect(result.current.error).toBe('');
    await act(() => result.current.resend());
    expect(result.current.error).toBe(ACCOUNT_COPY.emailSendFailed);
  });

  it('sends nothing while the cooldown for this address runs, and sends again after it', async () => {
    setEmail('a@b.co');
    try {
      sendElsewhere();
      const { result } = renderHook(() => useResendVerification());
      await act(() => result.current.resend());
      expect(resendVerification).not.toHaveBeenCalled();
      useUIStore.setState({ verificationSent: { email: 'a@b.co', at: Date.now() - 30_000 } });
      await act(() => result.current.resend());
      expect(resendVerification).toHaveBeenCalledTimes(1);
    } finally {
      useAuthStore.setState({ user: null } as never);
      useUIStore.setState({ verificationSent: null });
    }
  });

  it('drops a failure that ends after another control sent the link', async () => {
    useUIStore.setState({ verificationSent: null });
    resendVerification.mockImplementation(() => {
      sendElsewhere();
      return Promise.reject('offline');
    });
    const { result } = renderHook(() => useResendVerification());
    await act(() => result.current.resend());
    expect(result.current).toMatchObject({ busy: false, error: '' });
  });

  it('tells the caller the result and uses its failure copy', async () => {
    resendVerification.mockRejectedValueOnce('offline').mockResolvedValueOnce(undefined);
    const onResult = vi.fn();
    const { result } = renderHook(() => useResendVerification(ACCOUNT_COPY.verifySendFailedShort, onResult));
    await act(() => result.current.resend());
    expect(result.current.error).toBe(ACCOUNT_COPY.verifySendFailedShort);
    await act(() => result.current.resend());
    expect(onResult.mock.calls).toEqual([[false], [true]]);
  });
});

describe('useVerificationSent', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useUIStore.setState({ verificationSent: null });
    setEmail('a@b.co');
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const recordSend = (email: string) => act(() => useUIStore.setState({ verificationSent: { email, at: Date.now() } }));

  it('counts down 30 seconds from a send, wherever it was made, and stays sent', () => {
    const { result } = renderHook(() => useVerificationSent());
    expect(result.current).toEqual({ sent: false, cooldown: 0 });
    // The control can be on screen for a long time before the send.
    act(() => void vi.advanceTimersByTime(300_000));
    recordSend('a@b.co');
    expect(result.current).toEqual({ sent: true, cooldown: 30 });
    act(() => void vi.advanceTimersByTime(10_000));
    expect(result.current.cooldown).toBe(20);
    act(() => void vi.advanceTimersByTime(20_000));
    expect(result.current).toEqual({ sent: true, cooldown: 0 });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a control that mounts later joins the same countdown', () => {
    recordSend('a@b.co');
    vi.advanceTimersByTime(12_000);
    expect(renderHook(() => useVerificationSent()).result.current).toEqual({ sent: true, cooldown: 18 });
  });

  it('ignores a send to another address', () => {
    recordSend('a@b.co');
    const { result } = renderHook(() => useVerificationSent());
    act(() => setEmail('new@b.co'));
    expect(result.current).toEqual({ sent: false, cooldown: 0 });
  });
});
