// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useLayoutEffect } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { GlEvent } from '@festie/shared/map/mapGl';
import { FestivalMapPage } from '@festie/shared/map/mapPage';
import { useAuthStore } from '@festie/shared/stores/authStore';
import { useFestivalModeStore } from '@festie/shared/stores/festivalModeStore';
import { useFestivalStore } from '@festie/shared/stores/festivalStore';
import { useLiveLocationStore } from '@festie/shared/stores/liveLocationStore';
import { useModerationStore } from '@festie/shared/stores/moderationStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { FakeMap, fakeGl, SCREEN, stubBrowser } from '@festie/shared/test-fixtures/fakeGl';
import { makeFestivalSet } from '@festie/shared/test-fixtures/festivalSet';
import type { CrewMeetingPoint, FestivalMapConfig, PeerLocation, SosEntry, Stage } from '@festie/shared/types';
import FestivalMap, { type FestivalMapProps, type MapDockSlot, type MapFestivalWithStages, type MapGuide } from './FestivalMap';
import PlainMap from './PlainMap';

const navigate = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
const load = vi.hoisted(() => vi.fn());
const saveMap = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate, Link: () => null }));
vi.mock('../../../lib/toastContext', () => ({ useToast: () => ({ toast }) }));
vi.mock('./mapLibrary', () => ({ loadMapLibre: load }));
const savedMap = vi.hoisted(() => ({ offer: null as { bytes: number } | null }));
vi.mock('./useSavedMap', () => ({ useSavedMap: () => ({ saved: false, offer: savedMap.offer, save: saveMap }) }));

const LAT = 28.53;
const LNG = -81.4;
const at = (north: number, east: number) => ({ latitude: LAT + north / 1000, longitude: LNG + east / 1000 });
const stage = (id: string, name: string, north: number, east: number): Stage => ({
  id, name, festivalId: 'f1', color: '#ff5533', ...at(north, east), createdAt: '', updatedAt: '',
});
const mapConfig: FestivalMapConfig = {
  version: 1,
  amenities: {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [LNG - 0.001, LAT] },
      properties: { id: 'aid', amenityType: 'medical', label: '' },
    }],
  },
};
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const FESTIVAL = {
  id: 'f1', name: 'Demo Fest', location: 'Orlando', startDate: day(-1), endDate: day(2), timeZone: 'UTC', mapConfig,
  stages: [stage('main', 'Main Stage', -3, -1), stage('sub', 'Sub', 3, 1.5)],
} as unknown as MapFestivalWithStages;

const peer = (id: string, username: string, north: number, east: number): PeerLocation => {
  const { latitude: lat, longitude: lng } = at(north, east);
  const now = new Date().toISOString();
  return { crewId: 'c1', userId: id, username, lat, lng, capturedAt: now, serverAt: now, expiresAt: new Date(Date.now() + 3_600_000).toISOString() };
};
const MAYA = peer('u1', 'Maya', 1.5, -2.5);
const FINN = peer('u2', 'Finn', -1.5, 2.5);
const sosOf = (p: PeerLocation): SosEntry => ({
  crewId: 'c1', userId: p.userId, username: p.username, raisedAt: new Date().toISOString(), position: { lat: p.lat, lng: p.lng, capturedAt: p.serverAt },
});
const TOTEM = { id: 'm1', crewId: 'c1', label: 'Totem', ...at(0.2, 1), active: true } as unknown as CrewMeetingPoint;

let slot: MapDockSlot;
let guide: MapGuide | null;
/** How high the dock is with a card in it. */
let cardPx = 160;
/** As in a browser: the dock tells the height of a new card after the camera moved. */
let tellsLate = false;
const maps: FakeMap[] = [];
const map = () => maps.at(-1)!;
const watchPosition = vi.fn();

function Dock({ dock }: { dock: MapDockSlot }) {
  const { onHeight, model } = dock;
  const height = model.card ? cardPx : 160;
  useLayoutEffect(() => {
    if (!tellsLate) return onHeight(height);
    const id = setTimeout(() => onHeight(height), 30);
    return () => clearTimeout(id);
  }, [onHeight, height]);
  return <section data-testid="dock">{dock.model.card?.title ?? dock.model.crew?.title ?? dock.model.line.title}</section>;
}
const renderDock: FestivalMapProps['renderDock'] = (dock, g) => {
  slot = dock;
  guide = g;
  return <Dock dock={dock} />;
};
const docked = (props: Partial<FestivalMapProps> = {}) => (
  <FestivalMap renderDock={renderDock} festival={FESTIVAL} crewId="c1" meetingPoints={[TOTEM]} peers={[MAYA, FINN]} {...props} />
);
async function show(ui: React.ReactElement) {
  const before = maps.length;
  const view = render(ui);
  await waitFor(() => expect(maps.length).toBe(before + 1));
  await act(async () => {
    map().fire('style.load');
    await new Promise((done) => setTimeout(done, 40));
  });
  return view;
}
/** The camera moves one frame after a card opens. */
const settled = () => act(() => new Promise((done) => setTimeout(done, 40)));
const onAPhone = () => {
    const size = { clientWidth: SCREEN.w, clientHeight: SCREEN.h };
    for (const [name, value] of Object.entries(size)) vi.spyOn(HTMLElement.prototype, name as keyof typeof size, 'get').mockReturnValue(value);
    vi.stubGlobal('innerWidth', SCREEN.w);
    vi.stubGlobal('innerHeight', SCREEN.h);
};
const mark = (name: RegExp) => screen.getByRole('button', { name });
const tapMap = (point = { x: 40, y: 400 }) => {
  const event: GlEvent = { point, lngLat: map().unproject([point.x, point.y]), originalEvent: new MouseEvent('click', { detail: 1 }) };
  act(() => map().fire('click', event));
  return event.lngLat!;
};
const allow = (state: PermissionState) =>
  Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: () => Promise.resolve({ state }) } });
const fix = (north: number, east: number) =>
  act(() => watchPosition.mock.lastCall![0]({ coords: { ...at(north, east), accuracy: 8 }, timestamp: Date.now() }));

beforeEach(() => {
  vi.clearAllMocks();
  maps.length = 0;
  cardPx = 160;
  tellsLate = false;
  stubBrowser({ matches: true });
  load.mockResolvedValue({
    ...fakeGl,
    Map: class extends FakeMap {
      constructor(options: ConstructorParameters<typeof FakeMap>[0]) {
        super(options);
        maps.push(this);
      }
    },
  });
  watchPosition.mockReturnValue(1);
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { watchPosition, clearWatch: vi.fn(), getCurrentPosition: vi.fn() } });
  allow('prompt');
  useAuthStore.setState({ user: { id: 'me' } as never });
  useFestivalStore.setState({ currentFestival: FESTIVAL, days: [], sets: [], currentProfile: null } as never);
  useLiveLocationStore.setState({ shareIntent: null, lostContact: {} });
  useModerationStore.setState({ blockedUserIds: [] });
  useUIStore.setState({ offlineMode: false, theme: 'stage' });
});
afterEach(() => vi.unstubAllGlobals());

