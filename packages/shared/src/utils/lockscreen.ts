import type { FestieIconName } from '../brand/icons';
import type { PrioritySymbolKey } from '../constants/config';
import type { PosterModel } from './dayPoster';
import type { CrewOverlap, FestivalDay, FestivalSet, Priority, Stage } from '../types/domain';

/**
 * Lock-screen schedule wallpaper layout model. Pure: no DOM, no React Native.
 * Every position and size is in `u` (1u = 1% of image width), so a renderer
 * multiplies by `width / 100` and draws absolutely positioned boxes. `y` values
 * are measured from the top of the image.
 */

export type LockscreenMode = 'picks' | 'full' | 'stages' | 'crew';
export type LockscreenTheme = 'dark' | 'light';
export type LockscreenTier = 'XL' | 'L' | 'M' | 'S';
/** Where the lock-screen clock ends: 'big' is the tall iOS clock, 'widgets' a big clock plus a widget row. */
export type LockscreenClock = 'normal' | 'big' | 'widgets';
export type LockscreenCanvas = 'lockscreen' | 'poster';
/** 'poster' (named Flag in both apps) flies the festival's flag behind the clock; layout and safe zones are the same. */
export type LockscreenStyle = 'standard' | 'poster';

interface LockscreenPreset {
  id: string;
  label: string;
  width: number;
  height: number;
}

export interface LockscreenInput {
  festival: { name: string; b2bSeparator?: string };
  sets: FestivalSet[];
  stages: Stage[];
  days: FestivalDay[];
  picks: Record<string, Priority> | undefined;
  /** A festival day index, or 'all' for every day that has something to show. */
  dayIndex: number | 'all';
  mode: LockscreenMode;
  /** Modes picks and crew: priorities to keep. Empty or omitted keeps all. */
  priorities?: Priority[];
  /** Mode stages: stage ids to show; null or omitted = all stages. */
  stageIds?: string[] | null;
  /** Mode crew: from crewStore.crewOverlap. */
  crewOverlap?: Record<string, CrewOverlap>;
  /**
   * Mode crew: true once crewOverlap has loaded for this crew. An empty overlap is also the
   * store's initial value, so rows are marked "solo" only when this is true.
   */
  crewLoaded?: boolean;
  /** The signed-in user's id, so crew initials skip them. */
  selfUserId?: string;
  theme: LockscreenTheme;
  /** Default 'standard'. */
  style?: LockscreenStyle;
  width: number;
  height: number;
  /** "Big iOS clock": content starts at 0.45 instead of 0.38. Ignored when `clock` is set. */
  tallClock?: boolean;
  /** Clock height: 'normal' starts content at 0.38, 'big' at 0.45, 'widgets' at 0.50. Omitted: `tallClock` decides. */
  clock?: LockscreenClock;
  /**
   * "From now": drop sets that have ended by this instant (epoch ms), using getSetTimeBounds
   * with `days` and `timeZone`. Omitted keeps every set.
   */
  fromMs?: number;
  /** Festival IANA zone for `fromMs`; omitted uses the device-local frame. */
  timeZone?: string;
  /** Grid modes: default true; false splits long days. */
  onePage?: boolean;
  /** 'poster' drops the clock gap and the flag: same phone size, the grid starts at POSTER_TOP_U. Default 'lockscreen'. */
  canvas?: LockscreenCanvas;
  savedAt: Date;
}

export interface LockscreenPalette {
  text: string;
  text2: string;
  muted: string;
  surface: string;
  border: string;
  must: string;
  want: string;
  maybe: string;
  /** Clash label and bracket colour. Neutral: never the Maybe or a stage orange. */
  clash: string;
}

interface LockscreenBackground {
  color: string;
  /** Light theme: white sheet from `topU` down; the area above stays `color`. */
  sheet: { color: string; topU: number; radiusU: number } | null;
  /** The festival-hue band across the top edge, `heightU` tall, on both themes. Null under the flag, which has the hue. */
  band: { color: string; heightU: number } | null;
}

