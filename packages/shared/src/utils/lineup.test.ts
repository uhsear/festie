import { describe, expect, it } from 'vitest';
import type { Festival, FestivalDay, FestivalSet, LineupEntry, Stage } from '../types/domain';
import { coverLineup } from './lineupCover';
import {
  announcedActsLine,
  announcedLineupModel,
  buildAnnouncedLineupModel,
  lineupIsOver,
  groupLineupAlphabetically,
  groupLineupByTier,
  lineupCoveringSets,
  lineupDays,
  lineupEntryBadge,
  lineupEntryMatchesSearch,
  lineupEntryName,
  lineupReplacesEmptyState,
  lineupSetWhen,
  lineupSummary,
  parseLineupView,
  searchLineupEntries,
  selectLineupEntries,
  setTimesBannerKind,
  dayTimesNotOut,
  lineupEntryCardSet,
  unscheduledCardEntries,
} from './lineup';
import { formatSetTimeRange } from './scheduleFormat';
import { filterScheduleSets, hasAnyPickOrMark } from './scheduleFilters';

const entry = (id: string, names: string[], extra: Partial<LineupEntry> = {}): LineupEntry => ({
  id,
  artists: names.map((name) => ({ name })),
  displayName: null,
  tier: null,
  dayDate: null,
  status: 'announced',
  announcedAt: '2026-11-01',
  linkedSetIds: [],
  ...extra,
});
const day = (date: string, label: string): FestivalDay => ({
  id: label,
  festivalId: 'f',
  date,
  label,
  createdAt: '',
  updatedAt: '',
});
const set = (id: string, artist: string, dayIndex: number, startTime = '', stageId = 'main'): FestivalSet => ({
  id,
  festivalId: 'f',
  stageId,
  artist,
  dayIndex,
  startTime,
  endTime: '',
  createdAt: '',
  updatedAt: '',
});
const stages = [{ id: 'main', name: 'Main Stage' }] as Stage[];
const DAYS = [day('2026-11-06', 'Fri'), day('2026-11-07', 'Sat')];
const NOW = Date.UTC(2026, 10, 20, 12);
const PUBLISHED = '2026-11-10T00:00:00.000Z';

function build(lineup: LineupEntry[], sets: FestivalSet[]) {
  const days = lineupDays(DAYS, sets);
  return { days, cover: coverLineup(lineup, days, 'b2b') };
}

describe('lineupEntryName', () => {
  it('prefers the poster name and joins B2B artists with the festival separator', () => {
    expect(lineupEntryName(entry('1', ['A', 'B']))).toBe('A b2b B');
    expect(lineupEntryName(entry('1', ['A', 'B']), 'x')).toBe('A x B');
    expect(lineupEntryName(entry('1', ['A', 'B'], { displayName: 'Port Zero presents: A B2B B' }))).toBe(
      'Port Zero presents: A B2B B',
    );
  });
});

