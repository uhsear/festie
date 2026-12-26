import { describe, it, expect, vi, beforeEach, onTestFinished } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const state: Record<string, unknown> = {};
const NOW = Date.UTC(2099, 0, 20, 12);

const auth = { user: { id: 'u1' } as { id: string } | null };
vi.mock('@festie/shared/stores', () => ({
  useFestivalStore: (sel: (s: Record<string, unknown>) => unknown) => sel(state),
  useAuthStore: (sel: (s: typeof auth) => unknown) => sel(auth),
}));
vi.mock('../../hooks/useSetStatus', () => ({ useNow: () => NOW }));
// The viewer's marks come from shared hooks that read the real store; the tests drive them directly.
const interest = {
  marks: {} as Record<string, { state?: string; priority?: string }>,
  rows: [] as unknown[],
  toggle: vi.fn((_id: string) => Promise.resolve()),
  setPriority: vi.fn((_id: string, _p: string | null) => Promise.resolve()),
  clear: vi.fn(),
};
vi.mock('@festie/shared/hooks/useInterest', () => ({
  useInterest: (id: string) => ({
    mark: interest.marks[id],
    marked: id in interest.marks,
    priority: id in interest.marks ? (interest.marks[id]!.priority ?? 'want-to-see') : null,
    toggle: () => interest.toggle(id),
    setPriority: (p: string | null) => interest.setPriority(id, p),
  }),
  useInterestedRows: () => interest.rows,
}));
vi.mock('@festie/shared/hooks/usePickClear', () => ({ useInterestClear: () => interest.clear }));
vi.mock('../../hooks/useUndoNotifier', () => ({ useUndoNotifier: () => ({}) }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, params, children, ...rest }: { to: string; params: { setId: string }; children: React.ReactNode }) => (
    <a href={to.replace('$setId', params.setId)} {...rest}>
      {children}
    </a>
  ),
}));

import { useArtistSheetStore } from '@festie/shared/stores/artistSheetStore';
import { useAnnouncedLineup } from '@festie/shared/hooks/useAnnouncedLineup';
import AnnouncedLineupView from './AnnouncedLineup';
import ArtistSheetHost from './ArtistSheetHost';

// The routes compute the model once and pass it in; the tests do the same.
function AnnouncedLineup() {
  return (
    <>
      <AnnouncedLineupView model={useAnnouncedLineup(NOW)} />
      <ArtistSheetHost />
    </>
  );
}

/** `w-full` with the grid's `max-md:mx-6` made the page scroll sideways on a phone; a block fills the width without it. */
const expectNoFixedPhoneWidth = (name: string) => {
  const classes = screen.getByRole('region', { name }).className.split(' ');
  expect(classes).toContain('md:w-full');
  expect(classes).not.toContain('w-full');
};

const entry = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  artists: [{ name }],
  displayName: null,
  tier: null,
  dayDate: null,
  status: 'announced',
  announcedAt: '2098-12-01',
  linkedSetIds: [],
  ...extra,
});
const day = (date: string, label: string) => ({ id: label, festivalId: 'f', date, label, createdAt: '', updatedAt: '' });
const set = (id: string, artist: string, dayIndex: number, startTime = '') => ({
  id,
  festivalId: 'f',
  stageId: 'main',
  artist,
  dayIndex,
  startTime,
  endTime: '',
  createdAt: '',
  updatedAt: '',
});

function setFestival(lineup: unknown[], sets: unknown[] = [], extra: Record<string, unknown> = {}) {
  Object.assign(state, {
    currentFestival: {
      id: 'f',
      name: 'Names Fest',
      b2bSeparator: 'b2b',
      publishedAt: '2098-12-15T00:00:00.000Z',
      startDate: '2099-02-06',
      endDate: '2099-02-07',
      lineup,
      ...extra,
    },
    days: [day('2099-02-06', 'Fri'), day('2099-02-07', 'Sat')],
    sets,
    stages: [{ id: 'main', name: 'Main Stage' }],
    selectedDay: 0,
    searchQuery: '',
  });
}

const names = (container: HTMLElement) => [...container.querySelectorAll('li')].map((li) => li.firstElementChild?.textContent);

