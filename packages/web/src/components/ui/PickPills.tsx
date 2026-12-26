import type { Ref } from 'react';
import { PRIORITY_SYMBOLS } from '@festie/shared/constants/config';
import type { Priority } from '@festie/shared/types';
import { cn } from '../../lib/utils';
import PriorityIcon, { PRIORITY_COLOR } from './PriorityIcon';

const PRIORITIES = ['must', 'want-to-see', 'maybe'] as const;

interface PickPillsProps {
  /** The artist, for the spoken labels. */
  name: string;
  current: Priority | null | undefined;
  /** Null: the chosen one was tapped again, so the pick goes away. */
  onPick: (next: Priority | null) => void;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}

/** Must, Want and Maybe in one line. The chosen one has a line and a filled sign in its colour, never a filled ground. */
export default function PickPills({ name, current, onPick, className, ref }: PickPillsProps) {
  return (
    <div ref={ref} role="group" aria-label={`Pick for ${name}`} className={cn('flex flex-wrap gap-2', className)}>
      {PRIORITIES.map((p) => {
        const chosen = current === p;
        return (
          <button
            key={p}
            type="button"
            aria-pressed={chosen}
            aria-label={`${PRIORITY_SYMBOLS[p].label}: ${name}`}
            onClick={() => onPick(chosen ? null : p)}
            className={cn(
              // The space at the sides does not grow with the text: at 320px and 200% "Maybe" needs that room.
              'inline-flex min-h-11 min-w-fit flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full border px-[min(0.5rem,8px)] text-sm font-semibold text-text-primary press-scale',
              'transition-[background-color,border-color,scale] duration-(--duration-fast) ease-(--ease-out)',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua',
              !chosen && 'border-border-edge hover:bg-[var(--color-overlay-5)]',
            )}
            style={chosen ? { borderColor: PRIORITY_COLOR[p] } : undefined}
          >
            <span className={cn('inline-flex shrink-0', !chosen && 'text-text-secondary')} style={chosen ? { color: PRIORITY_COLOR[p] } : undefined}>
              <PriorityIcon priority={p} filled={chosen} />
            </span>
            {PRIORITY_SYMBOLS[p].short}
          </button>
        );
      })}
    </div>
  );
}
