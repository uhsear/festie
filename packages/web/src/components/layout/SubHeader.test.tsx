import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import SubHeader from './SubHeader';

// Minimal store state used by SubHeader. Selectors are applied against this.
const storeState = {
  festivals: [{ id: 'f1', name: 'Festival One' }],
  currentFestival: { id: 'f1', name: 'Festival One' },
  selectFestival: vi.fn(),
  stages: [
    { id: 's1', name: 'Main Stage' },
    { id: 's2', name: 'Forest' },
    { id: 's3', name: 'Dome' },
  ],
  days: [
    { id: 'd1', label: 'Fri', date: '2026-05-29' },
    { id: 'd2', label: 'Sat', date: '2026-05-30' },
  ],
  selectedDay: 0,
  activeStages: [] as string[],
  activeGenres: [] as string[],
  setActiveGenres: vi.fn(),
  sets: [] as unknown[],
  searchQuery: '',
  setSelectedDay: vi.fn(),
  setActiveStages: vi.fn(),
  setSearchQuery: vi.fn(),
  // My picks toggle: gated on currentProfile + currentFestival.
  currentProfile: { id: 'p1', picks: { set1: 'must' } } as { id: string; picks: Record<string, string> } | null,
  onlyMine: false,
  setOnlyMine: vi.fn(),
  isLoading: false,
  festivalsLoaded: false,
  error: null as string | null,
  hiddenDays: [] as number[],
  setHiddenDays: vi.fn(),
  scheduleView: null as string | null,
  setScheduleView: vi.fn(),
  scheduleGroupBy: 'time',
  setScheduleGroupBy: vi.fn(),
};
const authState = { user: { id: 'u1' } as { id: string } | null };

vi.mock('@festie/shared/stores', () => ({
  useFestivalStore: (selector: (s: typeof storeState) => unknown) => selector(storeState),
  useAuthStore: (selector: (s: typeof authState) => unknown) => selector(authState),
}));

vi.mock('@festie/shared/hooks/useAnnouncedLineup', () => ({
  useAnnouncedLineup: () => ({}),
  useUnscheduledCards: () => [],
}));

vi.mock('@festie/shared/hooks', () => ({
  useFestival: () => ({ getStageColor: () => '#00e8d0', getFilteredSets: () => [] }),
  useSaveStatus: () => ({ kind: 'saved', label: 'Saved' }),
  useViewAs: () => ({ target: null, canView: () => false, start: vi.fn(), clear: vi.fn() }),
}));

