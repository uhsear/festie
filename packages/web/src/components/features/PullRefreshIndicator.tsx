import type { Ref } from 'react';
import { cn } from '@/lib/utils';

interface PullRefreshIndicatorProps {
  /** Above 0 during a pull. How far it is comes from the --pull variable (0 to 1), which the gesture sets on this element. */
  progress: number;
  isRefreshing: boolean;
  ref?: Ref<HTMLDivElement>;
}

export default function PullRefreshIndicator({ progress, isRefreshing, ref }: PullRefreshIndicatorProps) {
  // Don't render if no progress and not refreshing
  if (progress === 0 && !isRefreshing) {
    return null;
  }

  return (
    <div
      ref={ref}
      role="status"
      aria-live="polite"
      aria-label={isRefreshing ? 'Refreshing content' : 'Pull to refresh'}
      // With reduced motion the content stays in place, so the ring lies over it and needs a solid ground.
      className="absolute mt-3.5 flex size-7 items-center justify-center self-center rounded-full pointer-events-none motion-reduce:z-[var(--z-dropdown)] motion-reduce:mt-2 motion-reduce:size-10 motion-reduce:border motion-reduce:border-border-edge motion-reduce:bg-bg-card"
      style={{ opacity: 'calc((var(--pull, 0) - 0.1) / 0.4)' }}
    >
      <svg className="size-7 shrink-0 -rotate-90" viewBox="0 0 28 28" fill="none" strokeWidth="3">
        <circle cx="14" cy="14" r="12" stroke="currentColor" className="text-border" />
        {/* Fills while pulling, then becomes the one spinner while refreshing. */}
        <circle
          cx="14"
          cy="14"
          r="12"
          stroke="currentColor"
          className={cn(
            'text-accent-aqua',
            isRefreshing &&
              'animate-spin motion-reduce:animate-none transition-[stroke-dashoffset] duration-(--duration-fast)',
          )}
          style={{
            transformOrigin: '14px 14px',
            strokeDashoffset: isRefreshing ? '56.5px' : 'calc(75.4px * (1 - var(--pull, 0)))',
          }}
          strokeDasharray={75.4}
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}
