/**
 * Text of the exported pictures, set by numbers and never measured on the device: advance widths
 * (1/1000 em) read once from the two font files. Web and mobile get finished lines and sizes from it.
 */

/** What a text is, not how it looks: each face names one font and weight. */
export type PosterFace = 'title' | 'must' | 'want' | 'maybe' | 'time' | 'strong' | 'detail' | 'soft';

const widths = (list: string) => list.split(' ').map(Number);
// U+0020 to U+007E, in order. A letter with an accent uses its base letter. The pure marks let a bundler
// drop the tables from an app that draws no picture.
const CLASH_700 = /* @__PURE__ */ widths(
  '140 352 495 881 684 823 773 235 349 393 410 534 304 481 304 514 733 407 660 688 721 725 718 611 694 718 304 ' +
  '304 534 534 534 652 921 828 714 770 761 648 648 797 748 248 664 731 625 952 736 786 670 786 709 684 691 736 ' +
  '788 1123 800 766 697 327 521 352 527 380 333 595 669 615 669 612 405 659 653 248 248 630 248 1002 643 618 669 ' +
  '669 547 577 422 653 672 939 649 648 578 379 233 384 582',
);
const CLASH_600 = /* @__PURE__ */ widths(
  '154 295 417 866 663 814 741 200 326 360 393 511 253 433 253 475 719 372 644 671 706 695 704 591 678 704 253 ' +
  '253 509 511 509 625 908 792 693 750 747 635 631 774 730 229 648 713 609 930 726 774 658 774 692 663 676 729 ' +
  '754 1093 762 728 685 299 480 318 508 380 333 582 651 603 651 600 395 645 638 229 230 606 229 990 630 614 651 ' +
  '651 528 562 409 638 642 912 626 621 570 344 218 348 572',
);
const CLASH_500 = /* @__PURE__ */ widths(
  '171 231 329 849 639 803 705 161 301 322 373 486 196 378 196 431 704 332 627 651 690 662 688 569 659 688 196 ' +
  '196 481 486 481 595 894 750 669 727 730 620 613 748 710 208 631 692 591 906 714 759 644 759 672 639 659 721 ' +
  '716 1059 719 684 673 267 435 279 487 380 333 566 631 589 631 588 384 628 620 208 209 578 208 976 615 609 631 ' +
  '631 507 545 394 620 608 881 601 591 561 305 201 307 561',
);
const GROTESK = /* @__PURE__ */ widths(
  '254 298 514 636 606 758 591 294 398 390 540 620 294 432 298 388 648 452 594 608 636 600 618 554 600 618 298 ' +
  '298 620 620 620 578 1014 634 664 644 666 554 534 662 656 264 610 626 542 882 670 676 604 676 632 606 588 672 ' +
  '618 898 644 624 576 358 388 358 620 620 296 578 638 586 638 577 436 638 616 266 268 564 266 854 616 612 638 ' +
  '638 396 524 456 616 548 784 592 616 518 466 258 466 620',
);
const OTHER: Record<string, number> = {
  '·': 304, '–': 626, '’': 304, 'ß': 714, 'Ø': 786, 'ø': 618, 'Æ': 1216, 'æ': 976,
};
/** A sign outside the tables counts as wide as a Chinese or Japanese one, so a fallback font still fits. */
const UNKNOWN = 1000;
/** The widest emoji font in use. Emoji are the signs of two code units, and the symbols from U+2300 to U+2BFF. */
const EMOJI = 1380;
/** Times use tabular figures, so a column of times lines up. */
const TABULAR = 620;
/** Text may draw a little wider than its table on one platform. */
const SLACK = 1.015;

/** `asc` and `desc` are the text box of the font in em; `cap` is the height of a capital. */
const CLASH = { family: 'clash', asc: 0.89, desc: 0.25, cap: 0.672 } as const;
const SPACE = { family: 'grotesk', asc: 0.984, desc: 0.292, cap: 0.703 } as const;

interface PosterFaceSpec {
  family: 'clash' | 'grotesk';
  weight: 500 | 600 | 700;
  table: number[];
  asc: number;
  desc: number;
  cap: number;
}

