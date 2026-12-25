import type { FestivalDay, FestivalSet, Priority, Stage } from '../types/domain';
import { clothPath } from '../brand/cloth';
import { PRIORITY_LABEL } from '../constants/config';
import { colors } from '../tokens/colors';
import { colorsDaylight } from '../tokens/colorsDaylight';
import { POSTER } from '../tokens/poster';
import { PRIORITY_WEIGHT } from './crewNudges';
import { dayPosterInput, type PosterInput } from './dayPoster';
import { posterBand } from './festivalTint';
import { artistDisplayName, formatTime } from './format';
import type { LockscreenMode } from './lockscreen';
import { inkOn, stageMark, wordWidthU, wrapArtist } from './lockscreenModel';
import { byStartTime, formatDayChip } from './scheduleFormat';
import { getSetTimeBounds } from './setStatus';

export type ScheduleImageFormat = 'story' | 'lockscreen' | 'print';
/** The shapes ScheduleImagePoster draws. The lock screen has its own model and poster (lockscreenModel.ts). */
export type SchedulePosterFormat = Exclude<ScheduleImageFormat, 'lockscreen'>;

export const SCHEDULE_IMAGE_LAYOUT: Record<ScheduleImageFormat, { width: number; height: number; maxRows: number }> = {
  story: { width: 1080, height: 1920, maxRows: 12 },
  lockscreen: { width: 1080, height: 2340, maxRows: 9 },
  // A4 portrait at 150 dpi.
  print: { width: 1240, height: 1754, maxRows: 24 },
};

interface ScheduleImageRow {
  setId: string;
  time: string;
  endTime: string;
  artist: string;
  stage: string;
  stageColor: string | null;
  priority: Priority;
}

export interface ScheduleImageModel {
  festivalName: string;
  dayLabel: string;
  /** The two title lines on the cloth: 'Saturday', then 'EDC Orlando 2026 · Nov 7'. */
  title: string;
  subtitle: string;
  rows: ScheduleImageRow[];
  hiddenCount: number;
  tbaCount: number;
  footer: string;
  /** The whole day for `onePoster` (dayPoster.ts), which draws the picture and drops rows only when they do not fit. */
  poster: PosterInput;
}

const HHMM = /^\d{1,2}:\d{2}$/;
const COLOR = /^#[0-9a-fA-F]{3,8}$/;

const hasStart = (set: FestivalSet) => HHMM.test(set.startTime ?? '');

function footerText(hiddenCount: number, tbaCount: number): string {
  const parts: string[] = [];
  if (hiddenCount > 0) parts.push(`+${hiddenCount} more ${hiddenCount === 1 ? 'pick' : 'picks'} in Festie`);
  if (tbaCount > 0) parts.push(`+${tbaCount} with no set time yet`);
  parts.push('festie.us');
  return parts.join(' · ');
}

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
  const tbaCount = picked.length - timed.length;
  const { width, height, maxRows } = SCHEDULE_IMAGE_LAYOUT[format];
  const kept = [...timed]
    .sort((a, b) => PRIORITY_WEIGHT[picks![b.id]!] - PRIORITY_WEIGHT[picks![a.id]!] || byStartTime(a, b))
    .slice(0, maxRows)
    .sort(byStartTime);
  const hiddenCount = timed.length - kept.length;
  const stageById = new Map(stages.map((s) => [s.id, s]));

  const rows = kept.map((set): ScheduleImageRow => {
    const stage = stageById.get(set.stageId);
    return {
      setId: set.id,
      time: formatTime(set.startTime),
      endTime: formatTime(set.endTime),
      artist: artistDisplayName(set, festival.b2bSeparator),
      stage: stage?.name ?? '',
      stageColor: stage?.color && COLOR.test(stage.color) ? stage.color : null,
      priority: picks![set.id]!,
    };
  });

  const day = days[dayIndex];
  const chip = day ? formatDayChip(day) : null;
  const title = chip?.label ?? `Day ${dayIndex + 1}`;
  const withDate = (text: string) => (chip?.date ? `${text} · ${chip.date}` : text);
  return {
    festivalName: festival.name,
    dayLabel: withDate(title),
    title,
    subtitle: withDate(festival.name),
    rows,
    hiddenCount,
    tbaCount,
    footer: footerText(hiddenCount, tbaCount),
    poster: dayPosterInput({ format, width, height, festival, stages, day, dayIndex, sets: timed, picks, owner, untimed: tbaCount }),
  };
}

