// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { FIND_FRIEND_COPY, LIVE_SHARE_COPY } from '@festie/shared/constants';
import { CARD_COPY, CREW_COPY, LINE_COPY, MAP_NOTE } from '@festie/shared/constants/mapCopy';
import { DOCK_NOW, dockPeer, dockSos, mapDockInput } from '@festie/shared/test-fixtures/mapDockInput';
import { placeShareText } from '@festie/shared/utils';
import { buildMapDock, type DockAction, type MapDockInput, type MapView } from '@festie/shared/utils/mapDock';

const { nudgeCrewMember } = vi.hoisted(() => ({ nudgeCrewMember: vi.fn() }));
vi.mock('../../../../../shared/src/services/nudge', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../../shared/src/services/nudge')>()),
  nudgeCrewMember,
}));

import MapDock from './MapDock';

const onAct = vi.fn<(act: DockAction) => void>();
const onFocusMark = vi.fn<(id: string) => void>();
const onHeight = vi.fn<(px: number) => void>();
const PANEL = { width: 1280, height: 800, textScale: 1, sosInDock: false };
const SMALL = { width: 320, height: 568, textScale: 1, sosInDock: false };
const NO_FIX = { fix: null, location: 'idle' as const };
const OVER = { nowMs: DOCK_NOW + 9 * 86_400_000, peers: [] };

/** Like the page: it keeps the view and reports every tap. `open` is a tap on a mark of the map. */
let open: (view: MapView) => void;
let change: (more: Partial<MapDockInput>) => void;
function Owner({ start }: { start: Partial<MapDockInput> }) {
  const [input, setInput] = useState(() => mapDockInput(start));
  const setView = (view: MapView) => setInput((i) => ({ ...i, view }));
  open = (view) => act(() => setView(view));
  change = (more) => act(() => setInput((i) => ({ ...i, ...more })));
  return (
    <>
      <button type="button">A mark on the map</button>
      <MapDock
        model={buildMapDock(input)}
        crewId="c1"
        onAct={(done) => {
          onAct(done);
          if (done.do === 'view') setView(done.view);
        }}
        onFocusMark={onFocusMark}
        onHeight={onHeight}
      />
    </>
  );
}
const show = (start: Partial<MapDockInput> = {}) => {
  render(<Owner start={start} />);
  return screen.getByRole('region', { name: 'Find on the map' });
};
const names = (box: HTMLElement) => within(box).queryAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim());
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const title = (name: string) => screen.getByRole('heading', { name });

beforeEach(() => {
  vi.clearAllMocks();
  // A metric device, whatever machine runs this.
  const real = Intl.DateTimeFormat.prototype.resolvedOptions;
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
    return { ...real.call(this), locale: 'en-GB' };
  });
});
afterEach(() => vi.restoreAllMocks());

