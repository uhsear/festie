/**
 * The Festie mark and wordmark as plain path data, shared by web, mobile and server drawing code.
 * The mark is the "Trail F" (OD-15): two crew paths seen from above, cut into time steps that dim with
 * age, and the aqua head of your own path. Each step is its own path, so a renderer sets four fills and
 * needs no <mask>, transform, filter, <text> or font. Source of truth for docs/brand/mark*.svg and
 * wordmark*.svg; festieMark.test.ts fails when they drift. Rules for use: docs/brand/README.md.
 */

/** Mark art box. The F fills 128..384 x 96..480 of it. */
export const FESTIE_MARK_VIEWBOX = '0 0 512 512';

/**
 * The main mark, one path per age step. Fill with festieMarkFills(): old is text.muted, mid is
 * text.secondary, new is text.primary and head is the accent. Every path uses fill-rule evenodd.
 */
export const FESTIE_MARK_PATHS = {
  old: 'M320.0 288.0 352.0 288.0 352.0 224.0 320.0 224.0ZM128.0 352.0 128.0 416.0 192.0 416.0 192.0 352.0Z',
  mid: 'M192.0 224.0 128.0 224.0 128.0 320.0 192.0 320.0Z',
  new: 'M192.0 176.5 192.1 175.0 192.2 173.9 192.3 172.9 192.6 171.9 192.9 170.9 193.2 169.9 193.7 168.9 194.2 168.0 194.7 167.1 195.3 166.3 196.0 165.5 196.7 164.7 197.5 164.0 198.3 163.3 199.1 162.7 200.0 162.2 200.9 161.7 201.9 161.2 202.9 160.9 203.9 160.6 204.9 160.3 205.9 160.2 207.0 160.1 208.5 160.0 384.0 160.0 384.0 96.0 208.0 96.0 207.0 96.0 203.8 96.1 201.7 96.3 198.6 96.6 196.5 96.8 193.4 97.3 191.4 97.8 188.3 98.5 186.3 99.0 183.3 99.9 181.3 100.6 178.4 101.7 176.4 102.5 173.6 103.8 171.7 104.7 168.9 106.2 167.1 107.3 164.4 108.9 162.7 110.1 160.1 111.9 158.5 113.2 156.1 115.2 154.5 116.6 152.2 118.7 150.7 120.2 148.6 122.5 147.2 124.1 145.2 126.5 143.9 128.1 142.1 130.7 140.9 132.4 139.3 135.1 138.2 136.9 136.7 139.7 135.8 141.6 134.5 144.4 133.7 146.4 132.6 149.3 131.9 151.3 131.0 154.3 130.5 156.3 129.8 159.4 129.3 161.4 128.8 164.5 128.6 166.6 128.3 169.7 128.1 171.8 128.0 175.0 128.0 176.0 128.0 192.0 192.0 192.0Z',
  head: 'M224.0 224.0 224.0 288.0 288.0 288.0 288.0 224.0Z',
} as const;

/**
 * The small master for under 24 px. It has two age steps, so the lower stem does not sink into the
 * ground. Same viewBox as the main mark.
 */