describe('the map page', () => {
  it('opens one card for one tap, closes it on empty ground, and gives the focus back to the mark', async () => {
    await show(docked());
    expect(slot.model.card).toBeNull();
    fireEvent.click(mark(/^Main Stage/));
    expect(slot.model.card?.title).toBe('Main Stage');
    expect(slot.model.marks.selected).toBe('stage:main');
    await settled();
    tapMap();
    expect(slot.model.view).toEqual({ kind: 'rest' });
    act(() => slot.onFocusMark('stage:main'));
    expect(mark(/^Main Stage/)).toHaveFocus();
  });

  it('moves what you open into the part that its card leaves free, below no mark', async () => {
    onAPhone();
    cardPx = 460;
    tellsLate = true;
    await show(docked());
    fireEvent.click(mark(/^Main Stage/));
    await settled();
    await settled();
    expect(slot.model.shape.form).toBe('phone');
    // In the middle of the free part. With the height of the dock before the card it stands much lower.
    const { y } = map().project([LNG - 0.001, LAT - 0.003]);
    expect(Math.abs(y - (SCREEN.h - cardPx) / 2)).toBeLessThan(30);
    // The marks bring their own z order, up to the open one, and it must end at the map.
    expect(screen.getByRole('region', { name: /map/i })).toHaveClass('isolate');
    vi.restoreAllMocks();
  });

  it('gives the header the model and the same acts as the dock', async () => {
    await show(docked({
      header: (model, onAct) => <button type="button" onClick={() => onAct({ do: 'view', view: { kind: 'list' } })}>{`List of ${model.tiles.length}`}</button>,
    }));
    fireEvent.click(screen.getByRole('button', { name: /^List of/ }));
    expect(slot.model.view).toEqual({ kind: 'list' });
  });

  it('shows who shares and nobody else, and an SOS first', async () => {
    const { rerender } = await show(docked());
    expect(mark(/^Maya, /)).toBeInTheDocument();
    rerender(docked({ peers: [FINN] }));
    expect(screen.queryByRole('button', { name: /Maya/ })).toBeNull();
    rerender(docked({ peers: [FINN], activeSosList: [sosOf(FINN)] }));
    expect(mark(/^SOS from Finn/)).toBeInTheDocument();
    expect(slot.model.line.kind).toBe('sos');
  });

  it('closes the card of a friend who stops sharing', async () => {
    const { rerender } = await show(docked());
    fireEvent.click(mark(/^Maya, /));
    expect(slot.model.card?.title).toBe('Maya');
    rerender(docked({ peers: [FINN] }));
    expect(slot.model.view).toEqual({ kind: 'rest' });
    rerender(docked());
    expect(slot.model.view).toEqual({ kind: 'rest' });
  });

  it('never asks for a position when it opens, and starts by itself when that was allowed before', async () => {
    const { unmount } = await show(docked());
    expect(watchPosition).not.toHaveBeenCalled();
    unmount();
    allow('granted');
    await show(docked());
    await waitFor(() => expect(watchPosition).toHaveBeenCalledTimes(1));
    // At rest the balanced way is enough. A card needs the precise one.
    expect(watchPosition.mock.lastCall![2].enableHighAccuracy).toBe(false);
    fireEvent.click(mark(/^Main Stage/));
    expect(watchPosition.mock.lastCall![2].enableHighAccuracy).toBe(true);
  });

  it('asks on "Where am I?" and moves to you once there is a fix', async () => {
    await show(docked());
    fireEvent.click(screen.getByRole('button', { name: 'Where am I?' }));
    expect(watchPosition).toHaveBeenCalledTimes(1);
    map().eases.length = 0;
    // Beside the stages, so it is not "far", and well away from the middle of the opening view.
    fix(-3, 4);
    expect(screen.getByRole('button', { name: 'Show my location' })).toBeInTheDocument();
    expect(map().eases).toHaveLength(1);
    expect(map().getCenter().lng).toBeCloseTo(LNG + 0.004, 3);
    fix(-3, 4.2);
    expect(map().eases).toHaveLength(1);
  });

  it('goes along with a festival that gets its stages later, until the person moves the map or opens a card', async () => {
    const far = { ...FESTIVAL, mapConfig: null, stages: [], latitude: LAT + 0.02, longitude: LNG + 0.02 } as MapFestivalWithStages;
    const mapped = { ...far, stages: FESTIVAL.stages } as MapFestivalWithStages;
    const alone = { peers: [], meetingPoints: [] };
    const first = await show(docked({ festival: far, ...alone }));
    first.rerender(docked({ festival: mapped, ...alone }));
    await settled();
    expect(map().getCenter().lat).toBeCloseTo(LAT, 2);
    expect(maps).toHaveLength(1);
    first.unmount();

    const second = await show(docked({ festival: far, ...alone }));
    act(() => map().fire('movestart', { originalEvent: new MouseEvent('mousedown') }));
    map().eases.length = 0;
    second.rerender(docked({ festival: mapped, ...alone }));
    await settled();
    expect(map().eases).toHaveLength(0);
    // The way back leads to the festival as it is now.
    act(() => map().jumpTo({ center: { lng: LNG + 0.1, lat: LAT + 0.1 }, zoom: 15 }));
    fireEvent.click(screen.getByRole('button', { name: 'Show festival' }));
    expect(map().getCenter().lat).toBeCloseTo(LAT, 2);
    second.unmount();

    const third = await show(docked({ festival: far, ...alone, peers: [MAYA] }));
    fireEvent.click(mark(/^Maya, /));
    await settled();
    map().eases.length = 0;
    third.rerender(docked({ festival: mapped, ...alone, peers: [MAYA] }));
    await settled();
    expect(map().eases).toHaveLength(0);
    act(() => slot.onAct({ do: 'view', view: { kind: 'rest' } }));
    await settled();
    expect(map().getCenter().lat).toBeCloseTo(LAT, 2);
  });

  it('does not follow a friend who stands in for a festival without an address', async () => {
    const bare = { festival: { ...FESTIVAL, mapConfig: null, stages: [] } as MapFestivalWithStages, meetingPoints: [] };
    const { rerender } = await show(docked({ ...bare, peers: [MAYA] }));
    map().eases.length = 0;
    rerender(docked({ ...bare, peers: [peer('u1', 'Maya', 4, -2.5)] }));
    await settled();
    expect(map().eases).toHaveLength(0);
  });

  it('tells the map about low power', async () => {
    const lowPower = vi.spyOn(FestivalMapPage.prototype, 'lowPower');
    await show(docked());
    expect(lowPower).toHaveBeenLastCalledWith(false);
    act(() => useFestivalModeStore.setState({ lowPowerMode: true }));
    expect(lowPower).toHaveBeenLastCalledWith(true);
    act(() => useFestivalModeStore.setState({ lowPowerMode: false }));
  });

  it('makes "Where am I?" a round button while a note stands beside it', async () => {
    const tall = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(SCREEN.h);
    onTestFinished(() => tall.mockRestore());
    vi.stubGlobal('innerWidth', SCREEN.w);
    vi.stubGlobal('innerHeight', SCREEN.h);
    await show(docked());
    const words = () => screen.getByRole('button', { name: 'Where am I?' }).textContent;
    expect(words()).toBe('Where am I?');
    act(() => map().fire('error', { sourceId: 'base' }));
    expect(screen.getByText('Streets need signal', { selector: '[aria-hidden]' })).toBeInTheDocument();
    expect(words()).toBe('');
  });

  it('takes the locate button away while a tall card leaves no room for it beside the open mark', async () => {
    const tall = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(SCREEN.h);
    onTestFinished(() => tall.mockRestore());
    vi.stubGlobal('innerWidth', SCREEN.w);
    vi.stubGlobal('innerHeight', SCREEN.h);
    allow('granted');
    await show(docked());
    await waitFor(() => expect(watchPosition).toHaveBeenCalled());
    fix(0, 0.5);
    const locate = () => screen.queryByRole('button', { name: 'Show my location' });
    fireEvent.click(mark(/^Main Stage/));
    expect(locate()).toBeInTheDocument();
    act(() => slot.onAct({ do: 'view', view: { kind: 'rest' } }));
    cardPx = SCREEN.h - 150;
    fireEvent.click(mark(/^Main Stage/));
    expect(locate()).toBeNull();
    act(() => slot.onAct({ do: 'view', view: { kind: 'rest' } }));
    expect(locate()).toBeInTheDocument();
  });

  it('places a meeting point from the festival as it is now, not as it was when the map opened', async () => {
    const far = { ...FESTIVAL, mapConfig: null, stages: [], latitude: LAT + 0.02, longitude: LNG + 0.02 } as MapFestivalWithStages;
    const alone = { peers: [], meetingPoints: [] };
    const { rerender } = await show(docked({ festival: far, ...alone }));
    act(() => map().fire('movestart', { originalEvent: new MouseEvent('mousedown') }));
    rerender(docked({ festival: { ...far, stages: FESTIVAL.stages } as MapFestivalWithStages, ...alone }));
    await settled();
    act(() => slot.onAct({ do: 'view', view: { kind: 'placing' } }));
    await settled();
    expect(map().getCenter().lat).toBeCloseTo(LAT, 2);
  });

  it('says that the location is off only after the person asked', async () => {
    allow('granted');
    await show(docked());
    await waitFor(() => expect(watchPosition).toHaveBeenCalledTimes(1));
    act(() => watchPosition.mock.lastCall![1]({ code: 1 }));
    expect(slot.model.line.kind).not.toBe('location');
    watchPosition.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Where am I?' }));
    act(() => watchPosition.mock.lastCall![1]({ code: 1 }));
    expect(slot.model.line.kind).toBe('location');
    act(() => slot.onAct({ do: 'open-settings' }));
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('Location is off'), 'info', 6000);
    expect(watchPosition).toHaveBeenCalledTimes(2);
  });

  it('takes the tap for a new meeting point, with the stage beside it', async () => {
    const onSetMeetingPoint = vi.fn();
    await show(docked({ onSetMeetingPoint }));
    act(() => slot.onAct({ do: 'view', view: { kind: 'placing' } }));
    const { lng, lat } = tapMap();
    expect(onSetMeetingPoint).toHaveBeenCalledWith(expect.objectContaining({ coord: { latitude: lat, longitude: lng }, name: 'this spot' }));
    const main = map().project([LNG - 0.001, LAT - 0.003]);
    tapMap(main);
    expect(onSetMeetingPoint).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Main Stage' }));
    expect(slot.model.card?.title).not.toBe('Main Stage');
  });

  it('guides to a friend, and says when the friend is gone', async () => {
    const { rerender } = await show(docked());
    fireEvent.click(mark(/^Maya, /));
    act(() => slot.onAct({ do: 'guide', target: { id: 'peer:u1', label: 'Maya', coord: at(1.5, -2.5) } }));
    expect(guide).toMatchObject({ place: { name: 'Maya', kind: 'peer' }, lost: null, crewId: 'c1' });
    expect(guide?.mapPadding.bottom).toBeGreaterThanOrEqual(12);
    rerender(docked({ peers: [FINN] }));
    expect(guide).toMatchObject({ place: { name: 'Maya' }, lost: 'ended' });
    act(() => guide!.onEnd());
    expect(guide).toBeNull();
  });

  it.each([
    ['without a position', undefined],
    ['with a position from before', { lat: LAT - 0.004, lng: LNG + 0.004, capturedAt: new Date(Date.now() - 600_000).toISOString() }],
  ])('guides to where the caller of an SOS is now: a call %s', async (_, position) => {
    allow('granted');
    const activeSosList = [{ ...sosOf(MAYA), position }];
    const { rerender } = await show(docked({ activeSosList }));
    await waitFor(() => expect(watchPosition).toHaveBeenCalled());
    fix(0, 0.5);
    fireEvent.click(mark(/^SOS from Maya/));
    const { main } = slot.model.card!;
    expect(main?.act).toMatchObject({ do: 'guide', target: { coord: at(1.5, -2.5) } });
    act(() => slot.onAct(main!.act!));
    expect(guide).toMatchObject({ place: { key: 'sos:u1', coord: at(1.5, -2.5), live: true }, lost: null });
    rerender(docked({ activeSosList, peers: [peer('u1', 'Maya', 1.8, -2.5)] }));
    expect(guide?.place.coord).toEqual(at(1.8, -2.5));
    // The share ends: the call falls back to its own position, or to the words for none.
    rerender(docked({ activeSosList, peers: [] }));
    expect(guide?.lost).toBe(position ? null : 'no-position');
    if (position) expect(guide?.place).toMatchObject({ coord: at(-4, 4) });
    if (position) expect(guide?.place.live).toBeUndefined();
  });

  it('keeps the position of the call when it is newer than the live one', async () => {
    const old = { ...MAYA, capturedAt: new Date(Date.now() - 60_000).toISOString() };
    const call = sosOf(peer('u1', 'Maya', 2, 2));
    await show(docked({ peers: [old], activeSosList: [call] }));
    act(() => slot.onAct({ do: 'guide', target: { id: 'sos:u1', label: 'Maya', coord: at(2, 2) } }));
    expect(guide?.place.coord).toEqual(at(2, 2));
  });

  it('says so and stays usable when the place is gone at the tap on "Guide me"', async () => {
    await show(docked());
    act(() => slot.onAct({ do: 'guide', target: { id: 'peer:gone', label: 'Zoe', coord: at(0, 0) } }));
    expect(guide).toBeNull();
    expect(toast).toHaveBeenLastCalledWith('Zoe stopped sharing', 'info', 5000);
    act(() => useLiveLocationStore.setState({ lostContact: { gone: new Date().toISOString() } }));
    act(() => slot.onAct({ do: 'guide', target: { id: 'peer:gone', label: 'Zoe', coord: at(0, 0) } }));
    expect(toast).toHaveBeenLastCalledWith('Lost contact with Zoe', 'info', 5000);
    expect(screen.getByRole('button', { name: 'Where am I?' })).toBeInTheDocument();
    fireEvent.click(mark(/^Main Stage/));
    expect(slot.model.card?.title).toBe('Main Stage');
  });

  it('lets only an SOS end the guide, from its mark and from its banner', async () => {
    const calls = [sosOf(MAYA)];
    const toMain = () => act(() => slot.onAct({ do: 'guide', target: { id: 'place:stage:main', label: 'Main Stage', coord: at(0, 0) } }));
    const { rerender } = await show(docked());
    toMain();
    fireEvent.click(mark(/^Sub/));
    expect(guide?.place.name).toBe('Main Stage');
    rerender(docked({ activeSosList: calls }));
    expect(guide?.place.name).toBe('Main Stage');
    fireEvent.click(mark(/^SOS from Maya/));
    expect(guide).toBeNull();
    expect(slot.model.card?.title).toBe('Maya');
    toMain();
    rerender(docked({ activeSosList: calls, focusSosUserId: 'u1' }));
    expect(guide).toBeNull();
    expect(slot.model.card?.title).toBe('Maya');
    rerender(docked({ activeSosList: calls }));
    // On the way to that same call, neither ends it.
    act(() => slot.onAct({ do: 'guide', target: { id: 'sos:u1', label: 'Maya', coord: at(1.5, -2.5) } }));
    fireEvent.click(mark(/^SOS from Maya/));
    rerender(docked({ activeSosList: calls, focusSosUserId: 'u1' }));
    expect(guide?.place.key).toBe('sos:u1');
  });

  it.each([
    ['place:stage:main', 'Main Stage'],
    ['place:amenity:aid', 'First aid'],
    ['place:meeting-point:m1', 'Totem'],
  ])('guides to %s', async (id, name) => {
    await show(docked());
    act(() => slot.onAct({ do: 'guide', target: { id, label: name, coord: at(0, 0) } }));
    expect(guide?.lost).toBeNull();
    expect(guide?.place.key.split(':')[1]).toBe(id.split(':')[2]);
  });

  it('opens the stage of a link and the raiser of an SOS banner, each arrival once', async () => {
    const onFocusHandled = vi.fn();
    const { rerender } = await show(docked({ focusPinId: 'sub', onFocusHandled }));
    expect(slot.model.card?.title).toBe('Sub');
    expect(onFocusHandled).toHaveBeenCalledTimes(1);
    const calls = [sosOf(MAYA)];
    const onSosHandled = vi.fn();
    const banner = docked({ activeSosList: calls, focusSosUserId: 'u1', onFocusHandled: onSosHandled });
    rerender(banner);
    expect(slot.model.view).toEqual({ kind: 'friend', id: 'u1' });
    expect(onSosHandled).toHaveBeenCalledTimes(1);
    act(() => slot.onAct({ do: 'view', view: { kind: 'rest' } }));
    rerender(docked({ activeSosList: [...calls], focusSosUserId: 'u1', onFocusHandled: onSosHandled }));
    expect(slot.model.view).toEqual({ kind: 'rest' });
    // The page takes the name out of its address, so the next tap on the banner is a new arrival.
    rerender(docked({ activeSosList: calls, onFocusHandled: onSosHandled }));
    rerender(banner);
    expect(slot.model.view).toEqual({ kind: 'friend', id: 'u1' });
  });

  it('sends each act of the dock to its place', async () => {
    const night = makeFestivalSet({ id: 's1', stageId: 'main', artist: 'Volt', startTime: '21:00', endTime: '22:00', dayIndex: 0 });
    useFestivalStore.setState({ sets: [night] } as never);
    useLiveLocationStore.setState({ shareIntent: { crewId: 'c1', expiresAt: new Date(Date.now() + 60_000).toISOString(), paused: false, shareBattery: false, background: false } });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const onSetMeetingPoint = vi.fn();
    await show(docked({ onSetMeetingPoint }));
    act(() => slot.onAct({ do: 'add-crew' }));
    expect(navigate).toHaveBeenLastCalledWith({ to: '/crew' });
    act(() => slot.onAct({ do: 'wrap' }));
    expect(navigate).toHaveBeenLastCalledWith({ to: '/wrap' });
    act(() => slot.onAct({ do: 'save-map' }));
    expect(saveMap).toHaveBeenCalledTimes(1);
    const place = { id: 'main', kind: 'stage', name: 'Main Stage', kindLabel: 'Stage', coord: at(-3, -1) } as const;
    act(() => slot.onAct({ do: 'meet-here', place }));
    expect(onSetMeetingPoint).toHaveBeenLastCalledWith(place);
    act(() => slot.onAct({ do: 'view', view: { kind: 'placing' } }));
    act(() => slot.onAct({ do: 'use-my-spot' }));
    fix(0.1, 0.1);
    expect(onSetMeetingPoint).toHaveBeenLastCalledWith(expect.objectContaining({ coord: at(0.1, 0.1) }));
    act(() => slot.onAct({ do: 'set', setId: 's1' }));
    expect(useUIStore.getState().detailSet).toBe(night);
    act(() => slot.onAct({ do: 'sign-in' }));
    expect(navigate).toHaveBeenLastCalledWith({ to: '/login', search: { next: '/map' } });
    act(() => slot.onAct({ do: 'share-spot' }));
    expect(navigate).toHaveBeenLastCalledWith({ to: '/crew', search: { tab: 'find' } });
    act(() => slot.onAct({ do: 'stop-sharing' }));
    expect(useLiveLocationStore.getState().shareIntent).toBeNull();
    act(() => slot.onAct({ do: 'directions', coord: at(0, 0) }));
    expect(open).toHaveBeenCalledWith(`https://maps.google.com/?q=${LAT},${LNG}`, '_blank', 'noopener,noreferrer');
  });

  it('keeps the map through no signal and a new theme, and starts again for another festival', async () => {
    const { rerender } = await show(docked());
    act(() => useUIStore.setState({ offlineMode: true, theme: 'daylight' }));
    rerender(docked());
    expect(maps).toHaveLength(1);
    expect(slot.model.status?.kind).toBe('offline');
    rerender(docked({ festival: { ...FESTIVAL, id: 'f2' } }));
    await waitFor(() => expect(maps).toHaveLength(2));
    expect(maps[0]!.removed).toBe(true);
  });

  it('says that the map could not start, and starts it on "Try again"', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    load.mockRejectedValueOnce(new Error('no chunk'));
    render(docked());
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(screen.queryByRole('alert')).toBeNull();
    await waitFor(() => expect(maps).toHaveLength(1));
  });

  it('shows a festival without any place as not mapped yet, with its dock', async () => {
    render(docked({ festival: { ...FESTIVAL, stages: [], mapConfig: null }, peers: [], meetingPoints: [] }));
    expect(screen.getByText("This festival isn't mapped yet")).toBeInTheDocument();
    expect(screen.getByTestId('dock')).toBeInTheDocument();
    expect(maps).toHaveLength(0);
    // Nothing loads, so nobody hears that something does.
    expect(screen.getByTestId('map-announcer')).toBeEmptyDOMElement();
  });

  it('says that the map loads while it does', async () => {
    render(docked());
    expect(screen.getByTestId('map-announcer')).toHaveTextContent('Loading map');
    await waitFor(() => expect(maps).toHaveLength(1));
  });
});

