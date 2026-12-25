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

/** The pills open where the sign was. A press this soon after was aimed at the sign (a double click), so it picks nothing. */
const REVEAL_READ_MS = 300;

/**
 * The pick at the end of a row, as a sign alone. A tap opens Must, Want and Maybe in the same place, the next tap picks
 * and closes. Escape, a tap elsewhere and the focus elsewhere close it. Without `onPick` it is only the sign, to read.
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
    // A tap or the focus elsewhere closes the pills and leaves the focus there.
    const onAway = (e: Event) => {
      if (!pills?.contains(e.target as Node)) setOpen(false);
    };
    const shownAt = performance.now();
    let early = false;
    const onDown = (e: PointerEvent) => {
      early = e.timeStamp - shownAt < REVEAL_READ_MS;
      if (!early) onAway(e);
    };
    // The rest of an early press, on a pill or on the row behind it, moves no focus and does nothing. A key press has detail 0.
    const onPress = (e: MouseEvent) => {
      if (!early || e.detail === 0) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('focusin', onAway);
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('mousedown', onPress, true);
    document.addEventListener('click', onPress, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('focusin', onAway);
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('mousedown', onPress, true);
      document.removeEventListener('click', onPress, true);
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
        className="w-80 max-w-full origin-left transition duration-(--duration-fast) ease-(--ease-out) starting:opacity-0 starting:[scale:.96_1]"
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
        <CircleAlert aria-hidden="true" className="pointer-events-none absolute right-0 top-1 h-4 w-4 rounded-full bg-bg-primary text-text-danger" />
      ) : (
        sync && (
          <span
            aria-hidden="true"
            data-testid="pick-waiting"
            className={cn(
              'pointer-events-none absolute right-1 top-1.5 h-2.5 w-2.5 rounded-full border-2 border-accent-amber',
              // A save that ends at once never shows it.
              sync === 'saving' && 'transition-opacity delay-400 duration-(--duration-fast) starting:opacity-0',
            )}
          />
        )
      )}
    </span>
  );
}
