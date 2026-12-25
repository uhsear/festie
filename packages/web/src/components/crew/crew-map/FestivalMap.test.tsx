// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useLayoutEffect } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { GlEvent } from '@festie/shared/map/mapGl';
import { useAuthStore } from '@festie/shared/stores/authStore';
import { useFestivalStore } from '@festie/shared/stores/festivalStore';
import { useLiveLocationStore } from '@festie/shared/stores/liveLocationStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { FakeMap, fakeGl, SCREEN, stubBrowser } from '@festie/shared/test-fixtures/fakeGl';
import { makeFestivalSet } from '@festie/shared/test-fixtures/festivalSet';
import type { CrewMeetingPoint, FestivalMapConfig, PeerLocation, SosEntry, Stage } from '@festie/shared/types';
import FestivalMap, { type FestivalMapProps, type MapDockSlot, type MapFestivalWithStages, type MapGuide } from './FestivalMap';

const navigate = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
const load = vi.hoisted(() => vi.fn());
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate, Link: () => null }));
vi.mock('../../../lib/toastContext', () => ({ useToast: () => ({ toast }) }));
vi.mock('./mapLibrary', () => ({ loadMapLibre: load }));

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
const maps: FakeMap[] = [];
const map = () => maps.at(-1)!;
const watchPosition = vi.fn();

function Dock({ dock }: { dock: MapDockSlot }) {
  const { onHeight, model } = dock;
  const height = model.card ? cardPx : 160;
  useLayoutEffect(() => onHeight(height), [onHeight, height]);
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
  useLiveLocationStore.setState({ shareIntent: null });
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
    const size = { clientWidth: SCREEN.w, clientHeight: SCREEN.h };
    for (const [name, value] of Object.entries(size)) vi.spyOn(HTMLElement.prototype, name as keyof typeof size, 'get').mockReturnValue(value);
    vi.stubGlobal('innerWidth', SCREEN.w);
    vi.stubGlobal('innerHeight', SCREEN.h);
    cardPx = 460;
    await show(docked());
    fireEvent.click(mark(/^Main Stage/));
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
    fix(0, 0.5);
    expect(screen.getByRole('button', { name: 'Show my location' })).toBeInTheDocument();
    expect(map().getCenter().lng).toBeCloseTo(LNG + 0.0005, 3);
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
    rerender(docked({ activeSosList: calls, focusSosUserId: 'u1', sosArrival: 1 }));
    expect(slot.model.view).toEqual({ kind: 'friend', id: 'u1' });
    act(() => slot.onAct({ do: 'view', view: { kind: 'rest' } }));
    rerender(docked({ activeSosList: calls, focusSosUserId: 'u1', sosArrival: 1 }));
    expect(slot.model.view).toEqual({ kind: 'rest' });
    rerender(docked({ activeSosList: calls, focusSosUserId: 'u1', sosArrival: 2 }));
    expect(slot.model.view).toEqual({ kind: 'friend', id: 'u1' });
  });

  it('sends each act of the dock to its place', async () => {
    const night = makeFestivalSet({ id: 's1', stageId: 'main', artist: 'Volt', startTime: '21:00', endTime: '22:00', dayIndex: 0 });
    useFestivalStore.setState({ sets: [night] } as never);
    useLiveLocationStore.setState({ shareIntent: { crewId: 'c1', expiresAt: new Date(Date.now() + 60_000).toISOString(), paused: false, shareBattery: false, background: false } });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    await show(docked());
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
  });
});

describe('the map without a dock', () => {
  const editor = (props: Partial<FestivalMapProps> = {}) => <FestivalMap authoring festival={FESTIVAL} meetingPoints={[]} {...props} />;
  const small = (props: Partial<FestivalMapProps> = {}) => (
    <FestivalMap hasList festival={FESTIVAL} meetingPoints={[TOTEM]} peers={[MAYA]} {...props} />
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

  it('says so when a friend stops sharing while the bar shows the way', async () => {
    const { rerender } = await show(small());
    fireEvent.click(mark(/^Maya, /));
    expect(screen.getByRole('button', { name: 'Stop showing the way' })).toBeInTheDocument();
    rerender(small({ peers: [] }));
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('Maya'), 'info', 5000);
    expect(screen.queryByRole('button', { name: 'Stop showing the way' })).toBeNull();
  });

  it('keeps the points of a finished festival, and says how to fill an empty map', async () => {
    const past = { ...FESTIVAL, startDate: '2020-01-01', endDate: '2020-01-02' };
    const { unmount } = await show(small({ festival: past }));
    expect(mark(/Totem/)).toBeInTheDocument();
    unmount();
    render(small({ festival: null, meetingPoints: [], peers: [] }));
    expect(screen.getByText('Add a location to a meeting point to see it here.')).toBeInTheDocument();
  });
});
