import { contrastRatioRgb, parseHex } from '@festie/shared/utils';

const rgbOrBlack = (hex: string): [number, number, number] => parseHex(hex) ?? [0, 0, 0];

/** WCAG contrast ratio between two opaque hex colours. */
export function contrastRatio(a: string, b: string): number {
  return contrastRatioRgb(rgbOrBlack(a), rgbOrBlack(b));
}

/**
 * Picks whichever of two ink colours reads better on a solid fill. Use it for a
 * fill that is only known at run time, such as a stage colour. The aqua fill does
 * not need it: `text.onLightAccent` clears AA there in both themes.
 */
export function inkOnFill(fill: string, inkA: string, inkB: string): string {
  return contrastRatio(inkA, fill) >= contrastRatio(inkB, fill) ? inkA : inkB;
}