export interface LockscreenHeader {
  /** "FRIDAY" */
  day: string;
  /** Font size in u, shrunk to fit the width. */
  daySizeU: number;
  /** "1/2" when more than one image, else null. */
  pageChip: string | null;
  /**
   * "EDC Orlando · Nov 6", shortened to "Nov 6" or "" when the line is too long. Renderers draw
   * metaTop, " · " and metaBottom on one line.
   */
  metaTop: string;
  /** "My picks · 9", with " · to 7 PM" appended on a split series. */
  metaBottom: string;
  /** Font size in u for the one meta line. */
  metaSizeU: number;
  y: number;
  height: number;
}

interface LockscreenCrewMarks {
  /** Up to 3 initials. */
  initials: string[];
  /** Further members beyond the shown initials. */
  more: number;
  /** True when nobody else picked the set. */
  solo: boolean;
}

export interface LockscreenListRow {
  setId: string;
  /** "7:00" and "PM" */
  time: string;
  period: string;
  /** "to 7:00 PM" */
  until: string;
  /** Display name without a trailing set tag. */
  artist: string;
  /** Wrapped artist lines, as the renderer must draw them. */
  artistLines: string[];
  /** Artist font size in u for this row: the page size, or smaller for a long name. */
  artistSizeU: number;
  /** Artist colour by priority (Maybe is softer). */
  artistColor: string;
  /** Priority glyph colour; colour only on the must star. Null when no priority. */
  glyphColor: string | null;
  /** "Sunset Set" from "Alesso (Sunset Set)"; null when none or (tiers M, S) when it does not fit after the name. */
  tag: string | null;
  /** True when the start time equals the row above on this image: renderers leave the time blank. */
  timeRepeat: boolean;
  /** Rows whose sets overlap share a group number; null when the set clashes with no other row. */
  clashGroup: number | null;
  stage: string;
  /** Short stage name for the tier M and S chip. */
  stageShort: string;
  stageText: string;
  stageMark: string;
  /** Chip text colour: higher contrast of near-black or white on stageMark. */
  ink: string;
  /** Null only for crew-mode rows the user did not pick. */
  priority: Priority | null;
  /** "↔ Matthias" (or "↔ Matthias +1"), drawn in XL/L; tiers M and S show the clash bracket only. Null when none. */
  clash: { label: string; short: 'clash' } | null;
  crew: LockscreenCrewMarks | null;
  y: number;
  height: number;
}

export interface LockscreenListPage {
  kind: 'list';
  tier: LockscreenTier;
  artistSizeU: number;
  timeSizeU: number;
  /** "PM" size in u. */
  periodSizeU: number;
  /** Stage chip text size in u (tiers M and S). */
  chipSizeU: number;
  /** Column positions in u. Marks (priority glyph, crew) anchor to the right edge, `100 - sideU`. */
  layout: { barX: number; timeX: number; timeWidth: number; chipX: number | null; chipWidth: number; artistX: number; artistWidth: number };
  rows: LockscreenListRow[];
  /** Clash brackets: a thin bar at `x` beside each run of overlapping rows. */
  clashSpans: Array<{ x: number; y: number; width: number; height: number }>;
  /** Index of the row the "AFTER MIDNIGHT" divider sits above, or null. */
  divider: { beforeIndex: number; y: number; label: string } | null;
}

interface LockscreenGridColumn {
  stageId: string;
  name: string;
  short: string;
  x: number;
  width: number;
  text: string;
  mark: string;
}

