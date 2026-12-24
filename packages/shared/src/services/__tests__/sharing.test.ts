import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../api', () => {
  class ApiClientError extends Error {
    constructor(
      message: string,
      public status: number,
      public code?: string,
    ) {
      super(message);
    }
  }
  return { api: { post: vi.fn(), get: vi.fn(), put: vi.fn() }, ApiClientError, getApiBase: () => '/api/v1', randomId: () => 'fresh-key' };
});

import { api } from '../api';
import { useAuthStore } from '../../stores/authStore';
import { useCrewStore } from '../../stores/crewStore';
import { useLiveLocationStore } from '../../stores/liveLocationStore';
import { useUIStore } from '../../stores/uiStore';
import { getStorage } from '../../platform/storage';
import { drainQueue } from '../offlineQueue';
import { OFFLINE_FAILED_KEY, OFFLINE_QUEUE_KEY } from '../offlineQueueKeys';
import { registerOfflineQueue } from '../offlineQueueRegistry';
import {
  fetchShareLink,
  fetchCalendarLinks,
  fetchSharingStatus,
  resetShareLinks,
  fetchPrintableSchedule,
  stopAllSharing,
} from '../sharing';

const post = vi.mocked(api.post);
const get = vi.mocked(api.get);

beforeEach(() => vi.clearAllMocks());

describe('sharing service', () => {
  it('fetchShareLink posts the encoded id and builds the url', async () => {
    post.mockResolvedValue({ token: 'tok1' });
    const r = await fetchShareLink('fest 1');
    expect(post).toHaveBeenCalledWith('/account/share-link/fest%201');
    expect(r).toEqual({ token: 'tok1', url: 'https://festie.us/s/tok1' });
    expect((await fetchShareLink('f', 'http://localhost:5173')).url).toBe('http://localhost:5173/s/tok1');
  });

  it('fetchCalendarLinks posts and returns subscribe links', async () => {
    post.mockResolvedValue({ url: 'https://festie.us/cal/t.ics' });
    const r = await fetchCalendarLinks('f1');
    expect(post).toHaveBeenCalledWith('/calendar-sync/f1');
    expect(r.webcalUrl).toBe('webcal://festie.us/cal/t.ics');
    expect(r.httpsUrl).toBe('https://festie.us/cal/t.ics');
  });

  it('status and reset hit the account endpoints', async () => {
    get.mockResolvedValue({ publicSchedule: true, publicFestival: null, linksResetAt: null });
    expect((await fetchSharingStatus()).publicSchedule).toBe(true);
    expect(get).toHaveBeenCalledWith('/account/sharing');
    post.mockResolvedValue({ linksResetAt: 'x' });
    await resetShareLinks();
    expect(post).toHaveBeenCalledWith('/account/sharing/reset');
  });

  it('status calls in one tick share one request, and a later call starts a new one while the first is pending', async () => {
    let answerFirst = (_status: unknown) => {};
    get.mockReturnValueOnce(new Promise((resolve) => { answerFirst = resolve; }));
    get.mockResolvedValueOnce({ publicSchedule: false });
    const first = fetchSharingStatus();
    const sibling = fetchSharingStatus();
    expect(get).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    expect((await fetchSharingStatus()).publicSchedule).toBe(false);
    expect(get).toHaveBeenCalledTimes(2);
    answerFirst({ publicSchedule: true });
    expect((await first).publicSchedule).toBe(true);
    expect((await sibling).publicSchedule).toBe(true);
  });
});

describe('printable schedule', () => {
  it('fetchPrintableSchedule asks for text', async () => {
    get.mockResolvedValue('<html/>');
    expect(await fetchPrintableSchedule('f1', 'p1')).toBe('<html/>');
    expect(get).toHaveBeenCalledWith('/export/f1/p1', { asText: true });
  });
});