describe('AnnouncedLineup', () => {
  beforeEach(() => {
    window.localStorage.clear();
    for (const key of Object.keys(state)) delete state[key];
    interest.marks = {};
    interest.rows = [];
    interest.toggle.mockClear();
    interest.setPriority.mockClear();
    interest.clear.mockClear();
  });

  it('renders nothing for a festival with no announced acts, or one that is over', () => {
    setFestival([]);
    const { container, rerender } = render(<AnnouncedLineup />);
    expect(container).toBeEmptyDOMElement();
    setFestival([entry('1', 'A')], [], { startDate: '2098-01-01', endDate: '2098-01-02' });
    state.days = [day('2098-01-01', 'Fri')];
    rerender(<AnnouncedLineup />);
    expect(container).toBeEmptyDOMElement();
  });

  it('with no sets: counts the acts, says set times are not out, and lists the poster by tier', () => {
    setFestival([
      entry('1', 'Low Act', { tier: 3 }),
      entry('2', 'Top Act', { tier: 1 }),
      entry('3', 'Loose Act'),
      entry('4', 'Gone Act', { status: 'cancelled' }),
    ]);
    const { container } = render(<AnnouncedLineup />);
    expect(screen.getByText('3 acts announced · Set times TBA')).toBeInTheDocument();
    expect(screen.getByText("Set times aren't out yet. Mark the acts you want to see.")).toBeInTheDocument();
    expect(names(container)).toEqual(['Top Act', 'Low Act', 'Loose Act', 'Gone Act']);
    expect(screen.getAllByText('Day TBA')).toHaveLength(3);
    expect(screen.getByText('Gone Act')).toHaveClass('line-through');
    expect(screen.getByRole('heading', { name: 'Cancelled' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Full lineup' })).not.toBeInTheDocument();
  });

  it('sets no fixed width below md, as a list or as search results', () => {
    setFestival([entry('1', 'Top Act')]);
    const { rerender } = render(<AnnouncedLineup />);
    expectNoFixedPhoneWidth('Announced lineup');
    state.searchQuery = 'top';
    rerender(<AnnouncedLineup />);
    expectNoFixedPhoneWidth('Announced acts');
  });

  it('switches to A-Z with letter headings and remembers the choice on the device', async () => {
    setFestival([entry('1', 'Zeds Dead'), entry('2', 'The Alpha'), entry('3', 'Bacardi')]);
    const { container } = render(<AnnouncedLineup />);
    expect(screen.getByRole('button', { name: 'Poster' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'A-Z' }));
    expect([...container.querySelectorAll('h3')].map((h) => h.textContent)).toEqual(['A', 'B', 'Z']);
    expect(window.localStorage.getItem('festie.lineupView')).toBe('az');
  });

  it('flows a long lineup into columns on wider screens, one column set per view, rows never split', async () => {
    setFestival([entry('1', 'Zeds Dead', { tier: 1 }), entry('2', 'The Alpha'), entry('3', 'Bacardi')]);
    const { container } = render(<AnnouncedLineup />);
    for (const ul of container.querySelectorAll('ul')) expect(ul).toHaveClass('sm:columns-2', 'lg:columns-3', 'xl:columns-4');
    for (const li of container.querySelectorAll('li')) expect(li).toHaveClass('break-inside-avoid');
    await userEvent.click(screen.getByRole('button', { name: 'A-Z' }));
    const azGroups = container.querySelector('h3')?.parentElement?.parentElement;
    expect(azGroups).toHaveClass('sm:columns-2', 'lg:columns-3', 'xl:columns-4');
    for (const ul of azGroups?.querySelectorAll('ul') ?? []) expect(ul.className).not.toContain('columns');
  });

  it("follows the selected day: that day's acts first, then the Day TBA acts", () => {
    setFestival([
      entry('1', 'Day TBA Act'),
      entry('2', 'Friday Act', { dayDate: '2099-02-06' }),
      entry('3', 'Saturday Act', { dayDate: '2099-02-07' }),
    ]);
    const { container, rerender } = render(<AnnouncedLineup />);
    expect(names(container)).toEqual(['Friday Act', 'Day TBA Act']);
    expect(screen.getByText('Fri · Stage and time TBA')).toBeInTheDocument();
    state.selectedDay = 1;
    rerender(<AnnouncedLineup />);
    expect(names(container)).toEqual(['Saturday Act', 'Day TBA Act']);
  });

  it('with some sets: leaves covered acts out of the default list and brings them back under "Full lineup"', async () => {
    setFestival(
      [entry('1', 'Covered Act'), entry('2', 'Open Act', { dayDate: '2099-02-06' }), entry('3', 'Untimed Act')],
      [set('s1', 'Covered Act', 0, '20:00'), set('s2', 'Untimed Act', 0)],
    );
    const { container } = render(<AnnouncedLineup />);
    expect(screen.getByText('2 of 3 acts are on the timetable')).toBeInTheDocument();
    expect(names(container)).toEqual(['Open Act']);
    expect(screen.getByText('Not on the timetable yet')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Full lineup' }));
    expect(screen.getByRole('button', { name: 'Full lineup' })).toHaveAttribute('aria-pressed', 'true');
    const covered = screen.getByRole('link', { name: /Covered Act/ });
    expect(covered).toHaveAttribute('href', '/set/s1');
    expect(covered).toHaveTextContent('Fri · 8:00 PM · Main Stage');
    expect(screen.getByRole('link', { name: /Untimed Act/ })).toHaveTextContent('Fri · Main Stage · Time TBA');
  });

  it('says every act is on the timetable when none is left to list', () => {
    setFestival([entry('1', 'Covered Act')], [set('s1', 'Covered Act', 0, '20:00')]);
    render(<AnnouncedLineup />);
    expect(screen.getByText('1 of 1 act is on the timetable')).toBeInTheDocument();
    expect(screen.getByText(/Every announced act for this day is on the timetable/)).toBeInTheDocument();
  });

  it('marks an act announced after publish as New', () => {
    setFestival([entry('1', 'Fresh Act', { announcedAt: '2099-01-10' }), entry('2', 'Draft Act', { announcedAt: '2098-12-10' })]);
    render(<AnnouncedLineup />);
    const fresh = screen.getByText('Fresh Act').closest('li')!;
    expect(within(fresh).getByText('New')).toBeInTheDocument();
    expect(within(screen.getByText('Draft Act').closest('li')!).queryByText('New')).not.toBeInTheDocument();
  });

  it('a search shows only the matching acts that have no set, under "Announced acts", on every day', () => {
    setFestival(
      [
        entry('1', 'Alpha'),
        entry('2', 'Alpine', { dayDate: '2099-02-07' }),
        entry('3', 'Alps'),
        entry('4', 'Beta'),
      ],
      [set('s1', 'Alps', 0, '20:00')],
    );
    state.searchQuery = 'al';
    const { container } = render(<AnnouncedLineup />);
    expect(screen.getByRole('heading', { name: 'Announced acts' })).toBeInTheDocument();
    expect(names(container)).toEqual(['Alpha', 'Alpine']);
    expect(screen.queryByText(/acts announced/)).not.toBeInTheDocument();
  });

  it('shows nothing for a search that matches no announced act', () => {
    setFestival([entry('1', 'Alpha')]);
    state.searchQuery = 'zzz';
    const { container } = render(<AnnouncedLineup />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('AnnouncedLineup interest marks', () => {
  beforeEach(() => {
    useArtistSheetStore.setState({ target: null, isOpen: false });
  });
  const COPY = 'Marked acts become want-to-see picks when sets are out. Your crew sees your picks.';
  const interestedRow = (id: string, name: string, status: string, extra: Record<string, unknown> = {}) => ({
    entry: entry(id, name),
    mark: { state: status === 'in-picks' || status === 'not-in-picks' ? 'converted' : 'open' },
    cover: { setIds: [], state: status === 'waiting' ? 'announced' : 'scheduled', dayIndex: 0 },
    status,
    pickedWhen: null,
    addSetIds: [],
    ...extra,
  });

  beforeEach(() => {
    window.localStorage.clear();
    for (const key of Object.keys(state)) delete state[key];
    interest.marks = {};
    interest.rows = [];
    interest.toggle.mockClear();
  });

  it('puts an Interested toggle on acts without a set, and none on scheduled or cancelled acts', async () => {
    setFestival(
      [entry('1', 'Open Act'), entry('2', 'Planned Act'), entry('3', 'Gone Act', { status: 'cancelled' })],
      [set('s1', 'Planned Act', 0, '20:00')],
    );
    render(<AnnouncedLineup />);
    await userEvent.click(screen.getByRole('button', { name: 'Full lineup' }));
    expect(screen.getAllByRole('button', { name: /^Interested in / }).map((b) => b.getAttribute('aria-label'))).toEqual([
      'Interested in Open Act',
    ]);
  });

  it('leaves the pick row out of the artist sheet of a cancelled act', async () => {
    setFestival([entry('3', 'Gone Act', { status: 'cancelled' })]);
    render(<AnnouncedLineup />);
    await userEvent.click(screen.getByRole('button', { name: 'Open Gone Act' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('button', { name: /Gone Act/ })).toBeNull();
  });

  it('puts the Must, Want and Maybe row in the artist sheet of an announced act, so a Must is never lost there', async () => {
    setFestival([entry('1', 'Open Act')]);
    interest.marks = { '1': { priority: 'must' } };
    render(<AnnouncedLineup />);
    await userEvent.click(screen.getByRole('button', { name: 'Open Open Act' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('button', { name: 'Interested in Open Act' })).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Must See: Open Act' }));
    expect(interest.clear).toHaveBeenCalledWith('1', 'Open Act');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Maybe: Open Act' }));
    expect(interest.setPriority).toHaveBeenCalledWith('1', 'maybe');
  });

  it('a tap calls the store toggle for that act, and a filled toggle reads pressed', async () => {
    setFestival([entry('1', 'Open Act'), entry('2', 'Marked Act')]);
    interest.marks = { '2': { state: 'open' } };
    render(<AnnouncedLineup />);
    expect(screen.getByRole('button', { name: 'Interested in Marked Act' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Interested in Open Act' }));
    expect(interest.toggle).toHaveBeenCalledWith('1');
  });

  it('shows the "marked acts become picks" line until the first mark, then keeps it away on this device', async () => {
    setFestival([entry('1', 'Open Act')]);
    const { unmount } = render(<AnnouncedLineup />);
    expect(screen.getByText(COPY)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Interested in Open Act' }));
    expect(screen.queryByText(COPY)).not.toBeInTheDocument();
    expect(window.localStorage.getItem('festie.interestCopySeen')).toBe('1');
    unmount();
    render(<AnnouncedLineup />);
    expect(screen.queryByText(COPY)).not.toBeInTheDocument();
  });

  it('tells a guest nothing about a crew, in the list or in the Interested view', async () => {
    onTestFinished(() => {
      auth.user = { id: 'u1' };
    });
    auth.user = null;
    setFestival([entry('1', 'Open Act')]);
    render(<AnnouncedLineup />);
    const guestCopy = 'Marked acts become want-to-see picks when sets are out.';
    expect(screen.getByText(guestCopy)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Interested \(/ }));
    expect(screen.getAllByText(guestCopy)).toHaveLength(2);
    expect(screen.queryByText(/Your crew/)).not.toBeInTheDocument();
  });

  it('the header counts marks, and the Interested view lists real-picks status with Add to picks', async () => {
    setFestival([entry('1', 'Wait Act'), entry('2', 'Picked Act'), entry('3', 'Dropped Act')], [set('s1', 'Dropped Act', 0, '20:00')]);
    interest.rows = [
      interestedRow('1', 'Wait Act', 'waiting'),
      interestedRow('2', 'Picked Act', 'in-picks', { pickedWhen: 'Fri · 10:00 PM · Main Stage' }),
      interestedRow('3', 'Dropped Act', 'not-in-picks', { addSetIds: ['s1'] }),
    ];
    const bulkSavePicks = vi.fn(() => Promise.resolve(1));
    state.bulkSavePicks = bulkSavePicks;
    render(<AnnouncedLineup />);
    expect(screen.getByText(/· 3 marked$/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Interested (3)' }));
    expect(window.localStorage.getItem('festie.lineupView')).toBe('interested');
    expect(screen.getByText('In your picks · Fri · 10:00 PM · Main Stage')).toBeInTheDocument();
    expect(screen.getByText('Not in your picks')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add to picks' }));
    expect(bulkSavePicks).toHaveBeenCalledWith(['s1'], 'want-to-see');
  });

  // jsdom has no layout. In a browser at 320px and 200% text the three stood 142px past the card.
  it('lets the view switch wrap at large text', () => {
    setFestival([entry('1', 'Open Act')]);
    render(<AnnouncedLineup />);
    expect(screen.getByRole('group', { name: 'Lineup view' })).toHaveClass('flex-wrap', 'rounded-xl', 'bg-bg-secondary');
  });

  it('an empty Interested view says so', async () => {
    setFestival([entry('1', 'Open Act')]);
    render(<AnnouncedLineup />);
    await userEvent.click(screen.getByRole('button', { name: 'Interested (0)' }));
    expect(screen.getByText('You have not marked any acts yet.')).toBeInTheDocument();
  });
  it('attributes a Spotify photo or genres in the act sheet with the logo and a link to the artist page', async () => {
    const page = 'https://open.spotify.com/artist/abc123';
    setFestival([
      entry('1', 'Spotify Act', { artists: [{ name: 'Spotify Act', photo: 'https://i.scdn.co/image/1', genres: ['House'], links: { spotify: page, instagram: 'https://instagram.com/act' } }] }),
      entry('2', 'Plain Act', { artists: [{ name: 'Plain Act', genres: ['House'] }] }),
    ]);
    render(<AnnouncedLineup />);
    await userEvent.click(screen.getByRole('button', { name: 'Open Spotify Act' }));
    const dialog = await screen.findByRole('dialog');
    const link = within(dialog).getByTestId('spotify-attribution');
    expect(link).toHaveAttribute('href', page);
    expect(link).toHaveAccessibleName('Listen on Spotify');
    // A bordered link like the others, first on their row.
    expect(link).toHaveClass('border', 'rounded-full');
    expect(link.nextElementSibling).toBe(within(dialog).getByRole('link', { name: 'Spotify Act on Instagram' }));
  });

  it('a search result opens its artist sheet', async () => {
    setFestival([entry('1', 'Alpha', { artists: [{ name: 'Alpha', genres: ['Techno'] }] }), entry('4', 'Beta')]);
    state.searchQuery = 'alp';
    render(<AnnouncedLineup />);
    await userEvent.click(screen.getByRole('button', { name: 'Open Alpha' }));
    expect(within(await screen.findByRole('dialog')).getByText('Techno')).toBeInTheDocument();
  });

  it('opens each artist of a B2B act on its own, and a timed act still links to its set', async () => {
    setFestival(
      [entry('1', 'Ana b2b Bo', { artists: [{ name: 'Ana' }, { name: 'Bo', genres: ['Garage'] }] })],
      [set('s1', 'Ana b2b Bo', 0, '20:00')],
    );
    state.searchQuery = '';
    render(<AnnouncedLineup />);
    await userEvent.click(screen.getByRole('button', { name: 'Full lineup' }));
    expect(screen.getByRole('link', { name: /Ana b2b Bo/ })).toHaveAttribute('href', '/set/s1');
    await userEvent.click(screen.getByRole('button', { name: 'Open Bo' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Garage')).toBeInTheDocument();
    expect(within(dialog).queryByText('Ana')).not.toBeInTheDocument();
  });

  it('tapping an act without a set opens its sheet with links, a pick row, and closes again', async () => {
    setFestival([
      entry('1', 'Open Act', {
        artists: [{ name: 'Open Act', genres: ['House'], links: { spotify: 'https://open.spotify.com/a', website: 'javascript:alert(1)' } }],
      }),
    ]);
    render(<AnnouncedLineup />);
    await userEvent.click(screen.getByRole('button', { name: 'Open Open Act' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('House')).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Open Act on Spotify' })).toHaveAttribute('href', 'https://open.spotify.com/a');
    expect(within(dialog).queryByRole('link', { name: 'Open Act on Website' })).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Want to See: Open Act' }));
    expect(interest.setPriority).toHaveBeenCalledWith('1', 'want-to-see');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    // The panel stays mounted while it leaves.
    await waitFor(() => expect(dialog).toHaveAttribute('data-state', 'closed'));
  });
});