export const POSTER_FACES: Record<PosterFace, PosterFaceSpec> = {
  title: { ...CLASH, weight: 700, table: CLASH_700 },
  must: { ...CLASH, weight: 700, table: CLASH_700 },
  want: { ...CLASH, weight: 600, table: CLASH_600 },
  maybe: { ...CLASH, weight: 500, table: CLASH_500 },
  time: { ...SPACE, weight: 700, table: GROTESK },
  strong: { ...SPACE, weight: 700, table: GROTESK },
  detail: { ...SPACE, weight: 600, table: GROTESK },
  soft: { ...SPACE, weight: 500, table: GROTESK },
};

/** Line height, in em, of the one-line boxes that both apps draw. */
export const POSTER_LINE = 1.3;

/** Distance in em from the top of a one-line box with line height POSTER_LINE to its baseline. */
export function baselineEm(face: PosterFace): number {
  const { asc, desc } = POSTER_FACES[face];
  return (POSTER_LINE - asc - desc) / 2 + asc;
}

/** The text as it must be drawn: Clash Display has a very narrow word space (0.14 em), so its words stand two spaces apart. */
export const spaced = (text: string, face: PosterFace) =>
  POSTER_FACES[face].family === 'clash' ? text.trim().replace(/\s+/g, '  ') : text;

const emWidths = new Map<string, number>();
/** Width of `text` at size 1. */
export function em(text: string, face: PosterFace): number {
  const key = `${face} ${text}`;
  const hit = emWidths.get(key);
  if (hit !== undefined) return hit;
  const { table } = POSTER_FACES[face];
  const known = (ch: string) => table[ch.charCodeAt(0) - 32];
  const other = (ch: string) => (ch.length > 1 || (ch >= '\u2300' && ch <= '\u2bff') ? EMOJI : UNKNOWN);
  let sum = 0;
  for (const ch of spaced(text, face)) {
    if (face === 'time' && ch >= '0' && ch <= '9') sum += TABULAR;
    else sum += (ch.length === 1 && known(ch)) || OTHER[ch] || known(ch.normalize('NFD')) || other(ch);
  }
  const width = (sum / 1000) * SLACK;
  emWidths.set(key, width);
  return width;
}
export const widthOf = (text: string, size: number, face: PosterFace) => em(text, face) * size;

/** Greedy wrap between words. A word wider than the line stays whole: the caller shrinks the text. */
export function wrap(text: string, size: number, face: PosterFace, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.trim().split(/\s+/)) {
    const joined = line ? `${line} ${word}` : word;
    if (!line || widthOf(joined, size, face) <= width) line = joined;
    else {
      lines.push(line);
      line = word;
    }
  }
  return [...lines, line];
}

const actLists = new Map<string, string[]>();
/** The acts of a name, each with the "B2B", "vs" or "& The" that leads it. */
function actsOf(name: string, separator: string): string[] {
  const key = `${separator} ${name}`;
  const hit = actLists.get(key);
  if (hit) return hit;
  const words = [separator.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'b2b', 'vs\\.?'].join('|');
  const acts = name.trim().split(new RegExp(`\\s+(?=(?:${words}|& the)\\s)`, 'i'));
  actLists.set(key, acts);
  return acts;
}

/** A name with several acts breaks before "B2B" or "& The", and inside an act only when that act is wider than the line. */
export function wrapName(name: string, size: number, face: PosterFace, width: number, separator: string): string[] {
  const lines: string[] = [];
  for (const act of actsOf(name, separator)) {
    const joined = lines.length ? `${lines.at(-1)} ${act}` : act;
    if (lines.length && widthOf(joined, size, face) <= width) lines[lines.length - 1] = joined;
    else lines.push(...wrap(act, size, face, width));
  }
  return lines;
}

/** The widest act, at size 1: at `width / widestAct` or smaller no line breaks inside one artist. */
export const widestAct = (name: string, face: PosterFace, separator: string) =>
  Math.max(...actsOf(name, separator).map((act) => em(act, face)));
/** The widest word, at size 1, so a name never breaks inside a word. */
export const widestWord = (name: string, face: PosterFace) =>
  Math.max(...name.trim().split(/\s+/).map((word) => em(word, face)));
