import type { Map as GlMap } from 'maplibre-gl';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useFestivalModeStore } from '@festie/shared/stores/festivalModeStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { colors, colorsDaylight } from '@festie/shared/tokens';
import type { GuidePlace } from '@festie/shared/utils/guideTargets';
import '@/test-a11y';
import GuideLine, { type GuideFix, type GuideLineProps } from './GuideLine';

const nudgeCrewMember = vi.hoisted(() => vi.fn());
vi.mock('@festie/shared/services/nudge', async (original) => ({ ...(await original<object>()), nudgeCrewMember }));

const T0 = Date.parse('2027-05-08T01:35:00Z'); // 21:35 in Orlando
const HOME = { latitude: 28.5383, longitude: -81.4 };
/** Metres north and east of HOME. */
const off = (n: number, e: number) => ({
  latitude: HOME.latitude + n / 111_195,
  longitude: HOME.longitude + e / (111_195 * Math.cos((HOME.latitude * Math.PI) / 180)),
});

const cactus = (over: Partial<GuidePlace> = {}): GuidePlace => ({ key: 'mp:1', kind: 'meeting-point', name: 'The big cactus', coord: off(470, 0), ...over });
const mesa = (over: Partial<GuidePlace> = {}): GuidePlace =>
  cactus({ key: 'stage:1', kind: 'stage', name: 'Mesa', set: { artist: 'Kestrel', startMs: T0 + 15 * 60_000, endMs: T0 + 80 * 60_000 }, ...over });
const maya = (over: Partial<GuidePlace> = {}): GuidePlace =>
  cactus({ key: 'peer:u1', kind: 'peer', name: 'Maya', ageMs: 4_000, driftMs: 4_000, accuracyM: 8, ...over });
const theo = (over: Partial<GuidePlace> = {}): GuidePlace => cactus({ key: 'sos:u2', kind: 'sos', name: 'Theo', ageMs: 60_000, driftMs: 0, accuracyM: 10, ...over });
const fixAt = (coord = HOME, accuracyM: number | null = 6, t = Date.now()): GuideFix => ({ coord, accuracyM, t });

/** What the browser answers when the guide asks for a position. Null: it stays silent. */
let answer: { coord: { latitude: number; longitude: number }; accuracyM: number; t?: number } | null;
const getCurrentPosition = vi.fn((ok: PositionCallback) => {
  if (answer) ok({ coords: { ...answer.coord, accuracy: answer.accuracyM }, timestamp: answer.t ?? Date.now() } as GeolocationPosition);
});

function show(over: Partial<GuideLineProps> = {}) {
  let props: GuideLineProps = {
    place: cactus(), atMs: T0, fix: fixAt(), geoState: 'on', dayEndMs: T0 + 6 * 3_600_000, timeZone: 'America/New_York', crewId: 'c1',
    onLocate: vi.fn(), onChangePlace: vi.fn(), onEnd: vi.fn(), ...over,
  };
  const view = render(<GuideLine {...props} />);
  return {
    ...view,
    props,
    set: (next: Partial<GuideLineProps>) => {
      props = { ...props, ...next };
      view.rerender(<GuideLine {...props} />);
    },
  };
}
/** One render for each second, as in a browser. */
const wait = (ms: number) => {
  for (let t = 0; t < ms; t += 1_000) act(() => vi.advanceTimersByTime(1_000));
};
const title = () => screen.getByRole('heading').textContent;
const text = () => document.querySelector('section')!.textContent;
const said = () => [...document.querySelectorAll('[role="status"].sr-only')].map((e) => e.textContent).join('');
const buttons = () => [...screen.queryAllByRole('button'), ...screen.queryAllByRole('link')].map((b) => b.textContent);
/** Two positions at least two seconds apart: that is an arrival. */
const arrive = () => {
  answer = { coord: HOME, accuracyM: 6 };
  wait(6_000);
};

let locale: string;

