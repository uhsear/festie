import React from 'react';
import type { Priority } from '@festie/shared/types';
import PriorityIcon from '../ui/PriorityIcon';
import { popPick } from '../../lib/flip';
import { cn } from '../../lib/utils';

const ACTIVE_CLASS: Record<Priority, string> = {
  // Filled coral is reserved for SOS.
  must: 'text-text-primary border-priority-must opacity-100',
  'want-to-see':
    'bg-[var(--color-priority-want)] text-[var(--text-on-light-accent)] border-[var(--color-priority-want)] opacity-100',
  maybe:
    'bg-[var(--color-priority-maybe)] text-[var(--text-on-light-accent)] border-[var(--color-priority-maybe)] opacity-100',
};

interface TimelinePickButtonProps extends React.ComponentProps<'button'> {
  priority: Priority;
  active: boolean;
}

/** Pick toggle of the grid tile and the TBA card. The caller sets the size through className and any text label as children. */
export default function TimelinePickButton({ priority, active, className, children, onClick, ...props }: TimelinePickButtonProps) {
  return (
    <button
      {...props}
      type="button"
      onClick={(e) => {
        if (!active) popPick(e.currentTarget);
        onClick?.(e);
      }}
      aria-pressed={active}
      className={cn(
        'relative',
        'bg-[var(--color-overlay-2)] border border-[var(--color-border)]',
        'rounded-xs',
        'text-[var(--color-text-secondary)] cursor-pointer',
        'transition-[scale,color,border-color,background-color] duration-(--duration-fast) ease-(--ease-standard) press-scale',
        !active && 'hover:text-[var(--color-text-primary)] hover:border-[var(--color-accent-aqua)] hover:bg-[var(--color-overlay-4)]',
        'focus-visible:outline-2 focus-visible:outline-[var(--color-accent-aqua)] focus-visible:outline-offset-1',
        className,
        // Last, so tailwind-merge lets the active colors win over the base.
        active && ACTIVE_CLASS[priority],
      )}
    >
      <PriorityIcon priority={priority} className={cn('w-4 h-4', active && priority === 'must' && 'text-priority-must')} filled={active} />
      {children}
    </button>
  );
}