describe('"Use my spot" without a position', () => {
  const start = async () => {
    const onSetMeetingPoint = vi.fn();
    const view = await show(docked({ onSetMeetingPoint }));
    act(() => slot.onAct({ do: 'view', view: { kind: 'placing' } }));
    expect(slot.model.card?.main).toEqual({ label: 'Use my spot', act: { do: 'use-my-spot' } });
    act(() => slot.onAct({ do: 'use-my-spot' }));
    expect(watchPosition).toHaveBeenCalledTimes(1);
    expect(onSetMeetingPoint).not.toHaveBeenCalled();
    return { ...view, onSetMeetingPoint };
  };

  it('asks for it, says so, and opens the form with the first one, once', async () => {
    const { onSetMeetingPoint } = await start();
    expect(slot.model.card?.main).toEqual({ label: 'Finding you…', act: null });
    fix(0.1, 0.1);
    expect(onSetMeetingPoint).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ coord: at(0.1, 0.1), name: 'this spot' }));
    fix(0.2, 0.1);
    expect(onSetMeetingPoint).toHaveBeenCalledTimes(1);
  });

  it('opens no form once the person went on to something else', async () => {
    const { onSetMeetingPoint } = await start();
    act(() => slot.onAct({ do: 'view', view: { kind: 'rest' } }));
    fix(0.1, 0.1);
    act(() => slot.onAct({ do: 'view', view: { kind: 'placing' } }));
    fix(0.2, 0.1);
    expect(onSetMeetingPoint).not.toHaveBeenCalled();
  });

  it('says that the location is off, with the way to turn it on, and still takes a tap on the map', async () => {
    const { onSetMeetingPoint } = await start();
    act(() => watchPosition.mock.lastCall![1]({ code: 1 }));
    expect(slot.model.card).toMatchObject({
      rows: [{ title: 'Location permission needed' }], main: { label: 'Open Settings', act: { do: 'open-settings' } },
    });
    act(() => slot.onAct(slot.model.card!.main!.act!));
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('Location is off'), 'info', 6000);
    tapMap();
    expect(onSetMeetingPoint).toHaveBeenCalledTimes(1);
  });
});

