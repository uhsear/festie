import type { Festival, FestivalSet, Priority } from '../types/domain';
import type { SharedPicksPayload } from '../services/sharedPicks';
import { isApiClientError, mapErrorToUserMessage } from '../services/errors';
import { PRIORITY_WEIGHT } from './crewNudges';
import { festivalStatus } from './festivalTime';
import { artistDisplayName, formatTime } from './format';
import { byStartTime, formatDayChip } from './scheduleFormat';

const TOKEN = /^[A-Za-z0-9_-]{1,100}$/;
// Same character rule as USERNAME_RE in authValidation: single spaces between words.
const VANITY = /^u\/(?=.{1,30}$)[A-Za-z0-9_-]+( [A-Za-z0-9_-]+)*$/;
const COLOR = /^#[0-9a-fA-F]{3,8}$/;

/** Validates the `from` value of a friend-picks link: a share token, or `u/<username>`. */
export function parseSharedPicksRef(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim();
  if (VANITY.test(v)) return `u/${v.slice(2).toLowerCase()}`;
  return TOKEN.test(v) ? v : null;
}

/** True once the festival of the link is over, whichever one is selected. The payload has no time zone, so the festival list gives it. */
export function isSharedPicksFestivalOver(
  payload: SharedPicksPayload,
  festivals: readonly Festival[],
  now: Date = new Date(),
): boolean {
  const linked = festivals.find((f) => f.id === payload.festivalId) ?? {};
  return festivalStatus(linked, payload.festival.days, now) === 'past';
}

type CompareBucket = 'both' | 'theirs' | 'mine';
export interface ComparedSet {
  setId: string;
  artist: string;
  stage: string;
  stageColor: string | null;
  dayIndex: number;
  dayLabel: string;
  time: string;
  theirs?: Priority;
  mine?: Priority;
  bucket: CompareBucket;
  addable: boolean;
}
interface SharedPicksComparison {
  days: Array<{ dayIndex: number; label: string; rows: ComparedSet[] }>;
  counts: { both: number; theirsOnly: number; mineOnly: number };
  missing: number;
}

export function compareSharedPicks(
  payload: SharedPicksPayload,
  mine: Record<string, Priority> | undefined,
): SharedPicksComparison {
  const theirs = payload.picks;
  const stages = new Map(payload.festival.stages.map((s) => [s.id, s]));
  const sep = payload.festival.b2bSeparator ?? undefined;
  const counts = { both: 0, theirsOnly: 0, mineOnly: 0 };
  const seen = new Set<string>();
  const days: SharedPicksComparison['days'] = [];

  payload.festival.days.forEach((day, dayIndex) => {
    const label = formatDayChip({ date: day.date ?? '', label: day.label }).label;
    const entries: Array<{ set: FestivalSet; row: ComparedSet }> = [];
    for (const set of day.sets) {
      const t = theirs[set.id];
      const m = mine?.[set.id];
      if (!t && !m) continue;
      seen.add(set.id);
      const bucket: CompareBucket = t && m ? 'both' : t ? 'theirs' : 'mine';
      if (bucket === 'both') counts.both++;
      else if (bucket === 'theirs') counts.theirsOnly++;
      else counts.mineOnly++;
      const stage = stages.get(set.stageId);
      entries.push({
        set,
        row: {
          setId: set.id,
          artist: artistDisplayName(set, sep),
          stage: stage?.name ?? '',
          stageColor: stage?.color && COLOR.test(stage.color) ? stage.color : null,
          dayIndex,
          dayLabel: label,
          time: set.startTime ? formatTime(set.startTime) : 'TBA',
          theirs: t,
          mine: m,
          bucket,
          addable: !!t && (!m || PRIORITY_WEIGHT[m] < PRIORITY_WEIGHT[t]),
        },
      });
    }
    if (!entries.length) return;
    entries.sort((a, b) => byStartTime(a.set, b.set));
    days.push({ dayIndex, label, rows: entries.map((e) => e.row) });
  });

  const missing = Object.keys(theirs).filter((id) => !seen.has(id)).length;
  return { days, counts, missing };
}

/** Their Must See picks start ticked. */
export function defaultSharedPickTicks(comparison: SharedPicksComparison | null): Set<string> {
  return new Set(
    (comparison?.days ?? []).flatMap((d) => d.rows.filter((r) => r.addable && r.theirs === 'must').map((r) => r.setId)),
  );
}

export const SHARED_PICKS_BAD_LINK = "This link can't be read. Ask your friend to send it again.";

const isDeadLink = (err: unknown) => isApiClientError(err) && err.status === 404;
const isBadLink = (err: unknown) => isApiClientError(err) && err.status === 0 && err.code === 'INVALID_INPUT';

export function sharedPicksErrorText(err: unknown): string {
  if (isDeadLink(err)) return 'This link no longer works. Ask your friend for a new one.';
  if (isBadLink(err)) return SHARED_PICKS_BAD_LINK;
  if (isApiClientError(err) && err.status === 0) return 'Connect to the internet to see these picks.';
  return mapErrorToUserMessage(err);
}

/** A bad or dead link never fixes itself; offline and generic failures can. */
export function isSharedPicksRetryable(err: unknown): boolean {
  return !isDeadLink(err) && !isBadLink(err);
}

export function planSharedPicksAdd(
  comparison: SharedPicksComparison,
  selected: ReadonlySet<string>,
): { byPriority: Partial<Record<Priority, string[]>>; previous: Record<string, Priority | undefined>; total: number } {
  const byPriority: Partial<Record<Priority, string[]>> = {};
  const previous: Record<string, Priority | undefined> = {};
  let total = 0;
  for (const day of comparison.days) {
    for (const row of day.rows) {
      if (!row.addable || !row.theirs || !selected.has(row.setId)) continue;
      (byPriority[row.theirs] ??= []).push(row.setId);
      previous[row.setId] = row.mine;
      total++;
    }
  }
  return { byPriority, previous, total };
}
