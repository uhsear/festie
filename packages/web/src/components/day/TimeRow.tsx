import type { timeRowWords } from '@festie/shared/utils/dayRows';
import SetRow, { type SetRowProps } from './SetRow';

/** The end is the pick sign. A meeting point has no pick, so it gives its flag as `end` and its faces as children. */
interface TimeRowProps extends Omit<SetRowProps, 'words'> {
  words: ReturnType<typeof timeRowWords>;
}

/** The row of a set in Timeline and My day: the start time leads, because a person looks for the time there. */
export default function TimeRow({ words, pick, ...row }: TimeRowProps) {
  // The time column already takes room, so a pick that is only shown is the sign without its word.
  return <SetRow {...row} words={words} pick={pick && { word: false, ...pick }} time={words.time} strong={pick?.current === 'must'} />;
}