beforeEach(() => {
  locale = 'en-US'; // whatever machine runs this
  const real = Intl.DateTimeFormat.prototype.resolvedOptions;
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
    return { ...real.call(this), locale };
  });
  vi.useFakeTimers({ now: T0 }); // after the locale: the fake Intl copies its methods
  answer = null;
  getCurrentPosition.mockClear();
  nudgeCrewMember.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
  useUIStore.setState({ theme: 'stage' });
  useFestivalModeStore.setState({ lowPowerMode: false });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('GuideLine, on the way', () => {
  it('says which way, how far and how long, without a word about a compass or an arrow', () => {
    show();
    expect(title()).toBe('North of you');
    expect(text()).toContain('1,550 ft');
    expect(text()).toContain('The big cactus');
    expect(text()).toContain('7 min walk, straight line');
    expect(text()).not.toMatch(/about|compass|arrow|figure 8|phone flat/i);
    expect(buttons()).toEqual(['Change place', 'End']);
  });

  it('uses metres outside the United States', () => {
    locale = 'en-GB';
    show();
    expect(text()).toContain('470 m');
  });

  it('gives the arrival time for the set on a stage, and warns when it is tight', () => {
    const { set } = show({ place: mesa() });
    expect(text()).toContain('There by about 9:44 PM. Kestrel starts 9:50 PM');
    expect(document.querySelector('.text-accent-amber')).toBeNull();
    set({ place: mesa({ coord: off(750, 0) }) });
    expect(text()).toContain('Tight: there by about 9:48 PM');
    expect(document.querySelector('.text-accent-amber')).not.toBeNull();
  });

  it('warns when you are late for the set', () => {
    show({ place: mesa({ coord: off(1_400, 0) }) });
    expect(text()).toContain('min late. Kestrel starts 9:50 PM');
    expect(document.querySelector('.text-accent-amber')).not.toBeNull();
  });

  it('marks an SOS with a sign, not with the colour alone', () => {
    const { set } = show({ place: theo() });
    const sign = document.querySelector('svg.text-accent-coral');
    expect(sign?.parentElement).toHaveTextContent('Theo');
    expect(document.querySelector('.bg-accent-coral')).not.toBeNull();
    set({ place: maya() });
    expect(document.querySelector('.text-accent-coral, .bg-accent-coral')).toBeNull();
  });

  it('holds the distance still while it changes by less than 3 m', () => {
    const { set } = show({ place: cactus({ coord: off(101, 0) }) });
    expect(text()).toContain('330 ft');
    set({ fix: fixAt(off(2, 0), 6, T0 + 1) }); // 99 m is 320 ft
    expect(text()).toContain('330 ft');
    set({ fix: fixAt(off(4, 0), 6, T0 + 2) });
    expect(text()).toContain('320 ft');
  });

  it('leads to the nearest edge of an area', () => {
    const c = off(200, 0);
    const rings = [[[-50, -50], [-50, 50], [50, 50], [50, -50]].map(([n, e]) => { const p = off(200 + n!, e!); return [p.longitude, p.latitude] as [number, number]; })];
    show({ place: cactus({ key: 'zone:1', kind: 'zone', name: 'Vendors', coord: c, rings }) });
    expect(text()).toContain('490 ft');
    expect(text()).toContain('straight line to the edge');
  });

  it('keeps counting the age of a friend between two updates, and says when they may have moved', () => {
    show({ place: maya({ coord: off(150, 0) }) });
    answer = { coord: HOME, accuracyM: 6 };
    expect(text()).toContain('Was here 4 s ago');
    wait(56_000);
    expect(text()).toContain('Was here 1 min ago');
    expect(text()).toContain('Maya may have moved since then');
    expect(text()).toContain('about ');
  });

  it('does not age the spot of an SOS as if the person walked on', () => {
    show({ place: theo({ coord: off(150, 0) }) });
    answer = { coord: HOME, accuracyM: 6 };
    wait(120_000);
    expect(text()).toContain('Sent the SOS from here 3 min ago');
    expect(text()).not.toMatch(/about|moved/);
  });

  it('ages the live position of a caller like that of a friend, and never says that the SOS came from there', () => {
    const { set } = show({ place: theo({ coord: off(150, 0), ageMs: 4_000, driftMs: 4_000, live: true }) });
    answer = { coord: HOME, accuracyM: 6 };
    expect(text()).toContain('Was here 4 s ago');
    wait(56_000);
    expect(text()).toContain('Was here 1 min ago');
    expect(text()).toContain('Theo may have moved since then');
    expect(document.querySelector('svg.text-accent-coral')).not.toBeNull();
    set({ place: theo({ coord: HOME, ageMs: 4_000, driftMs: 4_000, live: true }), atMs: Date.now(), fix: fixAt() });
    arrive();
    expect(text()).toContain('Look for them');
    expect(text()).toContain('Theo was here');
    expect(text()).not.toContain('SOS from here');
  });

  it('warns about a person inside a no-go area on the way and at the spot, and still leads there', () => {
    const { set } = show({ place: theo({ coord: off(150, 0), noGo: true }) });
    expect(title()).toBe('North of you');
    expect(screen.getAllByText('Inside a no-go area')).toHaveLength(1);
    wait(2_000);
    expect(said()).toContain('Inside a no-go area');
    set({ place: theo({ coord: HOME, noGo: true }), fix: fixAt() });
    arrive();
    expect(title()).toBe('Look for them');
    expect(screen.getByText('Inside a no-go area')).toBeInTheDocument();
    set({ place: theo({ coord: HOME }) });
    expect(screen.queryByText('Inside a no-go area')).toBeNull();
  });

  it('says so when the own position, or the position of the other person, is rough', () => {
    const { set } = show({ place: cactus({ coord: off(150, 0) }), fix: fixAt(HOME, 70) });
    expect(text()).toContain('about 490 ft');
    expect(text()).toContain('GPS is off by about 230 ft here');
    set({ place: theo({ coord: off(260, 0), accuracyM: 2_000 }), fix: fixAt(HOME, 6, T0 + 1) });
    expect(text()).toContain('Theo’s position is rough, off by about 1.2 mi');
    set({ place: theo({ key: 'sos:u3', coord: off(260, 0), accuracyM: null }) });
    expect(text()).toContain('about 850 ft');
    expect(text()).toContain('Theo’s position is rough');
  });

  it('says that the GPS is lost, and takes the arrival time away', () => {
    show({ place: mesa() });
    wait(30_000);
    expect(title()).toBe('North of you');
    expect(text()).toContain('about 1,550 ft');
    expect(text()).toContain('No GPS for 30 s. This is from your last spot');
    expect(text()).not.toContain('There by');
  });

  it('mentions the app only on a phone', () => {
    const agent = vi.spyOn(navigator, 'userAgent', 'get');
    agent.mockReturnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
    const { unmount } = show();
    expect(text()).not.toContain('The Festie app has the arrow');
    unmount();
    agent.mockReturnValue('Mozilla/5.0 (Linux; Android 15; Pixel 9)');
    show();
    expect(text()).toContain('The Festie app has the arrow');
  });
});

