import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, within, waitFor } from '@testing-library/react';
import { useArtistSheetStore } from '@festie/shared/stores/artistSheetStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { createTestQueryClient, renderWithQueryClient } from '../test-utils';
import CaughtPage from './caught';

const mocks = vi.hoisted(() => ({
  wrap: null as unknown,
  fail: false as boolean | 'notFound' | 'server' | 'noAnswer',
  current: { id: 'f1' } as { id: string } | null,
  loadState: 'ready',
  search: { festival: 'f1' } as { festival?: string },
  markCaught: vi.fn(async () => ({})),
  navigate: vi.fn(),
  toast: vi.fn(),
  toastError: vi.fn(),
  festivalsLoaded: true,
  archived: false as boolean | undefined,
}));

vi.mock('@tanstack/react-router', () => ({
  useSearch: () => mocks.search,
  useNavigate: () => mocks.navigate,
  Link: ({ to, children, ...rest }: { to: string; children: React.ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@festie/shared/services', () => {
  const load = async () => {
    if (mocks.fail === 'notFound') throw Object.assign(new Error('not found'), { status: 404 });
    if (mocks.fail === 'server') throw Object.assign(new Error('raw'), { name: 'ApiClientError', status: 500 });
    if (mocks.fail === 'noAnswer') await new Promise(() => {});
    if (mocks.fail) throw new Error('boom');
    return JSON.parse(JSON.stringify(mocks.wrap));
  };
  return {
    api: { get: vi.fn(load) },
    fetchWrap: vi.fn(load),
    isApiClientError: (e: unknown) => !!e && typeof e === 'object' && 'status' in e,
    markCaught: mocks.markCaught,
  };
});
vi.mock('@festie/shared/hooks', () => ({ useFestivalArchivedById: () => mocks.archived }));
vi.mock('../lib/toastContext', () => ({ useToast: () => ({ toast: mocks.toast, toastError: mocks.toastError }) }));
vi.mock('@festie/shared/stores', () => {
  const state = {
    user: { id: 'u1' },
    get currentFestival() {
      return mocks.current;
    },
    festivals: [] as unknown[],
    isLoading: false,
    get festivalsLoaded() {
      return mocks.festivalsLoaded;
    },
    get error() {
      return mocks.loadState === 'error' ? 'boom' : null;
    },
    sets: [
      { id: 'x1', artist: 'Zebra Band', stageId: 'st1', dayIndex: 0, date: '2020-04-24', startTime: '20:00', endTime: '21:00' },
      { id: 'a', artist: 'Artist A', stageId: 'st1', dayIndex: 0, date: '2020-04-24', startTime: '18:00', endTime: '19:00' },
    ],
    days: [{ date: '2020-04-24', label: 'Friday' }],
    stages: [{ id: 'st1', name: 'Main', festivalId: 'f1', color: '#496ea2' }],
  };
  const hook = (sel: (s: typeof state) => unknown) => sel(state);
  return { useFestivalStore: hook, useAuthStore: hook };
});
vi.mock('../components/features/RatingButtons', () => ({
  default: ({ onRated, showCaption }: { onRated?: (n: number) => void; showCaption?: boolean }) => (
    <button type="button" data-show-caption={String(showCaption)} onClick={() => onRated?.(5)}>
      rate-five
    </button>
  ),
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

const festival = { id: 'f1', name: 'Past Fest', timeZone: 'UTC', days: [{ date: '2020-04-24', label: 'Friday' }] };
const planned = (over: Record<string, unknown>) => ({
  setId: 'a',
  artist: 'Artist A',
  stageId: 'st1',
  stageName: 'Main',
  dayIndex: 0,
  startTime: '18:00',
  endTime: '19:00',
  rating: null,
  note: null,
  caught: null,
  ...over,
});
const future = { ...festival, id: 'f1', days: [{ date: '2999-04-24', label: 'Friday' }] };

function renderPage() {
  return renderWithQueryClient(<CaughtPage />);
}

describe('CaughtPage', () => {
  beforeEach(() => {
    mocks.fail = false;
    mocks.current = { id: 'f1' };
    mocks.loadState = 'ready';
    mocks.search = { festival: 'f1' };
    mocks.markCaught.mockClear();
    mocks.toast.mockClear();
    mocks.toastError.mockClear();
    mocks.festivalsLoaded = true;
    mocks.archived = false;
    mocks.wrap = {
      festival,
      planned: [planned({}), planned({ setId: 'b', artist: 'Artist B', dayIndex: 1, startTime: '19:00', caught: true })],
      caughtExtra: [],
    };
  });

  it('groups sets by day with headings and a count line', async () => {
    mocks.wrap = { festival, planned: [planned({ caught: true }), planned({ setId: 'c', artist: 'C', caught: false })] };
    renderPage();
    expect(await screen.findByRole('heading', { level: 2, name: 'Friday' })).toBeInTheDocument();
    expect(screen.getByText('1 seen · 1 missed')).toBeInTheDocument();
  });

  it('toggles Saw it and Missed it through markCaught', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Saw it, Artist A' }));
    expect(mocks.markCaught).toHaveBeenLastCalledWith('a', true, 'u1');
    expect(screen.getByRole('button', { name: 'Saw it, Artist A' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Saw it, Artist A' }));
    expect(mocks.markCaught).toHaveBeenLastCalledWith('a', null, 'u1');
    fireEvent.click(screen.getByRole('button', { name: 'Missed it, Artist A' }));
    expect(mocks.markCaught).toHaveBeenLastCalledWith('a', false, 'u1');
  });

  it('says the festival has not started, with no list or add button, for an upcoming festival', async () => {
    mocks.wrap = { festival: future, planned: [planned({})] };
    renderPage();
    expect(await screen.findByText("The festival hasn't started")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Saw it, Artist A' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add a set I caught' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Browse the lineup' })).toBeInTheDocument();
  });

  it('says the festival is not found on a 404', async () => {
    mocks.fail = 'notFound';
    renderPage();
    expect(await screen.findByText('Festival not found')).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load your sets")).toBeNull();
    expect(screen.getByRole('button', { name: 'Choose a festival' })).toBeInTheDocument();
  });

  it('shows the rating scale only after Saw it, and prints no caption on any row', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'Saw it, Artist A' });
    // Artist B is already marked seen, Artist A is not.
    expect(screen.getAllByText('rate-five')).toHaveLength(1);
    expect(screen.queryByText('Mark what you saw, then rate it.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Saw it, Artist A' }));
    const scales = screen.getAllByText('rate-five');
    expect(scales).toHaveLength(2);
    for (const scale of scales) expect(scale).toHaveAttribute('data-show-caption', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Missed it, Artist A' }));
    expect(screen.getAllByText('rate-five')).toHaveLength(1);
  });

  it('marks a set as seen when it is rated', async () => {
    mocks.wrap = { festival, planned: [planned({ caught: false })], caughtExtra: [] };
    renderPage();
    await screen.findByRole('button', { name: 'Saw it, Artist A' });
    expect(screen.queryByText('rate-five')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Saw it, Artist A' }));
    fireEvent.click(screen.getByText('rate-five'));
    expect(mocks.markCaught).toHaveBeenCalledWith('a', true, 'u1');
  });

  it('adds a set from the lineup and removes it again', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Add a set I caught' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Add a set I caught' }), { target: { value: 'zebra' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Zebra Band' }));
    expect(mocks.markCaught).toHaveBeenLastCalledWith('x1', true, 'u1');
    const row = (await screen.findByText('Zebra Band')).closest('li')!;
    expect(within(row).getByText('Added')).toBeInTheDocument();
    fireEvent.click(within(row).getByRole('button', { name: 'Remove Zebra Band' }));
    expect(mocks.markCaught).toHaveBeenLastCalledWith('x1', null, 'u1');
    await waitFor(() => expect(screen.queryByText('Added')).toBeNull());
  });

  it('gives the focus to the add button after the last set is removed', async () => {
    mocks.wrap = { festival, planned: [], caughtExtra: [planned({ setId: 'x', artist: 'Artist X', caught: true })] };
    renderPage();
    const remove = await screen.findByRole('button', { name: 'Remove Artist X' });
    // On a busy device the next frame comes before the list is drawn again.
    const frame = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => (run(0), 0));
    fireEvent.click(remove);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add a set I caught' })).toHaveFocus());
    frame.mockRestore();
    expect(screen.queryByText('Artist X')).toBeNull();
  });

  it('shows the empty state and still offers the add section', async () => {
    mocks.wrap = { festival, planned: [] };
    renderPage();
    expect(await screen.findByText('Nothing to mark yet')).toBeInTheDocument();
    // This festival is over, so picking from the lineup is no longer a way in.
    expect(screen.getByText('Add a set you caught.')).toBeInTheDocument();
    const add = screen.getByRole('button', { name: 'Add a set I caught' });
    // The only action on an empty page: filled and centred, as the empty-state copy above it is.
    expect(add.className).toContain('bg-accent-aqua');
    expect(add.parentElement!.className).toContain('justify-center');
  });

  it('is a read-only list on an archived festival', async () => {
    mocks.archived = true;
    mocks.wrap = {
      festival,
      planned: [planned({}), planned({ setId: 'b', artist: 'Artist B', rating: 5 }), planned({ setId: 'c', artist: 'Artist C', caught: false })],
      caughtExtra: [planned({ setId: 'x', artist: 'Artist X', caught: true })],
    };
    renderPage();
    await screen.findByText('Artist A');
    const row = (artist: string) => screen.getByText(artist).closest('li')!;
    expect(within(row('Artist A')).getByText('Not marked')).toBeInTheDocument();
    expect(within(row('Artist B')).getByText('Saw it · Fire')).toBeInTheDocument();
    expect(within(row('Artist C')).getByText('Missed it')).toBeInTheDocument();
    expect(within(row('Artist X')).getByText('Saw it')).toBeInTheDocument();
    expect(screen.getByText('2 seen · 1 missed')).toBeInTheDocument();
    expect(screen.queryByText('Added')).toBeNull();
    expect(screen.queryByText('Mark what you saw, then rate it.')).toBeNull();
    // Only the rows, which open the set or the artist, and the day are left to press.
    for (const button of screen.getAllByRole('button')) expect(button).toHaveAccessibleName(/^(Artist [ABCX], 6:00 PM to 7:00 PM, Main|Friday)$/);
  });

  it('asks for nothing when an archived festival has no picks or marks', async () => {
    mocks.archived = true;
    mocks.wrap = { festival, planned: [] };
    renderPage();
    expect(await screen.findByText('Nothing marked')).toBeInTheDocument();
    expect(screen.getByText("You didn't pick or mark any sets at this festival.")).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('keeps the skeleton while the archived state is unknown', async () => {
    mocks.archived = undefined;
    const client = createTestQueryClient();
    renderWithQueryClient(<CaughtPage />, client);
    await waitFor(() => expect(client.getQueryData(['wrap', 'f1'])).toBeDefined());
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByText('Artist A')).toBeNull();
  });

  it.each([
    ['several days', [planned({}), planned({ setId: 'b', artist: 'Artist B', dayIndex: 1 })]],
    ['one day', [planned({})]],
  ])('keeps the one 640 wide column to read with %s', async (_case, sets) => {
    mocks.wrap = { festival, planned: sets };
    renderPage();
    const day = (await screen.findByRole('heading', { level: 2, name: 'Friday' })).closest('section')!;
    expect(day.parentElement).not.toHaveClass('page-panes');
    expect(day.parentElement).toHaveClass('max-w-[640px]');
    expect(day.parentElement!.className).not.toMatch(/lg:max-w/);
  });

  it('folds a day and opens it again, with its count beside the name', async () => {
    renderPage();
    const friday = await screen.findByRole('button', { name: 'Friday' });
    expect(friday).toHaveAttribute('aria-expanded', 'true');
    expect(friday).toHaveAccessibleDescription('1 set');
    fireEvent.click(friday);
    expect(friday).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Artist A')).toBeNull();
    // The other day stays as it was.
    expect(screen.getByText('Artist B')).toBeInTheDocument();
    fireEvent.click(friday);
    expect(screen.getByText('Artist A')).toBeInTheDocument();
  });

  it('starts with the days that have begun open and the ones to come folded', async () => {
    const soon = { ...festival, days: [{ date: '2020-04-24', label: 'Friday' }, { date: '2999-04-27', label: 'Saturday' }] };
    mocks.wrap = { festival: soon, planned: [planned({}), planned({ setId: 'b', artist: 'Artist B', dayIndex: 1 })] };
    renderPage();
    expect(await screen.findByRole('button', { name: 'Friday' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Saturday' })).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Saturday' }));
    expect(screen.getByText('Not played yet')).toBeInTheDocument();
  });

  it('opens the set from the whole row, in the colour of its stage', async () => {
    renderPage();
    const row = await screen.findByRole('button', { name: 'Artist A, 6:00 PM to 7:00 PM, Main' });
    expect(row.closest('li')!.querySelector('[style*="background-color"]')).toHaveStyle({ backgroundColor: '#496ea2' });
    fireEvent.click(row);
    expect(useUIStore.getState().detailSet?.id).toBe('a');
    useUIStore.getState().setDetailSet(null);
  });

  it('has the way back to the picks above the title', async () => {
    renderPage();
    const back = await screen.findByRole('link', { name: 'Back to picks' });
    expect(back).toHaveAttribute('href', '/picks');
    expect(back.compareDocumentPosition(screen.getByRole('heading', { level: 1 })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('offers the lineup, not only Add, while the festival still runs', async () => {
    const running = { ...festival, days: [{ date: '2020-04-24', label: 'Friday' }, { date: '2999-04-25', label: 'Saturday' }] };
    mocks.wrap = { festival: running, planned: [] };
    renderPage();
    expect(await screen.findByText('After your first set ends, it shows up here.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Browse the lineup' }));
    expect(mocks.navigate).toHaveBeenCalledWith({ to: '/' });
    expect(screen.getByRole('button', { name: 'Add a set I caught' }).className).not.toContain('bg-accent-aqua');
  });

  it('keeps the add button a quiet chip when the list has rows', async () => {
    renderPage();
    const add = await screen.findByRole('button', { name: 'Add a set I caught' });
    expect(add.className).not.toContain('bg-accent-aqua');
  });

  it('shows a retry action when the load fails', async () => {
    mocks.fail = true;
    renderPage();
    expect(await screen.findByText("Couldn't load your sets")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.getByText('Check your connection, then try again.')).toBeInTheDocument();
  });

  it('does not blame the connection when the server fails', async () => {
    mocks.fail = 'server';
    renderPage();
    expect(await screen.findByText('Something went wrong on our side. Try again in a minute.')).toBeInTheDocument();
    expect(screen.queryByText('Check your connection, then try again.')).toBeNull();
  });

  it('puts the one add toggle under the count line, before the day sections, and confirms an add', async () => {
    renderPage();
    const toggle = await screen.findByRole('button', { name: 'Add a set I caught' });
    expect(screen.queryByRole('button', { name: 'Add a set' })).toBeNull();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const firstDay = screen.getByRole('heading', { name: 'Friday' });
    expect(toggle.compareDocumentPosition(firstDay) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Add a set I caught' }), { target: { value: 'zebra' } });
    expect(screen.getByText('1 set')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add Zebra Band' }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith('Added Zebra Band to Friday', 'success'));
  });

  it('says one thing about an add or a remove: that it is done, or that it was not saved', async () => {
    mocks.wrap = { festival, planned: [], caughtExtra: [planned({ setId: 'y', artist: 'Yak Band', caught: true })] };
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Add a set I caught' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Add a set I caught' }), { target: { value: 'zebra' } });
    mocks.markCaught.mockRejectedValueOnce(new Error('refused'));
    fireEvent.click(screen.getByRole('button', { name: 'Add Zebra Band' }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledTimes(1));
    mocks.markCaught.mockRejectedValueOnce(new Error('refused'));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Yak Band' }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledTimes(2));
    expect(mocks.toast).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Yak Band' }));
    await waitFor(() => expect(mocks.toast.mock.calls).toEqual([['Removed Yak Band', 'success']]));
  });

  it('names the day a set after midnight starts on, and the day it is listed under once added', async () => {
    mocks.wrap = {
      festival,
      planned: [planned({ setId: 'x1', artist: 'Zebra Band' })],
      caughtExtra: [],
    };
    mocks.current = { id: 'other' };
    renderPage();
    const add = await screen.findByRole('button', { name: 'Add a set I caught' });
    // The panel loads the lineup of a festival that is not the open one.
    mocks.wrap = {
      stages: [{ id: 'st1', name: 'Main' }],
      days: [{ date: '2020-04-24', label: 'Friday', sets: [{ id: 'n1', artist: 'Night Band', stageId: 'st1', startTime: '00:30', endTime: '02:00' }] }],
    };
    fireEvent.click(add);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Add a set I caught' }), { target: { value: 'night' } });
    expect(await screen.findByText('Sat 12:30–2 AM, Main')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add Night Band' }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith('Added Night Band to Friday', 'success'));
  });

  it('shows the loading skeleton, not the empty state, while festivals load', () => {
    mocks.search = {};
    mocks.current = null;
    mocks.festivalsLoaded = false;
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'What you caught' })).toBeInTheDocument();
    expect(screen.queryByText('No festival selected')).toBeNull();
  });

  it('shows the festival load error with no festival when the list failed to load', () => {
    mocks.search = {};
    mocks.current = null;
    mocks.loadState = 'error';
    renderPage();
    expect(screen.getByText('load-error')).toBeInTheDocument();
    expect(screen.queryByText('No festival selected')).toBeNull();
  });

  it('asks for a festival when none is chosen', () => {
    mocks.search = {};
    mocks.current = null;
    renderPage();
    expect(screen.getByText('No festival selected')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add a set I caught' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Choose a festival' }));
    expect(mocks.navigate).toHaveBeenCalledWith({ to: '/' });
  });

  it('keeps the list and shows a stale banner when a background refetch fails', async () => {
    renderPage();
    const sawIt = await screen.findByRole('button', { name: 'Saw it, Artist A' });
    mocks.fail = true;
    mocks.markCaught.mockRejectedValueOnce(new Error('offline'));
    fireEvent.click(sawIt);
    expect(await screen.findByText("Can't refresh. Showing what we have.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Saw it, Artist A' })).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load your sets")).toBeNull();

    // The retry keeps the focus while it waits for the answer.
    Object.assign(mocks, { fail: 'noAnswer' });
    const retry = screen.getByRole('button', { name: 'Try again' });
    retry.focus();
    fireEvent.click(retry);
    await waitFor(() => expect(retry).toHaveAttribute('aria-busy', 'true'));
    expect(retry).toBeEnabled();
    expect(retry).toHaveFocus();
  });

  it('shows a missing artist as plain text, not an artist button', async () => {
    mocks.wrap = { festival, planned: [planned({ setId: 'elsewhere', artist: null })] };
    renderPage();
    expect(await screen.findByText('Unknown artist')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(Open )?Unknown artist/ })).toBeNull();
  });

  it('opens every artist of a B2B set from the row of a set that is not in the loaded lineup', async () => {
    mocks.wrap = { festival, planned: [planned({ setId: 'elsewhere', artist: 'A b2b B' })] };
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /^A b2b B, / }));
    expect(useArtistSheetStore.getState()).toMatchObject({ isOpen: true, target: { title: 'A b2b B', artists: [{ name: 'A' }, { name: 'B' }] } });
    useArtistSheetStore.getState().close();
  });
});