describe('lineupEntryBadge', () => {
  const badge = (e: LineupEntry, lineup: LineupEntry[], sets: FestivalSet[] = [], published: string | null = PUBLISHED) => {
    const { days, cover } = build(lineup, sets);
    return lineupEntryBadge(e, cover[e.id]!, days, published, NOW).map((b) => b.text);
  };

  it('says "Day TBA" for an act with no day while some day has no sets', () => {
    const a = entry('1', ['A']);
    expect(badge(a, [a])).toEqual(['Day TBA']);
    expect(badge(a, [a], [set('s', 'Other', 0)])).toEqual(['Day TBA']);
  });

  it('says "<Day> · Stage and time TBA" for an act on a day with no sets', () => {
    const a = entry('1', ['A'], { dayDate: '2026-11-07' });
    expect(badge(a, [a], [set('s', 'Other', 0)])).toEqual(['Sat · Stage and time TBA']);
  });

  it('says "Not on the timetable yet" when its day, or every day for a Day TBA act, already has sets', () => {
    const dated = entry('1', ['A'], { dayDate: '2026-11-06' });
    expect(badge(dated, [dated], [set('s', 'Other', 0)])).toEqual(['Not on the timetable yet']);
    const undated = entry('2', ['B']);
    expect(badge(undated, [undated], [set('s1', 'X', 0), set('s2', 'Y', 1)])).toEqual(['Not on the timetable yet']);
  });

  it('treats a day that was removed as Day TBA', () => {
    const a = entry('1', ['A'], { dayDate: '2030-01-01' });
    expect(badge(a, [a])).toEqual(['Day TBA']);
  });

  it('gives a scheduled act no status badge, and a cancelled act only "Cancelled"', () => {
    const scheduled = entry('1', ['A']);
    expect(badge(scheduled, [scheduled], [set('s', 'A', 0, '20:00')])).toEqual([]);
    const gone = entry('2', ['B'], { status: 'cancelled', announcedAt: '2026-11-15' });
    expect(badge(gone, [gone])).toEqual(['Cancelled']);
  });

  it('adds "New" only for an act announced after publish and within 14 days', () => {
    const fresh = entry('1', ['A'], { announcedAt: '2026-11-15' });
    expect(badge(fresh, [fresh])).toEqual(['Day TBA', 'New']);
    const loadedAsDraft = entry('2', ['B'], { announcedAt: '2026-11-10' });
    expect(badge(loadedAsDraft, [loadedAsDraft])).toEqual(['Day TBA']);
    const old = entry('3', ['C'], { announcedAt: '2026-11-04' });
    expect(badge(old, [old], [], '2026-11-01T00:00:00.000Z')).toEqual(['Day TBA']);
    expect(badge(fresh, [fresh], [], null)).toEqual(['Day TBA']);
  });
});

describe('lineupSummary', () => {
  it('reads "N acts announced" with no sets and counts cancelled acts out', () => {
    const lineup = [entry('1', ['A']), entry('2', ['B']), entry('3', ['C'], { status: 'cancelled' })];
    const { cover } = build(lineup, []);
    expect(lineupSummary(lineup, cover)).toEqual({
      total: 2,
      scheduled: 0,
      cancelled: 1,
      header: '2 acts announced · Set times TBA',
    });
  });

  it('counts an act covered by an untimed set as on the timetable', () => {
    const lineup = [entry('1', ['A']), entry('2', ['B']), entry('3', ['C'])];
    const { cover } = build(lineup, [set('s1', 'A', 0), set('s2', 'B', 1, '20:00')]);
    expect(lineupSummary(lineup, cover).header).toBe('2 of 3 acts are on the timetable');
    expect(lineupSummary([lineup[0]!], cover).header).toBe('1 of 1 act is on the timetable');
    expect(lineupSummary(lineup.slice(0, 2), cover).header).toBe('2 of 2 acts are on the timetable');
  });

  it('says no acts are announced when only cancelled acts are left', () => {
    const lineup = [entry('1', ['A'], { status: 'cancelled' })];
    const { cover } = build(lineup, []);
    expect(lineupSummary(lineup, cover).header).toBe('No acts announced');
  });
});

describe('lineupEntryMatchesSearch and searchLineupEntries', () => {
  const a = entry('1', ['Bacardí', 'Kai'], { displayName: 'Poster Name' });
  it('matches artist names and the poster name, ignoring case and accents', () => {
    expect(lineupEntryMatchesSearch(a, 'bacardi')).toBe(true);
    expect(lineupEntryMatchesSearch(a, 'KAI')).toBe(true);
    expect(lineupEntryMatchesSearch(a, 'poster')).toBe(true);
    expect(lineupEntryMatchesSearch(a, 'nope')).toBe(false);
    expect(lineupEntryMatchesSearch(a, '  ')).toBe(true);
  });
  it('folds Ø and punctuation, and matches a B2B pair without the separator word', () => {
    expect(lineupEntryMatchesSearch(entry('2', ['Ørjan Nilsen']), 'orjan')).toBe(true);
    expect(lineupEntryMatchesSearch(entry('3', ['Dr. Strangelove']), 'dr strangelove')).toBe(true);
    expect(lineupEntryMatchesSearch(entry('4', ['ILLENIUM', 'SLANDER']), 'illenium slander')).toBe(true);
  });
  it('lists only matching acts that still have no set and are not cancelled', () => {
    const lineup = [entry('1', ['Alpha']), entry('2', ['Alpine'], { status: 'cancelled' }), entry('3', ['Alps']), entry('4', ['Beta'])];
    const { cover } = build(lineup, [set('s', 'Alps', 0)]);
    expect(searchLineupEntries(lineup, cover, 'al').map((e) => e.id)).toEqual(['1']);
    expect(searchLineupEntries(lineup, cover, '')).toEqual([]);
  });
});

