import type { FestivalSet, Stage, Priority, Profile } from '../types/domain';
import type { FestivalPhase } from './festivalTime';
import { COPY } from '../constants/copy';
import { foldLetters, setSearchMatcher } from './setSearch';
import { byStartTime, formatSetTimeRange } from './scheduleFormat';
import { artistDisplayName } from './format';
import { setGenres } from './discover';
import { compareNames } from './collate';

export type ScheduleView = 'cards' | 'timeline' | 'grid';

/** One view order and one set of names for web and mobile. */
export const SCHEDULE_VIEWS: readonly { key: ScheduleView; label: string }[] = [
  { key: 'cards', label: 'Cards' },
  { key: 'timeline', label: 'Timeline' },
  { key: 'grid', label: 'Grid' },
];

export function isScheduleView(v: unknown): v is ScheduleView {
  return v === 'cards' || v === 'timeline' || v === 'grid';
}

/** Timeline only while the festival is live and has timed sets; Cards otherwise. */
export function defaultScheduleView(o: { hasTimedSets: boolean; phase: FestivalPhase | null }): 'cards' | 'timeline' {
  return o.hasTimedSets && o.phase === 'live' ? 'timeline' : 'cards';
}

export type ScheduleGroupBy = 'time' | 'stage' | 'az';

/** Cards "Group by" options, in display order. Time is the default. */
export const SCHEDULE_GROUP_BYS: readonly { key: ScheduleGroupBy; label: string }[] = [
  { key: 'time', label: 'Time' },
  { key: 'stage', label: 'Stage' },
  { key: 'az', label: 'A-Z' },
];

function isScheduleGroupBy(v: unknown): v is ScheduleGroupBy {
  return v === 'time' || v === 'stage' || v === 'az';
}

interface ScheduleSetGroup {
  key: string;
  label: string;
  sets: FestivalSet[];
}

/** The name a set files under in A-Z: a B2B set goes under its first artist. */
function azName(set: FestivalSet, b2bSeparator?: string): string {
  return (set.artists && set.artists.length > 1 ? set.artists[0]!.name : artistDisplayName(set, b2bSeparator)).trim();
}

/** First letter (accents folded) of an azName, or "#" for a digit or symbol. */
function azGroupKey(name: string): string {
  const ch = foldLetters(name).charAt(0).toLocaleUpperCase();
  return /\p{L}/u.test(ch) ? ch : '#';
}

const byName = (b2bSeparator?: string) => (a: FestivalSet, b: FestivalSet) =>
  compareNames(azName(a, b2bSeparator), azName(b, b2bSeparator));

function groupRuns(
  sorted: FestivalSet[],
  keyOf: (s: FestivalSet) => string,
  labelOf: (key: string) => string,
): ScheduleSetGroup[] {
  const groups: ScheduleSetGroup[] = [];
  for (const set of sorted) {
    const key = keyOf(set);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.sets.push(set);
    else groups.push({ key, label: labelOf(key), sets: [set] });
  }
  return groups;
}

/** '4-5 PM' (en dash): a bucket of start hours, so it never reads as the time of a 4:30 set. */
export function hourBucketLabel(hour: number): string {
  const end = (hour + 1) % 24;
  const h12 = (h: number) => h % 12 || 12;
  const ap = (h: number) => (h < 12 ? 'AM' : 'PM');
  return ap(hour) === ap(end)
    ? `${h12(hour)}–${h12(end)} ${ap(hour)}`
    : `${h12(hour)} ${ap(hour)}–${h12(end)} ${ap(end)}`;
}

/**
 * Cards sections. Time: by start hour in festival-day order, so after-midnight
 * sets stay at the end of their festival day (T1); TBA sets last. Stage: festival
 * stage order. A-Z: first letter of the first artist, "#" last.
 */
