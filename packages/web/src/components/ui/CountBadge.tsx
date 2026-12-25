import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/**
 * The one count, the same as mobile's CountBadge. `solid` (default) is a filled aqua disc, 20px high at the 12px
 * caption size: this number needs you. `plain` is only the number in second ink: how many of something there are.
 * Callers position it. Over an icon or a control, add `ring-2 ring-[var(--color-bg-primary)]`.
 */
export default function CountBadge({
  className,
  kind = 'solid',
  ...props
}: HTMLAttributes<HTMLSpanElement> & { kind?: 'solid' | 'plain' }) {
  return (
    <span
      className={cn(
        'text-[length:var(--font-size-12)] font-semibold tabular-nums leading-none',
        kind === 'solid'
          ? 'inline-flex items-center justify-center min-w-5 h-5 px-1 rounded-full bg-accent-aqua text-[var(--text-on-light-accent)]'
          : 'text-text-secondary',
        className,
      )}
      {...props}
    />
  );
}
