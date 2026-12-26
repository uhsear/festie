import { Profiler } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render as plainRender, screen, fireEvent, within, act, waitFor } from '@testing-library/react';
import { IsRestoringProvider, QueryClientProvider } from '@tanstack/react-query';
import { createTestQueryClient, renderWithQueryClient } from '../test-utils';
import { useLiveLocationStore } from '@festie/shared/stores/liveLocationStore';

// CrewView reads tab badge counts via react-query, so renders need a client.
const render = (ui: React.ReactElement) => renderWithQueryClient(ui);

// Mock dependencies
const mockNavigate = vi.fn().mockResolvedValue(undefined);
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mockNavigate,
  useSearch: () => h.search,
  Link: ({ to, children, ...rest }: { to: string; children: React.ReactNode; [k: string]: unknown }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

// Shared mutable state object used by all store selectors
const storeState: Record<string, unknown> = {};

// Last props each PromptDialog received, keyed by title, plus the toast spy.
const h = vi.hoisted(() => ({
  prompts: {} as Record<string, { description?: string; placeholder?: string; maxLength?: number; defaultValue?: string; parsePaste?: unknown; error?: string; onInputChange?: () => void; onConfirm: (v: string) => void }>,
  toast: vi.fn(),
  search: {} as Record<string, unknown>,
  status: undefined as string | undefined,
  loadError: null as string | null,
  stale: false,
  ended: false,
  endedFor: undefined as unknown,
  isAdmin: false,
  adminOpen: false,
  chunks: [] as string[],
  retry: vi.fn(),
  confirms: {} as Record<string, { open: boolean; description?: string; onConfirm: () => void }>,
  plan: { balances: [] as { userId: string; balance: number }[], settlements: [], currency: 'USD' },
  handOver: null as null | { open: boolean; notice?: string; candidates: { userId: string }[]; onConfirm: (id: string) => void },
  members: null as null | { onLeaveCrew?: () => void; onDeleteCrew?: () => void; onKick?: (m: unknown) => void },
}));

vi.mock('@festie/shared/stores', () => ({
  useCrewStore: vi.fn((sel: (s: Record<string, unknown>) => unknown) => sel(storeState)),
  useAuthStore: vi.fn((sel: (s: Record<string, unknown>) => unknown) => sel(storeState)),
  useFestivalStore: vi.fn((sel: (s: Record<string, unknown>) => unknown) => sel(storeState)),
  useFestivalDataStore: vi.fn((sel: (s: Record<string, unknown>) => unknown) => sel(storeState)),
  useUIStore: vi.fn((sel: (s: Record<string, unknown>) => unknown) => sel(storeState)),
}));


vi.mock('../components/features/CrewSelector', () => ({
  default: () => <div data-testid="crew-selector" />,
}));

// Guests get the in-place teaser instead of a redirect; stub it here.
vi.mock('../components/features/GuestTeaser', () => ({
  default: ({ mode }: { mode: string }) => <div data-testid="guest-teaser">{mode}</div>,
}));

vi.mock('../components/ui/EmptyState', () => ({
  default: ({
    title,
    description,
    cta,
    secondaryCta,
  }: {
    title: string;
    description?: string;
    cta?: { label: string; onClick: () => void };
    secondaryCta?: { label: string; onClick: () => void };
  }) => (
    <div data-testid="empty-state">
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {cta && <button onClick={cta.onClick}>{cta.label}</button>}
      {secondaryCta && <button onClick={secondaryCta.onClick}>{secondaryCta.label}</button>}
    </div>
  ),
}));

vi.mock('../components/ui/Button', () => ({
  default: ({
    children,
    onClick,
    ...rest
  }: {
    children: React.ReactNode;
    onClick?: () => void;
    [k: string]: unknown;
  }) => (
    <button onClick={onClick} {...rest}>
      {children}
    </button>
  ),
}));

vi.mock('../components/crew/HomeBaseCard', () => ({
  default: ({ isOwner }: { isOwner: boolean }) => <div data-testid="home-base-card" data-can-edit={isOwner} />,
}));

vi.mock('../components/crew/CrewTotemCard', () => ({
  default: ({ totemName }: { totemName: string | null }) => <div data-testid="crew-totem-card">{totemName}</div>,
}));

vi.mock('../components/features/FreshnessChip', () => ({
  default: () => <div data-testid="freshness-chip" />,
}));

vi.mock('../components/ui/skeletons/CrewSkeleton', () => ({
  default: ({ withSelector }: { withSelector?: boolean }) => (
    <div data-testid="crew-skeleton" data-with-selector={String(withSelector ?? true)} />
  ),
}));

vi.mock('@festie/shared/hooks', () => ({
  useActiveCrew: () => ({
    status: h.status ?? (storeState.activeCrew ? 'ready' : 'none'),
    error: h.loadError,
    stale: h.stale,
    retry: h.retry,
  }),
  useFestivalReadOnly: () => false,
  useFestivalEnded: (crew: unknown) => {
    h.endedFor = crew;
    return h.ended;
  },
}));

vi.mock('../components/crew/CrewFacesRow', () => ({ default: () => <div data-testid="crew-faces" /> }));

vi.mock('../components/crew/CrewInviteBar', () => ({
  default: ({ inviteCode }: { inviteCode: string }) => <div data-testid="crew-invite-bar">{inviteCode}</div>,
}));

vi.mock('../components/crew/CrewTabBar', () => ({
  default: ({ activeTab, onTabChange }: { activeTab: string; onTabChange: (t: string) => void }) => (
    <div data-testid="crew-tab-bar" data-active={activeTab}>
      <button onClick={() => onTabChange('money')}>Money</button>
    </div>
  ),
}));

// CrewTabContent stays real; stub only the tab bodies it composes.
vi.mock('../components/crew/MembersTab', () => ({
  default: (props: NonNullable<typeof h.members> & { tail?: React.ReactNode }) => {
    h.members = props;
    return <div data-testid="MembersTab">{props.tail}</div>;
  },
}));
vi.mock('../components/crew/CreateCrewDialog', () => ({
  default: ({ open }: { open: boolean }) => (open ? <div data-testid="create-crew-dialog" /> : null),
}));
vi.mock('../components/crew/HandOverDialog', () => ({
  default: (props: NonNullable<typeof h.handOver>) => {
    h.handOver = props;
    return props.open ? <div data-testid="handover-dialog" /> : null;
  },
}));
vi.mock('@festie/shared/services', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@festie/shared/services')>()),
  fetchCrewSettlementPlan: vi.fn(async () => h.plan),
}));
vi.mock('../components/crew/MeetingPointsTab', () => ({
  default: ({ lead, tail }: { lead?: React.ReactNode; tail?: React.ReactNode }) => (
    <div data-testid="MeetingPointsTab">
      {lead}
      {tail}
    </div>
  ),
}));
vi.mock('../components/crew/PollsTab', () => ({ default: () => <div data-testid="PollsTab" /> }));
vi.mock('../components/crew/PackingTab', () => ({ default: () => <div data-testid="PackingTab" /> }));
vi.mock('../components/crew/RidesTab', () => ({ default: () => <div data-testid="RidesTab" /> }));
vi.mock('../components/crew/ExpensesTab', () => ({ default: () => <div data-testid="ExpensesTab" /> }));
vi.mock('../components/crew/ActivityTab', () => ({ default: () => <div data-testid="ActivityTab" /> }));

