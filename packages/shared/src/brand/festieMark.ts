/**
 * The Festie mark and name as plain path data, shared by web, mobile and server drawing code. The mark
 * is one waving flag on a pole that is also the letter F. In the name the flag IS the F, so never draw
 * the mark beside or above the name. Commands are absolute M, L, C and Z only, so a renderer needs no
 * transform, text or font. Source of truth for docs/brand/*.svg, which `npm run build:brand` writes from
 * this file; festieMark.test.ts fails when they drift. Rules for use: docs/brand/README.md.
 */

/** Mark art box. The flag fills (64.1, 53.2, 483.5, 469.2) of it. */
export const FESTIE_MARK_VIEWBOX = '0 0 512 512';
export const FESTIE_MARK_PATH =
  'M126.2 53.2L186.1 53.2C192.1 53.2 196.8 58.5 196 64.5L191.5 99.3C190.9 103.6 195.3 106.8 199.2 105C230 91.1 249.9 88.2 280.9 88.2C325.6 88.2 347.8 122.2 392.5 122.2C420.3 122.2 439.8 115.6 466.5 98.2C473.7 93.2 483.5 99.2 482.4 107.8L473.9 172.9C473.5 175.6 472 178.2 469.8 179.8C431.6 206.9 409 214.2 373.5 214.2C328.9 214.2 306.6 180.2 261.9 180.2C231.6 180.2 212.6 184.8 180.9 199.9C179.2 200.7 178.1 202.4 177.8 204.2L173.3 239.3C172.7 243.6 177.1 246.8 181 244.9C207.4 232.8 225 228.2 251.7 228.2C289.3 228.2 309.6 254.9 344.2 259.5C349.8 259.9 353.9 264.9 353.2 270.5L344.6 336.8C343.9 342.1 339.2 346 333.9 345.7C296.4 341.6 274.7 314.2 234.5 314.2C208 314.2 191.1 320.6 163.5 333.9C161.8 334.7 160.6 336.3 160.4 338.2L144.5 460.5C143.9 465.5 139.6 469.2 134.6 469.2L74.8 469.2C68.7 469.2 64.1 463.9 64.8 457.9L116.3 61.9C117 57 121.2 53.2 126.2 53.2Z';
/** The small master for under 32 px: a flatter wave and a wider gap. Same viewBox as the main mark. */
export const FESTIE_MARK_SMALL_PATH =
  'M114.3 63.4L196.2 63.4C199.2 63.4 201.5 66.1 201.1 69.1L200.2 76.5C200 77.9 201.3 79 202.7 78.7C234.5 70.2 253.9 67.4 285.4 67.4C330 67.4 354.2 86.4 398.9 86.4C431.8 86.4 453.1 81 485.8 70C489.3 68.8 492.8 71.7 492.3 75.4L482.3 152.3C482.1 154.2 480.8 155.8 479 156.4C442 169 419.5 174.4 383.4 174.4C338.8 174.4 314.6 155.4 269.9 155.4C239.5 155.4 220.8 158.7 189.7 167.1C188.9 167.3 188.3 167.9 188.2 168.8L177.8 248.5C177.6 249.9 178.9 251 180.3 250.6C210.5 242.6 229.1 239.4 259 239.4C298 239.4 319.9 254.9 357.4 256.3C360.3 256.4 362.5 258.9 362.1 261.8L353 331.9C352.6 334.4 350.4 336.4 347.8 336.4C308.3 335.2 285.4 319.4 244.6 319.4C215.8 319.4 197.9 323.1 168.3 331.1C167.6 331.3 167 331.9 166.9 332.8L150.7 457.1C150.4 459.6 148.3 461.4 145.7 461.4L63.8 461.4C60.8 461.4 58.5 458.8 58.9 455.8L109.3 67.8C109.6 65.3 111.8 63.4 114.3 63.4Z';