describe('the position over time', () => {
  const precise = () => watchPosition.mock.lastCall![2].enableHighAccuracy;

  it('does not start by itself once the festival is over, and the map offers no locate button', async () => {
    allow('granted');
    const past = { ...FESTIVAL, startDate: '2020-01-01', endDate: '2020-01-02' };
    useFestivalStore.setState({ currentFestival: past, days: [{ date: '2020-01-01' }, { date: '2020-01-02' }] } as never);
    await show(docked({ festival: past }));
    expect(watchPosition).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Where am I?' })).toBeNull();
  });

  it('is precise for half a minute after "Where am I?", and for as long as the guide is on', async () => {
    await show(docked());
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    fireEvent.click(screen.getByRole('button', { name: 'Where am I?' }));
    fix(0, 0.5);
    expect(precise()).toBe(true);
    act(() => void vi.advanceTimersByTime(30_000));
    expect(precise()).toBe(false);
    act(() => slot.onAct({ do: 'guide', target: { id: 'place:stage:main', label: 'Main Stage', coord: at(-3, -1) } }));
    expect(precise()).toBe(true);
    act(() => guide!.onEnd());
    expect(precise()).toBe(false);
  });

  it('is asked for again when the last one is two minutes old, because a browser can stay silent', async () => {
    await show(docked());
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    fireEvent.click(screen.getByRole('button', { name: 'Where am I?' }));
    fix(0, 0.5);
    act(() => void vi.advanceTimersByTime(90_000));
    const before = watchPosition.mock.calls.length;
    act(() => void vi.advanceTimersByTime(90_000));
    expect(watchPosition.mock.calls.length).toBeGreaterThan(before);
  });

  it('far away has no locate button, because the map there is empty', async () => {
    allow('granted');
    await show(docked());
    await waitFor(() => expect(watchPosition).toHaveBeenCalled());
    fix(0, 0.5);
    expect(screen.getByRole('button', { name: 'Show my location' })).toBeInTheDocument();
    fix(1000, 0);
    expect(screen.queryByRole('button', { name: 'Show my location' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Where am I?' })).toBeNull();
  });
});

describe('a new SOS on the map page', () => {
  const away = () => {
    act(() => map().fire('movestart', { originalEvent: new MouseEvent('mousedown') }));
    act(() => map().jumpTo({ center: { lng: LNG + 0.05, lat: LAT + 0.05 }, zoom: 16 }));
    map().eases.length = 0;
  };
  const near = (p: PeerLocation) => {
    expect(map().getCenter().lat).toBeCloseTo(p.lat, 2);
    expect(map().getCenter().lng).toBeCloseTo(p.lng, 2);
    // Maya is west of the middle and Finn east of it.
    expect(Math.sign(map().getCenter().lng - LNG)).toBe(Math.sign(p.lng - LNG));
  };
  const finn = sosOf(FINN);
  const maya = sosOf(MAYA);

  it('brings the caller into view once: after a pan, and with the card of a stage open', async () => {
    const { rerender } = await show(docked());
    away();
    rerender(docked({ activeSosList: [maya] }));
    await settled();
    near(MAYA);
    expect(map().eases).toHaveLength(1);
    // A new position does not pull the map along.
    away();
    rerender(docked({ activeSosList: [sosOf(peer('u1', 'Maya', 1.6, -2.5))] }));
    await settled();
    expect(map().eases).toHaveLength(0);
    fireEvent.click(mark(/^Main Stage/));
    await settled();
    away();
    rerender(docked({ activeSosList: [maya, finn] }));
    await settled();
    near(FINN);
    expect(slot.model.card?.title).toBe('Main Stage');
    // An ended call that comes again is a new one.
    rerender(docked());
    away();
    rerender(docked({ activeSosList: [finn] }));
    await settled();
    near(FINN);
  });

  it('leaves the camera to the way to another SOS, and shows the new caller when that and its card end', async () => {
    const { rerender } = await show(docked({ activeSosList: [maya] }));
    fireEvent.click(mark(/^SOS from Maya/));
    act(() => slot.onAct({ do: 'guide', target: { id: 'sos:u1', label: 'Maya', coord: at(1.5, -2.5) } }));
    await settled();
    away();
    rerender(docked({ activeSosList: [maya, finn] }));
    await settled();
    expect(map().eases).toHaveLength(0);
    act(() => guide!.onEnd());
    await settled();
    near(MAYA);
    act(() => slot.onAct({ do: 'view', view: { kind: 'rest' } }));
    await settled();
    near(FINN);
  });

  it('does not move the map under a finger that places a meeting point', async () => {
    const { rerender } = await show(docked());
    act(() => slot.onAct({ do: 'view', view: { kind: 'placing' } }));
    await settled();
    map().eases.length = 0;
    rerender(docked({ activeSosList: [maya] }));
    await settled();
    expect(map().eases).toHaveLength(0);
  });

  it('gives your own call a mark and a card, and never moves the map for it', async () => {
    const mine = { ...sosOf(peer('me', 'Me', 1, 1)), message: 'Lost' };
    const { rerender } = await show(docked());
    away();
    rerender(docked({ activeSosList: [mine] }));
    await settled();
    expect(map().eases).toHaveLength(0);
    fireEvent.click(mark(/^SOS from You/));
    expect(slot.model.card).toMatchObject({ title: 'Your SOS', main: null, side: null, rows: [{ detail: 'Lost' }] });
    expect(slot.model.line.kind).not.toBe('sos');
  });

  it('never takes the live position of a blocked person for the guide', async () => {
    const from = { lat: LAT - 0.004, lng: LNG + 0.004, capturedAt: new Date(Date.now() - 600_000).toISOString() };
    await show(docked({ activeSosList: [{ ...maya, position: from }] }));
    act(() => slot.onAct({ do: 'guide', target: { id: 'sos:u1', label: 'Maya', coord: at(-4, 4) } }));
    expect(guide?.place.coord).toEqual(at(1.5, -2.5));
    act(() => useModerationStore.setState({ blockedUserIds: ['u1'] }));
    expect(guide?.place.coord).toEqual(at(-4, 4));
  });
});

/** Main Stage at another spot, or not on the map. */
const withMain = (spot: ReturnType<typeof at> | null) =>
  ({ ...FESTIVAL, stages: [...(spot ? [{ ...FESTIVAL.stages![0]!, ...spot }] : []), FESTIVAL.stages![1]!] }) as MapFestivalWithStages;
const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();

describe('what is open on the map page moves or goes away', () => {
  it.each([
    ['a meeting point', /Totem/, 'mp:m1', { meetingPoints: [{ ...TOTEM, ...at(2, 2) }] }, { meetingPoints: [] }, 'Totem'],
    ['a stage', /^Main Stage/, 'stage:main', { festival: withMain(at(2, 2)) }, { festival: withMain(null) }, 'Main Stage'],
  ])('%s: the way leads to the new spot, and the card or the guide says that it is gone', async (_, name, key, moved, gone, title) => {
    const { rerender } = await show(docked());
    fireEvent.click(mark(name));
    const guideThere = () => act(() => slot.onAct({ do: 'guide', target: { id: key, label: title, coord: at(0, 0) } }));
    guideThere();
    rerender(docked(moved));
    expect(guide).toMatchObject({ place: { coord: at(2, 2) }, lost: null });
    rerender(docked(gone));
    expect(guide).toMatchObject({ lost: 'ended' });
    act(() => guide!.onEnd());
    // The guide has said it.
    expect(toast).not.toHaveBeenCalled();
    rerender(docked());
    fireEvent.click(mark(name));
    rerender(docked(gone));
    expect(toast).toHaveBeenCalledExactlyOnceWith(`${title} is gone from the map`, 'info', 5000);
    expect(slot.model.view.kind).toBe('rest');
  });

  it('says "SOS ended" when a call with its card open is cleared, and closes the card of who does not share', async () => {
    const { rerender } = await show(docked({ peers: [FINN], activeSosList: [sosOf(MAYA), sosOf(FINN)] }));
    fireEvent.click(mark(/^SOS from Maya/));
    rerender(docked({ peers: [FINN], activeSosList: [sosOf(FINN)] }));
    expect(toast).toHaveBeenCalledExactlyOnceWith('SOS ended', 'info', 5000);
    expect(slot.model.view.kind).toBe('rest');
    fireEvent.click(mark(/^SOS from Finn/));
    rerender(docked({ peers: [FINN] }));
    expect(toast).toHaveBeenCalledTimes(2);
    expect(slot.model.card?.title).toBe('Finn');
  });

  it('leads to the SOS of the friend whom you walk to, with the message, and leaves the camera to the guide', async () => {
    const { rerender } = await show(docked());
    act(() => slot.onAct({ do: 'guide', target: { id: 'peer:u1', label: 'Maya', coord: at(1.5, -2.5) } }));
    expect(guide).toMatchObject({ place: { key: 'peer:u1' }, sos: undefined });
    await settled();
    const moves = map().eases.length;
    const activeSosList = [{ ...sosOf(MAYA), message: 'Lost my group' }];
    rerender(docked({ activeSosList }));
    expect(guide).toMatchObject({ place: { key: 'sos:u1', kind: 'sos' }, lost: null, sos: { message: 'Lost my group' } });
    await settled();
    expect(map().eases.length).toBe(moves);
    // The SOS of somebody else changes nothing on this way.
    rerender(docked({ activeSosList: [...activeSosList, sosOf(FINN)] }));
    expect(guide).toMatchObject({ place: { key: 'sos:u1' }, sos: { message: 'Lost my group' } });
    rerender(docked());
    expect(guide).toMatchObject({ lost: 'ended', sos: undefined });
  });

  it('never says that an SOS of another crew ended', async () => {
    const { rerender } = await show(docked({ peers: [], activeSosList: [sosOf(MAYA)] }));
    fireEvent.click(mark(/^SOS from Maya/));
    act(() => slot.onAct({ do: 'guide', target: { id: 'sos:u1', label: 'Maya', coord: at(1.5, -2.5) } }));
    rerender(docked({ crewId: 'c2', peers: [], activeSosList: [] }));
    expect(guide).toBeNull();
    expect(slot.model.view.kind).toBe('rest');
    expect(toast).not.toHaveBeenCalled();
  });

  it('keeps apart a friend without signal, one who stopped and one whom you blocked', async () => {
    const { rerender } = await show(docked());
    const guideToMaya = () => act(() => slot.onAct({ do: 'guide', target: { id: 'peer:u1', label: 'Maya', coord: at(1.5, -2.5) } }));
    guideToMaya();
    act(() => useLiveLocationStore.setState({ lostContact: { u1: minutesAgo(3) } }));
    rerender(docked({ peers: [FINN] }));
    expect(guide?.lost).toBe('no-position');
    act(() => useLiveLocationStore.setState({ lostContact: {} }));
    expect(guide?.lost).toBe('ended');
    rerender(docked());
    expect(guide?.lost).toBeNull();
    act(() => useModerationStore.setState({ blockedUserIds: ['u1'] }));
    expect(guide).toBeNull();
    expect(toast).toHaveBeenCalledExactlyOnceWith('Maya is gone from the map', 'info', 5000);
  });
});

describe('small things on the map', () => {
  it('makes "Where am I?" round beside the panel of a small wide screen, where a note and the words do not fit', async () => {
    onTestFinished(() => void vi.restoreAllMocks());
    const wide = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get');
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(SCREEN.h);
    const words = async (width: number) => {
      wide.mockReturnValue(width);
      vi.stubGlobal('innerWidth', width);
      vi.stubGlobal('innerHeight', 320);
      const { unmount } = await show(docked());
      act(() => map().fire('error', { sourceId: 'base' }));
      expect(screen.getByText('Streets need signal', { selector: '[aria-hidden]' })).toBeInTheDocument();
      expect(slot.model.shape.panelWidth).not.toBeNull();
      const text = screen.getByRole('button', { name: 'Where am I?' }).textContent;
      unmount();
      return text;
    };
    expect(await words(568)).toBe('');
    expect(await words(1280)).toBe('Where am I?');
  });

  it('has zoom buttons for the keyboard only while the dock leaves them in sight', async () => {
    vi.stubGlobal('innerWidth', SCREEN.w);
    vi.stubGlobal('innerHeight', SCREEN.h);
    const free = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(SCREEN.h);
    onTestFinished(() => void vi.restoreAllMocks());
    const { unmount } = await show(docked());
    expect(screen.getByRole('button', { name: 'Zoom in' })).toBeInTheDocument();
    unmount();
    // Under a dock of 160 px and its gap, 116 px are needed.
    free.mockReturnValue(160 + 12 + 100);
    await show(docked());
    expect(screen.queryByRole('button', { name: 'Zoom in' })).toBeNull();
  });

  it('hides the credit under the list of a phone', async () => {
    vi.stubGlobal('innerWidth', SCREEN.w);
    vi.stubGlobal('innerHeight', SCREEN.h);
    const { container } = await show(docked());
    expect(container.querySelector('.fm-nocredit')).toBeNull();
    act(() => slot.onAct({ do: 'view', view: { kind: 'list' } }));
    expect(container.querySelector('.fm-nocredit')).not.toBeNull();
    act(() => slot.onAct({ do: 'view', view: { kind: 'rest' } }));
    expect(container.querySelector('.fm-nocredit')).toBeNull();
  });

  it('answers a tap on an SOS and on a friend with a short buzz, and on a stage with none', async () => {
    const vibrate = vi.fn();
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate });
    onTestFinished(() => void Reflect.deleteProperty(navigator, 'vibrate'));
    await show(docked({ activeSosList: [sosOf(MAYA)] }));
    fireEvent.click(mark(/^Main Stage/));
    expect(vibrate).not.toHaveBeenCalled();
    fireEvent.click(mark(/^SOS from Maya/));
    expect(vibrate).toHaveBeenCalledTimes(1);
    fireEvent.click(mark(/^Finn, /));
    expect(vibrate).toHaveBeenCalledTimes(2);
  });

  it('leaves the camera to the guide, also when a card opened just before it', async () => {
    onAPhone();
    await show(docked());
    fireEvent.click(mark(/^Main Stage/));
    await settled();
    const before = map().eases.length;
    act(() => slot.onAct({ do: 'guide', target: { id: 'stage:main', label: 'Main Stage', coord: at(-3, -1) } }));
    act(() => slot.onHeight(300));
    expect(map().eases).toHaveLength(before);
    vi.restoreAllMocks();
  });

  it('puts no note on the way while it guides', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(SCREEN.h);
    onTestFinished(() => void vi.restoreAllMocks());
    await show(docked());
    act(() => map().fire('error', { sourceId: 'base' }));
    const note = () => screen.queryByText('Streets need signal', { selector: '[aria-hidden]' });
    expect(note()).toBeInTheDocument();
    act(() => slot.onAct({ do: 'guide', target: { id: 'place:stage:main', label: 'Main Stage', coord: at(-3, -1) } }));
    expect(note()).toBeNull();
    expect(screen.getByTestId('map-announcer')).toHaveTextContent('Streets need signal');
    act(() => guide!.onEnd());
    expect(note()).toBeInTheDocument();
  });
});

