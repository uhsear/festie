/** The least room between two words of one track. With less, two parts read as one sentence. */
const WORD_GAP = 8;

/** True while `count` words of `words` dp together fit in `room`. Nothing measured yet (0) counts as a fit. */
export const wordsFit = (words: number, count: number, room: number) =>
  words === 0 || room === 0 || words + count * WORD_GAP <= room;
