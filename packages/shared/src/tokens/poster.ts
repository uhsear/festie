import { colors } from './colors.js';
export const POSTER = {
  width: 1080, height: 1920,
  colors: {
    ground: colors.bg.primary,
    text: colors.text.primary,
    secondary: colors.text.secondary,
    muted: colors.text.muted,
    accent: colors.accent.aqua,
    /** Rail colour when a row has no stage colour of its own. */
    rail: colors.stage.fallback,
  },
  /** Clash Display 700 on both platforms: web ships no 900 cut. */
  weight: 700,
  /** Rules for the festival hue on a poster (`posterBand`). `height` is the strip of the standard lock screen. */
  band: { height: 24, minContrast: 3, hueExclusion: 25 },
  /** The Wrap flag, as the spec of `clothPath`. It flies out of the right edge and its foot stands beside the first row. */
  cloth: { x: 150, y: -20, pole: 68, foot: 946, drop: 210, w: 1102, t: 650, a: 58 },
  /**
   * Fixed y positions in poster px. Web and mobile frames both place the title, the rows and the
   * footer from these numbers, so one card has the same boxes on both apps.
   */
  layout: {
    left: 164, titleWidth: 876, bodyWidth: 852,
    /** Story controls cover the top 250 px, so the title starts under them. */
    kickerTop: 258, dominantTop: 289, dominantHeight: 380, labelTop: 658,
    /** Top of the title on a card with no big value. */
    headlineTop: 322,
    bodyTop: 926, rowHeight: 132, maxRows: 5, columnGap: 26, railWidth: 12, railHeight: 84, iconSize: 64,
    /** Room for a name beside the rating icon, and beside a count such as "12 of 14". */
    nameWidth: 724, countNameWidth: 580,
    subGap: 24, sectionGap: 52, crewRowMin: 92, crewRowPad: 10,
    /** `footerHeight` holds a two-line festival name and a one-line byline. The name takes the small size over `festivalChars`, and under a two-line byline to stay clear of the body. */
    footerBottom: 72, footerHeight: 163, footerGap: 40, festivalChars: 22,
    /** The name drawing has empty space around it: the inset puts its letters on the margin. */
    markSize: 82, markInset: -14,
  },
  /** Dominant typographic object: 360 px or more. */
  dominantSize: 360,
  /** Line height of names and titles, and of the 36 px detail lines. */
  line: 1.1, detailLine: 45,
  /** 36 px is the floor: about 13 pt when the picture fills a phone. A `long` size is for text that needs two lines. */
  font: {
    kicker: 40, label: 72, longLabel: 60, name: 46, longName: 36, detail: 36, count: 46, stat: 96, quote: 48,
    crewName: 52, longCrewName: 42, pair: 60, festival: 50, longFestival: 38,
  },
} as const;
