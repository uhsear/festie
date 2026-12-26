import { ChevronDown } from 'lucide-react';
import { cn } from '../../lib/utils';

interface FoldHeadingProps {
  id: string;
  title: string;
  /** How many sets are under it. */
  count: number;
  open: boolean;
  /** The id of the part it opens. */
  controls: string;
  onToggle: () => void;
}

/** The heading of a part of a long list that folds: a day with its rows. The whole line opens and closes it. */
export default function FoldHeading({ id, title, count, open, controls, onToggle }: FoldHeadingProps) {
  return (
    <h2 className="relative flex min-h-11 items-center gap-2">
      <button
        id={id}
        type="button"
        aria-expanded={open}
        aria-controls={controls}
        aria-describedby={`${id}-count ${id}-unit`}
        onClick={onToggle}
        // The hit area is the whole line, so the count and the sign open it too.
        className="type-display-sm min-w-0 cursor-pointer text-left text-text-primary wrap-anywhere before:absolute before:inset-0 before:rounded focus-visible:outline-none focus-visible:before:outline-2 focus-visible:before:outline-accent-aqua"
      >
        {title}
      </button>
      <span id={`${id}-count`} aria-hidden="true" className="text-sm tabular-nums text-text-secondary">
        {count.toLocaleString('en-US')}
      </span>
      {/* Spoken after the number: "6 sets". */}
      <span id={`${id}-unit`} hidden>
        {count === 1 ? 'set' : 'sets'}
      </span>
      <ChevronDown
        aria-hidden="true"
        className={cn('ml-auto h-5 w-5 shrink-0 text-text-secondary transition-[rotate] duration-(--duration-fast) ease-(--ease-out)', !open && '-rotate-90')}
      />
    </h2>
  );
}
