// The Lineup stays still when it opens, scrolls and searches. Mobile vitest has no RN renderer, so the hooks
// and the spinner run as plain functions with a small useState, and the markup checks read the source.
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { read } from './read-source';

const h = vi.hoisted(() => ({ states: [] as unknown[], refs: [] as { current: unknown }[], s: 0, r: 0 }));

vi.mock('react', async (original) => ({
  ...(await original<object>()),
  useCallback: (fn: unknown) => fn,
  useRef: (initial: unknown) => (h.refs[h.r++] ??= { current: initial }),
  useState: (initial: unknown) => {
    const i = h.s++;
    if (!(i in h.states)) h.states[i] = initial;
    return [h.states[i], (next: unknown) => void (h.states[i] = next)];
  },
}));
vi.mock('react-native', () => ({ RefreshControl: 'RefreshControl' }));
vi.mock('../hooks/useTokens', () => ({
  useTokens: () => ({ colors: { accent: { aqua: 'aqua' }, bg: { secondary: 'bg' } } }),
}));

const { default: PullRefreshControl } = await import('../components/PullRefreshControl');
const { useScrollEdge } = await import('../hooks/useScrollEdge');

/** Runs one render: the same state again, read from the first hook. */
function render<T>(fn: () => T): T {
  h.s = 0;
  h.r = 0;
  return fn();
}

beforeEach(() => {
  h.states = [];
  h.refs = [];
});

describe('pull to refresh', () => {
  type Spinner = ReactElement<{ refreshing: boolean; onRefresh: () => Promise<void>; style?: string }>;

  it('spins from the pull until the load settles, and passes on what ScrollView adds on Android', async () => {
    let finish!: () => void;
    const onRefresh = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const draw = () => render(() => PullRefreshControl({ onRefresh, style: 'outer' as never }) as Spinner);
    expect(draw().props).toMatchObject({ refreshing: false, style: 'outer' });
    const pull = draw().props.onRefresh();
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(draw().props.refreshing).toBe(true);
    finish();
    await pull;
    expect(draw().props.refreshing).toBe(false);
  });

  it.each(['app/(tabs)/index.tsx', 'app/(tabs)/picks.tsx', 'app/(tabs)/crew.tsx', 'components/FestivalList.tsx'])(
    '%s never ties the spinner to a store load, which opens an empty band above the list',
    (file) => {
      const src = read(file);
      expect(src).toMatch(/const \w*[rR]efreshControl = <PullRefreshControl onRefresh=\{handleRefresh\} \/>;/);
      expect(src).not.toContain('<RefreshControl');
      expect(src).not.toMatch(/refreshing=\{[^}]*[lL]oading/);
    },
  );
});

describe('the line under the pinned header', () => {
  const at = (y: number) => ({ nativeEvent: { contentOffset: { y }, layoutMeasurement: { height: 600 } } }) as never;
  const edge = () => render(useScrollEdge);

  it('shows only while content is under the header, not at the top or in the pull bounce', () => {
    expect(edge().scrolled).toBe(false);
    edge().onScroll(at(1));
    expect(edge().scrolled).toBe(true);
    edge().onScroll(at(0));
    expect(edge().scrolled).toBe(false);
    edge().onScroll(at(-40));
    expect(edge().scrolled).toBe(false);
  });

  it('goes when a filter leaves a list that fits the screen, since no scroll event has to follow', () => {
    edge().onScroll(at(900));
    edge().onContentSizeChange(390, 2000);
    expect(edge().scrolled).toBe(true);
    edge().onContentSizeChange(390, 600);
    expect(edge().scrolled).toBe(false);
  });

  it.each(['ScheduleCardsView', 'ScheduleTimelineView'])('is always mounted in %s, so it moves nothing', (view) => {
    const src = read(`components/schedule/${view}.tsx`);
    expect(src).toMatch(
      /<>\s*<View style=\{\[styles\.scrollEdge, scrolled && styles\.scrollEdgeShown\]\} \/>\s*<(FlatList|ScrollView)/,
    );
    expect(src).toContain('onContentSizeChange={onContentSizeChange}');
  });
});

describe('a search with no match', () => {
  const index = read('app/(tabs)/index.tsx');

  it('starts at the top, above the keyboard, and offers a button only for the filters', () => {
    const state = index.slice(index.indexOf('const searchEmptyState = ('), index.indexOf('{otherDayMatches}\n    </>'));
    expect(state).toContain('align="top"');
    expect(state).toContain('clearScheduleFilters({ keepSearch: true })');
    expect(state).not.toContain("setSearchQuery('')");
    // Without the fill, the matches on other days follow the message instead of the bottom of the screen.
    const empty = read('components/EmptyState.tsx');
    expect(empty).toContain('style: top ? styles.ownHeight : styles.fill }');
    expect(empty).toContain('{ style: [top ? styles.top : styles.fill, styles.container, insetStyle] }');
  });

  it('drops the "0 sets" row, and keeps the row whenever it holds Clear all', () => {
    const controls = read('components/schedule/ScheduleControls.tsx');
    expect(controls).toMatch(/\{anyFilterActive && !\(queryIsOnlyFilter && resultCount === 0\) \? \(\s*<ScheduleResultsRow/);
  });
});
