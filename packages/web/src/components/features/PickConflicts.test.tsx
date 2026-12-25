import { describe, it, expect, vi, beforeEach } from 'vitest';
import { makeFestivalSet } from '@festie/shared/test-fixtures/festivalSet';
import type { FestivalSet } from '@festie/shared/types';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ConflictGroup } from '@festie/shared/utils';

// Track store state that selectors read from.
const festivalState: Record<string, unknown> = {};
const uiState: Record<string, unknown> = {};

const resolver = {
  splitPlan: vi.fn<() => unknown>(() => null),
  plannedSplit: vi.fn<() => string | null>(() => null),
  keep: vi.fn(),
  split: vi.fn(),
  clearSplit: vi.fn(),
  catchOption: vi.fn<(g: unknown) => unknown>(() => null),
  catchInstead: vi.fn(),
};
const toast = vi.fn();
const toastUndo = vi.fn();
const toastError = vi.fn();
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast, toastUndo, toastError }) }));

vi.mock('@festie/shared/stores', () => ({
  useFestivalStore: vi.fn((sel: (s: Record<string, unknown>) => unknown) => sel(festivalState)),
}));

vi.mock('@festie/shared/stores/uiStore', () => ({
  useUIStore: vi.fn((sel: (s: Record<string, unknown>) => unknown) => sel(uiState)),
}));

const readOnly = vi.hoisted(() => ({ value: false }));
vi.mock('@festie/shared/hooks', () => ({
  useFestivalReadOnly: () => readOnly.value,
  useClashResolver: () => resolver,
  useFestival: vi.fn(() => ({
    getStageName: vi.fn((id: string) => (id === 'st1' ? 'Main Stage' : 'Sahara')),
    getStageColor: vi.fn(() => '#00e8d0'),
  })),
}));

vi.mock('@festie/shared/utils', () => ({
  artistDisplayName: vi.fn((set: { artist?: string }) => set.artist || 'Unknown'),
  formatSetTimeRange: (set: { startTime?: string; endTime?: string }) => `${set.startTime}–${set.endTime}`,
  spokenSetTimeRange: (set: { startTime?: string; endTime?: string }) => `${set.startTime} to ${set.endTime}`,
  fmtDurationMinutes: (m: number) => `${m} min`,
  resolveStageColor: (c: string | null | undefined, fallback: string) => c || fallback,
}));

vi.mock('../ui/StageBadge', () => ({
  default: ({ stageName, className }: { stageName: string; className?: string }) => (
    <span data-testid="stage-badge" className={className}>
      {stageName}
    </span>
  ),
}));

vi.mock('lucide-react', () => ({
  CalendarClock: () => <span data-testid="calendar-clock-icon" />,
  ChevronRight: () => <span />,
  Loader: () => <span />,
  Star: () => <span />,
  Heart: () => <span />,
  Circle: () => <span />,
}));

import PickConflicts from './PickConflicts';

function makeSet(id: string, overrides: Partial<FestivalSet> = {}): FestivalSet {
  return makeFestivalSet({ id, festivalId: 'f1', stageId: 'st1', artist: `Artist ${id}`, ...overrides });
}

function setState() {
  Object.keys(festivalState).forEach((k) => delete festivalState[k]);
  Object.assign(festivalState, {
    sets: [makeSet('s1'), makeSet('s2', { artist: 'Odesza', startTime: '14:30', endTime: '15:30' })],
    days: [{ date: '2026-06-10', label: 'Day 1' }],
    currentFestival: { id: 'f1', name: 'Bonnaroo', b2bSeparator: undefined, timeZone: 'UTC' },
  });
  Object.keys(uiState).forEach((k) => delete uiState[k]);
  Object.assign(uiState, { setDetailSet: vi.fn() });
}

function twoPickGroup(extra: Partial<ConflictGroup> = {}): ConflictGroup {
  return {
    picks: [
      { set: makeSet('s1') as never, priority: 'must', startMs: 0, endMs: 3_600_000, durationMin: 60 },
      {
        set: makeSet('s2', { artist: 'Odesza', startTime: '14:30', endTime: '15:30' }) as never,
        priority: 'want-to-see',
        startMs: 1_800_000,
        endMs: 5_400_000,
        durationMin: 60,
      },
    ],
    recommendedKeepId: 's1',
    overlapMin: 30,
    pairs: [],
    tight: false,
    ...extra,
  };
}

