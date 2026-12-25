import type { FestivalDay, FestivalSet, Priority, Stage } from '../types/domain';
import { dayPosterInput, type PosterInput } from './dayPoster';
import type { LockscreenMode } from './lockscreen';
import { getSetTimeBounds } from './setStatus';

export type ScheduleImageFormat = 'story' | 'lockscreen' | 'print';

export const SCHEDULE_IMAGE_LAYOUT: Record<ScheduleImageFormat, { width: number; height: number }> = {
  story: { width: 1080, height: 1920 },
  lockscreen: { width: 1080, height: 2340 },
  // A4 portrait at 150 dpi.
  print: { width: 1240, height: 1754 },
};

export interface ScheduleImageModel {
  /** 'Saturday · Nov 7' */
  dayLabel: string;
  /** The whole day for `onePoster` (dayPoster.ts), which draws the picture and drops rows only when they do not fit. */
  poster: PosterInput;
}

const HHMM = /^\d{1,2}:\d{2}$/;

const hasStart = (set: FestivalSet) => HHMM.test(set.startTime ?? '');

export function buildScheduleImageModel(args: {
  festival: { name: string; b2bSeparator?: string };
  sets: FestivalSet[];
  stages: Stage[];
  days: FestivalDay[];
  picks: Record<string, Priority> | undefined;
  dayIndex: number;
  format: ScheduleImageFormat;
  /** Display name for "Maya’s picks"; without one the picture says "My picks". */
  owner?: string | null;
}): ScheduleImageModel {
  const { festival, sets, stages, days, picks, dayIndex, format, owner } = args;
  const picked = sets.filter((s) => picks?.[s.id] && s.dayIndex === dayIndex);
  const timed = picked.filter(hasStart);
  const poster = dayPosterInput({
    format, festival, stages, dayIndex, picks, owner,
    ...SCHEDULE_IMAGE_LAYOUT[format],
    day: days[dayIndex],
    sets: timed,
    untimed: picked.length - timed.length,
  });
  return { dayLabel: [poster.day, poster.date].filter(Boolean).join(' · '), poster };
}

/**
 * The selected day when it has something to show, else the first day that does; null when none does.
 * Picks and crew need a timed pick. Full and stages need a timed set.
 * With `nowMs`, picks and crew move on to the next day that is not over when the selected day is empty or has ended.
 * `selectedDay` is a position in `days` (what logicalDayIndexAt returns), matched against set.dayIndex.
 */
export function defaultScheduleImageDay(args: {
  sets: FestivalSet[];
  picks: Record<string, Priority> | undefined;
  selectedDay: number;
  mode?: LockscreenMode;
  days?: FestivalDay[];
  nowMs?: number;
  timeZone?: string;
}): number | null {
  const needsPick = !args.mode || args.mode === 'picks' || args.mode === 'crew';
  const shown = args.sets.filter((s) => (!needsPick || args.picks?.[s.id]) && hasStart(s));
  const withTimedSets = new Set(shown.map((s) => s.dayIndex ?? 0));
  const sorted = [...withTimedSets].sort((a, b) => a - b);
  const empty = !withTimedSets.has(args.selectedDay);
  const first = sorted[0] ?? null;
  if (!needsPick || args.nowMs == null) return empty ? first : args.selectedDay;
  const now = args.nowMs;
  const ended = (day: number) =>
    shown
      .filter((s) => (s.dayIndex ?? 0) === day)
      .every((s) => {
        const bounds = getSetTimeBounds(s, args.days, args.timeZone);
        return bounds != null && bounds.endMs <= now;
      });
  if (!empty && !ended(args.selectedDay)) return args.selectedDay;
  const next = sorted.find((d) => d > args.selectedDay && !ended(d));
  if (next !== undefined) return next;
  return empty ? (sorted.find((d) => !ended(d)) ?? first) : args.selectedDay;
}

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');

export function scheduleImageFilename(festivalName: string, dayLabel: string, format: ScheduleImageFormat): string {
  return `festie-${slug(festivalName)}-${slug(dayLabel)}-${format}.png`;
}
