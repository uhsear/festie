import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import IconButton from './IconButton';

/** Two arrows and eight 24px dots fill a 320px phone with its gutters. More pages than that show "3 of 12". */
const MAX_DOTS = 8;

interface PagerProps {
  /** What one page is, in lower case: "card" gives "Previous card". */
  noun: string;
  count: number;
  index: number;
  onGo: (index: number) => void;
  /** The name of a dot. Say what is on the page. The default is "card 2 of 5". */
  pageLabel?: (index: number) => string;
  className?: string;
}

/** Arrow, one dot for each page, arrow. It draws nothing for a single page. */
export default function Pager({ noun, count, index, onGo, pageLabel, className }: PagerProps) {
  if (count < 2) return null;
  const arrow = (step: -1 | 1, label: string, icon: ReactNode) => {
    const atEnd = index + step < 0 || index + step >= count;
    return (
      <IconButton
        label={label}
        icon={icon}
        // aria-disabled, not disabled: a disabled arrow would drop the keyboard focus on the last page.
        aria-disabled={atEnd || undefined}
        onClick={() => {
          if (!atEnd) onGo(index + step);
        }}
        className={cn('text-text-primary', atEnd && 'text-text-disabled hover:text-text-disabled hover:bg-transparent cursor-not-allowed active:scale-none')}
      />
    );
  };
  return (
    <div className={cn('flex items-center justify-center', className)}>
      {arrow(-1, `Previous ${noun}`, <ChevronLeft aria-hidden="true" />)}
      {count > MAX_DOTS ? (
        <span className="min-w-20 text-center text-sm font-semibold tabular-nums text-text-secondary">{`${index + 1} of ${count}`}</span>
      ) : (
        // Wraps when a reader's zoom leaves no room for one line of 24px targets.
        <div className="flex min-w-0 flex-wrap justify-center">
          {Array.from({ length: count }, (_, i) => (
          <button
            key={i}
            type="button"
            aria-label={pageLabel?.(i) ?? `${noun} ${i + 1} of ${count}`}
            aria-current={i === index ? 'true' : undefined}
            onClick={() => {
              if (i !== index) onGo(i);
            }}
            className="flex min-h-11 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-aqua"
          >
            <span
              className={cn(
                'block size-2 rounded-full transition-colors duration-(--duration-med) forced-colors:bg-[ButtonText]',
                i === index ? 'bg-accent-aqua forced-colors:bg-[Highlight]' : 'bg-text-muted',
              )}
            />
          </button>
        ))}
        </div>
      )}
      {arrow(1, `Next ${noun}`, <ChevronRight aria-hidden="true" />)}
    </div>
  );
}
