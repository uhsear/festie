/**
 * Mobile-local pure reducers for the admin Festival editor (app/admin/festival-edit.tsx).
 *
 * These are the nested-tree transforms the editor applies to its FormState as
 * the admin edits stages, days, and the sets nested under each day. They're
 * lifted out of the component so the tricky structural-sharing branches —
 * "edit day A's sets without touching day B", "remove exactly (dayId,setId)",
 * "update the right set even when setIds are duplicated across days" — can be
 * unit-tested without rendering the screen. All functions are pure: they take
 * the prior FormState and return a new one (the component still owns useState).
 *
 * These shapes mirror the web form's Festival/Day/SetRow and the editor's local
 * interfaces; kept local (not in @festie/shared) because they're the editor's
 * editable view-model, not domain types.
 */

import { ANNOUNCED_NAMES_COPY } from '@festie/shared/constants/announcedNamesCopy';
import type { Artist, FestivalMapConfig } from '@festie/shared/types';
import { countFestivalChanges, joinArtistNames, setFromLineupEntry, shiftSetTimes, sortLineup, withArtistNames } from '@festie/shared/utils';
import type { EditableFestival, LineupDraft } from '@festie/shared/utils';

export interface StageRow {
  id: string;
  name: string;
  color: string;
  /**
   * M6 stage pin coords (degrees). null when the stage has no pin. Authored from
   * the map editor's "Set location" flow; sent on the stage rows in the festival
   * write payload (Phase A backend contract). Additive + backward-compatible.
   */
  latitude: number | null;
  longitude: number | null;
}

export interface SetRow {
  id: string;
  artist: string;
  stageId: string;
  /** '' or 'TBA' is the permitted fallback; the field renders it as blank. */
  startTime: string;
  endTime: string;
  /** The loaded link of a set that has no artists[] yet, sent back so a save keeps it. Not editable on mobile. */
  linkUrl: string;
  /** Per-artist entries (B2B sets hold up to 8). Empty for a set not yet given structured artists. */
  artists: Artist[];
  /** The poster name, on a set that Copy to day added. A loaded set leaves it out, so a save keeps the stored name. */
  displayName?: string;
}

export interface DayRow {
  id: string;
  label: string;
  date: string;
  sets: SetRow[];
}

export interface FormState {
  name: string;
  location: string;
  timeZone: string; // '' = device-local (no festival zone)
  /** Joins B2B artist names in the set's display string. */
  b2bSeparator: string;
  stages: StageRow[];
  days: DayRow[];
  /**
   * M6 festival site-map config (amenities/zones/siteplan/center/bounds).
   * null = "not mapped yet". Authored from the map editor; sent as `mapConfig`
   * in the festival write payload (Phase A backend contract). Imported as the
   * shared `FestivalMapConfig` type so the reducer state matches the wire shape.
   */
  mapConfig: FestivalMapConfig | null;
  /** The announced lineup as the server returned it. Absent for a new festival or an older server; then it is never sent. */
  lineup?: LineupDraft[];
}

// ── Stage editing ───────────────────────────────────────────────────────────
export function addStage(f: FormState, newStage: StageRow): FormState {
  return { ...f, stages: [...f.stages, newStage] };
}

export function removeStage(f: FormState, stageId: string): FormState {
  return { ...f, stages: f.stages.filter((s) => s.id !== stageId) };
}

export function setStageField(f: FormState, stageId: string, field: 'name' | 'color', value: string): FormState {
  return {
    ...f,
    stages: f.stages.map((s) => (s.id === stageId ? { ...s, [field]: value } : s)),
  };
}

/**
 * Set (or clear) a stage's pin coordinate. Passing both null clears the pin.
 * Pure structural update — only the matching stage row changes.
 */
export function setStageLocation(
  f: FormState,
  stageId: string,
  latitude: number | null,
  longitude: number | null,
): FormState {
  return {
    ...f,
    stages: f.stages.map((s) => (s.id === stageId ? { ...s, latitude, longitude } : s)),
  };
}