describe('at rest', () => {
  it('answers crew, water, restrooms, first aid and the way out, then the next set', () => {
    const dock = show();
    expect(names(dock).slice(0, 6)).toEqual([
      MAP_NOTE.openList, 'Crew, 4 live', expect.stringMatching(/^Water, \d+ min$/), expect.stringMatching(/^Restrooms, \d+ min$/),
      expect.stringMatching(/^First aid, \d+ min$/), expect.stringMatching(/^Way out, \d+ min$/),
    ]);
    expect(button(/Neon Pulse/)).toHaveTextContent(/^Next for you, in 22 min Neon Pulse Forest Stage/);
  });

  it('sends each tap to the owner', () => {
    show({ who: 'guest', peers: [], meetingPoints: [] });
    fireEvent.click(button(/^Crew/));
    expect(onAct).toHaveBeenLastCalledWith({ do: 'sign-in' });
    fireEvent.click(button(/^Water/));
    expect(onAct).toHaveBeenLastCalledWith({ do: 'view', view: { kind: 'near', key: 'water' } });
  });

  it('puts a friend in need above everything, with the words and not only the red bar', () => {
    show({ sos: [dockSos('maya', 'Maya Cruz')] });
    fireEvent.click(button(/SOS from your crew Maya Cruz/));
    expect(onAct).toHaveBeenLastCalledWith({ do: 'view', view: { kind: 'friend', id: 'maya' } });
    expect(title('Maya Cruz')).toHaveFocus();
  });

  it('gives only an SOS the red bar', () => {
    show({ sos: [dockSos('maya', 'Maya Cruz')] });
    const rail = () => document.querySelector<HTMLElement>('[data-dock-key="line"] > span')!.style.backgroundColor;
    expect(rail()).toBe('var(--color-accent-coral-strong)');
    change({ sos: [] });
    expect(button(/^Next for you/)).toBeInTheDocument();
    expect(rail()).toBe('rgb(0, 232, 208)');
  });

  it('is one slim line over the tiles on the smallest screen, with the reason beside a bare "Try again"', () => {
    const dock = show({ screen: SMALL, ...NO_FIX, location: 'unavailable', asked: true });
    expect(names(dock)[1]).toBe(`${LINE_COPY.tryAgain} ${LINE_COPY.noFix}`);
  });

  it('still leads somewhere when the festival is over', () => {
    const dock = show(OVER);
    fireEvent.click(within(dock).getByRole('button', { name: /Demo Fest 2026 is over/ }));
    expect(onAct).toHaveBeenLastCalledWith({ do: 'wrap' });
  });

  it('tells how high it is, with the gap under it', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(150);
    show();
    expect(onHeight).toHaveBeenLastCalledWith(160);
  });
});

