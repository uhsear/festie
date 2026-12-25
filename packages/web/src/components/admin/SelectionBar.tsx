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

const QUIET = 'flex-1 bg-[var(--color-overlay-5)] hover:bg-text-primary/16 lg:flex-none';

/**
 * Bottom bar for bulk actions on the Users and Festivals lists. Under 1024px it floats 8px above the tab bar and
 * 8px from the sides. From there it stands on the bottom edge. The negative margins cancel the gutters of the page
 * and of AdminLayout, but stop at its sidebar. The rem width undocks the bar at large text on a phone, where it
 * would cover the list.
 */
export default function SelectionBar({ count, actionLabel, onAction, onAll, onClear, busy = false, tone = 'danger', note }: Props) {
  if (count === 0) return null;
  return (
    <div
      ref={stickyBarRef}
      role="region"
      aria-label="Selection"
      className={cn(
        'sticky -bottom-2 z-10 -mx-6 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-border-edge bg-bg-card p-3 shadow-lg max-[19rem]:static sm:-mx-8 md:-ml-4 md:-mr-10',
        'lg:-bottom-4 lg:-ml-6 lg:-mr-12 lg:rounded-none lg:border-x-0 lg:border-b-0 lg:px-6 lg:shadow-none',
        'transition-[translate,opacity] duration-(--duration-slow) ease-out starting:translate-y-full starting:opacity-0 motion-reduce:transition-none',
        STICKY_BAR_CONTROLS,
      )}
    >
      <div className="flex min-h-11 basis-full flex-col justify-center pl-1 pr-12 text-sm lg:flex-1 lg:basis-0 lg:pr-0">
        <div className="font-semibold text-text-primary" aria-live="polite">
          {count.toLocaleString('en-US')} selected
        </div>
        {note && <div className="text-text-secondary">{note}</div>}
      </div>
      <div className="flex basis-full flex-wrap gap-2 lg:basis-auto">
        {tone === 'danger' ? (
          <Button type="button" size="lg" variant="ghost" isLoading={busy} loadingLabel="Working…" onClick={onAction} className={cn(QUIET, 'text-text-danger hover:text-text-danger')}>
            {actionLabel}
          </Button>
        ) : (
          <Button type="button" size="lg" isLoading={busy} loadingLabel="Working…" onClick={onAction} className="flex-1 lg:flex-none">
            {actionLabel}
          </Button>
        )}
        {onAll && (
          <Button type="button" size="lg" variant="ghost" disabled={busy} onClick={onAll} className={cn(QUIET, 'text-text-primary')}>
            Select all
          </Button>
        )}
      </div>
      <IconButton
        label="Clear the selection"
        icon={<X className="h-5 w-5" aria-hidden="true" />}
        disabled={busy}
        onClick={onClear}
        className="absolute right-2 top-3 rounded-full lg:static lg:bg-[var(--color-overlay-5)]"
      />
    </div>
  );
}