let mockPathname = '/cards';
vi.mock('@tanstack/react-router', () => ({
  useLocation: () => ({ pathname: mockPathname }),
  useNavigate: () => vi.fn(),
  Link: ({ to, children, ...rest }: { to: string; children: React.ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('../../hooks/useHaptics', () => ({
  useHaptics: () => ({ select: vi.fn() }),
}));

vi.mock('../../hooks/useScrollFade', () => ({
  useScrollFade: () => ({ ref: { current: null }, canScrollLeft: false, canScrollRight: false }),
}));
vi.mock('../../lib/toastContext', () => ({
  useToast: () => ({ toast: vi.fn(), toastError: vi.fn() }),
}));

function getNav() {
  return document.querySelector('nav.sub-header') as HTMLElement;
}

afterEach(() => {
  vi.clearAllMocks();
});

/** The day rail wrapper that owns the row layout (order, width, flex). */
const dayRail = () => screen.getByRole('group', { name: 'Festival days' }).closest<HTMLElement>('.day-tabs-scroll')!;

describe('SubHeader layout density', () => {
  it('renders the festival selector and view controls nav', () => {
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.getByTestId('festival-select')).toBeInTheDocument();
    expect(getNav()).toBeInTheDocument();
  });

  it('labels an ongoing festival "Happening now"', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-05-29T18:00:00'));
    try {
      render(<SubHeader dayOnly={false} festivalOnly={false} />);
      expect(screen.getByTestId('festival-status-pill')).toHaveTextContent('Happening now');
    } finally {
      vi.useRealTimers();
    }
  });

  it('applies compact horizontal rhythm on small widths and comfortable on desktop', () => {
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    const nav = getNav();
    // Compact (mobile-first) gaps, so the picker and the status pill share row 1 on a phone.
    expect(nav).toHaveClass('gap-2');
    // Wider column gaps behind the sm: and md: breakpoints.
    expect(nav).toHaveClass('sm:gap-x-3', 'md:[column-gap:var(--space-4)]');
  });

  it('insets the chrome by 16px on phones and by the 24px page gutter from sm up', () => {
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    const nav = getNav();
    expect(nav).toHaveClass('px-4', 'sm:px-6');
    expect(nav.className).not.toContain('px-[var(--space-3)]');
  });

  it('keeps day tabs visible with consistent space-3 gap', () => {
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    const tabs = screen.getByRole('group', { name: 'Festival days' });
    expect(tabs.querySelector('.day-chip-grid')!.className).toContain('gap-[var(--space-3)]');
    expect(screen.getByRole('button', { name: 'Fri May 29' })).toBeInTheDocument();
  });

  it('paints the active day with a fill and no glow, because the scroller clips a shadow to a rectangle', () => {
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    const active = within(screen.getByRole('group', { name: 'Festival days' })).getAllByRole('button').find((b) => b.getAttribute('aria-pressed') === 'true')!;
    expect(active.className).toContain('bg-day-tab-active');
    expect(active.className).not.toMatch(/shadow-/);
  });

  it('hides day tabs and search when festivalOnly is set (behavior preserved)', () => {
    render(<SubHeader dayOnly={true} festivalOnly={true} />);
    expect(screen.queryByRole('group', { name: 'Festival days' })).not.toBeInTheDocument();
    expect(screen.queryByRole('search')).not.toBeInTheDocument();
  });

  it.each(['/map', '/caught', '/rate'])('renders the festival picker alone on %s', (path) => {
    mockPathname = path;
    const { container } = render(<SubHeader dayOnly={false} festivalOnly={true} />);
    expect(container.querySelector('nav[aria-label="Festival view controls"]')).not.toBeNull();
    expect(screen.queryByRole('group', { name: 'Festival days' })).not.toBeInTheDocument();
    mockPathname = '/cards';
  });

  it.each(['/crew', '/account', '/inbox', '/admin'])('renders nothing on %s', (path) => {
    mockPathname = path;
    const { container } = render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(container).toBeEmptyDOMElement();
    mockPathname = '/cards';
  });

  it('shows search box only when not dayOnly/festivalOnly', () => {
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.getByRole('search')).toBeInTheDocument();
  });

  it('keeps a minimum search width from sm up so the toolbar wraps instead of clipping the placeholder', () => {
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.getByRole('search')).toHaveClass('sm:min-w-56');
  });
});

describe('SubHeader My picks toggle', () => {
  afterEach(() => {
    // Restore the default state mutated by the tests below.
    storeState.currentProfile = { id: 'p1', picks: { set1: 'must' } };
    storeState.currentFestival = { id: 'f1', name: 'Festival One' };
    storeState.onlyMine = false;
    vi.clearAllMocks();
  });

  it('renders the My picks toggle when currentProfile + currentFestival are present', () => {
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.getByRole('button', { name: 'Show only my picks' })).toBeInTheDocument();
  });

  it('hides the My picks toggle when there is no profile', () => {
    storeState.currentProfile = null;
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.queryByRole('button', { name: 'Show only my picks' })).not.toBeInTheDocument();
  });

  it('calls setOnlyMine(!onlyMine) when the toggle is clicked', () => {
    storeState.onlyMine = false;
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    screen.getByRole('button', { name: 'Show only my picks' }).click();
    expect(storeState.setOnlyMine).toHaveBeenCalledWith(true);
  });

  it('toggles back off when already showing only my picks', () => {
    storeState.onlyMine = true;
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    const btn = screen.getByRole('button', { name: 'Show only my picks' });
    expect(btn).toHaveAttribute('aria-pressed', 'true');
    btn.click();
    expect(storeState.setOnlyMine).toHaveBeenCalledWith(false);
  });
});

describe('SubHeader day chips and picks placeholder', () => {
  afterEach(() => {
    storeState.currentProfile = { id: 'p1', picks: {} };
    storeState.isLoading = false;
    vi.clearAllMocks();
  });

  it('shows the date beside the label and names the chip by its visible text', () => {
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    const chip = screen.getByRole('button', { name: 'Fri May 29' });
    expect(chip).toHaveTextContent('Fri May 29');
    expect(chip).not.toHaveAttribute('aria-label');
  });

  it('holds the My picks place with a placeholder while the profile loads', () => {
    storeState.currentProfile = null;
    storeState.isLoading = true;
    const { container } = render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.queryByRole('button', { name: 'Show only my picks' })).not.toBeInTheDocument();
    expect(container.querySelector('.skeleton-shimmer.w-\\[104px\\]')).toBeInTheDocument();
  });
});

describe('SubHeader stage chips', () => {
  afterEach(() => {
    storeState.activeStages = [];
    mockPathname = '/cards';
    vi.clearAllMocks();
  });

  it('treats "All stages" as the pressed state when nothing is selected', () => {
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.getByRole('button', { name: 'All stages' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Forest' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('narrows to only the tapped stage from the all-stages state', () => {
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Forest' }));
    expect(storeState.setActiveStages).toHaveBeenCalledWith(['s2']);
  });

  it('adds a stage to an existing selection and returns to all stages when emptied', () => {
    storeState.activeStages = ['s2'];
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Dome' }));
    expect(storeState.setActiveStages).toHaveBeenLastCalledWith(['s2', 's3']);
    fireEvent.click(screen.getByRole('button', { name: 'Forest' }));
    expect(storeState.setActiveStages).toHaveBeenLastCalledWith([]);
  });

  it('"All stages" clears the selection', () => {
    storeState.activeStages = ['s2'];
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'All stages' }));
    expect(storeState.setActiveStages).toHaveBeenCalledWith([]);
  });

  it('shows the search box and stage chips on Grid', () => {
    mockPathname = '/grid';
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.getByRole('search')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All stages' })).toBeInTheDocument();
  });

  it('toggles chips through toggleStageFilter', () => {
    storeState.activeStages = ['s1'];
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Dome' }));
    expect(storeState.setActiveStages).toHaveBeenCalledWith(['s1', 's3']);
  });
});

