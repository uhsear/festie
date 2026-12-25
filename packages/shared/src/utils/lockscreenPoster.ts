import { parseHex, toHex } from './contrast';

/** Colour at `t` (0..1) between two hex colours. */
export function mixHex(from: string, to: string, t: number): string {
  const a = parseHex(from) ?? [0, 0, 0];
  const b = parseHex(to) ?? [0, 0, 0];
  const at = (i: number) => Math.round(a[i]! + (b[i]! - a[i]!) * t);
  return toHex(at(0), at(1), at(2));
}