export function groupScheduleSets(
  sets: readonly FestivalSet[],
  groupBy: ScheduleGroupBy,
  stages: readonly Stage[],
  b2bSeparator?: string,
): ScheduleSetGroup[] {
  const name = byName(b2bSeparator);
  if (groupBy === 'stage') {
    const order = new Map(stages.map((st, i) => [st.id, i]));
    const rank = (s: FestivalSet) => order.get(s.stageId) ?? stages.length;
    const sorted = [...sets].sort((a, b) => rank(a) - rank(b) || byStartTime(a, b) || name(a, b));
    return groupRuns(
      sorted,
      (s) => (order.has(s.stageId) ? s.stageId : ''),
      (key) => stages.find((st) => st.id === key)?.name ?? 'Other stages',
    );
  }
  if (groupBy === 'az') {
    const filed = new Map(
      sets.map((s) => {
        const filedName = azName(s, b2bSeparator);
        return [s, { name: filedName, key: azGroupKey(filedName) }] as const;
      }),
    );
    const sorted = [...sets].sort((a, b) => {
      const { name: na, key: ka } = filed.get(a)!;
      const { name: nb, key: kb } = filed.get(b)!;
      if (ka !== kb) return ka === '#' ? 1 : kb === '#' ? -1 : ka.localeCompare(kb);
      return compareNames(na, nb);
    });
    return groupRuns(sorted, (s) => filed.get(s)!.key, (key) => key);
  }
  const sorted = [...sets].sort((a, b) => byStartTime(a, b) || name(a, b));
  return groupRuns(
    sorted,
    (s) => (s.startTime ? s.startTime.slice(0, 2) : 'tba'),
    (key) => (key === 'tba' ? 'TBA' : hourBucketLabel(Number(key))),
  );
}

type Picks = Record<string, Priority | null | undefined> | null | undefined;

export function hasAnyPick(picks: Picks): boolean {
  return !!picks && Object.values(picks).some(Boolean);
}

type Marks = Record<string, { state: string }> | null | undefined;

/**
 * Picks plus open interest marks (the picks on acts with no set yet). A converted mark already
 * counts as its picks. Every "has the viewer picked anything" check reads this, so "My picks" works
 * on a festival whose acts have no sets.
 */
export function pickOrMarkCount(picks: Picks, marks: Marks): number {
  const pickCount = picks ? Object.values(picks).filter(Boolean).length : 0;
  const markCount = marks ? Object.values(marks).filter((mark) => mark.state === 'open').length : 0;
  return pickCount + markCount;
}

export function hasAnyPickOrMark(picks: Picks, marks: Marks): boolean {
  return pickOrMarkCount(picks, marks) > 0;
}

export function isStageFilterActive(activeStages: readonly string[], stageCount: number): boolean {
  return activeStages.length > 0 && activeStages.length < stageCount;
}

/**
 * Tap-to-show-only stage chips. An empty selection means "all stages". The
 * result keeps festival stage order and never hides everything: an empty or
 * all-stages result collapses to [].
 */
export function toggleStageFilter(
  activeStages: readonly string[],
  allStageIds: readonly string[],
  id: string,
): string[] {
  if (activeStages.length === 0) return [id];
  const next = new Set(activeStages);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  const ordered = allStageIds.filter((s) => next.has(s));
  if (ordered.length === 0 || ordered.length >= allStageIds.length) return [];
  return ordered;
}

/** Adds or removes one genre from the active genre filter. */
export function toggleGenreFilter(active: readonly string[], genre: string): string[] {
  const key = genre.toLocaleLowerCase();
  return active.some((g) => g.toLocaleLowerCase() === key)
    ? active.filter((g) => g.toLocaleLowerCase() !== key)
    : [...active, genre];
}

