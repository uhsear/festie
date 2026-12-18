import type { Festival, FestivalDay, FestivalSet, LineupEntry, Stage } from '../types/domain';
import { festivalPhase } from './festivalTime';
import { formatTime } from './format';
import { coverLineup, entryDayIndex, lineupNameKey, type LineupCover } from './lineupCover';
import { byStartTime, formatDayChip } from './scheduleFormat';
import { dayHasTimedSets } from './scheduleFilters';
import { joinedArtistNames, searchMatcher } from './setSearch';
import { compareNames } from './collate';

// Everything the attendee lineup (web today, mobile from phase A5) decides: the badge on a row, the
// header counts, search, which rows show on which day, and how they group. Web and mobile render
// the result, so the two cannot drift. The cover rule itself lives in lineupCover.ts.

const DAY_MS = 86_400_000;
/** An act announced within this many days of now carries the "New" badge. */
const LINEUP_NEW_DAYS = 14;

export type LineupView = 'poster' | 'az' | 'interested';

/** Storage key for the Poster / A-Z choice, kept per device (localStorage on web, AsyncStorage on mobile). */
export const LINEUP_VIEW_KEY = 'festie.lineupView';

/** A missing or unknown stored value falls back to Poster, the default view. */
export function parseLineupView(raw: string | null | undefined): LineupView {
  return raw === 'az' || raw === 'interested' ? raw : 'poster';
}

/** A festival day with the sets that fall on it. */
type LineupDay = FestivalDay & { sets: FestivalSet[] };

/** The store keeps sets flat with a `dayIndex`; the cover rule wants them under their day. */
export function lineupDays(days: FestivalDay[], sets: FestivalSet[]): LineupDay[] {
  return days.map((day, index) => ({ ...day, sets: sets.filter((set) => set.dayIndex === index) }));
}

/** The poster name, or the artists joined with the festival's B2B separator. */
export function lineupEntryName(entry: LineupEntry, separator?: string): string {
  return entry.displayName || entry.artists.map((artist) => artist.name).join(` ${separator || 'b2b'} `);
}

type LineupBadgeKind = 'cancelled' | 'day-tba' | 'stage-time-tba' | 'not-on-timetable' | 'new';

interface LineupBadge {
  kind: LineupBadgeKind;
  text: string;
}

/**
 * The badges on one row. A scheduled act has no status badge: its row names its day, stage and time.
 * "New" means announced in the last 14 days and after the festival was published, so acts that were
 * loaded as a draft are not "New" at publish. A re-paste keeps `announcedAt`, so it adds no "New".
 * `announcedAt` is a festival-zone date and `publishedAt` an instant, so the comparison can be a day off.
 */
export function lineupEntryBadge(
  entry: LineupEntry,
  cover: LineupCover,
  days: readonly Pick<LineupDay, 'label' | 'date' | 'sets'>[],
  publishedAt: string | null | undefined,
  now: number,
): LineupBadge[] {
  if (cover.state === 'cancelled') return [{ kind: 'cancelled', text: 'Cancelled' }];
  const badges: LineupBadge[] = [];
  if (cover.state === 'announced') {
    const hasSets = (day: Pick<LineupDay, 'sets'>) => (day.sets ?? []).length > 0;
    const day = cover.dayIndex >= 0 ? days[cover.dayIndex] : undefined;
    if (day) {
      badges.push(
        hasSets(day)
          ? { kind: 'not-on-timetable', text: 'Not on the timetable yet' }
          : { kind: 'stage-time-tba', text: `${formatDayChip(day).label} · Stage and time TBA` },
      );
    } else {
      badges.push(
        days.length > 0 && days.every(hasSets)
          ? { kind: 'not-on-timetable', text: 'Not on the timetable yet' }
          : { kind: 'day-tba', text: 'Day TBA' },
      );
    }
  }
  const announced = Date.parse(`${entry.announcedAt}T00:00:00Z`);
  const published = publishedAt?.slice(0, 10);
  if (
    published &&
    Number.isFinite(announced) &&
    entry.announcedAt > published &&
    now - announced <= LINEUP_NEW_DAYS * DAY_MS
  ) {
    badges.push({ kind: 'new', text: 'New' });
  }
  return badges;
}

interface LineupSummary {
  /** Acts that are not cancelled. */
  total: number;
  /** Acts covered by at least one set, timed or not. */
  scheduled: number;
  cancelled: number;
  /** "118 acts announced · Set times TBA", "31 of 118 acts are on the timetable", or "No acts announced" when only cancelled acts are left. */
  header: string;
}

