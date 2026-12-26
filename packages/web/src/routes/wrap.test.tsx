import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, screen, fireEvent, waitFor, within } from '@testing-library/react';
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
  archived: false as boolean | undefined,
  festivals: [] as Array<{ id: string; slug?: string }>,
  toBlob: vi.fn(async (_node: HTMLElement, _options: object) => new Blob(['png'])),
  saveBlob: vi.fn(),
  toast: vi.fn(),
  toastError: vi.fn(),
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
    get festivals() {
      return mocks.festivals;
    },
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
  selectSetsToRate: (offered: unknown[]) => (mocks.toRate.length > 0 ? mocks.toRate : offered),
  wrapByline: () => null,
}));
vi.mock('@festie/shared/hooks', async (orig) => ({
  ...(await orig<typeof import('@festie/shared/hooks')>()),
  useFestivalArchivedById: () => mocks.archived,
}));
vi.mock('../components/features/FestivalLoadError', () => ({ default: () => <p>load-error</p> }));
vi.mock('../components/features/GuestTeaser', () => ({ default: () => null }));
vi.mock('../components/ui/skeletons/WrapSkeleton', () => ({ default: () => <div>loading</div> }));
vi.mock('../components/layout/RouteErrorBoundary', () => ({
  RenderErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('../components/wrap/WrapCarousel', () => ({
  default: ({ onShare }: { onShare: (node: HTMLElement, index: number) => void }) => (
    <button type="button" onClick={() => onShare(document.createElement('div'), 0)}>carousel</button>
  ),
}));
vi.mock('html-to-image', () => ({ toBlob: mocks.toBlob }));
vi.mock('../lib/downloadExport', () => ({ saveBlob: mocks.saveBlob }));
vi.mock('../components/wrap/WrapHero', () => ({
  default: ({ value, label }: { value: number; label: string }) => <p data-testid="wrap-hero">{`${value} ${label}`}</p>,
}));
vi.mock('../hooks/useRovingTabs', () => ({ useRovingTabs: () => undefined }));
vi.mock('../lib/toastContext', () => ({ useToast: () => ({ toast: mocks.toast, toastError: mocks.toastError }) }));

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

const FULL_SIZE = { width: 1080, height: 1920, pixelRatio: 2 };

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
    mocks.archived = false;
    mocks.festivals = [];
    mocks.toBlob.mockClear();
    mocks.saveBlob.mockClear();
    mocks.toast.mockClear();
    mocks.toastError.mockClear();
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

  it('sends an empty wrap to the caught list of that festival', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Add sets I caught' }));
    expect(mocks.navigate).toHaveBeenCalledWith({ to: '/caught', search: { festival: 'past1' } });
  });

  it('asks nothing of an archived festival and offers the Crew Wrap to a crew of two', async () => {
    mocks.archived = true;
    mocks.get.mockResolvedValue({ ...response, crew: { id: 'c1', name: 'Squad', memberCount: 2 } });
    renderPage();
    expect(await screen.findByText(COPY.wrap.emptyEnded.title)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add sets I caught' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'See the Crew Wrap' }));
    expect(screen.getAllByRole('tab')[1]).toHaveAttribute('aria-selected', 'true');
  });

  it('shows no button for an archived festival without a crew', async () => {
    mocks.archived = true;
    renderPage();
    expect(await screen.findByText(COPY.wrap.emptyEnded.title)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows no write button until it knows whether the festival is archived', async () => {
    mocks.archived = undefined;
    renderPage();
    expect(await screen.findByText(COPY.wrap.empty.title)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('links the still-to-rate prompt to /rate for that festival', async () => {
    mocks.cards = [{ kind: 'plan', kicker: 'YOUR PLAN', headline: '2 sets planned' }];
    mocks.toRate = [{ setId: 'a' }, { setId: 'b' }];
    renderPage();
    expect(await screen.findByText('2 sets still to rate')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Rate your night' }).getAttribute('href')).toBe('/rate?festival=past1');
  });

  it('asks to rate a set that was added without a pick', async () => {
    mocks.cards = [{ kind: 'plan', kicker: 'YOUR PLAN', headline: '1 set planned' }];
    mocks.get.mockResolvedValue({ ...response, caughtExtra: [{ setId: 'x' }] });
    renderPage();
    expect(await screen.findByText('1 set still to rate')).toBeTruthy();
  });

  it.each([true, undefined])('asks for no ratings when archived is %s, but keeps the What you caught link', async (archived) => {
    mocks.archived = archived;
    mocks.cards = [{ kind: 'plan', kicker: 'YOUR PLAN', headline: '2 sets planned' }];
    mocks.toRate = [{ setId: 'a' }];
    mocks.get.mockResolvedValue({ ...response, planned: [{ setId: 'a', dayIndex: 0, startTime: null, caught: null }] });
    renderPage();
    expect(await screen.findByRole('link', { name: 'What you caught' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Rate your night' })).toBeNull();
  });

  it('links no What you caught list that is empty for good', async () => {
    mocks.archived = true;
    mocks.cards = [{ kind: 'top', kicker: 'YOUR TOP SETS', headline: '3 sets rated' }];
    mocks.get.mockResolvedValue({ ...response, allRatings: [{ setId: 'r', rating: 4, artist: 'Tango', startTime: null }] });
    renderPage();
    expect(await screen.findByText('Everything you rated')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'What you caught' })).toBeNull();
  });

  it('links the What you caught list and repeats no card number under the cards', async () => {
    mocks.cards = [{ kind: 'plan', kicker: 'YOUR PLAN', headline: '2 sets planned' }];
    renderPage();
    expect((await screen.findByRole('link', { name: 'What you caught' })).getAttribute('href')).toBe(
      '/caught?festival=past1',
    );
    expect(screen.queryByTestId('wrap-hero')).toBeNull();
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

  it('names the tabs Mine and Crew', async () => {
    mocks.cards = [{ kind: 'plan', kicker: 'YOUR PLAN', headline: '2 sets planned' }];
    renderPage();
    await screen.findByRole('tablist', { name: 'Wrap view' });
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Mine', 'Crew']);
  });

  it('keeps the press feedback of the shared tab strip, with no colour fade', async () => {
    renderPage();
    for (const tab of await screen.findAllByRole('tab')) {
      expect(tab).toHaveClass('press-scale', 'transition-[scale]');
      expect(tab).not.toHaveClass('transition-colors');
    }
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

    it('offers nothing to add in the empty card of an archived crew', async () => {
      mocks.archived = true;
      mocks.get.mockResolvedValue({ ...response, crew: { id: 'c1', name: 'Squad' }, wrap: emptyWrap });
      renderPage();
      fireEvent.click((await screen.findAllByRole('tab'))[1]!);
      const card = within(await screen.findByTestId('crew-wrap-empty'));
      expect(card.getByText('Your Crew Wrap is empty')).toBeTruthy();
      expect(card.getByText('Nobody in this crew rated a set or added an expense.')).toBeTruthy();
      expect(card.queryByRole('link')).toBeNull();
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
      expect(items).toEqual(['2 polls startedYou', '6 sets plannedAmy']);
      await expect(container).toBeAccessible();
    });

    it('shows no section when awards are absent or empty', async () => {
      await openCrewTab(undefined);
      await screen.findByTestId('crew-wrap-empty');
      expect(screen.queryByText('Crew highlights')).toBeNull();
    });
  });

  describe('Crew Wrap results', () => {
    const member = (name: string, topSets: unknown[]) => ({ userId: name, name, topSets });
    const openWith = async (over: object, crew: object = {}) => {
      mocks.cards = [{ kind: 'plan', kicker: 'YOUR PLAN', headline: '2 sets planned' }];
      const wrap = {
        crewId: 'c1', festivalId: 'past1', memberCount: 3, members: [], topOverlap: null, overlapMatrix: [],
        setsSeenTogether: [], totalSplit: 0, biggestSpender: null, currency: 'USD',
        awards: [{ userId: 'u2', name: 'Amy', kind: 'most_picks', count: 6 }],
        perMember: [member('Amy', [{ setId: 's1', artist: 'HAYLA', rating: 5 }]), member('Bo', [])],
        ...over,
      };
      mocks.get.mockImplementation((_a: string, b: string | null) =>
        Promise.resolve(b === 'past1' ? { wrap } : { ...response, crew: { id: 'c1', name: 'Sunset', ...crew } }),
      );
      renderPage();
      fireEvent.click((await screen.findAllByRole('tab'))[1]!);
      await screen.findByText('Crew highlights');
    };
    const seen = [{ setId: 's1', artist: 'HAYLA', count: 2 }];

    it('hides the zero hero, the poster and Share when no set was loved by two', async () => {
      await openWith({ totalSplit: 120 });
      expect(screen.getByText('Past Fest \u00b7 3 members \u00b7 $120.00 split')).toBeTruthy();
      expect(screen.queryByText('sets loved together')).toBeNull();
      expect(screen.queryByTestId('wrap-hero')).toBeNull();
      expect(screen.queryByRole('switch')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Share Crew Wrap' })).toBeNull();
      expect(screen.getByText('You can share a Crew Wrap once two of you rate the same set Good or Fire.')).toBeTruthy();
    });

    it('does not ask an archived crew for ratings it can no longer give', async () => {
      mocks.archived = true;
      await openWith({ totalSplit: 120 });
      expect(screen.getByText('Past Fest \u00b7 3 members \u00b7 $120.00 split')).toBeTruthy();
      expect(screen.queryByText(/You can share a Crew Wrap once/)).toBeNull();
    });

    it('gives a card only to members with top sets, and one line for the rest', async () => {
      await openWith({});
      expect(screen.getByText('Top sets')).toBeTruthy();
      expect(screen.getByText('1 other has no set rated Good or Fire')).toBeTruthy();
      expect(screen.queryByText('Bo')).toBeNull();
      expect(screen.getByRole('button', { name: 'Open HAYLA' }).parentElement!.textContent).toContain('Fire');
    });

    it('offers no money switch when the crew spent nothing', async () => {
      await openWith({ setsSeenTogether: seen });
      expect(screen.getByRole('button', { name: 'Share Crew Wrap' })).toBeTruthy();
      expect(screen.getByTestId('wrap-hero').textContent).toBe('1 set loved together');
      expect(screen.queryByRole('switch')).toBeNull();
    });

    it('offers the money switch when the crew spent something', async () => {
      await openWith({ setsSeenTogether: seen, totalSplit: 120 });
      expect(screen.getByRole('switch', { name: 'Show money on poster' })).toBeTruthy();
    });

    it('shows the album only as a link, and only when there is one', async () => {
      await openWith({});
      expect(screen.queryByText(/photo album/i)).toBeNull();
    });

    it('opens the crew album from a link', async () => {
      await openWith({}, { photoAlbumUrl: 'https://photos.example/a' });
      expect(screen.getByRole('link', { name: 'Open the photo album' }).getAttribute('href')).toBe('https://photos.example/a');
    });

    it('saves the crew poster at full size', async () => {
      await openWith({ setsSeenTogether: seen });
      fireEvent.click(screen.getByRole('button', { name: 'Share Crew Wrap' }));
      await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith('Saved to downloads', 'success'));
      expect(mocks.toBlob.mock.calls[0]![1]).toMatchObject(FULL_SIZE);
      expect(mocks.saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'festie-crew-wrap-c1.png');
    });
  });

  describe('sharing a card', () => {
    const shareCard = async () => {
      mocks.cards = [{ kind: 'plan', kicker: 'YOUR PLAN', headline: '2 sets planned' }];
      renderPage();
      fireEvent.click(await screen.findByText('carousel'));
    };
    const setShare = (share: ReturnType<typeof vi.fn>) => Object.assign(navigator, { share, canShare: () => true });
    afterEach(() => {
      Reflect.deleteProperty(navigator, 'share');
      Reflect.deleteProperty(navigator, 'canShare');
    });

    it('saves it at full size when files cannot be shared', async () => {
      await shareCard();
      await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith('Saved to downloads', 'success'));
      expect(mocks.toBlob.mock.calls[0]![1]).toMatchObject(FULL_SIZE);
      expect(mocks.saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'festie-wrap-past1-1.png');
    });

    it('sends the festival link with it and shows no toast', async () => {
      const share = vi.fn().mockResolvedValue(undefined);
      setShare(share);
      mocks.festivals = [{ id: 'past1', slug: 'past-fest' }];
      await shareCard();
      await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
      expect(share.mock.calls[0]![0].url).toContain('/f/past-fest?ref=share-wrap');
      expect(mocks.toast).not.toHaveBeenCalled();
    });

    it('stays quiet when the share sheet is dismissed', async () => {
      const share = vi.fn().mockRejectedValue(new DOMException('x', 'AbortError'));
      setShare(share);
      await shareCard();
      await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
      await act(async () => {});
      expect(mocks.toast).not.toHaveBeenCalled();
      expect(mocks.toastError).not.toHaveBeenCalled();
    });
  });
});
