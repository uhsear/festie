import React from 'react';
import { cn } from '@/lib/utils';
import { Check } from 'lucide-react';
import Meter from '../ui/Meter';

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
  // Rows with a hairline between them. The line under your own answer is aqua; the check beside its name says it.
  const row = cn(
    'block w-full min-h-14 py-2 text-left border-b transition-colors duration-(--duration-med)',
    isMine ? 'border-accent-aqua/40' : 'border-glass-border',
  );
  const body = (
    <>
      <Meter
        value={pct}
        lead={isWinning}
        number={`${pct}%`}
        label={
          <span className="flex items-center gap-2 text-base font-semibold">
            <span className="min-w-0 break-words">{text}</span>
            {isMine && <Check className="w-4 h-4 text-accent-aqua shrink-0" aria-hidden="true" />}
          </span>
        }
        fillClassName="crew-poll-bar"
      />
      {voterLine && <span className="mt-1 block text-sm text-text-secondary break-words">{voterLine}</span>}
    </>
  );

  // An ended poll is a result, not a control: plain text stays readable in order and a disabled button does not.
  if (disabled) {
    return (
      <div className={row}>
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
      className={cn(row, 'hover:bg-[var(--color-overlay-2)] active:bg-[var(--color-overlay-4)]', isPending && 'cursor-progress')}
    >
      {body}
    </button>
  );
}
