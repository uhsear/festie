import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { createTestQueryClient, renderWithQueryClient } from '../test-utils';
import RatePage from './rate';

const mocks = vi.hoisted(() => ({
  toRate: [] as unknown[],
  added: undefined as unknown[] | undefined,
  unlocked: true,
  fail: false as boolean | 'notFound',
  upcoming: false,
  current: { id: 'f1' } as { id: string } | null,
  search: { festival: 'f1' } as { festival?: string },
  loadState: 'ready',
  markCaught: vi.fn(async () => ({})),
  archived: false as boolean | undefined,
  navigate: vi.fn(),
}));

vi.mock('@tanstack/react-router', () => ({
  useSearch: () => mocks.search,
  useNavigate: () => mocks.navigate,
  Link: ({
    to,
    search,
    children,
    ...rest
  }: {
    to: string;
    search?: Record<string, string>;
    children: React.ReactNode;
  }) => (
    <a href={search ? `${to}?${new URLSearchParams(search).toString()}` : to} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('motion/react', () => ({ useReducedMotion: () => true }));
vi.mock('@festie/shared/services', () => ({
  fetchWrap: vi.fn(async () => {
    if (mocks.fail === 'notFound') throw Object.assign(new Error('not found'), { status: 404 });
    if (mocks.fail) throw new Error('boom');
    return { planned: [], caughtExtra: mocks.added, festival: { id: 'f1', name: 'Moonlit Orchard Fest', days: [{ date: '2026-04-24', label: 'Friday' }] } };
  }),
  isApiClientError: (e: unknown) => !!e && typeof e === 'object' && 'status' in e,
  markCaught: mocks.markCaught,
}));
vi.mock('../lib/toastContext', () => ({ useToast: () => ({ toastError: vi.fn() }) }));
vi.mock('@festie/shared/stores', () => ({
  useFestivalStore: (sel: (s: unknown) => unknown) =>
    sel({ currentFestival: mocks.current, festivals: [], isLoading: false, error: mocks.loadState === 'error' ? 'boom' : null }),
  useAuthStore: (sel: (s: unknown) => unknown) => sel({ user: { id: 'u1' } }),
}));
vi.mock('@festie/shared/utils', () => ({
  selectSetsToRate: (offered: unknown[]) => (mocks.toRate.length > 0 ? mocks.toRate : offered),
  isWrapUnlocked: () => mocks.unlocked,
  isWrapUpcoming: () => mocks.upcoming,
  festivalLoadState: (s: { currentFestival: unknown; error: string | null }) =>
    s.currentFestival ? 'ready' : s.error ? 'error' : mocks.loadState === 'loading' ? 'loading' : 'none',
  formatTime: (t: string) => t,
  resolveStageColor: (c: string | null | undefined, fallback: string) => (!c || c === 'fallback' ? fallback : c),
}));
vi.mock('@festie/shared/hooks', () => ({
  useFestival: () => ({ getStageColor: (id: string) => (id === 's-main' ? '#496ea2' : 'fallback') }),
  useFestivalArchivedById: () => mocks.archived,
}));
vi.mock('../components/features/RatingButtons', () => ({
  default: ({ onRated }: { onRated?: (n: number) => void }) => (
    <button type="button" onClick={() => onRated?.(5)}>
      rate-five
    </button>
  ),
}));
vi.mock('../components/ui/EmptyState', () => ({
  default: ({ title, description, cta }: { title: string; description?: string; cta?: { label: string; onClick: () => void } }) => (
    <div>
      <h2>{title}</h2>
      {description && <p>{description}</p>}
      {cta && <button onClick={cta.onClick}>{cta.label}</button>}
    </div>
  ),
}));
vi.mock('../components/features/FestivalLoadError', () => ({ default: () => <p>load-error</p> }));
vi.mock('../components/layout/RouteErrorBoundary', () => ({
  RenderErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const sets = [
  { setId: 'a', artist: 'Artist A', stageId: 's-main', stageName: 'Main', dayIndex: 0, startTime: '21:00' },
  { setId: 'b', artist: 'Artist B', stageName: 'Tent', dayIndex: 0, startTime: '22:00' },
];

function renderPage() {
  return renderWithQueryClient(<RatePage />);
}

describe('RatePage', () => {
  beforeEach(() => {
    mocks.toRate = sets;
    mocks.added = undefined;
    mocks.unlocked = true;
    mocks.fail = false;
    mocks.upcoming = false;
    mocks.current = { id: 'f1' };
    mocks.search = { festival: 'f1' };
    mocks.loadState = 'ready';
    mocks.archived = false;
    mocks.markCaught.mockClear();
    mocks.navigate.mockClear();
  });

  it('shows the festival load error with no festival when the list failed to load', () => {
    mocks.current = null;
    mocks.search = {};
    mocks.loadState = 'error';
    renderPage();
    expect(screen.getByText('load-error')).toBeInTheDocument();
    expect(screen.queryByText('Nothing to rate right now')).toBeNull();
  });

  it('shows a skeleton, not the empty state, while festivals load', () => {
    mocks.current = null;
    mocks.search = {};
    mocks.loadState = 'loading';
    renderPage();
    expect(screen.queryByText('Nothing to rate right now')).toBeNull();
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it('counts the rated sets when only some were rated', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Saw it' }));
    fireEvent.click(screen.getByText('rate-five'));
    expect(await screen.findByText('Artist B')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.getByRole('heading', { name: 'Nice work, 1 rated' })).toBeInTheDocument();
    expect(screen.queryByText('All rated')).toBeNull();
  });

  it('shows the first set with progress and meta', async () => {
    renderPage();
    expect(await screen.findByText('Artist A')).toBeInTheDocument();
    expect(screen.getByText('1 of 2')).toBeInTheDocument();
    expect(screen.getByText('Main · Friday · 21:00')).toBeInTheDocument();
  });

  it('advances after a rating and finishes with the wrap link', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Saw it' }));
    fireEvent.click(screen.getByText('rate-five'));
    expect(await screen.findByText('Artist B')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Saw it' }));
    fireEvent.click(screen.getByText('rate-five'));
    expect(await screen.findByText('All rated')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See your Festival Wrap' })).toHaveAttribute('href', '/wrap?festival=f1');
  });

  it('puts one line above the card and the way out below it', async () => {
    renderPage();
    const link = await screen.findByRole('link', { name: 'See the full list' });
    expect(screen.getByText('1 of 2').closest('p')).toHaveTextContent('Moonlit Orchard Fest · 1 of 2');
    const skip = screen.getByRole('button', { name: 'Skip' });
    expect(skip.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('links the full list from the flow, the All rated state and the empty state', async () => {
    renderPage();
    expect(await screen.findByRole('link', { name: 'See the full list' })).toHaveAttribute('href', '/caught?festival=f1');
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.getByRole('link', { name: 'See the full list' })).toHaveAttribute('href', '/caught?festival=f1');
  });

  it('links the full list from the nothing-to-rate state', async () => {
    mocks.toRate = [];
    renderPage();
    expect(await screen.findByRole('link', { name: 'See the full list' })).toHaveAttribute('href', '/caught?festival=f1');
    expect(screen.getByRole('link', { name: 'See the full list' }).className).toContain('border-accent-aqua');
  });

  it('hides the rating scale until Saw it is chosen', async () => {
    renderPage();
    await screen.findByText('Artist A');
    expect(screen.queryByText('rate-five')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Saw it' }));
    expect(screen.getByText('rate-five')).toBeInTheDocument();
  });

  it('offers a set added on the caught page, and rates it at once because it is already marked as seen', async () => {
    mocks.toRate = [];
    mocks.added = [{ ...sets[0], startTime: '00:30', caught: true }];
    renderPage();
    expect(await screen.findByText('Artist A')).toBeInTheDocument();
    // On the list of Friday, after midnight.
    expect(screen.getByText('Main · Saturday · 00:30')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Saw it' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('rate-five')).toBeInTheDocument();
    expect(mocks.markCaught).not.toHaveBeenCalled();
  });

  it('leads with the artist at display-lg and fills the progress rail in the stage colour', async () => {
    renderPage();
    const name = (await screen.findByText('Artist A')).closest('.type-display-lg');
    expect(name).not.toBeNull();
    expect(screen.getByTestId('rate-progress-fill')).toHaveStyle({ width: '50%', backgroundColor: '#496ea2' });
  });

  it('marks a rated set as seen', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Saw it' }));
    fireEvent.click(screen.getByText('rate-five'));
    expect(mocks.markCaught).toHaveBeenCalledWith('a', true, 'u1');
  });

  it('Saw it marks the set without advancing, and Missed it marks it as missed and advances', async () => {
    renderPage();
    await screen.findByText('Artist A');
    fireEvent.click(screen.getByRole('button', { name: 'Saw it' }));
    expect(mocks.markCaught).toHaveBeenLastCalledWith('a', true, 'u1');
    expect(screen.getByRole('button', { name: 'Saw it' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Artist A')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Missed it' }));
    expect(mocks.markCaught).toHaveBeenLastCalledWith('a', false, 'u1');
    expect(screen.getByText('Artist B')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Saw it' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('Next right after a rating cancels the pending auto-advance instead of skipping a second set', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Saw it' }));
    fireEvent.click(screen.getByText('rate-five'));
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByText('Artist B')).toBeInTheDocument();
    expect(screen.queryByText('All rated')).toBeNull();
  });

  it('moves focus to the new artist heading on advance', async () => {
    renderPage();
    await screen.findByText('Artist A');
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Artist B' })).toHaveFocus();
  });

  it('goes back to the previous set, and shows no Back on the first set', async () => {
    renderPage();
    await screen.findByText('Artist A');
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.getByText('Artist B')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByText('Artist A')).toBeInTheDocument();
  });

  it('Back to a set marked Saw it shows its rating buttons again', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Saw it' }));
    fireEvent.click(screen.getByText('rate-five'));
    await screen.findByText('Artist B');
    expect(screen.queryByText('rate-five')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('button', { name: 'Saw it' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('rate-five')).toBeInTheDocument();
  });

  it('Back to a set marked Missed it keeps it marked', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Missed it' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('button', { name: 'Missed it' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('moves focus into the rating group on Saw it, and gives the progress bar a spoken value', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Saw it' }));
    expect(screen.getByText('rate-five')).toHaveFocus();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '1 of 2');
    expect(screen.getByText('1 of 2')).not.toHaveAttribute('aria-live');
  });

  it('moves focus to the finished heading when the queue ends', async () => {
    renderPage();
    await screen.findByText('Artist A');
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.getByRole('heading', { level: 1, name: "That's everything for now" })).toHaveFocus();
  });

  it('next advances, and a festival that is not over links back to picks', async () => {
    mocks.unlocked = false;
    renderPage();
    await screen.findByText('Artist A');
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.getByText('Artist B')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.getByRole('link', { name: 'Back to picks' })).toHaveAttribute('href', '/picks');
  });

  it('does not say All rated when every set was moved past without a rating', async () => {
    renderPage();
    await screen.findByText('Artist A');
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    fireEvent.click(screen.getByRole('button', { name: 'Missed it' }));
    expect(screen.getByRole('heading', { name: "That's everything for now" })).toBeInTheDocument();
    expect(screen.queryByText('All rated')).toBeNull();
  });

  it('shows the empty state when nothing needs rating', async () => {
    mocks.toRate = [];
    mocks.unlocked = false;
    renderPage();
    expect(await screen.findByText('Nothing to rate at Moonlit Orchard Fest yet')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Rate your night' })).toBeInTheDocument();
    expect(screen.getByText('Moonlit Orchard Fest')).toBeInTheDocument();
  });

  it('promises no later sets once the festival is over', async () => {
    mocks.toRate = [];
    mocks.unlocked = true;
    renderPage();
    expect(await screen.findByText('Nothing to rate at Moonlit Orchard Fest')).toBeInTheDocument();
    expect(screen.getByText('Add the sets you saw.')).toBeInTheDocument();
    expect(screen.queryByText(/show up here after they end/)).toBeNull();
  });

  it('says ratings are closed on an archived festival and links its wrap and list', async () => {
    mocks.archived = true;
    renderPage();
    expect(await screen.findByText('This festival is archived')).toBeInTheDocument();
    expect(screen.getByText('Ratings are closed.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See your Festival Wrap' })).toHaveAttribute('href', '/wrap?festival=f1');
    expect(screen.getByRole('link', { name: 'See the full list' })).toHaveAttribute('href', '/caught?festival=f1');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('keeps the skeleton while the archived state is unknown, then offers the full queue', async () => {
    mocks.archived = undefined;
    const client = createTestQueryClient();
    const { rerender } = renderWithQueryClient(<RatePage />, client);
    await waitFor(() => expect(client.getQueryData(['wrap', 'f1'])).toBeDefined());
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByText('Artist A')).toBeNull();
    mocks.archived = false;
    rerender(<RatePage />);
    expect(await screen.findByText('Artist A')).toBeInTheDocument();
    expect(screen.getByText('1 of 2')).toBeInTheDocument();
  });

  it('shows a retry action when the load fails', async () => {
    mocks.fail = true;
    renderPage();
    expect(await screen.findByText("Couldn't load your sets")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.getByText('Something went wrong loading your sets.')).toBeInTheDocument();
  });

  it('says the festival is not found on a 404, not that there is nothing to rate', async () => {
    mocks.fail = 'notFound';
    renderPage();
    expect(await screen.findByText('Festival not found')).toBeInTheDocument();
    expect(screen.queryByText('Nothing to rate right now')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it.each([
    ['no festival is chosen', 'Nothing to rate right now', () => { mocks.current = null; mocks.search = {}; mocks.loadState = 'none'; }],
    ['the festival is not found', 'Festival not found', () => { mocks.fail = 'notFound'; }],
    ['the festival has not started', "The festival hasn't started", () => { mocks.upcoming = true; }],
  ])('offers a way to choose a festival when %s', async (_case, title, arrange) => {
    arrange();
    renderPage();
    expect(await screen.findByText(title)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Choose a festival' }));
    expect(mocks.navigate).toHaveBeenCalledWith({ to: '/' });
  });

  it('asks the user to come back once an upcoming festival starts', async () => {
    mocks.upcoming = true;
    mocks.toRate = [];
    renderPage();
    expect(await screen.findByText("The festival hasn't started")).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'See the full list' })).toBeNull();
  });
});