export const FESTIE_MARK_SMALL_PATHS = {
  mid: 'M320.0 288.0 384.0 288.0 384.0 224.0 320.0 224.0ZM96.0 384.0 96.0 480.0 160.0 480.0 160.0 384.0Z',
  new: 'M160.1 111.0 160.2 109.9 160.3 108.9 160.6 107.9 160.9 106.9 161.2 105.9 161.7 104.9 162.2 104.0 162.7 103.1 163.3 102.3 164.0 101.5 164.7 100.7 165.5 100.0 166.3 99.3 167.1 98.7 168.0 98.2 168.9 97.7 169.9 97.2 170.9 96.9 171.9 96.6 172.9 96.3 173.9 96.2 175.0 96.1 176.5 96.0 416.0 96.0 416.0 32.0 176.0 32.0 175.0 32.0 171.8 32.1 169.7 32.3 166.6 32.6 164.5 32.8 161.4 33.3 159.4 33.8 156.3 34.5 154.3 35.0 151.3 35.9 149.3 36.6 146.4 37.7 144.4 38.5 141.6 39.8 139.7 40.7 136.9 42.2 135.1 43.3 132.4 44.9 130.7 46.1 128.1 47.9 126.5 49.2 124.1 51.2 122.5 52.6 120.2 54.7 118.7 56.2 116.6 58.5 115.2 60.1 113.2 62.5 111.9 64.1 110.1 66.7 108.9 68.4 107.3 71.1 106.2 72.9 104.7 75.7 103.8 77.6 102.5 80.4 101.7 82.4 100.6 85.3 99.9 87.3 99.0 90.3 98.5 92.3 97.8 95.4 97.3 97.4 96.8 100.5 96.6 102.6 96.3 105.7 96.1 107.8 96.0 111.0 96.0 112.0 96.0 192.0 160.0 192.0 160.0 112.5ZM96.0 224.0 96.0 352.0 160.0 352.0 160.0 224.0Z',
  head: 'M192.0 224.0 192.0 288.0 288.0 288.0 288.0 224.0Z',
} as const;

/** Wordmark "FESTIE" in capitals, drawn on the mark's grid. Fill with text.primary. */
export const FESTIE_WORDMARK_VIEWBOX = '0 0 465 140';
export const FESTIE_WORDMARK_PATH =
  'M20.0 40.0 20.0 60.0 20.0 80.0 20.0 120.0 40.0 120.0 40.0 80.0 75.0 80.0 75.0 60.0 40.0 60.0 40.0 40.0 85.0 40.0 85.0 20.0 40.0 20.0 20.0 20.0ZM100.0 100.0 100.0 120.0 120.0 120.0 165.0 120.0 165.0 100.0 120.0 100.0 120.0 80.0 155.0 80.0 155.0 60.0 120.0 60.0 120.0 40.0 165.0 40.0 165.0 20.0 120.0 20.0 100.0 20.0 100.0 40.0 100.0 60.0 100.0 80.0ZM199.1 22.1 197.9 22.6 195.6 23.7 194.4 24.4 192.3 25.8 191.2 26.6 189.3 28.3 188.3 29.3 186.6 31.2 185.8 32.3 184.4 34.4 183.7 35.6 182.6 37.9 182.1 39.1 181.2 41.6 180.9 42.9 180.4 45.4 180.2 46.7 180.0 49.3 180.0 50.7 180.2 53.3 180.4 54.6 180.9 57.1 181.2 58.4 182.1 60.9 182.6 62.1 183.7 64.4 184.4 65.6 185.8 67.7 186.6 68.8 188.3 70.7 189.3 71.7 191.2 73.4 192.3 74.2 194.4 75.6 195.6 76.3 197.9 77.4 199.1 77.9 201.6 78.8 202.9 79.1 205.4 79.6 206.7 79.8 209.3 80.0 210.0 80.0 214.7 80.0 216.3 80.1 217.6 80.4 218.8 80.8 220.0 81.4 221.1 82.1 222.1 82.9 222.9 83.9 223.6 85.0 224.2 86.2 224.6 87.4 224.9 88.7 225.0 90.0 224.9 91.3 224.6 92.6 224.2 93.8 223.6 95.0 222.9 96.1 222.1 97.1 221.1 97.9 220.0 98.6 218.8 99.2 217.6 99.6 216.3 99.9 214.7 100.0 180.0 100.0 180.0 120.0 215.0 120.0 215.7 120.0 218.3 119.8 219.6 119.6 222.1 119.1 223.4 118.8 225.9 117.9 227.1 117.4 229.4 116.3 230.6 115.6 232.7 114.2 233.8 113.4 235.7 111.7 236.7 110.7 238.4 108.8 239.2 107.7 240.6 105.6 241.3 104.4 242.4 102.1 242.9 100.9 243.8 98.4 244.1 97.1 244.6 94.6 244.8 93.3 245.0 90.7 245.0 89.3 244.8 86.7 244.6 85.4 244.1 82.9 243.8 81.6 242.9 79.1 242.4 77.9 241.3 75.6 240.6 74.4 239.2 72.3 238.4 71.2 236.7 69.3 235.7 68.3 233.8 66.6 232.7 65.8 230.6 64.4 229.4 63.7 227.1 62.6 225.9 62.1 223.4 61.2 222.1 60.9 219.6 60.4 218.3 60.2 215.7 60.0 215.0 60.0 210.3 60.0 208.7 59.9 207.4 59.6 206.2 59.2 205.0 58.6 203.9 57.9 202.9 57.1 202.1 56.1 201.4 55.0 200.8 53.8 200.4 52.6 200.1 51.3 200.0 50.0 200.1 48.7 200.4 47.4 200.8 46.2 201.4 45.0 202.1 43.9 202.9 42.9 203.9 42.1 205.0 41.4 206.2 40.8 207.4 40.4 208.7 40.1 210.3 40.0 245.0 40.0 245.0 20.0 210.0 20.0 209.3 20.0 206.7 20.2 205.4 20.4 202.9 20.9 201.6 21.2ZM260.0 20.0 260.0 40.0 285.0 40.0 285.0 120.0 305.0 120.0 305.0 40.0 330.0 40.0 330.0 20.0 305.0 20.0 285.0 20.0ZM345.0 120.0 365.0 120.0 365.0 20.0 345.0 20.0ZM380.0 100.0 380.0 120.0 400.0 120.0 445.0 120.0 445.0 100.0 400.0 100.0 400.0 80.0 435.0 80.0 435.0 60.0 400.0 60.0 400.0 40.0 445.0 40.0 445.0 20.0 400.0 20.0 380.0 20.0 380.0 40.0 380.0 60.0 380.0 80.0Z';