describe('GuideLine, the position', () => {
  it('asks a silent browser for a new position, and stays sure when it answers', () => {
    show();
    answer = { coord: HOME, accuracyM: 6 };
    wait(120_000);
    expect(getCurrentPosition.mock.calls.length).toBeGreaterThanOrEqual(10);
    expect(getCurrentPosition.mock.calls.length).toBeLessThanOrEqual(15);
    expect(text()).not.toMatch(/No GPS|about/);
  });

  it('does not take an old position for a new one', () => {
    show();
    answer = { coord: HOME, accuracyM: 6, t: T0 };
    wait(30_000);
    expect(text()).toContain('No GPS for 30 s');
  });

  describe('after the clock of the device was set back an hour', () => {
    const setBack = () => vi.setSystemTime(Date.now() - 3_600_000);
    it('follows the new positions, and arrives', () => {
      const { set } = show();
      wait(2_000);
      setBack();
      set({ fix: fixAt(off(100, 0)) });
      expect(text()).toContain('1,200 ft');
      wait(20_000);
      set({ fix: fixAt(off(470, 0)) });
      wait(3_000);
      set({ fix: fixAt(off(469, 0)) });
      expect(title()).toBe('You’re here');
    });
    it('asks a silent browser again, takes its answer, and asks no more than before', () => {
      show();
      wait(10_000);
      expect(getCurrentPosition).toHaveBeenCalledTimes(1);
      setBack();
      getCurrentPosition.mockClear();
      answer = { coord: off(100, 0), accuracyM: 6 };
      wait(30_000);
      expect(text()).toContain('1,200 ft');
      expect(getCurrentPosition.mock.calls.length).toBeLessThanOrEqual(4);
    });
    it('says that the GPS is lost, and makes no arrival out of one position', () => {
      show({ fix: fixAt(off(465, 0)) });
      setBack();
      wait(9_000);
      expect(title()).not.toBe('You’re here');
      wait(20_000);
      expect(text()).toContain('No GPS for');
    });
    it('says after 20 seconds that there are only wide positions', () => {
      show({ fix: fixAt(HOME, 900) });
      setBack();
      wait(22_000);
      expect(title()).toMatch(/Precise location is off|Only a rough position/);
    });
  });

  it('asks only every 8 seconds when nothing answers, and with less power in low power mode', () => {
    useFestivalModeStore.setState({ lowPowerMode: true });
    show();
    wait(60_000);
    expect(getCurrentPosition.mock.calls.length).toBeLessThanOrEqual(7);
    expect(getCurrentPosition).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ enableHighAccuracy: false, maximumAge: 0 }));
  });

  it('never asks before the location is on, so no question of the browser comes without a tap', () => {
    const { set } = show({ fix: null, geoState: 'idle' });
    wait(30_000);
    set({ geoState: 'denied', fix: fixAt() });
    wait(30_000);
    set({ geoState: 'on', lost: 'ended' });
    wait(30_000);
    expect(getCurrentPosition).not.toHaveBeenCalled();
  });

  it('ignores a jump that nobody can walk', () => {
    const { set } = show();
    wait(1_000);
    set({ fix: fixAt(off(-900, 0)) });
    expect(text()).toContain('1,550 ft');
  });

  it.each([
    ['idle', 'Location is off', 'Turn on location to show the way to The big cactus', ['Turn on location', 'End']],
    ['locating', 'Finding you', 'Works without signal. The big cactus is ready.', ['Change place', 'End']],
    ['denied', 'Location permission needed', 'Turn it on for Festie in your device or browser settings', ['Try again', 'End']],
    ['unavailable', 'No GPS here', 'Move into the open', ['Try again', 'End']],
  ] as const)('without a position and with location "%s"', (geoState, head, body, rows) => {
    const { props } = show({ fix: null, geoState });
    expect(title()).toBe(head);
    expect(text()).toContain(body);
    expect(buttons()).toEqual(rows);
    if (rows[0] === 'Change place') return;
    screen.getByRole('button', { name: rows[0] }).focus(); // as a real click does
    fireEvent.click(screen.getByRole('button', { name: rows[0] }));
    expect(props.onLocate).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('heading')).toHaveFocus();
  });

  it('stops guiding when the permission goes away on the way', () => {
    const { set } = show();
    set({ geoState: 'denied' });
    expect(title()).toBe('Location permission needed');
    expect(text()).not.toContain('ft');
  });

  it('asks for the permission also when an old position is far away', () => {
    show({ place: cactus({ coord: off(9_000, 0) }), geoState: 'denied' });
    expect(title()).toBe('Location permission needed');
    expect(buttons()).toEqual(['Try again', 'End']);
  });

  it('asks nobody to turn on a setting that a computer does not have', () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
    show({ fix: fixAt(HOME, 900) });
    wait(21_000);
    expect(title()).toBe('Only a rough position');
    expect(text()).toContain('This device knows only your rough area. A phone does better.');
    expect(text()).not.toMatch(/turn on|precise/i);
    expect(buttons()).toEqual(['Try again', 'End']);
  });

  it('says after 20 seconds that the device gives only a rough area', () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Linux; Android 15; Pixel 9)');
    const { set } = show({ fix: fixAt(HOME, 900) });
    expect(title()).toBe('Finding you');
    wait(19_000);
    set({ fix: fixAt(HOME, 900) });
    expect(title()).toBe('Finding you');
    wait(2_000);
    expect(title()).toBe('Precise location is off');
    expect(buttons()).toEqual(['Try again', 'End']);
    set({ fix: fixAt(HOME, 8) });
    expect(title()).toBe('North of you');
  });

  it('gives directions when you are far away, also from a rough position', () => {
    show({ place: cactus({ coord: off(96_560, 0) }), fix: fixAt(HOME, 5_000) });
    expect(title()).toBe('You’re 60 mi away');
    expect(text()).not.toContain('arrow');
    const link = screen.getByRole('link', { name: 'Get directions (opens in a new tab)' });
    expect(link).toHaveAttribute('href', expect.stringMatching(/^https:\/\/maps\.google\.com\/\?q=29\.40\d{4},-81\.400000$/));
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    // At 200% text on 320 px the sign shrinks with the usual sides.
    expect(link).toHaveClass('px-[min(1.125rem,18px)]');
    expect(link).not.toHaveClass('px-4.5');
  });

  it('does not change between far away and the way with each fix at the border', () => {
    const { set } = show({ place: cactus({ coord: off(3_000, 0) }), fix: fixAt(off(-6, 0)) });
    expect(title()).toBe('You’re 1.9 mi away');
    set({ fix: fixAt(off(6, 0), 6, T0 + 1) });
    expect(title()).toBe('You’re 1.9 mi away');
    wait(60_000);
    set({ fix: fixAt(off(250, 0)) });
    expect(title()).toBe('North of you');
    wait(60_000);
    set({ fix: fixAt(off(6, 0)) });
    expect(title()).toBe('North of you');
  });
});

