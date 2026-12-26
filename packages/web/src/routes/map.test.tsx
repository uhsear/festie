import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const h = vi.hoisted(() => ({
  festival: null as unknown,
  user: null as unknown,
  crew: null as unknown,
  otherFestival: null as string | null,
  crewStatus: 'ready' as string,
  ended: false,
  useQuery: vi.fn(),
  useActiveCrew: vi.fn(),
  crewMapProps: vi.fn(),
  setActiveCrew: vi.fn(),
  search: {} as { focusStage?: string; sos?: string },
  navigate: vi.fn(),
  sosList: [] as unknown[],
  peers: {} as Record<string, unknown>,
  error: null as string | null,
  loading: false,
  festivalList: [{ id: 'f1' }] as unknown[],
  queryError: false,
  queryData: [{ id: 'mp1', label: 'Gate' }] as unknown[],
  refetch: vi.fn(),
  loadFestivals: vi.fn(),
  selectFestival: vi.fn(),
  act: vi.fn(),
  /** What the map gives its header and its dock. */
  model: {} as Record<string, unknown>,
  guide: null as unknown,
}));

vi.mock('@festie/shared', () => ({ api: { get: vi.fn() } }));

vi.mock('@festie/shared/stores', () => {
  const pick = (value: () => unknown) => (sel: (s: unknown) => unknown) => sel(value());
  return {
    useFestivalStore: (sel: (s: unknown) => unknown) => sel({
      currentFestival: h.festival,
      stages: [],
      festivals: h.festivalList,
      isLoading: h.loading,
      error: h.error,
      loadFestivals: h.loadFestivals,
      selectFestival: h.selectFestival,
    }),
    useAuthStore: pick(() => ({ user: h.user })),
    };
});

vi.mock('@festie/shared/hooks', () => ({
  useFestivalEnded: () => h.ended,
  useFestivalCrew: () => {
    h.useActiveCrew();
    return { crew: h.crew, otherFestivalName: h.otherFestival, status: h.crewStatus };
  },
}));

vi.mock('@festie/shared/stores/liveLocationStore', () => {
  const state = { get peers() { return h.peers; }, get activeSosList() { return h.sosList; } };
  const useLiveLocationStore = (sel: (s: typeof state) => unknown) => sel(state);
  useLiveLocationStore.getState = () => ({ setActiveCrew: h.setActiveCrew, sweepStale: vi.fn() });
  return { useLiveLocationStore };
});

vi.mock('@tanstack/react-query', () => ({
  useQuery: (opts: unknown) => {
    h.useQuery(opts);
    return { data: h.queryData, isError: h.queryError, refetch: h.refetch };
  },
}));