describe('a card', () => {
  it('leads with the walk, then what plays, and ends in Guide me and Meet here', () => {
    const dock = show({ view: { kind: 'stage', id: 'forest' } });
    expect(within(dock).getByText(/^\d+ min$/)).toBeInTheDocument();
    expect(within(dock).getByText(/^walk, \d+ m NE$/)).toBeInTheDocument();
    expect(button(/^Now Low Tide until 10 PM$/)).toBeInTheDocument();
    expect(button(/^Next Neon Pulse Must/)).toBeInTheDocument();
    expect(button(/are here$/)).toBeInTheDocument();
    fireEvent.click(button(CARD_COPY.guide));
    expect(onAct).toHaveBeenLastCalledWith({ do: 'guide', target: expect.objectContaining({ label: 'Forest Stage' }) });
    fireEvent.click(button(CARD_COPY.meetHere));
    expect(onAct).toHaveBeenLastCalledWith({ do: 'meet-here', place: expect.objectContaining({ id: 'forest' }) });
  });

  it('has one filled button, and none in the crew view', () => {
    const dock = show({ view: { kind: 'stage', id: 'forest' } });
    const filled = () => within(dock).queryAllByRole('button').filter((b) => b.classList.contains('bg-accent-aqua')).map((b) => b.textContent);
    expect(filled()).toEqual([CARD_COPY.guide]);
    open({ kind: 'crew' });
    expect(filled()).toEqual([]);
  });

  it('asks for the location in place of Guide me while there is none', () => {
    show({ ...NO_FIX, view: { kind: 'near', key: 'water' } });
    expect(title('2 water spots on the map')).toBeInTheDocument();
    button(CARD_COPY.turnOn).focus();
    fireEvent.click(button(CARD_COPY.turnOn));
    expect(onAct).toHaveBeenLastCalledWith({ do: 'locate' });
    onAct.mockClear();
    change({ location: 'locating' });
    // Not `disabled`: a browser takes the focus from a disabled button.
    const finding = button(CARD_COPY.finding);
    expect(finding).toHaveAttribute('aria-disabled', 'true');
    expect(finding).toBeEnabled();
    expect(finding).toHaveFocus();
    fireEvent.click(finding);
    expect(onAct).not.toHaveBeenCalled();
    change({ fix: mapDockInput().fix, location: 'on' });
    expect(button(CARD_COPY.guide)).toHaveFocus();
    expect(button(CARD_COPY.guide)).not.toHaveAttribute('aria-disabled');
  });

  it('gives a guest no meeting point, and an archived festival no Guide me', () => {
    const dock = show({ who: 'guest', peers: [], meetingPoints: [], view: { kind: 'stage', id: 'forest' } });
    expect(screen.queryByRole('button', { name: /^Meet/ })).toBeNull();
    expect(button(CARD_COPY.guide)).toBeInTheDocument();
    change({ ...OVER, festival: { ...mapDockInput().festival, archivedAt: '2026-08-09T00:00:00Z' } });
    expect(names(dock)).toEqual([MAP_NOTE.openList, 'Share', 'Close']);
  });

  it('calls 911 with a link when no first aid is mapped', () => {
    const { festival } = mapDockInput();
    const { amenities } = festival.mapConfig!;
    const rest = { ...amenities!, features: amenities!.features.filter((f) => f.properties.amenityType !== 'medical') };
    show({ festival: { ...festival, mapConfig: { ...festival.mapConfig!, amenities: rest } }, view: { kind: 'near', key: 'medical' } });
    expect(screen.getByText(CARD_COPY.askStaff)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: CARD_COPY.call911 })).toHaveAttribute('href', 'tel:911');
  });

  it('puts "Meet the crew here" in the body at large text', () => {
    show({ view: { kind: 'stage', id: 'forest' }, screen: { width: 390, height: 844, textScale: 2, sosInDock: false } });
    expect(button(CARD_COPY.meetHereFull).closest('li')).not.toBeNull();
  });

  it('has one button in the last row on the smallest screen, and the other as a row', () => {
    show({ view: { kind: 'stage', id: 'forest' }, screen: SMALL });
    expect(button(CARD_COPY.guide).closest('li')).toBeNull();
    const offer = button(new RegExp(CARD_COPY.meetHereFull));
    expect(offer.closest('li')).not.toBeNull();
    fireEvent.click(offer);
    expect(onAct).toHaveBeenLastCalledWith({ do: 'meet-here', place: expect.objectContaining({ id: 'forest' }) });
  });

  it('copies the place when the browser cannot share, and says so', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    show({ view: { kind: 'stage', id: 'forest' } });
    const place = buildMapDock(mapDockInput({ view: { kind: 'stage', id: 'forest' } })).card!.share!;
    await act(async () => {
      fireEvent.click(button('Share'));
    });
    expect(writeText).toHaveBeenCalledWith(placeShareText(place));
    expect(screen.getByText('Copied')).toHaveAttribute('role', 'status');
  });

  it('sends "Looking for you" from its own row, once, and shows the answer in the row', async () => {
    nudgeCrewMember.mockResolvedValue({ nudged: true });
    show({ view: { kind: 'friend', id: 'maya' } });
    const nudge = button(new RegExp(`^${FIND_FRIEND_COPY.nudge}`));
    expect(nudge).toHaveTextContent(FIND_FRIEND_COPY.nudgeHint('Maya Cruz'));
    nudge.focus();
    fireEvent.click(nudge);
    fireEvent.click(nudge);
    expect(nudge).toHaveAttribute('aria-disabled', 'true');
    await waitFor(() => expect(nudge).toHaveTextContent(FIND_FRIEND_COPY.nudgeSent('Maya Cruz')));
    expect(nudge).toHaveAttribute('aria-disabled', 'true');
    // Not `disabled`: a browser takes the focus from a disabled button.
    expect(nudge).toBeEnabled();
    expect(nudge).toHaveFocus();
    fireEvent.click(nudge);
    expect(nudgeCrewMember.mock.calls).toEqual([['c1', 'maya']]);
    expect(screen.getAllByRole('status').map((s) => s.textContent)).toContain(FIND_FRIEND_COPY.nudgeSent('Maya Cruz'));
    expect(onAct).not.toHaveBeenCalled();
  });
});