describe('GuideLine, at the place', () => {
  it('plants the flag after two seconds inside, and leaves it when you walk away', () => {
    const { props, set } = show({ place: cactus({ coord: off(3, 0) }) });
    expect(screen.queryByTestId('planted-flag')).toBeNull();
    arrive();
    expect(title()).toBe('You’re here');
    expect(screen.getByTestId('planted-flag')).toBeInTheDocument();
    expect(buttons()).toEqual(['Done', 'Change place']);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(props.onEnd).toHaveBeenCalledTimes(1);

    answer = null;
    wait(9_000);
    set({ fix: fixAt(off(-60, 0)) });
    expect(title()).toBe('You’re here');
    wait(5_000);
    set({ fix: fixAt(off(-60, 0)) });
    expect(title()).toBe('North of you');
  });

  it('tells which set starts at the stage', () => {
    show({ place: mesa({ coord: off(3, 0) }) });
    arrive();
    expect(text()).toContain('You’re hereMesaKestrel starts 9:50 PM');
  });

  it('knows an area from the inside', () => {
    const rings = [[off(-40, -40), off(-40, 40), off(40, 40), off(40, -40)].map((p) => [p.longitude, p.latitude] as [number, number])];
    show({ place: cactus({ key: 'zone:1', kind: 'zone', name: 'Vendors', coord: HOME, rings }) });
    arrive();
    expect(title()).toBe('You’re in Vendors');
    expect(text()).toContain('Walk out and the line comes back.');
    expect(screen.getByTestId('planted-flag')).toBeInTheDocument();
  });

  it('shows no flag for a friend, and tells them you are looking', async () => {
    show({ place: maya({ coord: off(3, 0) }) });
    arrive();
    expect(title()).toBe('Look up');
    expect(screen.queryByTestId('planted-flag')).toBeNull();
    expect(buttons()).toEqual(['Looking for you', 'Done']);
    expect(text()).toContain('It never shares where you are.');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Tell Maya you are looking for them' }));
    });
    expect(nudgeCrewMember).toHaveBeenCalledWith('c1', 'u1');
    expect(text()).toContain('Sent. Maya gets a push');
  });

  it('shows no flag for an SOS, and offers the emergency number', () => {
    show({ place: theo({ coord: off(3, 0) }) });
    arrive();
    expect(title()).toBe('Look for them');
    expect(screen.queryByTestId('planted-flag')).toBeNull();
    expect(screen.getByRole('link', { name: 'Call 911' })).toHaveAttribute('href', 'tel:911');
    expect(buttons()).toEqual(['Done', 'Call 911']);
  });

  it('starts again when the SOS gets a position somewhere else', () => {
    const { set } = show({ place: theo({ coord: off(3, 0) }) });
    arrive();
    expect(title()).toBe('Look for them');
    set({ place: theo({ coord: off(240, 0) }) });
    expect(title()).toBe('North of you');
    expect(text()).toContain('790 ft');
  });

  it('says that you are close when the GPS cannot tell more', () => {
    show({ place: cactus({ coord: off(20, 0) }), fix: fixAt(HOME, 30) });
    expect(title()).toBe('You’re close');
    expect(text()).toContain('somewhere in this circle, within 100 ft. Look around.');
    expect(text()).not.toContain('GPS');
    expect(buttons()).toEqual(['Change place', 'End']);
  });

  it('never makes an arrival out of one position and time', () => {
    show({ place: cactus({ coord: off(3, 0) }) });
    wait(5_000);
    expect(getCurrentPosition).toHaveBeenCalled(); // it asked, and the browser stayed silent
    expect(title()).toBe('North of you');
    expect(screen.queryByTestId('planted-flag')).toBeNull();
  });

  it('lets go of a friend who walks away while the own browser is silent', () => {
    const { set } = show({ place: maya({ coord: off(3, 0) }) });
    arrive();
    expect(title()).toBe('Look up');
    answer = null;
    set({ place: maya({ coord: off(400, 0) }), atMs: Date.now() });
    wait(5_000);
    expect(title()).toBe('North of you');
    expect(text()).toContain('1,300 ft');
  });

  it('ends the circle when the friend walks away while the own browser is silent', () => {
    const { set } = show({ place: maya({ coord: off(20, 0) }), fix: fixAt(HOME, 30) });
    expect(title()).toBe('You’re close');
    wait(1_000);
    set({ place: maya({ coord: off(600, 0) }), atMs: Date.now() });
    expect(title()).toBe('North of you');
    expect(text()).toContain('1,950 ft');
  });

  it('stays with a friend, and with an SOS, who moves a few steps', () => {
    const { set, unmount } = show({ place: maya({ coord: off(3, 0) }) });
    arrive();
    set({ place: maya({ coord: off(20, 0) }) });
    expect(title()).toBe('Look up');
    unmount();
    const sos = show({ place: theo({ coord: off(3, 0) }), fix: fixAt() });
    arrive();
    sos.set({ place: theo({ coord: off(8, 0) }) });
    expect(title()).toBe('Look for them');
  });

  it('says in the circle that the GPS is lost, and ends the circle when it is too wide to mean "close"', () => {
    show({ place: cactus({ coord: off(20, 0) }), fix: fixAt(HOME, 30) });
    wait(30_000);
    expect(title()).toBe('You’re close');
    expect(text()).toContain('No GPS for 30 s. This is from your last spot');
    expect(said()).toMatch(/Look around\. No GPS for \d+ s\. This is from your last spot\.$/);
    wait(90_000);
    expect(title()).toBe('North of you');
    expect(text()).toContain('No GPS for 2 min');
    expect(text()).not.toMatch(/close|circle/);
  });

  it.each([
    ['the permission is off', { geoState: 'denied' as const }, { geoState: 'on' as const }],
    ['it has no position', { lost: 'no-position' as const }, { lost: null }],
  ])('sees that an SOS moved while %s', (_, away, back) => {
    const { set } = show({ place: theo({ coord: off(3, 0) }) });
    arrive();
    set({ place: theo({ coord: off(400, 0) }), ...away });
    wait(2_000);
    set(back);
    expect(title()).toBe('North of you');
    expect(buttons()).not.toContain('Call 911');
  });
});

