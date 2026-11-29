/**
 * One width for every day chip: an even share of the row when it clears the widest chip's
 * content, otherwise that content width plus slack, and the row scrolls.
 * The share is floored so the chips never sum past the row and raise a false scroll cue.
 * The content path adds 2 dp: Yoga rounds boxes to the pixel grid, and a box narrower
 * than its text clips the last glyph on Android.
 */
export function dayChipWidth(contentMax: number, share: number, padX: number): number {
  const fit = Math.ceil(contentMax) + 2 * padX;
  const even = Math.floor(share);
  return even > fit ? even : fit + 2;
}