/** The viewed crew member, or null when the id is gone or the person is not in the active crew. */
export function viewAsTarget(
  profiles: ReadonlyArray<Pick<Profile, 'id' | 'userId' | 'name' | 'picks'>>,
  profileId: string | null,
  crewUserIds: ReadonlySet<string>,
): { profileId: string; name: string; picks: Record<string, Priority> } | null {
  if (!profileId) return null;
  const profile = profiles.find((p) => p.id === profileId);
  if (!profile || !crewUserIds.has(profile.userId)) return null;
  return { profileId: profile.id, name: profile.name?.trim() || 'Crew member', picks: profile.picks ?? {} };
}

/** The button's visible text where the row already shows the name; the spoken label is `viewAsButtonLabel`. */
export const VIEW_AS_LABEL = 'See picks';

export const viewAsButtonLabel = (name: string): string => `${VIEW_AS_LABEL} by ${name}`;
export const viewAsPicksLabel = (name: string): string => `${name}'s picks`;

/**
 * Stage, genre, then "My picks" (only when a pick or mark exists), then search. Does not filter by day.
 * `viewAsPicks` always filters, even when empty, and replaces "My picks".
 */
export function filterScheduleSets(
  sets: readonly FestivalSet[],
  o: {
    activeStages: readonly string[];
    stages: readonly Stage[];
    onlyMine: boolean;
    picks: Picks;
    /** The viewer's interest marks: with only marks, "My picks" still applies and keeps no set. */
    marks?: Marks;
    query: string;
    /** Empty or missing means off. */
    genres?: readonly string[];
    /** A crew mate's picks ("View as"). Undefined means off. */
    viewAsPicks?: Picks;
  },
): FestivalSet[] {
  const wantedGenres = new Set((o.genres ?? []).map((g) => g.toLocaleLowerCase()));
  const stageOn = isStageFilterActive(o.activeStages, o.stages.length);
  const viewAsOn = o.viewAsPicks !== undefined;
  const mineOn = !viewAsOn && o.onlyMine && hasAnyPickOrMark(o.picks, o.marks);
  const matchesSearch = setSearchMatcher(o.query, o.stages);
  return sets.filter((set) => {
    if (stageOn && !o.activeStages.includes(set.stageId)) return false;
    if (wantedGenres.size > 0 && !setGenres(set).some((g) => wantedGenres.has(g.toLocaleLowerCase()))) return false;
    if (viewAsOn && !o.viewAsPicks?.[set.id]) return false;
    if (mineOn && !o.picks?.[set.id]) return false;
    return matchesSearch(set);
  });
}

/**
 * Splits a day's sets into the ones a grid or timeline can draw and the TBA list, which groupUntimedByStage sorts.
 * A timed set whose stage is not in the festival's stage list has no column, so it goes to the TBA
 * list (grouped under "Stage not set") instead of vanishing and widening the time range.
 * With no stages at all nothing is orphaned: the grid screens show their "No stages yet" state.
 */
export function splitDaySets(
  sets: readonly FestivalSet[],
  stages: readonly Stage[],
): { timedSets: FestivalSet[]; timelessSets: FestivalSet[] } {
  const known = new Set(stages.map((st) => st.id));
  const timedSets: FestivalSet[] = [];
  const timelessSets: FestivalSet[] = [];
  for (const set of sets) {
    const drawable = !!set.startTime && !!set.endTime && (known.size === 0 || known.has(set.stageId));
    (drawable ? timedSets : timelessSets).push(set);
  }
  return { timedSets, timelessSets };
}

/** "7–8 PM" for a set with both times, else null. A timed set on an unknown stage sits in the TBA list but still has a time to show. */
export function setTimeRangeLabel(set: Pick<FestivalSet, 'startTime' | 'endTime'>): string | null {
  return set.startTime && set.endTime ? formatSetTimeRange(set) : null;
}

/** The heading over a TBA list. It claims that times are missing only for what is missing: a set with a start alone shows that start. */
export function tbaListTitle(sets: readonly Pick<FestivalSet, 'startTime' | 'endTime'>[]): string {
  if (sets.every((s) => setTimeRangeLabel(s))) return COPY.grid.tbaOrphanTitle;
  if (sets.every((s) => s.startTime)) return COPY.grid.tbaNoEndTitle;
  return sets.some((s) => s.startTime) ? COPY.grid.tbaSomeTimesTitle : COPY.grid.tbaSectionTitle;
}

