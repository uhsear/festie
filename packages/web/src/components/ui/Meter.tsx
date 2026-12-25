import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';

interface MeterProps {
  /** 0 to 100. */
  value: number;
  /** The word or name on the line above the bar. The bar itself is not read aloud, so the words must tell the value. */
  label?: ReactNode;
  /** The number at the end of that line. */
  number?: ReactNode;
  /** The bold number leads. */
  lead?: boolean;
  /** aqua: your own choice or progress. neutral: a count to compare. */
  tone?: 'aqua' | 'neutral';
  className?: string;
  /** For the moving part, for example an entrance. */
  fillClassName?: string;
}

/** Bar of 8px with pill ends, with its word and its number on one line above. */
export default function Meter({ value, label, number, lead = false, tone = 'aqua', className, fillClassName }: MeterProps) {
  const share = Math.min(1, Math.max(0, value / 100));
  return (
    <div className={className}>
      {(label !== undefined || number !== undefined) && (
        <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm text-text-primary">
          <span className="min-w-0 break-words">{label}</span>
          {number !== undefined && <span className={cn('shrink-0 tabular-nums', lead && 'font-bold')}>{number}</span>}
        </div>
      )}
      <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-[var(--color-overlay-5)]">
        <div
          className={cn(
            'h-full w-full origin-left transition-transform duration-(--duration-slow) ease-(--ease-out)',
            tone === 'neutral' ? 'bg-control-meter forced-colors:bg-[CanvasText]' : 'bg-accent-aqua forced-colors:bg-[Highlight]',
            fillClassName,
          )}
          // The scale also narrows the corner, so the corner is that much wider first and ends as a round 4px.
          style={{ transform: `scaleX(${share})`, borderRadius: share > 0 ? `${4 / share}px / 4px` : undefined }}
        />
      </div>
    </div>
  );
}
