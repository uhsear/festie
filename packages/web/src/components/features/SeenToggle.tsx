import { cn } from '../../lib/utils';
import { CHOSEN, SEGMENT, SEGMENT_REST, SEGMENT_TRACK } from '../ui/choiceLook';

interface Props {
  /** The artist, so each button names its row. */
  name: string;
  /** true is Saw it, false is Missed it, null is neither. */
  value: boolean | null;
  onChange: (next: boolean) => void;
}

/**
 * "Saw it" and "Missed it" in one track, in the look of a SegmentedTablist. Not that control: pressing the chosen half
 * calls onChange again, so the caller decides whether that clears.
 */
export default function SeenToggle({ name, value, onChange }: Props) {
  const half = (seen: boolean, word: string) => (
    <button
      type="button"
      aria-label={`${word}, ${name}`}
      aria-pressed={value === seen}
      onClick={() => onChange(seen)}
      // At large text on a small phone the padding gives way, so both halves stay inside the row.
      className={cn(SEGMENT, 'px-[min(0.875rem,4vw)]', value === seen ? CHOSEN : SEGMENT_REST)}
    >
      {word}
    </button>
  );
  return (
    <div role="group" aria-label={name} className={cn(SEGMENT_TRACK, 'inline-flex')}>
      {half(true, 'Saw it')}
      {half(false, 'Missed it')}
    </div>
  );
}
