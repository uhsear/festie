// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { api } from '../services/api';
import { useCrewStore } from '../stores/crewStore';
import { useAuthStore } from '../stores/authStore';
import { useLiveLocationStore } from '../stores/liveLocationStore';
import { useLiveLocationCrewSync } from './useDayOf';
import type { Crew, SosEntry } from '../types';

vi.mock('../services/api', () => ({ api: { get: vi.fn(), post: vi.fn(async () => ({})) } }));

const MIN = 60_000;
const HOUR = 60 * MIN;

// The server's list and clock. The phone clock is this one plus `phoneAhead`.
let phoneAhead = 0;
let online = true;
let raised: SosEntry[] = [];
const serverNow = () => Date.now() - phoneAhead;
const raiseOnServer = (userId: string, ageMs = 0) => {
  const entry = { crewId: 'crew-1', userId, username: userId, raisedAt: new Date(serverNow() - ageMs).toISOString() };
  raised = [...raised.filter((e) => e.userId !== userId), entry];
  return entry;
};
const lists = () => vi.mocked(api.get).mock.calls.filter(([path]) => path === '/crews/crew-1/sos').length;
const cards = () => useLiveLocationStore.getState().activeSosList.map((e) => e.userId);
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const showLive = (entry: SosEntry) => act(() => useLiveLocationStore.getState().applySos(entry));

async function mount() {
  renderHook(() => useLiveLocationCrewSync());
  await pass(0);
}

describe('an SOS card when its hour is over', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: Date.UTC(2027, 5, 5, 20) });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    phoneAhead = 0;
    online = true;
    raised = [];
    vi.mocked(api.get).mockReset().mockImplementation(async (path: string) => {
      if (path !== '/crews/crew-1/sos') return [];
      if (!online) throw new Error('No signal');
      return { sos: raised.filter((e) => serverNow() - Date.parse(e.raisedAt) <= HOUR) };
    });
    useAuthStore.setState({ user: { id: 'me' } } as never);
    useCrewStore.setState({ activeCrew: { id: 'crew-1' } as Crew });
    useLiveLocationStore.getState().reset();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('goes by itself at the end of the hour, and not before', async () => {
    await mount();
    showLive(raiseOnServer('dani'));
    await pass(HOUR);
    expect(cards()).toEqual(['dani']);
    await pass(2_000);
    expect(cards()).toEqual([]);
    const asked = lists();
    await pass(HOUR);
    expect(lists()).toBe(asked);
  });

  it.each([
    ['ahead', 3 * HOUR],
    ['behind', -3 * HOUR],
  ])('stays for the whole hour on a phone whose clock is %s, and then goes', async (_name, ahead) => {
    phoneAhead = ahead;
    raiseOnServer('dani', 30 * MIN);
    await mount();
    expect(cards()).toEqual(['dani']);
    await pass(30 * MIN);
    expect(cards()).toEqual(['dani']);
    await pass(5 * MIN + 1_000);
    expect(cards()).toEqual([]);
  });

  it('stays without signal, and goes once the server answers', async () => {
    await mount();
    showLive(raiseOnServer('dani'));
    online = false;
    await pass(2 * HOUR);
    expect(cards()).toEqual(['dani']);
    online = true;
    await pass(MIN);
    expect(cards()).toEqual([]);
  });

  it('goes when the app comes back after its timers were stopped', async () => {
    await mount();
    showLive(raiseOnServer('dani'));
    vi.setSystemTime(Date.now() + 2 * HOUR);
    document.dispatchEvent(new Event('visibilitychange'));
    await pass(0);
    expect(cards()).toEqual([]);
  });

  it('keeps an SOS that the same person sent again, and the one of someone else', async () => {
    await mount();
    showLive(raiseOnServer('dani'));
    await pass(50 * MIN);
    // This phone missed the event of the second one.
    raiseOnServer('dani');
    showLive(raiseOnServer('sam'));
    await pass(20 * MIN);
    expect(cards().sort()).toEqual(['dani', 'sam']);
    await pass(45 * MIN);
    expect(cards()).toEqual([]);
  });

  it('asks nothing while no SOS is shown, and nothing for a guest', async () => {
    await mount();
    await pass(HOUR);
    expect(lists()).toBe(1);
    showLive(raiseOnServer('dani'));
    act(() => useAuthStore.setState({ user: null }));
    await pass(2 * HOUR);
    expect(lists()).toBe(1);
  });
});
