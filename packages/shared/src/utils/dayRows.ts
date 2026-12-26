/**
 * dayRows.ts: the words of a set in a list (SetRow, TimeRow, PickMark) and of the lead (NextLead), the same on web and
 * phone. Pure. Import it by its own path (`@festie/shared/utils/dayRows`); it is not in the barrel, so the start of the
 * web app never loads it.
 */
import { PRIORITY_SYMBOLS } from '../constants/config';
import { COPY } from '../constants/copy';
import { DAY_COPY } from '../constants/dayCopy';
import type { FestivalDay, FestivalSet, Priority } from '../types/domain';
import { artistDisplayName, formatTimeCompact, formatTimeParts } from './format';
import { timingLine, type Timing } from './guideWords';
import type { NextLead } from './nextLead';
import { formatSetTimeRange, spokenSetTimeRange } from './scheduleFormat';
import { isAfterMidnight } from './setStatus';

const facts = (parts: (string | false | null | undefined)[]): string => parts.filter(Boolean).join(', ');

/* ---------- a row ---------- */
export interface RowWords {
  name: string;
  /** "6–6:45 PM, Main Stage". Empty when neither the time nor the stage is known. */
  line: string;
  /** The name and the line for a screen reader. */
  spoken: string;
}

interface RowWordOptions {
  stageName?: string | null;
  /** The festival's B2B separator. */
  separator?: string;
  /** "Fri", in a list that mixes days. */
  day?: string;
  /** The festival days. With them a set after midnight says "late", because it stands under the day before. */
  days?: ReadonlyArray<Pick<FestivalDay, 'date'>>;
  locale?: string;
}

function rowWords(set: FestivalSet, time: string, { stageName, separator, day, days }: RowWordOptions): RowWords {
  const name = artistDisplayName(set, separator);
  const late = days !== undefined && isAfterMidnight(set, days);
  const when = [day, time].filter(Boolean).join(' ');
  return {
    name,
    line: facts([when, stageName, late && COPY.scheduleLabels.lateNight.toLowerCase()]),
    spoken: facts([name, [day, spokenSetTimeRange(set)].filter(Boolean).join(' '), stageName, late && 'after midnight']),
  };
}

/** The words of a SetRow: "Kilo", "6–6:45 PM, Main Stage". */
export const setRowWords = (set: FestivalSet, o: RowWordOptions = {}): RowWords => rowWords(set, formatSetTimeRange(set, o.locale), o);

/** A start time in its two lines: "2:00" and "PM". The second is empty on a 24-hour clock. */
export interface RowTime {
  time: string;
  period: string;
}

/** The words of a TimeRow. The start stands in its own column, so the line has only the end: "Until 6:45 PM, Main Stage". */
export function timeRowWords(set: FestivalSet, o: RowWordOptions = {}): RowWords & { time: RowTime } {
  const until = set.startTime && set.endTime ? `Until ${formatTimeCompact(set.endTime, o.locale)}` : '';
  return { ...rowWords(set, until, o), time: formatTimeParts(set.startTime, o.locale) };
}

/** The clash of a row. A badge of clashBadgeBySetId() fits. */
export interface RowClash {
  otherName: string;
  /** 0 for a tight change. */
  overlapMinutes: number;
  /** Other sets that clash too. */
  more: number;
  tight: boolean;
}

/** "Papa", or "Papa and 1 more". */
export const clashWith = ({ otherName, more }: RowClash): string => (more > 0 ? `${otherName} and ${more} more` : otherName);

/** "40 min clash with Papa and 1 more", or "Tight change with Gamma". */
export const clashLine = (c: RowClash): string =>
  c.tight ? `${COPY.clash.tight} with ${clashWith(c)}` : DAY_COPY.clash(c.overlapMinutes, c.otherName, c.more);

/** What the button of a whole row says: name, time and stage, then your pick, the clash and what stands below. */
export const rowLabel = (o: { spoken: string; pick?: Priority | null; clash?: RowClash | null; childrenSpoken?: string }): string =>
  facts([o.spoken, o.pick && `your pick: ${PRIORITY_SYMBOLS[o.pick].short}`, o.clash && clashLine(o.clash), o.childrenSpoken]);

/* ---------- the pick ---------- */
/** Where a pick is on its way to the server. Null or missing: it is there. */
export type PickSyncState = 'saving' | 'queued' | 'failed';

const SYNC_WORDS: Record<PickSyncState, string> = { saving: 'saving', queued: 'waiting to sync', failed: 'not saved' };

/** The pick of a row, for SetRow and TimeRow. */
export interface RowPick {
  current: Priority | null | undefined;
  /** Null takes the pick away. Without it the pick is shown, not offered: a finished festival, or another person's list. */
  onPick?: (next: Priority | null) => void;
  sync?: PickSyncState | null;
  /** Sends a failed pick again. */
  onRetry?: () => void;
  /** False under a heading that already says Must, Want or Maybe. Only for a pick that is shown and not offered. */
  word?: boolean;
}

/** "Kilo, your pick: Want. Change", or "Pick Kilo". */
export function pickMarkLabel(name: string, { current, sync }: Pick<RowPick, 'current' | 'sync'>): string {
  const state = sync ? `, ${SYNC_WORDS[sync]}` : '';
  return current ? `${name}, your pick: ${PRIORITY_SYMBOLS[current].short}${state}. Change` : `Pick ${name}${state}`;
}

/* ---------- the lead ---------- */
export interface LeadWords {
  /** Not a minute to spare any more. */
  leaveNow: boolean;
  /** "There by about 6:33 PM. Kilo starts 7:10 PM". Null without a recent position. */
  timing: string | null;
  /** The whole block as one button. */
  spoken: string;
}

/** `timing` is setTiming() from your position to the stage. `clock` writes an instant in the festival zone. */
export function leadWords(
  lead: Pick<NextLead, 'label' | 'set' | 'big'>,
  o: { name: string; stageName?: string | null; timing?: Timing | null; clock: (ms: number) => string },
): LeadWords {
  const { start, end } = lead.set;
  const { timing } = o;
  const leaveNow = !!timing && timing.state !== 'on' && timing.thereMs >= start;
  return {
    leaveNow,
    timing: timing ? timingLine({ artist: o.name, startMs: start, endMs: end }, timing, o.clock) : null,
    spoken: `${lead.label}: ${facts([o.stageName ? `${o.name} at ${o.stageName}` : o.name, lead.big, leaveNow && 'leave now'])}. Open Now and Next.`,
  };
}