/** The name on one line, for 72 px wide and more. The capitals are 100 units tall. */
export const FESTIE_NAME_VIEWBOX = '0 0 541.3 143.0';
export const FESTIE_NAME_FLAG_PATH =
  'M33.77 21.5L55.77 21.5C56.37 21.5 56.8 22 56.73 22.57L56.2 26.73C56.13 27.17 56.57 27.53 57 27.37C63.6 24.8 67.7 24.13 74.23 24.13C83.43 24.13 88.13 30.37 97.33 30.37C102.5 30.37 106.17 27.4 111.4 24C112.1 23.57 113 24.17 112.87 24.97L110.13 45.93C110.13 46.2 109.97 46.47 109.7 46.63C102.93 50.77 98.7 53.8 92.4 53.8C83.17 53.8 78.47 47.57 69.27 47.57C63.3 47.57 59.53 48.57 53.33 51.03C53.13 51.13 53 51.3 52.97 51.53L51.67 61.63C51.57 62.1 52.03 62.43 52.47 62.27C57.73 60.2 61.13 59.07 66.33 59.07C76.67 59.07 82.33 64 92.37 64.3C92.93 64.33 93.33 64.8 93.27 65.37L90.63 85.43C90.6 85.93 90.17 86.33 89.67 86.33C79 86.07 73 81.07 62.03 81.07C57.17 81.07 54.03 82.5 48.97 84.53C48.77 84.6 48.63 84.8 48.6 85.03L43.97 120.67C43.93 121.13 43.53 121.5 43 121.5L21.03 121.5C20.47 121.5 20 121 20.07 120.43L32.83 22.33C32.9 21.87 33.3 21.5 33.77 21.5Z';
export const FESTIE_NAME_LETTERS_PATH =
  'M191.3 121.5L194.57 96.27L139.9 96.27L141.53 83.73L194.17 83.73L197.43 58.67L144.8 58.67L146.33 46.73L201 46.73L204.3 21.5L124.37 21.5L111.37 121.5ZM244.87 123C275.23 123 289.03 107.77 291.27 90.6C292.93 77.77 288.63 65.23 267.1 61.63L239.47 57.03C234.73 56.27 233.33 54.8 233.73 51.63C234.3 47.33 237.37 45.37 250.27 45.37C267.2 45.37 269.7 47.77 268.77 54.93L268.47 57.17L293.73 57.17L293.83 56.27C296.77 33.9 284.87 20 256.23 20C223.73 20 210.4 36.73 208.33 52.7C206.23 68.8 213.4 78.8 229.87 81.37L257.53 85.53C264.8 86.57 266.33 88.07 265.87 91.63C265.3 96.13 263.5 97.47 248.2 97.47C231.27 97.47 229.33 95.67 230.23 88.97L230.63 85.83L205.37 85.83L205.27 86.73C201.97 112.1 217.33 123 244.87 123ZM351.37 121.5L361.1 46.73L392.8 46.73L396.07 21.5L307.27 21.5L304 46.73L335.83 46.73L326.1 121.5ZM417.37 121.5L430.37 21.5L405.1 21.5L392.1 121.5ZM508.33 121.5L511.63 96.27L456.97 96.27L458.6 83.73L511.23 83.73L514.5 58.67L461.83 58.67L463.4 46.73L518.07 46.73L521.33 21.5L441.43 21.5L428.43 121.5Z';

/** The name as text, for screen readers. */
export const FESTIE_WORDMARK = 'FESTIE';

/** Under this size (px) the small master replaces the main mark. */
const FESTIE_MARK_SMALL_BELOW_PX = 32;

/** The mark's path for a drawn size. Fill it with `accent.aqua` of the active palette. */
export function festieMarkPath(sizePx: number): string {
  return sizePx < FESTIE_MARK_SMALL_BELOW_PX ? FESTIE_MARK_SMALL_PATH : FESTIE_MARK_PATH;
}

/** One drawing of the name, without its colours. */
export interface FestieNameDrawing {
  viewBox: string;
  flag: string;
  letters: string;
}

const FESTIE_NAME: FestieNameDrawing = {
  viewBox: FESTIE_NAME_VIEWBOX,
  flag: FESTIE_NAME_FLAG_PATH,
  letters: FESTIE_NAME_LETTERS_PATH,
};

export interface FestieNameArt {
  viewBox: string;
  /** Width over height of the viewBox. */
  aspect: number;
  /** The flag, then the letters. */
  parts: { fill: string; d: string }[];
}

/** The name with fills from the given palette: the one-line name, or the drawing given, such as FESTIE_DISPLAY_NAME. */
export function festieNameArt(
  palette: { text: { primary: string }; brand: { nameFlag: string } },
  { viewBox, flag, letters }: FestieNameDrawing = FESTIE_NAME,
): FestieNameArt {
  const [, , width, height] = viewBox.split(' ').map(Number) as [number, number, number, number];
  return {
    viewBox,
    aspect: width / height,
    parts: [
      { fill: palette.brand.nameFlag, d: flag },
      { fill: palette.text.primary, d: letters },
    ],
  };
}
