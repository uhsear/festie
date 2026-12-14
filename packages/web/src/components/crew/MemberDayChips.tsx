import { useCrewDaysIndex } from '@festie/shared/hooks';
import { memberDayChips } from '@festie/shared/utils';
import type { FestivalDay } from '@festie/shared/types';
import { cn } from '../../lib/utils';

const ANSWER_TEXT = { going: 'going', maybe: 'maybe', no: 'not going' } as const;

/** Small per-day answer chips under a member's name. No answers: renders nothing. */
export default function MemberDayChips({
  userId,
  name,
  days,
}: {
  userId: string;
  name: string;
  days: FestivalDay[];
}) {
  const index = useCrewDaysIndex();
  const { chips } = memberDayChips(index, userId, days);
  if (chips.length === 0) return null;
  return (
    <ul aria-label={name} className="mt-0.5 flex flex-wrap gap-1">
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
          <span className="sr-only">{`, ${ANSWER_TEXT[c.answer]}`}</span>
        </li>
      ))}
    </ul>
  );
}
