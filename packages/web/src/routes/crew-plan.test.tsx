import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

// ── State the mocks read from (mutated per test) ───────────────────────────
const authState: Record<string, unknown> = { user: { id: 'u-me' } };
const crewState: Record<string, unknown> = {};
const festivalState: Record<string, unknown> = {};
const setDetailSet = vi.fn();
const uiState: Record<string, unknown> = { offlineMode: false, pendingSync: 0, setDetailSet };

const activeCrew = { status: 'ready', crew: null as unknown, festivalName: 'Forbidden Kingdom' as string | null, hasCrews: false, retry: vi.fn() };
const hubState: Record<string, unknown> = {};
const savePick = vi.fn((..._a: unknown[]) => Promise.resolve());
const removePick = vi.fn((..._a: unknown[]) => Promise.resolve());
const toastUndo = vi.fn();
const toastError = vi.fn();
const navigate = vi.fn(() => Promise.resolve());

vi.mock('@festie/shared/stores', () => ({
  useAuthStore: vi.fn((sel: (s: Record<string, unknown>) => unknown) => sel(authState)),
  useCrewStore: vi.fn((sel: (s: Record<string, unknown>) => unknown) => sel(crewState)),
  useFestivalStore: vi.fn((sel: (s: Record<string, unknown>) => unknown) => sel(festivalState)),
}));

// The store the real useCrewPickAdd reads.
vi.mock('@festie/shared/stores/festivalStore', () => ({
  useFestivalStore: {
    getState: () => ({
      ...festivalState,
      savePick: (r: { festivalId: string; setId: string; priority: string }) => savePick(r.festivalId, r.setId, r.priority),
      removePick,
    }),
  },
  selectMyPicks: () => hubState.myPicks,
}));

vi.mock('@festie/shared/hooks', async () => ({
  useFestivalCrew: () => activeCrew,
  useCrewHub: () => hubState,
  ...(await vi.importActual<typeof import('@festie/shared/hooks/useCrewPickAdd')>('@festie/shared/hooks/useCrewPickAdd')),
}));

vi.mock('../lib/toastContext', () => ({ useToast: () => ({ toastUndo, toastError }) }));

// The faces row has its own test; here it only has to lead the page.
vi.mock('../components/crew/CrewFacesRow', () => ({ default: () => <div data-testid="crew-faces" /> }));

// FreshnessChip reaches into these split-store entry points directly.
vi.mock('@festie/shared/stores/uiStore', () => ({
  useUIStore: vi.fn((sel: (s: Record<string, unknown>) => unknown) => sel(uiState)),
}));
vi.mock('@festie/shared/stores/crewStore', () => ({
  useCrewStore: vi.fn((sel: (s: Record<string, unknown>) => unknown) => sel(crewState)),
}));
vi.mock('@festie/shared/stores/festivalDataStore', () => ({
  useFestivalDataStore: vi.fn((sel: (s: Record<string, unknown>) => unknown) => sel(crewState)),
}));

// Real router would need a RouterProvider context; stub the two primitives.
vi.mock('@tanstack/react-router', () => ({
  // Builds the href the real Link would, so tests can check a copied or new-tab link.
  Link: ({
    children,
    to,
    params,
    search: _search,
    ...rest
  }: {
    children: React.ReactNode;
    to: string;
    params?: Record<string, string>;
    search?: unknown;
  }) => (
    <a href={Object.entries(params ?? {}).reduce((path, [k, v]) => path.replace(`$${k}`, v), to)} {...rest}>
      {children}
    </a>
  ),
  useNavigate: () => navigate,
}));

vi.mock('../components/ui/EmptyState', () => ({
  default: ({
    title,
    description,
    cta,
  }: {
    title: string;
    description?: string;
    cta?: { label: string; onClick: () => void };
  }) => (
    <div data-testid="empty-state">
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {cta && <button onClick={cta.onClick}>{cta.label}</button>}
    </div>
  ),
}));