export interface LockscreenGridBlock {
  setId: string;
  stageId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** "7:00" style start label. */
  time: string;
  artist: string;
  /** Artist font size in u after fitting. */
  artistSizeU: number;
  /** Text box the model measured with: renderers draw the lines inside it. */
  textX: number;
  textWidth: number;
  /** Top and bottom inner padding of the block. Short blocks use less so a shrunk name still fits. */
  textPadU: number;
  /** 'full' draws the name; 'note' draws only the footnote marker, and the page `notes` list the name. */
  textMode: 'full' | 'note';
  /** Wrapped artist lines (a word wider than the line breaks with a hyphen); the marker alone in 'note' mode. */
  artistLines: string[];
  /** Footnote marker number, or null when the full name is drawn. */
  note: number | null;
  /** Draw the start time line above the name. */
  timeShown: boolean;
  /** Modes with 1-2 columns: time goes inline after the name, e.g. "1-2:25"; the lines already include it. */
  inlineTime: string | null;
  priority: Priority | null;
  picked: boolean;
  /** Fill: stage mark colour when picked, palette surface otherwise. */
  fill: string;
  /** Left edge stripe colour (stage mark). */
  edge: string;
  ink: string;
  /** Sunlight picked blocks add an ink outline; null otherwise. */
  outline: string | null;
  /** Must-see: inset ring in the text colour. */
  ring: boolean;
  /** Set started before this image's first hour: draw "↑ 4:30 Joshwa", square top corners. */
  carryOver: boolean;
  /** Carry-over label, e.g. "↑ 4:30 Joshwa"; null otherwise. */
  carryLabel: string | null;
}

/** One legend entry: a pick mark, or the small square of a picked block, and its word. */
export interface LockscreenLegendItem {
  mark: PrioritySymbolKey | 'square';
  word: string;
}

export interface LockscreenGridPage {
  kind: 'grid';
  columns: LockscreenGridColumn[];
  gutterWidth: number;
  /** Festival-day minutes of the first and last hour line. */
  startMinute: number;
  endMinute: number;
  hourU: number;
  /** Top of the stage header row, and top of the hour axis. */
  headerY: number;
  gridY: number;
  hours: { label: string; y: number; dashed: boolean }[];
  blocks: LockscreenGridBlock[];
  legend: LockscreenLegendItem[];
  /** False when no set on this image is picked: a key to marks that are not there only confuses. */
  showLegend: boolean;
  /**
   * Names that did not fit their block, listed in place of the legend from `legendY`. Each note is wrapped
   * into `lines` (one row of `noteRowU` each) inside its own `x`, `y`, `width` box, in one or two columns.
   */
  notes: Array<{ n: number; text: string; lines: string[]; x: number; y: number; width: number }>;
  noteSizeU: number;
  noteRowU: number;
  /** Right of the hour gutter, so the legend never covers the last hour label. */
  legendX: number;
  legendY: number;
  /** The legend is centred in legendX..legendX + legendWidth, clear of the torch and camera buttons. */
  legendWidth: number;
  /** Grid label size in u: hour labels, stage headers, block times and the legend. */
  labelSizeU: number;
}

/** Flag of the poster style: one path in image pixels. */
export interface LockscreenPosterArt {
  color: string;
  path: string;
}

type LockscreenPage = LockscreenListPage | LockscreenGridPage;

export interface LockscreenPageModel {
  header: LockscreenHeader;
  /**
   * Footer text (at most 33 characters) and whether to draw the Festie mark (dark theme only).
   * Centred in x..x + width, between the torch and camera buttons; `y` is the top of the line.
   */
  footer: { text: string; showMark: boolean; y: number; x: number; width: number; sizeU: number };
  body: LockscreenPage;
  /** Festival day index this image shows. */
  dayIndex: number;
  /** Set ids drawn (not carry-over repeats) on this image. */
  setIds: string[];
}

export interface LockscreenModel {
  width: number;
  height: number;
  /** Image height in u: height / width * 100. */
  heightU: number;
  theme: LockscreenTheme;
  palette: LockscreenPalette;
  background: LockscreenBackground;
  /** Content band in u from the image top. */
  contentTopU: number;
  contentEndU: number;
  sideU: number;
  mode: LockscreenMode;
  style: LockscreenStyle;
  /** Null for the standard style. */
  poster: LockscreenPosterArt | null;
  pages: LockscreenPageModel[];
  /** True when nothing matched the filters. */
  empty: boolean;
}

