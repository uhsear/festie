import type { timeRowWords, RowPick } from '@festie/shared/utils/dayRows';
import SetRow, { type SetRowProps } from './SetRow';

interface TimeRowProps extends Omit<SetRowProps, 'words' | 'pick' | 'end'> {
  words: ReturnType<typeof timeRowWords>;
  /** The end of a time row is always the pick sign. */
  pick: RowPick;
}

/** The row of a set in Timeline and My day: the start time leads, because a person looks for the time there. */
export default function TimeRow({ words, pick, ...row }: TimeRowProps) {
  // The time column already takes room, so a pick that is only shown is the sign without its word.
  return <SetRow {...row} words={words} pick={{ word: false, ...pick }} time={words.time} strong={pick.current === 'must'} />;
}