it('shows the SOS of the person and its message as soon as they send one, on the way and at their side', () => {
  const guide = show({ place: maya() });
  expect(text()).not.toContain('SOS');
  const sos = { crewId: 'c1', userId: 'u1', username: 'Maya', message: 'Lost my group', raisedAt: new Date(T0 - 125_000).toISOString() };
  guide.set({ place: maya({ key: 'sos:u1', kind: 'sos' }), sos });
  expect(text()).toContain('Sent an SOS 2 min ago');
  expect(text()).toContain('Lost my group');
  guide.set({ place: maya({ key: 'sos:u1', kind: 'sos', coord: HOME }) });
  arrive();
  expect(text()).toContain('Lost my group');
  expect(buttons()).toContain('Call 911');
});

describe('GuideLine, the target goes away', () => {
  it.each([
    ['ended', cactus(), 'The big cactus is gone from the map', ['Change place', 'End']],
    ['no-position', cactus(), 'No spot on the map', ['Change place', 'End']],
    ['ended', maya(), 'Maya stopped sharing', ['Looking for you', 'Change place', 'End']],
    ['no-position', maya(), 'Lost contact with Maya', ['Looking for you', 'Change place', 'End']],
    ['ended', theo(), 'SOS ended', ['Change place', 'End']],
    ['no-position', theo(), 'No position for Theo now', ['Change place', 'End']],
  ] as const)('%s: %#', (lost, place, head, rows) => {
    const { set, props } = show({ place });
    set({ lost });
    expect(title()).toBe(head);
    expect(buttons()).toEqual(rows);
    fireEvent.click(screen.getByRole('button', { name: 'Change place' }));
    expect(props.onChangePlace).toHaveBeenCalledTimes(1);
  });

  it('breaks a long name in the title and in the line under the button', () => {
    const name = 'christopher_montgomery_the_third';
    show({ place: maya({ name }), lost: 'ended' });
    expect(screen.getByRole('heading', { name: `${name} stopped sharing` })).toHaveClass('text-wrap', 'break-words');
    expect(screen.getByText(`Sends ${name} a push. It never shares where you are.`)).toHaveClass('break-words');
  });

  it('offers no push without a crew', () => {
    show({ place: maya(), lost: 'ended', crewId: null });
    expect(buttons()).toEqual(['Change place', 'End']);
  });
});

