import type { Festival, FestivalDay, FestivalSet, Priority } from '../types/domain';
import type { LifetimeResponse, WrapCaughtSet, WrapCard, WrapFestival, WrapPlannedSet, WrapRatedSet, WrapResponse } from '../types/wrap';
import { RATING_LABEL } from '../constants/config';
import { ConflictDetected, detectConflicts } from './conflicts';
import { formatFestivalDateRange, formatTime, pluralize, timeToMinutes } from './format';
import { festivalStatus, isFestivalOver, resolveFestivalTimeZone } from './festivalTime';
import { dayShortLabel } from './crewDays';
import { checkedDayLabel } from './scheduleFormat';
import { festivalStartMinutes, getSetTimeBounds } from './setStatus';

const UNKNOWN_ARTIST = 'Unknown artist';
const MAX_ROWS = 5;

type Row = NonNullable<WrapCard['rows']>[number];

export const artistOf = (s: { artist: string | null }) => s.artist || UNKNOWN_ARTIST;

const startMin = (s: { startTime: string | null }, unknown = Infinity) => (s.startTime ? festivalStartMinutes(s.startTime) : unknown);

/** Wrap ratings: best first, ties by start in the festival day (no time first), so web and mobile list the same order. */
export function sortRatingsForWrap(ratings: readonly WrapRatedSet[]): WrapRatedSet[] {
  return ratings.slice().sort((a, b) => b.rating - a.rating || startMin(a, -1) - startMin(b, -1));
}

const byDayThenStart = (a: WrapPlannedSet, b: WrapPlannedSet) =>
  (a.dayIndex ?? Infinity) - (b.dayIndex ?? Infinity) || startMin(a) - startMin(b);
const anyCaughtMark = (planned: WrapPlannedSet[]) => planned.some((s) => s.caught !== null);

/** True once the festival is over, using the shared end rule (not a second one). */
export function isWrapUnlocked(festival: WrapFestival, now: Date = new Date()): boolean {
  return isFestivalOver(
    { id: festival.id, name: festival.name, timeZone: festival.timeZone } as Festival,
    festival.days,
    now,
  );
}

/** True before the first festival day begins, so there is nothing to rate or mark yet. */
export function isWrapUpcoming(festival: WrapFestival, now: Date = new Date()): boolean {
  return (
    festivalStatus({ id: festival.id, name: festival.name, timeZone: festival.timeZone } as Festival, festival.days, now) ===
    'upcoming'
  );
}

/** Picked sets that have ended and are not rated yet: yesterday first, then by start time. */
export function selectSetsToRate(
  planned: WrapPlannedSet[],
  festival: WrapFestival,
  nowMs: number = Date.now(),
): WrapPlannedSet[] {
  const days = festival.days as unknown as FestivalDay[];
  const zone = resolveFestivalTimeZone(festival);
  return planned
    .flatMap((set) => {
      if (set.rating !== null || !set.startTime || set.dayIndex === null) return [];
      const bounds = getSetTimeBounds(
        { startTime: set.startTime, endTime: set.endTime ?? '', dayIndex: set.dayIndex },
        days,
        zone,
      );
      return bounds && bounds.endMs <= nowMs ? [{ set, startMs: bounds.startMs }] : [];
    })
    .sort((a, b) => b.set.dayIndex! - a.set.dayIndex! || a.startMs - b.startMs)
    .map((x) => x.set);
}

export function summarizePlan(
  planned: WrapPlannedSet[],
  extra: WrapCaughtSet[] = [],
): {
  planned: number;
  mustSees: number;
  stages: number;
  days: number;
  seenDays: number;
  hours: number;
  clashes: ConflictDetected[];
} {
  // Once the user marked any set, hours, stages and seenDays count only the sets they saw (as the server's stats do).
  // Added sets (caught, not picked) count as seen. `days` always counts every pick, for the plan card.
  const seen: Array<WrapPlannedSet | WrapCaughtSet> =
    anyCaughtMark(planned) || extra.length > 0
      ? [...planned.filter((s) => s.caught === true), ...extra.filter((s) => s.caught === true)]
      : planned;
  let minutes = 0;
  for (const s of seen) {
    if (s.startTime && s.endTime) {
      minutes += (timeToMinutes(s.endTime) - timeToMinutes(s.startTime) + 1440) % 1440;
    }
  }
  const priorities = new Map<string, Priority>(planned.map((s) => [s.setId, s.priority]));
  const asSets = planned.map(
    (s) =>
      ({
        id: s.setId,
        artist: s.artist ?? undefined,
        startTime: s.startTime,
        endTime: s.endTime,
        dayIndex: s.dayIndex ?? undefined,
      }) as unknown as FestivalSet,
  );
  return {
    planned: planned.length,
    mustSees: planned.filter((s) => s.priority === 'must').length,
    stages: new Set(seen.map((s) => s.stageId).filter(Boolean)).size,
    days: new Set(planned.map((s) => s.dayIndex).filter((d) => d != null)).size,
    seenDays: distinctCount(seen.map((s) => s.dayIndex)),
    hours: minutes / 60,
    clashes: detectConflicts(asSets, (id) => priorities.get(id)),
  };
}

