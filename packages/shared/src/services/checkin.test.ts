import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import { checkinErrorMessage, endCheckins, getCheckin, markSosSeen, runningCheckins, startCheckin } from './checkin';
import { api, ApiClientError } from './api';
import { CHECKIN_COPY } from '../constants';
import { useAuthStore } from '../stores/authStore';
import { useCrewStore } from '../stores/crewStore';
import { useLiveLocationStore } from '../stores/liveLocationStore';

vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  api: { get: vi.fn(), post: vi.fn() },
}));

describe('checkinErrorMessage', () => {
  const err = (status: number, network = false) => new ApiClientError('x', status, undefined, undefined, network);

  it('no network', () => {
    expect(checkinErrorMessage(err(0, true), 'start')).toBe(
      'No signal — the timer did not start. Tell your crew where you are going another way.',
    );
    expect(checkinErrorMessage(err(0, true), 'done')).toBe(
      'No signal — your timer is still running. Try again, or your crew gets an SOS when it ends.',
    );
  });

  it('503', () => {
    expect(checkinErrorMessage(err(503), 'start')).toBe(
      'Check-in timers are not available right now. Tell your crew where you are going.',
    );
    expect(checkinErrorMessage(err(503), 'done')).toBe('Check-in timers are not available right now.');
  });

  it('403', () => {
    expect(checkinErrorMessage(err(403), 'start')).toBe("You're not in this crew any more.");
    expect(checkinErrorMessage(err(403), 'done')).toBe("You're not in this crew any more.");
  });

  it('other errors fall back to the action message', () => {
    expect(checkinErrorMessage(undefined, 'start')).toBe('Could not start the timer. Try again.');
    expect(checkinErrorMessage(undefined, 'done')).toBe('Could not stop the timer. Try again.');
  });
});

describe('markSosSeen', () => {
  beforeEach(() => {
    vi.mocked(api.post).mockReset();
    useLiveLocationStore.getState().reset();
    useLiveLocationStore.setState({ crewId: 'c1' });
    useLiveLocationStore.getState().applySos({ crewId: 'c1', userId: 'u1', username: 'u1', raisedAt: '2026-06-06T12:00:00.000Z' });
  });

  it('applies the returned viewer list to the store', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({ seenBy: [{ userId: 'u2', username: 'Sam' }] });
    await markSosSeen('c1', 'u1');
    expect(api.post).toHaveBeenCalledWith('/crews/c1/sos/seen', { raiserId: 'u1' });
    expect(useLiveLocationStore.getState().sosByUser['u1']!.seenBy).toEqual([{ userId: 'u2', username: 'Sam' }]);
  });
});