describe('SubHeader search clear button', () => {
  afterEach(() => {
    storeState.searchQuery = '';
  });

  it('gets its room only with a query, so the placeholder shows its last letter in a narrow window', () => {
    const { unmount } = render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.getByLabelText('Search festival artists')).toHaveClass('pr-1');
    unmount();
    storeState.searchQuery = 'foo';
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.getByLabelText('Search festival artists')).toHaveClass('pr-12');
    expect(screen.getByLabelText('Search festival artists')).not.toHaveClass('pr-1');
  });

  it('appears only with a query and empties it', () => {
    const { unmount } = render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument();
    unmount();
    storeState.searchQuery = 'foo';
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(storeState.setSearchQuery).toHaveBeenCalledWith('');
    expect(screen.getByLabelText('Search festival artists')).toHaveFocus();
  });
});

describe('SubHeader guarded My picks and hidden days', () => {
  afterEach(() => {
    storeState.currentProfile = { id: 'p1', picks: { set1: 'must' } };
    storeState.hiddenDays = [];
    storeState.selectedDay = 0;
    mockPathname = '/cards';
  });

  it('renders no My picks chip without picks, so a stored onlyMine has nothing to apply it', () => {
    storeState.currentProfile = { id: 'p1', picks: {} };
    storeState.onlyMine = true;
    try {
      render(<SubHeader dayOnly={false} festivalOnly={false} />);
      expect(screen.queryByRole('button', { name: 'Show only my picks' })).not.toBeInTheDocument();
      expect(screen.queryByText('My picks')).not.toBeInTheDocument();
      expect(screen.queryByText('Pick a set first')).not.toBeInTheDocument();
      // A filter that cannot apply is not counted either.
      expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument();
      expect(storeState.setOnlyMine).not.toHaveBeenCalled();
    } finally {
      storeState.onlyMine = false;
    }
  });

  it('drops a hidden day tab on /cards and offers "+1 hidden"; /picks shows every day', () => {
    storeState.hiddenDays = [0];
    storeState.selectedDay = 1;
    const { unmount } = render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.queryByRole('button', { name: 'Fri May 29' })).not.toBeInTheDocument();
    expect(screen.getByText('+1 hidden')).toBeInTheDocument();
    // Outside the equal-width grid, so its longer label does not widen every day chip.
    expect(screen.getByText('+1 hidden').closest('.day-chip-grid')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+1 hidden day, show all' }));
    expect(storeState.setHiddenDays).toHaveBeenCalledWith([]);
    unmount();
    mockPathname = '/picks';
    render(<SubHeader dayOnly={true} festivalOnly={false} />);
    expect(screen.getByRole('button', { name: 'Fri May 29' })).toBeInTheDocument();
  });
});

describe('SubHeader My picks scope', () => {
  afterEach(() => {
    mockPathname = '/cards';
  });

  it.each(['/compare', '/wrap', '/crew-plan', '/picks'])('hides My picks on %s, which ignore the filter', (path) => {
    mockPathname = path;
    render(<SubHeader dayOnly={true} festivalOnly={false} />);
    expect(screen.queryByRole('button', { name: 'Show only my picks' })).not.toBeInTheDocument();
  });

  it.each(['/', '/cards', '/timeline', '/grid'])('shows My picks on %s', (path) => {
    mockPathname = path;
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.getByRole('button', { name: 'Show only my picks' })).toBeInTheDocument();
  });
});

describe('SubHeader route scope', () => {
  afterEach(() => {
    mockPathname = '/cards';
  });

  it.each(['/admin', '/does-not-exist'])('renders no schedule controls on %s', (path) => {
    mockPathname = path;
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.queryByTestId('festival-select')).not.toBeInTheDocument();
  });

  it('shows only the festival name as the page title on /festival-mode', () => {
    mockPathname = '/festival-mode';
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Festival One' })).toBeInTheDocument();
    expect(screen.queryByTestId('festival-select')).not.toBeInTheDocument();
  });

  it('holds the /festival-mode bar open, without a title, until the festival list answers', () => {
    mockPathname = '/festival-mode';
    const loaded = storeState.currentFestival;
    storeState.currentFestival = null as never;
    try {
      render(<SubHeader dayOnly={false} festivalOnly={false} />);
      const bar = document.querySelector('section[aria-label="Festival title and clock"]')!;
      expect(bar).toHaveAttribute('aria-hidden', 'true');
      expect(bar).toHaveClass('border-b', 'py-2');
      expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
    } finally {
      storeState.currentFestival = loaded;
    }
  });

  it('keeps the /festival-mode bar while the list is loaded but no festival is picked yet', () => {
    mockPathname = '/festival-mode';
    const loaded = storeState.currentFestival;
    Object.assign(storeState, { currentFestival: null, festivalsLoaded: true });
    try {
      render(<SubHeader dayOnly={false} festivalOnly={false} />);
      expect(document.querySelector('section[aria-label="Festival title and clock"]')).toHaveAttribute('aria-hidden', 'true');
    } finally {
      Object.assign(storeState, { currentFestival: loaded, festivalsLoaded: false });
    }
  });

  it.each([{ festivalsLoaded: true, error: null }, { festivalsLoaded: false, error: 'offline' }])(
    'shows no /festival-mode bar once loading ended with no festival (%o)',
    (flags) => {
      mockPathname = '/festival-mode';
      const { currentFestival, festivals } = storeState;
      Object.assign(storeState, { currentFestival: null, festivals: [], ...flags });
      try {
        const { container } = render(<SubHeader dayOnly={false} festivalOnly={false} />);
        expect(container).toBeEmptyDOMElement();
      } finally {
        Object.assign(storeState, { currentFestival, festivals, festivalsLoaded: false, error: null });
      }
    },
  );

  it('puts the festival clock beside the /festival-mode title, in the page column', () => {
    mockPathname = '/festival-mode';
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    const title = screen.getByTestId('festival-mode-title');
    expect(screen.getByLabelText('Festival time')).toHaveTextContent(/\d:\d\d/);
    // One flex row holds both, and it uses the same column widths as the page below it.
    expect(title.parentElement).toContainElement(screen.getByLabelText('Festival time'));
    expect(title.parentElement).toHaveClass('max-w-[560px]', 'lg:max-w-5xl', 'mx-auto');
    expect(title.parentElement?.parentElement).toHaveClass('px-4', 'sm:px-6');
  });

  it('puts the /festival-mode title and clock inside a named landmark, since the header sits outside <main>', () => {
    mockPathname = '/festival-mode';
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    const region = screen.getByRole('region', { name: 'Festival title and clock' });
    expect(region).toContainElement(screen.getByTestId('festival-mode-title'));
  });
});

