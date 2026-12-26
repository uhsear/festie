import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// --- Mocks ---

vi.mock('lucide-react', () => ({
  Heart: () => <span />,
  Music: () => <span />,
  User: () => <span />,
  Bell: () => <span />,
  Inbox: () => <span />,
  Users: () => <span />,
  WifiOff: () => <span />,
  Compass: () => <span />,
  MapPin: () => <span data-testid="map-pin-icon" />,
  Plus: () => <span data-testid="plus-icon" />,
  Trash2: () => <span data-testid="trash-icon" />,
  X: () => <span data-testid="x-icon" />,
  Navigation: () => <span data-testid="navigation-icon" />,
  Pencil: () => <span data-testid="pencil-icon" />,
  Loader: () => <span data-testid="loader-icon" />,
  Check: () => <span data-testid="check-icon" />,
  // List/Map view toggle.
  Map: () => <span data-testid="map-icon" />,
  List: () => <span data-testid="list-icon" />,
  // 055: daily-recurrence toggle + badge.
  Repeat: () => <span data-testid="repeat-icon" />,
  // Meeting-point kind icons, via CONCEPT_ICON (lib/conceptIcons.ts, which imports seven; FestieIcon draws the meeting flag).
  AlertTriangle: () => <span data-testid="alert-triangle-icon" />,
  Home: () => <span data-testid="home-icon" />,
  Gift: () => <span data-testid="gift-icon" />,
  ListChecks: () => <span data-testid="list-checks-icon" />,
  Zap: () => <span data-testid="zap-icon" />,
  Clock: () => <span data-testid="clock-icon" />,
  // CrewStatus (rendered by MeetingPointsTab) pulls these too.
  LocateFixed: () => <span data-testid="locate-fixed-icon" />,
  Footprints: () => <span data-testid="footprints-icon" />,
  CircleCheck: () => <span data-testid="circle-check-icon" />,
  Hourglass: () => <span data-testid="hourglass-icon" />,
  // LiveLocationControls (now rendered unconditionally) pulls these too.
  Square: () => <span data-testid="square-icon" />,
  AlertCircle: () => <span data-testid="alert-circle-icon" />,
  ShieldCheck: () => <span data-testid="shield-check-icon" />,
  // SyncMarker (pending / failed row marker).
  CloudOff: () => <span data-testid="cloud-off-icon" />,
  Maximize2: () => <span data-testid="maximize-icon" />,
}));

