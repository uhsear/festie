// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { api } from '../../services/api';
import { useAuthStore } from '../../stores/authStore';
import { useCrewStore } from '../../stores/crewStore';
import { useFestivalDataStore } from '../../stores/festivalDataStore';
import type { Socket } from '../../services/socket';
import type { Crew } from '../../types';
import { resetCrewRevalidation, useActiveCrew, useMapCrew } from '../useActiveCrew';
import { useCrewFaces, useLiveLocationCrewSync } from '../useDayOf';
import { useRealtimeStoreSync } from '../useRealtimeSync';

vi.mock('../../services/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
  setAuthToken: vi.fn(),
  clearAuthToken: vi.fn(),
  getAuthToken: vi.fn(),
  getApiBase: vi.fn(() => '/api/v1'),
}));

const crew = (id: string, festivalId: string) => ({ id, name: id, owner: 'u1', festivalId, members: [] }) as unknown as Crew;

// 'home' belongs to the selected festival, 'away' to another one. Nobody has a crew for 'empty'.
const HOME = crew('home', 'edc');
const AWAY = crew('away', 'wasteland');
const VIEWER = { coord: null, at: null };

let serverCrews: Crew[];
/** Answers for GET /crews/:id wait here while a test holds them. */
let held: Array<() => void> | null;

const openId = () => useCrewStore.getState().activeCrew?.id;
const requests = () => vi.mocked(api.get).mock.calls.map(([url]) => url);
const opened = () => requests().filter((url) => /^\/crews\/[^/]+$/.test(url));
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
const pick = (id: string) => act(async () => void useCrewStore.getState().selectCrew(id).catch(() => {}));
const chooseFestival = (id: string) =>
  act(async () => useFestivalDataStore.setState({ currentFestivalId: id, currentFestival: { id } as never }));

/** The Crew screen with its face row, and the app-wide crew sync. */
const mountCrewScreen = () =>
  renderHook(() => {
    useLiveLocationCrewSync();
    useCrewFaces(0, [], VIEWER);
    return useActiveCrew();
  });

beforeEach(() => {
  vi.clearAllMocks();
  resetCrewRevalidation();
  serverCrews = [HOME, AWAY];
  held = null;
  vi.mocked(api.get).mockImplementation(async (url: string) => {
    if (url === '/crews') return serverCrews as never;
    const found = [HOME, AWAY].find((c) => url === `/crews/${c.id}`);
    if (found && held) await new Promise<void>((resolve) => held!.push(resolve));
    return (found ?? []) as never;
  });
  useAuthStore.setState({ user: { id: 'u1' } as never });
  useFestivalDataStore.setState({
    currentFestivalId: 'edc',
    currentFestival: { id: 'edc' } as never,
    selectFestival: vi.fn().mockResolvedValue(undefined) as never,
  });
  // Fetched just now, so no screen refetches it before the pick.
  useCrewStore.setState({
    crews: serverCrews,
    activeCrew: HOME,
    crewLoading: false,
    error: null,
    _cachedAt: Date.now(),
    _cachedCrewId: 'home',
  });
});