/** Replace the whole festival map-config (amenities/center/etc). */
export function setMapConfig(f: FormState, mapConfig: FestivalMapConfig | null): FormState {
  return { ...f, mapConfig };
}

// ── Day editing ───────────────────────────────────────────────────────────--
export function addDay(f: FormState, newDay: DayRow): FormState {
  return { ...f, days: [...f.days, newDay] };
}

export function removeDay(f: FormState, dayId: string): FormState {
  return { ...f, days: f.days.filter((d) => d.id !== dayId) };
}

export function setDayField(f: FormState, dayId: string, field: 'label' | 'date', value: string): FormState {
  return {
    ...f,
    days: f.days.map((d) => (d.id === dayId ? { ...d, [field]: value } : d)),
  };
}

/**
 * Toggle a dayId's membership in the expanded-days set, returning a NEW set
 * (the editor stores expanded state separately from FormState).
 */
export function toggleDay(expanded: Set<string>, dayId: string): Set<string> {
  const next = new Set(expanded);
  if (next.has(dayId)) next.delete(dayId);
  else next.add(dayId);
  return next;
}

// ── Set editing (nested under each day) ───────────────────────────────────--
/**
 * Append a new set to ONE day. Days other than `dayId` are returned by
 * reference (untouched), so adding to day A never disturbs day B.
 */
export function addSet(f: FormState, dayId: string, newSet: SetRow): FormState {
  return {
    ...f,
    days: f.days.map((d) => (d.id === dayId ? { ...d, sets: [...d.sets, newSet] } : d)),
  };
}

/** Put a new set first in ONE day so the admin sees it without scrolling. Other days keep their reference. */
export function prependSet(f: FormState, dayId: string, newSet: SetRow): FormState {
  return {
    ...f,
    days: f.days.map((d) => (d.id === dayId ? { ...d, sets: [newSet, ...d.sets] } : d)),
  };
}

/** Sort every day's sets by stage order, then start time (after-midnight sets last). */
export function sortFormSets(f: FormState): FormState {
  return { ...f, days: f.days.map((d) => ({ ...d, sets: sortLineup(d.sets, f.stages) })) };
}

/**
 * Shift the listed sets of ONE day by `minutes`. Throws RangeError for a shift
 * outside -720..720 or zero; other days are returned by reference.
 */
export function shiftDaySets(
  f: FormState,
  dayId: string,
  ids: readonly string[],
  minutes: number,
): { form: FormState; result: { shifted: number; skipped: number; crossedDayStart: number } } {
  let result = { shifted: 0, skipped: 0, crossedDayStart: 0 };
  const days = f.days.map((d) => {
    if (d.id !== dayId) return d;
    const r = shiftSetTimes(d.sets, ids, minutes);
    result = { shifted: r.shifted, skipped: r.skipped, crossedDayStart: r.crossedDayStart };
    return { ...d, sets: r.sets };
  });
  return { form: { ...f, days }, result };
}

/**
 * Remove exactly the set matching BOTH dayId and setId. A set with the same
 * setId living under a different day is left intact.
 */
export function removeSet(f: FormState, dayId: string, setId: string): FormState {
  return {
    ...f,
    days: f.days.map((d) => (d.id === dayId ? { ...d, sets: d.sets.filter((s) => s.id !== setId) } : d)),
  };
}

/**
 * Update one field on the set matching BOTH dayId and setId — so a setId that
 * happens to be duplicated across days only changes the one under `dayId`.
 */
export function setSetField(
  f: FormState,
  dayId: string,
  setId: string,
  field: keyof SetRow,
  value: string,
): FormState {
  return {
    ...f,
    days: f.days.map((d) =>
      d.id === dayId ? { ...d, sets: d.sets.map((s) => (s.id === setId ? { ...s, [field]: value } : s)) } : d,
    ),
  };
}

/** Removing an artist drops the same index from the names and the loaded origin, so later artists keep their links. */
export function withoutIndex<T>(list: T[], index: number): T[] {
  return list.filter((_, j) => j !== index);
}