vi.mock('../components/crew/ReformCrewButton', () => ({
  default: () => <div data-testid="reform-crew-button" />,
}));

vi.mock('../components/crew/useCrewAdmin', () => ({
  useCrewAdmin: vi.fn(() => ({
    isAdmin: h.isAdmin,
    adminOpen: h.adminOpen,
    setAdminOpen: vi.fn(),
    adminAddBusy: false,
    submitForceAdd: vi.fn(),
    handleForceAdd: vi.fn(),
  })),
}));

vi.mock('../lib/toastContext', () => ({
  useToast: vi.fn(() => ({ toast: h.toast, toastError: vi.fn() })),
}));


vi.mock('../components/ui/PromptDialog', () => ({
  default: (props: { open: boolean; title: string } & (typeof h.prompts)[string]) => {
    h.prompts[props.title] = props;
    return props.open ? <div data-testid="prompt-open">{props.title}</div> : null;
  },
}));

vi.mock('../components/admin/UserPickerDialog', () => ({
  default: ({ open, title }: { open: boolean; title: string }) => (open ? <div data-testid="user-picker">{title}</div> : null),
}));

vi.mock('../components/crew/JoinCrewSheet', () => ({
  default: ({ code, onTryAnother }: { code: string | null; onTryAnother: () => void }) =>
    code ? (
      <div data-testid="join-sheet">
        {code}
        <button onClick={onTryAnother}>Type an invite code</button>
      </div>
    ) : null,
}));

vi.mock('../components/ui/ConfirmDialog', () => ({
  default: (props: { open: boolean; title: string; description?: string; onConfirm: () => void }) => {
    h.confirms[props.title] = props;
    return null;
  },
}));