describe('stopAllSharing', () => {
  const row = (user_id: string) => ({
    crew_id: 'c1',
    user_id,
    status: 'here' as const,
    target_meeting_point_id: null,
    eta_minutes: null,
    note: null,
    latitude: 28.5,
    longitude: -81.4,
    location_captured_at: '2026-06-10T09:00:00Z',
    updated_at: '2026-06-10T09:00:00Z',
  });
  let endShare: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    endShare = vi.fn();
    useLiveLocationStore.setState({ endShare } as never);
    useAuthStore.setState({ user: { id: 'u1', username: 'a', publicSchedule: true } as never });
    useCrewStore.setState({ crewStatuses: [row('u1'), row('u2')] });
  });

  it('ends the share before the POST, merges the user and clears only my status location', async () => {
    post.mockResolvedValue({ user: { id: 'u1', publicSchedule: false }, clearedStatusLocations: 2 });
    const r = await stopAllSharing();
    expect(r).toEqual({ clearedStatusLocations: 2 });
    expect(post).toHaveBeenCalledWith('/account/stop-sharing', {});
    expect(endShare).toHaveBeenCalledWith('user');
    expect(endShare.mock.invocationCallOrder[0]).toBeLessThan(post.mock.invocationCallOrder[0]!);
    expect(useAuthStore.getState().user?.publicSchedule).toBe(false);
    expect(useAuthStore.getState().user?.username).toBe('a');
    const [mine, theirs] = useCrewStore.getState().crewStatuses;
    expect(mine).toMatchObject({ user_id: 'u1', latitude: null, longitude: null, location_captured_at: null });
    expect(theirs).toMatchObject({ user_id: 'u2', latitude: 28.5 });
  });

  it('still ends the share when the POST rejects, and leaves the status location', async () => {
    post.mockRejectedValue(new Error('nope'));
    await expect(stopAllSharing()).rejects.toThrow('nope');
    expect(endShare).toHaveBeenCalledWith('user');
    expect(useCrewStore.getState().crewStatuses[0]!.latitude).toBe(28.5);
  });

  describe('with crew statuses that did not reach the server', () => {
    const body = { status: 'lost', note: 'by the gate', capturedAt: '2026-12-05T20:00:00.000Z' };
    const position = { lat: 1, lng: 2, capturedAt: '2026-12-05T19:00:00.000Z' };
    const queuedAt = Date.now();
    const lost = (crew: string) => ({
      clientId: `PUT:/crews/${crew}/status:status-${crew}-u1`,
      idempotencyKey: `key-${crew}`,
      maybeSent: true,
      url: `/crews/${crew}/status`,
      method: 'PUT',
      label: 'Update my crew status',
      body: { ...body, position },
      createdAt: queuedAt,
    });
    const failed = (crew: string) => ({ ...lost(crew), error: 'x', at: 1 });
    // A changed body needs its own key: the server can hold an answer under the old one.
    const stripped = { body, idempotencyKey: 'fresh-key', maybeSent: false };
    const others = [
      { ...lost('c3'), body },
      { ...lost('c1'), clientId: 'POST:/crews/c1/meeting-points:x', url: '/crews/c1/meeting-points', method: 'POST', body: { label: 'Gate', position } },
    ];
    const read = (key: string) => JSON.parse((getStorage().getItem(key) as string | null) ?? '[]');
    const save = (key: string, value: unknown) => getStorage().setItem(key, JSON.stringify(value));

    beforeEach(() => {
      vi.mocked(api.put).mockReset();
      post.mockResolvedValue({ user: { id: 'u1' }, clearedStatusLocations: 0 });
      save(OFFLINE_QUEUE_KEY, []);
      save(OFFLINE_FAILED_KEY, []);
      useUIStore.setState({ offlineMode: false, failedSync: [] });
    });

    it('takes the position out of every queued one before the POST, and keeps the status and other writes', async () => {
      const queue = [lost('c1'), lost('c2'), ...others];
      save(OFFLINE_QUEUE_KEY, queue);
      let atPost: unknown;
      post.mockImplementation(async () => {
        atPost = read(OFFLINE_QUEUE_KEY);
        throw new Error('no signal');
      });
      await expect(stopAllSharing()).rejects.toThrow('no signal');
      expect(atPost).toEqual([{ ...queue[0], ...stripped }, { ...queue[1], ...stripped }, ...others]);
    });

    it('takes the position out of every failed one, in the list and in storage', async () => {
      const rows = [failed('c1'), { ...others[1]!, error: 'x', at: 1 }];
      useUIStore.setState({ failedSync: rows });
      // The c2 row is in storage only: another tab saved it, or the list is not loaded yet.
      save(OFFLINE_FAILED_KEY, [...rows, failed('c2')]);
      await stopAllSharing();
      expect(useUIStore.getState().failedSync).toEqual([{ ...rows[0], ...stripped }, rows[1]]);
      expect(read(OFFLINE_FAILED_KEY)).toEqual([{ ...rows[0], ...stripped }, rows[1], { ...failed('c2'), ...stripped }]);
    });

    it('does not list the position as failed when the write on the wire is refused after the stop', async () => {
      save(OFFLINE_QUEUE_KEY, [lost('c1')]);
      let refuse!: (err: unknown) => void;
      vi.mocked(api.put).mockReturnValue(new Promise((_resolve, reject) => { refuse = reject; }));
      const drain = drainQueue();
      await vi.waitFor(() => expect(api.put).toHaveBeenCalled());
      await stopAllSharing();
      refuse(Object.assign(new Error('nope'), { status: 409 }));
      await drain;
      expect(useUIStore.getState().failedSync).toEqual([]);
      expect(read(OFFLINE_QUEUE_KEY)).toEqual([expect.objectContaining(stripped)]);
    });

    it('still cleans the failed list and sends the POST when the queue rewrite throws, and logs the error', async () => {
      const broken = new Error('storage is broken');
      const unregister = registerOfflineQueue({ queueMutation: vi.fn(), processQueue: vi.fn(), discard: vi.fn(), rewrite: vi.fn().mockRejectedValue(broken) });
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      useUIStore.setState({ failedSync: [failed('c1')] });
      try {
        await stopAllSharing();
        expect(post).toHaveBeenCalledWith('/account/stop-sharing', {});
        expect(warn).toHaveBeenCalledWith(expect.any(String), broken);
        expect(useUIStore.getState().failedSync).toEqual([expect.objectContaining(stripped)]);
      } finally {
        warn.mockRestore();
        unregister();
      }
    });
  });
});