describe('the crew view', () => {
  const share = { expiresAt: new Date(DOCK_NOW + 40 * 60_000).toISOString(), paused: false };

  it('starts with the calls for help, then the offer to add a meeting point, then the friends', () => {
    const dock = show({ view: { kind: 'crew' }, sos: [dockSos('maya', 'Maya Cruz')] });
    const rows = within(dock).getAllByRole('listitem').map((li) => li.textContent);
    expect(rows[0]).toMatch(/Maya Cruz needs help/);
    expect(rows[1]).toMatch(CREW_COPY.newSpotFull);
    expect(rows[2]).toMatch(/Seen|live now|by The Neon Garden/);
    fireEvent.click(button(CREW_COPY.newSpotFull));
    expect(onAct).toHaveBeenLastCalledWith({ do: 'view', view: { kind: 'placing' } });
  });

  it('shows your own share with a Stop that names what it stops', () => {
    show({ view: { kind: 'crew' }, share });
    expect(screen.getByText('40 min left')).toBeInTheDocument();
    fireEvent.click(button(LIVE_SHARE_COPY.stopA11y));
    expect(onAct).toHaveBeenLastCalledWith({ do: 'stop-sharing' });
  });

  it('draws a dashed face for an old position only', () => {
    show({ view: { kind: 'crew' } });
    const dashed = (name: RegExp) => button(name).querySelector('.border-dashed');
    expect(dashed(/Finn Moss/)).toHaveTextContent('FM');
    expect(dashed(/Maya Cruz/)).toBeNull();
  });
});

describe('the list', () => {
  it('holds every stage, friend, meeting point and place', () => {
    const dock = show({ view: { kind: 'list' } });
    expect(within(dock).getAllByRole('heading').map((h) => h.textContent)).toEqual(['Stages', 'Friends', 'Meeting points', 'Places']);
    for (const row of buildMapDock(mapDockInput()).sections.flatMap((s) => s.rows)) {
      expect(within(dock).getAllByText(row.title).length).toBeGreaterThan(0);
    }
  });

  it('stands open in the wide panel, without a handle and without tiles that only open it', () => {
    const dock = show({ screen: PANEL });
    expect(within(dock).getByRole('heading', { name: 'Stages' })).toBeInTheDocument();
    expect(names(dock)[0]).toBe('Crew, 4 live');
    change({ picks: {} });
    expect(screen.queryByText('5 stages')).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onAct).not.toHaveBeenCalled();
  });

  it('opens and closes with the handle, by a tap, a swipe and the keyboard', () => {
    show();
    const handle = () => button(new RegExp(`${MAP_NOTE.openList}|${MAP_NOTE.showLess}`));
    const swipe = (from: number, to: number) => {
      fireEvent.pointerDown(handle(), { clientY: from, pointerId: 1 });
      fireEvent.pointerUp(handle(), { clientY: to, pointerId: 1 });
      // A mouse also sends a click after the swipe. It must not undo it.
      fireEvent.click(handle(), { detail: 1 });
    };
    swipe(500, 420);
    expect(handle()).toHaveAccessibleName(MAP_NOTE.showLess);
    swipe(200, 300);
    expect(handle()).toHaveAccessibleName(MAP_NOTE.openList);
    fireEvent.click(handle());
    expect(handle()).toHaveAccessibleName(MAP_NOTE.showLess);
  });
});