describe('selectLineupEntries', () => {
  const lineup = [
    entry('tba', ['Day TBA Act']),
    entry('fri', ['Friday Act'], { dayDate: '2026-11-06' }),
    entry('sat', ['Saturday Act'], { dayDate: '2026-11-07' }),
    entry('sched', ['Scheduled Act'], { dayDate: '2026-11-06' }),
    entry('gone', ['Gone Act'], { dayDate: '2026-11-07', status: 'cancelled' }),
  ];
  const sets = [set('s1', 'Scheduled Act', 1, '22:00')];
  const { cover } = build(lineup, sets);
  const ids = (list: LineupEntry[]) => list.map((e) => e.id);

  it("shows the selected day's acts first, then the Day TBA acts, and hides scheduled acts", () => {
    const fri = selectLineupEntries(lineup, cover, sets, { dayIndex: 0, fullLineup: false });
    expect(ids(fri.active)).toEqual(['fri', 'tba']);
    expect(ids(fri.cancelled)).toEqual([]);
    const sat = selectLineupEntries(lineup, cover, sets, { dayIndex: 1, fullLineup: false });
    expect(ids(sat.active)).toEqual(['sat', 'tba']);
    expect(ids(sat.cancelled)).toEqual(['gone']);
  });

  it('adds scheduled acts in the full lineup, on the day of their set rather than their own date', () => {
    const fri = selectLineupEntries(lineup, cover, sets, { dayIndex: 0, fullLineup: true });
    expect(ids(fri.active)).toEqual(['fri', 'tba']);
    const sat = selectLineupEntries(lineup, cover, sets, { dayIndex: 1, fullLineup: true });
    expect(ids(sat.active)).toEqual(['sat', 'sched', 'tba']);
  });
});

describe('grouping', () => {
  it('groups by tier, 1 first and no tier last, keeping billing order inside a tier', () => {
    const list = [entry('a', ['A']), entry('b', ['B'], { tier: 2 }), entry('c', ['C'], { tier: 1 }), entry('d', ['D'], { tier: 2 })];
    expect(groupLineupByTier(list).map((g) => [g.tier, g.entries.map((e) => e.id)])).toEqual([
      [1, ['c']],
      [2, ['b', 'd']],
      [null, ['a']],
    ]);
    expect(groupLineupByTier([entry('a', ['A'])])).toHaveLength(1);
  });

  it('groups A-Z by name key: "The X" sorts under X and digits under #', () => {
    const list = [entry('1', ['Zeds Dead']), entry('2', ['The Alpha']), entry('3', ['999999999']), entry('4', ['Bacardí'])];
    expect(groupLineupAlphabetically(list).map((g) => [g.letter, g.entries.map((e) => e.id)])).toEqual([
      ['#', ['3']],
      ['A', ['2']],
      ['B', ['4']],
      ['Z', ['1']],
    ]);
  });
});

describe('lineupCoveringSets and lineupSetWhen', () => {
  it('orders covering sets by day then time, untimed last, and describes each', () => {
    const sets = [set('late', 'A', 1, '23:00'), set('tba', 'A', 0), set('early', 'A', 0, '20:00')];
    const a = entry('1', ['A']);
    const { cover } = build([a], sets);
    const covering = lineupCoveringSets(cover['1']!, sets);
    expect(covering.map((s) => s.id)).toEqual(['early', 'tba', 'late']);
    expect(lineupSetWhen(covering[0]!, DAYS, stages)).toBe('Fri · 8:00 PM · Main Stage');
    expect(lineupSetWhen(covering[1]!, DAYS, stages)).toBe('Fri · Main Stage · Time TBA');
  });
});

