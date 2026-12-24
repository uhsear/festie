import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore, useCrewStore, useFestivalDataStore, useUIStore } from '@festie/shared/stores';
import { api, ApiClientError } from '@festie/shared/services/api';
import type { Crew, FestivalSet, Profile } from '@festie/shared/types';
import type { PlanSnapshot } from '@festie/shared/utils';
import { MEETING_POINT_KINDS } from '@festie/shared/constants';
import { addMeetingPoint, buildPreview, importScan, undoScan } from '../components/PlanQRScan';
import FestivalLinkScreen from '../app/f/[slug]';

const h = vi.hoisted(() => ({ effects: [] as (() => void | (() => void))[], dismissTo: vi.fn() }));

// No React renderer in this node harness: the link screen's effect is captured so the test runs it and its cleanup.
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useEffect: (fn: () => void | (() => void)) => void h.effects.push(fn),
  useState: (v: unknown) => [v, () => {}],
}));
vi.mock('react-native', () => ({ View: 'View', Text: 'Text', ActivityIndicator: 'ActivityIndicator' }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
vi.mock('expo-camera', () => ({}));
vi.mock('expo-web-browser', () => ({}));
vi.mock('expo-router', () => ({
  router: {},
  Stack: { Screen: 'Screen' },
  useLocalSearchParams: () => ({ slug: 'fest-x' }),
  useRouter: () => ({ dismissTo: h.dismissTo }),
}));
vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
vi.mock('../hooks/useTokens', () => ({ makeStyles: () => () => ({}), typeStyle: () => ({}), useTokens: () => ({}) }));
vi.mock('../hooks/useAnnounce', () => ({ useAnnounce: () => {} }));
vi.mock('../hooks/useListBottomInset', () => ({ useListBottomInset: () => 0 }));
vi.mock('../components/ArtistName', () => ({ ArtistNameRuns: 'ArtistNameRuns' }));
vi.mock('../components/BrandMark', () => ({ default: 'BrandMark' }));
vi.mock('../components/Button', () => ({ default: 'Button' }));
vi.mock('../components/EmptyState', () => ({ default: 'EmptyState' }));
vi.mock('../components/LoadingState', () => ({ default: 'LoadingState' }));

const src = readFileSync(join(__dirname, '..', 'components/PlanQRScan.tsx'), 'utf8');

describe('t3 plan import preview and undo', () => {
  it('previews before writing and supports undo', () => {
    expect(src).toContain('previewPlanImport');
    expect(src).toContain("'preview'");
    expect(src).toContain('restorePicks');
  });

  it('does not write picks inside handleScanned', () => {
    const start = src.indexOf('const handleScanned');
    const end = src.indexOf('const reset');
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    expect(src.slice(start, end)).not.toContain('bulkSavePicks');
  });
});

const friendPlan = {
  festivalId: 'f1',
  festivalName: 'Fest One',
  picks: [
    { setId: 's1', priority: 'maybe' },
    { setId: 's2', priority: 'must' },
  ],
} as unknown as PlanSnapshot;

const PLACEHOLDER_ID = 'POST:/profiles:join-f1';
const myProfile = (picks: Profile['picks'], id = 'p1'): Profile => ({
  id,
  userId: 'u1',
  festivalId: 'f1',
  picks,
  notes: {},
  updatedAt: '2026-01-01T00:00:00Z',
});

describe('importing a scanned plan when the viewer has no picks loaded', () => {
  const store = () => useFestivalDataStore.getState();
  let serverPicks: Profile['picks'];
  const signIn = () =>
    useAuthStore.setState({ user: { id: 'u1', username: 'sam', createdAt: '', updatedAt: '' } });

  beforeEach(() => {
    vi.restoreAllMocks();
    serverPicks = { s1: 'must' };
    useAuthStore.setState({ user: null });
    useUIStore.setState({ offlineMode: false, pendingSync: 0 });
    useFestivalDataStore.setState({
      currentFestivalId: 'f1',
      currentFestival: null,
      currentProfile: null,
      guestPicks: {},
      lastSavedAt: null,
      savesInFlight: 0,
      sets: [{ id: 's1' }, { id: 's2' }] as FestivalSet[],
    });
    vi.spyOn(api, 'post').mockImplementation(async (_path, _body, opts) => {
      if (useUIStore.getState().offlineMode) opts?.onOptimisticCreate?.({ id: PLACEHOLDER_ID } as never);
      return {} as never;
    });
    vi.spyOn(api, 'getEnvelope').mockImplementation(
      async () => ({ data: [myProfile({ ...serverPicks })], meta: {} }) as never,
    );
    vi.spyOn(api, 'put').mockImplementation(async (_path, body) => {
      for (const [setId, priority] of Object.entries((body as { pickDeltas: Profile['picks'] }).pickDeltas)) {
        if (priority === null) delete serverPicks[setId];
        else serverPicks[setId] = priority;
      }
      return {} as never;
    });
  });

  it('lets a guest with no picks import a code for the open festival, then undo it', async () => {
    expect(buildPreview(friendPlan).preview.festivalMismatch).toBe(false);
    const result = await importScan(friendPlan);
    expect(result?.added).toBe(2);
    expect(store().guestPicks).toEqual({ f1: { s1: 'maybe', s2: 'must' } });
    await undoScan(result!.scan);
    expect(store().guestPicks).toEqual({});
  });

  it('still reports a code for another festival', () => {
    expect(buildPreview({ ...friendPlan, festivalId: 'f2' }).preview.festivalMismatch).toBe(true);
  });

  it('keeps the picks the server holds when the profile had not loaded, on import and on undo', async () => {
    signIn();
    const result = await importScan(friendPlan);
    expect(result?.added).toBe(1);
    expect(serverPicks).toEqual({ s1: 'must', s2: 'must' });
    await undoScan(result!.scan);
    expect(serverPicks).toEqual({ s1: 'must' });
  });

  it('adds nothing when the loaded profile turns out to hold every pick', async () => {
    signIn();
    serverPicks = { s1: 'must', s2: 'must' };
    const result = await importScan(friendPlan);
    expect(result).toMatchObject({ added: 0, scan: { preview: { toAdd: [], alreadyHave: 2 } } });
    expect(api.put).not.toHaveBeenCalled();
  });

  it.each([
    ['no profile', null],
    ['an offline join placeholder', myProfile({}, PLACEHOLDER_ID)],
  ])('writes nothing offline for a signed-in viewer with %s', async (_name, currentProfile) => {
    signIn();
    useUIStore.setState({ offlineMode: true });
    useFestivalDataStore.setState({ currentProfile });
    expect(await importScan(friendPlan)).toBeNull();
    expect(api.post).not.toHaveBeenCalled();
    expect(api.put).not.toHaveBeenCalled();
    expect(store().currentProfile).toEqual(currentProfile);
  });

  it('writes nothing when the connection turns out dead during the join', async () => {
    signIn();
    // As the real client does: the failed POST marks the app offline, queues the join and resolves.
    vi.mocked(api.post).mockImplementation(async () => {
      useUIStore.setState({ offlineMode: true });
      return {} as never;
    });
    vi.mocked(api.getEnvelope).mockRejectedValue(new ApiClientError('Network request failed', 0, undefined, undefined, true));
    expect(await importScan(friendPlan)).toBeNull();
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.put).not.toHaveBeenCalled();
  });

  it('passes on the reason when the server refuses the join', async () => {
    signIn();
    const refusal = new ApiClientError('This festival is archived', 409);
    vi.mocked(api.post).mockRejectedValue(refusal);
    await expect(importScan(friendPlan)).rejects.toBe(refusal);
    expect(api.put).not.toHaveBeenCalled();
    expect(src).toContain('setNotice(mapErrorToUserMessage(err, "Couldn\'t save the picks to this device. Try again."))');
  });

  it('refuses to undo a guest import after the session and its picks arrive', async () => {
    const result = await importScan(friendPlan);
    signIn();
    useFestivalDataStore.setState({ currentProfile: myProfile({ s1: 'must', s2: 'must' }), guestPicks: {} });
    await expect(undoScan(result!.scan)).rejects.toThrow();
    expect(api.put).not.toHaveBeenCalled();
  });
});

describe('adding the meeting point of a scanned plan', () => {
  afterEach(() => useCrewStore.setState({ activeCrew: null, meetingPoints: [] }));

  it.each([
    ['the open festival', 'f1', { id: 'c1', name: 'Crew' }],
    ['no festival', undefined, { id: 'c1', name: 'Crew' }],
    ['another festival', 'f2', null],
  ])('offers a crew of %s the right target', (_name, festivalId, target) => {
    useFestivalDataStore.setState({ currentFestivalId: 'f1' });
    useCrewStore.setState({ activeCrew: { id: 'c1', name: 'Crew', festivalId } as Crew, meetingPoints: [] });
    const plan = { ...friendPlan, meetingPoint: { label: 'Gate', lat: 1, lng: 2 } };
    expect(buildPreview(plan).meetingTarget).toEqual(target);
  });

  it('sends a type the server accepts', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({ meetingPoint: { id: 'm1' } } as never);
    await addMeetingPoint({ ...friendPlan, meetingPoint: { label: 'Gate', lat: 1, lng: 2 } }, 'c1');
    const { type } = post.mock.calls[0]![1] as { type: string };
    expect(MEETING_POINT_KINDS.map((k) => k.type)).toContain(type);
  });
});

