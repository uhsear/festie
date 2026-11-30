import { FESTIE_WORDMARK_PATH, festieMarkParts, type FestieMarkPart } from './festieMark';

/**
 * The horizontal lockup (the mark as the F, then "ESTIE") as layers a renderer draws in order. Every
 * step of the mark is ink and only the head keeps the accent, so the F weighs as much as "ESTIE". Web and
 * mobile posters and the server OG cards all map `layers` to <g transform> plus <path>, so the lockup
 * needs no font and sits in the same place everywhere. lib/brand-html.ts draws the same geometry with
 * CSS variable fills for the server pages.
 */
export const FESTIE_LOCKUP_HORIZONTAL_VIEWBOX = '0 0 480 140';
/** Width over height of the lockup box. */
export const FESTIE_LOCKUP_HORIZONTAL_ASPECT = 480 / 140;

export interface FestieLockupLayer {
  transform: string;
  parts: FestieMarkPart[];
}

// The wordmark's first sub-path is the F. The lockup draws the mark in its place.
const WORD_AFTER_F = FESTIE_WORDMARK_PATH.slice(FESTIE_WORDMARK_PATH.indexOf('Z') + 1);

export function festieLockupHorizontalLayers(palette: Parameters<typeof festieMarkParts>[0]): FestieLockupLayer[] {
  const { primary } = palette.text;
  const head = palette.accent.aqua;
  return [
    // Scale 5/16 makes the mark's stroke 20 units, the wordmark's.
    {
      transform: 'translate(-20 -10) scale(0.3125)',
      parts: festieMarkParts(palette, 512).map((part) => ({ ...part, fill: part.fill === head ? head : primary })),
    },
    { transform: 'translate(15 0)', parts: [{ fill: palette.text.primary, d: WORD_AFTER_F }] },
  ];
}