describe('announcedLineupModel and lineupReplacesEmptyState', () => {
  const festival = (lineup: LineupEntry[], extra: Partial<Festival> = {}) =>
    ({ id: 'f', lineup, startDate: '2026-11-06', endDate: '2026-11-07', ...extra }) as Festival;
  const BEFORE = Date.UTC(2026, 10, 1);
  const AFTER = Date.UTC(2026, 10, 20);
  const dayTba = [entry('1', ['A'])];

  it('replaces the empty state on a day with no sets at all', () => {
    const model = announcedLineupModel(festival(dayTba), DAYS, [], 0, BEFORE);
    expect(model).toMatchObject({ visible: true, noSets: true, daySetCount: 0 });
    expect(lineupReplacesEmptyState(model, '')).toBe(true);
  });

  it('replaces it on an empty day of a mixed festival while a Day TBA act is unscheduled', () => {
    const model = announcedLineupModel(festival(dayTba), DAYS, [set('s1', 'Z', 1, '20:00')], 0, BEFORE);
    expect(model).toMatchObject({ noSets: false, daySetCount: 0 });
    expect(lineupReplacesEmptyState(model, '')).toBe(true);
  });

  it('keeps the empty state when a filter, not the day, emptied the list', () => {
    const model = announcedLineupModel(festival(dayTba), DAYS, [set('s1', 'Z', 0, '20:00')], 0, BEFORE);
    expect(model.daySetCount).toBe(1);
    expect(lineupReplacesEmptyState(model, '')).toBe(false);
  });

  it('keeps the empty state during a search, with nothing to list, or after the festival', () => {
    const empty = announcedLineupModel(festival(dayTba), DAYS, [], 0, BEFORE);
    expect(lineupReplacesEmptyState(empty, 'a')).toBe(false);
    const scheduled = announcedLineupModel(festival(dayTba), DAYS, [set('s1', 'A', 1, '20:00')], 0, BEFORE);
    expect(lineupReplacesEmptyState(scheduled, '')).toBe(false);
    const over = announcedLineupModel(festival(dayTba), DAYS, [], 0, AFTER);
    expect(over.visible).toBe(false);
    expect(lineupReplacesEmptyState(over, '')).toBe(false);
    expect(announcedLineupModel(null, DAYS, [], 0, BEFORE).visible).toBe(false);
  });
});

describe('setTimesBannerKind', () => {
  const festival = (extra: Partial<Festival> = {}) => ({ id: 'f', name: 'F', lineup: [], ...extra }) as unknown as Festival;
  const days = [{ date: '2027-02-05' }] as FestivalDay[];
  const timedSet = (startTime: string | null) => ({ id: 's', startTime }) as unknown as FestivalSet;
  const BEFORE = Date.UTC(2027, 0, 1);
  const AFTER = Date.UTC(2027, 1, 20);
  const kind = (f: Festival | null, d: FestivalDay[], s: FestivalSet[], now = BEFORE) => setTimesBannerKind(f, d, s, now);

  it('is null when a set has a time, or for a draft or no festival', () => {
    expect(kind(festival(), days, [timedSet(null), timedSet('20:00')])).toBeNull();
    expect(kind(festival({ publishedAt: null }), days, [])).toBeNull();
    expect(kind(null, days, [])).toBeNull();
  });

  it('is "times" when sets exist with no times', () => {
    expect(kind(festival(), days, [timedSet(null), timedSet('')])).toBe('times');
  });

  it('is "days" when nothing has a day: no sets and no act with a day', () => {
    expect(kind(festival(), days, [])).toBe('days');
    expect(kind(festival({ lineup: [entry('a', ['A'])] }), days, [])).toBe('days');
    // A date that matches no festival day is not a day.
    expect(kind(festival({ lineup: [entry('a', ['A'], { dayDate: '2030-01-01' })] }), days, [])).toBe('days');
    // A cancelled act does not count.
    expect(kind(festival({ lineup: [entry('a', ['A'], { dayDate: '2027-02-05', status: 'cancelled' })] }), days, [])).toBe('days');
  });

  it('is "times" when an act has a day but no set has a time', () => {
    expect(kind(festival({ lineup: [entry('a', ['A'], { dayDate: '2027-02-05' })] }), days, [])).toBe('times');
  });

  it('is null once the festival is over, even with no set times', () => {
    expect(kind(festival(), days, [], AFTER)).toBeNull();
    expect(kind(festival(), days, [timedSet(null)], AFTER)).toBeNull();
  });
});

