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
/** Where the lock-screen clock ends: 'big' is the tall iOS clock, 'widgets' a big clock plus a widget row. */
export type LockscreenClock = 'normal' | 'big' | 'widgets';
export type LockscreenCanvas = 'lockscreen' | 'poster';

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
   * store's initial value, so a set says "just you" only when this is true.
   */
  crewLoaded?: boolean;
  /** The signed-in user's id, so crew initials skip them. */
  selfUserId?: string;
  theme: LockscreenTheme;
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
  /** 'poster' drops the clock gap: same phone size, the head starts at POSTER_TOP_U. Grid modes only. Default 'lockscreen'. */
  canvas?: LockscreenCanvas;
  savedAt: Date;
}

/** Colours of the grid. */
export interface LockscreenPalette {
  text: string;
  text2: string;
  muted: string;
  surface: string;
  border: string;
}

interface LockscreenGridColumn {
  stageId: string;
  name: string;
  short: string;
  /** Font size of `short` in u: the label size, or smaller when the column is too narrow for it. */
  sizeU: number;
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
  /** Width of the ring or outline, 0 without one. The text starts below it: at the larger of this and `textPadU`. */
  ringU: number;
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
export const LOCKSCREEN_MARK_U = { time: 2.4, corner: 2.2, legend: 2.4 } as const;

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
  /** The grid ends here: the last hour label stays above the torch button, over the Festie name. */
  contentEnd: 0.885,
  /** Below this, a grid footnote must stand between the torch and camera buttons. */
  cornerSafe: 0.86,
  sidePadU: 6,
} as const;

/** Poster canvas: where the header starts, in u from the image top. */
export const POSTER_TOP_U = 3;