vi.mock('@tanstack/react-router', () => ({
  useSearch: () => h.search,
  useNavigate: () => h.navigate,
  Link: ({ to, search, children, ...rest }: { to: string; search?: unknown; children: React.ReactNode }) => (
    <a href={to} data-search={JSON.stringify(search)} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('../components/crew/crew-map/FestivalMap', () => ({
  default: (props: {
    header: (model: unknown, onAct: unknown) => React.ReactNode;
    renderDock: (dock: unknown, guide: unknown) => React.ReactNode;
  }) => {
    h.crewMapProps(props);
    return (
      <div data-testid="crew-map">
        {props.header(h.model, h.act)}
        {props.renderDock({ model: h.model }, h.guide)}
      </div>
    );
  },
}));
vi.mock('../components/crew/crew-map/MapDock', () => ({ default: () => <span>dock</span> }));
/** The guide loads once, when a test lets it. */
const guideFile = vi.hoisted(() => {
  let arrive = () => {};
  const arrived = new Promise<void>((resolve) => (arrive = resolve));
  return { arrive, arrived };
});
vi.mock('../components/crew/crew-map/GuideDock', async () => {
  await guideFile.arrived;
  return { default: () => <span>guide</span> };
});

import MapView from './map';

beforeEach(() => {
  vi.clearAllMocks();
  h.festival = { id: 'f1', name: 'Fest' };
  h.user = null;
  h.crew = null;
  h.otherFestival = null;
  h.crewStatus = 'ready';
  h.ended = false;
  h.search = {};
  h.error = null;
  h.loading = false;
  h.queryError = false;
  h.queryData = [{ id: 'mp1', label: 'Gate' }];
  h.sosList = [];
  h.peers = {};
  h.model = { view: { kind: 'rest' }, shape: { form: 'phone', panelWidth: null }, status: null };
  h.guide = null;
});

describe('MapView', () => {
  const lastCrewMapProps = async () => {
    await screen.findByTestId('crew-map');
    return h.crewMapProps.mock.calls.at(-1)![0] as { onSetMeetingPoint?: (place: unknown) => void; crewId?: string | null; peers?: unknown[] };
  };

  // First in this file: the map loads only once, so no later test sees it load.
  it('names the festival, not the crew, before and after the map loads', async () => {
    h.user = { id: 'u1' };
    h.crew = { id: 'c1', name: 'Sundown Town' };
    render(<MapView />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Fest');
    expect(screen.getByRole('status')).toHaveTextContent('Loading map');
    await screen.findByTestId('crew-map');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Fest');
    expect(screen.queryByText('Sundown Town')).not.toBeInTheDocument();
  });

  it('shows friends to their crew only: a person who left the crew gets none, also while the store still holds them', async () => {
    h.user = { id: 'u1' };
    h.peers = { u2: { userId: 'u2' } };
    const { unmount } = render(<MapView />);
    expect((await lastCrewMapProps()).peers).toEqual([]);
    unmount();
    h.crew = { id: 'c1' };
    render(<MapView />);
    expect((await lastCrewMapProps()).peers).toEqual([{ userId: 'u2' }]);
  });

  it('passes no set-meeting-point handler without a crew', async () => {
    h.user = { id: 'u1' };
    render(<MapView />);
    expect((await lastCrewMapProps()).onSetMeetingPoint).toBeUndefined();
  });

  it('with a crew, sets a meeting point by opening Find with the place prefilled', async () => {
    h.user = { id: 'u1' };
    h.crew = { id: 'c1' };
    render(<MapView />);
    (await lastCrewMapProps()).onSetMeetingPoint!({
      id: 's1',
      kind: 'stage',
      name: 'Mainstage',
      kindLabel: 'Stage',
      coord: { latitude: 28.5, longitude: -81.4 },
    });
    expect(h.navigate).toHaveBeenCalledWith({
      to: '/crew',
      // The exact spot never stands in the address, because an address reaches logs and Sentry.
      search: { tab: 'find' },
      state: { mpLat: 28.5, mpLng: -81.4, mpLabel: 'Meet at Mainstage', mpLocation: 'Mainstage', mpStage: 'Mainstage' },
    });
  });

  it('offers no meeting-point edit once the festival is over', async () => {
    h.user = { id: 'u1' };
    h.crew = { id: 'c1' };
    h.ended = true;
    render(<MapView />);
    expect((await lastCrewMapProps()).onSetMeetingPoint).toBeUndefined();
  });

  it('never tells the dock that there is no crew while a signed-in user\'s crew loads', async () => {
    h.user = { id: 'u1' };
    h.crewStatus = 'loading';
    render(<MapView />);
    expect((await lastCrewMapProps()).crewId).toBeUndefined();
  });

  it('tells the dock once the crew answers with none', async () => {
    h.user = { id: 'u1' };
    render(<MapView />);
    expect((await lastCrewMapProps()).crewId).toBeNull();
  });

  it('opens and closes the list from the header', async () => {
    const { unmount } = render(<MapView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open the list', expanded: false }));
    expect(h.act).toHaveBeenLastCalledWith({ do: 'view', view: { kind: 'list' } });
    unmount();
    h.model = { ...h.model, view: { kind: 'list' } };
    render(<MapView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Show less', expanded: true }));
    expect(h.act).toHaveBeenLastCalledWith({ do: 'view', view: { kind: 'rest' } });
  });

  it('needs no list button beside a panel, which always shows the list', async () => {
    h.model = { ...h.model, shape: { form: 'panel', panelWidth: 360 } };
    render(<MapView />);
    await screen.findByTestId('crew-map');
    expect(screen.queryByRole('button', { name: 'Open the list' })).not.toBeInTheDocument();
  });

  it('says in the header that you share, and leaves "Offline" to the row of the app', async () => {
    const sharing = 'Sharing your spot, 40 min left';
    h.model = { ...h.model, sharing, status: { kind: 'sharing', text: sharing } };
    const { unmount } = render(<MapView />);
    expect(await screen.findByText(sharing)).toBeInTheDocument();
    unmount();
    // Without signal the share runs on, so the header goes on saying it.
    h.model = { ...h.model, status: { kind: 'offline', text: 'Offline' } };
    render(<MapView />);
    expect(await screen.findByText(sharing)).toBeInTheDocument();
    expect(screen.queryByText('Offline')).not.toBeInTheDocument();
  });

  it('puts the calls of this crew on the map, and never those of another', async () => {
    h.user = { id: 'u1' };
    h.crew = { id: 'c1' };
    h.sosList = [{ crewId: 'c1', userId: 'dani' }, { crewId: 'c2', userId: 'sam' }];
    render(<MapView />);
    await screen.findByTestId('crew-map');
    expect(h.crewMapProps.mock.calls.at(-1)![0].activeSosList).toEqual([{ crewId: 'c1', userId: 'dani' }]);
  });

  it('opens the caller of the SOS banner here, and on Crew when the call is not from the crew of this map', async () => {
    h.user = { id: 'u1' };
    h.crew = { id: 'c1' };
    h.sosList = [{ crewId: 'c1', userId: 'dani' }, { crewId: 'c2', userId: 'sam' }];
    h.search = { sos: 'dani' };
    const { unmount } = render(<MapView />);
    await screen.findByTestId('crew-map');
    expect(h.crewMapProps.mock.calls.at(-1)![0].focusSosUserId).toBe('dani');
    expect(h.navigate).not.toHaveBeenCalled();
    unmount();
    h.search = { sos: 'sam' };
    h.crewStatus = 'loading';
    h.crew = null;
    const { rerender } = render(<MapView />);
    await screen.findByTestId('crew-map');
    expect(h.navigate, 'the crew is not known yet').not.toHaveBeenCalled();
    h.crewStatus = 'ready';
    h.crew = { id: 'c1' };
    rerender(<MapView key="again" />);
    await screen.findByTestId('crew-map');
    expect(h.navigate).toHaveBeenCalledWith({ to: '/crew', search: { sos: 'sam' }, replace: true });
  });

  it('keeps the map and its dock on screen while the guide still loads', async () => {
    h.guide = {};
    render(<MapView />);
    const map = await screen.findByTestId('crew-map');
    expect(map).toBeVisible();
    expect(await screen.findByText('dock')).toBeVisible();
    expect(screen.queryByText(/Loading map/)).not.toBeInTheDocument();
    guideFile.arrive();
    expect(await screen.findByText('guide')).toBeVisible();
    expect(screen.getByTestId('crew-map')).toBe(map);
    expect(screen.queryByText('dock')).not.toBeInTheDocument();
  });

  it('shows one bar: the dock, or the guide in its place', async () => {
    guideFile.arrive();
    const { unmount } = render(<MapView />);
    expect(await screen.findByText('dock')).toBeInTheDocument();
    expect(screen.queryByText('guide')).not.toBeInTheDocument();
    unmount();
    h.guide = {};
    render(<MapView />);
    expect(await screen.findByText('guide')).toBeInTheDocument();
    expect(screen.queryByText('dock')).not.toBeInTheDocument();
  });

  it('shows the empty state when no festival is selected', () => {
    h.festival = null;
    render(<MapView />);
    expect(screen.getByText('No festival selected')).toBeInTheDocument();
    expect(screen.queryByTestId('crew-map')).not.toBeInTheDocument();
  });

  it('shows a loading status, not the empty state, while festivals load', () => {
    h.festival = null;
    h.loading = true;
    render(<MapView />);
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByText('No festival selected')).not.toBeInTheDocument();
  });

  it('shows the load error and a retry when the festival list failed', () => {
    h.festival = null;
    h.error = 'Network down';
    render(<MapView />);
    expect(screen.getByText("Couldn't load festivals")).toBeInTheDocument();
    expect(screen.getByText('Network down')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('shows an alert and a retry when meeting points fail to load', () => {
    h.user = { id: 'u1' };
    h.crew = { id: 'c1' };
    h.queryError = true;
    h.queryData = [];
    render(<MapView />);
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load meeting points.");
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(h.refetch).toHaveBeenCalled();
  });

  it('says it shows saved meeting points, not an error, when a refetch failed but data exists', () => {
    h.user = { id: 'u1' };
    h.crew = { id: 'c1' };
    h.queryError = true;
    render(<MapView />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('Showing your saved meeting points.')).toBeInTheDocument();
  });

  it('renders the map for a guest with no meeting points and no crew', async () => {
    render(<MapView />);
    expect(await screen.findByTestId('crew-map')).toBeInTheDocument();
    expect(h.crewMapProps.mock.calls[0]![0].meetingPoints).toHaveLength(0);
    // The crew tile of the dock says "Sign in" (mapDock.test.ts).
    expect(h.crewMapProps.mock.calls[0]![0].crewId).toBeNull();
    expect(h.setActiveCrew).not.toHaveBeenCalled();
  });

  it('selects a crew itself so a hard load of /map still gets live peers', async () => {
    h.user = { id: 'u1' };
    render(<MapView />);
    await screen.findByTestId('crew-map');
    expect(h.useActiveCrew).toHaveBeenCalled();
  });

  it('fetches meeting points under the shared cache key for a crew member', async () => {
    h.user = { id: 'u1' };
    h.crew = { id: 'c1' };
    render(<MapView />);
    await screen.findByTestId('crew-map');
    expect(h.useQuery).toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: ['meeting-points', 'c1'], enabled: true }),
    );
    expect(h.crewMapProps.mock.calls[0]![0].meetingPoints).toHaveLength(1);
    expect(h.setActiveCrew).toHaveBeenCalledWith('c1');
  });

  it('leaves a point that is over off the map, as Crew does', async () => {
    h.user = { id: 'u1' };
    h.crew = { id: 'c1' };
    h.queryData = [
      { id: 'over', label: 'Ferris wheel', expires_at: new Date(Date.now() - 60_000).toISOString() },
      { id: 'later', label: 'Gate', expires_at: new Date(Date.now() + 3_600_000).toISOString() },
    ];
    render(<MapView />);
    await screen.findByTestId('crew-map');
    expect(h.crewMapProps.mock.calls.at(-1)![0].meetingPoints).toEqual([expect.objectContaining({ id: 'later' })]);
  });

  it('passes focusStage to the map and clears the param when handled', async () => {
    h.search = { focusStage: 's1' };
    render(<MapView />);
    await screen.findByTestId('crew-map');
    const props = h.crewMapProps.mock.calls[0]![0];
    expect(props.focusPinId).toBe('s1');
    props.onFocusHandled();
    expect(h.navigate).toHaveBeenCalledWith({ to: '/map', search: {}, replace: true });
  });

  it('passes a null focusPinId without a focusStage', async () => {
    render(<MapView />);
    await screen.findByTestId('crew-map');
    expect(h.crewMapProps.mock.calls[0]![0].focusPinId).toBeNull();
  });

  it('has no in-page SOS control: the app shell owns the one SOS control', async () => {
    h.user = { id: 'u1' };
    h.crew = { id: 'c1' };
    render(<MapView />);
    await screen.findByTestId('crew-map');
    expect(screen.queryByRole('button', { name: /SOS/ })).not.toBeInTheDocument();
  });

  it('gives the whole page area to the map, with nothing under it', async () => {
    h.user = { id: 'u1' };
    h.crew = { id: 'c1' };
    const { container } = render(<MapView />);
    const map = await screen.findByTestId('crew-map');
    const page = container.querySelector('.map-page')!;
    expect(page.className).toContain('flex-1');
    expect([...page.children]).toEqual([map]);
  });

  it('hides crew layers and SOS when the crew belongs to another festival', async () => {
    h.user = { id: 'u1' };
    h.crew = null;
    h.otherFestival = 'Wasteland';
    render(<MapView />);
    await screen.findByTestId('crew-map');
    expect(h.crewMapProps.mock.calls[0]![0].meetingPoints).toHaveLength(0);
    expect(h.useQuery).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }));
    expect(screen.getByText(/Your crew is for Wasteland/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Lineup' })).toHaveAttribute('href', '/cards');
    expect(h.crewMapProps.mock.calls[0]![0].crewId).toBeNull();
  });

  it('keeps crew layers when the crew belongs to the selected festival', async () => {
    h.user = { id: 'u1' };
    h.crew = { id: 'c1', festivalId: 'f1' };
    render(<MapView />);
    await screen.findByTestId('crew-map');
    expect(h.crewMapProps.mock.calls[0]![0].meetingPoints).toHaveLength(1);
  });

  it('has one visible heading of level 1 in every state', async () => {
    const { unmount } = render(<MapView />);
    await screen.findByTestId('crew-map');
    expect(screen.getByRole('heading', { name: 'Fest', level: 1 })).not.toHaveClass('sr-only');
    unmount();
    h.festival = null;
    render(<MapView />);
    expect(screen.getByRole('heading', { name: 'Map', level: 1 })).not.toHaveClass('sr-only');
  });
});