const PAD_RIGHT = 64;
const BAR_WIDTH = 12;
const COLUMN_GAP = 24;
/** Kept free under the rows for the footer, which can take two lines. */
const FOOTER_RESERVE = 164;
/** The pole starts above the picture, so only its foot is seen. */
const POLE_TOP = -20;

const FRAME = {
  story: {
    left: 150, titleTop: 204, rowsTop: 486, maxRowGap: 38,
    cloth: { x: 132, y: POLE_TOP, pole: 60, foot: 490, drop: 180, t: 262, a: 50 },
    theme: 'dark', palette: colors, ground: POSTER.colors.ground, rule: null,
  },
  // Dark ink on white paper: a dark page costs a home printer most of a cartridge.
  print: {
    left: 176, titleTop: 98, rowsTop: 392, maxRowGap: 24,
    cloth: { x: 150, y: POLE_TOP, pole: 60, foot: 392, drop: 84, t: 236, a: 44 },
    theme: 'light', palette: colorsDaylight, ground: colorsDaylight.bg.card, rule: colorsDaylight.border.light,
  },
} as const;

/** Text sizes at scale 1. Over TIGHT_ABOVE rows (print only) the stage and priority follow the name in its line. */
const ROW_SIZE = { name: 46, longName: 34, detail: 34, time: 40, timeWidth: 206, minHeight: 96, inline: false };
const TIGHT_ROW_SIZE = { name: 32, longName: 32, detail: 28, time: 32, timeWidth: 170, minHeight: 44, inline: true };
const TIGHT_ABOVE = 14;
/** A short day draws larger, so it still fills the page. */
const FEW_ROWS = 7;
const FEW_SCALE = 1.25;
const FEW_GAP_SCALE = 1.6;
/** Far below what a full page of long names needs; it only ends the search. */
const MIN_SCALE = 0.3;
const NAME_LINE = 1.1;
const DETAIL_LINE = 1.2;
/** The width table is made for a bold display face; the regular weight of the stage name runs this much narrower. */
const DETAIL_FIT = 0.87;
const ROW_PAD = 4;

interface TextSize {
  size: number;
  line: number;
}
const textSize = (size: number, ratio: number): TextSize => ({ size, line: Math.round(size * ratio) });

export interface SchedulePosterRow {
  setId: string;
  time: string;
  /** The whole act name, with a newline at each line break, so both apps break it at the same words. */
  name: string;
  nameText: TextSize;
  /** 'Kinetic Field · ', drawn before the priority. Empty when the set has no stage. */
  stage: string;
  priority: string;
  detailText: TextSize;
  /** The stage and priority continue the last line of the name instead of taking their own line. */
  inline: boolean;
  /** From the top of the poster. */
  top: number;
  height: number;
  barHeight: number;
  barColor: string;
  priorityColor: string;
}

/** Largest whole size up to `max` at which `text` fits `width` on one line, never below `min`. */
const oneLineSize = (text: string, max: number, min: number, width: number) =>
  Math.max(min, Math.min(max, Math.floor(width / wordWidthU(text, 1))));

function fitRow(row: ScheduleImageRow, spec: typeof ROW_SIZE, scale: number, rowWidth: number) {
  const width = rowWidth - BAR_WIDTH - 2 * COLUMN_GAP - spec.timeWidth * scale;
  const px = (size: number) => Math.floor(size * scale);
  let size = oneLineSize(row.artist, px(spec.name), 0, width);
  if (size < Math.min(px(spec.longName), spec.longName)) size = px(spec.longName);
  let lines = wrapArtist(row.artist, size, width);
  // On a short day a long name gives back the extra size before it takes a third line.
  while (lines.length > 2 && size > spec.longName) lines = wrapArtist(row.artist, --size, width);
  const stage = row.stage && `${row.stage} · `;
  const priority = PRIORITY_LABEL[row.priority];
  const nameText = textSize(size, NAME_LINE);
  const detailText = textSize(Math.min(px(spec.detail), size), DETAIL_LINE);
  const detailFit = detailText.size * DETAIL_FIT;
  const inline = spec.inline && wordWidthU(`${lines.at(-1)} `, size) + wordWidthU(stage + priority, detailFit) <= width;
  const detailLines = inline ? 0 : wrapArtist(stage + priority, detailFit, width).length;
  const height = Math.max(
    Math.ceil(spec.minHeight * scale),
    lines.length * nameText.line + detailLines * detailText.line + ROW_PAD,
  );
  return { name: lines.join('\n'), nameText, stage, priority, detailText, inline, height };
}