describe('a receiver that is slow to start', () => {
  /** Each start gives its first position after `needsMs`, then one every `everyMs`. A new start begins from zero. */
  function receiver(needsMs: number, everyMs: number) {
    const timers = new Map<number, ReturnType<typeof setTimeout>>();
    const got: number[] = [];
    let started = 0;
    watchPosition.mockImplementation((ok: PositionCallback) => {
      const id = ++started;
      const give = () => {
        got.push(Date.now());
        ok({ coords: { ...at(0, 0.5), accuracy: 8 }, timestamp: Date.now() } as GeolocationPosition);
        timers.set(id, setTimeout(give, everyMs));
      };
      timers.set(id, setTimeout(give, needsMs));
      return id;
    });
    const clearWatch = (id: number) => clearTimeout(timers.get(id));
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { watchPosition, clearWatch, getCurrentPosition: vi.fn() } });
    return { got, die: () => timers.forEach((timer) => clearTimeout(timer)) };
  }
  const run = (seconds: number) => {
    for (let s = 0; s < seconds; s++) act(() => void vi.advanceTimersByTime(1_000));
  };
  const page = (state: 'visible' | 'hidden') =>
    act(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
      document.dispatchEvent(new Event('visibilitychange'));
    });
  const start = async (where: string) => {
    if (where === 'the Crew map') {
      await show(<PlainMap hasList festival={FESTIVAL} meetingPoints={[TOTEM]} peers={[MAYA]} />);
      fireEvent.click(mark(/^Main Stage/));
      fireEvent.click(screen.getByRole('button', { name: 'Show the way' }));
    } else await show(docked());
    vi.useFakeTimers({ now: Date.now() });
    onTestFinished(() => {
      vi.useRealTimers();
      page('visible');
    });
  };
  const ask = () => fireEvent.click(screen.getByRole('button', { name: /^(Turn on location to|Where am I\?)/ }));

  it.each(['the Crew map', '/map'].flatMap((where) => [7, 25, 40].map((needs) => [where, needs] as const)))(
    'on %s: one that needs %d s delivers at first, after it died, and after the page was hidden', async (where, needs) => {
      await start(where);
      const { got, die } = receiver(needs * 1_000, 1_000);
      const fresh = () => expect(Date.now() - (got.at(-1) ?? 0)).toBeLessThan(2_000);
      ask();
      run(100);
      fresh();
      die();
      run(300);
      fresh();
      page('hidden');
      run(60);
      page('visible');
      run(120);
      fresh();
    },
  );

  it.each([['the Crew map', 90], ['/map', 10]])('on %s: one that needs 25 s and reports every 8 s stays at most %d s without a position', async (where, seconds) => {
    await start(where);
    const { got } = receiver(25_000, 8_000);
    ask();
    run(100);
    const from = got.length - 1;
    expect(from).toBeGreaterThanOrEqual(0);
    run(600);
    const times = [...got.slice(from), Date.now()];
    expect(Math.max(...times.slice(1).map((t, i) => t - times[i]!))).toBeLessThanOrEqual(seconds * 1_000);
  });
});