describe('dayTimesNotOut', () => {
  const festival = { id: 'f', name: 'F', lineup: [] } as unknown as Festival;
  const days = [{ date: '2027-02-05' }] as FestivalDay[];
  const untimed = [{ id: 's', startTime: null, endTime: null }] as unknown as FestivalSet[];
  const timed = [{ id: 's', startTime: '20:00', endTime: '21:00' }] as unknown as FestivalSet[];
  const BEFORE = Date.UTC(2027, 0, 1);
  const AFTER = Date.UTC(2027, 1, 20);

  it('is true only for a day with no timed set at a festival that is not over', () => {
    expect(dayTimesNotOut(festival, days, untimed, BEFORE)).toBe(true);
    expect(dayTimesNotOut(festival, days, timed, BEFORE)).toBe(false);
    expect(dayTimesNotOut(festival, days, untimed, AFTER)).toBe(false);
  });
});

describe('announcedActsLine', () => {
  it('counts announced acts and skips cancelled ones', () => {
    expect(announcedActsLine([{ status: 'announced' }, { status: 'announced' }, { status: 'cancelled' }])).toBe(
      '2 announced acts. Edit them on the web.',
    );
    expect(announcedActsLine([{ status: 'announced' }])).toBe('1 announced act. Edit them on the web.');
    expect(announcedActsLine([{ status: 'cancelled' }])).toBeNull();
    expect(announcedActsLine([])).toBeNull();
    expect(announcedActsLine(undefined)).toBeNull();
  });
});

describe('parseLineupView', () => {
  it('keeps a known view and falls back to Poster for anything else', () => {
    expect(parseLineupView('az')).toBe('az');
    expect(parseLineupView('interested')).toBe('interested');
    expect(parseLineupView('nonsense')).toBe('poster');
    expect(parseLineupView(null)).toBe('poster');
    expect(parseLineupView(undefined)).toBe('poster');
  });
});

