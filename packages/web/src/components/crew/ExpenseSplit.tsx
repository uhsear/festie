import { useId, type Dispatch, type SetStateAction } from 'react';
import { CalendarDays, Equal, Scale } from 'lucide-react';
import {
  canSplitByDays,
  evenShares,
  formatCents,
  memberSummary,
  splitByDays,
  splitEvenly,
  startUneven,
  toggleSplitMember,
  type checkSplit,
  type splitDraft,
} from '@festie/shared/utils';
import { crewFormCopy } from '@festie/shared/utils/crewFormCopy';
import { useCrewDaysIndex } from '@festie/shared/hooks';
import { useFestivalStore } from '@festie/shared/stores';
import Button from '../ui/Button';
import Input from '../ui/Input';

type Split = ReturnType<typeof splitDraft>;

interface ExpenseSplitProps {
  /** Everybody who can be in the split, with the ones who left when an old split holds them. */
  people: { userId: string; name: string }[];
  split: Split;
  setSplit: Dispatch<SetStateAction<Split>>;
  /** checkSplit() of `split`. */
  checked: ReturnType<typeof checkSplit>;
  totalCents: number;
  currency: string;
  /** Id of the line that says that nobody is in the split. */
  emptyId: string;
}

/** Who shares the expense, and how much each one takes. */
export default function ExpenseSplit({ people, split, setSplit, totalCents, currency, emptyId, checked }: ExpenseSplitProps) {
  const labelId = useId();
  const { splitWith, uneven } = split;
  const each = splitWith.length > 0 && totalCents > 0 ? formatCents(evenShares(totalCents, splitWith)[0]?.cents ?? 0, currency) : null;
  return (
    <div className="space-y-3">
      <div>
        <span id={labelId} className="mb-2 block text-sm font-semibold text-text-primary">
          Split between
        </span>
        <div className="flex flex-wrap gap-2" role="group" aria-labelledby={labelId}>
          {people.map((p) => (
            <Button
              key={p.userId}
              type="button"
              variant="quiet"
              on={splitWith.includes(p.userId)}
              onClick={() => setSplit((s) => toggleSplitMember(s, p.userId))}
              className="max-w-full [overflow-wrap:anywhere]"
            >
              {p.name}
            </Button>
          ))}
        </div>
        {splitWith.length === 0 && (
          <p id={emptyId} role="alert" className="mt-2 text-sm text-[var(--color-text-danger)]">
            {crewFormCopy.expense.splitEmpty}
          </p>
        )}
        {!uneven && each && <p className="mt-2 text-sm tabular-nums text-text-secondary">{`${each} each × ${splitWith.length}`}</p>}
      </div>
      {uneven ? (
        <UnevenShares {...{ people, split, setSplit, checked, totalCents, currency }} />
      ) : (
        <Button type="button" variant="quiet" icon={<Scale />} onClick={() => setSplit((s) => startUneven(s, totalCents))}>
          Split unevenly
        </Button>
      )}
    </div>
  );
}

function UnevenShares({ people, split, setSplit, checked, totalCents, currency }: Omit<ExpenseSplitProps, 'emptyId'>) {
  const daysIndex = useCrewDaysIndex();
  const dayCount = useFestivalStore((s) => s.days.length);
  const { assigned, error } = checked;
  const nameOf = (id: string) => people.find((p) => p.userId === id)?.name ?? 'Crewmate';
  return (
    <div role="group" aria-label="Uneven split" className="space-y-3">
      {people
        .filter((p) => split.splitWith.includes(p.userId))
        .map((p) => (
          <Input
            key={p.userId}
            label={`Amount for ${p.name}`}
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0.01"
            value={split.shareText[p.userId] ?? ''}
            onChange={(e) => {
              const text = e.target.value;
              setSplit((s) => ({ ...s, shareText: { ...s.shareText, [p.userId]: text } }));
            }}
            placeholder="0.00"
            className="tabular-nums"
          />
        ))}
      <p className="text-sm tabular-nums text-text-secondary">
        {assigned === totalCents ? `Adds up to ${formatCents(totalCents, currency)}` : `Left to assign: ${formatCents(totalCents - assigned, currency)}`}
      </p>
      {error && (
        <p role="alert" className="text-sm text-[var(--color-text-danger)]">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {canSplitByDays(split, totalCents, daysIndex, dayCount) && (
          <Button type="button" variant="quiet" icon={<CalendarDays />} onClick={() => setSplit((s) => splitByDays(s, totalCents, daysIndex, dayCount))}>
            By days attending
          </Button>
        )}
        <Button type="button" variant="quiet" icon={<Equal />} onClick={() => setSplit(splitEvenly)}>
          Split evenly
        </Button>
      </div>
      {split.removed.length > 0 && (
        <p className="text-sm text-text-secondary">{memberSummary(split.removed.map(nameOf))} not there any day, so not in this split.</p>
      )}
    </div>
  );
}