/** A filter that undoScheduleFilter can clear on its own. */
export type ScheduleFilterReason = 'viewAs' | 'picks' | 'stages' | 'genres';
type ScheduleEmptyReason = 'search' | ScheduleFilterReason | 'day';

export function scheduleEmptyReason(o: {
  query: string;
  onlyMine: boolean;
  hasAnyPick: boolean;
  stageFilterActive: boolean;
  genreFilterActive: boolean;
  viewAsName?: string;
}): ScheduleEmptyReason {
  if (o.query.trim() !== '') return 'search';
  if (o.viewAsName !== undefined) return 'viewAs';
  if (o.onlyMine && o.hasAnyPick) return 'picks';
  if (o.stageFilterActive) return 'stages';
  if (o.genreFilterActive) return 'genres';
  return 'day';
}

export function scheduleEmptyCopy(
  reason: Exclude<ScheduleEmptyReason, 'search'>,
  dayLabel: string,
  name?: string,
): { title: string; message: string; actionLabel?: string } {
  switch (reason) {
    case 'viewAs':
      return {
        title: `${name ?? 'Crew member'} has no picks on ${dayLabel}`,
        message: "Show everyone's sets, or pick another day.",
        actionLabel: 'Show everyone',
      };
    case 'picks':
      return {
        title: 'No picks for this day yet',
        message: 'Tap a priority on any set to add it here, or browse the full lineup.',
        actionLabel: 'Show all sets',
      };
    case 'stages':
      return {
        title: `Nothing on these stages on ${dayLabel}`,
        message: 'Your stage filter hides every set on this day.',
        actionLabel: 'All stages',
      };
    case 'genres':
      return {
        title: `Nothing in these genres on ${dayLabel}`,
        message: 'Your genre filter hides every set on this day.',
        actionLabel: 'All genres',
      };
    default:
      return {
        title: 'No sets for this day',
        message: 'Pick another day from the day selector to browse the schedule.',
      };
  }
}

/**
 * Search empty-state copy for both apps. A selected-day match that the stage or
 * My picks filter hides blames the filter, never the search.
 */
export function searchEmptyCopy(
  query: string,
  dayLabel: string,
  hasOtherDayMatches: boolean,
  hiddenByFilters = false,
): { title: string; message: string; actionLabel: 'Clear filters' | 'Clear search' } {
  const q = query.trim();
  if (hiddenByFilters) {
    return {
      title: `“${q}” is hidden by your filters`,
      message: 'Your filters hide it. Clear them to see it.',
      actionLabel: 'Clear filters',
    };
  }
  if (hasOtherDayMatches) return { title: `No “${q}” on ${dayLabel}`, message: 'Found on other days:', actionLabel: 'Clear search' };
  return {
    title: `No artist called “${q}” in this lineup`,
    message: 'Check the spelling, or clear the search to see everyone.',
    actionLabel: 'Clear search',
  };
}

/** True when a set on this day matches the search but the stage or My picks filter hides it. */
export function searchHiddenByFilters(
  daySets: readonly FestivalSet[],
  query: string,
  stages: readonly Stage[],
): boolean {
  return query.trim() !== '' && daySets.some(setSearchMatcher(query, stages));
}

/** True when the festival has sets but none has a start time yet (a days-only festival): nothing can be timed or downloaded. */
export function setTimesPending(sets: readonly FestivalSet[] | null | undefined): boolean {
  return !!sets && sets.length > 0 && sets.every((s) => !s.startTime);
}

/** True when any set in the list (a day's or the whole festival's) has a start and end time, whatever the filters hide. */
export function dayHasTimedSets(daySets: readonly FestivalSet[]): boolean {
  return daySets.some((s) => !!s.startTime && !!s.endTime);
}

