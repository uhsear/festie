import React, { useState } from 'react';
import { Check, Loader2, CloudOff, AlertTriangle } from 'lucide-react';
import { useSaveStatus } from '@festie/shared/hooks';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { useFestivalDataStore } from '@festie/shared/stores/festivalDataStore';
import { formatLastSynced, signalAgeNumeral, signalStateFor } from '@festie/shared/utils';
import type { SaveStatusKind } from '@festie/shared/utils';
import { useVisibleInterval } from '../../hooks/useVisibleInterval';
import { cn } from '../../lib/utils';
import SignalDot from './SignalDot';

const ICON: Record<SaveStatusKind, React.ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' }>> = {
  saved: Check,
  saving: Loader2,
  syncing: Loader2,
  offline: CloudOff,
  failed: AlertTriangle,
};

/**
 * One status line for the Lineup and Picks header: schedule freshness ("Updated 4m ago")
 * and the save state (Saving, Saved, Syncing, Offline, Not saved).
 * It keeps a fixed height. Where it shares a flex line, its width must hold too, or "Saved" wraps a
 * neighbour and the page moves: `compact` shows quiet states as an icon whose width the caller can reserve.
 * The dot carries the signal state by shape (glow while live, none once stale or offline); a stale or
 * offline age reads as a bold numeral. Amber for offline, danger red for failed saves.
 */
export default function ScheduleStatusLine({
  showFreshness,
  compact,
  className,
}: {
  showFreshness: boolean;
  /** Below md, shows a saved or saving state as its icon alone; failed and offline keep their words. */
  compact?: boolean;
  className?: string;
}) {
  const status = useSaveStatus();
  const offlineMode = useUIStore((s) => s.offlineMode);
  const cachedAt = useFestivalDataStore((s) => s._festivalCachedAt);

  // Re-render on a 30s tick so "Updated N ago" keeps advancing from the device clock, offline too.
  const [, setTick] = useState(0);
  useVisibleInterval(() => setTick((n) => n + 1), 30_000, showFreshness && cachedAt != null);

  const updated = showFreshness ? formatLastSynced(cachedAt) : null;
  const signal = cachedAt == null ? null : signalStateFor(cachedAt, offlineMode);
  // Stale and offline lose the glow and lead with the age as a numeral.
  const showAge = cachedAt != null && (signal === 'stale' || signal === 'offline');
  const Icon = status ? ICON[status.kind] : null;
  const spins = status?.kind === 'saving' || status?.kind === 'syncing';
  const quiet = spins || status?.kind === 'saved';

  return (
    <span
      data-testid="schedule-status-line"
      className={cn(
        'ml-auto inline-flex h-6 shrink-0 items-center gap-2 whitespace-nowrap text-xs font-medium tabular-nums text-text-muted',
        // With nothing to show, a phone takes it out of the row: Firefox wraps even an empty slot to a line of its own.
        // It stays mounted, because a live region must exist before its text arrives.
        !updated && !status && 'max-sm:absolute',
        className,
      )}
    >
      {updated && (
        <span
          data-testid="last-synced-badge"
          data-signal={signal}
          title={showAge ? updated : undefined}
          className="inline-flex items-center gap-1.5"
        >
          {signal && <SignalDot state={signal} />}
          {showAge ? (
            <span data-testid="signal-age" className="font-bold text-text-primary">
              <span className="sr-only">{updated}</span>
              <span aria-hidden="true">{signalAgeNumeral(cachedAt)}</span>
            </span>
          ) : (
            updated
          )}
        </span>
      )}
      {/* Live region on the save state only; "Updated N ago" changes every minute and must not be announced. */}
      <span role="status" aria-live="polite" className="inline-flex items-center">
        {status && Icon && (
          <span
            data-testid="save-status-chip"
            className={cn(
              'inline-flex items-center gap-1',
              status.kind === 'offline' && 'text-accent-amber',
              status.kind === 'failed' && 'text-text-danger',
            )}
          >
            <Icon className={cn('w-4 h-4', spins && 'animate-spin motion-reduce:animate-none')} aria-hidden="true" />
            <span className={cn(compact && quiet && 'max-md:sr-only')}>{status.label}</span>
          </span>
        )}
      </span>
    </span>
  );
}