describe('GuideLine, for a screen reader and a keyboard', () => {
  it('has no structural fault', async () => {
    vi.useRealTimers();
    const { container, set } = show({ atMs: Date.now() });
    await expect(container).toBeAccessible();
    set({ place: maya(), lost: 'ended' });
    await expect(container).toBeAccessible();
  });

  it('puts the focus on the words, in a region that names the place', () => {
    const { set } = show();
    expect(screen.getByRole('heading')).toHaveFocus();
    expect(screen.getByRole('region', { name: 'Guiding you to The big cactus' })).toBeInTheDocument();
    screen.getByRole('button', { name: 'Change place' }).focus();
    set({ place: mesa() });
    expect(screen.getByRole('region', { name: 'Guiding you to Mesa' })).toBeInTheDocument();
    expect(screen.getByRole('heading')).toHaveFocus();
  });

  it('gives the focus to the words when the button that had it is gone', () => {
    const { set } = show({ fix: null, geoState: 'unavailable' });
    screen.getByRole('button', { name: 'Try again' }).focus();
    set({ geoState: 'on', fix: fixAt() });
    expect(screen.getByRole('heading')).toHaveFocus();
  });

  it('keeps the focus on End while the state changes', () => {
    const { set } = show();
    screen.getByRole('button', { name: 'End' }).focus();
    set({ geoState: 'denied' });
    expect(screen.getByRole('button', { name: 'End' })).toHaveFocus();
  });

  it('says one full line, then only what is news', () => {
    const { set } = show();
    expect(said()).toBe('');
    wait(2_000);
    expect(said()).toBe('North of you. 1,550 feet to The big cactus. 7 min walk, straight line.');
    wait(4_000);
    set({ fix: fixAt(off(20, 0)) });
    wait(2_000);
    expect(said()).toContain('1,550 feet');
    wait(12_000);
    expect(said()).toContain('No GPS for');
    set({ geoState: 'denied' });
    wait(5_000);
    expect(said()).toBe('Location permission needed. Location is off or blocked. Turn it on for Festie in your device or browser settings, then try again.');
  });

  it('says the distance at a few points on the way', () => {
    const { set } = show({ fix: fixAt(off(225, 0)) });
    wait(6_000);
    set({ fix: fixAt(off(275, 0)) });
    wait(1_000);
    expect(said()).toBe('640 feet to The big cactus.');
  });
});