export function scheduleResultsSummary(o: {
  count: number;
  onlyMine: boolean;
  activeStageCount: number;
  activeGenreCount?: number;
  tbaCount?: number;
  viewAsName?: string;
}): string {
  let text = `${o.count} ${o.count === 1 ? 'set' : 'sets'}`;
  if (o.viewAsName !== undefined) text += ` · ${viewAsPicksLabel(o.viewAsName)}`;
  else if (o.onlyMine) text += ' · my picks';
  if (o.activeStageCount > 0) text += ` · ${o.activeStageCount} ${o.activeStageCount === 1 ? 'stage' : 'stages'}`;
  if (o.activeGenreCount) text += ` · ${o.activeGenreCount} ${o.activeGenreCount === 1 ? 'genre' : 'genres'}`;
  if (o.tbaCount && o.tbaCount > 0) text += ` · ${o.tbaCount} TBA`;
  return text;
}

/** Day indexes not hidden, plus the selected day so the open day never vanishes. */
export function visibleDayIndexes(dayCount: number, hiddenDays: readonly number[], selectedDay: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < dayCount; i++) {
    if (!hiddenDays.includes(i) || i === selectedDay) out.push(i);
  }
  return out;
}

/** Adds or removes `index`. Refuses (returns the input) when every day would be hidden. */
export function toggleHiddenDay(hiddenDays: readonly number[], dayCount: number, index: number): number[] {
  const next = new Set(hiddenDays);
  if (next.has(index)) next.delete(index);
  else next.add(index);
  const sorted = [...next].sort((a, b) => a - b);
  const hiddenInRange = sorted.filter((d) => d >= 0 && d < dayCount).length;
  if (dayCount > 0 && hiddenInRange >= dayCount) return hiddenDays as number[];
  return sorted;
}

export interface ScheduleFilterPrefs {
  view: ScheduleView | null;
  activeStages: string[];
  onlyMine: boolean;
  searchQuery: string;
  hiddenDays: number[];
  dismissedPhase: FestivalPhase | null;
  /** Cards "Group by"; null = Time. */
  groupBy: ScheduleGroupBy | null;
}

export const EMPTY_SCHEDULE_PREFS: ScheduleFilterPrefs = {
  view: null,
  activeStages: [],
  onlyMine: false,
  searchQuery: '',
  hiddenDays: [],
  dismissedPhase: null,
  groupBy: null,
};

const SEARCH_QUERY_MAX = 100;

/** Never throws. Clamps stored prefs to the festival's current stages and days. */
export function sanitizeSchedulePrefs(
  raw: unknown,
  scope: { stageIds: readonly string[]; dayCount: number },
): ScheduleFilterPrefs {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...EMPTY_SCHEDULE_PREFS };
  const r = raw as Record<string, unknown>;

  const wanted = new Set(Array.isArray(r.activeStages) ? r.activeStages : []);
  const stages = scope.stageIds.filter((id) => wanted.has(id));
  const activeStages = stages.length >= scope.stageIds.length ? [] : stages;

  const days = Array.isArray(r.hiddenDays)
    ? [...new Set(r.hiddenDays.filter((d): d is number => Number.isInteger(d) && d >= 0 && d < scope.dayCount))]
    : [];
  const hiddenDays = days.length >= scope.dayCount ? [] : days.sort((a, b) => a - b);

  const phase = r.dismissedPhase;
  return {
    view: isScheduleView(r.view) ? r.view : null,
    activeStages,
    onlyMine: r.onlyMine === true,
    searchQuery: typeof r.searchQuery === 'string' ? r.searchQuery.slice(0, SEARCH_QUERY_MAX) : '',
    hiddenDays,
    dismissedPhase: phase === 'pre' || phase === 'live' || phase === 'post' ? phase : null,
    groupBy: isScheduleGroupBy(r.groupBy) ? r.groupBy : null,
  };
}
