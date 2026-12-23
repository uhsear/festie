/**
 * What the Wrap pager plays when card `i` comes to rest. `'success'` is the one celebration of
 * the visit (with the confetti). A rest on the card it already sat on plays nothing: scroll-end
 * events also fire after a swipe back and after catching the pager.
 */
export function cardSettle(i: number, settled: number, last: number, celebrated: boolean): 'success' | 'select' | null {
  if (i === last && !celebrated) return 'success';
  return i === settled ? null : 'select';
}

/**
 * Whether a scroll end really is a rest, `position` being the offset in card steps. Android also
 * emits one, mid-flight, when a touch or a new scroll cancels the snap animation; another follows.
 */
export function atSnapPoint(position: number): boolean {
  return Math.abs(position - Math.round(position)) <= 0.02;
}
