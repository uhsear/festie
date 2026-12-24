import React from 'react';
import { cn } from '@/lib/utils';
import { Check } from 'lucide-react';

interface PollOptionButtonProps {
  pollId: string;
  optionIndex: number;
  text: string;
  pct: number;
  isMine: boolean;
  isWinning: boolean;
  isPending: boolean;
  voterLine: string;
  disabled?: boolean;
  onVote: (pollId: string, optionIndex: number) => void;
}

export default function PollOptionButton({
  pollId,
  optionIndex,
  text,
  pct,
  isMine,
  isWinning,
  isPending,
  voterLine,
  disabled = false,
  onVote,
}: PollOptionButtonProps) {
  const frame = cn(
    'w-full min-h-11 relative rounded-xl transition-colors text-left overflow-hidden',
    isMine
      ? 'border-2 border-accent-aqua'
      : isWinning
        ? 'border-2 border-dashed border-accent-aqua/60'
        : 'border border-glass-border',
  );
  const body = (
    <>
      {/* R26: slow-duration ease-out on scaleX change (compositor only). prefers-reduced-motion collapses
           CSS transitions globally via animations.css — no JS gate needed. */}
      <div
        aria-hidden="true"
        className={cn(
          'crew-poll-bar absolute inset-y-0 left-0 w-full origin-left',
          'transition-[transform,background-color] duration-(--duration-slow) ease-out',
          isMine ? 'bg-accent-aqua/30' : isWinning ? 'bg-accent-aqua/15' : 'bg-text-muted/10',
        )}
        style={{ transform: `scaleX(${pct / 100})` }}
      />
      <div className="relative flex items-center justify-between px-3 py-2">
        <span className="min-w-0 flex flex-col">
          <span className="text-sm text-text-primary flex items-center gap-2">
            {isMine && <Check className="w-4 h-4 text-accent-aqua flex-shrink-0" />}
            <span className="break-words">{text}</span>
          </span>
          {voterLine && <span className="text-xs text-text-muted break-words">{voterLine}</span>}
        </span>
        <span
          className={cn('text-xs font-medium flex-shrink-0 ml-2', isMine ? 'text-accent-aqua' : 'text-text-secondary')}
        >
          {pct}%
        </span>
      </div>
    </>
  );

  // An ended poll is a result, not a control: plain text stays readable in order and a disabled button does not.
  if (disabled) {
    return (
      <div className={frame}>
        {body}
        {(isMine || isWinning) && (
          <span className="sr-only">{[isMine && 'your vote', isWinning && 'leading'].filter(Boolean).join(', ')}</span>
        )}
      </div>
    );
  }

  return (
    <button
      onClick={() => {
        if (!isPending) onVote(pollId, optionIndex);
      }}
      // aria-disabled, not disabled, while a vote is in flight: a disabled button drops keyboard focus.
      aria-disabled={isPending ? 'true' : undefined}
      aria-label={`${text}, ${pct} percent${isWinning ? ', leading' : ''}${voterLine ? ', ' + voterLine : ''}`}
      aria-pressed={isMine ? 'true' : 'false'}
      aria-busy={isPending ? 'true' : 'false'}
      className={cn(frame, 'active:bg-bg-card-hover', !isMine && !isWinning && 'hover:border-aqua-a12', isPending && 'opacity-60')}
    >
      {body}
    </button>
  );
}
