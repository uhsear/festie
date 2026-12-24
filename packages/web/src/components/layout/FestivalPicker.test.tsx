import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { closeForPageBack } from '../../hooks/usePageBackCloses';
import FestivalPicker from './FestivalPicker';

interface TestFestival {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  location?: string;
  slug?: string | null;
  scheduleProgress?: 'times' | 'days' | 'lineup' | null;
}

const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const state = {
  festivals: [] as TestFestival[],
  currentFestival: null as { id: string; name: string } | null,
  selectFestival: vi.fn(async (_id: string) => {}),
  isLoading: false,
  error: null as string | null,
  loadFestivals: vi.fn(async () => {}),
  archivedFestivals: [] as TestFestival[],
  archivedLoaded: false,
  archivedError: null as string | null,
  archivedLoading: false,
  loadArchivedFestivals: vi.fn(async () => {}),
};

vi.mock('@festie/shared/stores', () => ({
  useFestivalStore: (selector: (s: typeof state) => unknown) => selector(state),
  useAuthStore: (selector: (s: { user: null }) => unknown) => selector({ user: null }),
  useFollowStore: Object.assign(
    (selector: (s: { festivalIds: string[]; loaded: boolean }) => unknown) =>
      selector({ festivalIds: [], loaded: true }),
    { getState: () => ({ load: vi.fn(async () => {}), setFollowing: vi.fn(async () => {}) }) },
  ),
}));
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
  useLocation: () => ({ href: '/' }),
}));
const toastMock = vi.hoisted(() => vi.fn());
vi.mock('../../lib/toastContext', () => ({
  useToast: () => ({ toast: toastMock, toastError: vi.fn() }),
}));

const fest = (id: string, name: string, start: number, end: number, location?: string): TestFestival => ({
  id,
  name,
  startDate: day(start),
  endDate: day(end),
  location,
});

afterEach(() => {
  state.festivals = [];
  state.currentFestival = null;
  state.isLoading = false;
  state.error = null;
  state.archivedFestivals = [];
  state.archivedLoaded = false;
  state.archivedError = null;
  state.archivedLoading = false;
  vi.clearAllMocks();
});

// The dialog is its own chunk, loaded on the first touch of the trigger, so it appears a tick after the click.
// Warm the chunk like a pointerdown prefetch would, so the first test does not pay the cold transform.
beforeAll(() => import('./FestivalPickerDialog'));

async function openPicker() {
  fireEvent.click(screen.getByTestId('festival-select'));
  await screen.findByRole('dialog');
}

describe('FestivalPicker trigger', () => {
  it('shows the current festival name', () => {
    state.currentFestival = { id: 'a', name: 'Alpha Fest' };
    render(<FestivalPicker />);
    const trigger = screen.getByTestId('festival-select');
    expect(trigger).toHaveTextContent('Alpha Fest');
    expect(trigger).toHaveAttribute('data-festival-id', 'a');
    expect(trigger).toHaveAttribute('aria-label', 'Festival: Alpha Fest. Change festival');
  });

  it('gives the trigger a pressed state', () => {
    state.currentFestival = { id: 'a', name: 'Alpha Fest' };
    render(<FestivalPicker />);
    expect(screen.getByTestId('festival-select')).toHaveClass('press-scale');
  });

  it('shows a placeholder while loading and "Choose a festival" after', () => {
    state.isLoading = true;
    const { unmount, container } = render(<FestivalPicker />);
    expect(container.querySelector('.skeleton-shimmer')).toBeInTheDocument();
    expect(screen.queryByText('Select Festival')).not.toBeInTheDocument();
    unmount();
    state.isLoading = false;
    render(<FestivalPicker />);
    expect(screen.getByTestId('festival-select')).toHaveTextContent('Choose a festival');
  });
});

