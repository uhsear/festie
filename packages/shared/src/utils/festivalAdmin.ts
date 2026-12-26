import { FESTIVAL_STATE_WORDS } from '../constants/organizerCopy';
import { festivalStartMinutes, startsAfterMidnight } from './setStatus';
import { timeAgo } from './timeAgo';
import { formatTime, localDateWithYear, pluralize } from './format';
import { lineupEntryKey } from './lineupCover';
import { joinArtistNames } from './setArtists';
import type { FestivalMapConfig } from '../types/domain';

// FestivalIssueTarget, FestivalIssue and ChecklistItem mirror lib/helpers/validation.ts (server).
export interface FestivalIssueTarget {
  kind: 'festival' | 'stage' | 'day' | 'set';
  field?: 'name' | 'color' | 'id' | 'label' | 'date' | 'artist' | 'stageId' | 'startTime' | 'endTime' | 'sets' | 'lineup';
  stageId?: string;
  stageIndex?: number;
  dayIndex?: number;
  setId?: string;
  setIndex?: number;
  relatedSetId?: string;
}
export interface FestivalIssue {
  code: string;
  message: string;
  target: FestivalIssueTarget;
}
export interface ChecklistItem {
  key:
    | 'timeZone' | 'stages' | 'days' | 'sets' | 'errors' | 'pins' | 'times' | 'overlaps'
    | 'duration_odd' | 'start_unusual_hour' | 'artist_double_booked' | 'artists';
  status: 'done' | 'todo' | 'warn';
  label: string;
}
export interface DeleteImpact {
  profiles: number;
  crews: number;
  picks: number;
}
export type EditableSet = {
  id: string;
  artist?: string;
  artists?: { name: string }[];
  stageId?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  linkUrl?: string | null;
};
export type EditableFestival = {
  name?: string;
  location?: string;
  timeZone?: string | null;
  b2bSeparator?: string;
  seriesId?: string | null;
  stages?: { id: string; name?: string; color?: string }[];
  days?: { id?: string; label?: string; date?: string; sets?: EditableSet[] }[];
  lineup?: EditableLineupEntry[];
};
type EditableLineupEntry = {
  id?: string;
  artists: { name: string; links?: Record<string, string> }[];
  displayName?: string | null;
  tier?: number | null;
  dayDate?: string | null;
  status?: string;
  linkedSetIds?: string[];
};

/** The message beside each field a save needs, or null once that field is filled. */
export function festivalRequiredErrors(f: Pick<EditableFestival, 'name' | 'location' | 'timeZone'>): {
  name: string | null;
  location: string | null;
  timeZone: string | null;
} {
  return {
    name: f.name?.trim() ? null : 'Festival name is required.',
    location: f.location?.trim() ? null : 'Location is required.',
    timeZone: f.timeZone ? null : "Choose the festival's time zone.",
  };
}

/** Everything an editor can change on an entry, so any edit makes the signatures differ. */
function lineupSignature(lineup: EditableLineupEntry[] | undefined): string {
  return JSON.stringify(
    (lineup ?? []).map((e) => [
      e.id ?? '',
      e.artists.map((a) => [a.name, a.links ?? {}]),
      e.displayName ?? null,
      e.tier ?? null,
      e.dayDate ?? null,
      e.status ?? 'announced',
      e.linkedSetIds ?? [],
    ]),
  );
}

const HHMM = /^(\d{1,2}):(\d{2})$/;

function isValidTime(t?: string | null): t is string {
  const m = t ? HHMM.exec(t) : null;
  return !!m && Number(m[1]) < 24 && Number(m[2]) < 60;
}

export function issueKey(t: FestivalIssueTarget): string {
  switch (t.kind) {
    case 'festival':
      return `festival:${t.field}`;
    case 'stage':
      return t.stageId ? `stage:${t.stageId}` : `stage#${t.stageIndex}`;
    case 'day':
      return `day:${t.dayIndex}`;
    case 'set':
      return t.setId ? `set:${t.setId}` : `set#${t.dayIndex}#${t.setIndex}`;
  }
}

