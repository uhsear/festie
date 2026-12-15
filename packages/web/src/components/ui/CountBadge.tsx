import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/**
 * The one count pill: a 20px-high capsule at the 12px caption size (the same as mobile's CountBadge).
 * `tinted` (default) is aqua text on an aqua wash for crew counts; `solid` is a filled aqua disc for
 * counts that sit over an icon or a control (the bell, filter buttons).
 * Callers position it (absolute over a nav item, or inline after a label).
 */
export default function CountBadge({
  className,
  tone = 'tinted',
  ...props
}: HTMLAttributes<HTMLSpanElement> & { tone?: 'tinted' | 'solid' }) {
  return (
    <span
      className={cn(
        'inline-flex items-center justify-center min-w-5 h-5 px-1 rounded-full text-[length:var(--font-size-12)] tabular-nums leading-none',
        tone === 'solid'
          ? 'bg-accent-aqua font-bold text-[var(--text-on-light-accent)]'
          : 'bg-accent-aqua/20 text-accent-aqua font-semibold',
        className,
      )}
      {...props}
    />
  );
}