describe('PickConflicts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    readOnly.value = false;
    resolver.splitPlan.mockReturnValue(null);
    resolver.plannedSplit.mockReturnValue(null);
    resolver.catchOption.mockReturnValue(null);
    resolver.keep.mockResolvedValue({ message: 'Kept A.', undo: vi.fn() });
    resolver.split.mockResolvedValue({ message: 'Split plan saved.', undo: vi.fn() });
    setState();
  });

  it('renders nothing when there are no conflict groups', () => {
    const { container } = render(<PickConflicts nowMs={0} groups={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it('disables the Keep buttons for an archived festival', () => {
    readOnly.value = true;
    render(<PickConflicts nowMs={0} groups={[twoPickGroup()]} />);
    const keeps = screen.getAllByRole('button', { name: /^Keep / });
    expect(keeps.length).toBeGreaterThan(0);
    for (const b of keeps) expect(b).toBeDisabled();
  });

  it('renders a clash card when two picks overlap', () => {
    render(<PickConflicts nowMs={0} groups={[twoPickGroup()]} />);
    expect(screen.getByText('Schedule clash')).toBeInTheDocument();
    expect(screen.getByText(/30 min overlap/)).toBeInTheDocument();
    expect(screen.getByText('Artist s1')).toBeInTheDocument();
    expect(screen.getByText('Odesza')).toBeInTheDocument();
    expect(screen.getByText('Suggested')).toBeInTheDocument();
    expect(document.querySelectorAll('[data-clash-hatch]')).toHaveLength(1);
  });

  it('opens the set detail when the artist name is clicked', async () => {
    const user = userEvent.setup();
    const setDetailSet = vi.fn();
    uiState.setDetailSet = setDetailSet;

    render(<PickConflicts nowMs={0} groups={[twoPickGroup()]} />);
    await user.click(screen.getByLabelText('Open details for Artist s1'));
    expect(setDetailSet).toHaveBeenCalledTimes(1);
  });

  const twoActs = (): ConflictGroup => ({
    picks: [
      { set: makeSet('s1', { dayIndex: 1 }) as never, priority: 'must', startMs: 0, endMs: 3_600_000, durationMin: 60 },
      {
        set: makeSet('s2', { artist: 'Odesza', dayIndex: 1 }) as never,
        priority: 'want-to-see',
        startMs: 1_800_000,
        endMs: 5_400_000,
        durationMin: 60,
      },
    ],
    recommendedKeepId: 's1',
    overlapMin: 30,
    pairs: [],
    tight: false,
  });

  it('says how many sets overlap when a group has more than two, so the longest pair is not the whole group', () => {
    const base = twoPickGroup();
    const third = { ...base.picks[0]!, set: makeSet('s3', { artist: 'Third' }) as never };
    render(<PickConflicts nowMs={0} groups={[{ ...base, picks: [...base.picks, third], overlapMin: 50 }]} />);
    expect(screen.getByText('3 sets overlap, up to 50 min')).toBeInTheDocument();
    expect(screen.getByText('Choose which to keep')).toBeInTheDocument();
  });

  it('puts Details on a 44px chevron after a fixed badge column, and outlines Suggested', () => {
    render(<PickConflicts nowMs={0} groups={[twoPickGroup()]} />);
    const details = screen.getAllByRole('button', { name: /Open details for/ })[0]!;
    expect(details).toHaveTextContent('');
    expect(details.className).toContain('min-h-11');
    expect(screen.getByText('Suggested').className).toContain('border-accent-aqua');
  });

  it('lays every row out the same: the priority and Suggested badges share one wrapping line, never a column', () => {
    render(<PickConflicts nowMs={0} groups={[twoPickGroup()]} />);
    const lines = screen.getAllByTestId('clash-row-badges');
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      expect(line.className).toContain('flex-wrap');
      expect(line.className).not.toContain('flex-col');
      expect(line.querySelector('.type-micro')).not.toBeNull();
    }
    const suggested = screen.getByText('Suggested');
    expect(lines.filter((l) => l.contains(suggested))).toHaveLength(1);
    // The badge line is a row of its own, not nested in the title row beside the chevron.
    expect(screen.getAllByRole('button', { name: /Open details for/ })[0]!.parentElement!.contains(lines[0]!)).toBe(false);
  });

  it('reads both times of a row to a screen reader and hides the short form', () => {
    render(<PickConflicts nowMs={0} groups={[twoPickGroup()]} />);
    expect(screen.getByText('14:30 to 15:30')).toHaveClass('sr-only');
    expect(screen.getByText('14:30–15:30')).toHaveAttribute('aria-hidden', 'true');
  });

  it('gives every row title, then one time-and-stage line that truncates the stage, then the badge line', () => {
    render(<PickConflicts nowMs={0} groups={[twoPickGroup()]} />);
    const times = screen.getAllByTestId('clash-row-time');
    const badges = screen.getAllByTestId('clash-row-badges');
    expect(times).toHaveLength(2);
    times.forEach((line, i) => {
      expect(line.className).toContain('flex-nowrap');
      expect(line.className).not.toContain('flex-wrap');
      // The stage chip shrinks and ellipsises (min-w-0 on a flex child); the time never shrinks.
      expect(line.querySelector('[data-testid="stage-badge"]')!.className).toContain('min-w-0');
      expect(line.querySelector('.whitespace-nowrap')!.className).toContain('shrink-0');
      // The duration is not on this line, so a long one cannot squeeze the stage name at 390.
      expect(line).not.toHaveTextContent('60 min');
      // It sits on the badge line instead.
      expect(badges[i]).toHaveTextContent('60 min');
      // Order: the time line comes before the badge line, inside the same row.
      expect(line.nextElementSibling).toBe(badges[i]);
    });
  });

  it('keeps the time line clear of an artist name on two lines', () => {
    render(<PickConflicts nowMs={0} groups={[twoPickGroup()]} />);
    // No layout runs here. The space must come from the line itself: a tall button beside one line of name hides a pull upwards.
    for (const line of screen.getAllByTestId('clash-row-time')) {
      expect(line).toHaveClass('mt-1.5');
      expect(line.className).not.toMatch(/(^|\s)-m[ty]-/);
      // With large text the stage goes under the time. Beside it, a letter per line would be left.
      expect(line).toHaveClass('@max-[14rem]:flex-col');
      expect(line.closest('li')).toHaveClass('@container');
    }
  });

  it('wraps the clash header as whole items: the meta text never breaks inside', () => {
    render(<PickConflicts nowMs={0} groups={[twoPickGroup()]} />);
    const header = screen.getByRole('heading', { level: 2 }).parentElement!;
    expect(header.className).toContain('flex-wrap');
    const meta = screen.getByText(/overlap/);
    expect(meta.className).toContain('whitespace-nowrap');
  });

  it('renders the groups prop', () => {
    render(<PickConflicts nowMs={0} groups={[twoActs()]} />);
    expect(screen.getByText('Artist s1')).toBeInTheDocument();
  });

  it('adds the day label to the title when the festival has 2 days', () => {
    festivalState.days = [
      { date: '2026-06-10', label: 'Day 1' },
      { date: '2026-06-11', label: 'Day 2' },
    ];
    render(<PickConflicts nowMs={0} groups={[twoActs()]} />);
    expect(screen.getByText('Schedule clash · Day 2')).toBeInTheDocument();
  });

  it('omits the day label when the festival has one day', () => {
    render(<PickConflicts nowMs={0} groups={[twoActs()]} />);
    expect(screen.getByText('Schedule clash')).toBeInTheDocument();
  });

  it('Keep calls the resolver with the pick id and shows an undo toast', async () => {
    const user = userEvent.setup();
    render(<PickConflicts nowMs={0} groups={[twoPickGroup()]} />);
    await user.click(screen.getByRole('button', { name: 'Keep Odesza and remove the other pick' }));
    expect(resolver.keep).toHaveBeenCalledWith(expect.anything(), 's2');
    expect(toastUndo).toHaveBeenCalledWith('Kept A.', expect.any(Function));
  });

  it('works out the split plan, planned line and catch option once per group, not again when busy flips', async () => {
    const user = userEvent.setup();
    render(<PickConflicts nowMs={0} groups={[twoPickGroup(), twoPickGroup({ recommendedKeepId: 's2' })]} />);
    const calls = () => [resolver.splitPlan, resolver.plannedSplit, resolver.catchOption].map((fn) => fn.mock.calls.length);
    expect(calls()).toEqual([2, 2, 2]);
    await user.click(screen.getAllByRole('button', { name: 'Keep Odesza and remove the other pick' })[0]!);
    expect(resolver.keep).toHaveBeenCalledTimes(1);
    expect(calls()).toEqual([2, 2, 2]);
  });

  it('shows the failure message when Keep rejects', async () => {
    const user = userEvent.setup();
    const failure = new Error('');
    resolver.keep.mockRejectedValue(failure);
    render(<PickConflicts nowMs={0} groups={[twoPickGroup()]} />);
    await user.click(screen.getByRole('button', { name: /^Keep Odesza/ }));
    expect(toastError).toHaveBeenCalledWith(failure, "Couldn't update your picks. Try again.");
  });

  it('shows Split only when a split plan exists', () => {
    const { unmount } = render(<PickConflicts nowMs={0} groups={[twoPickGroup()]} />);
    expect(screen.queryByRole('button', { name: /^Split/ })).toBeNull();
    unmount();
    resolver.splitPlan.mockReturnValue({ sentence: 'See the first 24 min of A.' });
    render(<PickConflicts nowMs={0} groups={[twoPickGroup()]} />);
    expect(screen.getByRole('button', { name: 'Split: See the first 24 min of A.' })).toBeInTheDocument();
  });

  it('shows Split for a staggered pair and no Split for a contained pair', async () => {
    const { buildSplitPlan } = await vi.importActual<typeof import('@festie/shared/utils')>('@festie/shared/utils');
    resolver.splitPlan.mockImplementation(((g: ConflictGroup) =>
      buildSplitPlan(g, { timeZone: 'UTC', nowMs: 0, stageName: () => 'Main Stage', stageNames: [] })) as never);

    const { unmount } = render(<PickConflicts nowMs={0} groups={[twoPickGroup()]} />);
    expect(screen.getByRole('button', { name: /^Split: / })).toBeInTheDocument();
    unmount();

    const contained = twoPickGroup();
    contained.picks[1] = { ...contained.picks[1]!, startMs: 900_000, endMs: 2_700_000, durationMin: 30 };
    render(<PickConflicts nowMs={0} groups={[contained]} />);
    expect(screen.queryByRole('button', { name: /^Split/ })).toBeNull();
  });

  it('renders a tight change with gap and walk meta', () => {
    const tight = twoPickGroup({
      tight: true,
      overlapMin: 0,
      pairs: [{ gapMinutes: 5, walkMinutes: 14, overlapMinutes: 0, tight: true } as never],
    });
    render(<PickConflicts nowMs={0} groups={[tight]} />);
    expect(screen.getByText('Tight change')).toBeInTheDocument();
    expect(screen.getByText('5 min gap · 14 min walk')).toBeInTheDocument();
  });

  it('shows Split planned and Clear plan for a saved plan', async () => {
    const user = userEvent.setup();
    resolver.plannedSplit.mockReturnValue('See all of A.');
    resolver.clearSplit.mockResolvedValue({ message: 'Split plan removed.', undo: vi.fn() });
    render(<PickConflicts nowMs={0} groups={[twoPickGroup()]} />);
    expect(screen.getByText('Split planned')).toBeInTheDocument();
    expect(screen.getByText('See all of A.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear plan' }));
    expect(resolver.clearSplit).toHaveBeenCalled();
  });

  describe('catch instead', () => {
    const option = {
      fromSetId: 's2',
      priority: 'want-to-see',
      artist: 'Odesza',
      to: { set: makeSet('s3'), when: 'Sun 9:00 PM', day: 'Sun' },
    };

    it('puts the catch button first and runs it with an undo toast', async () => {
      const user = userEvent.setup();
      resolver.catchOption.mockReturnValue(option);
      const undo = vi.fn().mockResolvedValue(undefined);
      resolver.catchInstead.mockResolvedValue({ message: 'Catching Odesza Sun 9:00 PM instead.', undo });
      render(<PickConflicts nowMs={0} groups={[twoPickGroup()]} />);
      const buttons = screen.getAllByRole('button').filter((b) => /Catch|Keep/.test(b.textContent ?? ''));
      expect(buttons[0]).toHaveTextContent('Catch Odesza on Sun instead');
      expect(buttons[0]).toHaveAccessibleName(
        'Catch Odesza Sun 9:00 PM instead, and remove this set from your picks',
      );
      await user.click(buttons[0]!);
      expect(resolver.catchInstead).toHaveBeenCalledWith(expect.anything());
      expect(toastUndo).toHaveBeenCalledWith('Catching Odesza Sun 9:00 PM instead.', expect.any(Function));
    });

    it('shows no catch button when there is no option', () => {
      render(<PickConflicts nowMs={0} groups={[twoPickGroup()]} />);
      expect(screen.queryByText(/Catch .* instead/)).not.toBeInTheDocument();
    });

    it('gives the section id clashes for the Picks jump', () => {
      render(<PickConflicts nowMs={0} groups={[twoPickGroup()]} />);
      const section = screen.getByLabelText('Schedule clashes');
      expect(section).toHaveAttribute('id', 'clashes');
      expect(section).toHaveAttribute('tabindex', '-1');
    });
  });
});