const { routeSearch, routeState, mockNavigate } = vi.hoisted(() => ({
  routeSearch: { value: {} as Record<string, unknown> },
  routeState: { state: {} as Record<string, unknown> },
  mockNavigate: vi.fn(),
}));
vi.mock('@tanstack/react-router', () => ({
  useSearch: () => routeSearch.value,
  useLocation: () => routeState,
  useNavigate: () => mockNavigate,
  Link: ({ to, children, ...rest }: { to: string; children: React.ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

// api is unused in assertions (the mutation fns are what we check), but the
// component imports it at module load — provide a stub. Inlined to avoid the
// hoisting trap (vi.mock factories run before top-level consts initialize).
// MeetingPointsTab renders <CrewStatus/> (M5), which reads useCrewStore and
// calls formatStaleness/etaMinutes from @festie/shared. The store has no rows
// in these tests (CrewStatus renders only its header/banner), so a minimal
// selector-backed stub keeps this suite focused on meeting-point behavior.
const { festivalZone } = vi.hoisted(() => ({ festivalZone: { value: undefined as string | undefined } }));

vi.mock('@festie/shared', async () => {
  // Real wall-clock helpers: the zoned save/edit round-trip is what these tests check.
  const { meetAtFromWallInput, meetAtToWallInput, splitMeetingPoints, meetingPointDirectionsUrl, MEETING_POINT_PAST_HINT } =
    await vi.importActual<typeof import('@festie/shared/utils')>('@festie/shared/utils');
  const crewState = {
    crewStatuses: [] as unknown[],
    loadStatuses: vi.fn(async () => {}),
    updateMyStatus: vi.fn(async () => {}),
  };
  return {
    api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
    useCrewStore: (selector: (s: typeof crewState) => unknown) => selector(crewState),
    formatStaleness: () => 'just now',
    etaMinutes: () => 0,
    // 055: recurring-point badge. Mirror the real helper's recurring shape
    // ("daily <time>") so the component's `.replace(/^daily /, '')` yields the
    // time-of-day rendered after "Daily · ".
    meetingTimeDisplay: () => ({ label: 'daily 3:00 PM', recurring: true, next: null }),
    resolveFestivalTimeZone: () => festivalZone.value,
    meetAtFromWallInput,
    meetAtToWallInput,
    splitMeetingPoints,
    meetingPointDirectionsUrl,
    MEETING_POINT_PAST_HINT,
    fetchPastMeetingPoints: vi.fn(),
    writeOutcomeOf: (r: { _optimistic?: boolean } | undefined) => (r?._optimistic ? 'queued' : 'sent'),
    writeOutcomeMessage: (_o: string, m: string) => m,
    isPending: (i: { _optimistic?: boolean } | undefined) => i?._optimistic === true,
  };
});

// MeetingPointsTab reads the festival timezone + days from the festival store to
// render recurring-point badges in the festival frame. The list tests don't care
// about the value, so a null festival / empty days is enough.
const { festivalState } = vi.hoisted(() => ({
  festivalState: { currentFestival: null as { id: string } | null, days: [] as unknown[], stages: [] as unknown[] },
}));
vi.mock('@festie/shared/stores', () => ({
  useFestivalStore: (selector: (s: typeof festivalState) => unknown) => selector(festivalState),
}));

const { setComing, activeCrewState } = vi.hoisted(() => ({
  setComing: vi.fn(() => Promise.resolve('sent')),
  activeCrewState: { activeCrew: null as { festivalId?: string } | null },
}));
vi.mock('@festie/shared/stores/crewStore', () => ({
  useCrewStore: Object.assign((selector: (s: typeof activeCrewState) => unknown) => selector(activeCrewState), {
    getState: () => ({ setMeetingPointComing: setComing }),
  }),
}));

// P4 adds imports to CrewStatus; it is not under test here.
vi.mock('./CrewStatus', () => ({ default: () => null }));

// PlainMap is lazy (maplibre); stand in a button that fires a map click.
vi.mock('./crew-map/PlainMap',() => ({
  default: ({
    festival,
    focusSosUserId,
    sosArrival,
    onMapClick,
    onSetMeetingPoint,
  }: {
    festival?: { id: string } | null;
    focusSosUserId?: string;
    sosArrival?: number;
    onMapClick?: (c: { latitude: number; longitude: number }) => void;
    onSetMeetingPoint?: (p: { id: string; kind: 'stage'; name: string; kindLabel: string; coord: { latitude: number; longitude: number } }) => void;
  }) => (
    <>
      <span data-testid="map-festival">{festival?.id ?? 'none'}</span>
      <span data-testid="map-sos-focus">{focusSosUserId ?? 'none'}</span>
      <span data-testid="map-sos-arrival">{sosArrival ?? 'none'}</span>
      <button type="button" onClick={() => onMapClick?.({ latitude: 1, longitude: 2 })}>
        fake map click
      </button>
      {onSetMeetingPoint && (
        <button
          type="button"
          onClick={() =>
            onSetMeetingPoint({ id: 's1', kind: 'stage', name: 'Mainstage', kindLabel: 'Stage', coord: { latitude: 3, longitude: 4 } })
          }
        >
          fake set meeting point
        </button>
      )}
    </>
  ),
}));

const { mockToastUndo } = vi.hoisted(() => ({ mockToastUndo: vi.fn() }));
vi.mock('../../lib/toastContext', () => ({
  useToast: () => ({ toast: vi.fn(), toastError: vi.fn(), toastUndo: mockToastUndo }),
}));

// react-query: drive useQuery state + capture mutations so we can assert the
// component calls .mutate() with the right payloads. Each useMutation call is
// keyed by call order in the component (create, update, remove). These live in
// vi.hoisted() so the (hoisted) vi.mock factory can reference them safely.
const { mockInvalidateQueries, createMutate, updateMutate, mockRefetch, rq } = vi.hoisted(() => {
  const create = vi.fn();
  const update = vi.fn();
  return {
    mockInvalidateQueries: vi.fn(),
    createMutate: create,
    updateMutate: update,
    mockRefetch: vi.fn(),
    // Per-render counter: useQueryClient runs once before the two useMutation
    // calls, so reset there to keep create/update ordering stable. Remove is
    // an undoable delete (useUndoableRemove), not a mutation.
    rq: { idx: 0, fns: [create, update] },
  };
});

let queryState: { data: unknown; isLoading: boolean; isError: boolean; error?: unknown };
let pastData: unknown[] = [];
let pastIsError = false;
const mockRefetchPast = vi.fn();

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => {
    rq.idx = 0;
    return { invalidateQueries: mockInvalidateQueries, getQueryData: vi.fn(), setQueryData: vi.fn() };
  },
  useQuery: (opts: { queryKey: string[] }) =>
    opts.queryKey[0] === 'meeting-points-past'
      ? { data: pastData, isLoading: false, isError: pastIsError, refetch: mockRefetchPast }
      : { ...queryState, refetch: mockRefetch },
  useMutation: () => {
    const mutate = rq.fns[rq.idx % rq.fns.length];
    rq.idx += 1;
    return { mutate, isPending: false };
  },
}));

import { useLiveLocationStore } from '@festie/shared/stores/liveLocationStore';
import MeetingPointsTab from './MeetingPointsTab';

const POINT = {
  id: 'mp1',
  crew_id: 'c1',
  created_by: 'u1',
  label: 'Main Entrance',
  location: 'By the front gate',
  type: 'during' as const,
  meet_at: null,
  stage_reference: 'Main Stage',
  active: true,
  created_at: '2026-06-01T00:00:00Z',
};

function setQuery(overrides: Partial<typeof queryState> = {}) {
  queryState = { data: [], isLoading: false, isError: false, ...overrides };
}

/** A page that scrolls to 200 px under its top, and then gets other content above. Returns where the same thing stands then. */
function moveOnceContentLands(open: (container: HTMLElement) => void) {
  const resized: (() => void)[] = [];
  vi.stubGlobal('ResizeObserver', class {
    constructor(private callback: () => void) {}
    // The wrapper around the whole page is as tall as the scroller, so only the ones inside it report a new height.
    observe(el: Element) { if (el.parentElement !== scroller) resized.push(this.callback); }
    disconnect() {}
  });
  const scroller = document.createElement('div');
  scroller.style.overflowY = 'auto';
  Object.defineProperty(scroller, 'clientHeight', { value: 600 });
  Object.defineProperty(scroller, 'scrollHeight', { value: 3000 });
  document.body.append(scroller);
  let above = 1000;
  const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return new DOMRect(0, this === scroller ? 0 : above - scroller.scrollTop, 390, 288);
  });
  vi.mocked(Element.prototype.scrollIntoView).mockImplementationOnce(() => { scroller.scrollTop = 800; });
  try {
    open(scroller);
    above = 750;
    resized.forEach((tell) => tell());
    return above - scroller.scrollTop;
  } finally {
    rect.mockRestore();
    vi.unstubAllGlobals();
    scroller.remove();
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  festivalZone.value = undefined;
  routeSearch.value = {};
  routeState.state = {};
  festivalState.currentFestival = null;
  activeCrewState.activeCrew = null;
  pastData = [];
  pastIsError = false;
  setQuery();
  // jsdom has no scrollIntoView; the form scrolls into view on a map click.
  Element.prototype.scrollIntoView = vi.fn();
});

