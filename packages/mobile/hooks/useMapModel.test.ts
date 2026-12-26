// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OFFLINE_MAP_COPY } from '@festie/shared/constants';
import { DOCK_NOW, dockSos, mapDockInput } from '@festie/shared/test-fixtures/mapDockInput';

import { useMapModel } from './useMapModel';

const react = await vi.hoisted(async () => (await import('../__tests__/mini-react')).miniReact());
const h = vi.hoisted(() => ({
  user: { id: 'me' } as { id: string } | null,
  map: {} as Record<string, unknown>,
  download: vi.fn(),
  toast: vi.fn(),
  built: vi.fn(),
}));

vi.mock('react', async (real) => ({ ...(await real<object>()), ...react.api }));
vi.mock('react-native', () => ({ useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }) }));
vi.mock('@festie/shared/stores', () => {
  const store = (state: () => object) => Object.assign((pick: (s: never) => unknown) => pick(state() as never), { getState: state });
  return {
    useAuthStore: store(() => ({ user: h.user })),
    useCrewStore: store(() => ({ activeCrew: null, crewMembers: [] })),
    useFestivalDataStore: store(() => ({ days: [], sets: [], currentProfile: null })),
    useLiveLocationStore: store(() => ({ shareIntent: null, lostContact: { jo: 'before' } })),
    useUIStore: store(() => ({ offlineMode: false, showToast: h.toast })),
  };
});
vi.mock('@festie/shared/stores/moderationStore', () => ({
  useModerationStore: (pick: (s: object) => unknown) => pick({ blockedUserIds: ['maya'] }),
}));
vi.mock('./useNow', () => ({ useNow: () => DOCK_NOW }));
vi.mock('./useOfflineDownload', () => ({ useOfflineDownload: () => ({ download: h.download, ...h.map }) }));
vi.mock('@festie/shared/utils/mapDock', () => ({ buildMapDock: (input: object) => (h.built(input), input) }));

const evening = mapDockInput();
type Input = Parameters<typeof useMapModel>[0];
const open = (more: Partial<Input> = {}) =>
  react.mount(useMapModel, {
    festival: { ...evening.festival, stages: evening.stages } as Input['festival'],
    crewId: 'c1', readOnly: false, meetingPoints: [], peers: [], sosList: [], view: { kind: 'rest' },
    location: { fix: null, geoState: 'idle' }, asked: false, ...more,
  });
const input = () => h.built.mock.lastCall![0] as { save: unknown; mapSaved: boolean; screen: { sosInDock: boolean } };

beforeEach(() => {
  vi.clearAllMocks();
  h.user = { id: 'me' };
  h.map = { isDownloading: false, hasMap: true, mapBytes: 9, mapReady: false, mapMessage: null };
});

describe('the offer to save the map', () => {
  it('goes to a signed-in person at a festival that still comes or runs', () => {
    open();
    expect(input().save).toEqual({ bytes: 9 });
    open({ readOnly: true });
    expect(input().save, 'an archived festival').toBeNull();
    h.user = null;
    open();
    expect(input().save, 'a guest').toBeNull();
  });

  it('ends once the map is saved, and is not made without one', () => {
    h.map.mapReady = true;
    open();
    expect(input()).toMatchObject({ save: null, mapSaved: true });
    h.map = { ...h.map, mapReady: false, hasMap: false };
    open();
    expect(input().save).toBeNull();
  });

  it.each([
    ['worked', { mapReady: true }, OFFLINE_MAP_COPY.saved, 'success'],
    ['failed', { mapMessage: 'No room on this phone' }, 'No room on this phone', 'error'],
  ])('says that it %s, but only to the person who asked here', (_name, end, words, kind) => {
    const map = open();
    const quiet = open();
    map.act((m) => m.saveMap());
    expect(h.download).toHaveBeenCalledOnce();
    expect(h.toast).toHaveBeenCalledExactlyOnceWith(OFFLINE_MAP_COPY.saving);
    h.map.isDownloading = true;
    map.update();
    expect(h.toast).toHaveBeenCalledTimes(1);
    Object.assign(h.map, { isDownloading: false }, end);
    map.update();
    quiet.update();
    map.update();
    expect(h.toast).toHaveBeenCalledTimes(2);
    expect(h.toast).toHaveBeenLastCalledWith(words, { kind });
  });
});

it('tells the dock who is out of signal and who is blocked', () => {
  open();
  expect(input()).toMatchObject({ lostContact: { jo: 'before' }, blockedUserIds: ['maya'] });
});

describe('the room for the SOS button in the dock', () => {
  it('is there with a crew, and goes while your own SOS runs', () => {
    const map = open();
    expect(map.now.sosInDock).toBe(true);
    map.update({ sosList: [dockSos('maya', 'Maya Cruz')] });
    expect(map.now.sosInDock).toBe(true);
    map.update({ sosList: [dockSos('me', 'Me')] });
    expect(map.now.sosInDock).toBe(false);
    expect(input().screen.sosInDock).toBe(false);
    expect(open({ crewId: null }).now.sosInDock).toBe(false);
  });
});