vi.mock('../components/layout/RouteErrorBoundary', () => ({
  RenderErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('lucide-react', () => ({
  Users: () => <span data-testid="users-icon" />,
  Pencil: () => <span data-testid="pencil-icon" />,
  Columns3: () => <span data-testid="columns-icon" />,
  CalendarClock: () => <span data-testid="calendar-clock-icon" />,
  ChevronRight: () => <span data-testid="chevron-right-icon" />,
  Trash2: () => <span data-testid="trash-icon" />,
  LogOut: () => <span data-testid="logout-icon" />,
  // CrewPhotosCard (M6 crew photo wall) icons.
  Images: () => <span data-testid="images-icon" />,
  X: () => <span data-testid="x-icon" />,
  ExternalLink: () => <span data-testid="external-link-icon" />,
  Plus: () => <span data-testid="plus-icon" />,
}));

import CrewView from './crew';

function setStoreState(overrides: Record<string, unknown> = {}) {
  Object.keys(storeState).forEach((k) => delete storeState[k]);
  Object.assign(storeState, {
    user: { id: 'u1', username: 'testuser' },
    crews: [],
    activeCrew: null,
    selectCrew: vi.fn().mockResolvedValue(undefined),
    createCrew: vi.fn().mockResolvedValue(undefined),
    joinByCode: vi.fn().mockResolvedValue(undefined),
    reformCrew: vi.fn().mockResolvedValue(undefined),
    handOverAndLeave: vi.fn().mockResolvedValue('left'),
    kickMember: vi.fn().mockResolvedValue(undefined),
    updateCrew: vi.fn().mockResolvedValue(undefined),
    markCrewBadgeSeen: vi.fn(),
    currentFestival: { id: 'f1', name: 'Bonnaroo' },
    // useFestivalDataStore selectors (ReformCrewButton)
    festivals: [],
    loadFestivals: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  });
}

describe('CrewView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.search = {};
    h.plan = { balances: [], settlements: [], currency: 'USD' };
    h.status = undefined;
    h.loadError = null;
    h.stale = false;
    h.ended = false;
    h.isAdmin = false;
    h.adminOpen = false;
    h.chunks = [];
    h.confirms = {};
    h.handOver = null;
    h.members = null;
    useLiveLocationStore.setState({ activeSosList: [] });
    setStoreState();
  });

  it('adds the waiting rows only after the saved lists are back, or it would keep those out', async () => {
    const write = { clientId: 'POST:/crews/c1/polls:1', type: 'api', url: '/crews/c1/polls', method: 'POST', body: { question: 'Q', options: ['A', 'B'] }, status: 'pending', createdAt: Date.now() };
    localStorage.setItem('festie-offline-queue', JSON.stringify([write]));
    const client = createTestQueryClient();
    const page = (restoring: boolean) => (
      <QueryClientProvider client={client}>
        <IsRestoringProvider value={restoring}>
          <CrewView />
        </IsRestoringProvider>
      </QueryClientProvider>
    );
    try {
      const { rerender } = plainRender(page(true));
      await act(() => new Promise((r) => setTimeout(r, 20)));
      expect(client.getQueryData(['polls', 'c1'])).toBeUndefined();
      rerender(page(false));
      await waitFor(() => expect(client.getQueryData(['polls', 'c1'])).toHaveLength(1));
    } finally {
      localStorage.removeItem('festie-offline-queue');
    }
  });

  it('renders the guest teaser when no user', () => {
    setStoreState({ user: null });
    render(<CrewView />);
    // Guests see <GuestTeaser mode="crew"/> in place of the crew UI.
    expect(screen.getByTestId('guest-teaser')).toHaveTextContent('crew');
  });

  it('?start=create opens the create dialog for a signed-in user and clears the param', () => {
    h.search = { start: 'create', tab: 'plan' };
    render(<CrewView />);
    expect(screen.getByTestId('create-crew-dialog')).toBeInTheDocument();
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    const { search } = mockNavigate.mock.calls[0]![0] as { search: (prev: Record<string, unknown>) => Record<string, unknown> };
    expect(search({ start: 'create', tab: 'plan' })).toEqual({ start: undefined, tab: 'plan' });
  });

  it('?start=join opens the Join crew prompt', () => {
    h.search = { start: 'join' };
    render(<CrewView />);
    expect(screen.getByText('Join crew')).toBeInTheDocument();
  });

  it('?start=create opens nothing for a guest', () => {
    h.search = { start: 'create' };
    setStoreState({ user: null });
    render(<CrewView />);
    expect(screen.queryByTestId('create-crew-dialog')).not.toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('renders empty state when no crews and no active crew', () => {
    setStoreState({ crews: [], activeCrew: null });
    render(<CrewView />);
    expect(screen.getByTestId('empty-state')).toBeInTheDocument();
    expect(screen.getByText('No crew yet')).toBeInTheDocument();
    expect(screen.getByText(/Make a crew, or join one with a code/)).toBeInTheDocument();
  });

  it('renders the skeleton while the crew loads', () => {
    h.status = 'loading';
    render(<CrewView />);
    expect(screen.getByTestId('crew-skeleton')).toBeInTheDocument();
    expect(screen.queryByText('No crew yet')).not.toBeInTheDocument();
  });

  it('reserves the 66 px selector slot with a placeholder while the crew loads and no selector exists yet', () => {
    h.status = 'loading';
    render(<CrewView />);
    const placeholder = screen.getByTestId('crew-selector-skeleton');
    expect(placeholder).toHaveClass('h-[66px]');
    expect(placeholder.parentElement).toHaveClass('min-h-[66px]');
    expect(screen.getByTestId('crew-skeleton')).toHaveAttribute('data-with-selector', 'false');
  });

  it('keeps the real selector in the reserved slot while the crew loads, with no second placeholder', () => {
    h.status = 'loading';
    setStoreState({ crews: [{ id: 'c1', name: 'Crew' }], activeCrew: null });
    render(<CrewView />);
    expect(screen.queryByTestId('crew-selector-skeleton')).not.toBeInTheDocument();
    expect(screen.getByTestId('crew-selector').parentElement).toHaveClass('min-h-[66px]');
    expect(screen.getByTestId('crew-skeleton')).toHaveAttribute('data-with-selector', 'false');
  });

  it('does not reserve the selector slot once loading ends', () => {
    h.status = 'none';
    render(<CrewView />);
    expect(screen.queryByTestId('crew-selector-skeleton')).not.toBeInTheDocument();
  });

  it('renders a Try again card on error and retries', () => {
    h.status = 'error';
    render(<CrewView />);
    expect(screen.getByText("Couldn't load your crew")).toBeInTheDocument();
    expect(screen.queryByText('No crew yet')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(h.retry).toHaveBeenCalledTimes(1);
  });

  it('prints the hook error on the load-error card, not the store error', () => {
    h.status = 'error';
    h.loadError = "You're offline. Check your connection and try again.";
    setStoreState({ error: 'Invalid invite code' });
    render(<CrewView />);
    expect(screen.getByText(h.loadError)).toBeInTheDocument();
    expect(screen.queryByText('Invalid invite code')).not.toBeInTheDocument();
  });

  it('shows the saved-data note with Retry above the tabs when a cached crew fails to refresh', () => {
    h.stale = true;
    ownerCrew([me]);
    render(<CrewView />);
    expect(screen.getByText(/Showing saved data/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(h.retry).toHaveBeenCalled();
  });

  it('shows Create crew and Join with code inside the empty state and opens their prompts', () => {
    setStoreState({ crews: [], activeCrew: null });
    render(<CrewView />);
    const empty = screen.getByTestId('empty-state');
    fireEvent.click(within(empty).getByText('Create crew'));
    expect(screen.getByTestId('create-crew-dialog')).toBeInTheDocument();
    fireEvent.click(within(empty).getByText('Join with code'));
    expect(screen.getByText('Join crew')).toBeInTheDocument();
  });

  it('join-by-code prompt asks for a 6-character code and offers Paste', () => {
    render(<CrewView />);
    const join = h.prompts['Join crew']!;
    expect(join.description).toBe('Type the 6-character code, or paste the invite link.');
    expect(join.placeholder).toBe('e.g. K7XQ2M');
    expect(join.maxLength).toBe(64);
    expect(join.parsePaste).toBeTypeOf('function');
    expect(JSON.stringify(join)).not.toMatch(/6-letter|A1B2C3/);
  });

  it('a pasted invite link opens the join sheet for its code', async () => {
    render(<CrewView />);
    act(() => h.prompts['Join crew']!.onConfirm('https://festie.us/join/k7xq2m'));
    expect(await screen.findByTestId('join-sheet')).toHaveTextContent('K7XQ2M');
    expect(storeState.joinByCode).not.toHaveBeenCalled();
  });

  it('goes back from the invite sheet to the prompt with the typed code kept, and a fresh open starts empty', async () => {
    render(<CrewView />);
    act(() => h.prompts['Join crew']!.onConfirm('zzzzz9'));
    fireEvent.click(await screen.findByText('Type an invite code'));
    expect(screen.queryByTestId('join-sheet')).not.toBeInTheDocument();
    expect(screen.getByTestId('prompt-open')).toHaveTextContent('Join crew');
    expect(h.prompts['Join crew']!.defaultValue).toBe('ZZZZZ9');
    fireEvent.click(screen.getByText('Join with code'));
    expect(h.prompts['Join crew']!.defaultValue).toBe('');
  });

  it('says so when the join sheet cannot load, so the typed code does not just vanish', async () => {
    vi.resetModules();
    vi.doMock('../components/crew/JoinCrewSheet', () => {
      throw new Error('chunk failed');
    });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { default: FreshCrewView } = await import('./crew');
    render(<FreshCrewView />);
    act(() => h.prompts['Join crew']!.onConfirm('K7XQ2M'));
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith("Couldn't open that invite. Try again.", 'error'));
    logged.mockRestore();
  });

  it('opens the user picker for a site admin who adds a member', async () => {
    h.adminOpen = true;
    ownerCrew([me]);
    render(<CrewView />);
    expect(await screen.findByTestId('user-picker')).toHaveTextContent('Add a member to Squad');
  });

  it('an unparseable code shows an inline field error, clears on edit, and opens no sheet', () => {
    render(<CrewView />);
    act(() => h.prompts['Join crew']!.onConfirm('not a code'));
    expect(h.prompts['Join crew']!.error).toBe("That code doesn't look right. Codes have 6 letters and numbers.");
    expect(h.toast).not.toHaveBeenCalled();
    act(() => h.prompts['Join crew']!.onInputChange!());
    expect(h.prompts['Join crew']!.error).toBeUndefined();
    expect(screen.queryByTestId('join-sheet')).not.toBeInTheDocument();
  });

  it('renders crew content when active crew is set', () => {
    setStoreState({
      crews: [{ id: 'c1', name: 'Squad', owner: 'u1' }],
      activeCrew: {
        id: 'c1',
        name: 'Squad',
        inviteCode: 'ABC123',
        owner: 'u1',
        members: [{ userId: 'u1', role: 'owner', username: 'testuser' }],
      },
    });
    render(<CrewView />);
    expect(screen.getByTestId('home-base-card')).toBeInTheDocument();
    expect(screen.getByTestId('crew-invite-bar')).toBeInTheDocument();
    expect(screen.getByTestId('crew-tab-bar')).toBeInTheDocument();
    expect(screen.getByRole('tabpanel')).toBeInTheDocument();
    expect(screen.queryByTestId('last-synced-badge')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Squad' })).toBeInTheDocument();
  });

  it('renders crew selector when crews exist', () => {
    setStoreState({
      crews: [{ id: 'c1', name: 'Squad', owner: 'u1' }],
      activeCrew: {
        id: 'c1',
        name: 'Squad',
        owner: 'u1',
        members: [{ userId: 'u1', role: 'owner', username: 'testuser' }],
      },
    });
    render(<CrewView />);
    expect(screen.getByTestId('crew-selector')).toBeInTheDocument();
  });

  const crewWithActive = () =>
    setStoreState({
      crews: [{ id: 'c1', name: 'Squad', owner: 'u1' }],
      activeCrew: { id: 'c1', name: 'Squad', inviteCode: 'ABC123', owner: 'u1', members: [] },
    });

  it('selects Find when the URL has no tab', () => {
    crewWithActive();
    render(<CrewView />);
    expect(screen.getByTestId('crew-tab-bar')).toHaveAttribute('data-active', 'find');
    expect(screen.getByTestId('MeetingPointsTab')).toBeInTheDocument();
    expect(screen.queryByText('Crew plan')).not.toBeInTheDocument();
  });

  it("stops offering an empty Home Base once the crew's festival is over, but keeps a set one editable", () => {
    const crew = { id: 'c1', name: 'Squad', festivalId: 'f1', owner: 'u1', members: [] };
    const canEdit = (activeCrew: object, ended: boolean) => {
      h.ended = ended;
      setStoreState({ crews: [crew], activeCrew });
      const { unmount } = render(<CrewView />);
      const answer = screen.getByTestId('home-base-card').dataset.canEdit;
      expect(h.endedFor).toBe(activeCrew);
      unmount();
      return answer;
    };
    expect(canEdit(crew, false)).toBe('true');
    expect(canEdit(crew, true)).toBe('false');
    expect(canEdit({ ...crew, homeBaseLocation: 'Camp' }, true)).toBe('true');
  });

  it('has no in-page SOS control: the app shell owns the one SOS control', () => {
    crewWithActive();
    for (const tab of [undefined, 'money']) {
      h.search = tab ? { tab } : {};
      const { unmount } = render(<CrewView />);
      expect(screen.queryByTestId('sos-raise')).not.toBeInTheDocument();
      unmount();
    }
  });

  it('marks open polls seen when the Plan tab shows loaded polls', () => {
    h.search = { tab: 'plan' };
    crewWithActive();
    const client = createTestQueryClient({ queries: { retry: false, staleTime: Infinity } });
    const crewId = (storeState.activeCrew as { id: string }).id;
    client.setQueryData(['polls', crewId], [{ id: 'p1', closed: false }, { id: 'p2', closed: true }]);
    renderWithQueryClient(<CrewView />, client);
    expect(storeState.markCrewBadgeSeen).toHaveBeenCalledWith(crewId, { pollIds: ['p1'] });
  });

  it.each([
    [0, 0],
    [-7.25, -725],
  ])('marks my balance of %s seen on the Money tab', (balance, cents) => {
    h.search = { tab: 'money' };
    crewWithActive();
    const client = createTestQueryClient({ queries: { retry: false, staleTime: Infinity } });
    client.setQueryData(['expense-balances', 'c1'], [{ userId: 'u1', balance }]);
    renderWithQueryClient(<CrewView />, client);
    expect(storeState.markCrewBadgeSeen).toHaveBeenCalledWith('c1', { balanceCents: cents });
  });

  it('does not re-render the page on a crewmate vote', async () => {
    h.search = { tab: 'find' };
    crewWithActive();
    const client = createTestQueryClient({ queries: { retry: false, staleTime: Infinity } });
    const poll = { id: 'p1', closed: false, votes: [] as { user_id: string }[] };
    client.setQueryData(['polls', 'c1'], [poll]);
    client.setQueryData(['expense-balances', 'c1'], [{ userId: 'u1', balance: 0 }]);
    const onRender = vi.fn();
    renderWithQueryClient(
      <Profiler id="crew" onRender={onRender}>
        <CrewView />
      </Profiler>,
      client,
    );
    const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
    await settle();
    onRender.mockClear();
    client.setQueryData(['polls', 'c1'], [{ ...poll, votes: [{ user_id: 'u2' }] }]);
    await settle();
    expect(onRender).not.toHaveBeenCalled();
  });

  it('shows the plan links and Polls heading on the Plan tab, not in the setup footer', () => {
    h.search = { tab: 'plan' };
    crewWithActive();
    render(<CrewView />);
    const panel = screen.getByRole('tabpanel');
    expect(within(panel).getByText('Crew plan')).toBeInTheDocument();
    expect(within(panel).getByText('Compare schedules')).toBeInTheDocument();
    expect(within(panel).getByRole('heading', { name: 'Polls' })).toBeInTheDocument();
    expect(document.querySelector('[aria-labelledby="crew-setup-heading"]')).toBeNull();
  });

  it('prints the crew once: the switcher is the title and there is no second avatar stack', () => {
    crewWithActive();
    render(<CrewView />);
    expect(screen.getAllByTestId('crew-selector')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /See all \d+ members/ })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveClass('sr-only');
  });

  it('puts the tab bar directly under the header, before the faces, chips and invite rows', () => {
    ownerCrew([me, bob]);
    render(<CrewView />);
    const tabs = screen.getByTestId('crew-tab-bar');
    const faces = screen.getByTestId('crew-faces');
    expect(tabs.compareDocumentPosition(faces) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const row = document.querySelector('.crew-content')!.firstElementChild!;
    expect(row.firstElementChild).toContainElement(tabs);
    expect(row).toContainElement(screen.getByTestId('freshness-chip'));
  });

  it.each([
    ['an open crew', undefined, true],
    ['a loading crew', 'loading', true],
    ['no crew', 'none', false],
    ['a crew that is being joined', 'joining', false],
    ['a crew that did not load', 'error', false],
  ])('widens the page for %s only when it has two panes to fill it', (_name, status, wide) => {
    if (status) h.status = status;
    else ownerCrew([me, bob]);
    render(<CrewView />);
    const page = document.querySelector('.crew-page')!;
    expect(page).toHaveClass('max-w-[600px]');
    expect(page.classList.contains('lg:max-w-6xl')).toBe(wide);
  });

  it('puts the tab in the URL when a tab is clicked', () => {
    crewWithActive();
    render(<CrewView />);
    fireEvent.click(screen.getByRole('button', { name: 'Money' }));
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/crew', search: { tab: 'money' }, replace: true });
  });

  it('an SOS link opens Find even when a tab is set', () => {
    h.search = { tab: 'money', sos: 'u2' };
    crewWithActive();
    render(<CrewView />);
    expect(screen.getByTestId('crew-tab-bar')).toHaveAttribute('data-active', 'find');
  });

  const ownerCrew = (members: Array<Record<string, unknown>>) =>
    setStoreState({
      crews: [{ id: 'c1', name: 'Squad', owner: 'u1' }],
      activeCrew: { id: 'c1', name: 'Squad', inviteCode: 'ABC123', owner: 'u1', members },
    });
  const me = { userId: 'u1', role: 'owner', username: 'testuser' };
  const bob = { userId: 'u2', role: 'member', username: 'bob', name: 'Bob' };

  it('owner leave with other members opens the hand-over dialog', () => {
    h.search = { tab: 'members' };
    ownerCrew([me, bob]);
    render(<CrewView />);
    act(() => h.members!.onLeaveCrew!());
    expect(screen.getByTestId('handover-dialog')).toBeInTheDocument();
    expect(h.handOver!.candidates.map((c) => c.userId)).toEqual(['u2']);
    expect(h.confirms['Leave crew']!.open).toBe(false);
  });

  it('solo owner leave opens the delete confirm', () => {
    h.search = { tab: 'members' };
    ownerCrew([me]);
    render(<CrewView />);
    act(() => h.members!.onLeaveCrew!());
    expect(screen.queryByTestId('handover-dialog')).not.toBeInTheDocument();
    expect(h.confirms['Delete crew']!.open).toBe(true);
  });

  it('a member leave opens the leave confirm', () => {
    h.search = { tab: 'members' };
    setStoreState({
      user: { id: 'u2', username: 'bob' },
      crews: [{ id: 'c1', name: 'Squad', owner: 'u1' }],
      activeCrew: { id: 'c1', name: 'Squad', owner: 'u1', members: [me, bob] },
    });
    render(<CrewView />);
    act(() => h.members!.onLeaveCrew!());
    expect(h.confirms['Leave crew']!.open).toBe(true);
  });

  it('hand-over confirm leaves and toasts the new owner', async () => {
    h.search = { tab: 'members' };
    ownerCrew([me, bob]);
    render(<CrewView />);
    await act(async () => h.handOver!.onConfirm('u2'));
    expect(storeState.handOverAndLeave).toHaveBeenCalledWith('c1', 'u2');
    expect(h.toast).toHaveBeenCalledWith('You left Squad. Bob owns it now.', 'success');
  });

  it('kick confirm spells out the net amount removing forgives', async () => {
    h.search = { tab: 'members' };
    h.plan.balances = [{ userId: 'u2', balance: -12.4 }];
    ownerCrew([me, bob]);
    render(<CrewView />);
    act(() => h.members!.onKick!(bob));
    await waitFor(() =>
      expect(h.confirms['Remove member']!.description).toContain(
        "Bob still owes $12.40. Removing forgives this, and the crew's balances change.",
      ),
    );
  });

  it('kick confirm adds nothing when the net balance is zero', async () => {
    h.search = { tab: 'members' };
    h.plan.balances = [{ userId: 'u2', balance: 0 }];
    ownerCrew([me, bob]);
    render(<CrewView />);
    act(() => h.members!.onKick!(bob));
    await waitFor(() => expect(h.confirms['Remove member']!.open).toBe(true));
    expect(h.confirms['Remove member']!.description).not.toContain('forgives');
  });

  it('member leave confirm says what leaving forgives', async () => {
    h.search = { tab: 'members' };
    h.plan.balances = [{ userId: 'u2', balance: -5 }];
    setStoreState({
      user: { id: 'u2', username: 'bob' },
      crews: [{ id: 'c1', name: 'Squad', owner: 'u1' }],
      activeCrew: { id: 'c1', name: 'Squad', owner: 'u1', members: [me, bob] },
    });
    render(<CrewView />);
    act(() => h.members!.onLeaveCrew!());
    await waitFor(() =>
      expect(h.confirms['Leave crew']!.description).toContain(
        "You still owe $5.00. Leaving forgives this, and the crew's balances change.",
      ),
    );
  });

  it('hand-over sheet carries the leaving owner net notice', async () => {
    h.search = { tab: 'members' };
    h.plan.balances = [{ userId: 'u1', balance: 7.5 }];
    ownerCrew([me, bob]);
    render(<CrewView />);
    act(() => h.members!.onLeaveCrew!());
    await waitFor(() =>
      expect(h.handOver!.notice).toBe(
        "You are still owed $7.50. Leaving forgives this, and the crew's balances change.",
      ),
    );
  });

  it('delete confirm states the crew-wide total and that every balance is cleared', async () => {
    h.search = { tab: 'members' };
    h.plan.balances = [
      { userId: 'u1', balance: 20 },
      { userId: 'u2', balance: -20 },
    ];
    ownerCrew([me]);
    render(<CrewView />);
    act(() => h.members!.onLeaveCrew!());
    await waitFor(() =>
      expect(h.confirms['Delete crew']!.description).toContain(
        "The crew has $20.00 unsettled. Deleting the crew clears every member's balance.",
      ),
    );
  });

  it('kick success shows the Removed toast', async () => {
    h.search = { tab: 'members' };
    ownerCrew([me, bob]);
    render(<CrewView />);
    act(() => h.members!.onKick!(bob));
    await act(async () => h.confirms['Remove member']!.onConfirm());
    expect(storeState.kickMember).toHaveBeenCalledWith('c1', 'u2');
    expect(h.toast).toHaveBeenCalledWith('Removed Bob', 'success');
  });

  it('shows the invite card for a one-member crew and hides it for two', () => {
    ownerCrew([me]);
    const { unmount } = render(<CrewView />);
    expect(screen.getByText('Invite your crew')).toBeInTheDocument();
    expect(screen.getAllByTestId('crew-invite-bar')).toHaveLength(1);
    unmount();
    h.search = { tab: 'members' };
    ownerCrew([me, bob]);
    render(<CrewView />);
    expect(screen.queryByText('Invite your crew')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('crew-invite-bar')).toHaveLength(1);
  });

  it('leads the Find tab of a multi-member crew with the faces row and keeps the setup block off it', () => {
    ownerCrew([me, bob]);
    render(<CrewView />);
    const faces = screen.getByTestId('crew-faces');
    expect(screen.getByRole('tabpanel').querySelector(':scope > div')!.firstElementChild).toBe(faces);
    expect(screen.queryByTestId('crew-invite-bar')).not.toBeInTheDocument();
  });

  it('shows the photo album card on the Find tab and not under Members', () => {
    ownerCrew([me, bob]);
    const find = render(<CrewView />);
    expect(within(screen.getByRole('tabpanel')).getByText('Add a shared photo album')).toBeInTheDocument();
    find.unmount();
    h.search = { tab: 'members' };
    render(<CrewView />);
    expect(screen.queryByText('Add a shared photo album')).not.toBeInTheDocument();
  });

  it('puts the setup block and invite bar on the Members tab, inside the tab panel', () => {
    h.search = { tab: 'members' };
    ownerCrew([me, bob]);
    render(<CrewView />);
    expect(within(screen.getByRole('tabpanel')).getByTestId('crew-invite-bar')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Invite and setup' })).toBeInTheDocument();
  });

  it('offers the invite bar on the Members tab of a solo crew', () => {
    h.search = { tab: 'members' };
    ownerCrew([me]);
    render(<CrewView />);
    expect(within(screen.getByRole('tabpanel')).getByTestId('crew-invite-bar')).toBeInTheDocument();
  });

  it('keeps the faces row and invite card off the other tabs', () => {
    h.search = { tab: 'money' };
    ownerCrew([me]);
    render(<CrewView />);
    expect(screen.queryByTestId('crew-faces')).not.toBeInTheDocument();
    expect(screen.queryByText('Invite your crew')).not.toBeInTheDocument();
  });

  // A dialog chunk loads once per module, so each case needs a fresh route. These stay last: doMock outlives its test.
  describe('dialog chunks', () => {
    const renderFresh = async () => {
      vi.resetModules();
      vi.doMock('../components/crew/JoinCrewSheet', () => {
        h.chunks.push('join');
        return { default: () => null };
      });
      vi.doMock('../components/admin/UserPickerDialog', () => {
        h.chunks.push('picker');
        return { default: () => null };
      });
      const { default: FreshCrewView } = await import('./crew');
      render(<FreshCrewView />);
      await act(() => vi.dynamicImportSettled());
    };

    it('loads the join sheet when the Join prompt opens, before a code is confirmed', async () => {
      await renderFresh();
      expect(h.chunks).toEqual([]);
      fireEvent.click(screen.getByText('Join with code'));
      await act(() => vi.dynamicImportSettled());
      expect(h.chunks).toEqual(['join']);
    });

    it.each([
      ['loads the user picker for a site admin on Members, before Add member is pressed', true, 'members', ['picker']],
      ['does not load the user picker for other people on Members', false, 'members', []],
      ['does not load the user picker for a site admin on another tab', true, 'money', []],
    ])('%s', async (_name, isAdmin, tab, chunks) => {
      h.isAdmin = isAdmin;
      h.search = { tab };
      ownerCrew([me]);
      await renderFresh();
      expect(h.chunks).toEqual(chunks);
    });
  });
});