describe('a sign-out while check-in timers run', () => {
  const noSignal = () => new ApiClientError('x', 0, undefined, undefined, true);
  const timer = (inMs = 15 * 60_000) => ({ dueAt: new Date(Date.now() + inMs).toISOString(), minutes: 15 });
  /** What the server answers for each crew. */
  const serve = (timers: Record<string, unknown>) =>
    vi.mocked(api.get).mockImplementation(async (url: string) => ({ checkin: timers[url.split('/')[2]!] ?? null }) as never);
  const on = (...crewIds: string[]) => ({ crewIds, timer: true });
  const none = { crewIds: [], timer: false };
  const unknown = { crewIds: [], timer: 'unknown' };
  let person = 0;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(api.get).mockReset();
    vi.mocked(api.post).mockReset();
    useAuthStore.setState({ user: { id: `me${++person}` } as never });
    useCrewStore.setState({ crews: [{ id: 'c1' }, { id: 'c2' }] as never, activeCrew: { id: 'c1' } as never });
  });
  afterEach(() => {
    vi.useRealTimers();
    useAuthStore.setState({ user: null });
    useCrewStore.setState({ crews: [], activeCrew: null });
  });

  it('finds the timers of every crew, not only the open one, and asks once for each', async () => {
    serve({ c2: timer() });
    await expect(runningCheckins()).resolves.toEqual(on('c2'));
    expect(vi.mocked(api.get).mock.calls.map(([url]) => url)).toEqual(['/crews/c1/checkin', '/crews/c2/checkin']);
  });

  it('says that no timer runs only when the server said so for every crew', async () => {
    serve({});
    await expect(runningCheckins()).resolves.toEqual(none);
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url.includes('/c2/')) throw new ApiClientError('x', 429);
      return { checkin: null } as never;
    });
    await expect(runningCheckins()).resolves.toEqual(unknown);
  });

  it('takes a crew I was removed from as one without my timer', async () => {
    serve({ c1: timer(), c2: timer() });
    await runningCheckins();
    vi.mocked(api.get).mockRejectedValue(new ApiClientError('x', 403));
    await expect(runningCheckins()).resolves.toEqual(none);
  });

  it('loads the crews first when this device has none yet', async () => {
    useCrewStore.setState({ crews: [], activeCrew: null });
    vi.mocked(api.get).mockImplementation(async (url: string) => (url === '/crews' ? [{ id: 'c9' }] : { checkin: timer() }) as never);
    await expect(runningCheckins()).resolves.toEqual(on('c9'));
    vi.mocked(api.get).mockResolvedValue([] as never);
    await expect(runningCheckins()).resolves.toEqual(none);
    vi.mocked(api.get).mockImplementation(() => new Promise(() => {}));
    const slow = runningCheckins();
    await vi.advanceTimersByTimeAsync(1_500);
    await expect(slow).resolves.toEqual(unknown);
  });

  it('believes the server when the clock of this device runs ahead', async () => {
    serve({ c1: timer() });
    vi.setSystemTime(Date.now() + 20 * 60_000);
    await expect(runningCheckins()).resolves.toEqual(on('c1'));
  });

  it('without an answer in time, warns about a timer that this phone started', async () => {
    vi.mocked(api.post).mockResolvedValueOnce(timer() as never);
    await startCheckin('c1', { minutes: 15 });
    vi.mocked(api.get).mockImplementation(() => new Promise(() => {}));
    const found = runningCheckins();
    await vi.advanceTimersByTimeAsync(1_500);
    await expect(found).resolves.toEqual(on('c1'));
    // The next person on this phone gets no warning about it.
    useAuthStore.setState({ user: { id: 'other' } as never });
    const theirs = runningCheckins();
    await vi.advanceTimersByTimeAsync(1_500);
    await expect(theirs).resolves.toEqual(unknown);
  });

  it('forgets a remembered timer that ran out, or that the server no longer has', async () => {
    serve({ c1: timer(60_000), c2: timer() });
    await expect(runningCheckins()).resolves.toEqual(on('c1', 'c2'));
    vi.mocked(api.get).mockRejectedValue(noSignal());
    await vi.advanceTimersByTimeAsync(60_000);
    await expect(runningCheckins()).resolves.toEqual(on('c2'));
    serve({});
    await getCheckin('c2');
    vi.mocked(api.get).mockRejectedValue(noSignal());
    await expect(runningCheckins()).resolves.toEqual(unknown);
  });

  it('ends each timer, and says nothing when that worked', async () => {
    serve({ c1: timer(), c2: timer() });
    const { crewIds: crews } = await runningCheckins();
    vi.mocked(api.post).mockResolvedValue({ cleared: true } as never);
    await expect(endCheckins(crews)).resolves.toBeNull();
    expect(vi.mocked(api.post).mock.calls.map(([url]) => url)).toEqual(['/crews/c1/checkin/done', '/crews/c2/checkin/done']);
  });

  it('says why a timer could not be ended, and a second try leaves out the one that was', async () => {
    serve({ c1: timer(), c2: timer() });
    const { crewIds: crews } = await runningCheckins();
    vi.mocked(api.post).mockImplementation(async (url: string) => {
      if (url.includes('/c2/')) throw noSignal();
      return { cleared: true } as never;
    });
    await expect(endCheckins(crews)).resolves.toBe(checkinErrorMessage(noSignal(), 'done'));
    vi.mocked(api.post).mockClear().mockResolvedValue({ cleared: true } as never);
    await expect(endCheckins(crews)).resolves.toBeNull();
    expect(vi.mocked(api.post).mock.calls.map(([url]) => url)).toEqual(['/crews/c2/checkin/done']);
  });

  it('says so when the timer had already ended, because the crew then got an SOS', async () => {
    serve({ c1: timer() });
    const { crewIds: crews } = await runningCheckins();
    vi.mocked(api.post).mockResolvedValue({ cleared: false } as never);
    await expect(endCheckins(crews)).resolves.toBe(CHECKIN_COPY.ended);
  });
});
