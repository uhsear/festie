import React from 'react';
import { X } from 'lucide-react';
import Button from '../ui/Button';
import IconButton from '../ui/IconButton';
import { STICKY_BAR_CONTROLS, stickyBarRef } from '../../lib/stickyBar';
import { cn } from '../../lib/utils';

interface Props {
  count: number;
  actionLabel: string;
  onAction: () => void;
  /** Selects every row. Without it the act stands alone. */
  onAll?: () => void;
  onClear: () => void;
  busy?: boolean;
  /** An act that takes something away is red and quiet here, because it still asks first. Any other act is the filled one. */
  tone?: 'danger' | 'plain';
  note?: string;
}

/**
 * Bottom bar for bulk actions on the Users and Festivals lists. Under 1024px it floats 8px above the tab bar and
 * 8px from the sides: the negative margins cancel the gutters of the page and of AdminLayout. From there it is as wide
 * as the list. It ends below a short list, so it is a whole box with a gap above it, never a strip that needs the
 * window edge. The rem width undocks the bar at large text on a phone, where it would cover the list.
 */
export default function SelectionBar({ count, actionLabel, onAction, onAll, onClear, busy = false, tone = 'danger', note }: Props) {
  if (count === 0) return null;
  return (
    <div
      ref={stickyBarRef}
      role="region"
      aria-label="Selection"
      className={cn(
        'sticky -bottom-2 z-10 -mx-6 mt-4 flex flex-col gap-1 rounded-xl border border-border-edge bg-bg-card p-3 max-[19rem]:static',
        'lg:mx-0 lg:flex-row lg:items-center lg:gap-4',
        'transition-[translate] duration-(--duration-slow) ease-out starting:translate-y-full motion-reduce:transition-none',
        STICKY_BAR_CONTROLS,
      )}
    >
      <div className="flex min-h-11 flex-1 flex-col justify-center pl-2 pr-12 text-sm">
        <div className="font-semibold text-text-primary" aria-live="polite">
          {count.toLocaleString('en-US')} selected
        </div>
        {note && <div className="text-text-secondary">{note}</div>}
      </div>
      <div className="flex flex-wrap gap-2">
        {tone === 'danger' ? (
          <Button type="button" size="lg" variant="quiet" tone="danger" isLoading={busy} loadingLabel="Working…" onClick={onAction} className="grow">
            {actionLabel}
          </Button>
        ) : (
          <Button type="button" size="lg" isLoading={busy} loadingLabel="Working…" onClick={onAction} className="grow">
            {actionLabel}
          </Button>
        )}
        {onAll && (
          <Button type="button" size="lg" variant="quiet" disabled={busy} onClick={onAll} className="grow">
            Select all
          </Button>
        )}
      </div>
      <IconButton
        label="Clear the selection"
        icon={<X aria-hidden="true" />}
        disabled={busy}
        onClick={onClear}
        className="absolute right-2 top-2 lg:static"
      />
    </div>
  );
}
