import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';
import type { Priority } from '@festie/shared/types';
import { PRIORITY_SYMBOLS } from '@festie/shared/constants';
import { popPick } from '@/lib/flip';
import { cn } from '@/lib/utils';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import PriorityIcon from '../ui/PriorityIcon';

const PRIORITIES = ['must', 'want-to-see', 'maybe'] as const;
const PRI_KEY: Record<Priority, 'must' | 'want' | 'maybe'> = { must: 'must', 'want-to-see': 'want', maybe: 'maybe' };
// Literal class strings: Tailwind finds classes by scanning source, so they cannot be built from a key.
const ICON_TEXT = { must: 'text-priority-must', want: 'text-priority-want', maybe: 'text-priority-maybe' } as const;
const ACTIVE_CLASS = {
  // Filled coral is reserved for SOS: a must pick is a coral outline with a filled glyph.
  must: ['active-must text-text-primary border-priority-must', 'shadow-[0_0_0_1px_var(--color-coral-a3)]'],
  want: [
    'active-want bg-priority-want text-[var(--text-on-light-accent)] border-priority-want',
    'shadow-[var(--shadow-glow-aqua),0_0_0_1px_var(--color-aqua-a3)]',
  ],
  maybe: [
    'active-maybe bg-priority-maybe text-[var(--text-on-light-accent)] border-priority-maybe',
    'shadow-[var(--shadow-glow-amber),0_0_0_1px_var(--color-amber-a3)]',
  ],
} as const;
// A touch-first device cannot hover, so it expands the trio with a tap. A fine pointer reveals it in CSS.
const TOUCH_FIRST = '(hover: none), (pointer: coarse)';
// Hover puts Must where the resting chip was. A mouse click this soon after was aimed at the chip, so it picks nothing.
const REVEAL_READ_MS = 300;

/**
 * The clock of a pick that is not on the server yet. It sits on the control's corner, so it never changes the
 * control's size, and a save that ends inside the delay never shows it.
 */
export function PendingClock({ state, className }: { state: 'saving' | 'queued'; className?: string }) {
  return (
    <Clock
      className={cn(
        'absolute top-0.75 right-2.25 w-3 h-3 pointer-events-none',
        'transition-opacity duration-(--duration-fast) starting:opacity-0',
        state === 'saving' && 'delay-400',
        className,
      )}
      aria-hidden="true"
      data-testid="pick-pending-clock"
    />
  );
}

interface SetPickControlProps {
  artistName: string;
  myPick: Priority | null | undefined;
  /** The pick is not yet on the server: the active button shows a clock. */
  syncState?: 'saving' | 'queued' | null;
  disabled?: boolean;
  /** A save runs, so the trio ignores a choice. The chip stays enabled: disabled, it would turn grey and drop its focus. */
  saving?: boolean;
  /** A past festival: the pick is shown as a label, not offered. */
  readOnly?: boolean;
  onSelect: (priority: Priority, currentlyActive: boolean) => void;
}

/**
 * One compact pick control. It shows the chosen state with icon and label, and the full trio of
 * Must, Want and Maybe appears on hover or focus (fine pointer) or after one tap (touch).
 * For a fine pointer the resting trio is only clipped, so a keyboard or a screen reader reaches each priority.
 */
