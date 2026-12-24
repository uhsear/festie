import type { LineupEntry } from '../types/domain';

// The announced lineup's name key, cover rule and day resolution. The server uses these too:
// lib/lineup.ts re-exports them by relative path, so keep this file's imports type-only.

const KEY_SEPARATOR = '\u0001';

/** The fold core: accents, case, curly quotes and spacing only. "The X" and "X" stay apart, so imports never merge them. */
export function lineupFoldKey(name: string): string {
  return String(name ?? '')
    .normalize('NFKD')
    // Marks go only after Latin, Greek or Cyrillic letters, so Japanese and Indic marks keep names apart.
    // Explicit ranges, no lookbehind or Script= escapes: this runs in the mobile bundle too.
    .replace(/([A-Za-z\u00c0-\u024f\u1e00-\u1eff\u0370-\u03ff\u1f00-\u1fff\u0400-\u04ff])\p{M}+/gu, '$1')
    .toLowerCase()
    .replace(/[’ʼ]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The fold core: lineupFoldKey, then "&" as "and", apostrophes and periods deleted, other symbols as
 * spaces. It keeps a leading "the". An empty result falls back to the lower-cased input.
 * The server stores this output as artists.name_key (lib/artist-key.ts): a change here needs a key rebuild.
 */
export function foldNameCore(name: string): string {
  const folded = lineupFoldKey(name)
    .replace(/&/g, ' and ')
    .replace(/['.]/g, '')
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim();
  return folded || String(name ?? '').trim().toLowerCase();
}

/** Folds a name for matching: "Zed's Dead" = "Zeds Dead", "roi*" = "roi", "The X" = "X". */
export function lineupNameKey(name: string): string {
  return foldNameCore(name).replace(/^the (?=\S)/, '');
}

/** One billing line is one key: the sorted name keys of its artists, so B2B order does not matter. */
export function lineupEntryKey(entry: { artists?: { name: string }[] }): string {
  // The server keys request bodies before cleaning them, so a missing entry or artist must not throw.
  const keys = (entry?.artists ?? []).map((artist) => lineupNameKey(artist?.name));
  return [...new Set(keys)].sort().join(KEY_SEPARATOR);
}

export type LineupState = 'announced' | 'scheduled' | 'cancelled';

export interface LineupCover {
  /** Ids of the sets that cover the entry, including hand-linked ones that still exist. */
  setIds: string[];
  state: LineupState;
  /** Index into `days`, or -1 for "Day TBA" and for a dayDate that matches no day. */
  dayIndex: number;
}

type CoverDay = { date?: string; sets?: CoverSet[] };
type CoverSet = { id: string; artist?: string; artists?: { name: string }[] };

/** The first day whose date equals the entry's dayDate. A removed or re-dated day gives -1. */
export function entryDayIndex(entry: Pick<LineupEntry, 'dayDate'>, days: { date?: string }[]): number {
  if (!entry.dayDate) return -1;
  return days.findIndex((day) => day.date === entry.dayDate);
}

/** A set's artist names: its artists, or the flat name split on the separator and " b2b ". */
function setNames(set: CoverSet, separator: string): string[] {
  const names = (set.artists ?? []).map((artist) => artist.name).filter(Boolean);
  if (names.length > 0) return names;
  const flat = (set.artist ?? '').trim();
  if (!flat) return [];
  const escaped = (separator || 'b2b').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return flat
    .split(new RegExp(`\\s+(?:${escaped}|b2b)\\s+`, 'i'))
    .map((name) => name.trim())
    .filter(Boolean);
}

// Editor and store sets are replaced on edit, never mutated, and the server mutates no set after keying it,
// so a set object and separator fix its key.
const setKeyCache = new WeakMap<CoverSet, Map<string, string>>();

function setKey(set: CoverSet, separator: string): string {
  let bySeparator = setKeyCache.get(set);
  if (!bySeparator) setKeyCache.set(set, (bySeparator = new Map()));
  let key = bySeparator.get(separator);
  if (key === undefined) {
    key = lineupEntryKey({ artists: setNames(set, separator).map((name) => ({ name })) });
    bySeparator.set(separator, key);
  }
  return key;
}

// The same holds for the entries coverLineup gets. The cache is not in lineupEntryKey, because the server
// also calls that on request bodies before cleaning them.
const entryKeyCache = new WeakMap<LineupEntry, string>();

function entryKey(entry: LineupEntry): string {
  let key = entryKeyCache.get(entry);
  if (key === undefined) entryKeyCache.set(entry, (key = lineupEntryKey(entry)));
  return key;
}

/**
 * Which sets cover each entry, keyed by entry id. A set covers an entry when both name-key sets are
 * equal (not a subset), or when its id is in the entry's linkedSetIds. A cancelled entry is never
 * "scheduled", but it still lists the sets that cover it.
 */
export function coverLineup(
  lineup: LineupEntry[],
  days: CoverDay[],
  separator: string,
): Record<string, LineupCover> {
  // No entry reads the day scan, so skip the per-set key work for a festival without an announced lineup.
  if (lineup.length === 0) return {};
  const setsByKey = new Map<string, string[]>();
  const existingIds = new Set<string>();
  for (const day of days) {
    for (const set of day.sets ?? []) {
      existingIds.add(set.id);
      const key = setKey(set, separator);
      if (key) setsByKey.set(key, [...(setsByKey.get(key) ?? []), set.id]);
    }
  }
  const cover: Record<string, LineupCover> = {};
  for (const entry of lineup) {
    const ids = new Set<string>(setsByKey.get(entryKey(entry)) ?? []);
    for (const id of entry.linkedSetIds ?? []) if (existingIds.has(id)) ids.add(id);
    const setIds = [...ids];
    const state: LineupState =
      entry.status === 'cancelled' ? 'cancelled' : setIds.length > 0 ? 'scheduled' : 'announced';
    cover[entry.id] = { setIds, state, dayIndex: entryDayIndex(entry, days) };
  }
  return cover;
}

interface CandidateSet {
  setId: string;
  /** Index into `days`. */
  dayIndex: number;
  names: string[];
}

/**
 * Sets that share at least one artist name key with the entry, whether or not they cover it: the list
 * "Matches set..." offers. An act announced as "A b2b B" that plays two solo sets shows both solo sets.
 */
export function matchCandidateSets(
  entry: Pick<LineupEntry, 'artists'>,
  days: CoverDay[],
  separator: string,
): CandidateSet[] {
  const wanted = new Set(entry.artists.map((artist) => lineupNameKey(artist.name)));
  return days.flatMap((day, dayIndex) =>
    (day.sets ?? []).flatMap((set) => {
      const names = setNames(set, separator);
      return names.some((name) => wanted.has(lineupNameKey(name))) ? [{ setId: set.id, dayIndex, names }] : [];
    }),
  );
}

const SAMPLE = 3;
const nameList = (names: string[]) =>
  names.length > SAMPLE ? `${names.slice(0, SAMPLE).join(', ')} and ${names.length - SAMPLE} more` : names.join(', ');

/** The poster name, or the artists joined with the festival's B2B separator. */
export function lineupEntryName(entry: Pick<LineupEntry, 'displayName' | 'artists'>, separator?: string): string {
  return entry.displayName || (entry.artists ?? []).map((artist) => artist.name).join(` ${separator || 'b2b'} `);
}

/**
 * Heads-up lines for the save summary, computed on the form state. `savedDays` are the days as
 * last saved; with them the check also names acts that this save unschedules by removing a set.
 */
export function lineupNotices(
  lineup: LineupEntry[],
  days: (CoverDay & { label?: string })[],
  separator: string,
  savedDays?: CoverDay[],
): string[] {
  const notices: string[] = [];
  const entryName = (e: LineupEntry) => lineupEntryName(e, separator);
  const cover = coverLineup(lineup, days, separator);
  const unmatched = lineup.filter((e) => cover[e.id]!.state === 'announced');
  const anySets = days.some((d) => (d.sets ?? []).length > 0);
  if (anySets && unmatched.length > 0) {
    notices.push(
      `${unmatched.length} announced ${unmatched.length === 1 ? 'act has' : 'acts have'} no matching set: ${nameList(unmatched.map(entryName))}. Fix the spelling, or link the set by hand.`,
    );
  }
  if (savedDays) {
    const before = coverLineup(lineup, savedDays, separator);
    const lost = lineup.filter((e) => before[e.id]!.state === 'scheduled' && cover[e.id]!.state === 'announced');
    if (lost.length > 0) notices.push(`This save removes the set for ${nameList(lost.map(entryName))}. They go back to "Announced".`);
  }
  for (const entry of lineup) {
    const c = cover[entry.id]!;
    if (entry.status !== 'cancelled' || c.setIds.length === 0) continue;
    const label = days.find((d) => (d.sets ?? []).some((s) => c.setIds.includes(s.id)))?.label;
    notices.push(`${entryName(entry)} is cancelled but still has ${c.setIds.length} ${c.setIds.length === 1 ? 'set' : 'sets'}${label ? ` on ${label}` : ''}.`);
  }
  return notices;
}