describe('leaving the festival link screen while it loads', () => {
  const festival = { id: 'fx', slug: 'fest-x' };
  let finishLoad: () => void;
  const selectFestival = vi.fn(async () => {});
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const open = () => {
    h.effects.length = 0;
    FestivalLinkScreen();
    return h.effects[0]!() as (() => void) | undefined;
  };

  beforeEach(() => {
    h.dismissTo.mockClear();
    selectFestival.mockReset().mockResolvedValue(undefined);
    useFestivalDataStore.setState({
      festivals: [],
      archivedFestivals: [],
      selectFestival,
      loadFestivals: () =>
        new Promise<void>((resolve) => {
          finishLoad = () => {
            useFestivalDataStore.setState({ festivals: [festival] as never });
            resolve();
          };
        }),
    });
  });

  it('switches and opens the schedule when the user stays', async () => {
    open();
    finishLoad();
    await flush();
    expect(selectFestival).toHaveBeenCalledWith('fx');
    expect(h.dismissTo).toHaveBeenCalledTimes(1);
  });

  it('neither switches nor navigates when the user left during the list load', async () => {
    const leave = open();
    leave?.();
    finishLoad();
    await flush();
    expect(selectFestival).not.toHaveBeenCalled();
    expect(h.dismissTo).not.toHaveBeenCalled();
  });

  it('does not navigate when the user left during the switch', async () => {
    let finishSwitch!: () => void;
    selectFestival.mockReturnValue(new Promise<void>((resolve) => { finishSwitch = resolve; }));
    const leave = open();
    finishLoad();
    await flush();
    leave?.();
    finishSwitch();
    await flush();
    expect(h.dismissTo).not.toHaveBeenCalled();
  });
});
