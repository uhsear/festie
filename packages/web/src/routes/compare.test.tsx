import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import CompareView from './compare';

const mocks = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
  crewState: { status: 'ready', crew: { id: 'c1', name: 'Sam Crew' }, festivalName: 'Forbidden Kingdom', hasCrews: true, retry: vi.fn() },
  festival: { id: 'f1' } as Record<string, unknown>,
  festivals: [] as unknown[],
  readOnly: false,
  refreshFailed: false,
  selectFestival: vi.fn(() => Promise.resolve()),
  compare: vi.fn(),
  strip: vi.fn(),
  artistName: vi.fn(),
  navigate: vi.fn(() => Promise.resolve()),
  savePick: vi.fn((..._a: unknown[]) => Promise.resolve()),
  removePick: vi.fn((..._a: unknown[]) => Promise.resolve()),
  toastUndo: vi.fn((_message: string, _onUndo: () => void) => {}),
  toastError: vi.fn(),
  toast: vi.fn(),
  refresh: vi.fn(),
  days: [
    { id: 'd0', date: '2999-11-08', label: 'Friday' },
    { id: 'd1', date: '2999-11-09', label: 'Saturday' },
  ] as unknown[],
}));

const SET = { id: 's1', stageId: 'st', artist: 'Daft Punk', dayIndex: 1, startTime: '14:00', endTime: '15:00' };
const MY_PICK = { id: 's0', stageId: 'st', artist: 'Justice', dayIndex: 1, startTime: '14:30', endTime: '15:30' };