/**
 * Replace the artist names of ONE set (dayId + setId). `origin` is the artist list
 * loaded with the set, so each artist keeps its own links and photo by index even
 * when a middle name is blank. Also rewrites the flat `artist` display string with
 * the festival's B2B separator.
 */
/** The artists to send for a set: id, name and links. A save keeps each artist's id; the server owns the links. */
export function artistsPayload(s: SetRow): { id?: string; name: string; links: Record<string, string> }[] {
  return s.artists.map((a) => ({ ...(a.id ? { id: a.id } : {}), name: a.name, links: { ...(a.links ?? {}) } }));
}

export function setSetArtistNames(
  f: FormState,
  dayId: string,
  setId: string,
  origin: Artist[] | undefined,
  names: string[],
): FormState {
  const artists = withArtistNames(origin, names);
  const artist = joinArtistNames(names, f.b2bSeparator);
  return {
    ...f,
    days: f.days.map((d) =>
      d.id === dayId ? { ...d, sets: d.sets.map((s) => (s.id === setId ? { ...s, artists, artist } : s)) } : d,
    ),
  };
}

// ── Announced lineup ──────────────────────────────────────────────────────--
/** Replace the lineup. `days` comes with a change that also edits sets (web nextDays): Cancelled removes the act's sets, Copy to day adds one. */
export function setLineup(f: FormState, lineup: LineupDraft[], days?: DayRow[]): FormState {
  return { ...f, lineup, ...(days ? { days } : {}) };
}

/** Drop the listed sets from every day. Days that lose nothing keep their reference. */
export function removeSetsById(days: DayRow[], setIds: ReadonlySet<string>): DayRow[] {
  return days.map((d) => (d.sets.some((s) => setIds.has(s.id)) ? { ...d, sets: d.sets.filter((s) => !setIds.has(s.id)) } : d));
}

/** A set with the act's artists and poster name and no times, first in day `dayIndex`. The next Save writes it. */
export function copyActToDay(days: DayRow[], dayIndex: number, entry: LineupDraft, stageId: string, separator: string, setId: string): DayRow[] {
  const set: SetRow = { ...setFromLineupEntry(entry, setId, stageId, separator), linkUrl: '' };
  return days.map((d, i) => (i === dayIndex ? { ...d, sets: [set, ...d.sets] } : d));
}

/** The lineup to put in the save body, or undefined to keep the stored list (the body stays small, and a PUT without it keeps the list). */
export function lineupForSave(form: FormState, original: FormState | null): LineupDraft[] | undefined {
  if (form.lineup === undefined) return undefined;
  const changed =
    countFestivalChanges({ lineup: original?.lineup } as EditableFestival, { lineup: form.lineup } as EditableFestival).total > 0;
  return changed ? form.lineup : undefined;
}

export type RowActionKey =
  | 'rename'
  | 'posterName'
  | 'tier'
  | 'day'
  | 'cancel'
  | 'restore'
  | 'copyToDay'
  | 'matchesSet'
  | 'remove';

export interface RowAction {
  key: RowActionKey;
  label: string;
  destructive?: boolean;
}

/** The actions one row offers. Copy to day shows only for an act no set covers, and Matches set not for a cancelled act (web parity). */
export function buildRowActions(opts: { cancelled: boolean; canCopy: boolean }): RowAction[] {
  const { actions } = ANNOUNCED_NAMES_COPY;
  return [
    { key: 'rename', label: actions.rename },
    { key: 'posterName', label: actions.posterName },
    { key: 'tier', label: actions.tier },
    { key: 'day', label: actions.day },
    opts.cancelled
      ? { key: 'restore', label: actions.restore }
      : { key: 'cancel', label: actions.cancel, destructive: true },
    ...(!opts.cancelled && opts.canCopy ? [{ key: 'copyToDay', label: actions.copyToDay } as RowAction] : []),
    ...(!opts.cancelled ? [{ key: 'matchesSet', label: actions.matchesSet } as RowAction] : []),
    { key: 'remove', label: actions.remove, destructive: true },
  ];
}