describe('MeetingPointsTab', () => {
  it('renders the loading skeleton state', () => {
    setQuery({ isLoading: true });
    const { container } = render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    // The safety controls stay up while the list loads; the list's own actions do not.
    expect(screen.getByRole('button', { name: /^Beacon/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Add meeting point here/i })).not.toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument();
    // The tab sits on the page gutter: no extra inset of its own.
    expect(container.firstElementChild).not.toHaveClass('px-4');
  });

  it('keeps the lead and tail rows, and a form open in them, through every load state', () => {
    const tab = () => (
      <MeetingPointsTab crewId="c1" currentUserId="u1" lead={<input aria-label="lead form" />} tail={<div data-testid="tail" />} />
    );
    setQuery({ isLoading: true });
    const { container, rerender } = render(tab());
    const lead = screen.getByRole('textbox', { name: 'lead form' });
    const states: Record<string, unknown>[] = [
      { isLoading: true },
      { isPending: true, fetchStatus: 'paused' },
      { isError: true },
      { data: [POINT] },
    ];
    for (const state of states) {
      setQuery(state as Partial<typeof queryState>);
      rerender(tab());
      const panes = container.querySelector('.page-panes')!.children;
      expect(panes).toHaveLength(2);
      // The same node, not a new one: a remount would drop what the user typed.
      expect(screen.getByRole('textbox', { name: 'lead form' })).toBe(lead);
      expect(panes[0]).toContainElement(lead);
      expect(panes[0]).toContainElement(screen.getByRole('button', { name: /^Beacon/ }));
      expect(panes[1]).toContainElement(screen.getByTestId('tail'));
    }
    expect(screen.getByText('Main Entrance')).toBeInTheDocument();
  });

  it('renders the error state with a Retry action', async () => {
    const user = userEvent.setup();
    setQuery({ isError: true });
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    expect(screen.getByText("Couldn't load meeting points")).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it('says the device is offline when the list fails to load offline', () => {
    setQuery({
      isError: true,
      error: Object.assign(new Error('Failed to fetch'), { name: 'ApiClientError', status: 0, isNetworkError: true }),
    });
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    expect(screen.getByText("You're offline. Check your connection and try again.")).toBeInTheDocument();
  });

  it('says the server failed when the list fails with a 5xx', () => {
    setQuery({
      isError: true,
      error: Object.assign(new Error('upstream exploded'), { name: 'ApiClientError', status: 503 }),
    });
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    expect(screen.getByText('Something went wrong on our side. Try again in a minute.')).toBeInTheDocument();
    expect(screen.queryByText(/upstream exploded/)).not.toBeInTheDocument();
  });

  it('renders one loading status while the list loads', () => {
    setQuery({ isLoading: true });
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  it('keeps the live-location and SOS controls when the list fails to load', () => {
    setQuery({ isError: true });
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    expect(screen.getByText("Couldn't load meeting points")).toBeInTheDocument();
    expect(screen.getByTestId('live-share-toggle')).toBeInTheDocument();
  });

  it('renders an empty state when there are no points', () => {
    setQuery({ data: [] });
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    expect(screen.getByText('No meeting points yet')).toBeInTheDocument();
    expect(document.querySelector('.empty-state-illustration')).toBeNull();
  });

  it('links to the full map page', () => {
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    expect(screen.getByRole('link', { name: 'Open full map' })).toHaveAttribute('href', '/map');
  });

  it('offers exactly two kinds: Meet-up and Emergency spot', async () => {
    const user = userEvent.setup();
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    await user.click(screen.getAllByRole('button', { name: /add meeting point/i })[0]!);
    const group = screen.getByRole('group', { name: 'Meeting point type' });
    expect(within(group).getAllByRole('button').map((r) => r.textContent)).toEqual(['Meet-up', 'Emergency spot']);
  });

  it('shows a legacy pre-show point as Meet-up', () => {
    setQuery({ data: [{ ...POINT, type: 'pre-show' }] });
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    expect(screen.getByText('Meet-up')).toBeInTheDocument();
    expect(screen.queryByText(/pre-show/i)).not.toBeInTheDocument();
  });

  it('leaving the tab keeps sharing, so the full-map link carries no stop-sharing note', () => {
    useLiveLocationStore.getState().setActiveCrew('c1');
    useLiveLocationStore.getState().beginShare('c1', new Date(Date.now() + 3_600_000).toISOString(), false);
    useLiveLocationStore.getState().startSharing('c1');
    const { unmount } = render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    const link = screen.getByRole('link', { name: 'Open full map' });
    expect(link).not.toHaveAttribute('aria-describedby');
    expect(link).not.toHaveAccessibleDescription();
    expect(screen.queryByText(/stops sharing your location/)).not.toBeInTheDocument();
    unmount();
    expect(useLiveLocationStore.getState().sharingCrewId).toBe('c1');
    expect(useLiveLocationStore.getState().shareIntent?.crewId).toBe('c1');
    useLiveLocationStore.getState().reset();
  });

  // Live Location + SOS used to sit behind VITE_LIVE_LOCATION. It now ships to
  // web unconditionally (parity with mobile); the off-lever is server-side
  // (LIVE_LOCATION_ENABLED / SOS_ENABLED in lib/config.ts). These two assertions
  // fail if either half of that promote is reverted on its own.
  it('renders the Live Location share toggle with no build-time flag set', () => {
    setQuery({ data: [POINT] });
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    expect(screen.getByTestId('live-share-toggle')).toBeInTheDocument();
  });

  it('shows Edit on a point by another member only for the crew owner', () => {
    setQuery({ data: [{ ...POINT, created_by: 'u2' }] });
    const { unmount } = render(<MeetingPointsTab crewId="c1" currentUserId="u1" isOwner />);
    expect(screen.getByRole('button', { name: /^Edit meeting point/ })).toBeInTheDocument();
    unmount();
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    expect(screen.queryByRole('button', { name: /^Edit meeting point/ })).not.toBeInTheDocument();
  });

  it('sends one create when Add is double-clicked before the pending state renders', async () => {
    const user = userEvent.setup();
    setQuery({ data: [] });
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" isOwner />);
    await user.click(screen.getByRole('button', { name: /Add meeting point/ }));
    await user.type(screen.getByLabelText('Label'), 'Gate');
    await user.type(screen.getByLabelText('Location'), 'North gate');
    createMutate.mockClear();
    fireEvent.submit(screen.getByLabelText('Label').closest('form')!);
    fireEvent.submit(screen.getByLabelText('Label').closest('form')!);
    expect(createMutate).toHaveBeenCalledTimes(1);
  });

  it('allows another create once the first settles', async () => {
    const user = userEvent.setup();
    setQuery({ data: [] });
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" isOwner />);
    await user.click(screen.getByRole('button', { name: /Add meeting point/ }));
    await user.type(screen.getByLabelText('Label'), 'Gate');
    await user.type(screen.getByLabelText('Location'), 'North gate');
    createMutate.mockClear();
    const form = screen.getByLabelText('Label').closest('form')!;
    fireEvent.submit(form);
    createMutate.mock.calls[0]![1].onSettled();
    fireEvent.submit(form);
    expect(createMutate).toHaveBeenCalledTimes(2);
  });

  it('sends only the label on a rename-only edit', async () => {
    const user = userEvent.setup();
    const meetAt = '2026-06-01T15:00:00.000Z';
    setQuery({ data: [{ ...POINT, meet_at: meetAt, latitude: 1, longitude: 2 }] });
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" isOwner />);
    await user.click(screen.getByRole('button', { name: /^Edit meeting point/ }));
    await user.clear(screen.getByLabelText('Label'));
    await user.type(screen.getByLabelText('Label'), 'Renamed');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(updateMutate).toHaveBeenCalledWith({ id: 'mp1', payload: { label: 'Renamed' } }, expect.objectContaining({ onSettled: expect.any(Function) }));
  });

  it('sends nothing when an edit is saved untouched', async () => {
    const user = userEvent.setup();
    setQuery({ data: [{ ...POINT, meet_at: '2026-06-01T15:00:00.000Z' }] });
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" isOwner />);
    await user.click(screen.getByRole('button', { name: /^Edit meeting point/ }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(updateMutate).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Label')).not.toBeInTheDocument();
  });

  it('shows the edit line with and without an editor name', () => {
    setQuery({
      data: [
        { ...POINT, id: 'a', edit_was: { location: 'North gate' }, editor_name: 'ana' },
        { ...POINT, id: 'b', label: 'Other', edit_was: { location: 'South gate' }, editor_name: null },
      ],
    });
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    expect(screen.getByText('Edited by ana, was North gate')).toBeInTheDocument();
    expect(screen.getByText('Edited, was South gate')).toBeInTheDocument();
  });

  it('Directions opens the coordinate URL for a pinned point', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    setQuery({ data: [{ ...POINT, latitude: 28.5, longitude: -81.4 }] });
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Directions to Main Entrance (opens in a new tab)' }));
    expect(open).toHaveBeenCalledWith(expect.stringContaining('28.5'), '_blank', 'noopener,noreferrer');
    open.mockRestore();
  });

  it('renders past points under a Past heading without Edit', () => {
    pastData = [
      { ...POINT, id: 'mp2', label: 'Old Spot', active: false, expires_at: new Date(Date.now() - 3_600_000).toISOString() },
    ];
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    expect(screen.getByRole('heading', { name: 'Past' })).toBeInTheDocument();
    expect(screen.getByText('Old Spot')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Edit meeting point/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add meeting point/ })).toBeInTheDocument();
    expect(screen.getByText('No meeting points right now.')).toBeInTheDocument();
  });

  it('says past points failed to load and retries them', async () => {
    const user = userEvent.setup();
    pastIsError = true;
    setQuery({ data: [POINT] });
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    expect(screen.getByText(/Couldn't load past points/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mockRefetchPast).toHaveBeenCalledTimes(1);
  });

  it('shows the Past hint once a meet time is entered', async () => {
    const user = userEvent.setup();
    setQuery({ data: [POINT] });
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    await user.click(screen.getByRole('button', { name: 'Add meeting point' }));
    expect(screen.queryByText('Moves to Past 30 minutes after the meet time.')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Meet at (optional)'), { target: { value: '2099-06-01T15:00' } });
    expect(screen.getByText('Moves to Past 30 minutes after the meet time.')).toBeInTheDocument();
  });

  it('refuses a meet time that has already passed, and allows it once it repeats daily', async () => {
    const user = userEvent.setup();
    setQuery({ data: [POINT] });
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    await user.click(screen.getByRole('button', { name: 'Add meeting point' }));
    await user.type(screen.getByLabelText('Label'), 'Gate');
    await user.type(screen.getByLabelText('Location'), 'North');
    fireEvent.change(screen.getByLabelText('Meet at (optional)'), { target: { value: '2020-06-01T15:00' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Pick a time in the future.');
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled();
    await user.click(screen.getByRole('switch', { name: /Repeats daily/ }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add' })).toBeEnabled();
  });

  it('labels the list and draws its empty state as words, with no picture', () => {
    const { container } = render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    expect(screen.getByRole('heading', { name: 'Meeting points' })).toHaveClass('text-sm', 'text-text-secondary');
    expect(screen.getByText('No meeting points yet')).toBeInTheDocument();
    expect(container.querySelector('.empty-state-illustration')).not.toBeInTheDocument();
  });

  it('maps the festival on screen for a crew of that festival', async () => {
    festivalState.currentFestival = { id: 'f1' };
    activeCrewState.activeCrew = { festivalId: 'f1' };
    const user = userEvent.setup();
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    await user.click(screen.getByRole('tab', { name: /Map/ }));
    expect(await screen.findByTestId('map-festival')).toHaveTextContent('f1');
  });

  it('plots no stages of another festival for a crew that belongs elsewhere', async () => {
    festivalState.currentFestival = { id: 'f-moonlit' };
    activeCrewState.activeCrew = { festivalId: 'f-edc' };
    const user = userEvent.setup();
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    await user.click(screen.getByRole('tab', { name: /Map/ }));
    expect(await screen.findByTestId('map-festival')).toHaveTextContent('none');
  });

  it('draws the meeting flag on the add button', async () => {
    const user = userEvent.setup();
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    await user.click(screen.getByRole('tab', { name: /Map/ }));
    const button = screen.getByRole('button', { name: 'Add meeting point here' });
    expect(button.querySelector('[data-icon="meet"]')).not.toBeNull();
  });

  it('adds a meeting point from a map click', async () => {
    const user = userEvent.setup();
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    await user.click(screen.getByRole('tab', { name: /Map/ }));
    await user.click(screen.getByRole('button', { name: 'Add meeting point here' }));
    await user.click(await screen.findByRole('button', { name: 'fake map click' }));
    expect(screen.getByText('New meeting point')).toBeInTheDocument();
    expect(screen.getByText(/1\.0000, 2\.0000/)).toBeInTheDocument();
  });

  it('prefills the form from a place card Set as meeting point', async () => {
    const user = userEvent.setup();
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    await user.click(screen.getByRole('tab', { name: /Map/ }));
    await user.click(await screen.findByRole('button', { name: 'fake set meeting point' }));
    expect(screen.getByText('New meeting point')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Meet at Mainstage')).toBeInTheDocument();
    expect(screen.getAllByDisplayValue('Mainstage')).toHaveLength(2);
    expect(screen.getByText(/3\.0000, 4\.0000/)).toBeInTheDocument();
  });

  it('offers no Set as meeting point on an archived festival map', async () => {
    const user = userEvent.setup();
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" readOnly />);
    await user.click(screen.getByRole('tab', { name: /Map/ }));
    await screen.findByRole('button', { name: 'fake map click' });
    expect(screen.queryByRole('button', { name: 'fake set meeting point' })).not.toBeInTheDocument();
  });

  it('opens the form once from a map prefill, then clears the params', () => {
    routeSearch.value = { tab: 'find', mpLat: 3, mpLng: 4, mpLabel: 'Meet at Mainstage', mpLocation: 'Mainstage', mpStage: 'Mainstage' };
    const { rerender } = render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    expect(screen.getByText('New meeting point')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Meet at Mainstage')).toBeInTheDocument();
    expect(screen.getAllByDisplayValue('Mainstage')).toHaveLength(2);
    expect(screen.getByText(/3\.0000, 4\.0000/)).toBeInTheDocument();
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/crew', search: { tab: 'find' }, replace: true });
    rerender(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  it('opens the form once from the spot that the map hands over beside the address, then clears it', () => {
    routeSearch.value = { tab: 'find' };
    routeState.state = { mpLat: 3, mpLng: 4, mpLabel: 'Meet at this spot', mpLocation: 'this spot' };
    const { rerender } = render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    expect(screen.getByDisplayValue('Meet at this spot')).toBeInTheDocument();
    expect(screen.getByText(/3\.0000, 4\.0000/)).toBeInTheDocument();
    rerender(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    // Without `state` the new history entry has none, so Back and a reload do not open the form again.
    expect(mockNavigate.mock.calls).toEqual([[{ to: '/crew', search: { tab: 'find' }, replace: true }]]);
  });

  it('brings the filled form into view once the points have loaded, and holds it there when the crew status above it lands', () => {
    setQuery({ isLoading: true });
    routeSearch.value = { mpLat: 3, mpLng: 4, mpLabel: 'Meet here', mpLocation: 'Mainstage' };
    const top = moveOnceContentLands((container) => {
      const { rerender } = render(<MeetingPointsTab crewId="c1" currentUserId="u1" />, { container });
      expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
      setQuery({ data: [POINT] });
      routeSearch.value = {};
      rerender(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
      expect(screen.getByDisplayValue('Meet here')).toHaveFocus();
    });
    expect(top).toBe(200);
  });

  it('ignores a prefill with a bad coordinate', () => {
    routeSearch.value = { mpLat: 99, mpLng: 4, mpLocation: 'Mainstage' };
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    expect(screen.queryByText('New meeting point')).not.toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('does not open the form on a read-only crew, but still clears the params', () => {
    routeSearch.value = { mpLat: 3, mpLng: 4, mpLocation: 'Mainstage' };
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" readOnly />);
    expect(screen.queryByText('New meeting point')).not.toBeInTheDocument();
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/crew', search: { tab: 'find' }, replace: true });
  });

  it('focuses and highlights the meeting point named by mp, then clears it', () => {
    setQuery({ data: [POINT, { ...POINT, id: 'mp2', label: 'Back Gate' }] });
    routeSearch.value = { tab: 'find', mp: 'mp2' };
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    const row = document.getElementById('meeting-point-mp2')!;
    expect(row).toHaveClass('ring-2');
    expect(row).toHaveFocus();
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    expect(document.getElementById('meeting-point-mp1')).not.toHaveClass('ring-2');
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/crew', search: { tab: 'find' }, replace: true });
  });

  it('clears mp without highlighting when that point is gone', () => {
    setQuery({ data: [POINT] });
    routeSearch.value = { mp: 'gone' };
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    expect(document.querySelector('.ring-2')).toBeNull();
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/crew', search: { tab: 'find' }, replace: true });
  });

  describe('opened from an SOS', () => {
    const sos = { crewId: 'c1', userId: 'u2', username: 'Dana', raisedAt: '2026-06-01T00:00:00Z' };
    const position = { lat: 41.88, lng: -87.62 };
    const setSos = (list: unknown[]) => act(() => useLiveLocationStore.setState({ activeSosList: list as never }));
    const scrolledTo = () => vi.mocked(Element.prototype.scrollIntoView).mock.contexts as Element[];
    const clearedUrl = { to: '/crew', search: { tab: 'find' }, replace: true };
    const tab = (raiser?: string) => <MeetingPointsTab crewId="c1" currentUserId="u1" focusSosUserId={raiser} />;

    beforeEach(() => {
      vi.mocked(Element.prototype.scrollIntoView).mockClear();
      useLiveLocationStore.getState().reset();
      useLiveLocationStore.getState().setActiveCrew('c1');
      setQuery({ data: [POINT] });
    });

    it('scrolls to the map, clears the URL and keeps the map aimed at the raiser', async () => {
      setSos([{ ...sos, position }]);
      const { rerender } = render(tab('u2'));
      expect(scrolledTo()).toHaveLength(1);
      expect(mockNavigate).toHaveBeenCalledWith(clearedUrl);
      rerender(tab());
      expect(await screen.findByTestId('map-sos-focus')).toHaveTextContent('u2');
      expect(scrolledTo()[0]).toContainElement(screen.getByTestId('map-sos-focus'));
    });

    it('keeps the map where it scrolled it when the crew status above it lands', () => {
      expect(moveOnceContentLands((container) => {
        setSos([{ ...sos, position }]);
        const { rerender } = render(tab('u2'), { container });
        rerender(tab());
      })).toBe(200);
    });

    it('scrolls to the SOS card when the raiser has no position, because the map has no marker', () => {
      setSos([sos]);
      render(tab('u2'));
      expect(scrolledTo()).toEqual([screen.getByTestId('sos-banner')]);
    });

    it('scrolls again on a second tap, also from the list', async () => {
      setSos([{ ...sos, position }]);
      const { rerender } = render(tab('u2'));
      rerender(tab());
      await userEvent.click(screen.getByRole('tab', { name: /List/ }));
      rerender(tab('u2'));
      expect(scrolledTo()).toHaveLength(2);
      expect(await screen.findByTestId('map-sos-focus')).toBeInTheDocument();
    });

    it('tells the map about each tap for the same raiser', async () => {
      setSos([{ ...sos, position }]);
      const { rerender } = render(tab('u2'));
      const first = (await screen.findByTestId('map-sos-arrival')).textContent;
      rerender(tab());
      expect(screen.getByTestId('map-sos-arrival')).toHaveTextContent(first!);
      rerender(tab('u2'));
      expect(screen.getByTestId('map-sos-arrival')).not.toHaveTextContent(first!);
    });

    it('scrolls to your own SOS card with its "I\'m safe" button, and does not aim the map at you', () => {
      setSos([{ ...sos, userId: 'u1', position }]);
      render(tab('u1'));
      expect(scrolledTo()).toEqual([screen.getByTestId('sos-banner')]);
      expect(mockNavigate).toHaveBeenCalledWith(clearedUrl);
      expect(screen.getByRole('tab', { name: /List/ })).toHaveAttribute('aria-selected', 'true');
    });

    it('waits for the SOS to load before it scrolls or clears the URL', () => {
      render(tab('u2'));
      expect(scrolledTo()).toHaveLength(0);
      expect(mockNavigate).not.toHaveBeenCalled();
      setSos([{ ...sos, position }]);
      expect(scrolledTo()).toHaveLength(1);
      expect(mockNavigate).toHaveBeenCalledWith(clearedUrl);
    });
  });

  it('scopes the live-location store to the open crew so peer guards filter', () => {
    setQuery({ data: [POINT] });
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    expect(useLiveLocationStore.getState().crewId).toBe('c1');
  });

  it("shows the I'll be there button, the count, and toggles through the store", async () => {
    const user = userEvent.setup();
    setQuery({ data: [{ ...POINT, coming: ['u2', 'u3'] }] });
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    expect(screen.getByText('2 coming')).toBeInTheDocument();
    const btn = screen.getByRole('button', { name: "I'll be there: Main Entrance" });
    expect(btn).toHaveAttribute('aria-pressed', 'false');
    await user.click(btn);
    expect(setComing).toHaveBeenCalledWith('c1', 'mp1', 'u1', true);
  });

  it('keeps one stable name while pressed carries the RSVP state, and undoes on the next tap', async () => {
    const user = userEvent.setup();
    setQuery({ data: [{ ...POINT, coming: ['u1'] }] });
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" />);
    const btn = screen.getByRole('button', { name: "I'll be there: Main Entrance" });
    expect(btn).toHaveAttribute('aria-pressed', 'true');
    await user.click(btn);
    expect(setComing).toHaveBeenCalledWith('c1', 'mp1', 'u1', false);
  });

  it('offers no new point once the festival is over, and leaves the saved ones as they were', async () => {
    const user = userEvent.setup();
    setQuery({ data: [POINT] });
    const { unmount } = render(<MeetingPointsTab crewId="c1" currentUserId="u1" ended />);
    expect(screen.queryByRole('button', { name: 'Add meeting point' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /I'll be there/ })).toBeInTheDocument();
    expect(screen.queryByText(/read-only/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Map/ }));
    await screen.findByRole('button', { name: 'fake map click' });
    expect(screen.queryByRole('button', { name: /Add meeting point here/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'fake set meeting point' })).not.toBeInTheDocument();
    unmount();

    setQuery({ data: [] });
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" ended />);
    expect(screen.getByText('No meeting points right now.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add meeting point' })).not.toBeInTheDocument();
  });

  it('hides the RSVP and the add control on an archived festival but keeps directions', () => {
    setQuery({ data: [POINT] });
    render(<MeetingPointsTab crewId="c1" currentUserId="u1" readOnly />);
    expect(screen.queryByRole('button', { name: /I'll be there/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add meeting point' })).not.toBeInTheDocument();
    expect(screen.getByText('This festival has ended. This list is read-only.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Directions to/ })).toBeInTheDocument();
  });
});