describe('the map without a dock', () => {
  const editor = (props: Partial<FestivalMapProps> = {}) => <PlainMap authoring festival={FESTIVAL} meetingPoints={[]} {...props} />;
  const small = (props: Partial<FestivalMapProps> = {}) => (
    <PlainMap hasList festival={FESTIVAL} meetingPoints={[TOTEM]} peers={[MAYA]} {...props} />
  );

  it('gives the editor each tap with its place, also on a mark, and no dock, card or position', async () => {
    allow('granted');
    const onMapClick = vi.fn();
    await show(editor({ onMapClick }));
    const { lng, lat } = tapMap(map().project([LNG - 0.001, LAT - 0.003]));
    expect(onMapClick).toHaveBeenCalledWith({ latitude: lat, longitude: lng });
    fireEvent.click(mark(/^Main Stage/));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByTestId('dock')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Show my location' })).toBeNull();
    expect(watchPosition).not.toHaveBeenCalled();
  });

  it('draws in the editor each stage that shares a spot, so each can be moved', async () => {
    const same = [stage('main', 'Main Stage', 0, 0), stage('sub', 'Sub', 0, 0)];
    await show(editor({ festival: { ...FESTIVAL, stages: same } }));
    expect(mark(/^Main Stage/)).toBeInTheDocument();
    expect(mark(/^Sub/)).toBeInTheDocument();
  });

  it('draws the points that are being placed, and follows a venue that changes', async () => {
    const { container, rerender } = await show(editor({ draftPoints: [at(0, 0), at(1, 1)] }));
    expect(container.querySelectorAll('[style*="pointer-events: none"]')).toHaveLength(2);
    map().eases.length = 0;
    rerender(editor({ festival: { ...FESTIVAL, stages: [stage('main', 'Main Stage', -2, -1)] } }));
    expect(map().eases).toHaveLength(0);
    rerender(editor({ festival: { ...FESTIVAL, latitude: 40, longitude: -100 } }));
    expect(map().eases).toHaveLength(1);
    expect(map().getCenter().lat).toBeCloseTo(40, 1);
  });

  it('opens the card of a place beside the list, then the way to it', async () => {
    await show(small());
    fireEvent.click(mark(/^Main Stage/));
    expect(screen.getByRole('dialog', { name: 'Main Stage' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show the way' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('map-announcer')).toHaveTextContent('Showing the way to Main Stage');
    fireEvent.click(screen.getByRole('button', { name: 'Stop showing the way' }));
    expect(mark(/^Main Stage/)).toHaveFocus();
  });

  it('shows the way to the raiser of an SOS on each arrival, not on each new position', async () => {
    const { rerender } = await show(small({ activeSosList: [sosOf(MAYA)], focusSosUserId: 'u1', sosArrival: 1 }));
    expect(screen.getByTestId('map-announcer')).toHaveTextContent('Showing the way to Maya');
    expect(map().getCenter().lat).toBeCloseTo(MAYA.lat, 2);
    map().eases.length = 0;
    rerender(small({ activeSosList: [sosOf(peer('u1', 'Maya', 1.6, -2.5))], focusSosUserId: 'u1', sosArrival: 1 }));
    expect(map().eases).toHaveLength(0);
    rerender(small({ activeSosList: [sosOf(MAYA)], focusSosUserId: 'u1', sosArrival: 2 }));
    expect(map().eases).toHaveLength(1);
  });

  it('shows the way to a live friend whose SOS has no position of its own, from the mark and from the banner', async () => {
    const calls = [{ ...sosOf(MAYA), position: undefined }];
    const { rerender } = await show(small({ activeSosList: calls }));
    // A new call opens by itself.
    fireEvent.click(screen.getByRole('button', { name: 'Stop showing the way' }));
    fireEvent.click(mark(/^SOS from Maya/));
    expect(screen.getByTestId('map-announcer')).toHaveTextContent('Showing the way to Maya');
    expect(screen.getByRole('link', { name: /^Get directions/ })).toHaveAttribute('href', `https://maps.google.com/?q=${MAYA.lat},${MAYA.lng}`);
    fireEvent.click(screen.getByRole('button', { name: 'Stop showing the way' }));
    rerender(small({ activeSosList: calls, focusSosUserId: 'u1', sosArrival: 1 }));
    expect(screen.getByRole('button', { name: 'Stop showing the way' })).toBeInTheDocument();
    expect(map().getCenter().lat).toBeCloseTo(MAYA.lat, 2);
  });

  it('says so when a friend stops sharing while the bar shows the way', async () => {
    const { rerender } = await show(small());
    fireEvent.click(mark(/^Maya, /));
    expect(screen.getByRole('button', { name: 'Stop showing the way' })).toBeInTheDocument();
    rerender(small({ peers: [] }));
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('Maya'), 'info', 5000);
    expect(screen.queryByRole('button', { name: 'Stop showing the way' })).toBeNull();
  });

  describe('the way bar', () => {
    const stop = () => screen.queryByRole('button', { name: 'Stop showing the way' });
    const bar = () => (stop()?.parentElement?.textContent ?? '').replace(/\s+/g, ' ');
    const arrow = () => stop()!.parentElement!.querySelector('svg')!;
    const firmArrow = () => !arrow().classList.contains('opacity-50');
    /** One position of your own, in the middle of the festival. */
    const here = (accuracy = 8, timestamp = Date.now()) =>
      act(() => watchPosition.mock.lastCall![0]({ coords: { ...at(0, 0), accuracy }, timestamp }));
    const turnOn = () => fireEvent.click(screen.getByRole('button', { name: /^Turn on location to/ }));
    const wayTo = (name: RegExp) => {
      fireEvent.click(mark(name));
      fireEvent.click(screen.getByRole('button', { name: 'Show the way' }));
    };

    it.each([
      ['a meeting point', /Totem/, { meetingPoints: [{ ...TOTEM, ...at(-2, 0) }] }, { meetingPoints: [] }, 'Totem'],
      ['a stage', /^Main Stage/, { festival: withMain(at(2, 2)) }, { festival: withMain(null) }, 'Main Stage'],
    ])('leads to the new spot of %s, and says when it is gone', async (_, name, moved, gone, title) => {
      const { rerender } = await show(small());
      wayTo(name);
      turnOn();
      here();
      const before = bar();
      expect(before).toContain(title);
      expect(firmArrow()).toBe(true);
      rerender(small(moved));
      expect(bar()).toContain(title);
      expect(bar()).not.toBe(before);
      rerender(small(gone));
      expect(stop()).toBeNull();
      expect(toast).toHaveBeenLastCalledWith(`${title} is gone from the map`, 'info', 5000);
      // The card alone says it too.
      rerender(small());
      fireEvent.click(mark(name));
      rerender(small(gone));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(toast).toHaveBeenCalledTimes(2);
    });

    it('says how old and how wide the position of an SOS is, with "about", a grey arrow and no minutes', async () => {
      const call = (accuracy: number, minutes: number): SosEntry =>
        ({ ...sosOf(MAYA), position: { lat: MAYA.lat, lng: MAYA.lng, accuracy, capturedAt: minutesAgo(minutes) } });
      const { rerender } = await show(small({ peers: [], activeSosList: [call(8, 0)] }));
      turnOn();
      here();
      expect(bar()).toMatch(/^SOS ?Maya· \d.* NW · ~\d+ min/);
      expect(bar()).toContain('Sent the SOS from here');
      expect(firmArrow()).toBe(true);
      rerender(small({ peers: [], activeSosList: [call(8, 120)] }));
      expect(bar()).toMatch(/· about \d/);
      expect(bar()).toContain('Last known spot, 2 h old');
      expect(bar()).not.toMatch(/~\d+ min/);
      expect(firmArrow()).toBe(false);
      rerender(small({ peers: [], activeSosList: [call(3000, 0)] }));
      expect(bar()).toMatch(/· about \d/);
      expect(bar()).toMatch(/Maya’s position is rough, off by about \d/);
      expect(bar()).not.toMatch(/~\d+ min/);
      expect(firmArrow()).toBe(false);
    });

    it('is not firm while your own position is rough or silent', async () => {
      await show(small());
      wayTo(/^Main Stage/);
      turnOn();
      here(3000);
      expect(bar()).toMatch(/· about \d/);
      expect(bar()).toMatch(/GPS is off by about \d/);
      expect(bar()).not.toMatch(/~\d+ min/);
      expect(firmArrow()).toBe(false);
      here();
      expect(bar()).toMatch(/· \d.* · ~\d+ min/);
      expect(firmArrow()).toBe(true);
      here(8, Date.now() - 30_000);
      expect(bar()).toMatch(/· about \d.*No GPS for 30 s\. This is from your last spot/);
      expect(firmArrow()).toBe(false);
    });

    it('says "You\'re here" only when the position is fresh and narrow enough to know it', async () => {
      await show(small());
      wayTo(/^Main Stage/);
      turnOn();
      const at5m = (accuracy: number, ageMs = 0) =>
        act(() => watchPosition.mock.lastCall![0]({ coords: { ...at(-3.05, -1), accuracy }, timestamp: Date.now() - ageMs }));
      at5m(5);
      expect(bar()).toContain("You're here");
      // A wide position, then an old one that would still be narrow enough.
      at5m(60);
      expect(bar()).not.toContain("You're here");
      expect(bar()).toMatch(/· about \d/);
      at5m(5, 11_000);
      expect(bar()).not.toContain("You're here");
      expect(bar()).toMatch(/· about \d.*This is from your last spot/);
    });

    it('asks the browser again when it stays silent on the way', async () => {
      await show(small());
      wayTo(/^Main Stage/);
      turnOn();
      vi.useFakeTimers({ now: Date.now() });
      onTestFinished(() => void vi.useRealTimers());
      here();
      const before = watchPosition.mock.calls.length;
      act(() => void vi.advanceTimersByTime(11_000));
      expect(watchPosition.mock.calls.length).toBeGreaterThan(before);
    });

    it('says "SOS ended" when the call is cleared, and nothing when the crew changed', async () => {
      const { rerender } = await show(small({ peers: [], activeSosList: [sosOf(MAYA)] }));
      rerender(small({ peers: [] }));
      expect(stop()).toBeNull();
      expect(toast).toHaveBeenCalledExactlyOnceWith('SOS ended', 'info', 5000);
      rerender(small({ peers: [], activeSosList: [sosOf(MAYA)] }));
      expect(stop()).toBeInTheDocument();
      rerender(small({ peers: [], festival: { ...FESTIVAL, id: 'f2' } }));
      expect(stop()).toBeNull();
      expect(toast).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['only out of signal', () => useLiveLocationStore.setState({ lostContact: { u1: minutesAgo(3) } }), [], 'Lost contact with Maya'],
      ['who stopped', () => {}, [], 'Maya stopped sharing'],
      ['whom you blocked', () => useModerationStore.setState({ blockedUserIds: ['u1'] }), [MAYA], 'Maya is gone from the map'],
    ])('names the right cause for a friend %s, and offers no push', async (_, happens, peers, title) => {
      const { rerender } = await show(small());
      fireEvent.click(mark(/^Maya, /));
      expect(stop()).toBeInTheDocument();
      act(happens);
      rerender(small({ peers }));
      expect(stop()).toBeNull();
      expect(screen.queryByRole('button', { name: /looking for them/ })).toBeNull();
      expect(toast).toHaveBeenCalledExactlyOnceWith(title, 'info', 5000);
    });

    it('has feet for a device set to Puerto Rico, in the distance and in the words', async () => {
      const real = Intl.DateTimeFormat.prototype.resolvedOptions;
      const spy = vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
        return { ...real.call(this), locale: 'es-PR' };
      });
      onTestFinished(() => spy.mockRestore());
      await show(small({ festival: withMain(at(1, 0)) }));
      wayTo(/^Main Stage/);
      turnOn();
      here(40, Date.now());
      here(150);
      expect(bar()).toMatch(/about \d+ ft/);
      expect(bar()).toMatch(/off by about \d+ ft/);
    });
  });

  it('keeps the points of a finished festival, and says how to fill an empty map', async () => {
    const past = { ...FESTIVAL, startDate: '2020-01-01', endDate: '2020-01-02' };
    const { unmount } = await show(small({ festival: past }));
    expect(mark(/Totem/)).toBeInTheDocument();
    unmount();
    render(small({ festival: null, meetingPoints: [], peers: [] }));
    expect(screen.getByText('Add a location to a meeting point to see it here.')).toBeInTheDocument();
  });

  // ---------- one kind of place at a time
  const amenity = (id: string, amenityType: string, label: string, north: number, east: number) => ({
    type: 'Feature', geometry: { type: 'Point', coordinates: [LNG + east / 1000, LAT + north / 1000] }, properties: { id, amenityType, label },
  });
  const withPlaces = (...features: unknown[]) =>
    ({ ...FESTIVAL, mapConfig: { ...mapConfig, amenities: { type: 'FeatureCollection', features } } }) as unknown as MapFestivalWithStages;
  const PLACES = withPlaces(
    amenity('aid', 'medical', 'Tent', 0, -1), amenity('w1', 'water', 'North tap', 1, 1), amenity('w2', 'water', 'South tap', -2, 2),
    amenity('eat', 'food', 'Tacos', 2, 0),
  );
  const chip = (name: string) => screen.getByRole('button', { name });
  const NEAREST_WATER = 'Show the way to the nearest water';

  it('draws first aid only until a chip chooses a kind, then that kind until the second tap', async () => {
    await show(small({ festival: PLACES }));
    expect(screen.getAllByRole('button', { pressed: false }).map((b) => b.textContent)).toEqual(['Medical', 'Water', 'Restrooms', 'Food']);
    expect(mark(/: Tent$/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Tacos/ })).toBeNull();
    fireEvent.click(chip('Show Food on map'));
    expect(mark(/Tacos/)).toBeInTheDocument();
    expect(chip('Show Food on map')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(chip('Show Food on map'));
    expect(screen.queryByRole('button', { name: /Tacos/ })).toBeNull();
  });

  it('asks for the position for the nearest place, then shows the way to it, and the chosen kind goes with the way', async () => {
    await show(small({ festival: PLACES }));
    fireEvent.click(chip(NEAREST_WATER));
    expect(toast).toHaveBeenLastCalledWith('Finding you…', 'info');
    expect(screen.queryByRole('button', { name: 'Stop showing the way' })).toBeNull();
    fix(-1.9, 1.9);
    expect(screen.getByTestId('map-announcer')).toHaveTextContent('Showing the way to South tap');
    expect(map().getCenter().lat).toBeCloseTo(LAT - 0.002, 3);
    // A second tap keeps the way.
    fireEvent.click(chip(NEAREST_WATER));
    fireEvent.click(chip('Stop showing the way'));
    expect(chip(NEAREST_WATER)).toHaveAttribute('aria-pressed', 'false');
    expect(map().getCanvas()).toHaveFocus();
  });

  it('lets the last tap win while two of them wait for a position', async () => {
    await show(small({ festival: PLACES }));
    fireEvent.click(chip('Show my location'));
    fireEvent.click(chip(NEAREST_WATER));
    fireEvent.click(chip('Show Food on map'));
    map().eases.length = 0;
    fix(0, 0.5);
    expect(map().eases).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Stop showing the way' })).toBeNull();
  });

  it('says that no kind is mapped, and offers the emergency number for first aid', async () => {
    await show(small({ festival: withPlaces(amenity('eat', 'food', 'Tacos', 2, 0)) }));
    fireEvent.click(chip('Show the way to the nearest medical'));
    expect(screen.getByText('No medical tent is mapped. Ask any staff member.', { selector: ':not([role])' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Call 911' })).toHaveAttribute('href', 'tel:911');
    fireEvent.click(chip(NEAREST_WATER));
    expect(screen.queryByRole('link', { name: 'Call 911' })).toBeNull();
    expect(watchPosition).not.toHaveBeenCalled();
  });

  it('only picks what to draw on an archived festival', async () => {
    useFestivalStore.setState({ currentFestival: { ...PLACES, archivedAt: '2020-01-01' } } as never);
    await show(small({ festival: PLACES }));
    expect(screen.queryByRole('button', { name: /nearest/ })).toBeNull();
    fireEvent.click(chip('Show Water on map'));
    expect(mark(/North tap/)).toBeInTheDocument();
    expect(watchPosition).not.toHaveBeenCalled();
  });

  it('draws every place while a person places something, without chips', async () => {
    const { rerender } = await show(small({ festival: PLACES }));
    rerender(small({ festival: PLACES, authoring: true }));
    expect(mark(/Tacos/)).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Filter amenities by category' })).toBeNull();
    expect(maps).toHaveLength(1);
  });

  // ---------- where you are
  it('says that the location is off after a tap, and asks again on the next one', async () => {
    await show(small());
    fireEvent.click(chip('Show my location'));
    expect(chip('Show my location')).toHaveAttribute('aria-busy', 'true');
    act(() => watchPosition.mock.lastCall![1]({ code: 1 }));
    expect(toast).toHaveBeenLastCalledWith(expect.stringContaining('Location is off or blocked'), 'error', 6000);
    expect(chip('Show my location')).toHaveAttribute('aria-busy', 'false');
    fireEvent.click(chip('Show my location'));
    expect(watchPosition).toHaveBeenCalledTimes(2);
  });

  it('goes to where you are, and stays at the festival when that is far away', async () => {
    await show(small());
    fireEvent.click(chip('Show my location'));
    fix(0.4, 0.4);
    expect(map().getCenter().lat).toBeCloseTo(LAT + 0.0004, 3);
    fix(900, 0);
    fireEvent.click(chip('Show my location'));
    expect(toast).toHaveBeenLastCalledWith(expect.stringMatching(/^You're .+ from Demo Fest, so the map stays there\.$/), 'info', 6000);
    expect(map().getCenter().lat).toBeCloseTo(LAT, 1);
  });

  // ---------- people
  it('tells what a friend shares in the bar, and only the last place of one who went silent', async () => {
    const soon = new Date(Date.now() + 20 * 60_000).toISOString();
    const maya = { ...MAYA, ...{ lat: LAT + 0.0031, lng: LNG + 0.0015 }, heading: 90, battery: 8, lowPower: true, accuracy: 12, expiresAt: soon };
    const { rerender } = await show(small({ peers: [maya] }));
    fireEvent.click(mark(/^Maya, /));
    expect(screen.getByText(/^Live · .*near Sub · Heading → · Battery 8% — regroup · Low power · .+ · ±/)).toBeInTheDocument();
    rerender(small({ peers: [{ ...maya, serverAt: new Date(Date.now() - 10 * 60_000).toISOString() }] }));
    expect(screen.getByText(/^Last seen 10 ?m.* · near Sub · ±/)).toBeInTheDocument();
  });

  it('opens a new call once by itself, but not your own, and never over a way that you walk', async () => {
    const mine = sosOf(peer('me', 'Me', 0, 0));
    const stop = () => screen.queryByRole('button', { name: 'Stop showing the way' });
    const { rerender } = await show(small({ activeSosList: [mine] }));
    expect(stop()).toBeNull();
    rerender(small({ activeSosList: [mine, { ...sosOf(MAYA), message: 'By the gate' }] }));
    expect(screen.getByTestId('map-announcer')).toHaveTextContent('Showing the way to Maya');
    expect(screen.getByText('By the gate')).toBeInTheDocument();
    rerender(small({ activeSosList: [mine, sosOf(MAYA), sosOf(FINN)] }));
    expect(screen.getByTestId('map-announcer')).toHaveTextContent('Showing the way to Maya');
    // Finn called while the way was open, so he opens when it ends. Then nobody is left.
    fireEvent.click(stop()!);
    expect(screen.getByTestId('map-announcer')).toHaveTextContent('Showing the way to Finn');
    fireEvent.click(stop()!);
    expect(stop()).toBeNull();
    // She moves, and then Finn is safe.
    rerender(small({ activeSosList: [mine, sosOf(peer('u1', 'Maya', 1.4, -2.5)), sosOf(FINN)] }));
    rerender(small({ activeSosList: [mine, sosOf(MAYA)] }));
    expect(stop()).toBeNull();
  });

  it('turns the open bar of a friend into their SOS, with the message, the directions and the camera', async () => {
    const { rerender } = await show(small());
    fireEvent.click(mark(/^Maya, /));
    expect(screen.queryByRole('link', { name: /^Get directions/ })).toBeNull();
    act(() => map().jumpTo({ center: { lng: LNG + 0.01, lat: LAT }, zoom: 13 }));
    rerender(small({ peers: [MAYA, FINN], activeSosList: [sosOf(FINN), { ...sosOf(MAYA), message: 'By the gate' }] }));
    expect(screen.getByTestId('map-announcer')).toHaveTextContent('Showing the way to Maya — SOS');
    expect(screen.getByText('By the gate')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Get directions/ })).toBeInTheDocument();
    expect(map().getCenter().lng).toBeCloseTo(MAYA.lng, 2);
    expect(map().getZoom()).toBeGreaterThanOrEqual(15);
    fireEvent.click(screen.getByRole('button', { name: 'Stop showing the way' }));
    expect(screen.getByTestId('map-announcer')).toHaveTextContent('Showing the way to Finn');
  });

  it('opens a call that came while a point was being placed, once that ends', async () => {
    const { rerender } = await show(small({ authoring: true }));
    rerender(small({ authoring: true, activeSosList: [sosOf(MAYA)] }));
    expect(screen.queryByRole('button', { name: 'Stop showing the way' })).toBeNull();
    rerender(small({ activeSosList: [sosOf(MAYA)] }));
    expect(screen.getByTestId('map-announcer')).toHaveTextContent('Showing the way to Maya');
  });

  it('goes on to the next person when two call from one spot, then closes', async () => {
    const said = () => screen.getByTestId('map-announcer').textContent;
    await show(small({ activeSosList: [sosOf(MAYA), sosOf({ ...FINN, lat: MAYA.lat, lng: MAYA.lng })] }));
    fireEvent.click(screen.getByRole('button', { name: 'Stop showing the way' }));
    const both = mark(/^SOS from .+ and .+/);
    const heard = [0, 1].map(() => {
      fireEvent.click(both);
      return said();
    });
    expect(heard.sort()).toEqual(['Showing the way to Finn — SOS', 'Showing the way to Maya — SOS']);
    fireEvent.click(both);
    expect(said()).toBe('');
  });

  // ---------- the rest of what the map says
  it('has one neutral mark for stages that share a spot, and its card names them', async () => {
    const same = [stage('main', 'Main Stage', 0, 0), stage('sub', 'Sub', 0, 0)];
    await show(small({ festival: { ...FESTIVAL, stages: same } }));
    expect(screen.queryByRole('button', { name: 'Main Stage' })).toBeNull();
    fireEvent.click(mark(/^2 stages, locations TBA/));
    expect(screen.getByRole('dialog', { name: 'Main Stage, Sub' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show the way' })).toBeNull();
    expect(screen.getByText(/2 stages · 1 amenity/)).toBeInTheDocument();
  });

  it('names itself for what it shows and counts it, with a hint in an empty editor', async () => {
    const old = { ...FINN, serverAt: new Date(Date.now() - 10 * 60_000).toISOString() };
    const { unmount } = await show(small({ peers: [MAYA, old] }));
    expect(screen.getByRole('region', { name: 'Crew map with meeting points and live locations' })).toBeInTheDocument();
    expect(screen.getByText('1 mapped meeting point · 2 stages · 1 amenity · 1 live crew member · 1 last seen')).toBeInTheDocument();
    unmount();
    const empty = { ...FESTIVAL, stages: [], mapConfig: null };
    const second = await show(small({ festival: empty, peers: [] }));
    expect(screen.getByText('1 mapped meeting point · no stages or amenities mapped yet')).toBeInTheDocument();
    second.unmount();
    await show(editor({ festival: empty }));
    expect(screen.getByRole('region', { name: 'Demo Fest map with stages and amenities' })).toBeInTheDocument();
    expect(screen.getByText('Tap Set location, then tap the map.')).toBeInTheDocument();
  });

  it('says without signal that the ground is not saved, and stays quiet when it is', async () => {
    savedMap.offer = { bytes: 1 };
    onTestFinished(() => void (savedMap.offer = null));
    const { unmount } = await show(small());
    expect(screen.queryByText(/^Base map not saved/)).toBeNull();
    act(() => useUIStore.setState({ offlineMode: true }));
    expect(screen.getByText(/^Base map not saved/)).toBeInTheDocument();
    unmount();
    savedMap.offer = null;
    await show(small());
    expect(screen.queryByText(/^Base map not saved/)).toBeNull();
  });

  it('skips the marks to the first control, and stops zooming out one step past a view that the organizer set', async () => {
    const { unmount } = await show(small());
    expect(map().setMinZoom).not.toHaveBeenCalled();
    fireEvent.click(chip('Skip map markers'));
    expect(chip('Show my location')).toHaveFocus();
    unmount();
    const bounds = [[LNG - 0.01, LAT - 0.01], [LNG + 0.01, LAT + 0.01]] as [[number, number], [number, number]];
    const bound = { ...FESTIVAL, mapConfig: { ...mapConfig, bounds } };
    const second = await show(small({ festival: bound }));
    expect(map().setMinZoom).toHaveBeenCalledExactlyOnceWith(map().getZoom() - 1);
    second.unmount();
    await show(editor({ festival: bound }));
    expect(map().setMinZoom).not.toHaveBeenCalled();
  });

  it('does not blame the connection when the browser cannot draw a map', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    load.mockResolvedValueOnce({
      ...fakeGl,
      Map: class {
        constructor() {
          throw Object.assign(new Error('WebGL2 is required'), { name: 'GPUInitializationError' });
        }
      },
    });
    render(small());
    expect(await screen.findByRole('alert')).toHaveTextContent('This browser can’t draw the map.');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });
});