/** Fills for the four age steps. Pass a Stage or Daylight palette from the token files. */
export interface FestieMarkFills {
  old: string;
  mid: string;
  new: string;
  head: string;
}

export function festieMarkFills(c: {
  text: { muted: string; secondary: string; primary: string };
  accent: { aqua: string };
}): FestieMarkFills {
  return { old: c.text.muted, mid: c.text.secondary, new: c.text.primary, head: c.accent.aqua };
}

const path = (fill: string, d: string) => `<path fill="${fill}" fill-rule="evenodd" d="${d}"/>`;

/** The main mark as SVG markup without an outer <svg>, one path per age step. */
export function festieMarkStepsSvgBody(fills: FestieMarkFills): string {
  return (Object.keys(FESTIE_MARK_PATHS) as (keyof FestieMarkFills)[])
    .map((step) => path(fills[step], FESTIE_MARK_PATHS[step]))
    .join('');
}

/** Under this size (px) the small master replaces the main mark. */
export const FESTIE_MARK_SMALL_BELOW_PX = 24;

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

/**
 * Legacy two-colour names. Server pages (lib/design-css.ts) and the web poster mark still import them,
 * and DP-77 and DP-78 move those callers to festieMarkStepsSvgBody. The head is the old "pin"; the three
 * age steps together are the old "tent", drawn in one flat colour.
 */
export const FESTIE_MARK_PIN_PATH = FESTIE_MARK_PATHS.head;
export const FESTIE_MARK_TENT_PATH = `${FESTIE_MARK_PATHS.old} ${FESTIE_MARK_PATHS.mid} ${FESTIE_MARK_PATHS.new}`;

export function festieMarkSvgBody(pin: string, tent: string): string {
  return `${path(tent, FESTIE_MARK_TENT_PATH)}${path(pin, FESTIE_MARK_PIN_PATH)}`;
}