export function lineupSummary(lineup: readonly LineupEntry[], cover: Record<string, LineupCover>): LineupSummary {
  let scheduled = 0;
  let cancelled = 0;
  for (const entry of lineup) {
    const state = cover[entry.id]?.state;
    if (state === 'cancelled') cancelled += 1;
    else if (state === 'scheduled') scheduled += 1;
  }
  const total = lineup.length - cancelled;
  const acts = `${total} ${total === 1 ? 'act' : 'acts'}`;
  const header =
    total === 0
      ? 'No acts announced'
      : scheduled === 0
        ? `${acts} announced · Set times TBA`
        : `${scheduled} of ${acts} ${scheduled === 1 ? 'is' : 'are'} on the timetable`;
  return { total, scheduled, cancelled, header };
}

/** The admin editor's read-only line: cancelled entries are not announced acts. Null when there is nothing to say. */
export function announcedActsLine(lineup: readonly Pick<LineupEntry, 'status'>[] | undefined): string | null {
  const count = (lineup ?? []).filter((entry) => entry.status !== 'cancelled').length;
  if (count === 0) return null;
  return `${count} announced ${count === 1 ? 'act' : 'acts'}. Edit them on the web.`;
}

/** Case-, accent- and punctuation- and space-insensitive substring match on the poster name and on every artist name. */
export function lineupEntryMatchesSearch(entry: LineupEntry, query: string): boolean {
  const matches = searchMatcher(query);
  if (!matches) return true;
  if (entry.displayName && matches(entry.displayName)) return true;
  if (entry.artists.some((artist) => matches(artist.name))) return true;
  return matches(joinedArtistNames(entry.artists));
}

/** Announced acts that match a search, across every day, for the "Announced acts" group under set results. */
export function searchLineupEntries(
  lineup: readonly LineupEntry[],
  cover: Record<string, LineupCover>,
  query: string,
): LineupEntry[] {
  if (!query.trim()) return [];
  return lineup.filter((entry) => cover[entry.id]?.state === 'announced' && lineupEntryMatchesSearch(entry, query));
}

/** The sets that cover an entry, earliest first: by day, then start time, with untimed sets last. */
export function lineupCoveringSets(cover: LineupCover, sets: readonly FestivalSet[]): FestivalSet[] {
  const ids = new Set(cover.setIds);
  return sets
    .filter((set) => ids.has(set.id))
    .sort((a, b) => (a.dayIndex ?? 0) - (b.dayIndex ?? 0) || byStartTime(a, b));
}

/** "Fri · 10:00 PM · Main Stage", or "Fri · Main Stage · Time TBA" when the set has no start time. */
export function lineupSetWhen(set: FestivalSet, days: readonly FestivalDay[], stages: readonly Stage[]): string {
  const day = typeof set.dayIndex === 'number' ? days[set.dayIndex] : undefined;
  const stage = stages.find((s) => s.id === set.stageId)?.name;
  const time = formatTime(set.startTime);
  return [day ? formatDayChip(day).label : null, ...(time ? [time, stage] : [stage, 'Time TBA'])]
    .filter(Boolean)
    .join(' · ');
}

interface LineupSelection {
  /** Entries to list, billing order, entries for the selected day first. */
  active: LineupEntry[];
  /** Cancelled entries, listed at the end. */
  cancelled: LineupEntry[];
}

/**
 * Which entries show for the selected day. An entry whose date resolves to the day shows, then the
 * "Day TBA" entries on every day tab. By default only entries without a set show; `fullLineup` adds
 * the scheduled ones, which belong to the day of their earliest set.
 */
export function selectLineupEntries(
  lineup: readonly LineupEntry[],
  cover: Record<string, LineupCover>,
  sets: readonly FestivalSet[],
  options: { dayIndex: number; fullLineup: boolean },
): LineupSelection {
  const own: LineupEntry[] = [];
  const undated: LineupEntry[] = [];
  const cancelled: LineupEntry[] = [];
  for (const entry of lineup) {
    const c = cover[entry.id];
    if (!c) continue;
    if (c.state === 'scheduled' && !options.fullLineup) continue;
    const dayIndex = c.state === 'scheduled' ? (lineupCoveringSets(c, sets)[0]?.dayIndex ?? -1) : c.dayIndex;
    if (dayIndex !== options.dayIndex && dayIndex !== -1) continue;
    (c.state === 'cancelled' ? cancelled : dayIndex === -1 ? undated : own).push(entry);
  }
  return { active: [...own, ...undated], cancelled };
}

