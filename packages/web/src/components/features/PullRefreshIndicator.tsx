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
      // With reduced motion the content stays in place, so the disc has to paint over it.
      className="absolute mt-2 self-center pointer-events-none motion-reduce:z-[var(--z-dropdown)]"
      style={{ opacity: 'calc((var(--pull, 0) - 0.1) / 0.4)' }}
    >
      <div className="relative w-10 h-10">
        {/* Glass background circle */}
        <div className={cn(
          'absolute inset-0 rounded-full',
          'bg-glass border border-border-light',
          'backdrop-blur-md',
        )} />

        {/* Progress ring background */}
        <svg
          className="absolute inset-0 w-10 h-10 transform -rotate-90"
          viewBox="0 0 40 40"
        >
          {/* Background circle */}
          <circle
            cx="20"
            cy="20"
            r="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className="text-border opacity-30"
          />

          {/* Progress arc: fills while pulling, then becomes the one spinner while refreshing. */}
          <circle
            cx="20"
            cy="20"
            r="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className={cn(
              'text-accent-aqua',
              isRefreshing &&
                'animate-spin motion-reduce:animate-none transition-[stroke-dashoffset] duration-(--duration-fast)',
            )}
            style={{
              transformOrigin: '20px 20px',
              strokeDashoffset: isRefreshing ? '75px' : 'calc(100.5px * (1 - var(--pull, 0)))',
            }}
            strokeDasharray={100.5}
            strokeLinecap="round"
          />
        </svg>

        {/* Center icon */}
        <div className="absolute inset-0 flex items-center justify-center">
          <div>
            {/* Refresh/arrow icon SVG */}
            <svg
              width="20"
              height="20"
              viewBox="0 0 20 20"
              fill="none"
              className="text-accent-aqua"
            >
              {/* Curved arrow icon */}
              <path
                d="M3 10a7 7 0 1 1 14 0"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
              {/* Arrowhead */}
              <path
                d="M14 6v4h4"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            </svg>
          </div>
        </div>
      </div>
    </div>
  );
}