vi.mock('../components/layout/RouteErrorBoundary', () => ({
  RenderErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import CrewPlanView from './crew-plan';

const FIXED_NOW = new Date('2026-06-15T14:00:00');

const setS1 = {
  id: 's1',
  festivalId: 'f1',
  stageId: 'st1',
  artist: 'Disclosure',
  startTime: '15:00',
  endTime: '16:00',
};

function baseCrew(owner = 'u-me') {
  return {
    id: 'c1',
    name: 'Sunset Squad',
    owner,
    members: [],
    homeBaseLocation: 'Lot C, blue flag',
    homeBaseTime: 'Back by 2am',
  };
}

function baseHub(over: Record<string, unknown> = {}) {
  return {
    crew: baseCrew(),
    festivalName: 'Forbidden Kingdom',
    memberCount: 2,
    isOwner: true,
    ownerName: 'Sam',
    meetingPoint: {
      id: 'mp1',
      label: 'The big tree',
      location: 'Near main gate',
      meet_at: null,
    },
    isPast: false,
    upNext: [
      {
        startMs: 1,
        startTime: '15:00',
        groups: [{ set: setS1, priority: 'must', names: ['Me', 'Ari'], memberIds: ['u-me', 'u-friend'] }],
      },
    ],
    howWeDid: [],
    mix: [],
    whereabouts: [],
    whereaboutsMore: 0,
    openPolls: [],
    myPicks: {},
    ...over,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(FIXED_NOW);
  savePick.mockClear();
  removePick.mockClear();
  toastUndo.mockClear();
  toastError.mockClear();
  navigate.mockClear();
  activeCrew.status = 'ready';
  activeCrew.retry = vi.fn();
  activeCrew.festivalName = 'Forbidden Kingdom';
  activeCrew.hasCrews = false;
  authState.user = { id: 'u-me' };
  uiState.offlineMode = false;
  uiState.pendingSync = 0;
  crewState._cachedAt = Date.now() - 5 * 60_000;
  crewState._festivalCachedAt = Date.now() - 5 * 60_000;
  festivalState.currentFestival = { id: 'f1', name: 'Forbidden Kingdom' };
  festivalState.stages = [{ id: 'st1', name: 'Main Stage' }];
  for (const k of Object.keys(hubState)) delete hubState[k];
  Object.assign(hubState, baseHub());
  activeCrew.crew = hubState.crew;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('CrewPlanView', () => {
  it('renders the cached hub before any request resolves', () => {
    render(<CrewPlanView />);
    expect(screen.getByText('The big tree')).toBeInTheDocument();
    expect(screen.getByText('Lot C, blue flag')).toBeInTheDocument();
    expect(screen.getByText('Back by 2am')).toBeInTheDocument();
    expect(screen.getByText('Disclosure')).toBeInTheDocument();
    expect(screen.getByText(/Main Stage/)).toBeInTheDocument();
    expect(screen.getByText(/Me, Ari/)).toBeInTheDocument();
    expect(screen.getByText('Must')).toBeInTheDocument();
    expect(screen.getByText('Forbidden Kingdom · 2 members')).toBeInTheDocument();
  });

  it('titles every card with a heading and lists where everyone is', () => {
    hubState.mix = [{ set: setS1, count: 1, total: 2 }];
    hubState.openPolls = [{ id: 'p1', question: 'Pizza?' }];
    hubState.whereabouts = [
      { userId: 'a', name: 'Ari', statusLabel: null, statusAt: null, live: 'live', liveAt: Date.now() - 120_000, battery: null, lostAt: null, sos: false },
    ];
    render(<CrewPlanView />);
    for (const name of ['Up next', 'Crew mix', 'Where everyone is', 'Open polls']) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument();
    }
    expect(screen.getByText('Ari · Sharing live location · 2m ago')).toBeInTheDocument();
  });

  it('sends a signed-out visitor to sign in and back to the plan', () => {
    authState.user = null;
    render(<CrewPlanView />);
    expect(navigate).toHaveBeenCalledWith({ to: '/login', search: { next: '/crew-plan' } });
    expect(screen.getByRole('status')).toHaveTextContent('Redirecting to sign in');
  });

  it('keeps the Back to crew link a 44px touch target', () => {
    render(<CrewPlanView />);
    expect(screen.getByRole('link', { name: 'Back to crew' })).toHaveAttribute('href', '/crew');
    expect(screen.getByRole('link', { name: 'Back to crew' })).toHaveClass('min-h-11', 'min-w-11');
  });

  it('puts Meet up and Home Base in one card, with no rule under the card titles', () => {
    render(<CrewPlanView />);
    const meet = screen.getByRole('heading', { name: 'Meet up' });
    const home = screen.getByRole('heading', { name: 'Home Base' });
    expect(meet.closest('.divide-y')).toBe(home.closest('.divide-y'));
    expect(meet.parentElement).toHaveClass('border-b-0');
  });

  it('sizes card titles below the page title, not at the browser default', () => {
    render(<CrewPlanView />);
    for (const heading of screen.getAllByRole('heading', { level: 2 })) expect(heading).toHaveClass('type-title');
  });

  it('uses the page gutter, like the crew page, with no extra inset', () => {
    const { container } = render(<CrewPlanView />);
    const page = container.firstElementChild!;
    expect(page.className).not.toMatch(/\bpx-\d/);
    expect(page).toHaveClass('max-w-[600px]');
  });

  it('puts the cards in panes on a wide page, with the extra cards together', () => {
    hubState.openPolls = [{ id: 'p1', question: 'Pizza?' }];
    hubState.mix = [{ set: setS1, count: 2, total: 2 }];
    const { container } = render(<CrewPlanView />);
    expect(container.firstElementChild).toHaveClass('lg:max-w-6xl');
    const panes = container.querySelector('.page-panes')!;
    expect(panes.children).toHaveLength(3);
    for (const name of ['Crew mix', 'Open polls']) {
      expect(panes.children[2]).toContainElement(screen.getByRole('heading', { name }));
    }
  });

  it('stays narrow, with no empty pane, when only one card is left', () => {
    Object.assign(hubState, baseHub({ isPast: true, upNext: [], meetingPoint: null, crew: { ...baseCrew(), homeBaseLocation: null, homeBaseTime: null } }));
    const { container } = render(<CrewPlanView />);
    expect(container.firstElementChild).not.toHaveClass('lg:max-w-6xl');
    expect(container.querySelector('.page-panes')!.children).toHaveLength(1);
  });

  it('says nothing was planned, with the Wrap link, when a past plan has no card left', () => {
    const crew = { ...baseCrew(), homeBaseLocation: null, homeBaseTime: null };
    Object.assign(hubState, baseHub({ isPast: true, upNext: [], memberCount: 1, meetingPoint: null, crew }));
    const { unmount } = render(<CrewPlanView />);
    expect(screen.getByText('Nothing was planned here.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See your Festival Wrap' })).toHaveAttribute('href', '/wrap');
    unmount();

    Object.assign(hubState, baseHub({ isPast: true, upNext: [], memberCount: 1 }));
    render(<CrewPlanView />);
    expect(screen.queryByText('Nothing was planned here.')).toBeNull();
  });

  it('shows a recurring meet-up time in the festival zone, not the device zone', () => {
    festivalState.currentFestival = { id: 'f1', name: 'Forbidden Kingdom', timeZone: 'Asia/Tokyo' };
    festivalState.days = [];
    hubState.meetingPoint = {
      id: 'mp1',
      label: 'The big tree',
      location: 'Near main gate',
      meet_at: '2026-06-15T09:00:00Z',
      recurs_daily: true,
    };
    render(<CrewPlanView />);
    expect(screen.getByText(/^Daily 6:00 PM$/i)).toBeInTheDocument();
  });

  it('shows an empty state with a way forward when nothing is coming up', () => {
    hubState.upNext = [];
    render(<CrewPlanView />);
    expect(screen.getByText('No crew picks coming up.')).toBeInTheDocument();
    expect(screen.getByText('Browse the lineup')).toBeInTheDocument();
    expect(screen.getByText('Invite your crew')).toBeInTheDocument();
  });

  it('wraps long artist names in Up next instead of truncating', () => {
    render(<CrewPlanView />);
    const label = screen.getByText('Disclosure').closest('.break-words')!;
    expect(label).toHaveClass('break-words');
    expect(label).not.toHaveClass('truncate');
  });

  it('wraps long unbroken crew, meeting and home base text inside the card', () => {
    const long = 'X'.repeat(120);
    const crew = { ...baseCrew(), name: long, homeBaseLocation: long, homeBaseTime: long };
    activeCrew.crew = crew;
    Object.assign(hubState, baseHub({ crew, meetingPoint: { id: 'mp1', label: long, location: long, meet_at: null } }));
    render(<CrewPlanView />);
    const title = screen.getByRole('heading', { level: 1 });
    expect(title).toHaveClass('break-words');
    expect(title.parentElement).toHaveClass('min-w-0');
    const els = screen.getAllByText(long);
    expect(els).toHaveLength(4);
    for (const el of els) expect(el).toHaveClass('break-words');
  });

  it('keeps the Up next link free of nested buttons', () => {
    render(<CrewPlanView />);
    const link = screen.getByText('Disclosure').closest('a')!;
    expect(link.querySelector('button')).toBeNull();
  });

  it('names the Up next link with both times in full', () => {
    render(<CrewPlanView />);
    expect(screen.getByText('Disclosure').closest('a')).toHaveAccessibleName(/3:00 PM to 4:00 PM/);
  });

  it('opens the set panel in place on a plain click, not on a modified click', () => {
    setDetailSet.mockClear();
    render(<CrewPlanView />);
    const link = screen.getByText('Disclosure').closest('a')!;
    expect(link).toHaveAttribute('href', '/set/s1');
    // fireEvent.click returns false when the handler called preventDefault.
    expect(fireEvent.click(link)).toBe(false);
    expect(setDetailSet).toHaveBeenCalledTimes(1);
    expect(setDetailSet).toHaveBeenCalledWith(expect.objectContaining({ id: 's1' }));
    expect(fireEvent.click(link, { ctrlKey: true })).toBe(true);
    expect(fireEvent.click(link, { metaKey: true })).toBe(true);
    expect(setDetailSet).toHaveBeenCalledTimes(1);
  });

  it('renders "No crew yet" with a create-or-join button', () => {
    activeCrew.status = 'none';
    activeCrew.crew = null;
    render(<CrewPlanView />);
    expect(screen.getByText('No crew yet')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Create or join a crew'));
    expect(navigate).toHaveBeenCalledWith({ to: '/crew' });
  });

  it('renders the crew error with a retry', () => {
    activeCrew.status = 'error';
    render(<CrewPlanView />);
    expect(screen.getByText("Couldn't load your crew")).toBeInTheDocument();
    fireEvent.click(screen.getByText('Try again'));
    expect(activeCrew.retry).toHaveBeenCalled();
  });

  it('names the selected festival when the user has no crew for it, and never switches festival', () => {
    activeCrew.status = 'none';
    activeCrew.crew = null;
    activeCrew.hasCrews = true;
    render(<CrewPlanView />);
    expect(screen.getByText('No crew for Forbidden Kingdom')).toBeInTheDocument();
    expect(screen.getByText(/Start a crew for Forbidden Kingdom/)).toBeInTheDocument();
  });

  it('shows the loading skeleton while the crew of the selected festival opens', () => {
    activeCrew.status = 'loading';
    activeCrew.crew = null;
    render(<CrewPlanView />);
    expect(screen.queryByTestId('empty-state')).not.toBeInTheDocument();
  });

  it("hides Your crew's top picks for a crew of one", () => {
    Object.assign(hubState, baseHub({ isPast: true, upNext: [], memberCount: 1 }));
    render(<CrewPlanView />);
    expect(screen.queryByText("Your crew's top picks")).not.toBeInTheDocument();
    expect(screen.queryByText('Up next')).not.toBeInTheDocument();
  });

  it("after the festival, shows Your crew's top picks and the Wrap link, not the add-picks links", () => {
    Object.assign(hubState, baseHub({ isPast: true, upNext: [], howWeDid: [{ set: setS1, count: 2, total: 2 }] }));
    render(<CrewPlanView />);
    expect(screen.getByText("Your crew's top picks")).toBeInTheDocument();
    expect(screen.getByText('See your Festival Wrap')).toBeInTheDocument();
    // The wrap link is an outlined 44px pill like the buttons around it, not underlined text.
    expect(screen.getByText('See your Festival Wrap')).toHaveClass('rounded-full', 'min-h-11', 'border');
    expect(screen.getByText('2 of you picked it')).toBeInTheDocument();
    expect(screen.queryByText('Browse the lineup')).not.toBeInTheDocument();
  });

  it('Add saves the pick with the group priority, and is absent for a set already picked', () => {
    const { unmount } = render(<CrewPlanView />);
    fireEvent.click(screen.getByRole('button', { name: 'Add Disclosure to my picks' }));
    expect(savePick).toHaveBeenCalledWith('f1', 's1', 'must');
    unmount();

    hubState.myPicks = { s1: 'maybe' };
    render(<CrewPlanView />);
    expect(screen.queryByRole('button', { name: 'Add Disclosure to my picks' })).not.toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Disclosure added to my picks' })).toHaveTextContent('Added');
  });

  it('Add shows an Added toast whose Undo removes the pick', () => {
    render(<CrewPlanView />);
    fireEvent.click(screen.getByRole('button', { name: 'Add Disclosure to my picks' }));
    expect(toastUndo).toHaveBeenCalledWith('Added Disclosure.', expect.any(Function));
    (toastUndo.mock.calls[0] as unknown as [string, () => void])[1]();
    expect(removePick).toHaveBeenCalledWith('f1', 's1');
  });

  it('a rejected Add shows the error toast instead of failing silently', async () => {
    const err = new Error('nope');
    savePick.mockImplementationOnce(() => Promise.reject(err));
    render(<CrewPlanView />);
    fireEvent.click(screen.getByRole('button', { name: 'Add Disclosure to my picks' }));
    await Promise.resolve();
    await Promise.resolve();
    expect(toastError).toHaveBeenCalledWith(err, "Couldn't add the pick. Try again.");
  });

  it('a member sees who to ask and no Set Home Base button', () => {
    Object.assign(
      hubState,
      baseHub({ isOwner: false, crew: { ...baseCrew('u-sam'), homeBaseLocation: null, homeBaseTime: null } }),
    );
    render(<CrewPlanView />);
    expect(screen.getByText(/Ask Sam to set one\./)).toBeInTheDocument();
    expect(screen.queryByText('Set Home Base')).not.toBeInTheDocument();
  });

  it('the owner sees Set Home Base when none is set', () => {
    Object.assign(hubState, baseHub({ crew: { ...baseCrew(), homeBaseLocation: null, homeBaseTime: null } }));
    render(<CrewPlanView />);
    expect(screen.getByText('Set Home Base')).toBeInTheDocument();
  });

  it('shows an HH:MM home base time as 12 h and keeps free text', () => {
    Object.assign(hubState, baseHub({ crew: { ...baseCrew(), homeBaseTime: '18:30' } }));
    const { unmount } = render(<CrewPlanView />);
    expect(screen.getByText('6:30 PM')).toBeInTheDocument();
    unmount();
    Object.assign(hubState, baseHub());
    render(<CrewPlanView />);
    expect(screen.getByText('Back by 2am')).toBeInTheDocument();
  });

  it('lists carry list-none so no stray bullets render', () => {
    hubState.mix = [{ set: setS1, count: 3, total: 5 }];
    const { container } = render(<CrewPlanView />);
    const lists = container.querySelectorAll('ul');
    expect(lists.length).toBeGreaterThan(0);
    lists.forEach((ul) => expect(ul).toHaveClass('list-none'));
  });

  it('renders Crew mix', () => {
    hubState.mix = [{ set: setS1, count: 3, total: 5 }];
    render(<CrewPlanView />);
    expect(screen.getByText('Crew mix')).toBeInTheDocument();
    expect(screen.getByText('3 of you want this')).toBeInTheDocument();
  });

  it("opens the set panel in place from Crew mix and Your crew's top picks", () => {
    hubState.mix = [{ set: setS1, count: 3, total: 5 }];
    const { unmount } = render(<CrewPlanView />);
    setDetailSet.mockClear();
    const mixLink = screen.getByText('3 of you want this');
    expect(mixLink).toHaveAccessibleName(/^Disclosure, 3 of you want this/);
    expect(fireEvent.click(mixLink)).toBe(false);
    expect(setDetailSet).toHaveBeenCalledWith(expect.objectContaining({ id: 's1' }));
    unmount();

    Object.assign(hubState, baseHub({ isPast: true, upNext: [], mix: [], howWeDid: [{ set: setS1, count: 2, total: 2 }] }));
    setDetailSet.mockClear();
    render(<CrewPlanView />);
    const pickedLink = screen.getByText('2 of you picked it');
    expect(pickedLink.textContent).not.toMatch(/^·/);
    expect(fireEvent.click(pickedLink)).toBe(false);
    expect(setDetailSet).toHaveBeenCalledTimes(1);
  });

  it('leads with the faces row and renders Open polls', () => {
    hubState.openPolls = [
      { id: 'p1', question: 'Dinner?' },
      { id: 'p2', question: 'Late set?' },
      { id: 'p3', question: 'Brunch?' },
    ];
    render(<CrewPlanView />);
    expect(screen.getByTestId('crew-faces')).toBeInTheDocument();
    expect(screen.queryByText('Where everyone is')).not.toBeInTheDocument();
    expect(screen.getByText('Dinner?')).toBeInTheDocument();
    expect(screen.queryByText('Brunch?')).not.toBeInTheDocument();
    expect(screen.getByText('+1 more')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Vote'));
    expect(navigate).toHaveBeenCalledWith({ to: '/crew', search: { tab: 'plan' } });
  });

  it('says how many sharing members the Where everyone is card leaves out', () => {
    hubState.whereabouts = [{ userId: 'u1', name: 'Ari', statusLabel: "I'm here", live: null, sos: false }];
    hubState.whereaboutsMore = 2;
    render(<CrewPlanView />);
    expect(screen.getByText('+2 more. Open Find to see everyone.')).toBeInTheDocument();
  });

  it('moves focus from Add to Added, and back to Add after Undo', () => {
    const { rerender } = render(<CrewPlanView />);
    fireEvent.click(screen.getByRole('button', { name: 'Add Disclosure to my picks' }));
    hubState.myPicks = { s1: 'must' };
    rerender(<CrewPlanView />);
    expect(screen.getByRole('status', { name: 'Disclosure added to my picks' })).toHaveFocus();

    (toastUndo.mock.calls[0] as unknown as [string, () => void])[1]();
    hubState.myPicks = {};
    rerender(<CrewPlanView />);
    expect(screen.getByRole('button', { name: 'Add Disclosure to my picks' })).toHaveFocus();
  });

  it('offers no meeting point or Home Base prompts once the festival is over', () => {
    Object.assign(hubState, baseHub({ isPast: true, upNext: [], meetingPoint: null, crew: { ...baseCrew(), homeBaseLocation: null, homeBaseTime: null } }));
    render(<CrewPlanView />);
    expect(screen.queryByText('Add meeting point')).not.toBeInTheDocument();
    expect(screen.queryByText('Set Home Base')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Meet up' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Home Base' })).not.toBeInTheDocument();
    expect(screen.queryByText('None set')).not.toBeInTheDocument();
  });

  it('keeps a set meeting point and Home Base readable once the festival is over', () => {
    Object.assign(
      hubState,
      baseHub({ isPast: true, upNext: [], meetingPoint: { label: 'Ferris wheel', location: 'North side', meet_at: null } }),
    );
    render(<CrewPlanView />);
    expect(screen.getByRole('heading', { name: 'Meet up' })).toBeInTheDocument();
    expect(screen.getByText('Ferris wheel')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Home Base' })).toBeInTheDocument();
    expect(screen.getByText('Back by 2am')).toBeInTheDocument();
  });
});