/** Poster view: entries grouped by tier, 1 first and no tier last. Billing order holds inside a tier. */
export function groupLineupByTier(entries: readonly LineupEntry[]): { tier: number | null; entries: LineupEntry[] }[] {
  const groups = new Map<number | null, LineupEntry[]>();
  for (const entry of entries) groups.set(entry.tier, [...(groups.get(entry.tier) ?? []), entry]);
  return [...groups.entries()]
    .map(([tier, list]) => ({ tier, entries: list }))
    .sort((a, b) => (a.tier ?? Infinity) - (b.tier ?? Infinity));
}

/** A-Z view: entries by name key under letter headings, "#" for names that start with a digit or symbol. */
export function groupLineupAlphabetically(
  entries: readonly LineupEntry[],
  separator?: string,
): { letter: string; entries: LineupEntry[] }[] {
  const keyed = entries
    .map((entry) => ({ entry, key: lineupNameKey(lineupEntryName(entry, separator)) }))
    .sort((a, b) => compareNames(a.key, b.key));
  const groups: { letter: string; entries: LineupEntry[] }[] = [];
  for (const { entry, key } of keyed) {
    const first = key.charAt(0);
    const letter = /\p{L}/u.test(first) ? first.toLocaleUpperCase() : '#';
    const last = groups[groups.length - 1];
    if (last?.letter === letter) last.entries.push(entry);
    else groups.push({ letter, entries: [entry] });
  }
  return groups;
}

export interface AnnouncedLineupModel {
  /** False when there is nothing to show: no entries, or the festival is over. */
  visible: boolean;
  /** The festival has announced acts but no sets at all. */
  noSets: boolean;
  /** How many sets the selected day has before any filter. Zero means the day is empty, not filtered. */
  daySetCount: number;
  lineup: LineupEntry[];
  days: LineupDay[];
  cover: Record<string, LineupCover>;
  summary: LineupSummary;
  /** The default view for the selected day: acts with no set, no scheduled ones. */
  selection: LineupSelection;
}

const NO_LINEUP: LineupEntry[] = [];

/** An unscheduled festival is over once its last day has passed. This is the only way the clock enters the model. */
export function lineupIsOver(festival: Festival | null | undefined, storeDays: FestivalDay[] | null | undefined, now: number): boolean {
  return festival ? festivalPhase(festival, storeDays, new Date(now)) === 'post' : false;
}

/**
 * The model for a known `over`. A hook that ticks every minute computes `over` itself, so the model
 * (and every card built from it) is rebuilt when the festival ends and not on each tick.
 */
export function buildAnnouncedLineupModel(
  festival: Festival | null | undefined,
  storeDays: FestivalDay[] | null | undefined,
  sets: FestivalSet[] | null | undefined,
  selectedDay: number,
  over: boolean,
): AnnouncedLineupModel {
  const lineup = festival?.lineup ?? NO_LINEUP;
  const allSets = sets ?? [];
  const days = lineupDays(storeDays ?? [], allSets);
  const cover = coverLineup(lineup, days, festival?.b2bSeparator || 'b2b');
  return {
    visible: lineup.length > 0 && !over,
    noSets: allSets.length === 0,
    daySetCount: allSets.filter((set) => set.dayIndex === selectedDay).length,
    lineup,
    days,
    cover,
    summary: lineupSummary(lineup, cover),
    selection: selectLineupEntries(lineup, cover, allSets, { dayIndex: selectedDay, fullLineup: false }),
  };
}

/**
 * Everything the attendee lineup block needs for the selected day. An unscheduled festival is over
 * once its last day has passed; its acts that never got a set then drop out (`visible` is false).
 */
export function announcedLineupModel(
  festival: Festival | null | undefined,
  storeDays: FestivalDay[] | null | undefined,
  sets: FestivalSet[] | null | undefined,
  selectedDay: number,
  now: number,
): AnnouncedLineupModel {
  return buildAnnouncedLineupModel(festival, storeDays, sets, selectedDay, lineupIsOver(festival, storeDays, now));
}

/**
 * Whether the lineup block takes the place of the "no sets" empty state. Only a day that has no sets
 * at all qualifies: when a filter (My picks, stage, genre, view-as, search) emptied the day, the
 * empty state must stay, because it names the filter and offers the button that undoes it.
 */
