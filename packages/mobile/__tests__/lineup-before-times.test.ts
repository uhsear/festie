// The Lineup before set times are out: names and Pick, and no control that cannot do anything.
// Mobile vitest has no RN renderer, so the markup checks read the source.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Festival, FestivalDay, FestivalSet, LineupEntry, Stage } from '@festie/shared/types';
import { buildAnnouncedLineupModel, hasSetOnStage } from '@festie/shared/utils';
import { read } from './read-source';

const store = vi.hoisted(() => ({ state: {} as Record<string, unknown> }));

// The hook runs as a plain function: useMemo just computes, and the store is one object.
vi.mock('react', async (original) => ({ ...(await original<object>()), useMemo: (make: () => unknown) => make() }));
vi.mock('@festie/shared/stores', () => ({
  useFestivalStore: (select: (s: unknown) => unknown) => select(store.state),
  selectMyInterests: () => undefined,
}));
vi.mock('@festie/shared/hooks/useViewAs', () => ({ useViewAs: () => ({ target: null }) }));

const { useUnscheduledCards: unscheduledCards } = await import('@festie/shared/hooks/useAnnouncedLineup');

const STAGES = [
  { id: 'st1', name: 'Basscon' },
  { id: 'st2', name: 'Mutate' },
] as unknown as Stage[];
const entry = { id: 'a', artists: [{ name: 'Alpha' }], status: 'announced', linkedSetIds: [] } as unknown as LineupEntry;
const festival = { id: 'f1', publishedAt: '2026-10-01T00:00:00.000Z', lineup: [entry] } as unknown as Festival;
const days = [{ id: 'd1', date: '2099-04-24' }] as unknown as FestivalDay[];
const staged = [{ id: 's1', stageId: 'st1', dayIndex: 0, artists: [{ name: 'Beta' }] }] as unknown as FestivalSet[];

const cardNames = (sets: FestivalSet[]) => {
  store.state = { ...store.state, sets };
  return unscheduledCards(buildAnnouncedLineupModel(festival, days, sets, 0, false)).map((c) => c.entry.id);
};

describe('filters while no act has a set', () => {
  beforeEach(() => {
    store.state = { currentFestival: festival, stages: STAGES, activeStages: [], activeGenres: [], searchQuery: '', onlyMine: false };
  });

  it('a set counts only on a stage of the festival', () => {
    expect(hasSetOnStage([], STAGES)).toBe(false);
    expect(hasSetOnStage([{ stageId: '' }, { stageId: 'gone' }] as FestivalSet[], STAGES)).toBe(false);
    expect(hasSetOnStage(staged, STAGES)).toBe(true);
  });

  it.each([
    ['stage', { activeStages: ['st1'] }],
    ['genre', { activeGenres: ['techno'] }],
  ])('a stored %s filter leaves the acts on screen, and hides them once there are sets', (_name, filter) => {
    Object.assign(store.state, filter);
    expect(cardNames([])).toEqual(['a']);
    expect(cardNames(staged)).toEqual([]);
  });
});

describe('Lineup screen before set times are out', () => {
  const index = read('app/(tabs)/index.tsx');
  const controls = read('components/schedule/ScheduleControls.tsx');
  const switcher = read('components/schedule/ScheduleViewSwitcher.tsx');

  it('has no Now pill before the festival without set times; a festival with unknown dates keeps it', () => {
    expect(index).toContain(
      "const headerActions = phase === 'pre' && !festivalHasTimedSets ? null : <ScheduleHeaderActions phase={phase} />;",
    );
  });

  it('counts a stage or genre filter as off, and drops the stage chips, until a set can match', () => {
    expect(index).toContain('stages.length > 1 && hasSetOnStage(allSets, stages)');
    expect(index).toContain('const stageFilterActive = canFilterStages && isStageFilterActive(activeStages, stages.length);');
    expect(index).toContain('const genreFilterActive = allSets.length > 0 && activeGenres.length > 0;');
    expect(controls).toMatch(/\{canFilterStages \? \(\s*<StageChips/);
    expect(controls).toContain('(showMyPicks || canFilterStages || showDaysGoing');
    expect(controls).not.toContain('stages.length');
    expect(controls).toContain('activeGenreCount: genreFilterActive ? activeGenres.length : 0,');
  });

  it('shows a button that looks like the search field and opens the real one', () => {
    expect(switcher).toMatch(
      /style=\{timesNotOut \? styles\.searchRow : styles\.toggleButton\}\s*onPress=\{toggleSearch\}[^>]*accessibilityRole="button"/,
    );
    expect(switcher).toMatch(/<Text\s+style=\{\[styles\.searchInput,[^>]*>\s*\{COPY\.schedule\.searchPlaceholder\}/);
    expect(switcher.match(/name="search"/g)).toHaveLength(3);
  });
});
