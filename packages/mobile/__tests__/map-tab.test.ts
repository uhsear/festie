// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/** Which crew data the Map tab gives to its map. A foreign SOS or a stale friend here shows on the map at once. */
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dockPeer, dockSos, mapDockInput } from '@festie/shared/test-fixtures/mapDockInput';

import MapTab from '../app/(tabs)/map';

const react = await vi.hoisted(async () => (await import('./mini-react')).miniReact());
const h = vi.hoisted(() => ({
  user: null as object | null,
  activeCrew: null as object | null,
  mapCrew: null as object | null,
  otherFestivalName: null as string | null,
  live: {} as Record<string, unknown>,
  festival: {} as Record<string, unknown>,
  navigate: vi.fn(),
  toast: vi.fn(),
  sweepStale: vi.fn(),
}));

vi.mock('react', async (real) => ({ ...(await real<object>()), ...react.api }));
vi.mock('react-native', () => ({ View: 'View' }));
vi.mock('expo-router', () => ({
  router: { navigate: h.navigate, push: vi.fn(), setParams: vi.fn() },
  useIsFocused: () => true,
  useLocalSearchParams: () => ({}),
}));
vi.mock('@festie/shared/stores', () => {
  const store = (state: () => object) => Object.assign((pick: (s: never) => unknown) => pick(state() as never), { getState: state });
  return {
    useAuthStore: store(() => ({ user: h.user })),
    useCrewStore: store(() => ({ activeCrew: h.activeCrew, meetingPoints: [{ id: 'm1', label: 'Totem', active: true }] })),
    useFestivalDataStore: store(() => h.festival),
    useLiveLocationStore: store(() => h.live),
    useUIStore: store(() => ({ showToast: h.toast })),
  };
});
vi.mock('@festie/shared/hooks', () => ({
  useFestivalEnded: () => false,
  useFestivalReadOnly: () => false,
  useMapCrew: () => ({ crew: h.mapCrew, otherFestivalName: h.otherFestivalName }),
}));
vi.mock('../hooks/useTokens', () => ({ makeStyles: () => () => ({}) }));
vi.mock('../hooks/useNow', () => ({ useNow: () => Date.now() }));
vi.mock('../hooks/useListBottomInset', () => ({ useTabBarInset: () => 0 }));
vi.mock('../hooks/useMapWarm', () => ({ useMapWarmGate: () => false }));
vi.mock('../lib/basemapCache', () => ({ checkArchiveSpace: vi.fn(), ensureBasemapCached: vi.fn(), isBasemapRemoved: () => false }));
vi.mock('../components/map/FestivalMap', () => ({ default: 'FestivalMap' }));
vi.mock('../components/SosControl', () => ({ default: 'SosControl' }));
vi.mock('../components/EmptyState', () => ({ default: 'EmptyState' }));
vi.mock('../components/LoadErrorState', () => ({ default: 'LoadErrorState' }));
vi.mock('../components/LoadingState', () => ({ default: 'LoadingState' }));
vi.mock('../components/ScreenHeader', () => ({ default: 'ScreenHeader' }));
vi.mock('../components/DeferUntilFocused', () => ({ default: 'DeferUntilFocused' }));

interface MapProps {
  crewId: string | null;
  peers: unknown[];
  meetingPoints: unknown[];
  sosList: { userId: string }[];
  onAddCrew: () => void;
}
/** What the open tab gives to its map. */
function mapProps(): MapProps {
  const tab = react.mount(MapTab, {}).now as ReactElement<{ children: ReactElement }>;
  const screen = react.mount(tab.props.children.type as (props: object) => ReactElement<{ children: ReactElement<MapProps> }>, {});
  return screen.now.props.children.props;
}

const evening = mapDockInput();

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  Object.assign(h, {
    user: { id: 'me' },
    activeCrew: { id: 'c1' },
    mapCrew: { id: 'c1' },
    otherFestivalName: null,
    live: {
      peers: { maya: dockPeer('maya', 'Maya Cruz', 0, 0) },
      activeSosList: [dockSos('jo', 'Jo Park'), { ...dockSos('sam', 'Sam Reed'), crewId: 'c2' }],
      setActiveCrew: vi.fn(),
      sweepStale: h.sweepStale,
    },
    festival: { currentFestival: evening.festival, stages: evening.stages, festivals: [], isLoading: false, error: null, festivalsLoaded: true },
  });
});
afterEach(() => vi.useRealTimers());

describe('the crew on the Map tab', () => {
  it('shows the calls of this crew, and never those of another', () => {
    const { crewId, sosList, peers, meetingPoints } = mapProps();
    expect(sosList.map((s) => s.userId)).toEqual(['jo']);
    expect([crewId, peers.length, meetingPoints.length]).toEqual(['c1', 1, 1]);
  });

  it.each([
    ['a guest', { user: null }],
    ['a person whose crew is at another festival', { mapCrew: null, otherFestivalName: 'Wasteland' }],
  ])('gives %s no crew and nothing of it', (_name, change) => {
    Object.assign(h, change);
    expect(mapProps()).toMatchObject({ crewId: null, peers: [], meetingPoints: [], sosList: [] });
  });

  it('"Add crew" opens the Crew tab, or Lineup with a word when the crew is at another festival', () => {
    h.mapCrew = null;
    mapProps().onAddCrew();
    expect(h.navigate).toHaveBeenLastCalledWith('/(tabs)/crew');
    expect(h.toast).not.toHaveBeenCalled();
    h.otherFestivalName = 'Wasteland';
    mapProps().onAddCrew();
    expect(h.navigate).toHaveBeenCalledTimes(2);
    expect(h.navigate.mock.lastCall![0]).not.toBe('/(tabs)/crew');
    expect(h.toast).toHaveBeenCalledWith(expect.stringContaining('Wasteland'));
  });

  it('drops friends who went silent, also before the map was opened once', () => {
    react.mount(MapTab, {});
    expect(h.sweepStale).not.toHaveBeenCalled();
    vi.advanceTimersByTime(15_000);
    expect(h.sweepStale).toHaveBeenCalledExactlyOnceWith(Date.now());
  });
});
