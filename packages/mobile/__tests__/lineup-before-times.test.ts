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
vi.mock('@festie/shared/hooks/useViewAs', () => ({ useViewAs: () => ({ target: null }), useViewAsTarget: () => null }));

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

describe('an act with no announced day', () => {
  const twoDays = [{ id: 'd1', date: '2099-04-24' }, { id: 'd2', date: '2099-04-25' }] as unknown as FestivalDay[];
  const dated = { ...entry, id: 'b', dayDate: '2099-04-24' } as LineupEntry;
  const withDated = { ...festival, lineup: [entry, dated] } as Festival;
  const dayTba = (festDays: FestivalDay[]) =>
    unscheduledCards(buildAnnouncedLineupModel(withDated, festDays, [], 0, false)).map((c) => [c.entry.id, c.dayTba]);

  it('is marked when the festival has more than one day', () => {
    store.state = { currentFestival: withDated, sets: [], stages: [], activeStages: [], activeGenres: [], searchQuery: '', onlyMine: false };
    expect(dayTba(twoDays)).toEqual([['b', false], ['a', true]]);
    expect(dayTba(days)).toEqual([['b', false], ['a', false]]);
  });

  it('sits under its own Day TBA header, unless no act has a day', () => {
    const index = read('app/(tabs)/index.tsx');
    expect(index).toContain('entryCards.filter((card) => !noDays && card.dayTba)');
    expect(index).toMatch(/undatedCards\.length > 0 \? \[\{ kind: 'groupHeader' as const, key: 'group-lineup-day-tba', label: COPY\.tba\.day \}\]/);
  });

  it('is the only heading when every act without a set is undated: the stage and time header needs a dated act', () => {
    const index = read('app/(tabs)/index.tsx');
    expect(index).toMatch(
      /\.\.\.\(datedCards\.length > 0 && \(festivalHasTimedSets \|\| filteredSets\.length > 0\)\s*\? \[\{ kind: 'groupHeader' as const, key: 'group-lineup-tba'/,
    );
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

  it('draws the filter icon only while the panel behind it has a row, and closes a panel that lost its last row', () => {
    const [, terms] = /\{filtersOpen && !searchOpen && \((.*)\) \? \(/.exec(controls)!;
    // The panel names some terms; the screen spells them out, so expand each name to its definition.
    const expanded = terms!.replace(/\bshow\w+/g, (name) => `(${new RegExp(`const ${name} = (.*);`).exec(controls)![1]})`);
    const [, onScreen] = /const hasFilterPanel =\s*([^;]*);/.exec(index)!;
    expect(onScreen!.replace(/\s+/g, ' ')).toBe(expanded);
    expect(index).toContain('hasFilterPanel={hasFilterPanel}');
    expect(index).toContain('if (showFilters && !hasFilterPanel) setShowFilters(false);');
    const icon = switcher.slice(switcher.indexOf('{hasFilterPanel ? ('));
    expect(icon).toMatch(/^\{hasFilterPanel \? \(\s*<AppPressable[^]*name="options-outline"[^]*<\/AppPressable>\s*\) : null\}/);
    expect(switcher.match(/options-outline/g)).toHaveLength(1);
  });

  it('shows a button that looks like the search field and opens the real one', () => {
    expect(switcher).toMatch(
      /style=\{timesNotOut \? styles\.searchRow : styles\.toggleButton\}\s*onPress=\{toggleSearch\}[^>]*accessibilityRole="button"/,
    );
    expect(switcher).toMatch(/<Text\s+style=\{\[styles\.searchInput,[^>]*>\s*\{COPY\.schedule\.searchPlaceholder\}/);
    expect(switcher.match(/name="search"/g)).toHaveLength(3);
  });
});

describe('an act with no set yet', () => {
  const card = read('components/SetCardMobile.tsx');

  it('has one body button with the test id and the full spoken name, and Pick beside it', () => {
    // The card's own lines that build the label, run with stub values.
    const lines = card.slice(card.indexOf('const a11yName ='), card.indexOf('// Ended sets dim'));
    const spoken = (over: Record<string, unknown>) => {
      const scope = {
        artistName: 'Alpha', subtitle: '', stageName: '', unscheduled: true, spokenTime: 'Time TBA', isLive: false, livePct: 0,
        hasConflict: false, clashLabel: null, reminderA11y: null, move: null, ...over,
      };
      return new Function(...Object.keys(scope), `${lines}; return a11yBody;`)(...Object.values(scope));
    };
    expect(spoken({})).toBe('Alpha');
    expect(spoken({ subtitle: 'Beta', hasConflict: true })).toBe('Alpha, with Beta, clash');
    // A real set with no time shows Time TBA, so it is still read out.
    expect(spoken({ unscheduled: false, stageName: 'Main' })).toBe('Alpha, Main, Time TBA');
    expect(spoken({ unscheduled: false, stageName: 'Main', spokenTime: '9:00 PM to 10:00 PM', isLive: true, livePct: 40 })).toBe(
      'Alpha, Main, 9:00 PM to 10:00 PM, live, 40% through',
    );
    expect(card).toContain('const spokenTime = spokenSetTimeRange(set) || COPY.tba.time;');
    const body = card.slice(card.indexOf('style={[styles.body, unscheduled'), card.indexOf('styles.footerUnscheduled]'));
    expect(body).toMatch(/onPress=\{onPress\}[^>]*accessibilityLabel=\{a11yBody\}\s*testID=\{`set-card-\$\{set\.id\}`\}/);
    expect(body).toContain('</AppPressable>');
    expect(body).not.toContain('<PickControl');
  });

  it('shows no time line, and a stage line only for a known stage', () => {
    expect(card).toMatch(/\{unscheduled && !stageName \? null : \(\s*<View style=\{styles\.timeRow\}>\s*\{unscheduled \? null : \(\s*<Text style=\{\[styles\.time,/);
    // Only the rows for acts with no set ask for it, so every other card keeps its time.
    const rows = read('components/schedule/CardRows.tsx');
    expect(rows.match(/^\s*unscheduled$/gm)).toHaveLength(1);
    expect(rows.indexOf('      unscheduled')).toBeGreaterThan(rows.indexOf('export const EntryRow'));
  });

  it('wraps the open priority pills below the name instead of squeezing it', () => {
    expect(card).toMatch(/cardUnscheduled: \{[^}]*flexWrap: 'wrap',/);
    expect(card).toMatch(/bodyUnscheduled: \{[^}]*flexBasis: '50%',\s*minHeight: 44,/);
  });
});
