import { useCrewDaysIndex } from '@festie/shared/hooks';
import { dayAnswerText, memberDayChips } from '@festie/shared/utils';
import type { FestivalDay } from '@festie/shared/types';
import { cn } from '../../lib/utils';

/** Small per-day answer chips under a member's name. No answers: renders nothing. */
export default function MemberDayChips({
  userId,
  name,
  days,
  past,
}: {
  userId: string;
  name: string;
  days: FestivalDay[];
  /** The festival has ended, so a screen reader hears "went", not "going". */
  past?: boolean;
}) {
  const index = useCrewDaysIndex();
  const { chips } = memberDayChips(index, userId, days);
  if (chips.length === 0) return null;
  return (
    // Zero width that fills its box: many chips wrap here and never widen the name box, which would drop the row's buttons a line.
    <ul aria-label={name} className="mt-0.5 flex w-0 min-w-full flex-wrap gap-1">
      {chips.map((c) => (
        <li
          key={c.dayIndex}
          className={cn(
            'rounded-full border px-1.5 text-xs',
            c.answer === 'going' && 'border-accent-aqua bg-accent-aqua/20 text-text-primary',
            c.answer === 'maybe' && 'border-accent-aqua text-text-primary',
            c.answer === 'no' && 'border-border-light text-text-muted line-through',
          )}
        >
          {c.label}
          <span className="sr-only">{`, ${dayAnswerText(c.answer, past)}`}</span>
        </li>
      ))}
    </ul>
  );
}