describe('picking a crew of another festival', () => {
  it('opens it on the Crew screen and selects nothing else', async () => {
    mountCrewScreen();
    await pick('away');
    await settle();
    expect(openId()).toBe('away');
    expect(opened()).toEqual(['/crews/away']);
  });

  it('stays open while the Map tab is mounted out of focus, and Map opens its own crew on each visit', async () => {
    mountCrewScreen();
    const map = renderHook(({ focused }) => useMapCrew(focused), { initialProps: { focused: false } });
    for (let visit = 0; visit < 2; visit += 1) {
      await pick('away');
      await settle();
      expect(openId()).toBe('away');
      map.rerender({ focused: true });
      await waitFor(() => expect(map.result.current.crew?.id).toBe('home'));
      map.rerender({ focused: false });
    }
  });

  it('lets Map open its crew once a load that was running at focus ends', async () => {
    mountCrewScreen();
    await pick('away');
    await settle();
    act(() => useCrewStore.setState({ crewLoading: true }));
    const map = renderHook(() => useMapCrew());
    act(() => useCrewStore.setState({ crewLoading: false }));
    await waitFor(() => expect(map.result.current.crew?.id).toBe('home'));
  });

  it('stays open after a pull-to-refresh', async () => {
    mountCrewScreen();
    await pick('away');
    await act(async () => {
      void useCrewStore.getState().loadCrews();
      void useCrewStore.getState().selectCrew('away');
    });
    await settle();
    expect(openId()).toBe('away');
    expect(opened()).not.toContain('/crews/home');
  });

  it('stays open after a realtime reload', async () => {
    const handlers = new Map<string, (payload: unknown) => void>();
    const socket = { connected: true, active: true, emit: vi.fn(), off: vi.fn(), on: (e: string, fn: never) => handlers.set(e, fn) };
    mountCrewScreen();
    renderHook(() => useRealtimeStoreSync({ socket: socket as unknown as Socket }));
    await pick('away');
    act(() => handlers.get('crew:updated')!({ crewId: 'away' }));
    await waitFor(() => expect(requests()).toContain('/crews'));
    await settle();
    expect(openId()).toBe('away');
    expect(opened()).not.toContain('/crews/home');
  });

  it('opens it when the crew list reloads before the pick lands', async () => {
    mountCrewScreen();
    held = [];
    await pick('away');
    await act(() => useCrewStore.getState().loadCrews());
    await act(async () => held!.forEach((answer) => answer()));
    await settle();
    expect(openId()).toBe('away');
    expect(opened()).toEqual(['/crews/away']);
  });

  it('keeps it open on Try again', async () => {
    const screen = mountCrewScreen();
    await pick('away');
    await act(async () => screen.result.current.retry());
    await settle();
    expect(openId()).toBe('away');
  });

  it('opens the crew of the selected festival after a festival change, also when the user comes back', async () => {
    mountCrewScreen();
    await pick('away');
    await chooseFestival('empty');
    expect(openId()).toBe('away');
    await chooseFestival('edc');
    await waitFor(() => expect(openId()).toBe('home'));
  });

  it('does not keep a crew the user is no longer in', async () => {
    mountCrewScreen();
    await pick('away');
    serverCrews = [HOME];
    await act(() => useCrewStore.getState().loadCrews());
    await waitFor(() => expect(openId()).toBe('home'));
  });
});

it('replaces a crew that was only restored from storage, even after a screen refetched it', async () => {
  useCrewStore.setState({ activeCrew: AWAY, _cachedAt: null, _cachedCrewId: 'away' });
  await pick('away');
  await act(() => useCrewStore.getState().loadCrews());
  await waitFor(() => expect(openId()).toBe('home'));
});

it('keeps a crew re-formed for another festival open when the crew list reloads', async () => {
  vi.mocked(api.post).mockResolvedValue(AWAY as never);
  await act(async () => void (await useCrewStore.getState().reformCrew('home', 'wasteland')));
  await act(() => useCrewStore.getState().loadCrews());
  await settle();
  expect(openId()).toBe('away');
});

it.each([
  ['re-formed', () => useCrewStore.getState().reformCrew('home', 'wasteland')],
  ['created', () => useCrewStore.getState().createCrew({} as never)],
])('stops loading when a crew is %s while another one still opens', async (_how, add) => {
  held = [];
  let opening: Promise<void>;
  await act(async () => { opening = useCrewStore.getState().selectCrew('home'); });
  vi.mocked(api.post).mockResolvedValue(AWAY as never);
  await act(async () => void (await add()));
  await act(() => useCrewStore.getState().loadCrews());
  await act(async () => {
    held!.forEach((release) => release());
    await opening;
  });
  expect(openId()).toBe('away');
  expect(useCrewStore.getState().crewLoading).toBe(false);
});