describe('FestivalPicker dialog', () => {
  it('closes when Back changes the page', async () => {
    render(<FestivalPicker />);
    await openPicker();
    act(() => closeForPageBack());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('groups festivals in order with dates and place, and marks the current one', async () => {
    state.festivals = [
      fest('past', 'Past Fest', -30, -28, 'Orlando'),
      fest('up', 'Upcoming Fest', 20, 22, 'Miami'),
      fest('live', 'Live Fest', -1, 1, 'Tampa'),
    ];
    state.currentFestival = { id: 'live', name: 'Live Fest' };
    render(<FestivalPicker />);
    await openPicker();
    const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual(['Live now', 'Upcoming', 'Just ended']);
    expect(screen.getByTestId('festival-option-up')).toHaveTextContent('Miami');
    // The place has its own truncating line, so a long venue never cuts the date.
    expect(screen.getByText('Miami')).toHaveClass('truncate');
    expect(screen.getByTestId('festival-option-live')).toHaveAttribute('aria-current', 'true');
    expect(screen.getByTestId('festival-option-past')).not.toHaveAttribute('aria-current');
  });

  it('puts an edition that is over under Just ended, even when a later edition is upcoming', async () => {
    state.festivals = [
      fest('nc-2026', 'North Coast 2026', 20, 22),
      fest('fk-2026', 'Forbidden Kingdom 2026', -30, -28),
      fest('fk-2027', 'Forbidden Kingdom 2027', 200, 202),
    ];
    render(<FestivalPicker />);
    await openPicker();
    const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual(['Upcoming', 'Just ended']);
    const ids = (name: string) =>
      Array.from(
        screen.getByRole('heading', { name }).closest('section')!.querySelectorAll('[data-testid^="festival-option-"]'),
      ).map((el) => el.getAttribute('data-testid'));
    expect(ids('Upcoming')).toEqual(['festival-option-nc-2026', 'festival-option-fk-2027']);
    expect(ids('Just ended')).toEqual(['festival-option-fk-2026']);
  });

  it('orders Just ended by most recently ended and puts Dates to come above it', async () => {
    state.festivals = [
      fest('x-2025', 'Old Fest 2025', -400, -398),
      fest('x-2026', 'Old Fest 2026', -30, -28),
      { id: 'tba', name: 'Someday Fest', startDate: '', endDate: '' },
      fest('now', 'Live Fest', -1, 1),
    ];
    render(<FestivalPicker />);
    await openPicker();
    const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual(['Live now', 'Dates to come', 'Just ended']);
    const past = screen.getByRole('heading', { name: 'Just ended' }).closest('section')!;
    expect(
      Array.from(past.querySelectorAll('[data-testid^="festival-option-"]')).map((el) => el.getAttribute('data-testid')),
    ).toEqual(['festival-option-x-2026', 'festival-option-x-2025']);
  });

  it('badges how far each festival\'s schedule has come, and none when no acts are out', async () => {
    state.festivals = [
      { ...fest('t', 'Times Fest', 10, 12), scheduleProgress: 'times' },
      { ...fest('d', 'Days Fest', 11, 13), scheduleProgress: 'days' },
      { ...fest('l', 'Lineup Fest', 12, 14), scheduleProgress: 'lineup' },
      { ...fest('n', 'Empty Fest', 13, 15), scheduleProgress: null },
      fest('o', 'Old Server Fest', 14, 16),
    ];
    render(<FestivalPicker />);
    await openPicker();
    expect(screen.queryByTestId('festival-progress-t')).not.toBeInTheDocument();
    expect(screen.getByTestId('festival-progress-d')).toHaveTextContent('Set times not out yet');
    expect(screen.getByTestId('festival-progress-l')).toHaveTextContent('Daily lineup not out yet');
    expect(screen.queryByTestId('festival-progress-n')).not.toBeInTheDocument();
    expect(screen.queryByTestId('festival-progress-o')).not.toBeInTheDocument();
  });

  it('drops the schedule badge once the festival has ended', async () => {
    state.festivals = [
      { ...fest('p', 'Past Fest', -9, -7), scheduleProgress: 'days' },
      { ...fest('u', 'Next Fest', 10, 12), scheduleProgress: 'days' },
    ];
    render(<FestivalPicker />);
    await openPicker();
    expect(screen.queryByTestId('festival-progress-p')).not.toBeInTheDocument();
    expect(screen.getByTestId('festival-progress-u')).toBeInTheDocument();
  });

  it('shows search only above 8 festivals and filters by name or location', async () => {
    state.festivals = Array.from({ length: 8 }, (_, i) => fest(`f${i}`, `Fest ${i}`, 10 + i, 12 + i));
    const { unmount } = render(<FestivalPicker />);
    await openPicker();
    expect(screen.queryByLabelText('Search festivals')).not.toBeInTheDocument();
    unmount();

    state.festivals.push(fest('f8', 'Needle', 30, 31, 'Haystack City'));
    render(<FestivalPicker />);
    await openPicker();
    fireEvent.change(screen.getByLabelText('Search festivals'), { target: { value: 'haystack' } });
    expect(screen.getByTestId('festival-option-f8')).toBeInTheDocument();
    expect(screen.queryByTestId('festival-option-f0')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search festivals'), { target: { value: 'zzz' } });
    expect(screen.getByTestId('festival-picker-live')).toHaveTextContent('No festival matches "zzz".');
    fireEvent.change(screen.getByLabelText('Search festivals'), { target: { value: 'haystack' } });
    expect(screen.getAllByRole('status').some((el) => el.textContent === '1 festival')).toBe(true);
  });

  it('shows the venue only, but still finds a festival by the rest of its address', async () => {
    state.festivals = Array.from({ length: 8 }, (_, i) => fest(`f${i}`, `Fest ${i}`, 10 + i, 12 + i));
    state.festivals.push(fest('f8', 'Needle', 30, 31, 'Fairgrounds · 4603 W Colonial Dr, Orlando'));
    render(<FestivalPicker />);
    await openPicker();
    expect(screen.getByText('Fairgrounds')).toHaveAttribute('title', 'Fairgrounds · 4603 W Colonial Dr, Orlando');
    fireEvent.change(screen.getByLabelText('Search festivals'), { target: { value: 'colonial' } });
    expect(screen.getByTestId('festival-option-f8')).toBeInTheDocument();
    expect(screen.queryByTestId('festival-option-f0')).not.toBeInTheDocument();
  });

  it('calls selectFestival and closes when a row is chosen', async () => {
    state.festivals = [fest('a', 'Alpha', 5, 6), fest('b', 'Beta', 8, 9)];
    render(<FestivalPicker />);
    await openPicker();
    fireEvent.click(screen.getByTestId('festival-option-b'));
    expect(state.selectFestival).toHaveBeenCalledWith('b');
    await waitFor(() => expect(screen.queryByTestId('festival-option-b')).not.toBeInTheDocument());
  });

  it('shows the load error with Retry instead of "No festivals yet."', async () => {
    state.error = 'Failed to load festivals';
    render(<FestivalPicker />);
    await openPicker();
    expect(screen.queryByText('No festivals yet.')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(state.loadFestivals).toHaveBeenCalled();
  });

  it('keeps a cached list and shows the error with Retry when a refresh fails', async () => {
    state.festivals = [fest('a', 'Alpha', 5, 6)];
    state.error = 'Failed to load festivals';
    render(<FestivalPicker />);
    await openPicker();
    expect(screen.getByRole('alert')).toHaveTextContent('Failed to load festivals');
    expect(screen.getByTestId('festival-option-a')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(state.loadFestivals).toHaveBeenCalled();
  });

  it('shows progress on the Retry buttons while a load is in flight', async () => {
    state.festivals = [fest('a', 'Alpha', 5, 6)];
    state.error = 'Failed to load festivals';
    state.isLoading = true;
    render(<FestivalPicker />);
    await openPicker();
    expect(screen.getByRole('button', { name: 'Retrying…' })).toHaveAttribute('aria-busy', 'true');
  });

  it('says Switching on the trigger until the chosen festival is in', async () => {
    let finish: () => void = () => {};
    state.selectFestival.mockImplementationOnce(() => new Promise<void>((r) => { finish = r; }));
    state.festivals = [fest('a', 'Alpha', 5, 6), fest('b', 'Beta', 8, 9)];
    state.currentFestival = { id: 'a', name: 'Alpha' };
    render(<FestivalPicker />);
    await openPicker();
    fireEvent.click(screen.getByTestId('festival-option-b'));
    await waitFor(() => expect(screen.getByTestId('festival-select')).toHaveTextContent('Switching…'));
    expect(screen.getByTestId('festival-select')).toHaveAttribute('aria-busy', 'true');
    finish();
    await waitFor(() => expect(screen.getByTestId('festival-select')).toHaveTextContent('Alpha'));
  });

  it('says "No festivals yet." for an empty loaded list', async () => {
    render(<FestivalPicker />);
    await openPicker();
    expect(screen.getByTestId('festival-picker-live')).toHaveTextContent('No festivals yet.');
  });
});

describe('FestivalPicker share', () => {
  const withSlug = (f: TestFestival, slug: string | null): TestFestival => ({ ...f, slug });
  const open = async () => {
    render(<FestivalPicker />);
    await openPicker();
  };
  const setNav = (share: unknown, writeText?: unknown) => {
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  };
  afterEach(() => setNav(undefined, undefined));

  it('renders Share only for festivals with a slug, on every group, without selecting', async () => {
    state.festivals = [
      withSlug(fest('live', 'Live Fest', -1, 1), 'live-fest'),
      withSlug(fest('past', 'Past Fest', -30, -28), 'past-fest'),
      withSlug(fest('up', 'Upcoming Fest', 20, 22), null),
    ];
    await open();
    expect(screen.getByLabelText('Share Live Fest')).toBeInTheDocument();
    expect(screen.getByLabelText('Share Past Fest')).toBeInTheDocument();
    expect(screen.queryByLabelText('Share Upcoming Fest')).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Share Live Fest'));
    expect(state.selectFestival).not.toHaveBeenCalled();
  });

  it('uses navigator.share with title, text and the /f/ url; AbortError shows no toast', async () => {
    const share = vi.fn().mockRejectedValue(new DOMException('x', 'AbortError'));
    setNav(share, vi.fn());
    state.festivals = [withSlug(fest('a', 'Alpha', 5, 6), 'alpha')];
    await open();
    fireEvent.click(screen.getByLabelText('Share Alpha'));
    await waitFor(() =>
      expect(share).toHaveBeenCalledWith({
        title: 'Alpha',
        text: 'Alpha lineup and set times on Festie',
        url: `${window.location.origin}/f/alpha?ref=share-festival`,
      }),
    );
    expect(toastMock).not.toHaveBeenCalled();
  });

  it('copies the link without navigator.share and toasts', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setNav(undefined, writeText);
    state.festivals = [withSlug(fest('a', 'Alpha', 5, 6), 'alpha')];
    await open();
    fireEvent.click(screen.getByLabelText('Share Alpha'));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/f/alpha?ref=share-festival`));
    expect(toastMock).toHaveBeenCalledWith('Link copied', 'success');
  });

  it('toasts the failure string when the clipboard rejects', async () => {
    setNav(undefined, vi.fn().mockRejectedValue(new Error('no')));
    state.festivals = [withSlug(fest('a', 'Alpha', 5, 6), 'alpha')];
    await open();
    fireEvent.click(screen.getByLabelText('Share Alpha'));
    await waitFor(() => expect(toastMock).toHaveBeenCalledWith("Couldn't share this festival. Try again.", 'error'));
  });
});

describe('FestivalPicker past festivals', () => {
  it('puts a Past festivals row at the bottom of the list, below every group', async () => {
    state.festivals = [fest('up', 'Upcoming Fest', 20, 22), fest('old', 'Over Fest', -30, -28)];
    render(<FestivalPicker />);
    await openPicker();
    const open = screen.getByTestId('festival-past-open');
    const lastGroup = screen.getByRole('heading', { name: 'Just ended' }).closest('section')!;
    expect(lastGroup.compareDocumentPosition(open) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(open).toHaveTextContent(/^Past festivals$/);
  });

  it('opens the archive, refetches it, and lists archived festivals', async () => {
    state.festivals = [fest('up', 'Upcoming Fest', 20, 22)];
    state.archivedFestivals = [fest('arch', 'Archived Fest', -400, -398, 'Orlando')];
    state.archivedLoaded = true;
    render(<FestivalPicker />);
    await openPicker();
    fireEvent.click(screen.getByTestId('festival-past-open'));
    expect(screen.getByTestId('festival-past-view')).toBeInTheDocument();
    expect(screen.getByTestId('festival-option-arch')).toHaveTextContent('Orlando');
    expect(screen.queryByTestId('festival-option-up')).not.toBeInTheDocument();
    // Refetched on every open, so a festival archived meanwhile appears.
    expect(state.loadArchivedFestivals).toHaveBeenCalledTimes(1);
  });

  it('asks the store for the archive when it opens', async () => {
    render(<FestivalPicker />);
    await openPicker();
    fireEvent.click(screen.getByTestId('festival-past-open'));
    expect(state.loadArchivedFestivals).toHaveBeenCalledTimes(1);
  });

  it('choosing an archived festival selects it, and Back returns to the main list', async () => {
    state.festivals = [fest('up', 'Upcoming Fest', 20, 22)];
    state.archivedFestivals = [fest('arch', 'Archived Fest', -400, -398)];
    state.archivedLoaded = true;
    render(<FestivalPicker />);
    await openPicker();
    fireEvent.click(screen.getByTestId('festival-past-open'));
    expect(screen.getByTestId('festival-past-back')).toHaveFocus();
    fireEvent.click(screen.getByTestId('festival-past-back'));
    expect(screen.getByTestId('festival-past-open')).toHaveFocus();
    expect(screen.getByTestId('festival-option-up')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('festival-past-open'));
    fireEvent.click(screen.getByTestId('festival-option-arch'));
    await waitFor(() => expect(state.selectFestival).toHaveBeenCalledWith('arch'));
  });

  it('says so when nothing is archived, and offers Retry when the load failed', async () => {
    state.archivedLoaded = true;
    const { unmount } = render(<FestivalPicker />);
    await openPicker();
    fireEvent.click(screen.getByTestId('festival-past-open'));
    expect(screen.getByTestId('festival-picker-live')).toHaveTextContent('No past festivals yet.');
    unmount();
    state.archivedLoaded = false;
    state.archivedError = "Couldn't load past festivals. Try again.";
    render(<FestivalPicker />);
    await openPicker();
    fireEvent.click(screen.getByTestId('festival-past-open'));
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load past festivals");
  });

  it('searches the archive past the threshold, and keeps a failed refresh visible over the stale list', async () => {
    state.archivedFestivals = Array.from({ length: 9 }, (_, i) => fest(`a${i}`, `Old Fest ${i}`, -400 - i, -398 - i));
    state.archivedLoaded = true;
    state.archivedError = "Couldn't load past festivals. Try again.";
    render(<FestivalPicker />);
    await openPicker();
    fireEvent.click(screen.getByTestId('festival-past-open'));
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load past festivals");
    expect(screen.getByTestId('festival-option-a0')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search past festivals'), { target: { value: 'fest 3' } });
    expect(screen.getByTestId('festival-option-a3')).toBeInTheDocument();
    expect(screen.queryByTestId('festival-option-a0')).not.toBeInTheDocument();
  });

  it('offers Search past festivals when a search matches nothing, keeping the query', async () => {
    state.festivals = Array.from({ length: 9 }, (_, i) => fest(`f${i}`, `Live Fest ${i}`, 10 + i, 12 + i));
    state.archivedFestivals = [fest('arch', 'Zebra Archive', -400, -398)];
    state.archivedLoaded = true;
    render(<FestivalPicker />);
    await openPicker();
    fireEvent.change(screen.getByLabelText('Search festivals'), { target: { value: 'zebra' } });
    expect(screen.getByTestId('festival-picker-live')).toHaveTextContent('No festival matches "zebra".');
    fireEvent.click(screen.getByRole('button', { name: 'Search past festivals' }));
    expect(screen.getByTestId('festival-option-arch')).toBeInTheDocument();
  });

  it('keeps the past search field visible while a query is set, under the threshold', async () => {
    state.festivals = Array.from({ length: 9 }, (_, i) => fest(`f${i}`, `Live Fest ${i}`, 10 + i, 12 + i));
    state.archivedFestivals = [fest('arch', 'Zebra Archive', -400, -398)];
    state.archivedLoaded = true;
    render(<FestivalPicker />);
    await openPicker();
    fireEvent.change(screen.getByLabelText('Search festivals'), { target: { value: 'nomatch' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search past festivals' }));
    expect(screen.getByLabelText('Search past festivals')).toHaveValue('nomatch');
  });
});

describe('FestivalPicker open and close', () => {
  it('renders no dialog until the pill is pressed, then closes with Escape and returns focus to the pill', async () => {
    state.festivals = [fest('live', 'Live Fest', -1, 1)];
    state.currentFestival = { id: 'live', name: 'Live Fest' };
    render(<FestivalPicker />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    const pill = screen.getByTestId('festival-select');
    pill.focus();
    await openPicker();
    expect(screen.getByRole('dialog', { name: 'Choose a festival' })).toBeInTheDocument();
    expect(pill).toHaveAttribute('aria-expanded', 'true');

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(pill).toHaveAttribute('aria-expanded', 'false');
    expect(pill).toHaveFocus();

    await openPicker();
    expect(screen.getByTestId('festival-option-live')).toBeInTheDocument();
  });

  it('starts loading the dialog chunk when the pill is touched, before it is opened', async () => {
    state.currentFestival = { id: 'live', name: 'Live Fest' };
    render(<FestivalPicker />);
    fireEvent.pointerDown(screen.getByTestId('festival-select'));
    fireEvent.click(screen.getByTestId('festival-select'));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });
});
