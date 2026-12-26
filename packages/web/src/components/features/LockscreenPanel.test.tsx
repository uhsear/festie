import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';

const festivalState: Record<string, unknown> = {};
const crewState: Record<string, unknown> = {};
vi.mock('@festie/shared/stores', () => ({
  useFestivalStore: (sel: (s: Record<string, unknown>) => unknown) => sel(festivalState),
  selectMyPicks: (s: { currentProfile?: { picks?: unknown }; guestPicks?: Record<string, unknown> }) =>
    s.currentProfile?.picks ?? s.guestPicks?.f1 ?? null,
  useCrewStore: (sel: (s: Record<string, unknown>) => unknown) => sel(crewState),
  useAuthStore: (sel: (s: Record<string, unknown>) => unknown) => sel({ user: { id: 'u1' } }),
}));

const mockBuild = vi.fn();
vi.mock('@festie/shared/utils', async (orig) => {
  const { lockscreenSizeFromScreen, setsSpanLabel } = await orig<typeof import('@festie/shared/utils')>();
  return {
    lockscreenSizeFromScreen,
    setsSpanLabel,
    LOCKSCREEN_PRESETS: [
      { id: 'iphone-15', label: 'iPhone 15', width: 1179, height: 2556 },
      { id: 'pixel-9', label: 'Pixel 9', width: 1080, height: 2424 },
    ],
    buildLockscreenPictures: (...a: unknown[]) => mockBuild(...a),
    defaultScheduleImageDay: () => null,
    formatTime: (t: string) => t,
  };
});

const crewHook = { status: 'ready', retry: vi.fn() };
const ended = vi.hoisted(() => ({ value: false }));
vi.mock('@festie/shared/hooks', () => ({ useCrewOverlapStatus: () => crewHook, useFestivalEnded: () => ended.value }));

const mockCaptureMany = vi.fn();
vi.mock('../../lib/shareImage', () => ({ captureAndShareImages: (...a: unknown[]) => mockCaptureMany(...a) }));

const mockToast = vi.fn();
const mockToastError = vi.fn();
vi.mock('../../lib/toastContext', () => ({
  useToast: () => ({ toast: mockToast, toastError: mockToastError }),
}));

import LockscreenPanel from './LockscreenPanel';

const fakePage = (n: number, width: number, height: number) => ({
  poster: {
    width,
    height,
    ground: '#0a0a0a',
    sheet: null,
    paths: [],
    windows: [],
    bars: [],
    icons: [],
    texts: [{ t: `Friday ${n}`, x: 8.5, base: 90, s: 8, face: 'title', fill: '#ffffff' }],
    logo: { x: 32.5, y: 195, width: 35, height: 9.2, ink: 'stage' },
    over: false,
    gridTop: 98,
    setIds: [],
  },
  grid: null,
  day: 'Friday',
  dayIndex: 0,
  setIds: [],
});
const fakeModel = (count: number, width = 1290, height = 2796) => ({
  width,
  height,
  theme: 'dark',
  palette: { text: '#fff', text2: '#ccc', muted: '#999', surface: '#111', border: '#222', must: '#f00', want: '#0ff', maybe: '#fa0', clash: '#fa0' },
  sideU: 6,
  mode: 'picks',
  pages: Array.from({ length: count }, (_, i) => fakePage(i + 1, width, height)),
  empty: count === 0,
});

const set = (id: string, dayIndex: number, startTime: string, stageId = 'st1') => ({
  id,
  artist: `Artist ${id}`,
  stageId,
  dayIndex,
  startTime,
  endTime: '23:00',
});

function setup(opts: { initialMode?: 'picks' | 'full' | 'stages' | 'crew'; crew?: boolean; picks?: Record<string, string> } = {}) {
  Object.keys(festivalState).forEach((k) => delete festivalState[k]);
  Object.assign(festivalState, {
    currentFestival: { id: 'f1', name: 'Fest' },
    currentProfile: { id: 'p1', picks: opts.picks ?? { s1: 'must' } },
    sets: [set('s1', 0, '20:00'), set('s2', 0, '21:00', 'st2'), set('s3', 1, '19:00')],
    stages: [
      { id: 'st1', name: 'Main', color: '#00e8d0' },
      { id: 'st2', name: 'Second', color: '#ff3366' },
    ],
    days: [
      { id: 'd0', label: 'Fri', date: '2026-06-10' },
      { id: 'd1', label: 'Sat', date: '2026-06-11' },
    ],
    selectedDay: 0,
  });
  crewState.activeCrew = opts.crew ? { id: 'c1' } : null;
  crewState.crewOverlap = {};
  render(<LockscreenPanel initialMode={opts.initialMode ?? 'picks'} />);
}