describe('SubHeader loading skeletons', () => {
  const placeholders = (flags: { festivalsLoaded: boolean; error: string | null }) => {
    const { currentFestival, festivals } = storeState;
    Object.assign(storeState, { currentFestival: null, festivals: [], ...flags });
    try {
      const { container } = render(<SubHeader dayOnly={false} festivalOnly={false} />);
      return container.querySelectorAll('.skeleton-shimmer').length;
    } finally {
      Object.assign(storeState, { currentFestival, festivals, festivalsLoaded: false, error: null });
    }
  };

  it('holds the day and stage rows while the festival list loads', () => {
    expect(placeholders({ festivalsLoaded: false, error: null })).toBe(7);
  });

  it.each([{ festivalsLoaded: false, error: 'offline' }, { festivalsLoaded: true, error: null }])(
    'stops the shimmer once loading ended with no festival (%o)',
    (flags) => {
      expect(placeholders(flags)).toBe(0);
    },
  );
});

describe('SubHeader status line', () => {
  it('mounts the one status line on schedule routes, for guests too', () => {
    const { unmount } = render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.getByTestId('schedule-status-line')).toBeInTheDocument();
    unmount();
    const prev = storeState.currentProfile;
    storeState.currentProfile = null;
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.getByTestId('schedule-status-line')).toBeInTheDocument();
    storeState.currentProfile = prev;
  });
});