export function lineupReplacesEmptyState(model: AnnouncedLineupModel, searchQuery: string): boolean {
  return (
    model.visible &&
    searchQuery.trim() === '' &&
    model.daySetCount === 0 &&
    (model.noSets || model.selection.active.length > 0)
  );
}

/** Whether the grid says "Set times aren't out yet" for a day: no set on it has a time and the festival is not over. */
export function dayTimesNotOut(
  festival: Festival | null | undefined,
  days: readonly FestivalDay[] | null | undefined,
  daySets: readonly FestivalSet[],
  now: number = Date.now(),
): boolean {
  return !dayHasTimedSets(daySets) && festivalPhase(festival, days, new Date(now)) !== 'post';
}

/**
 * What the follow banner says for the festival on screen. Null when a set has a time, the festival
 * is a draft, or the festival is over: there is nothing left to wait for. 'days' when no act has a day yet, so the banner
 * names days as well as set times. 'times' otherwise.
 */
export function setTimesBannerKind(
  festival: Festival | null | undefined,
  days: readonly FestivalDay[] | null | undefined,
  sets: readonly FestivalSet[] | null | undefined,
  now: number = Date.now(),
): 'days' | 'times' | null {
  if (!festival || festival.publishedAt === null) return null;
  if (festivalPhase(festival, days, new Date(now)) === 'post') return null;
  const allSets = sets ?? [];
  if (allSets.some((set) => !!set.startTime)) return null;
  if (allSets.length > 0) return 'times';
  const lineupHasDay = (festival.lineup ?? []).some(
    (entry) => entry.status !== 'cancelled' && entryDayIndex(entry, [...(days ?? [])]) >= 0,
  );
  return lineupHasDay ? 'times' : 'days';
}

/** The prefix on a placeholder set's id, so it can never collide with a real set id. */
const LINEUP_CARD_ID_PREFIX = 'lineup:';

const CARD_SET_CACHE = new WeakMap<LineupEntry, { key: string; set: FestivalSet }>();

/**
 * A set-shaped placeholder for an act that has no set yet, so it renders in the same set card as a
 * timed set: no stage and no time, which the card shows as "Stage TBA" and "Time TBA". It is never sent
 * to the server: the card picks it through the act's interest mark, which becomes a real pick when a
 * set covers the act.
 */
export function lineupEntryCardSet(entry: LineupEntry, cover: LineupCover | undefined, festivalId: string): FestivalSet {
  const dayIndex = cover && cover.state !== 'scheduled' && cover.dayIndex >= 0 ? cover.dayIndex : undefined;
  // A card's memo compares `set` by identity. The model is rebuilt on every sets change, so reuse the
  // placeholder while its entry, day, festival and announce date are the same.
  const key = `${festivalId}|${dayIndex ?? ''}|${entry.announcedAt}`;
  const cached = CARD_SET_CACHE.get(entry);
  if (cached?.key === key && cached.set.artists === entry.artists && cached.set.displayName === (entry.displayName ?? undefined)) {
    return cached.set;
  }
  const set: FestivalSet = {
    id: `${LINEUP_CARD_ID_PREFIX}${entry.id}`,
    festivalId,
    stageId: '',
    startTime: '',
    endTime: '',
    dayIndex,
    artists: entry.artists,
    displayName: entry.displayName ?? undefined,
    createdAt: entry.announcedAt,
    updatedAt: entry.announcedAt,
  };
  CARD_SET_CACHE.set(entry, { key, set });
  return set;
}

/**
 * The acts with no set that show as cards under the selected day's sets: the day's acts and the
 * "Day TBA" acts, or every matching act during a search. A stage, genre or "View as" filter hides them
 * (they have no stage or genre, and a crew mate's marks are private). "My picks" keeps the marked ones,
 * under the same rule as sets: it applies only once the viewer has a pick or a mark.
 */
export function unscheduledCardEntries(
  model: AnnouncedLineupModel,
  o: {
    query: string;
    narrowed: boolean;
    onlyMine: boolean;
    hasPicks: boolean;
    marks: Record<string, unknown> | null | undefined;
  },
): LineupEntry[] {
  if (!model.visible || o.narrowed) return [];
  const entries = o.query.trim() ? searchLineupEntries(model.lineup, model.cover, o.query) : model.selection.active;
  return o.onlyMine && o.hasPicks ? entries.filter((entry) => !!o.marks?.[entry.id]) : entries;
}
