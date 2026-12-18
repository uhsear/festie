import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithQueryClient } from '../test-utils';
import { COPY } from '@festie/shared/constants';

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  navigate: vi.fn(),
  search: { festival: 'past1' } as { festival?: string },
  cards: [] as unknown[],
  toRate: [] as unknown[],
  current: { id: 'cur', name: 'Current Fest' } as { id: string; name: string } | null,
  festivalError: null as string | null,
  summarizePlan: vi.fn((..._args: unknown[]) => ({ planned: 0, mustSees: 0, stages: 0, days: 0, hours: 0, clashes: [] })),
}));

vi.mock('@tanstack/react-router', () => ({
  useSearch: () => mocks.search,
  useNavigate: () => mocks.navigate,
  Link: ({ to, search, children, ...rest }: { to: string; search?: Record<string, string>; children: React.ReactNode }) => (
    <a href={search ? `${to}?${new URLSearchParams(search).toString()}` : to} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@festie/shared/services', () => ({ fetchWrap: mocks.get, fetchCrewWrap: mocks.get }));
vi.mock('@festie/shared/stores', () => {
  const state = {
    user: { id: 'u1', username: 'asir' },
    get currentFestival() {
      return mocks.current;
    },
    get error() {
      return mocks.festivalError;
    },
    isLoading: false,
    festivals: [] as Array<{ id: string; slug?: string }>,
    activeCrew: null,
    selectCrew: vi.fn(),
    wrapShowHandle: true,
    setWrapShowHandle: vi.fn(),
  };
  const hook = (sel: (s: typeof state) => unknown) => sel(state);
  return { useAuthStore: hook, useFestivalStore: hook, useCrewStore: hook, useUIStore: hook };
});
vi.mock('@festie/shared/utils', async (orig) => ({
  ...(await orig<typeof import('@festie/shared/utils')>()),
  artistOf: (await orig<typeof import('@festie/shared/utils')>()).artistOf,
  sortRatingsForWrap: (await orig<typeof import('@festie/shared/utils')>()).sortRatingsForWrap,
  formatAmount: (cents: number) => `$${cents / 100}`,
  buildWrapCards: () => mocks.cards,
  isWrapUnlocked: () => true,
  selectSetsToRate: () => mocks.toRate,
  personalWrapHero: (d: { planned: unknown[]; caughtExtra?: unknown[] }) => ({
    value: mocks.summarizePlan(d.planned, d.caughtExtra ?? []).planned,
    label: 'sets planned',
    detail: '',
  }),
  WRAP_TAB_LABELS: { me: 'My wrap', crew: 'Crew Wrap' },
  wrapByline: () => null,
}));
vi.mock('../components/features/FestivalLoadError', () => ({ default: () => <p>load-error</p> }));
vi.mock('../components/features/GuestTeaser', () => ({ default: () => null }));
vi.mock('../components/ui/skeletons/WrapSkeleton', () => ({ default: () => <div>loading</div> }));
vi.mock('../components/layout/RouteErrorBoundary', () => ({
  RenderErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('../components/wrap/WrapCarousel', () => ({ default: () => <div>carousel</div> }));
vi.mock('../components/wrap/WrapHero', () => ({ default: () => null }));
vi.mock('../components/crew/CrewPhotosCard', () => ({ default: () => null }));
vi.mock('../hooks/useRovingTabs', () => ({ useRovingTabs: () => undefined }));
vi.mock('../lib/toastContext', () => ({ useToast: () => ({ toast: vi.fn(), toastError: vi.fn() }) }));

import WrapPage from './wrap';
import '@/test-a11y';

function renderPage() {
  return renderWithQueryClient(<WrapPage />);
}

const response = {
  stats: { totalRated: 0, avgRating: null, stagesVisited: 0, daysAttended: 0, totalHours: 0 },
  topSets: [],
  allRatings: [],
  festival: { id: 'past1', name: 'Past Fest', timeZone: null, days: [] },
  planned: [],
  crew: null,
};

describe('WrapPage', () => {
  beforeEach(() => {
    mocks.get.mockReset();
    mocks.get.mockResolvedValue(response);
    mocks.navigate.mockReset();
    mocks.search = { festival: 'past1' };
    mocks.cards = [];
    mocks.toRate = [];
    mocks.current = { id: 'cur', name: 'Current Fest' };
    mocks.festivalError = null;
    mocks.summarizePlan.mockClear();
  });

  it('shows the festival load error with no festival when the list failed to load', () => {
    mocks.search = {};
    mocks.current = null;
    mocks.festivalError = 'boom';
    renderPage();
    expect(screen.getByText('load-error')).toBeInTheDocument();
    expect(screen.queryByText('Select a festival first')).toBeNull();
  });

  it('requests the wrap of the festival in the search param', async () => {
    renderPage();
    await screen.findByText(COPY.wrap.empty.title);
    expect(mocks.get).toHaveBeenCalledWith('past1', null);
  });

  it('falls back to the current festival without a search param', async () => {
    mocks.search = {};
    renderPage();
    await waitFor(() => expect(mocks.get).toHaveBeenCalledWith('cur', null));
  });

  it('sends the empty-state CTA to the lineup', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Open the lineup' }));
    expect(mocks.navigate).toHaveBeenCalledWith({ to: '/' });
  });

  it('links the still-to-rate prompt to /rate for that festival', async () => {
    mocks.cards = [{ kind: 'plan', kicker: 'YOUR PLAN', headline: '2 sets planned' }];
    mocks.toRate = [{ setId: 'a' }, { setId: 'b' }];
    renderPage();
    expect(await screen.findByText('2 sets still to rate')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Rate your night' }).getAttribute('href')).toBe('/rate?festival=past1');
  });

  it('links the What you caught list and counts added sets in the hero', async () => {
    mocks.cards = [{ kind: 'plan', kicker: 'YOUR PLAN', headline: '2 sets planned' }];
    const extra = [{ setId: 'x', caught: true }];
    mocks.get.mockResolvedValue({ ...response, planned: [{ setId: 'a' }], caughtExtra: extra });
    renderPage();
    expect((await screen.findByRole('link', { name: 'What you caught' })).getAttribute('href')).toBe(
      '/caught?festival=past1',
    );
    expect(mocks.summarizePlan).toHaveBeenCalledWith([{ setId: 'a' }], extra);
  });

  it('says the device is offline when the wrap fails to load on a network error', async () => {
    mocks.get.mockRejectedValue(Object.assign(new Error('Failed to fetch'), { name: 'ApiClientError', status: 0, isNetworkError: true }));
    renderPage();
    expect(await screen.findByText("You're offline. Check your connection and try again.")).toBeTruthy();
  });

  it('labels the handle switch with its row text', async () => {
    mocks.cards = [{ kind: 'plan', kicker: 'YOUR PLAN', headline: '2 sets planned' }];
    renderPage();
    const sw = await screen.findByRole('switch', { name: 'Show @asir on cards' });
    expect(sw).toHaveAttribute('aria-checked', 'true');
  });

  it('puts the poster carousel above the You and Crew switch', async () => {
    mocks.cards = [{ kind: 'plan', kicker: 'YOUR PLAN', headline: '2 sets planned' }];
    renderPage();
    const carousel = await screen.findByText('carousel');
    const tabs = screen.getByRole('tablist', { name: 'Wrap view' });
    expect(carousel.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('names the tabs My wrap and Crew Wrap', async () => {
    mocks.cards = [{ kind: 'plan', kicker: 'YOUR PLAN', headline: '2 sets planned' }];
    renderPage();
    await screen.findByRole('tablist', { name: 'Wrap view' });
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['My wrap', 'Crew Wrap']);
  });

  it('shows one invite card, not a hero of zeros and two non-results, for a crew of one', async () => {
    mocks.cards = [{ kind: 'plan', kicker: 'YOUR PLAN', headline: '2 sets planned' }];
    mocks.get.mockResolvedValue({
      ...response,
      crew: { id: 'c1', name: 'Solo' },
      wrap: { memberCount: 1, topOverlap: null, setsSeenTogether: [], totalSplit: 0, biggestSpender: null, perMember: [], currency: 'USD' },
    });
    renderPage();
    fireEvent.click((await screen.findAllByRole('tab'))[1]!);
    expect(await screen.findByText('Invite a crewmate to see your Crew Wrap')).toBeTruthy();
    expect(screen.queryByText('Most-overlapping taste')).toBeNull();
    expect(screen.queryByText('Biggest spender')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Invite a crewmate' }));
    expect(mocks.navigate).toHaveBeenCalledWith({ to: '/crew', search: { tab: 'members' } });
  });

  it('keeps the same tablist element, outside its panel, when switching between You and Crew', async () => {
    mocks.cards = [{ kind: 'plan', kicker: 'YOUR PLAN', headline: '2 sets planned' }];
    renderPage();
    const tabs = await screen.findByRole('tablist', { name: 'Wrap view' });
    expect(document.getElementById('wrap-tab-panel')!.contains(tabs)).toBe(false);
    fireEvent.click(screen.getAllByRole('tab')[1]!);
    await waitFor(() => expect(screen.queryByText('carousel')).toBeNull());
    expect(screen.getByRole('tablist', { name: 'Wrap view' })).toBe(tabs);
    fireEvent.click(screen.getAllByRole('tab')[0]!);
    expect(await screen.findByText('carousel')).toBeTruthy();
    expect(screen.getByRole('tablist', { name: 'Wrap view' })).toBe(tabs);
  });

  it('labels each panel by the tab that controls it', async () => {
    mocks.cards = [{ kind: 'plan', kicker: 'YOUR PLAN', headline: '2 sets planned' }];
    renderPage();
    const [me, crew] = await screen.findAllByRole('tab');
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe(me!.id);
    fireEvent.click(crew!);
    await waitFor(() => expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe(crew!.id));
  });

  describe('crew wrap with no data', () => {
    const emptyWrap = {
      memberCount: 3,
      setsSeenTogether: [],
      topOverlap: null,
      biggestSpender: null,
      perMember: [],
      totalSplit: 0,
      currency: 'USD',
    };

    it('shows one empty card with link buttons, not label and instruction rows', async () => {
      mocks.get.mockResolvedValue({ ...response, crew: { id: 'c1', name: 'Squad' }, wrap: emptyWrap });
      renderPage();
      fireEvent.click((await screen.findAllByRole('tab'))[1]!);
      expect(await screen.findByTestId('crew-wrap-empty')).toBeTruthy();
      expect(screen.getByRole('link', { name: 'Rate your sets' }).getAttribute('href')).toBe('/rate?festival=past1');
      expect(screen.getByRole('link', { name: 'Add an expense' }).getAttribute('href')).toBe('/crew?tab=money');
      expect(screen.queryByText('Rate more sets together')).toBeNull();
      expect(screen.queryByText('No expenses yet')).toBeNull();
    });

    it('shows only the superlatives that have data', async () => {
      mocks.get.mockResolvedValue({
        ...response,
        crew: { id: 'c1', name: 'Squad' },
        wrap: { ...emptyWrap, biggestSpender: { name: 'Ana', amount: 5000 } },
      });
      renderPage();
      fireEvent.click((await screen.findAllByRole('tab'))[1]!);
      const spender = await screen.findByText('Ana');
      expect(screen.queryByTestId('crew-wrap-empty')).toBeNull();
      expect(within(spender.closest('section')!).queryByText('Most-overlapping taste')).toBeNull();
    });
  });

  describe('Crew awards', () => {
    const crewWrap = (awards?: unknown) => ({
      wrap: {
        crewId: 'c1', festivalId: 'past1', memberCount: 3, members: [], topOverlap: null, overlapMatrix: [],
        setsSeenTogether: [], totalSplit: 0, biggestSpender: null, perMember: [], awards,
      },
    });
    const openCrewTab = async (awards?: unknown) => {
      mocks.cards = [{ kind: 'plan', kicker: 'YOUR PLAN', headline: '2 sets planned' }];
      mocks.get.mockImplementation((a: string, b: string | null) =>
        Promise.resolve(b === 'past1' ? crewWrap(awards) : { ...response, crew: { id: 'c1', name: 'Sunset' } }),
      );
      const view = renderPage();
      fireEvent.click((await screen.findAllByRole('tab'))[1]!);
      return view;
    };

    it('lists the viewer first as You, skips kinds it cannot word, and is accessible', async () => {
      const { container } = await openCrewTab([
        { userId: 'u2', name: 'Amy', kind: 'most_picks', count: 6 },
        { userId: 'u3', name: 'Bo', kind: 'future_kind', count: 2 },
        { userId: 'u1', name: 'asir', kind: 'polls', count: 2 },
      ]);
      const list = await screen.findByRole('list');
      const items = Array.from(list.querySelectorAll('li')).map((li) => li.textContent);
      expect(items).toEqual(['YouRan the polls, 2 polls', 'AmyPlanned the most sets, 6 sets']);
      await expect(container).toBeAccessible();
    });

    it('shows no section when awards are absent or empty', async () => {
      await openCrewTab(undefined);
      await screen.findByTestId('crew-wrap-empty');
      expect(screen.queryByText('Crew awards')).toBeNull();
    });
  });
});