/** Tab labels for the personal and crew wrap views, one pair for web and mobile. */
export const WRAP_TAB_LABELS = { me: 'Mine', crew: 'Crew' } as const;

/** One decimal, dropped for a whole number, so the headline and the poster number agree. */
function hoursValue(hours: number): string {
  return Number.isInteger(hours) ? String(hours) : hours.toFixed(1);
}

/** "1 hour of music", "4.5 hours of music": whole numbers drop the decimal and 1 is singular. */
function hoursLabel(hours: number): string {
  return `${hoursValue(hours)} ${hours === 1 ? 'hour' : 'hours'} of music`;
}

/** The facts of one festival in the lifetime history: "3 sets rated". The row opens the wrap, which holds the rest. */
export function historyFacts(row: LifetimeResponse['byFestival'][number]): string[] {
  return [`${pluralize(row.totalRated, 'set')} rated`];
}

/** The "@name" that opens the byline, or null when the person hides it. */
export function wrapHandle(username: string | null | undefined, showHandle: boolean): string | null {
  return showHandle && username ? `@${username}` : null;
}

export function wrapByline(festival: WrapFestival, username: string | null, showHandle: boolean): string | null {
  const handle = wrapHandle(username, showHandle);
  const dates = formatFestivalDateRange(festival.days[0]?.date, festival.days[festival.days.length - 1]?.date);
  const parts = [handle, dates].filter((p): p is string => !!p);
  return parts.length ? parts.join(' · ') : null;
}

const timeOf = (s: { startTime: string | null }) => (s.startTime ? { time: formatTime(s.startTime) } : {});

/** "Sat · Main": the day comes first because the poster cuts this line at the end. A one-day festival needs no day. */
function placeOf(s: WrapRatedSet | WrapPlannedSet, days: WrapFestival['days']): string | null {
  const day = days.length > 1 && s.dayIndex !== null ? days[s.dayIndex] : undefined;
  const dayLabel = day && dayShortLabel({ date: day.date, label: checkedDayLabel(day) }, s.dayIndex!);
  return [dayLabel, s.stageName].filter(Boolean).join(' · ') || null;
}

function ratedRow(s: WrapRatedSet, days: WrapFestival['days']): Row {
  return { primary: artistOf(s), secondary: placeOf(s, days), rating: s.rating, ...timeOf(s) };
}

function plannedRow(s: WrapPlannedSet, days: WrapFestival['days']): Row {
  return { primary: artistOf(s), secondary: placeOf(s, days), ...timeOf(s) };
}

function hardestClash(clashes: ConflictDetected[]): ConflictDetected {
  return clashes.find((c) => c.hard) ?? clashes.reduce((best, c) => (c.overlapMinutes > best.overlapMinutes ? c : best));
}

function distinctCount(values: Array<string | number | null>): number {
  return new Set(values.filter((v) => v != null)).size;
}

/** The line above the big number on the share picture. `kicker` stays the card's name on screen and in the share text. */
export function wrapPosterKicker(kind: WrapCard['kind']): string {
  if (kind === 'top') return 'My top sets';
  return kind === 'crew' ? 'My crew' : 'My festival';
}

const COLOR = /^#[0-9a-fA-F]{3,8}$/;