describe('SubHeader phone fold', () => {
  afterEach(() => {
    storeState.searchQuery = '';
    mockPathname = '/cards';
  });

  it('renders one collapsed Filters button, no separate Search button, and folds the filters', () => {
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.queryByRole('button', { name: 'Search' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Filters' })).toHaveAttribute('aria-expanded', 'false');
    expect(document.getElementById('subheader-filters')).toHaveClass('max-md:hidden');
  });

  it('gives the Filters button a pressed state', () => {
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.getByRole('button', { name: 'Filters' })).toHaveClass('press-scale');
  });

  it('opens the filters when Filters is clicked', () => {
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    expect(screen.getByRole('button', { name: 'Filters' })).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById('subheader-filters')).not.toHaveClass('max-md:hidden');
  });

  it('keeps the search box inside the folded filters, so Filters opens it', () => {
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(document.getElementById('subheader-filters')).toContainElement(document.getElementById('subheader-search'));
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    expect(document.getElementById('subheader-filters')).not.toHaveClass('max-md:hidden');
  });

  it('counts a set query in Filters', () => {
    storeState.searchQuery = 'foo';
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.getByRole('button', { name: 'Filters (1)' })).toBeInTheDocument();
  });

  it('lists the Cards and Grid view links in the first row, not a row of their own', () => {
    mockPathname = '/cards';
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    const views = screen.getByRole('navigation', { name: 'Schedule view' });
    expect(getNav()).toContainElement(views);
    expect(screen.getByRole('link', { name: 'Cards' })).toHaveAttribute('aria-current', 'page');
  });

  it('renders no view links on /picks', () => {
    mockPathname = '/picks';
    render(<SubHeader dayOnly={false} festivalOnly />);
    expect(screen.queryByRole('navigation', { name: 'Schedule view' })).not.toBeInTheDocument();
  });

  it('lights the pressed day at once, then shows that day', async () => {
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    const saturday = screen.getByRole('button', { name: 'Sat May 30' });
    fireEvent.click(saturday);
    expect(saturday).toHaveClass('bg-day-tab-active', 'transition-[scale]', 'motion-reduce:!transition-none');
    expect(saturday).toHaveAttribute('data-glide-on');
    expect(screen.getByRole('button', { name: 'Fri May 29' })).not.toHaveClass('bg-day-tab-active');
    expect(screen.getByRole('button', { name: 'Fri May 29' })).not.toHaveAttribute('data-glide-on');
    expect(storeState.setSelectedDay).not.toHaveBeenCalled();
    await waitFor(() => expect(storeState.setSelectedDay).toHaveBeenCalledWith(1));
  });

  it('folds Group by into the filters on Cards, and picking Stage saves it', async () => {
    mockPathname = '/cards';
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    const filters = document.getElementById('subheader-filters') as HTMLElement;
    expect(filters).toContainElement(screen.getByRole('group', { name: 'Group by' }));
    fireEvent.click(screen.getByRole('button', { name: 'Stage' }));
    await waitFor(() => expect(storeState.setScheduleGroupBy).toHaveBeenCalledWith('stage'));
  });

  it('hides the day tabs and Days I’m going on the Lineup views while no announced act has a day', () => {
    const { currentFestival, days } = storeState;
    onTestFinished(() => {
      Object.assign(storeState, { currentFestival, days });
    });
    const act = (dayDate: string | null) => ({ id: 'a', artists: [{ name: 'A' }], status: 'announced', announcedAt: '2026-01-01', linkedSetIds: [], dayDate });
    // A far date, so the festival never reads as over.
    const threeDays = ['2099-05-29', '2099-05-30', '2099-05-31'].map((date, i) => ({ id: `d${i}`, label: 'Day', date }));
    const show = (path: string, dayDate: string | null) => {
      mockPathname = path;
      Object.assign(storeState, { days: threeDays, currentFestival: { ...currentFestival, lineup: [act(dayDate)] } });
      const { unmount } = render(<SubHeader dayOnly={path === '/picks'} festivalOnly={false} />);
      if (path !== '/picks') fireEvent.click(screen.getByRole('button', { name: /^Filters/ }));
      const seen = [screen.queryByRole('group', { name: 'Festival days' }) !== null, screen.queryByText(/days i.m going/i) !== null];
      unmount();
      return seen;
    };
    expect(show('/cards', null)).toEqual([false, false]);
    expect(show('/grid', null)).toEqual([false, false]);
    expect(show('/cards', '2099-05-30')).toEqual([true, true]);
    expect(show('/picks', null)[0]).toBe(true);
  });

  it('offers no Group by on Grid', () => {
    mockPathname = '/grid';
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.queryByRole('group', { name: 'Group by' })).not.toBeInTheDocument();
  });

  it('renders no Filters button on /picks', () => {
    mockPathname = '/picks';
    render(<SubHeader dayOnly={true} festivalOnly={false} />);
    expect(screen.queryByRole('button', { name: /^Filters/ })).not.toBeInTheDocument();
  });
});

describe('SubHeader genre chips', () => {
  const genreSet = (id: string, genres: string[]) => ({ id, artists: [{ name: id, genres }] });
  const richSets = [
    genreSet('a', ['house', 'techno']),
    genreSet('b', ['house', 'techno']),
    genreSet('c', ['house', 'techno']),
  ];

  afterEach(() => {
    mockPathname = '/cards';
    storeState.sets = [];
    storeState.activeGenres = [];
  });

  it('hides the group when the festival has no genre data', () => {
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.queryByRole('group', { name: 'Filter by genre' })).not.toBeInTheDocument();
  });

  it('shows chips, toggles a genre and clears with All genres', () => {
    storeState.sets = richSets;
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    const group = screen.getByRole('group', { name: 'Filter by genre' });
    expect(group).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'House' }));
    expect(storeState.setActiveGenres).toHaveBeenCalledWith(['house']);
    fireEvent.click(screen.getByRole('button', { name: 'All genres' }));
    expect(storeState.setActiveGenres).toHaveBeenCalledWith([]);
  });

  it('marks active genres pressed and counts them in Filters', () => {
    storeState.sets = richSets;
    storeState.activeGenres = ['house', 'techno'];
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.getByRole('button', { name: 'House' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'All genres' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Filters (1)' })).toBeInTheDocument();
  });

  it.each([
    ['', [], false],
    ['kil', [], true],
    ['kil', ['house'], false],
  ])('with the search "%s" and the genres %j, folds the genre row on a phone: %s', (query, genres, folded) => {
    storeState.sets = richSets;
    storeState.activeGenres = genres;
    storeState.searchQuery = query;
    onTestFinished(() => {
      storeState.searchQuery = '';
    });
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    const row = screen.getByRole('group', { name: 'Filter by genre' }).closest('.genre-filter-scroll')!;
    expect(row.classList.contains('max-md:hidden')).toBe(folded);
  });

  it('paints every filter chip the same when on and off, and keeps the genre chips on one line', () => {
    storeState.sets = richSets;
    storeState.activeGenres = ['house'];
    storeState.hiddenDays = [1];
    const twoDays = storeState.days;
    storeState.days = [...twoDays, { id: 'd3', label: 'Sun', date: '2026-05-31' }];
    // The days row is hidden once the festival is over, so render during the fixture's first day.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-05-29T18:00:00'));
    onTestFinished(() => {
      vi.useRealTimers();
      storeState.days = twoDays;
    });
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    const classes = (name: string) => screen.getByRole('button', { name }).className.split(' ').sort();
    const oneLine = ['shrink-0', 'whitespace-nowrap'];
    const on = classes('All stages');
    const off = classes('Sat');
    storeState.hiddenDays = [];
    expect(on).toEqual(expect.arrayContaining(['border-accent-aqua', 'text-accent-aqua', 'min-h-[44px]']));
    expect(off).toEqual(expect.arrayContaining(['border-border', 'text-text-secondary', 'min-h-[44px]']));
    expect(classes('Fri')).toEqual(on);
    expect(classes('House')).toEqual([...on, ...oneLine].sort());
    expect(classes('All genres')).toEqual([...off, ...oneLine].sort());
  });

  it.each([
    ['during a three-day festival', '2026-05-29T18:00:00', 3, 1],
    ['after it has ended', '2026-06-10T18:00:00', 3, 0],
    ['during a two-day festival, where it only repeats the day tabs', '2026-05-29T18:00:00', 2, 0],
  ])('offers the days row %s', (_when, now, dayCount, rows) => {
    const twoDays = storeState.days;
    storeState.days = [...twoDays, { id: 'd3', label: 'Sun', date: '2026-05-31' }].slice(0, dayCount);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(now));
    onTestFinished(() => {
      vi.useRealTimers();
      storeState.days = twoDays;
    });
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.queryAllByRole('group', { name: "Only show the days I'm going" })).toHaveLength(rows);
  });

  it('shows the Spotify attribution only when the genres come from Spotify artists', () => {
    const spotifyLink = 'https://open.spotify.com/artist/4gzpq5DPGxSnKTe4SA8HAU';
    storeState.sets = richSets;
    const { unmount } = render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.queryByTestId('spotify-attribution')).not.toBeInTheDocument();
    unmount();
    storeState.sets = richSets.map((set) => ({ ...set, artists: [{ ...set.artists[0], links: { spotify: spotifyLink } }] }));
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.getByTestId('spotify-attribution')).toHaveAttribute('href', spotifyLink);
  });

  it('hides the group on day-only routes where the stage chips hide', () => {
    storeState.sets = richSets;
    mockPathname = '/picks';
    render(<SubHeader dayOnly={true} festivalOnly={false} />);
    expect(screen.queryByRole('group', { name: 'Filter by genre' })).not.toBeInTheDocument();
  });
});