describe('unscheduledCardEntries and lineupEntryCardSet', () => {
  const festival = (lineup: LineupEntry[]) =>
    ({ id: 'f', lineup, startDate: '2026-11-06', endDate: '2026-11-07' }) as Festival;
  const BEFORE = Date.UTC(2026, 10, 1);
  const lineup = [
    entry('fri', ['Fri Act'], { dayDate: '2026-11-06' }),
    entry('tba', ['Tba Act']),
    entry('sat', ['Sat Act'], { dayDate: '2026-11-07' }),
  ];
  const model = (sets: FestivalSet[] = [], dayIndex = 0) => announcedLineupModel(festival(lineup), DAYS, sets, dayIndex, BEFORE);
  const base = { query: '', narrowed: false, onlyMine: false, hasPicks: false, marks: null };
  const ids = (entries: LineupEntry[]) => entries.map((e) => e.id);

  it('lists the acts of the day with no set, then the Day TBA acts, and drops an act once a set covers it', () => {
    expect(ids(unscheduledCardEntries(model(), base))).toEqual(['fri', 'tba']);
    expect(ids(unscheduledCardEntries(model([], 1), base))).toEqual(['sat', 'tba']);
    expect(ids(unscheduledCardEntries(model([set('s1', 'Fri Act', 0)]), base))).toEqual(['tba']);
  });

  it('lists every matching act during a search, and none under a stage, genre or View as filter', () => {
    expect(ids(unscheduledCardEntries(model(), { ...base, query: 'sat' }))).toEqual(['sat']);
    expect(unscheduledCardEntries(model(), { ...base, narrowed: true })).toEqual([]);
  });

  it('keeps only marked acts under My picks, once the viewer has a pick', () => {
    const marks = { tba: { state: 'open' } };
    expect(ids(unscheduledCardEntries(model(), { ...base, onlyMine: true, hasPicks: true, marks }))).toEqual(['tba']);
    expect(ids(unscheduledCardEntries(model(), { ...base, onlyMine: true, hasPicks: false, marks }))).toEqual(['fri', 'tba']);
  });

  it('with marks only, My picks on shows only the marked acts and no set', () => {
    const marks = { tba: { state: 'open' as const, priority: 'must' as const } };
    const sets = [set('s1', 'Fri Act', 0, '20:00')];
    const mine = { query: '', onlyMine: true, hasPicks: hasAnyPickOrMark(undefined, marks), marks, narrowed: false };
    expect(ids(unscheduledCardEntries(model(sets), mine))).toEqual(['tba']);
    const shownSets = filterScheduleSets(sets, { activeStages: [], stages: [], onlyMine: true, picks: undefined, marks, query: '' });
    expect(shownSets).toEqual([]);
  });

  it('lists nothing after the festival', () => {
    const over = announcedLineupModel(festival(lineup), DAYS, [], 0, Date.UTC(2026, 10, 20));
    expect(unscheduledCardEntries(over, base)).toEqual([]);
  });

  it('builds a placeholder set with no stage and no time, so the card reads Time TBA and never NaN', () => {
    const m = model();
    const card = lineupEntryCardSet(lineup[0]!, m.cover.fri, 'f');
    expect(card).toMatchObject({ id: 'lineup:fri', festivalId: 'f', stageId: '', startTime: '', endTime: '', dayIndex: 0 });
    expect(card.artists).toEqual([{ name: 'Fri Act' }]);
    expect(formatSetTimeRange(card)).toBe('');
    expect(lineupEntryCardSet(lineup[1]!, m.cover.tba, 'f').dayIndex).toBeUndefined();
  });

  it('returns the same placeholder object until the entry, day, festival or announce date changes', () => {
    const m = model();
    const first = lineupEntryCardSet(lineup[0]!, m.cover.fri, 'f');
    expect(lineupEntryCardSet(lineup[0]!, m.cover.fri, 'f')).toBe(first);
    // A rebuilt model (new cover object, same content) still hits the cache.
    expect(lineupEntryCardSet(lineup[0]!, model([set('s1', 'Z', 1, '20:00')]).cover.fri, 'f')).toBe(first);
    expect(lineupEntryCardSet(lineup[0]!, m.cover.fri, 'other')).not.toBe(first);
    expect(lineupEntryCardSet(lineup[0]!, m.cover.sat ?? { ...m.cover.fri!, dayIndex: 1 }, 'f').dayIndex).toBe(1);
    expect(lineupEntryCardSet({ ...lineup[0]!, announcedAt: '2026-11-02' }, m.cover.fri, 'f')).not.toBe(first);
  });

  it('builds the same model from a known over flag as from the clock', () => {
    const f = festival(lineup);
    const AFTER = Date.UTC(2026, 10, 20);
    for (const now of [BEFORE, AFTER]) {
      const viaClock = announcedLineupModel(f, DAYS, [], 0, now);
      const viaFlag = buildAnnouncedLineupModel(f, DAYS, [], 0, lineupIsOver(f, DAYS, now));
      expect(viaFlag).toEqual(viaClock);
    }
    expect(lineupIsOver(f, DAYS, BEFORE)).toBe(false);
    expect(lineupIsOver(f, DAYS, AFTER)).toBe(true);
    expect(lineupIsOver(null, DAYS, AFTER)).toBe(false);
  });
});