export function groupIssues(issues: FestivalIssue[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const add = (key: string, message: string) => {
    const list = out.get(key);
    if (list) list.push(message);
    else out.set(key, [message]);
  };
  for (const issue of issues) {
    add(issueKey(issue.target), issue.message);
    if (issue.code === 'stage_overlap' && issue.target.relatedSetId) {
      add(`set:${issue.target.relatedSetId}`, issue.message);
    }
  }
  return out;
}

const LAST = Number.MAX_SAFE_INTEGER;

export function sortLineup<T extends EditableSet>(sets: T[], stages: { id: string }[]): T[] {
  const stageRank = (s: T) => {
    const i = s.stageId ? stages.findIndex((st) => st.id === s.stageId) : -1;
    return i < 0 ? LAST : i;
  };
  const startRank = (s: T) => (isValidTime(s.startTime) ? festivalStartMinutes(s.startTime) : LAST);
  const cmp = (a: number, b: number) => (a === b ? 0 : a < b ? -1 : 1);
  return [...sets].sort(
    (a, b) =>
      cmp(stageRank(a), stageRank(b)) ||
      cmp(startRank(a), startRank(b)) ||
      (a.artist ?? '').toLowerCase().localeCompare((b.artist ?? '').toLowerCase()),
  );
}

export function filterLineup<T extends EditableSet>(
  sets: T[],
  stages: { id: string; name?: string }[],
  query: string,
): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return sets;
  const has = (v?: string | null) => !!v && v.toLowerCase().includes(q);
  return sets.filter((s) => {
    const stageName = stages.find((st) => st.id === s.stageId)?.name;
    return has(s.artist) || (s.artists ?? []).some((a) => has(a.name)) || has(stageName);
  });
}

export function pickShiftTargets(sets: EditableSet[], opts: { stageId?: string; fromTime?: string }): string[] {
  const from = isValidTime(opts.fromTime) ? festivalStartMinutes(opts.fromTime) : null;
  return sets
    .filter((s) => {
      if (!isValidTime(s.startTime)) return false;
      if (opts.stageId && s.stageId !== opts.stageId) return false;
      return from === null || festivalStartMinutes(s.startTime) >= from;
    })
    .map((s) => s.id);
}