/** The parts of MapLibre that the line uses. One degree is 100,000 px, and HOME is at 200, 300. */
function fakeMap(layers: string[] = []) {
  const handlers = new Map<string, Set<(e: object) => void>>();
  const sources = new Map<string, { data: { features: { geometry: { coordinates: [number, number][] } }[] }; setData: (d: never) => void }>();
  const drawn: { id: string; before?: string }[] = [];
  const paint: Record<string, unknown> = {};
  let zoom = 15;
  let moving = false;
  let hasStyle = true;
  const needsStyle = () => {
    if (!hasStyle) throw new Error('Style is not done loading.');
  };
  const map = {
    getStyle: () => (hasStyle ? {} : undefined),
    on: (type: string, fn: (e: object) => void) => handlers.set(type, (handlers.get(type) ?? new Set()).add(fn)),
    off: (type: string, fn: (e: object) => void) => handlers.get(type)?.delete(fn),
    getSource: (id: string) => sources.get(id),
    addSource: (id: string, { data }: { data: never }) => {
      needsStyle();
      if (sources.has(id)) throw new Error(`Source "${id}" already exists.`);
      const source = { data, setData: (d: never) => { source.data = d; } };
      sources.set(id, source);
    },
    removeSource: (id: string) => sources.delete(id),
    getLayer: (id: string) => layers.includes(id) || drawn.some((l) => l.id === id) || undefined,
    addLayer: ({ id }: { id: string }, before?: string) => drawn.push({ id, before }),
    removeLayer: (id: string) => drawn.splice(drawn.findIndex((l) => l.id === id), 1),
    setPaintProperty: (id: string, name: string, value: unknown) => {
      needsStyle();
      paint[`${id} ${name}`] = value;
    },
    getContainer: () => ({ clientWidth: 400, clientHeight: 600 }),
    project: ([lng, lat]: [number, number]) => ({ x: 200 + (lng - HOME.longitude) * 100_000, y: 300 - (lat - HOME.latitude) * 100_000 }),
    getZoom: () => zoom,
    isMoving: () => moving,
    fitBounds: vi.fn(),
  };
  const fire = (type: string, e: object = {}) => act(() => handlers.get(type)?.forEach((fn) => fn(e)));
  return {
    map: map as unknown as GlMap,
    fitBounds: map.fitBounds,
    fire,
    /** As setStyle() does: everything that was drawn is gone at once, and the new style comes later. */
    startStyle: () => {
      hasStyle = false;
      sources.clear();
      drawn.length = 0;
    },
    endStyle: () => {
      hasStyle = true;
      fire('style.load');
    },
    /** As remove() does. After it no call but off() is allowed. */
    remove: () => {
      for (const name of Object.keys(map)) {
        if (name !== 'off') Object.assign(map, { [name]: () => { throw new Error(`${name}() on a removed map`); } });
      }
      fire('remove');
    },
    listeners: () => [...handlers.values()].reduce((n, set) => n + set.size, 0),
    line: () => sources.get('festie-guide-way')?.data.features[0]?.geometry.coordinates,
    drawn, paint, sources,
    zoomTo: (z: number) => { zoom = z; },
    move: (on: boolean) => { moving = on; },
  };
}

