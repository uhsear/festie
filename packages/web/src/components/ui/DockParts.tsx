// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useRef, type ButtonHTMLAttributes, type PointerEvent, type ReactNode } from 'react';
import { cn } from '../../lib/utils';

type PressProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'title' | 'type'>;

const PRESS_GROUND =
  'rounded hover:bg-[var(--color-overlay-3)] active:bg-[var(--color-overlay-4)]';

/** A press area, or plain content when there is nothing to press. */
function Pressable({ onClick, className, children, ...rest }: PressProps & { children: ReactNode }) {
  if (!onClick) return <div className={className}>{children}</div>;
  return (
    <button type="button" onClick={onClick} className={cn(PRESS_GROUND, 'text-left', className)} {...rest}>
      {children}
    </button>
  );
}

// One-off sizes of the dock are inline styles: they load with the map, not with the first page's style sheet.

/** The upright bar that carries a colour beside a name. Without a height it is as high as the words. */
export function DockRail({ color, height }: { color: string; height?: number }) {
  return (
    <span aria-hidden="true" className="w-1 shrink-0 rounded-full" style={{ backgroundColor: color, height, alignSelf: height ? undefined : 'stretch' }} />
  );
}

interface DockTileProps extends PressProps {
  icon: ReactNode;
  label: string;
  value: string;
  /** Icon beside the words, on a quiet ground: when only one or two tiles share the width. */
  wide?: boolean;
}

/** One answer of the dock: what it is, and how far or how many. */
export function DockTile({ icon, label, value, wide, ...press }: DockTileProps) {
  return (
    <Pressable
      aria-label={`${label}, ${value}`}
      className={cn(
        'flex items-center justify-center whitespace-nowrap',
        wide
          ? 'min-h-[52px] gap-2.5 bg-[var(--color-overlay-3)] px-3 hover:bg-[var(--color-overlay-5)]'
          : 'flex-col gap-0.5 px-0.5 text-center',
      )}
      style={wide ? undefined : { minHeight: 62, minWidth: 52 }}
      {...press}
    >
      {icon}
      <span className="block leading-snug">
        <span className="block font-medium text-text-secondary" style={{ fontSize: 'min(0.75rem, 15.6px)' }}>{label}</span>{' '}
        <span className="block font-semibold tabular-nums text-text-primary" style={{ fontSize: 'min(0.875rem, 18.2px)' }}>{value}</span>
      </span>
    </Pressable>
  );
}

interface DockLineProps extends Omit<PressProps, 'name'> {
  /** Colour of the bar at the left. */
  rail?: string;
  /** Small words over the name. `lead` follows them in bold. */
  cap: string;
  lead?: string;
  /** Time runs out: the lead is amber. */
  urgent?: boolean;
  name: string;
  second: string;
  icon?: ReactNode;
  /** One row of 44, for the smallest screens. */
  slim?: boolean;
}

/** The one line under the tiles: what matters most now. */
export function DockLine({ rail, cap, lead, urgent, name, second, icon, slim, ...press }: DockLineProps) {
  const strong = lead && <b className={cn('font-semibold', urgent ? 'text-accent-amber' : 'text-text-primary')}>{lead}</b>;
  if (slim) {
    return (
      <Pressable className="flex min-h-11 w-full min-w-0 shrink-0 items-center gap-2 px-2 text-sm" {...press}>
        {rail && <DockRail color={rail} height={18} />}
        <span dir="auto" className="min-w-0 truncate font-semibold text-text-primary">{name}</span>{' '}
        <span className="min-w-0 flex-1 truncate text-xs text-text-secondary">{strong || cap}</span>{' '}
        {icon}
      </Pressable>
    );
  }
  return (
    <Pressable className="flex min-h-14 w-full shrink-0 items-center gap-2.5 px-2 py-1" {...press}>
      {rail && <DockRail color={rail} />}
      <span className="block min-w-0 flex-1 leading-snug">
        {(cap || lead) && (
          <span className="block text-xs text-text-secondary">
            {cap}
            {cap && lead && ', '}
            {strong}
          </span>
        )}{' '}
        <span dir="auto" className="line-clamp-2 break-words text-base font-semibold leading-snug text-text-primary">{name}</span>{' '}
        {second && <span className="block break-words text-xs text-text-secondary">{second}</span>}
      </span>
      {icon}
    </Pressable>
  );
}

interface DockRowProps extends Omit<PressProps, 'name'> {
  /** Rail, face, place sign or flag. */
  sign?: ReactNode;
  /** One short word in its own column: "Now", "Next". */
  lead?: ReactNode;
  /** Small words over the name. */
  over?: string;
  name: ReactNode;
  second?: ReactNode;
  /** At the right end, or under the words when they get too narrow. */
  end?: ReactNode;
  icon?: ReactNode;
}

/** A row of the dock. With a sign or a second line it is 56 high with a large name, else 44. */
export function DockRow({ sign, lead, over, name, second, end, icon, ...press }: DockRowProps) {
  const tall = !!(sign || second || over);
  return (
    <Pressable
      className={cn('flex w-full items-center gap-2.5 px-2 py-1 text-sm text-text-primary', tall ? 'min-h-14' : 'min-h-11')}
      {...press}
    >
      {sign}
      {lead && <span className="w-10 shrink-0 font-semibold">{lead}</span>}{' '}
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
        <span className="block min-w-0 leading-snug" style={{ flex: '1 1 8rem' }}>
          {over && <span className="block text-xs text-text-secondary">{over}</span>}{' '}
          <span dir="auto" className={cn('line-clamp-2 break-words', tall && 'text-base font-semibold leading-snug')}>{name}</span>{' '}
          {second && <span className="block break-words text-text-secondary">{second}</span>}
        </span>{' '}
        {end && <span className="whitespace-nowrap tabular-nums text-text-secondary">{end}</span>}
      </span>
      {icon}
    </Pressable>
  );
}

/** Shorter than this a press is a tap, not a swipe. */
const SWIPE_PX = 24;

interface DockHandleProps extends PressProps {
  label: string;
  onPress: () => void;
  onSwipe: (way: 'up' | 'down') => void;
}

/** The handle on the top edge of a dock. Its press area reaches 12 px over the edge. */
export function DockHandle({ label, onPress, onSwipe, ...rest }: DockHandleProps) {
  const from = useRef(0);
  const swiped = useRef(false);
  const start = (e: PointerEvent<HTMLButtonElement>) => {
    from.current = e.clientY;
    swiped.current = false;
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const end = (e: PointerEvent) => {
    const way = e.clientY - from.current;
    if (Math.abs(way) < SWIPE_PX) return;
    swiped.current = true;
    onSwipe(way < 0 ? 'up' : 'down');
  };
  return (
    <button
      type="button"
      aria-label={label}
      onPointerDown={start}
      onPointerUp={end}
      // A mouse also clicks at the end of a swipe. A click from the keyboard has no detail.
      onClick={(e) => (swiped.current && e.detail > 0 ? undefined : onPress())}
      className="absolute inset-x-0 z-[1] flex touch-none justify-center rounded-xl"
      style={{ top: -12, height: 30, paddingTop: 20 }}
      {...rest}
    >
      <span aria-hidden="true" className="rounded-full bg-text-muted opacity-60" style={{ width: 36, height: 4 }} />
    </button>
  );
}