vi.mock('@festie/shared/stores', () => ({
  useAuthStore: (sel: (s: unknown) => unknown) => sel({ user: mocks.user }),
  useCrewStore: (sel: (s: unknown) => unknown) => sel({ error: null }),
  useFestivalStore: (sel: (s: unknown) => unknown) =>
    sel({
      currentFestival: mocks.festival,
      days: mocks.days,
      selectedDay: 1,
      festivals: mocks.festivals,
      selectFestival: mocks.selectFestival,
      refreshFailed: mocks.refreshFailed,
    }),
}));
// The store the real useCrewPickAdd reads.
vi.mock('@festie/shared/stores/festivalStore', () => ({
  useFestivalStore: {
    getState: () => ({
      currentFestival: mocks.festival,
      sets: [MY_PICK, SET],
      days: mocks.days,
      stages: [],
      savePick: (r: { festivalId: string; setId: string; priority: string }) => mocks.savePick(r.festivalId, r.setId, r.priority),
      removePick: mocks.removePick,
    }),
  },
  selectMyPicks: () => ({ s0: 'must' }),
}));
vi.mock('@festie/shared/hooks', async () => ({
  useFestivalCrew: () => mocks.crewState,
  useFestivalReadOnly: () => mocks.readOnly,
  useCrewCompare: (sort: string, ready: boolean) => mocks.compare(sort, ready),
  useFestival: () => ({ getStageColor: () => '#fff', getStageName: () => 'Main' }),
  ...(await vi.importActual<typeof import('@festie/shared/hooks/useCrewPickAdd')>('@festie/shared/hooks/useCrewPickAdd')),
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="#test">{children}</a>,
  useNavigate: () => mocks.navigate,
}));
vi.mock('../lib/toastContext', () => ({
  useToast: () => ({ toast: mocks.toast, toastUndo: mocks.toastUndo, toastError: mocks.toastError }),
}));
vi.mock('../components/features/GuestTeaser', () => ({ default: () => <div>guest-teaser</div> }));
vi.mock('../components/features/CrewSuggestionStrip', () => ({
  default: (p: { title?: string }) => {
    mocks.strip(p);
    return null;
  },
}));
// Each grid row renders one artist name, so its calls count row renders.
vi.mock('../components/features/ArtistName', async (importActual) => {
  const { default: ArtistName } = await importActual<typeof import('../components/features/ArtistName')>();
  return {
    default: (p: React.ComponentProps<typeof ArtistName>) => {
      mocks.artistName();
      return <ArtistName {...p} />;
    },
  };
});
vi.mock('../components/layout/RouteErrorBoundary', () => ({
  RenderErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('../hooks/useAnimatedNumber', () => ({ useAnimatedNumber: (n: number) => n }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user = { id: 'u1' };
  mocks.savePick.mockImplementation(() => Promise.resolve());
  mocks.removePick.mockImplementation(() => Promise.resolve());
  mocks.crewState = { status: 'ready', crew: { id: 'c1', name: 'Sam Crew' }, festivalName: 'Forbidden Kingdom', hasCrews: true, retry: vi.fn() };
  mocks.festival = { id: 'f1' };
  mocks.festivals = [];
  mocks.readOnly = false;
  mocks.refreshFailed = false;
  mocks.days = [
    { id: 'd0', date: '2999-11-08', label: 'Friday' },
    { id: 'd1', date: '2999-11-09', label: 'Saturday' },
  ];
  mocks.compare.mockReturnValue({
    columns: [
      { profileId: 'p1', userId: 'u1', name: 'Alice', isMe: true, color: 'rgb(1, 2, 3)' },
      { profileId: 'p2', userId: 'u2', name: 'Bob', isMe: false, color: 'rgb(4, 5, 6)' },
    ],
    rows: [{ set: SET, picks: { p1: undefined, p2: 'must' }, pickers: 1, topPriority: 'must', mine: undefined }],
    freeTogether: [],
    together: [],
    notThere: [],
    timeZone: 'UTC',
    alone: false,
    loading: false,
    refreshing: false,
    error: null,
    refresh: mocks.refresh,
  });
});

describe('CompareView', () => {
  it('points an empty day at the day selector and offers Refresh', () => {
    mocks.compare.mockReturnValue({ ...mocks.compare(), rows: [] });
    render(<CompareView />);
    expect(screen.getByText(/Switch days or have your crew add picks/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(mocks.refresh).toHaveBeenCalled();
  });

  it('hints at sideways scrolling only with more than two columns', () => {
    const base = mocks.compare();
    const { unmount } = render(<CompareView />);
    expect(screen.queryByText('Swipe the grid sideways for more members.')).not.toBeInTheDocument();
    unmount();
    mocks.compare.mockReturnValue({
      ...base,
      columns: [...base.columns, { profileId: 'p3', userId: 'u3', name: 'Cy', isMe: false, color: 'x' }],
    });
    render(<CompareView />);
    expect(screen.getByText('Swipe the grid sideways for more members.')).toBeInTheDocument();
  });

  it('offers Add in my empty cell, but not on an archived festival', () => {
    const { unmount } = render(<CompareView />);
    expect(screen.getByRole('button', { name: /^Add Daft Punk/ })).toBeInTheDocument();
    unmount();
    mocks.readOnly = true;
    render(<CompareView />);
    expect(screen.queryByRole('button', { name: /^Add Daft Punk/ })).toBeNull();
    expect(screen.getByText('No pick')).toBeInTheDocument();
  });

  it('scrolls the picks table below lg only, so from lg up the header pins to the page', () => {
    render(<CompareView />);
    const cls = screen.getByRole('region', { name: 'Crew picks by set' }).className;
    expect(cls).toMatch(/\boverflow-auto\b.*\bmax-h-/);
    expect(cls).toMatch(/\blg:overflow-visible\b/);
    expect(cls).toMatch(/\blg:max-h-none\b/);
  });

  it('scrolls a focused row control clear of the pinned header', () => {
    render(<CompareView />);
    const body = screen.getByRole('table').querySelector('tbody');
    expect(body?.className).toContain('[&_:is(a,button)]:scroll-mt-25');
  });

  it('tells a solo crew to wait for crewmates instead of showing an empty grid', () => {
    mocks.compare.mockReturnValue({ ...mocks.compare(), rows: [], alone: true });
    render(<CompareView />);
    expect(screen.getByText('Invite a crewmate to compare')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Invite a crewmate' })).toBeInTheDocument();
    expect(screen.queryByText('No picks on this day yet')).not.toBeInTheDocument();
  });

  it('shows a loading state, not the solo copy, while the first crew picks load', () => {
    mocks.compare.mockReturnValue({ ...mocks.compare(), rows: [], loading: true, refreshing: true });
    render(<CompareView />);
    expect(screen.getByText('Loading crew picks…')).toBeInTheDocument();
    // A placeholder grid fills the screen, so the page that replaces it does not push anything down.
    expect(document.querySelectorAll('.skeleton-shimmer').length).toBeGreaterThan(2);
    expect(screen.queryByText('Invite a crewmate to compare')).not.toBeInTheDocument();
  });

  it('shows the load error with Try again when the load failed and nothing is cached', () => {
    mocks.compare.mockReturnValue({ ...mocks.compare(), rows: [], error: 'Offline' });
    render(<CompareView />);
    expect(screen.getByText("Couldn't load crew picks")).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });

  it('keeps the loaded grid and toasts once when a refresh fails', () => {
    mocks.compare.mockReturnValue({ ...mocks.compare(), error: 'Offline' });
    render(<CompareView />);
    expect(screen.getByText('Daft Punk')).toBeInTheDocument();
    expect(mocks.toast).toHaveBeenCalledWith('Offline', 'error');
  });

  it('says the grid shows saved data after a failed refresh, and reloads the crew picks on Try again', async () => {
    const { rerender } = render(<CompareView />);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    mocks.refreshFailed = true;
    rerender(<CompareView />);
    expect(screen.getByRole('status')).toHaveTextContent("Couldn't refresh. Showing saved data.");
    expect(screen.getByText('Daft Punk')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled());
  });

  it('shows the empty day, not the old load error, after Try again worked', async () => {
    const base = mocks.compare();
    mocks.refreshFailed = true;
    mocks.compare.mockReturnValue({ ...base, error: 'Offline' });
    // Only the hook's own refresh clears its load error.
    mocks.refresh.mockImplementationOnce(async () => {
      mocks.refreshFailed = false;
      mocks.compare.mockReturnValue(base);
    });
    const { rerender } = render(<CompareView />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Refreshing…' })).toBeNull());
    mocks.compare.mockReturnValue({ ...mocks.compare(), rows: [] });
    rerender(<CompareView />);
    expect(screen.getByText('No picks on this day yet')).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load crew picks")).toBeNull();
  });

  it('gives member names more room from lg up only while the columns are few', () => {
    const base = mocks.compare();
    const { unmount } = render(<CompareView />);
    expect(screen.getByText('Bob', { selector: 'th span' })).toHaveClass('max-w-[96px]', 'lg:max-w-48');
    unmount();
    const extra = ['p3', 'p4', 'p5'].map((id) => ({ profileId: id, userId: id, name: id, isMe: false, color: 'x' }));
    mocks.compare.mockReturnValue({ ...base, columns: [...base.columns, ...extra] });
    render(<CompareView />);
    expect(screen.getByText('Bob', { selector: 'th span' })).not.toHaveClass('lg:max-w-48');
  });

  it('leaves the rows alone when the screen redraws with the same picks', () => {
    const { rerender } = render(<CompareView />);
    expect(mocks.artistName).toHaveBeenCalled();
    mocks.artistName.mockClear();
    mocks.compare.mockReturnValue({ ...mocks.compare(), refreshing: true });
    rerender(<CompareView />);
    expect(mocks.artistName).not.toHaveBeenCalled();
  });

  it('opens the compare only once the crew of the selected festival is ready', () => {
    render(<CompareView />);
    expect(mocks.compare).toHaveBeenCalledWith('time', true);
    mocks.crewState = { ...mocks.crewState, status: 'loading', crew: null as never };
    render(<CompareView />);
    expect(mocks.compare).toHaveBeenLastCalledWith('time', false);
  });

  it('names members who are not there on the selected day', () => {
    mocks.compare.mockReturnValue({
      ...mocks.compare(),
      notThere: [
        { profileId: 'p3', userId: 'u3', name: 'Ana', isMe: false, color: 'x' },
        { profileId: 'p4', userId: 'u4', name: 'Ben', isMe: false, color: 'x' },
      ],
    });
    render(<CompareView />);
    expect(screen.getByText('Not there Saturday: Ana, Ben')).toBeInTheDocument();
  });

  it('shows no not-there line when everyone is there', () => {
    render(<CompareView />);
    expect(screen.queryByText(/Not there/)).not.toBeInTheDocument();
  });

  it('shows the guest teaser when signed out', () => {
    mocks.user = null;
    render(<CompareView />);
    expect(screen.getByText('guest-teaser')).toBeInTheDocument();
  });

  it('shows a loading line while the crew loads', () => {
    mocks.crewState = { ...mocks.crewState, status: 'loading', crew: null as never };
    render(<CompareView />);
    expect(screen.getByText('Loading your crew…')).toBeInTheDocument();
  });

  it('shows Try again on error and calls retry', () => {
    mocks.crewState = { ...mocks.crewState, status: 'error', crew: null as never };
    render(<CompareView />);
    expect(screen.getByText("Couldn't load your crew")).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: "Couldn't load your crew" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mocks.crewState.retry).toHaveBeenCalled();
  });

  it('shows "No crew yet" with no crews', () => {
    mocks.crewState = { ...mocks.crewState, status: 'none', crew: null as never, hasCrews: false };
    render(<CompareView />);
    expect(screen.getByRole('heading', { level: 1, name: 'No crew yet' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create or join a crew' })).toBeInTheDocument();
  });

  it('names the selected festival when the user has crews but none for it', () => {
    mocks.crewState = { ...mocks.crewState, status: 'none', crew: null as never };
    render(<CompareView />);
    expect(screen.getByRole('heading', { level: 1, name: 'No crew for Forbidden Kingdom' })).toBeInTheDocument();
    expect(mocks.selectFestival).not.toHaveBeenCalled();
  });

  it('says nothing was compared at a finished festival and offers the live one', () => {
    mocks.festival = { id: 'f1', name: 'Forbidden Kingdom', startDate: '2020-01-01', endDate: '2020-01-02' };
    mocks.festivals = [
      mocks.festival,
      { id: 'f2', name: 'Moonlit Orchard Fest', startDate: '2999-01-01', endDate: '2999-01-02' },
    ];
    mocks.days = [{ id: 'd0', date: '2020-01-01', label: 'Friday' }];
    mocks.compare.mockReturnValue({ ...mocks.compare(), rows: [], alone: true });
    render(<CompareView />);
    expect(screen.getByText('Nothing was compared at Forbidden Kingdom')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open Moonlit Orchard Fest' }));
    expect(mocks.selectFestival).toHaveBeenCalledWith('f2');
  });

  it('names crew and festival in the header, with no member count, and renders artists', () => {
    render(<CompareView />);
    expect(screen.getByText('Sam Crew · Forbidden Kingdom')).toBeInTheDocument();
    expect(screen.getByText('Daft Punk')).toBeInTheDocument();
  });

  const addButton = () => screen.getByRole('button', { name: /^Add Daft Punk as / });
  const setMyPick = (mine: string | undefined) => {
    const base = mocks.compare();
    mocks.compare.mockReturnValue({ ...base, rows: [{ ...base.rows[0], picks: { p1: mine, p2: 'must' }, mine }] });
  };

  it('Add saves the pick, names the clash, and Undo removes it and hands focus back to Add', () => {
    const { rerender } = render(<CompareView />);
    fireEvent.click(addButton());
    expect(mocks.savePick).toHaveBeenCalledWith('f1', 's1', 'must');
    expect(mocks.toastUndo).toHaveBeenCalledWith('Added Daft Punk. Clashes with Justice.', expect.any(Function));

    setMyPick('must');
    rerender(<CompareView />);
    expect(screen.queryByRole('button', { name: /^Add Daft Punk as / })).not.toBeInTheDocument();
    expect(document.activeElement).toHaveTextContent('Must');

    mocks.toastUndo.mock.calls[0]![1]();
    expect(mocks.removePick).toHaveBeenCalledWith('f1', 's1');
    setMyPick(undefined);
    rerender(<CompareView />);
    expect(addButton()).toHaveFocus();
  });

  it('a failed Undo toasts the error, and a pick removed later does not take focus', async () => {
    const err = new Error('nope');
    mocks.removePick.mockImplementation(() => Promise.reject(err));
    const { rerender } = render(<CompareView />);
    fireEvent.click(addButton());
    setMyPick('must');
    rerender(<CompareView />);
    mocks.toastUndo.mock.calls[0]![1]();
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith(err, "Couldn't undo. Try again."));
    setMyPick(undefined);
    rerender(<CompareView />);
    expect(addButton()).not.toHaveFocus();
  });

  it('a pick that lands after a failed Add does not take focus', async () => {
    mocks.savePick.mockImplementation(() => Promise.reject(new Error('nope')));
    const { rerender } = render(<CompareView />);
    fireEvent.click(addButton());
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalled());
    await Promise.resolve();
    setMyPick('must');
    rerender(<CompareView />);
    expect(document.body).toHaveFocus();
  });

  it('toasts when adding a pick fails', async () => {
    mocks.savePick.mockImplementation(() => Promise.reject(new Error('Network request failed')));
    render(<CompareView />);
    fireEvent.click(screen.getByRole('button', { name: /^Add Daft Punk as / }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith(expect.any(Error), "Couldn't save your pick. Try again."));
  });

  it('passes the new title to the suggestion strip', () => {
    render(<CompareView />);
    expect(mocks.strip).toHaveBeenCalledWith({ title: "Your crew is seeing, you're missing" });
  });

  it('sorts by Most picked', () => {
    render(<CompareView />);
    expect(mocks.compare).toHaveBeenLastCalledWith('time', true);
    fireEvent.click(screen.getByRole('button', { name: 'Most picked' }));
    expect(mocks.compare).toHaveBeenLastCalledWith('mix', true);
    expect(screen.getByRole('button', { name: 'Most picked' })).toHaveAttribute('aria-pressed', 'true');
  });
});