describe('SubHeader day chips', () => {
  it('press-scales through the shared utility, not a raw active:scale', () => {
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    const chip = screen.getByRole('button', { name: 'Fri May 29' });
    expect(chip).toHaveClass('press-scale');
    expect(chip.className).not.toMatch(/active:scale/);
  });
});

describe('SubHeader desktop row plan', () => {
  const mkDays = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `d${i}`, label: `Day ${i + 1}`, date: `2026-05-${String(29 + i).padStart(2, '0')}` }));
  const mkStages = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, name: `Stage ${i}` }));
  const original = { days: storeState.days, stages: storeState.stages };
  // The class list says which flex line an item joins: order 0 is row 1, the break is order 1, row 2 is order 2, below lg row 3 is order 4 and up.
  const orderAt = (el: Element, bp: 'md' | 'lg') => {
    const tokens = el.className.split(/\s+/);
    const find = (re: RegExp) => tokens.map((t) => re.exec(t)).find(Boolean);
    if (bp === 'md') {
      const belowLg = find(/^md:max-lg:order-(\d+)$/);
      if (belowLg) return Number(belowLg[1]);
    }
    if (bp === 'lg' && tokens.includes('lg:order-none')) return 0;
    const m = find(/^md:order-(\d+)$/) ?? find(/^order-(\d+)$/);
    return m ? Number(m[1]) : 0;
  };

  afterEach(() => {
    storeState.days = original.days;
    storeState.stages = original.stages;
    mockPathname = '/cards';
  });

  it.each([
    ['many days, many stages', 7, 6],
    ['days only, two stages', 2, 2],
    ['one day, one stage', 1, 1],
  ])('keeps row 1 for the day chips, row 2 for the controls, and the stage chips on row 2 from lg or row 3 below it for %s', (_name, dayCount, stageCount) => {
    storeState.days = mkDays(dayCount);
    storeState.stages = mkStages(stageCount);
    render(<SubHeader dayOnly={false} festivalOnly={false} />);

    const rail = dayRail();
    const search = screen.getByRole('search');
    const views = screen.getByRole('navigation', { name: 'Schedule view' });
    const groupBy = screen.getByRole('group', { name: 'Group by' });
    const stageChips = screen.getByRole('group', { name: 'Filter by stage' }).parentElement!;
    const myPicks = screen.getByRole('button', { name: 'Show only my picks' });
    const filters = screen.getByRole('button', { name: 'Filters' });
    const status = screen.getByTestId('schedule-status-line');
    const rowBreak = screen.getByTestId('subheader-row-break');
    const rowBreak2 = screen.getByTestId('subheader-row-break-2');

    // Row 1 holds the picker, view switch and day chips (and Group by from lg), so the chips get the width Search used to take.
    for (const bp of ['md', 'lg'] as const) {
      for (const el of [rail, views]) expect(orderAt(el, bp)).toBe(0);
      expect(orderAt(rowBreak, bp)).toBe(1);
      for (const el of [filters, search, myPicks]) expect(orderAt(el, bp)).toBe(2);
    }
    // Group by joins row 1 from lg, where the chips and the picker leave room for it, so the stage chips keep row 2's width.
    expect(orderAt(groupBy, 'md')).toBe(2);
    expect(orderAt(groupBy, 'lg')).toBe(0);
    expect(rowBreak.className).toContain('md:basis-full');
    // From lg the stage chips and the status line close row 2; below it they take a row 3 behind a second break.
    expect(orderAt(stageChips, 'lg')).toBe(2);
    expect(orderAt(status, 'lg')).toBe(3);
    expect(orderAt(rowBreak2, 'md')).toBe(3);
    expect(orderAt(stageChips, 'md')).toBe(4);
    expect(orderAt(status, 'md')).toBe(5);
    expect(rowBreak2.className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(rowBreak2.className).toContain('md:max-lg:basis-full');
  });

  it.each([
    ['festival-only', true, false],
    ['day-only', false, true],
  ])('has no row break on a %s page, so no empty second row sits under the picker', (_name, festivalOnly, dayOnly) => {
    render(<SubHeader dayOnly={dayOnly} festivalOnly={festivalOnly} />);
    expect(screen.queryByTestId('subheader-row-break')).toBeNull();
  });

  it('sizes the day rail to its whole chip set and gives every chip one width, so a chip is never cut to its first letters', () => {
    storeState.days = mkDays(3);
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    const rail = dayRail();
    // Basis auto: the rail wraps to a row of its own before it clips, and scrolls only when the set is wider than the nav.
    expect(rail.className).toContain('sm:flex-[1_1_auto]');
    expect(rail.className).not.toContain('8rem');
    // Equal grid cells sized to the widest chip; below md a row that fits stretches across the rail.
    const grid = screen.getByRole('group', { name: 'Festival days' }).querySelector('.day-chip-grid')!;
    expect(grid).toHaveClass('grid', 'auto-cols-fr', 'flex-1');
    expect(grid.parentElement).toHaveClass('w-max', 'max-md:min-w-full');
    for (const chip of within(screen.getByRole('group', { name: 'Festival days' })).getAllByRole('button')) {
      expect(chip).toHaveClass('whitespace-nowrap', 'min-w-[64px]', 'min-h-[44px]');
    }
  });

  it('shortens a weekday label to three letters on the chip, so three days fit a phone', () => {
    storeState.days = [{ id: 'd1', label: 'Saturday', date: '2026-11-28' }];
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.getByRole('button', { name: 'Sat Nov 28' })).toBeInTheDocument();
  });

  it('never truncates a stage name, so a long stage scrolls instead of being cut', () => {
    storeState.stages = mkStages(3);
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    for (const chip of within(screen.getByRole('group', { name: 'Filter by stage' })).getAllByRole('button')) {
      expect(chip.className).not.toMatch(/max-w-|truncate/);
      expect(chip.querySelector('.truncate')).toBeNull();
    }
  });

  it('gives Search a fixed width that shows the whole placeholder, and leaves the status line its own slot', () => {
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    const search = screen.getByRole('search');
    expect(screen.getByPlaceholderText('Search artists or stages')).toBeInTheDocument();
    expect(search.className).toContain('md:w-[clamp(15rem,18vw,16.25rem)]');
    expect(search).toHaveClass('md:flex-none');
    expect(search.className).not.toMatch(/(^|\s)ml-auto(\s|$)/);
    const status = screen.getByTestId('schedule-status-line');
    expect(status).toHaveClass('shrink-0', 'whitespace-nowrap');
  });
});