describe('LockscreenPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    crewHook.status = 'ready';
    mockBuild.mockImplementation(() => fakeModel(1));
  });

  it('preselects the initial mode', () => {
    setup({ initialMode: 'full' });
    expect(screen.getByRole('button', { name: 'Full lineup' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'My picks' })).toHaveAttribute('aria-pressed', 'false');
    expect(mockBuild).toHaveBeenLastCalledWith(expect.objectContaining({ mode: 'full', dayIndex: 0 }));
  });

  it('offers Crew only with an active crew', () => {
    setup();
    expect(screen.queryByRole('button', { name: 'Crew' })).toBeNull();
  });

  it('shows Crew with an active crew', () => {
    setup({ crew: true });
    expect(screen.getByRole('button', { name: 'Crew' })).toBeInTheDocument();
  });

  it('keeps at least one priority on', () => {
    setup({ picks: { s1: 'must', s2: 'maybe' } });
    for (const name of ['Must', 'Want', 'Maybe']) fireEvent.click(screen.getByRole('button', { name }));
    const on = ['Must', 'Want', 'Maybe'].filter(
      (name) => screen.getByRole('button', { name }).getAttribute('aria-pressed') === 'true',
    );
    expect(on).toEqual(['Maybe']);
    expect(mockBuild).toHaveBeenLastCalledWith(expect.objectContaining({ priorities: ['maybe'] }));
  });

  it('shows stage chips only in Stages mode and passes the selection', () => {
    setup();
    expect(screen.queryByRole('group', { name: 'Stages' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Stages' }));
    fireEvent.click(screen.getByRole('button', { name: 'Second' }));
    expect(mockBuild).toHaveBeenLastCalledWith(expect.objectContaining({ mode: 'stages', stageIds: ['st1'] }));
  });

  it('offers the split checkbox only for grid modes, and one image is the default', () => {
    setup();
    expect(screen.queryByLabelText('Split long days into 2 images')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Full lineup' }));
    expect(mockBuild).toHaveBeenLastCalledWith(expect.objectContaining({ onePage: true }));
    fireEvent.click(screen.getByLabelText('Split long days into 2 images'));
    expect(mockBuild).toHaveBeenLastCalledWith(expect.objectContaining({ onePage: false }));
  });

  it('offers no "Only sets still to come" once the festival is over', () => {
    ended.value = true;
    setup();
    ended.value = false;
    expect(screen.queryByRole('switch', { name: 'Only sets still to come' })).toBeNull();
  });

  it('uses switches for the two toggles, labels the groups in caps, and fills the selected chip', () => {
    setup();
    expect(screen.getByRole('switch', { name: 'Only sets still to come' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByRole('checkbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Full lineup' }));
    expect(screen.getByRole('switch', { name: 'Split long days into 2 images' })).toBeInTheDocument();
    expect(screen.getByText('Show').className).toContain('uppercase');
    expect(screen.getByRole('button', { name: 'Full lineup' }).className).toContain('bg-accent-aqua');
    expect(screen.getByRole('button', { name: 'My picks' }).className).not.toContain('bg-accent-aqua');
  });

  it('labels the priority row Include and puts the preview pane first on a phone', () => {
    setup();
    expect(screen.getByRole('group', { name: 'Include' })).toBeInTheDocument();
    const preview = screen.getByRole('button', { name: /^Save/ }).closest('div.order-1');
    expect(preview).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Full lineup' }).closest('div.order-2')).not.toBeNull();
  });

  it('offers the Poster canvas for the grids only, where it hides Clock and reaches the model', () => {
    setup({ crew: true });
    for (const name of ['My picks', 'Crew']) {
      fireEvent.click(screen.getByRole('button', { name }));
      expect(screen.queryByRole('group', { name: 'Made for' })).toBeNull();
    }
    for (const name of ['Stages', 'Full lineup']) {
      fireEvent.click(screen.getByRole('button', { name }));
      expect(screen.getByRole('group', { name: 'Made for' })).toBeTruthy();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Poster' }));
    expect(mockBuild).toHaveBeenLastCalledWith(expect.objectContaining({ mode: 'full', canvas: 'poster' }));
    expect(screen.queryByRole('button', { name: 'Big clock' })).toBeNull();
    // Picks always stand under a clock, also after a grid was made as a poster.
    fireEvent.click(screen.getByRole('button', { name: 'My picks' }));
    expect(mockBuild).toHaveBeenLastCalledWith(expect.objectContaining({ mode: 'picks', canvas: 'lockscreen' }));
    expect(screen.getByRole('button', { name: 'Big clock' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Full lineup' }));
    fireEvent.click(screen.getByRole('button', { name: 'Wallpaper' }));
    expect(screen.getByRole('button', { name: 'Big clock' })).toBeTruthy();
  });

  it('has one look: no Plain or Flag choice, and a look saved by an older version is ignored', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    localStorage.setItem('festie.lockscreen.options.v1', JSON.stringify({ lockStyle: 'poster', theme: 'light' }));
    setup();
    for (const name of ['Plain', 'Flag']) expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Look' })).toBeNull();
    expect(mockBuild).toHaveBeenLastCalledWith(expect.objectContaining({ theme: 'light' }));
    expect(mockBuild.mock.lastCall![0]).not.toHaveProperty('style');
    expect(localStorage.getItem('festie.lockscreen.options.v1')).not.toContain('lockStyle');
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('never gives the lock screen a name to show: a phone on a table must not say whose it is', () => {
    setup();
    expect(mockBuild.mock.lastCall![0]).not.toHaveProperty('owner');
  });

  it('passes theme, clock and the day choice to the model', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Daylight' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clock + widgets' }));
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: 'all' } });
    expect(mockBuild).toHaveBeenLastCalledWith(expect.objectContaining({ theme: 'light', clock: 'widgets', dayIndex: 'all' }));
  });

  it('remembers look options but not the mode', () => {
    setup({ initialMode: 'full' });
    fireEvent.click(screen.getByRole('button', { name: 'Daylight' }));
    fireEvent.click(screen.getByRole('button', { name: 'Big clock' }));
    expect(JSON.parse(localStorage.getItem('festie.lockscreen.options.v1')!)).toMatchObject({ theme: 'light', clock: 'big' });
    expect(localStorage.getItem('festie.lockscreen.options.v1')).not.toContain('full');
  });

  it('restores saved look options and ignores bad JSON', () => {
    localStorage.setItem('festie.lockscreen.options.v1', JSON.stringify({ theme: 'light', clock: 'big', priorities: ['must'] }));
    setup();
    expect(mockBuild).toHaveBeenLastCalledWith(expect.objectContaining({ theme: 'light', clock: 'big', priorities: ['must'] }));
    localStorage.setItem('festie.lockscreen.options.v1', '{bad');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockBuild.mockClear();
    setup();
    expect(mockBuild).toHaveBeenLastCalledWith(expect.objectContaining({ theme: 'dark', clock: 'normal' }));
  });

  it('waits for crew picks and offers a way out when they fail', () => {
    crewHook.status = 'loading';
    setup({ initialMode: 'crew', crew: true });
    expect(screen.getByRole('button', { name: "Loading your crew's picks…" })).toBeDisabled();
    cleanup();
    crewHook.status = 'error';
    setup({ initialMode: 'crew', crew: true });
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(crewHook.retry).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save without crew' }));
    expect(screen.getByRole('button', { name: 'My picks' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('offers to hide Maybe picks when that fits the day on one image', () => {
    mockBuild.mockImplementation((input: { priorities: string[] }) => fakeModel(input.priorities.includes('maybe') ? 2 : 1));
    setup({ picks: { s1: 'must', s2: 'maybe' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fit on 1 image: hide 1 Maybe pick' }));
    expect(mockBuild).toHaveBeenLastCalledWith(expect.objectContaining({ priorities: ['must', 'want-to-see'] }));
  });

  it('uses the chosen phone size preset', () => {
    setup();
    fireEvent.change(screen.getByLabelText('Phone size'), { target: { value: 'pixel-9' } });
    expect(mockBuild).toHaveBeenLastCalledWith(expect.objectContaining({ width: 1080, height: 2424 }));
  });

  it('falls back to the generic size on a non-phone screen', () => {
    setup();
    expect(screen.getByRole('option', { name: 'This phone (estimated) (1290 × 2796)' })).toBeInTheDocument();
  });

  it('disables a day with nothing in the chosen mode', () => {
    setup({ picks: { s1: 'must' } });
    const sat = screen.getByRole('option', { name: 'Sat' }) as HTMLOptionElement;
    expect(sat.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Full lineup' }));
    expect((screen.getByRole('option', { name: 'Sat' }) as HTMLOptionElement).disabled).toBe(false);
  });

  it('pages the preview and labels the save button with the image count', () => {
    mockBuild.mockImplementation(() => fakeModel(3));
    setup();
    expect(screen.getByText('Image 1 of 3')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Image 2 of 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save 3 images' })).toBeInTheDocument();
  });

  it('names the image once, and with all days also its day', () => {
    mockBuild.mockImplementation(() => ({ ...fakeModel(2), pages: [1, 2].map((n) => ({ ...fakePage(n, 1290, 2796), setIds: ['s1'] })) }));
    setup();
    expect(screen.getAllByText(/Image 1 of 2/)).toHaveLength(1);
    expect(screen.queryByText(/^Friday · /)).toBeNull();
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: 'all' } });
    expect(screen.getByText(/^Friday · /)).toBeInTheDocument();
  });

  it('says that the picks have no set time yet, and does not blame the filters', () => {
    setup({ picks: { s4: 'must' } });
    cleanup();
    (festivalState.sets as unknown[]).push(set('s4', 0, ''));
    render(<LockscreenPanel initialMode="picks" />);
    expect(screen.getByText('None of your picks have a set time yet, so there is nothing to draw.')).toBeInTheDocument();
    expect(screen.queryByText(/with these filters/)).toBeNull();
    expect(screen.queryByLabelText('Day')).toBeNull();
  });

  it('shows no page buttons and no hours for one image, which says its own hours', () => {
    setup();
    for (const name of ['Previous', 'Next']) expect(screen.queryByRole('button', { name })).toBeNull();
    mockBuild.mockImplementation(() => ({ ...fakeModel(1), pages: [{ ...fakePage(1, 1290, 2796), setIds: ['s1'] }] }));
    fireEvent.click(screen.getByRole('button', { name: 'Daylight' }));
    expect(screen.queryByText(/20:00|8 PM/)).toBeNull();
  });

  it('shows a choice before it lays out the picture, and keeps Save off until then', () => {
    setup();
    const seen: unknown[][] = [];
    mockBuild.mockImplementation((input: { theme: string }) => {
      const save = screen.getByRole('button', { name: 'Save image' }) as HTMLButtonElement;
      seen.push([input.theme, screen.getByRole('button', { name: 'Daylight' }).getAttribute('aria-pressed'), save.disabled]);
      return fakeModel(1);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Daylight' }));
    expect(seen).toEqual([['light', 'true', true]]);
    expect(screen.getByRole('button', { name: 'Save image' })).toBeEnabled();
  });

  it('does not lay out the picture again when the crew changes its picks, except in crew mode', () => {
    mockBuild.mockImplementation(() => fakeModel(2));
    setup({ crew: true });
    const news = (button: string) => {
      const before = mockBuild.mock.calls.length;
      crewState.crewOverlap = { s1: { members: [] } };
      fireEvent.click(screen.getByRole('button', { name: button }));
      return mockBuild.mock.calls.length - before;
    };
    expect(news('Next')).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Crew' }));
    expect(news('Next')).toBeGreaterThan(0);
  });

  it('saves every page in one call with numbered filenames', async () => {
    mockBuild.mockImplementation(() => fakeModel(3));
    mockCaptureMany.mockResolvedValue('downloaded');
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Save 3 images' }));
    await waitFor(() => expect(mockCaptureMany).toHaveBeenCalledOnce());
    const [nodes, opts] = mockCaptureMany.mock.calls[0] as [HTMLElement[], { filenames: string[]; width: number }];
    expect(nodes).toHaveLength(3);
    expect(opts.filenames).toEqual([
      'festie-fest-friday-picks-1of3.png',
      'festie-fest-friday-picks-2of3.png',
      'festie-fest-friday-picks-3of3.png',
    ]);
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith('3 images saved to your downloads.', 'success'));
  });

  it('with all days, gives each file the name of its own day', async () => {
    mockBuild.mockImplementation(() => ({ ...fakeModel(2), pages: [fakePage(1, 1290, 2796), { ...fakePage(2, 1290, 2796), day: 'Saturday', dayIndex: 1 }] }));
    mockCaptureMany.mockResolvedValue('downloaded');
    setup({ picks: { s1: 'must', s3: 'must' } });
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: 'all' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save 2 images' }));
    await waitFor(() => expect(mockCaptureMany).toHaveBeenCalledOnce());
    expect((mockCaptureMany.mock.calls[0]![1] as { filenames: string[] }).filenames).toEqual([
      'festie-fest-friday-picks-1of2.png',
      'festie-fest-saturday-picks-2of2.png',
    ]);
  });

  it('makes the preview smaller for the rows between it and Save, so Save stays on the first screen of a phone', () => {
    const width = () => parseFloat((document.querySelector('div[aria-hidden="true"].rounded-lg') as HTMLElement).style.width);
    const before = window.innerHeight;
    window.innerHeight = 667;
    setup();
    const one = width();
    cleanup();
    mockBuild.mockImplementation(() => fakeModel(2));
    setup();
    const two = width();
    cleanup();
    // A taller window from here, so the smallest preview width does not hide a difference.
    window.innerHeight = 740;
    const showing = (id: string) => () => ({ ...fakeModel(2), pages: [1, 2].map((n) => ({ ...fakePage(n, 1290, 2796), setIds: [id] })) });
    mockBuild.mockImplementation(showing('a set without hours'));
    setup();
    const plain = width();
    cleanup();
    mockBuild.mockImplementation(showing('s1'));
    setup();
    const withHours = width();
    cleanup();
    mockBuild.mockImplementation((input: { priorities: string[] }) => fakeModel(input.priorities.includes('maybe') ? 2 : 1));
    setup({ picks: { s1: 'must', s2: 'maybe' } });
    expect(screen.getByRole('button', { name: /^Fit on 1 image/ })).toBeInTheDocument();
    const withLineAndChip = width();
    // The line takes 32 px, and the chip 60 px. The preview is rounded to whole px of width, about 2 px of height.
    expect(((plain - withHours) * 2796) / 1290).toBeGreaterThanOrEqual(28);
    expect(((withHours - withLineAndChip) * 2796) / 1290).toBeGreaterThanOrEqual(56);
    window.innerHeight = before;
    expect(one).toBeLessThanOrEqual(151);
    // The page buttons take 60 px of height.
    expect(((one - two) * 2796) / 1290).toBeGreaterThanOrEqual(58);
    expect(two).toBeGreaterThanOrEqual(96);
  });

  it('gives the full-size copies no height in the dialog, which Firefox would scroll as empty space', async () => {
    mockCaptureMany.mockResolvedValue('shared');
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Save image' }));
    await waitFor(() => expect(mockCaptureMany).toHaveBeenCalledTimes(1));
    const [copy] = mockCaptureMany.mock.calls[0]![0] as HTMLElement[];
    expect(copy!.parentElement).toHaveStyle({ position: 'fixed', height: '0px', overflow: 'hidden' });
  });

  it('shows the failure toast when capture rejects', async () => {
    mockCaptureMany.mockRejectedValue(new Error('Capture failed'));
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Save image' }));
    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(expect.any(Error), "Couldn't make the image. Try again."),
    );
  });

  it('shows both wallpaper hints on a desktop browser', () => {
    setup();
    expect(screen.getByText(/Settings › Notifications › Display As › Count/)).toBeInTheDocument();
    expect(screen.getByText(/Use as › Lock screen/)).toBeInTheDocument();
  });

  it('shows the empty message when the model has no pages', () => {
    mockBuild.mockImplementation(() => fakeModel(0));
    setup({ initialMode: 'full' });
    expect(screen.getByText('Nothing matches these options, so there is nothing to draw.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Save/ })).toBeNull();
  });

  it('points an empty picks image at the full lineup', () => {
    mockBuild.mockImplementation(() => fakeModel(0));
    setup({ picks: {} });
    expect(screen.getByText('You have no picks yet.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show full lineup' }));
    expect(screen.getByRole('button', { name: 'Full lineup' })).toHaveAttribute('aria-pressed', 'true');
  });
});