/** One image of the export: the flag with the head, the rows and the Festie name, and the grid of a full day or of stages. */
export interface LockscreenPicture {
  /** Drawn first. In the grid modes it holds the head strip and the name only. */
  poster: PosterModel;
  /** Drawn on top of `poster`, in the grid modes. Else null. */
  grid: LockscreenGridPage | null;
  /** "Friday", for the file name. */
  day: string;
  /** Festival day index this image shows. */
  dayIndex: number;
  /** Set ids drawn (not carry-over repeats) on this image. */
  setIds: string[];
}

export interface LockscreenPictures {
  width: number;
  height: number;
  theme: LockscreenTheme;
  /** Colours and side margin of the grid. */
  palette: LockscreenPalette;
  sideU: number;
  mode: LockscreenMode;
  pages: LockscreenPicture[];
  /** True when nothing matched the filters. */
  empty: boolean;
}

/** Pick mark sizes in u. The corner mark must stay inside the room buildBlock keeps clear of the name. */
export const LOCKSCREEN_MARK_U = { row: 3.4, time: 2.4, corner: 2.2, legend: 2.4 } as const;

/** The Festie icon of each pick mark, drawn filled. The round-joined stroke in the same colour rounds the corners. */
export const LOCKSCREEN_MARK_ICON = { star: 'must', heart: 'want', circle: 'maybe' } as const satisfies Record<PrioritySymbolKey, FestieIconName>;
export const LOCKSCREEN_MARK_STROKE = 1.75;

export const LOCKSCREEN_PRESETS: readonly LockscreenPreset[] = [
  { id: 'iphone-16-pro-max', label: 'iPhone 16/17 Pro Max', width: 1320, height: 2868 },
  { id: 'iphone-15-pro-max', label: 'iPhone 14/15 Pro Max, 15/16 Plus', width: 1290, height: 2796 },
  { id: 'iphone-14-plus', label: 'iPhone 14 Plus', width: 1284, height: 2778 },
  { id: 'iphone-air', label: 'iPhone Air', width: 1260, height: 2736 },
  { id: 'iphone-16-pro', label: 'iPhone 16 Pro, 17, 17 Pro', width: 1206, height: 2622 },
  { id: 'iphone-15', label: 'iPhone 15, 15 Pro, 16', width: 1179, height: 2556 },
  { id: 'iphone-12', label: 'iPhone 12-14, 16e', width: 1170, height: 2532 },
  { id: 'galaxy-s24', label: 'iPhone 12/13 mini, Galaxy S24', width: 1080, height: 2340 },
  { id: 'pixel-9', label: 'Pixel 9', width: 1080, height: 2424 },
  { id: 'generic', label: 'Other phone (9:19.5)', width: 1290, height: 2796 },
];

/** Fractions of image height. Estimates until measured on devices (spec 7.3). */
export const LOCKSCREEN_ZONES = {
  top: 0.38,
  tallTop: 0.45,
  /** Big iOS 26 clock plus a widget row. */
  widgetsTop: 0.5,
  // The schedule runs past the torch and camera buttons: they are see-through and
  // sit in the bottom corners, and users asked for the whole day on one image.
  contentEnd: 0.92,
  footerEnd: 0.96,
  /** List rows: the time line ends above this, clear of the torch and camera buttons (spec 3.1). */
  cornerSafe: 0.875,
  /** The two ends above for `buildLockscreenPictures`: the last hour label stays above the torch button, over the Festie name. */
  pictureEnd: 0.885,
  pictureCornerSafe: 0.86,
  sidePadU: 6,
} as const;

/** Poster canvas: where the header starts, in u from the image top. */
export const POSTER_TOP_U = 3;