describe('SubHeader in a short window (a phone held sideways)', () => {
  afterEach(() => {
    mockPathname = '/cards';
  });
  const panel = () => document.getElementById('subheader-filters')!;

  it('puts every control back in DOM order on the first rows and drops the desktop row breaks', () => {
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    for (const el of [
      screen.getByRole('navigation', { name: 'Schedule view' }),
      screen.getByRole('button', { name: 'Filters' }),
      dayRail(),
      screen.getByTestId('schedule-status-line'),
    ]) {
      expect(el).toHaveClass('short:order-none');
    }
    expect(screen.getByTestId('subheader-row-break')).toHaveClass('short:hidden');
    expect(screen.getByTestId('subheader-row-break-2')).toHaveClass('short:hidden');
  });

  it('folds every filter behind the Filters button, which shows even with no genre or days row to fold on a desktop', () => {
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    const filters = screen.getByRole('button', { name: 'Filters' });
    expect(filters).toHaveClass('md:hidden', 'short:inline-flex');
    expect(panel()).toHaveClass('short:hidden');
    fireEvent.click(filters);
    expect(filters).toHaveAttribute('aria-expanded', 'true');
    expect(panel()).not.toHaveClass('short:hidden');
    expect(panel()).toHaveClass('short:flex', 'short:order-5', 'short:w-full');
  });

  it.each([
    ['/cards', false],
    ['/grid', true],
  ])('on %s, caps the open panel: %s, because only Cards scrolls with it', (path, capped) => {
    mockPathname = path;
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    expect(panel().classList.contains('short:max-h-[40dvh]')).toBe(capped);
  });
});