describe('focus', () => {
  it('goes to the title of a card and back to the tile that opened it', () => {
    show();
    button(/^Water/).focus();
    fireEvent.click(button(/^Water/));
    expect(title('Water by Forest Stage')).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(button(/^Water/)).toHaveFocus();
    expect(onFocusMark).not.toHaveBeenCalled();
  });

  it('goes back to the mark that opened the card', () => {
    show();
    open({ kind: 'stage', id: 'main' });
    expect(title('Main Stage')).toHaveFocus();
    fireEvent.click(button('Close'));
    expect(onFocusMark).toHaveBeenCalledWith('stage:main');
  });

  it('goes back to the mark, not to a line that was pressed before and opened nothing', () => {
    show({ picks: {}, meetingPoints: [], mapSaved: false, save: { bytes: 38e6 } });
    fireEvent.click(button(new RegExp(LINE_COPY.saveTitle)));
    expect(onAct).toHaveBeenLastCalledWith({ do: 'save-map' });
    open({ kind: 'stage', id: 'main' });
    fireEvent.click(button('Close'));
    expect(onFocusMark).toHaveBeenCalledWith('stage:main');
  });

  it('goes to the title when the button that has it goes away', () => {
    const share = { expiresAt: new Date(DOCK_NOW + 40 * 60_000).toISOString(), paused: false };
    show({ view: { kind: 'crew' }, share });
    const stop = button(LIVE_SHARE_COPY.stopA11y);
    stop.focus();
    fireEvent.click(stop);
    change({ share: null });
    expect(stop).not.toBeInTheDocument();
    expect(title(CREW_COPY.title)).toHaveFocus();
  });

  it('stays in the list when the friend that has it stops sharing', () => {
    const dock = show({ view: { kind: 'list' } });
    const row = button(/Maya Cruz/);
    row.focus();
    change({ peers: [dockPeer('jo', 'Jo Park', 195, 155)] });
    expect(row).not.toBeInTheDocument();
    expect(dock).toContainElement(document.activeElement as HTMLElement);
  });

  it('is not taken from the page when a button of the dock goes away', () => {
    const share = { expiresAt: new Date(DOCK_NOW + 40 * 60_000).toISOString(), paused: false };
    show({ view: { kind: 'crew' }, share });
    const mark = button('A mark on the map');
    button(LIVE_SHARE_COPY.stopA11y).focus();
    mark.focus();
    change({ share: null });
    expect(mark).toHaveFocus();
    // Nor from the bare page, after a tap beside every control.
    change({ share });
    button(LIVE_SHARE_COPY.stopA11y).focus();
    act(() => button(LIVE_SHARE_COPY.stopA11y).blur());
    change({ share: null });
    expect(document.body).toHaveFocus();
  });

  it('stays where it is while live data comes in', () => {
    show({ view: { kind: 'near', key: 'water' } });
    const guide = button(CARD_COPY.guide);
    guide.focus();
    // The person walked, so another water spot is the closest one.
    const { fix } = mapDockInput();
    change({ fix: { ...fix!, latitude: fix!.latitude - 0.002 } });
    expect(button(CARD_COPY.guide)).toHaveFocus();
  });

  it('is not lost when the open friend stops sharing', () => {
    show();
    open({ kind: 'crew', ids: ['maya'] });
    expect(title('1 friend by Forest Stage')).toHaveFocus();
    button('Close').focus();
    change({ peers: [dockPeer('jo', 'Jo Park', 195, 155)], view: { kind: 'rest' } });
    expect(document.body).not.toHaveFocus();
  });

  it('leaves the map alone when a card closes while the map has it', () => {
    show({ view: { kind: 'stage', id: 'main' } });
    const mark = button('A mark on the map');
    mark.focus();
    open({ kind: 'rest' });
    expect(mark).toHaveFocus();
    expect(onFocusMark).not.toHaveBeenCalled();
  });

  it('keeps the card when Escape belongs to a dialog on top', () => {
    show({ view: { kind: 'stage', id: 'main' } });
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.append(dialog);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    // It has just opened, and the key still arrives at the page.
    dialog.dataset.state = 'open';
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onAct).not.toHaveBeenCalled();
    dialog.remove();
  });
});