/** `stageList` supplies the rail colour of each row; a row whose stage is unknown gets none and the poster draws the neutral rail. */
export function buildWrapCards(wrap: WrapResponse, stageList: ReadonlyArray<{ id: string; color?: string | null }> = []): WrapCard[] {
  const { planned, topSets, allRatings, stats, crew } = wrap;
  const { days } = wrap.festival;
  const colorByStage = new Map(stageList.map((st) => [st.id, st.color]));
  const withStage = (s: { stageId: string | null }, row: Row): Row => {
    const color = s.stageId ? colorByStage.get(s.stageId) : null;
    return color && COLOR.test(color) ? { ...row, stageColor: color } : row;
  };
  const extra = wrap.caughtExtra ?? [];
  const plan = summarizePlan(planned, extra);
  const cards: WrapCard[] = [];

  const mustSees = planned.filter((s) => s.priority === 'must').sort(byDayThenStart);
  if (plan.planned > 0) {
    cards.push({
      kind: 'plan',
      kicker: 'YOUR PLAN',
      headline: `${pluralize(plan.planned, 'set', 'sets')} planned`,
      dominant: { value: String(plan.planned), label: plan.planned === 1 ? 'set planned' : 'sets planned' },
      sub: `${pluralize(plan.mustSees, 'must-see', 'must-sees')} · ${pluralize(plan.days, 'day', 'days')} · ${pluralize(distinctCount(planned.map((s) => s.stageId)), 'stage', 'stages')}`,
      rows: mustSees.slice(0, MAX_ROWS).map((s) => withStage(s, plannedRow(s, days))),
    });
  }

  if (topSets.length > 0) {
    const best = topSets[0]!.rating;
    // Sets that share the top rating have no number 1: their order is only the running order.
    const tied = topSets[1]?.rating === best ? `sets rated ${RATING_LABEL[best] ?? `${best}/5`}` : null;
    cards.push({
      kind: 'top',
      kicker: 'YOUR TOP SETS',
      ...(tied
        ? { headline: tied, dominant: { value: String(allRatings.filter((s) => s.rating === best).length), label: tied } }
        : {
            headline: artistOf(topSets[0]!),
            dominant: { value: '#1', label: 'top set' },
            sub: `#1 of ${pluralize(stats.totalRated, 'set', 'sets')} you rated`,
          }),
      rows: topSets.slice(0, MAX_ROWS).map((s) => withStage(s, ratedRow(s, days))),
    });
  }

  if (plan.clashes.length > 0) {
    const hardest = hardestClash(plan.clashes);
    cards.push({
      kind: 'clash',
      kicker: 'CLASHES SURVIVED',
      headline: `You survived ${pluralize(plan.clashes.length, 'clash', 'clashes')}`,
      dominant: { value: String(plan.clashes.length), label: plan.clashes.length === 1 ? 'clash survived' : 'clashes survived' },
      sub: `Hardest call: ${hardest.setA.artist || UNKNOWN_ARTIST} vs ${hardest.setB.artist || UNKNOWN_ARTIST}`,
    });
  }

  const agreed = planned.filter((s) => (s.crewAlso ?? 0) >= 1);
  if (crew && agreed.length > 0) {
    const top = [...agreed].sort((a, b) => b.crewAlso! - a.crewAlso! || byDayThenStart(a, b)).slice(0, 3);
    cards.push({
      kind: 'crew',
      kicker: 'YOUR CREW',
      headline: `${crew.name} agreed on ${pluralize(agreed.length, 'set', 'sets')}`,
      dominant: { value: String(agreed.length), label: agreed.length === 1 ? 'set agreed' : 'sets agreed' },
      rows: top.map((s) => withStage(s, { ...plannedRow(s, days), badge: `${s.crewAlso! + 1} of ${crew.memberCount}` })),
    });
  }

  const remembered = allRatings
    .filter((s) => s.note && s.note.trim() !== '')
    .sort((a, b) => b.rating - a.rating || (b.dayIndex ?? -1) - (a.dayIndex ?? -1))[0];
  if (remembered) {
    cards.push({
      kind: 'memory',
      kicker: 'A MOMENT TO REMEMBER',
      headline: artistOf(remembered),
      dominant: { value: '\u201C', label: 'a moment to remember' },
      quote: {
        text: remembered.note!,
        by: [artistOf(remembered), remembered.stageName].filter(Boolean).join(' · '),
      },
    });
  }

  if (cards.length === 0 && !extra.some((s) => s.caught === true)) return [];

  const everyone = [...planned, ...extra, ...allRatings];
  const hours = plan.planned > 0 || extra.length > 0 ? plan.hours : stats.totalHours;
  const marked = anyCaughtMark(planned) || extra.length > 0;
  const stageCount = marked ? plan.stages : distinctCount(everyone.map((s) => s.stageId));
  const dayCount = marked ? plan.seenDays : distinctCount(everyone.map((s) => s.dayIndex));
  const countValue = plan.planned > 0 ? plan.planned : stats.totalRated;
  const countDominant = {
    value: String(countValue),
    label: `${countValue === 1 ? 'set' : 'sets'} ${plan.planned > 0 ? 'planned' : 'rated'}`,
  };
  cards.push({
    kind: 'summary',
    kicker: 'FESTIVAL WRAP',
    headline: hours > 0 ? hoursLabel(hours) : 'Your festival in numbers',
    // 100 hours or more rounds to a whole number so the value stays within the 4 characters the poster box holds.
    // With no timed sets, 0.0 hours is not worth sharing, so the poster leads with the set count instead.
    dominant:
      hours > 0
        ? { value: hours >= 100 ? String(Math.round(hours)) : hoursValue(hours), label: hours === 1 ? 'hour of music' : 'hours of music' }
        : countDominant,
    stats: [
      { label: 'Planned', value: String(plan.planned) },
      { label: 'Rated', value: String(stats.totalRated) },
      { label: stageCount === 1 ? 'Stage' : 'Stages', value: String(stageCount) },
      { label: dayCount === 1 ? 'Day' : 'Days', value: String(dayCount) },
    ],
    rows:
      topSets.length > 0
        ? topSets.slice(0, 3).map((s) => withStage(s, ratedRow(s, days)))
        : mustSees.slice(0, 3).map((s) => withStage(s, plannedRow(s, days))),
  });
  return cards;
}