/** Fits all rows into `room` at one shared scale, the largest that works, and shares out part of what is left as `gap`. */
function fitRows(rows: ScheduleImageRow[], rowWidth: number, room: number, maxGap: number) {
  const spec = rows.length > TIGHT_ABOVE ? TIGHT_ROW_SIZE : ROW_SIZE;
  const few = rows.length <= FEW_ROWS;
  let scale = few ? FEW_SCALE : 1;
  let fitted = rows.map((row) => fitRow(row, spec, scale, rowWidth));
  const used = () => fitted.reduce((sum, row) => sum + row.height, 0);
  while (used() > room && scale > MIN_SCALE) {
    scale -= 0.01;
    fitted = rows.map((row) => fitRow(row, spec, scale, rowWidth));
  }
  const spare = (room - used()) / Math.max(1, rows.length);
  const gap = Math.max(0, Math.floor(Math.min(maxGap * (few ? FEW_GAP_SCALE : 1), spare)));
  const time = { width: Math.floor(spec.timeWidth * scale), ...textSize(Math.floor(spec.time * scale), NAME_LINE) };
  return { fitted, gap, time };
}

/** Every size, colour and position of the picks poster in image px, so web and mobile draw the same picture. */
export function schedulePosterLayout(model: ScheduleImageModel, format: SchedulePosterFormat) {
  const { width, height } = SCHEDULE_IMAGE_LAYOUT[format];
  const { left, titleTop, rowsTop, maxRowGap, cloth, theme, palette, ground, rule } = FRAME[format];
  const rowWidth = width - left - PAD_RIGHT;
  const { fitted, gap, time: timeText } = fitRows(model.rows, rowWidth, height - rowsTop - FOOTER_RESERVE, maxRowGap);

  let top = rowsTop;
  const rows = fitted.map((fit, i): SchedulePosterRow => {
    const { setId, time, stageColor, priority } = model.rows[i]!;
    const row = {
      ...fit,
      setId,
      time,
      top,
      height: fit.height + gap,
      barHeight: Math.round((fit.height + gap) * 0.68),
      barColor: stageMark(stageColor ?? POSTER.colors.rail, theme),
      priorityColor: palette.priority[priority === 'want-to-see' ? 'want' : priority],
    };
    top += row.height;
    return row;
  });

  const clothColor = posterBand(model.festivalName).colour;
  return {
    width,
    height,
    ground,
    rule,
    palette,
    ink: palette.text.primary,
    muted: palette.text.secondary,
    cloth: {
      path: clothPath({ ...cloth, w: width * 1.02 }),
      height: cloth.y + cloth.foot,
      color: clothColor,
      ink: inkOn(clothColor),
    },
    left,
    rowWidth,
    title: { top: titleTop, ...textSize(oneLineSize(model.title, 100, 48, rowWidth), NAME_LINE) },
    subtitle: textSize(oneLineSize(model.subtitle, 42, 34, rowWidth), DETAIL_LINE),
    rows,
    columnGap: COLUMN_GAP,
    barWidth: BAR_WIDTH,
    time: timeText,
    footer: { bottom: 40, height: 84, gap: 30, nameHeight: 72, ...textSize(34, DETAIL_LINE) },
  };
}

/**
 * The selected day when it has something to show, else the first day that does; null when none does.
 * Picks and crew need a timed pick. Full and stages need a timed set.
 * With `nowMs`, a picks or crew day whose timed picks have all ended gives way to the next day with picks.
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
  if (!withTimedSets.has(args.selectedDay)) return sorted.length ? sorted[0]! : null;
  if (!needsPick || args.nowMs == null) return args.selectedDay;
  const now = args.nowMs;
  const ended = (day: number) =>
    shown
      .filter((s) => (s.dayIndex ?? 0) === day)
      .every((s) => {
        const bounds = getSetTimeBounds(s, args.days, args.timeZone);
        return bounds != null && bounds.endMs <= now;
      });
  if (!ended(args.selectedDay)) return args.selectedDay;
  return sorted.find((d) => d > args.selectedDay && !ended(d)) ?? args.selectedDay;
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