export default function SetPickControl({ artistName, myPick, syncState = null, disabled, saving, readOnly, onSelect }: SetPickControlProps) {
  const touchFirst = useMediaQuery(TOUCH_FIRST);
  const [open, setOpen] = useState(false);
  const groupRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const focusToggle = useRef(false);
  const pressedRect = useRef<DOMRect | null>(null);
  const revealedAt = useRef<number | null>(null);
  const expanded = !touchFirst || open;

  // The CSS reveals the trio when the mouse enters the card, not the control. Outside a card the trio is never hidden.
  useEffect(() => {
    const card = groupRef.current?.closest<HTMLElement>('.set-card');
    if (touchFirst || !card) return;
    const onEnter = (e: PointerEvent) => {
      // Focus inside the card has already opened the trio.
      revealedAt.current = e.pointerType === 'mouse' && !card.contains(document.activeElement) ? e.timeStamp : null;
    };
    card.addEventListener('pointerenter', onEnter);
    return () => card.removeEventListener('pointerenter', onEnter);
  }, [touchFirst, readOnly]);

  // Before the first paint of the chip, so it is never seen at rest before it sets off from the pressed button.
  useLayoutEffect(() => {
    if (!open && myPick && pressedRect.current) popPick(toggleRef.current, pressedRect.current);
    pressedRect.current = null;
  }, [open, myPick]);

  useEffect(() => {
    if (open) groupRef.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"], button')?.focus();
    else if (focusToggle.current) toggleRef.current?.focus();
    focusToggle.current = false;
  }, [open]);

  const select = (priority: Priority, active: boolean, button: HTMLElement) => {
    if (touchFirst) {
      if (!active) pressedRect.current = button.getBoundingClientRect();
      focusToggle.current = true;
      setOpen(false);
    } else if (!active) popPick(button);
    onSelect(priority, active);
  };

  const chosen = myPick ? PRIORITY_SYMBOLS[myPick] : null;
  const pendingNote = syncState === 'queued' ? ' (saved on this device, will sync)' : syncState === 'saving' ? ' (saving)' : '';

  if (readOnly) {
    if (!myPick || !chosen) return null;
    return (
      <span className={cn('relative h-11 px-3 gap-1.5 inline-flex items-center rounded-full border', ACTIVE_CLASS[PRI_KEY[myPick]])}>
        <span className={myPick === 'must' ? ICON_TEXT.must : undefined}>
          <PriorityIcon priority={myPick} filled />
        </span>
        <span className="text-xs font-semibold" aria-hidden="true">{chosen.short}</span>
        <span className="sr-only">{`${chosen.label}: ${artistName}${pendingNote}`}</span>
        {syncState && <PendingClock state={syncState} />}
      </span>
    );
  }

  if (!expanded) {
    return (
      <button
        ref={toggleRef}
        type="button"
        className={cn(
          'card-priority-toggle',
          'relative h-11 min-w-11 min-h-11 px-3 gap-1.5 rounded-full flex items-center justify-center',
          'bg-[var(--color-overlay-3)] border border-border-light text-sm text-text-secondary cursor-pointer',
          'transition-[scale] duration-(--duration-fast) ease-(--ease-out) press-scale',
          'focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-[-2px]',
          myPick && ACTIVE_CLASS[PRI_KEY[myPick]],
        )}
        aria-expanded="false"
        aria-label={chosen ? `${chosen.label}: ${artistName}${pendingNote}. Change priority` : `Pick ${artistName}`}
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
      >
        <span className={myPick === 'must' ? ICON_TEXT.must : undefined}>
          <PriorityIcon priority={myPick ?? 'must'} filled={!!myPick} />
        </span>
        <span className="text-xs font-semibold">{chosen ? chosen.short : 'Pick'}</span>
        {syncState && <PendingClock state={syncState} />}
      </button>
    );
  }

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape bubbles up from the child buttons
    <div
      ref={groupRef}
      // A touch pointer makes the buttons 48px tall and the chip is 44px: the margins keep the card's height when they swap.
      className="card-priority flex gap-2 pointer-coarse:-my-0.5"
      role="group"
      aria-label={`Priority for ${artistName}`}
      data-has-pick={myPick ? 'true' : 'false'}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && touchFirst) {
          focusToggle.current = true;
          setOpen(false);
        }
      }}
    >
      {PRIORITIES.map((p) => {
        const active = myPick === p;
        const priKey = PRI_KEY[p];
        const pending = active && !!syncState;
        const pendingSuffix = pending ? (syncState === 'queued' ? ' (saved on this device, will sync)' : ' (saving)') : '';
        return (
          <button
            key={p}
            className={cn(
              'card-priority-btn',
              // Below 360px the single-column card is too narrow for px-3 on all three.
              'relative h-11 min-w-11 min-h-11 px-3 max-[359px]:px-2 gap-1.5 rounded-full',
              'flex items-center justify-center',
              'bg-[var(--color-overlay-3)] border border-border-light',
              'text-sm text-text-muted cursor-pointer',
              'transition-[scale,translate,opacity,box-shadow,background,border-color,color] duration-(--duration-fast) ease-(--ease-out)',
              // The first button takes the chip's place; the others come out from behind it.
              // A literal translate: WebKit drops the variable-based -translate-x-2 inside @starting-style.
              touchFirst && p !== 'must' && 'starting:opacity-0 starting:[translate:-8px]',
              // Not on the active one: the hover fill would hide the pick until the mouse leaves.
              !active && 'hover:border-text-secondary hover:bg-[var(--color-overlay-5)]',
              'focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-[-2px]',
              'press-scale',
              // Active priority states: static glow, no infinite pulse, for list-scroll perf.
              active && ACTIVE_CLASS[priKey],
            )}
            type="button"
            aria-pressed={active ? 'true' : 'false'}
            aria-label={`${PRIORITY_SYMBOLS[p].label}: ${artistName}${pendingSuffix}`}
            // aria-disabled, not disabled: a disabled button drops keyboard focus, which would collapse the trio mid-pick.
            aria-disabled={disabled || saving || undefined}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (disabled || saving) return;
              const shownAt = revealedAt.current;
              revealedAt.current = null;
              // The chosen button was visible at rest, so it is never guarded. A key press has detail 0.
              if (!active && e.detail > 0 && shownAt !== null && e.timeStamp - shownAt < REVEAL_READ_MS) return;
              select(p, active, e.currentTarget);
            }}
          >
            <span className={active && p !== 'must' ? undefined : ICON_TEXT[priKey]}>
              <PriorityIcon priority={p} filled={active} />
            </span>
            <span className={cn('text-xs font-semibold', !active && 'text-text-secondary')}>{PRIORITY_SYMBOLS[p].short}</span>
            {pending && <PendingClock state={syncState} />}
          </button>
        );
      })}
      {!myPick && !touchFirst && (
        <span className="card-pick-hint" aria-hidden="true">
          <PriorityIcon priority="must" filled={false} />
          Pick
        </span>
      )}
    </div>
  );
}
