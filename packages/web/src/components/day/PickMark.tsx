import { useEffect, useRef, useState } from 'react';
import { CircleAlert } from 'lucide-react';
import { PRIORITY_SYMBOLS } from '@festie/shared/constants/config';
import type { Priority } from '@festie/shared/types';
import { pickMarkLabel, type RowPick } from '@festie/shared/utils/dayRows';
import { cn } from '../../lib/utils';
import IconButton from '../ui/IconButton';
import PickPills from '../ui/PickPills';
import PriorityIcon, { PRIORITY_COLOR } from '../ui/PriorityIcon';

/** The sign of a pick, to read. With `word` it says Must, Want or Maybe beside it. */
export function PickSign({ priority, word = false }: { priority: Priority; word?: boolean }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-text-primary">
      <span className="inline-flex" style={{ color: PRIORITY_COLOR[priority] }}>
        <PriorityIcon priority={priority} filled />
      </span>
      <span className={word ? undefined : 'sr-only'}>{PRIORITY_SYMBOLS[priority].short}</span>
    </span>
  );
}

/**
 * The pick at the end of a row, as a sign alone. A tap opens Must, Want and Maybe in the same place, the next tap picks
 * and closes. Escape and a tap elsewhere close it. Without `onPick` it is only the sign, to read.
 */
export default function PickMark({ name, current, onPick, sync, word = true }: RowPick & { name: string }) {
  const [open, setOpen] = useState(false);
  const pillsRef = useRef<HTMLDivElement>(null);
  const markRef = useRef<HTMLButtonElement>(null);
  const focusMark = useRef(false);

  useEffect(() => {
    if (!open) {
      if (focusMark.current) markRef.current?.focus();
      focusMark.current = false;
      return;
    }
    const pills = pillsRef.current;
    (pills?.querySelector<HTMLElement>('[aria-pressed="true"]') ?? pills?.querySelector('button'))?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // A sheet around the row listens on the document. This runs first, so one Escape closes the pills and not the sheet.
      e.stopPropagation();
      focusMark.current = true;
      setOpen(false);
    };
    // A tap elsewhere leaves the focus where the tap put it.
    const onDown = (e: PointerEvent) => {
      if (!pills?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [open]);

  if (!onPick) return current ? <PickSign priority={current} word={word} /> : null;

  if (open) {
    return (
      <PickPills
        ref={pillsRef}
        name={name}
        current={current}
        onPick={(next) => {
          focusMark.current = true;
          setOpen(false);
          onPick(next);
        }}
        // A literal scale: WebKit drops the variable-based scale-x-* inside @starting-style.
        className="w-80 max-w-full origin-left transition-[opacity,scale] duration-(--duration-fast) ease-(--ease-out) starting:opacity-0 starting:[scale:.96_1]"
      />
    );
  }

  return (
    // The sign stands on the edge of the page. Its touch area reaches past it, but never past the 16px beside the page.
    <span className="relative -mr-[min(0.75rem,16px)] inline-flex">
      <IconButton
        ref={markRef}
        label={pickMarkLabel(name, { current, sync })}
        aria-expanded={false}
        onClick={() => setOpen(true)}
        icon={
          <span className="inline-flex" style={current ? { color: PRIORITY_COLOR[current] } : undefined}>
            <PriorityIcon priority={current ?? 'must'} filled={!!current} />
          </span>
        }
      />
      {sync === 'failed' ? (
        <CircleAlert aria-hidden="true" className="pointer-events-none absolute right-0.5 top-1 size-4 rounded-full bg-bg-primary text-text-danger" />
      ) : (
        sync && (
          <span
            aria-hidden="true"
            data-testid="pick-waiting"
            className={cn(
              'pointer-events-none absolute right-1 top-1.5 size-2.5 rounded-full border-2 border-accent-amber',
              // A save that ends at once never shows it.
              sync === 'saving' && 'transition-opacity delay-400 duration-(--duration-fast) starting:opacity-0',
            )}
          />
        )
      )}
    </span>
  );
}