function shiftTime(t: string, minutes: number): string {
  const [hh, mm] = t.split(':').map(Number) as [number, number];
  const total = (((hh * 60 + mm + minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export function shiftSetTimes<T extends EditableSet>(
  sets: T[],
  ids: ReadonlyArray<string>,
  minutes: number,
): { sets: T[]; shifted: number; skipped: number; crossedDayStart: number } {
  if (!Number.isInteger(minutes) || minutes === 0 || minutes < -720 || minutes > 720) {
    throw new RangeError('Shift must be a whole number of minutes between -720 and 720.');
  }
  const wanted = new Set(ids);
  let shifted = 0;
  let skipped = 0;
  let crossedDayStart = 0;
  const out = sets.map((s) => {
    if (!wanted.has(s.id)) return s;
    if (!isValidTime(s.startTime)) {
      skipped++;
      return s;
    }
    const startTime = shiftTime(s.startTime, minutes);
    const endTime = isValidTime(s.endTime) ? shiftTime(s.endTime, minutes) : s.endTime;
    shifted++;
    if (startsAfterMidnight(s.startTime) !== startsAfterMidnight(startTime)) crossedDayStart++;
    return { ...s, startTime, endTime };
  });
  return { sets: out, shifted, skipped, crossedDayStart };
}

const normTime = (t?: string | null) => (!t || t === 'TBA' ? '' : t);
const norm = (v?: string | null) => v ?? '';
const TEXT_FIELDS = ['name', 'location', 'timeZone', 'b2bSeparator', 'seriesId'] as const;

function setSignature(s: EditableSet, dayIndex: number): string {
  return JSON.stringify([
    norm(s.artist),
    (s.artists ?? []).map((a) => a.name),
    norm(s.stageId),
    normTime(s.startTime),
    normTime(s.endTime),
    norm(s.linkUrl),
    dayIndex,
  ]);
}

export function countFestivalChanges(
  before: EditableFestival | null,
  after: EditableFestival,
): { total: number; changedSetIds: Set<string>; newSetIds: Set<string> } {
  const a = before ?? {};
  let total = 0;
  for (const k of TEXT_FIELDS) {
    if (norm(a[k]) !== norm(after[k])) total++;
  }

  const stagesBefore = new Map((a.stages ?? []).map((s) => [s.id, s]));
  const stagesAfter = new Map((after.stages ?? []).map((s) => [s.id, s]));
  for (const [id, s] of stagesAfter) {
    const old = stagesBefore.get(id);
    if (!old || norm(old.name) !== norm(s.name) || norm(old.color) !== norm(s.color)) total++;
  }
  for (const id of stagesBefore.keys()) if (!stagesAfter.has(id)) total++;

  const daysBefore = a.days ?? [];
  const daysAfter = after.days ?? [];
  total += Math.abs(daysBefore.length - daysAfter.length);
  for (let i = 0; i < Math.min(daysBefore.length, daysAfter.length); i++) {
    const [x, y] = [daysBefore[i]!, daysAfter[i]!];
    if (norm(x.label) !== norm(y.label) || norm(x.date) !== norm(y.date)) total++;
  }

  // Runs on every keystroke, and an edit keeps the objects it did not touch: only a different object or day is signed.
  const setsBefore = new Map<string, { set: EditableSet; day: number }>();
  daysBefore.forEach((d, day) => (d.sets ?? []).forEach((s) => setsBefore.set(s.id, { set: s, day })));
  const changedSetIds = new Set<string>();
  const newSetIds = new Set<string>();
  const seen = new Set<string>();
  daysAfter.forEach((d, i) =>
    (d.sets ?? []).forEach((s) => {
      seen.add(s.id);
      const old = setsBefore.get(s.id);
      if (!old) newSetIds.add(s.id);
      else if ((old.set !== s || old.day !== i) && setSignature(old.set, old.day) !== setSignature(s, i)) changedSetIds.add(s.id);
    }),
  );
  for (const id of setsBefore.keys()) if (!seen.has(id)) total++;
  // The announced lineup counts as one change however many lines moved.
  if (a.lineup !== after.lineup && lineupSignature(a.lineup) !== lineupSignature(after.lineup)) total++;
  total += newSetIds.size + changedSetIds.size;
  return { total, changedSetIds, newSetIds };
}

/**
 * What differs between the festival as saved now ("their version") and a member's copy in the form, one short
 * line per difference, for the "Show their version" panel after a 409 (plan-v3 5.9). Not a merge: it only tells
 * the member what to look at before they make their change again.
 */
export function describeVersionDifferences(theirs: EditableFestival, mine: EditableFestival): string[] {
  const { lines, items } = versionDifferences(theirs, mine);
  const more = items.length - MAX_ITEM_DIFFERENCES;
  return [...lines, ...items.slice(0, MAX_ITEM_DIFFERENCES), ...(more > 0 ? [`And ${pluralize(more, 'more difference')}.`] : [])];
}

/**
 * Every value behind describeVersionDifferences, also those its short list leaves out. Another key means that something
 * changed since the list was shown.
 */
export function versionDifferenceKey(theirs: EditableFestival, mine: EditableFestival): string {
  const { lines, items } = versionDifferences(theirs, mine);
  const names = [theirs, mine].map((f) => lineupSignature(f.lineup));
  return JSON.stringify([lines, items, names[0] === names[1] ? [] : names]);
}

function versionDifferences(theirs: EditableFestival, mine: EditableFestival): { lines: string[]; items: string[] } {
  const lines: string[] = [];
  const field = (label: string, a?: string | null, b?: string | null) => {
    if (norm(a) !== norm(b)) lines.push(`${label}: theirs "${norm(a)}", yours "${norm(b)}".`);
  };
  field('Name', theirs.name, mine.name);
  field('Location', theirs.location, mine.location);
  field('Time zone', theirs.timeZone, mine.timeZone);
  const count = (label: string, a: number, b: number) => {
    if (a !== b) lines.push(`${label}: theirs ${a}, yours ${b}.`);
  };
  count('Stages', theirs.stages?.length ?? 0, mine.stages?.length ?? 0);
  count('Days', theirs.days?.length ?? 0, mine.days?.length ?? 0);
  const sets = (f: EditableFestival) => (f.days ?? []).reduce((n, d) => n + (d.sets?.length ?? 0), 0);
  count('Sets', sets(theirs), sets(mine));
  count('Announced names', theirs.lineup?.length ?? 0, mine.lineup?.length ?? 0);
  field('B2B separator', theirs.b2bSeparator, mine.b2bSeparator);
  field('Series', theirs.seriesId, mine.seriesId);
  if (theirs.lineup?.length === mine.lineup?.length && lineupSignature(theirs.lineup) !== lineupSignature(mine.lineup)) {
    lines.push('The announced names differ.');
  }

  return { lines, items: describeItemDifferences(theirs, mine) };
}

/** JSON with the keys of each object in one order: the server's jsonb columns return them in another order than they were sent. */
const orderedJson = (value: unknown) =>
  JSON.stringify(value ?? '', (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v,
  );

/** Two values that a save would store alike: null, undefined and '' are one value, and key order does not count. */
export const sameValue = (a: unknown, b: unknown) => orderedJson(a) === orderedJson(b);

interface MapFormLike {
  stages: readonly { id: string; latitude?: number | null; longitude?: number | null }[];
  mapConfig: FestivalMapConfig | null;
  venue: { latitude: number; longitude: number } | null;
}

/**
 * How many things differ between two states of a map editor: each stage with another spot, each zone and place, the
 * venue, the site plan, the offline map file and its credit. The names and colours of stages belong to the festival form.
 */
export function countMapChanges(before: MapFormLike, after: MapFormLike): number {
  const differing = <T,>(a: ReadonlyMap<string, T>, b: ReadonlyMap<string, T>) =>
    [...new Set([...a.keys(), ...b.keys()])].filter((key) => !sameValue(a.get(key), b.get(key))).length;
  const spots = (form: MapFormLike) => new Map(form.stages.map((s) => [s.id, [s.latitude ?? null, s.longitude ?? null]]));
  // A zone from an older import can lack an id. Its content is its key then.
  const features = (list: readonly { properties?: { id?: unknown } }[] = []) =>
    new Map(list.map((f) => [typeof f.properties?.id === 'string' ? f.properties.id : orderedJson(f), f]));
  const [a, b] = [before.mapConfig, after.mapConfig];
  const singles: [unknown, unknown][] = [
    [before.venue, after.venue],
    [a?.siteplan, b?.siteplan],
    [a?.offlineBasemap?.pmtilesUrl, b?.offlineBasemap?.pmtilesUrl],
    [a?.offlineBasemap?.attribution, b?.offlineBasemap?.attribution],
  ];
  return (
    differing(spots(before), spots(after)) +
    differing(features(a?.zones?.features), features(b?.zones?.features)) +
    differing(features(a?.amenities?.features), features(b?.amenities?.features)) +
    singles.filter(([x, y]) => !sameValue(x, y)).length
  );
}

type Row = { id: string };
type EditableDay = NonNullable<EditableFestival['days']>[number];

/** `theirs`, plus each row that `mine` added, changed (field by field) or removed since `base`. */
function mergeRows<T extends Row>(base: T[], mine: T[], theirs: T[]): T[] {
  const before = new Map(base.map((x) => [x.id, x]));
  const now = new Map(mine.map((x) => [x.id, x]));
  const kept = theirs.flatMap((t) => {
    const b = before.get(t.id);
    const m = now.get(t.id);
    if (!m) return b ? [] : [t];
    const out = { ...t };
    for (const key of Object.keys({ ...b, ...m }) as (keyof T)[]) if (!b || !sameValue(b[key], m[key])) out[key] = m[key];
    return [out];
  });
  const theirIds = new Set(theirs.map((t) => t.id));
  // A row they removed comes back only when it was edited here.
  const added = mine.filter((m) => !theirIds.has(m.id) && !(before.has(m.id) && sameValue(before.get(m.id), m)));
  return [...kept, ...added];
}

type DayLike = { id?: string; date?: string; sets?: { id: string }[] };

/**
 * `days` with the ids their twins have in `known`. The server stores no day id, so each load numbers the days again.
 * While the dates hold, the same date is the same day. Once dates moved, the sets tell which day is which, because
 * set ids survive a load.
 */
export function matchDayIds<D extends DayLike>(days: D[], known: DayLike[]): (D & Row)[] {
  const twins = days.map(() => -1);
  const sameDate = (d: DayLike, k: DayLike) => !!d.date && d.date === k.date;
  const sharedSets = (d: DayLike, k: DayLike) => {
    const ids = new Set(k.sets?.map((s) => s.id));
    return (d.sets ?? []).filter((s) => ids.has(s.id)).length;
  };
  const otherSets = (d: DayLike, k: DayLike) => !!d.sets?.length && !!k.sets?.length && sharedSets(d, k) === 0;
  const pair = (i: number, k: number) => {
    if (twins[i] === -1 && !twins.includes(k)) twins[i] = k;
  };
  const byDate = () => days.forEach((d, i) => known.forEach((k, j) => sameDate(d, k) && pair(i, j)));
  const byPosition = () => days.forEach((d, i) => known[i] && !otherSets(d, known[i]) && pair(i, i));
  const bySets = () =>
    days
      .flatMap((d, i) => known.map((k, j) => ({ i, j, shared: sharedSets(d, k), dated: sameDate(d, k) })))
      .filter((p) => p.shared > 0)
      .sort((a, b) => b.shared - a.shared || Number(b.dated) - Number(a.dated))
      .forEach((p) => pair(p.i, p.j));

  const gone = known.some((k) => !!k.date && !days.some((d) => sameDate(d, k)));
  const added = days.some((d) => !!d.date && !known.some((k) => sameDate(d, k)));
  // The same date with other sets on it: the dates moved and a day was added or removed as well.
  const clash = days.some((d) => known.some((k) => sameDate(d, k) && otherSets(d, k)));
  if ((gone && added) || ((gone || added) && clash)) {
    bySets();
    const found = twins.flatMap((k, i) => (k >= 0 ? [sameDate(days[i]!, known[k]!)] : []));
    // Days without a shared set follow the others: by position when those changed date, else by date.
    if (found.length > 0 ? found.includes(false) : days.length === known.length) byPosition();
    byDate();
  } else {
    byDate();
    bySets();
  }
  byPosition();

  const knownIds = new Set(known.map((k) => k.id));
  return days.map((d, i) => {
    const own = d.id ?? `day-${i}`;
    return { ...d, id: known[twins[i]!]?.id ?? (knownIds.has(own) ? `${own}-new` : own) };
  });
}

/**
 * `form` with an id on each new announced name, so an edit made while the save runs still finds its entry. A name that
 * was removed and added again takes its saved id back, as the server does (normalizeLineup).
 */
export function withLineupIds<T extends Pick<EditableFestival, 'lineup'>>(form: T, saved: EditableFestival['lineup']): T {
  if (!form.lineup?.some((e) => !e.id)) return form;
  const present = new Set(form.lineup.map((e) => e.id));
  const removed = new Map((saved ?? []).filter((e) => !present.has(e.id)).map((e) => [lineupEntryKey(e), e.id]));
  const lineup = form.lineup.map((e) => {
    if (e.id) return e;
    const key = lineupEntryKey(e);
    const id = removed.get(key) ?? `lu-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    removed.delete(key);
    return { ...e, id };
  });
  return { ...form, lineup };
}

function applyEdits(base: EditableFestival, mine: EditableFestival, theirs: EditableFestival): EditableFestival {
  const out = { ...theirs };
  for (const k of TEXT_FIELDS) if (norm(base[k]) !== norm(mine[k])) (out as Record<string, unknown>)[k] = mine[k];
  out.stages = mergeRows(base.stages ?? [], mine.stages ?? [], theirs.stages ?? []);

  // The day is one field of a set here, so a set keeps its edits when either side moves it.
  const dayRows = (f: EditableFestival) => (f.days ?? []).map(({ sets: _sets, ...day }) => day as EditableDay & Row);
  const setRows = (f: EditableFestival) => (f.days ?? []).flatMap((d) => (d.sets ?? []).map((s) => ({ ...s, dayId: d.id })));
  const days = mergeRows(dayRows(base), dayRows(mine), dayRows(theirs));
  const sets = mergeRows(setRows(base), setRows(mine), setRows(theirs));
  // One side removed the day while the other added or edited a set on it: the day stays with that set.
  for (const { dayId } of sets) {
    if (days.some((d) => d.id === dayId)) continue;
    const day = [...dayRows(mine), ...dayRows(theirs)].find((d) => d.id === dayId);
    if (day) days.push(day);
  }
  out.days = days.map((d) => ({ ...d, sets: sets.filter((s) => s.dayId === d.id).map(({ dayId: _dayId, ...s }) => s) }));

  if (theirs.lineup && mine.lineup && lineupSignature(base.lineup) !== lineupSignature(mine.lineup)) {
    // When both lists changed, their order stands and new names go last.
    out.lineup =
      lineupSignature(base.lineup) === lineupSignature(theirs.lineup)
        ? mine.lineup
        : mergeRows((base.lineup ?? []) as (EditableLineupEntry & Row)[], mine.lineup as (EditableLineupEntry & Row)[], theirs.lineup as (EditableLineupEntry & Row)[]);
  }
  return out;
}

/**
 * Three-way merge of a festival form: `theirs` (saved now) with only what `mine` changed since `base` (what the form
 * was loaded from). `conflicts` has one line per value that both sides changed; there `mine` wins, so ask first.
 * `clashKey` stands for those values (see versionDifferenceKey).
 */
export function mergeFestivalEdits<T extends EditableFestival>(base: T, mine: T, theirs: T): { form: T; conflicts: string[]; clashKey: string } {
  // A new separator rewrites the joined name of every B2B set. Under one separator those names are no edit.
  const separators = new Set([base, mine, theirs].map((f) => norm(f.b2bSeparator)));
  const separator = norm(base.b2bSeparator) === norm(mine.b2bSeparator) ? theirs.b2bSeparator : mine.b2bSeparator;
  const rejoin = (f: EditableFestival): EditableFestival =>
    separators.size === 1
      ? f
      : {
          ...f,
          days: f.days?.map((d) => ({
            ...d,
            sets: d.sets?.map((s) => (s.artists?.length ? { ...s, artist: joinArtistNames(s.artists.map((a) => a.name), separator) } : s)),
          })),
        };

  const baseDays = matchDayIds(base.days ?? [], base.days ?? []);
  const myDays = matchDayIds(mine.days ?? [], []);
  const baseDayIds = new Set(baseDays.map((d) => d.id));
  // A day that both sides added is one day when it has one date.
  const theirDays = matchDayIds(theirs.days ?? [], baseDays).map((d) =>
    baseDayIds.has(d.id) ? d : { ...d, id: myDays.find((m) => !baseDayIds.has(m.id) && !!m.date && m.date === d.date)?.id ?? d.id },
  );

  // A new name has no id, or one that only this form knows, until it is saved. The same act added on both sides is one entry.
  const baseEntryIds = new Set((base.lineup ?? []).map((e) => e.id));
  const theirEntryIds = new Set((theirs.lineup ?? []).map((e) => e.id));
  const theirNew = new Map((theirs.lineup ?? []).filter((e) => !baseEntryIds.has(e.id)).map((e) => [lineupEntryKey(e), e.id]));
  const standIns = new Set<string>();
  const myLineup = mine.lineup?.map((e, i) => {
    if (e.id && (baseEntryIds.has(e.id) || theirEntryIds.has(e.id))) return e;
    const known = theirNew.get(lineupEntryKey(e));
    if (known) return { ...e, id: known };
    if (e.id) return e;
    standIns.add(`unsaved-${i}`);
    return { ...e, id: `unsaved-${i}` };
  });

  const b = rejoin({ ...base, days: baseDays });
  const m = rejoin({ ...mine, days: myDays, ...(myLineup && { lineup: myLineup }) });
  const t = rejoin({ ...theirs, days: theirDays });
  const merged = applyEdits(b, m, t);

  // The two merges differ only where both sides changed one value.
  const byId = (x: { id?: string }, y: { id?: string }) => norm(x.id).localeCompare(norm(y.id));
  const ordered = (f: EditableFestival) => ({ ...f, days: [...(f.days ?? [])].sort(byId), ...(f.lineup && { lineup: [...f.lineup].sort(byId) }) });
  const [theirsWin, mineWins] = [ordered(applyEdits(b, t, m)), ordered(merged)];
  const conflicts = describeVersionDifferences(theirsWin, mineWins);
  const clashKey = versionDifferenceKey(theirsWin, mineWins);

  // The result goes into a form that holds their day ids.
  const theirDayIds = new Map(theirDays.map((d, i) => [d.id, theirs.days?.[i]?.id ?? d.id]));
  const usedDayIds = new Set(theirDayIds.values());
  const days = merged.days?.map((d) => {
    const id = d.id!;
    return { ...d, id: theirDayIds.get(id) ?? (usedDayIds.has(id) ? `${id}-mine` : id) };
  });
  const lineup = merged.lineup?.map((e) => {
    if (!standIns.has(norm(e.id))) return e;
    const { id: _id, ...entry } = e;
    return entry;
  });
  return { form: { ...merged, days, ...(lineup && { lineup }) } as T, conflicts, clashKey };
}

const MAX_ITEM_DIFFERENCES = 5;

/** One line per differing field of each stage, day and set, matched as countFestivalChanges does: days by position, the rest by id. */
function describeItemDifferences(theirs: EditableFestival, mine: EditableFestival): string[] {
  const lines: string[] = [];
  const compare = (item: string, fields: [label: string, a?: string | null, b?: string | null][]) => {
    for (const [label, a, b] of fields) {
      if (norm(a) !== norm(b)) lines.push(`${item}, ${label}: theirs "${norm(a)}", yours "${norm(b)}".`);
    }
  };

  // When the counts differ, the count line already says so.
  const onlyIn = (sameCount: boolean, item: string, whose: 'your' | 'their') => {
    if (sameCount) lines.push(`${item} is only in ${whose} version.`);
  };

  const stageName = (f: EditableFestival, id?: string | null) => f.stages?.find((s) => s.id === id)?.name || id;
  const theirStages = new Map((theirs.stages ?? []).map((s) => [s.id, s]));
  const sameStageCount = theirStages.size === (mine.stages?.length ?? 0);
  for (const s of mine.stages ?? []) {
    const old = theirStages.get(s.id);
    if (!old) onlyIn(sameStageCount, `Stage "${norm(s.name)}"`, 'your');
    else compare(`Stage "${norm(old.name)}"`, [['name', old.name, s.name], ['color', old.color, s.color]]);
    theirStages.delete(s.id);
  }
  for (const s of theirStages.values()) onlyIn(sameStageCount, `Stage "${norm(s.name)}"`, 'their');

  const dayName = (f: EditableFestival, i: number) => f.days?.[i]?.label || `Day ${i + 1}`;
  (theirs.days ?? []).forEach((d, i) => {
    const other = mine.days?.[i];
    if (other) compare(dayName(theirs, i), [['label', d.label, other.label], ['date', d.date, other.date]]);
  });

  const setsOf = (f: EditableFestival) =>
    new Map((f.days ?? []).flatMap((d, day) => (d.sets ?? []).map((s) => [s.id, { s, day }] as const)));
  const setName = (f: EditableFestival, { s, day }: { s: EditableSet; day: number }) =>
    `"${norm(s.artist)}" (${[dayName(f, day), stageName(f, s.stageId)].filter(Boolean).join(', ')})`;
  const time = (t?: string | null) => (normTime(t) ? formatTime(normTime(t)) : 'TBA');
  const names = (s: EditableSet) => (s.artists ?? []).map((a) => a.name).join(', ');
  const theirSets = setsOf(theirs);
  const mySets = setsOf(mine);
  const sameSetCount = theirSets.size === mySets.size;
  for (const [id, now] of mySets) {
    const old = theirSets.get(id);
    theirSets.delete(id);
    if (!old) {
      onlyIn(sameSetCount, setName(mine, now), 'your');
      continue;
    }
    const sameArtist = norm(old.s.artist) === norm(now.s.artist);
    compare(setName(theirs, old), [
      ['artist', old.s.artist, now.s.artist],
      // The joined name covers this unless one name was split into two artists.
      ...(sameArtist ? [['artists', names(old.s), names(now.s)] as [string, string, string]] : []),
      ...(old.day === now.day ? [] : [['day', dayName(theirs, old.day), dayName(mine, now.day)] as [string, string, string]]),
      ...(norm(old.s.stageId) === norm(now.s.stageId) ? [] : [['stage', stageName(theirs, old.s.stageId), stageName(mine, now.s.stageId)] as [string, string, string]]),
      ['start', time(old.s.startTime), time(now.s.startTime)],
      ['end', time(old.s.endTime), time(now.s.endTime)],
      ['link', old.s.linkUrl, now.s.linkUrl],
    ]);
  }
  for (const gone of theirSets.values()) onlyIn(sameSetCount, setName(theirs, gone), 'their');
  return lines;
}

export function festivalStatusLine(
  f: { publishedAt?: string | null; updatedAt?: string; updatedByUsername?: string | null },
  now: number = Date.now(),
): { state: 'draft' | 'published'; chip: 'Draft' | 'Published'; edited: string } {
  const published = !!f.publishedAt;
  let edited = '';
  const ms = f.updatedAt ? Date.parse(f.updatedAt) : NaN;
  if (!Number.isNaN(ms)) {
    // Relative words only for the last day, then the date.
    // timeAgo reads Date.now(); shift the stamp so a caller-supplied `now` gives the same age.
    const ago = now - ms < 86_400_000 ? timeAgo(ms + (Date.now() - now)) : localDateWithYear(f.updatedAt!, new Date(now));
    edited = f.updatedByUsername ? `Edited ${ago} by ${f.updatedByUsername}` : `Edited ${ago}`;
  }
  return { state: published ? 'published' : 'draft', chip: published ? FESTIVAL_STATE_WORDS.upcoming : FESTIVAL_STATE_WORDS.draft, edited };
}

/** The limit of a soft delete, for every delete dialog. The 90 days are in retention_cleanup() (migrations). */
export const DELETED_FESTIVAL_PURGE = 'After 90 days it is deleted permanently, with its crews, picks and ratings.';

export function describeDeleteImpact(impact: DeleteImpact | null, scope: 'admin' | 'manage' = 'admin'): string {
  // An organizer has no Deleted view, so only an admin can restore a deleted festival.
  const restore =
    scope === 'manage' ? 'Festie can restore it if you ask. Contact support.' : 'You can restore it from Deleted.';
  const after = `${restore} ${DELETED_FESTIVAL_PURGE}`;
  if (!impact) return `People who joined this festival lose access. ${after}`;
  if (impact.profiles === 0 && impact.crews === 0) return `Nobody has joined this festival yet. ${after}`;
  const p = impact.profiles === 1 ? '1 person' : `${impact.profiles} people`;
  const c =
    impact.crews === 0 ? 'no crews use it' : impact.crews === 1 ? '1 crew uses it' : `${impact.crews} crews use it`;
  return `${p} joined this festival and ${c}. They lose access. ${after}`;
}

/** What an organizer reads in place of festivals that were deleted. Null when none of them was. */
export function describeDeletedFestivals(festivals: { name: string; deleted: boolean }[]): { title: string; message: string } | null {
  const gone = festivals.filter((f) => f.deleted);
  if (gone.length === 0) return null;
  return {
    title: gone.length === 1 ? `${gone[0]!.name} was deleted` : 'Your festivals were deleted',
    message: `Festie can restore a deleted festival if you ask. Write to support@festie.us. ${DELETED_FESTIVAL_PURGE}`,
  };
}

const peopleText = (n: number) => (n === 1 ? '1 person' : `${n} people`);

/** Asked before the held alerts of a festival go out. Each person gets one alert, however many changes it covers. */
export const heldAlertQuestion = (people: number, changes: number): string =>
  `${peopleText(people)} ${people === 1 ? 'gets' : 'get'} one alert about ${pluralize(changes, 'change')}. Pressing it twice sends nothing more.`;

/** Said after they went out. */
export const heldAlertSent = (people: number, changes: number): string =>
  `Told ${peopleText(people)} about ${pluralize(changes, 'change')}.`;

interface HeldChangeLike {
  kind: 'moved' | 'removed' | 'entry_cancelled';
  artist: string;
  before: { dayLabel: string; startTime: string | null; stageName: string | null } | null;
  after: { dayLabel: string; startTime: string | null; stageName: string | null } | null;
}

const describeSlot = (slot: HeldChangeLike['before']): string =>
  slot ? [slot.dayLabel, slot.startTime ? formatTime(slot.startTime) : 'Time TBA', slot.stageName].filter(Boolean).join(', ') : 'unknown';

/** One line of a held alert: what changed for one act, in the words an attendee would read. */
export function describeHeldChange(item: HeldChangeLike): string {
  if (item.kind === 'removed') return `${item.artist}: removed`;
  if (item.kind === 'entry_cancelled') return `${item.artist}: cancelled`;
  return `${item.artist}: ${describeSlot(item.before)} to ${describeSlot(item.after)}`;
}

export function describeShiftResult(
  r: { shifted: number; skipped: number; crossedDayStart: number },
  minutes: number,
): string {
  let msg = `Shifted ${pluralize(r.shifted, 'set')} by ${minutes > 0 ? '+' : ''}${minutes} min.`;
  if (r.skipped > 0) msg += ` ${r.skipped} had no time and were skipped.`;
  if (r.crossedDayStart > 0) msg += ` ${r.crossedDayStart} crossed 6 AM. Check which night they belong to.`;
  return msg;
}

export function isPublishBlocked(checklist: ChecklistItem[]): boolean {
  return checklist.some((i) => i.status === 'todo');
}

/**
 * The open items that stop an organizer's Submit for review: the server's submitBlockers rule (lib/helpers/validation.ts).
 * The days item never does. With no days, the sets item waits for the first announced name. Without `saved` the
 * lineup is unknown, and only the server applies that part.
 */
export function submitBlockers(checklist: ChecklistItem[], saved?: Pick<EditableFestival, 'days' | 'lineup'> | null): ChecklistItem[] {
  const setsCanWait = !saved || (!saved.days?.length && !!saved.lineup?.length);
  return checklist.filter((i) => i.status === 'todo' && i.key !== 'days' && !(i.key === 'sets' && setsCanWait));
}

/** The hint beside a Submit button that the checklist blocks. */
export function submitBlockedHint(blockers: ChecklistItem[], saved?: Pick<EditableFestival, 'days'> | null): string {
  if (blockers.length !== 1 || blockers[0]!.key !== 'sets') return 'Finish the open items first.';
  return saved?.days?.length ? 'Add at least one set to every day first.' : 'Add the announced names or sets first.';
}
