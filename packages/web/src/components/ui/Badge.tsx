import React from 'react';
import { cn } from '../../lib/utils';
import PriorityIcon, { PRIORITY_COLOR } from './PriorityIcon';
import QuietFact from './QuietFact';

interface BadgeProps {
  variant?: 'must' | 'want' | 'maybe' | 'count' | 'outline';
  children: React.ReactNode;
  className?: string;
}

const PRIORITY = { must: 'must', want: 'want-to-see', maybe: 'maybe' } as const;

const LINE = 'inline-flex items-center text-[length:var(--font-size-14)]';

/** Old name, kept for its callers: the priority mark with its word, a plain number, or a QuietFact. New code uses those. */
export default function Badge({ variant = 'count', children, className }: BadgeProps) {
  if (variant === 'outline') return <QuietFact className={className}>{children}</QuietFact>;

  // A number beside a priority heading: that heading already has the mark.
  if (variant === 'count' || typeof children === 'number') {
    return <span className={cn(LINE, 'font-medium tabular-nums text-text-secondary', className)}>{children}</span>;
  }

  const priority = PRIORITY[variant];
  return (
    <span className={cn(LINE, 'gap-1.5 font-semibold text-text-primary', className)}>
      <span className="inline-flex shrink-0" style={{ color: PRIORITY_COLOR[priority] }}>
        <PriorityIcon priority={priority} filled />
      </span>
      {children}
    </span>
  );
}