describe('SubHeader phone path', () => {
  it('puts the phone chrome on three rows: picker, day chips, then Filters with the view switch and status', () => {
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    const rail = dayRail();
    const views = screen.getByRole('navigation', { name: 'Schedule view' });
    const status = screen.getByTestId('schedule-status-line');
    const phoneOrder = (el: Element) => {
      const m = /(^|\s)max-(?:md|sm):order-(\d+)(\s|$)/.exec(el.className);
      return m ? Number(m[2]) : 0;
    };
    // Row 2: the full-width day rail alone, so two or three chips fit whole.
    expect(rail).toHaveClass('max-sm:w-full');
    expect(phoneOrder(rail)).toBe(1);
    // Row 3: Filters (order 2), the view switch and the status line share one line, ahead of the folded panel.
    expect(screen.getByRole('button', { name: 'Filters' })).toHaveClass('max-sm:order-2');
    expect(phoneOrder(views)).toBe(3);
    expect(phoneOrder(status)).toBe(4);
    expect(views).not.toHaveClass('ml-auto');
    expect(phoneOrder(document.getElementById('subheader-filters')!)).toBe(5);
  });

  it('shares row 1 with the view switch and Filters from 640px, with the day rail and status on row 2', () => {
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    // Only max-sm: orders apply below 640px, so from sm to md these two stay on row 1.
    for (const el of [screen.getByRole('navigation', { name: 'Schedule view' }), screen.getByRole('button', { name: 'Filters' })]) {
      expect(el.className).not.toMatch(/(^|\s)(max-md:)?order-\d/);
    }
    expect(dayRail()).toHaveClass('max-md:order-1', 'sm:flex-[1_1_auto]');
    expect(screen.getByTestId('schedule-status-line')).toHaveClass('max-md:order-4');
  });

  it('keeps the status line on the pill row off the schedule views, as an icon below md with its width reserved from sm', () => {
    mockPathname = '/compare';
    onTestFinished(() => {
      mockPathname = '/cards';
    });
    render(<SubHeader dayOnly={true} festivalOnly={false} />);
    expect(screen.getByTestId('schedule-status-line').className).not.toContain('max-md:order');
    expect(screen.getByText('Saved')).toHaveClass('max-md:sr-only');
    // From sm to md the status shares a line with the day rail, so idle and saving must take the same width.
    expect(screen.getByTestId('schedule-status-line')).toHaveClass('sm:max-md:min-w-4');
  });

  it.each([
    ['/cards', 'block', 1],
    // From md up the wrapper has no box, and the grid fills the shell.
    ['/cards', 'contents', 0],
    ['/grid', 'block', 0],
  ])('slides the page below Filters on %s with a %s fold: %i slide', (path, display, slides) => {
    mockPathname = path;
    onTestFinished(() => {
      mockPathname = '/cards';
    });
    render(
      <>
        <SubHeader dayOnly={false} festivalOnly={false} />
        <main id="main-content"><div data-testid="page" /></main>
      </>,
    );
    document.getElementById('subheader-filters')!.style.display = display;
    const list = screen.getByTestId('page');
    let top = 100;
    list.getBoundingClientRect = () => new DOMRect(0, (top += 100), 390, 800);
    list.animate = vi.fn();
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    expect(list.animate).toHaveBeenCalledTimes(slides);
  });

  it.each([
    ['/cards', '/grid', true],
    ['/grid', '/cards', false],
  ])('fades the Filters panel only on its press: opened on %s, then switched to %s', (from, to, fades) => {
    mockPathname = from;
    onTestFinished(() => {
      mockPathname = '/cards';
    });
    const { rerender } = render(<SubHeader dayOnly={false} festivalOnly={false} />);
    const fade = () => document.getElementById('subheader-filters')!.className.includes('overlay-in');
    expect(fade()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    expect(fade()).toBe(fades);
    mockPathname = to;
    rerender(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(fade()).toBe(fades);
  });

  it.each([
    ['', false],
    ['kil', true],
  ])('while the search is "%s", folds Group by and the days row on a phone: %s', (query, folded) => {
    const twoDays = storeState.days;
    storeState.days = [...twoDays, { id: 'd3', label: 'Sun', date: '2026-05-31' }];
    storeState.searchQuery = query;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-05-29T18:00:00'));
    onTestFinished(() => {
      vi.useRealTimers();
      storeState.days = twoDays;
      storeState.searchQuery = '';
    });
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    for (const name of ['Group by', "Only show the days I'm going"]) {
      expect(screen.getByRole('group', { name }).classList.contains('max-md:hidden')).toBe(folded);
    }
    // My picks and the stage chips narrow a search, so they stay.
    expect(screen.getByRole('button', { name: 'Show only my picks' })).not.toHaveClass('max-md:hidden');
    expect(screen.getByRole('group', { name: 'Filter by stage' }).parentElement).not.toHaveClass('max-md:hidden');
  });

  it('leaves the phone fold alone: the filters stay folded and the stage chips stay full width', () => {
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(document.getElementById('subheader-filters')).toHaveClass('max-md:hidden');
    expect(screen.getByRole('group', { name: 'Filter by stage' }).parentElement).toHaveClass('w-full');
  });
});