describe('GuideLine, on the map', () => {
  const DOCK = { top: 60, right: 0, bottom: 240, left: 0 };

  it('draws the straight line from you to the place, solid when sure', () => {
    const m = fakeMap(['festie-room']);
    show({ map: m.map });
    expect(m.line()).toEqual([[HOME.longitude, HOME.latitude], [off(470, 0).longitude, off(470, 0).latitude]]);
    expect(m.drawn).toEqual([{ id: 'festie-guide-bed', before: 'festie-room' }, { id: 'festie-guide-line', before: 'festie-room' }]);
    expect(m.paint['festie-guide-line line-color']).toBe(colors.accent.aqua);
    expect(m.paint['festie-guide-line line-dasharray']).toBeUndefined();
  });

  it('draws dots when the position is old, coral for an SOS, and the colours of the theme', () => {
    const m = fakeMap();
    show({ map: m.map, place: theo() });
    expect(m.paint['festie-guide-line line-color']).toBe(colors.accent.coral);
    wait(12_000);
    expect(m.paint['festie-guide-line line-dasharray']).toEqual([0, 2]);
    act(() => useUIStore.setState({ theme: 'daylight' }));
    expect(m.paint['festie-guide-line line-color']).toBe(colorsDaylight.accent.coral);
    expect(m.paint['festie-guide-bed line-color']).toBe(colorsDaylight.bg.primary);
  });

  it.each([
    ['close to the place', { place: cactus({ coord: off(20, 0) }), fix: fixAt(HOME, 30, T0) }],
    ['far away', { place: cactus({ coord: off(9_000, 0) }) }],
    ['without a permission', { geoState: 'denied' as const }],
    ['when the target is gone', { lost: 'ended' as const }],
    ['without a position', { fix: null, geoState: 'locating' as const }],
  ])('draws nothing %s', (_, over) => {
    const m = fakeMap();
    show({ map: m.map, ...over });
    expect(m.line()).toBeUndefined();
  });

  it('brings you and the place into the free part of the map', () => {
    const m = fakeMap();
    show({ map: m.map, mapPadding: DOCK });
    expect(m.fitBounds).toHaveBeenCalledTimes(1);
    const [bounds, options] = m.fitBounds.mock.calls[0]!;
    expect(bounds).toEqual([[HOME.longitude, HOME.latitude], [off(470, 0).longitude, off(470, 0).latitude]]);
    expect(options).toMatchObject({ padding: { top: 108, right: 48, bottom: 288, left: 48 }, maxZoom: 17 });
  });

  it('moves the map again only when an end leaves the view or the line gets short', () => {
    const m = fakeMap();
    const { set } = show({ map: m.map, place: cactus({ coord: off(200, 0) }) });
    expect(m.fitBounds).toHaveBeenCalledTimes(1);
    set({ fix: fixAt(off(2, 0), 6, T0 + 1) }); // 178 px of 600: too short to read
    expect(m.fitBounds).toHaveBeenCalledTimes(2);
    set({ place: cactus({ coord: off(260, 0) }) }); // 232 px, both inside
    expect(m.fitBounds).toHaveBeenCalledTimes(2);
    set({ place: cactus({ coord: off(400, 0) }) }); // over the top edge
    expect(m.fitBounds).toHaveBeenCalledTimes(3);
    m.zoomTo(17);
    set({ place: cactus({ coord: off(60, 0) }) }); // short, but as near as the map goes
    expect(m.fitBounds).toHaveBeenCalledTimes(3);
  });

  it('aims again when the dock gets its height while the camera still moves, whatever is in view at that moment', () => {
    const m = fakeMap();
    const { set } = show({ map: m.map, place: cactus({ coord: off(260, 0) }) });
    m.move(true);
    set({ mapPadding: { top: 0, right: 0, bottom: 100, left: 0 } });
    expect(m.fitBounds).toHaveBeenCalledTimes(2);
    m.move(false);
    set({ mapPadding: { top: 0, right: 0, bottom: 101, left: 0 } });
    expect(m.fitBounds).toHaveBeenCalledTimes(2);
  });

  it.each(['movestart', 'wheel'])('leaves the map alone once the person moved it (%s)', (type) => {
    const m = fakeMap();
    const { set } = show({ map: m.map });
    m.fire(type);
    set({ place: cactus({ coord: off(600, 0) }) });
    expect(m.fitBounds).toHaveBeenCalledTimes(2);
    m.fire(type, { originalEvent: {} });
    set({ place: cactus({ coord: off(900, 0) }) });
    expect(m.fitBounds).toHaveBeenCalledTimes(2);
    expect(m.line()?.[1]).toEqual([off(900, 0).longitude, off(900, 0).latitude]);
    set({ place: mesa() }); // a new guide
    expect(m.fitBounds).toHaveBeenCalledTimes(3);
  });

  it('waits while the dock covers the whole map, because MapLibre throws then', () => {
    const m = fakeMap();
    const { set } = show({ map: m.map, mapPadding: { ...DOCK, bottom: 600 } });
    expect(m.fitBounds).not.toHaveBeenCalled();
    set({ mapPadding: DOCK });
    expect(m.fitBounds).toHaveBeenCalledTimes(1);
  });

  it('draws again after a new map style, and takes everything off the map at the end', () => {
    const m = fakeMap();
    const { unmount } = show({ map: m.map });
    m.sources.clear();
    m.drawn.length = 0;
    m.fire('style.load');
    expect(m.line()).toHaveLength(2);
    unmount();
    expect(m.sources.size + m.drawn.length + m.listeners()).toBe(0);
  });

  it('does not touch a map that is already gone', () => {
    const m = fakeMap();
    const { unmount } = show({ map: m.map });
    m.fire('remove');
    m.map.getLayer = () => {
      throw new TypeError('style is gone');
    };
    expect(() => unmount()).not.toThrow();
  });

  it('goes over to the new map when a theme change removes the old one', () => {
    const [m, next] = [fakeMap(), fakeMap()];
    const { set } = show({ map: m.map });
    m.fire('movestart', { originalEvent: {} });
    act(() => {
      m.remove();
      useUIStore.setState({ theme: 'daylight' });
    });
    set({ mapPadding: DOCK, fix: fixAt(off(10, 0), 6, T0 + 1) });
    expect(title()).toBe('North of you');
    set({ map: null });
    set({ map: next.map });
    expect(next.line()).toHaveLength(2);
    expect(next.paint['festie-guide-line line-color']).toBe(colorsDaylight.accent.aqua);
    expect(next.fitBounds).toHaveBeenCalledTimes(1); // the person moved the old map, not this one
  });

  it('does not move a map that is already gone', () => {
    const m = fakeMap();
    const { set } = show({ map: m.map });
    m.remove();
    expect(() => set({ mapPadding: DOCK, place: cactus({ coord: off(900, 0) }) })).not.toThrow();
  });

  it('waits with the line while a new map style loads', () => {
    const m = fakeMap();
    const { set } = show({ map: m.map });
    m.startStyle();
    set({ fix: fixAt(off(5, 0), 6, T0 + 1) });
    act(() => useUIStore.setState({ theme: 'daylight' }));
    expect(m.line()).toBeUndefined();
    m.endStyle();
    expect(m.line()?.[0]).toEqual([off(5, 0).longitude, off(5, 0).latitude]);
    expect(m.paint['festie-guide-line line-color']).toBe(colorsDaylight.accent.aqua);
  });

  it('can start while the map style still loads', () => {
    const m = fakeMap();
    m.startStyle();
    show({ map: m.map });
    expect(m.line()).toBeUndefined();
    m.endStyle();
    expect(m.line()).toHaveLength(2);
  });
});
