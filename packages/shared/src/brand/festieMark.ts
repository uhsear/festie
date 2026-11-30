/**
 * The Festie mark and wordmark as plain path data, shared by web, mobile and server drawing code.
 * The mark is the "Trail F" (OD-15, refinement B): two crew paths seen from above, cut into time steps
 * that dim with age, and the round aqua head of your own path. Each step is its own path, so a renderer
 * sets four fills and needs no <mask>, transform, filter, <text> or font. Source of truth for
 * docs/brand/*.svg, which `npm run build:brand` writes from this file; festieMark.test.ts fails when
 * they drift. Rules for use: docs/brand/README.md.
 */

/** Mark art box. The F fills 128..384 x 96..416 of it (the small master fills 96..416 x 32..480). */
export const FESTIE_MARK_VIEWBOX = '0 0 512 512';

/**
 * The main mark, one path per age step. Fill with festieMarkFills(): old is brand.trailOld, mid is
 * brand.trailMid, new is text.primary and head is the accent. Every edge sits on the 32-unit grid. The
 * head is a circle of radius 36 on the centre of the old 64-unit square, so it also reads in one colour.
 * Commands are absolute M, H, V, A and Z only.
 */
export const FESTIE_MARK_PATHS = {
  old: 'M320 224H352V288H320ZM128 352H192V416H128Z',
  mid: 'M128 224H192V320H128Z',
  new: 'M128 192V176A80 80 0 0 1 208 96H384V160H208A16 16 0 0 0 192 176V192Z',
  head: 'M220 256A36 36 0 1 0 292 256A36 36 0 1 0 220 256Z',
} as const;

/**
 * The small master for under 32 px. It has two age steps, so the lower stem does not sink into the
 * ground. Same viewBox as the main mark.
 */
export const FESTIE_MARK_SMALL_PATHS = {
  mid: 'M320 224H384V288H320ZM96 384H160V480H96Z',
  new: 'M96 192V112A80 80 0 0 1 176 32H416V96H176A16 16 0 0 0 160 112V192ZM96 224H160V352H96Z',
  head: 'M192 256A48 48 0 1 0 288 256A48 48 0 1 0 192 256Z',
} as const;

/**
 * Wordmark "FESTIE" in capitals, drawn on the mark's grid. Fill with text.primary. The gaps between
 * the letters are optical, not equal: 14, 14, 12, 9 and 26 units, so "TIE" does not clump.
 */
export const FESTIE_WORDMARK_VIEWBOX = '0 0 465 140';
export const FESTIE_WORDMARK_PATH =
  'M20 20H85V40H40V60H75V80H40V120H20Z' +
  'M99 20H164V40H119V60H154V80H119V100H164V120H99Z' +
  'M243 20V40H208A10 10 0 0 0 208 60H213A30 30 0 0 1 213 120H178V100H213A10 10 0 0 0 213 80H208A30 30 0 0 1 208 20Z' +
  'M255 20H325V40H300V120H280V40H255Z' +
  'M334 20H354V120H334Z' +
  'M380 20H445V40H400V60H435V80H400V100H445V120H380Z';

/** Fills for the four age steps. Pass a Stage or Daylight palette from the token files. */
export interface FestieMarkFills {
  old: string;
  mid: string;
  new: string;
  head: string;
}

export function festieMarkFills(c: {
  text: { primary: string };
  brand: { trailMid: string; trailOld: string };
  accent: { aqua: string };
}): FestieMarkFills {
  return { old: c.brand.trailOld, mid: c.brand.trailMid, new: c.text.primary, head: c.accent.aqua };
}

const path = (fill: string, d: string) => `<path fill="${fill}" fill-rule="evenodd" d="${d}"/>`;

/** The main mark as SVG markup without an outer <svg>, one path per age step. */
export function festieMarkStepsSvgBody(fills: FestieMarkFills): string {
  return (Object.keys(FESTIE_MARK_PATHS) as (keyof FestieMarkFills)[])
    .map((step) => path(fills[step], FESTIE_MARK_PATHS[step]))
    .join('');
}

/** Under this size (px) the small master replaces the main mark. */
export const FESTIE_MARK_SMALL_BELOW_PX = 32;

export interface FestieMarkPart {
  fill: string;
  d: string;
}

/**
 * The paths a renderer draws, in paint order, with fills taken from the given palette. Uses the small
 * master under FESTIE_MARK_SMALL_BELOW_PX. Web and mobile both map this to <path> elements.
 */
export function festieMarkParts(palette: Parameters<typeof festieMarkFills>[0], sizePx: number): FestieMarkPart[] {
  const fills = festieMarkFills(palette);
  const set = sizePx < FESTIE_MARK_SMALL_BELOW_PX ? FESTIE_MARK_SMALL_PATHS : FESTIE_MARK_PATHS;
  return (Object.keys(set) as (keyof FestieMarkFills)[]).map((step) => ({ fill: fills[step], d: set[step as never] }));
}
