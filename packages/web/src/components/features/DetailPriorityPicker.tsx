import { useId } from 'react';
import type { LucideIcon } from 'lucide-react';
import { useFestivalReadOnly, usePickSync } from '@festie/shared/hooks';
import { Priority } from '@festie/shared/types';
import { PRIORITY_SYMBOLS, SET_SHEET_COPY } from '@festie/shared/constants';
import { popPick } from '../../lib/flip';
import { cn } from '../../lib/utils';
import { priorityLucide } from '../ui/PriorityIcon';
import { PendingClock } from './SetPickControl';

interface Props {
  setId: string;
  myPick: Priority | null;
  priorityBusy: Priority | null | 'clear';
  onPriorityClick: (priority: Priority | null) => Promise<void>;
}

// Icons and labels come from the shared PRIORITY_SYMBOLS set, so the same
// concept renders identically across cards, grid, picks and this panel.
// Tapping the active option clears the pick; "Remove pick" repeats that as text.
const priorityOptions: Array<{ value: Priority; Icon: LucideIcon; label: string; short: string }> = [
  { value: 'must', Icon: priorityLucide('must'), label: PRIORITY_SYMBOLS.must.label, short: PRIORITY_SYMBOLS.must.short },
  { value: 'want-to-see', Icon: priorityLucide('want-to-see'), label: PRIORITY_SYMBOLS['want-to-see'].label, short: PRIORITY_SYMBOLS['want-to-see'].short },
  { value: 'maybe', Icon: priorityLucide('maybe'), label: PRIORITY_SYMBOLS.maybe.label, short: PRIORITY_SYMBOLS.maybe.short },
];

// Selected state mirrors SetPickControl so the same concept reads identically in both places.
// Filled coral is reserved for SOS: a must pick is a coral outline with a filled coral glyph.
const activeStyles: Record<Priority, string> = {
  must: 'border-priority-must text-text-primary shadow-[0_0_0_1px_var(--color-coral-a3)]',
  'want-to-see':
    'border-priority-want bg-priority-want text-[var(--text-on-light-accent)] shadow-[var(--shadow-glow-aqua),0_0_0_1px_var(--color-aqua-a3)]',
  maybe:
    'border-priority-maybe bg-priority-maybe text-[var(--text-on-light-accent)] shadow-[var(--shadow-glow-amber),0_0_0_1px_var(--color-amber-a3)]',
};

const baseButtonClass =
  'relative flex-1 py-3 min-h-[44px] rounded-DEFAULT text-center bg-bg-card border-2 border-border cursor-pointer transition-[background-color,border-color,scale,box-shadow,color] duration-(--duration-med) ease-(--ease-standard) text-text-primary touch-manipulation appearance-none overflow-hidden press-scale focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2';

export default function DetailPriorityPicker({ setId, myPick, priorityBusy, onPriorityClick }: Props) {
  const { sync, retry } = usePickSync(setId);
  const titleId = useId();
  // An archived festival is read-only: a pick shows as a label, and the note at the top of the sheet says why.
  const readOnly = useFestivalReadOnly();
  const pending = sync?.state === 'saving' || sync?.state === 'queued' ? sync.state : null;
  const pendingSuffix = pending === 'queued' ? ' (saved on this device, will sync)' : ' (saving)';
  if (readOnly) {
    const chosen = priorityOptions.find((o) => o.value === myPick);
    if (!chosen) return null;
    return (
      <div data-testid="pick-controls" className="flex items-center gap-2 text-text-primary">
        <span className="sr-only">Your pick:</span>
        <chosen.Icon className={cn('w-5 h-5', chosen.value === 'must' && 'text-priority-must')} fill="currentColor" aria-hidden="true" />
        <span>{chosen.label}</span>
      </div>
    );
  }
  return (
    <div data-testid="pick-controls">
    <span id={titleId} className="sr-only">
      Your pick
    </span>
    <div role="group" aria-labelledby={titleId} className="flex gap-4">
      {priorityOptions.map(({ value: p, Icon, label, short }) => {
        const active = myPick === p;
        const isThisBusy = priorityBusy === p;
        // The active chip stays enabled-looking (aria-disabled) so its fill survives a busy save.
        const locked = priorityBusy !== null;
        return (
          <button
            key={label}
            className={cn(baseButtonClass, active ? activeStyles[p] : 'hover:border-text-muted hover:bg-bg-card-hover')}
            type="button"
            aria-pressed={active ? 'true' : 'false'}
            aria-label={label + (active && pending ? pendingSuffix : '')}
            aria-busy={isThisBusy ? 'true' : 'false'}
            disabled={locked && !active}
            aria-disabled={locked && active ? 'true' : undefined}
            onClick={async (e) => {
              e.preventDefault();
              e.stopPropagation();
              if (locked) return;
              if (!active) popPick(e.currentTarget);
              await onPriorityClick(active ? null : p);
            }}
          >
            {/* Fill the glyph when active, as SetCard's active priority buttons do. */}
            <Icon
              className={cn('w-5 h-5 mx-auto', active && p === 'must' && 'text-priority-must')}
              fill={active ? 'currentColor' : 'none'}
              aria-hidden="true"
            />
            <div className="text-[length:var(--font-size-12)] font-bold mt-1 uppercase tracking-[0.5px]">{short}</div>
            {active && pending && <PendingClock state={pending} className="top-1.5 right-1.5" />}
          </button>
        );
      })}
    </div>
    {myPick && (
      <button
        type="button"
        className="mt-2 text-sm text-text-secondary underline min-h-11 cursor-pointer transition-opacity duration-(--duration-fast) starting:opacity-0 focus-visible:outline-2 focus-visible:outline-accent-aqua"
        disabled={priorityBusy !== null}
        onClick={() => void onPriorityClick(null)}
      >
        Remove pick
      </button>
    )}
    {sync?.state === 'failed' && (
      <div role="status" className="mt-2 text-xs text-text-danger">
        {SET_SHEET_COPY.status.pickNotSaved}{' '}
        <button
          type="button"
          className="inline-flex items-center min-h-[44px] -my-3 px-2 underline cursor-pointer focus-visible:outline-2 focus-visible:outline-accent-aqua"
          onClick={() => void retry()}
        >
          {SET_SHEET_COPY.status.retry}
        </button>
      </div>
    )}
    </div>
  );
}
