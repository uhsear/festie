import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../api', () => ({ api: { post: vi.fn(), get: vi.fn() } }));

import { api } from '../api';
import { useAuthStore } from '../../stores/authStore';
import { useCrewStore } from '../../stores/crewStore';
import { useLiveLocationStore } from '../../stores/liveLocationStore';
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
});
