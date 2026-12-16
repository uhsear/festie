import { useEffect, useState } from 'react';
import { Check, Download } from 'lucide-react';
import { useAuthStore } from '@festie/shared/stores/authStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { useFestivalStore } from '@festie/shared/stores/festivalStore';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import {
  festivalPhase,
  offlineActionLabel,
  offlineReminderAt,
  offlineReminderText,
  offlineStatusLabel,
  resolveFestivalTimeZone,
} from '@festie/shared/utils';
import { useOfflineDownload } from '../../hooks/useOfflineDownload';
import { cn } from '../../lib/utils';

const PILL =
  'inline-flex items-center gap-1.5 px-3 rounded-full text-xs font-medium bg-text-secondary/10 text-text-secondary';

function Chip({
  festivalId,
  className,
  remind,
  compact,
}: {
  festivalId: string;
  className?: string;
  remind: boolean;
  compact: boolean;
}) {
  const { summary, download, isDownloading, hasMap } = useOfflineDownload(festivalId);
  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const days = useFestivalStore((s) => s.days);
  const offlineMode = useUIStore((s) => s.offlineMode);

  // 30s tick so "synced N ago" keeps advancing from the device clock.
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  if (summary.hidden) return null;

  if (summary.overall === 'ready') {
    return (
      <div className={cn('flex items-center text-xs tabular-nums', className)}>
        {/* Not a live region: "synced N ago" ticks every minute and would be re-announced. */}
        <span className={cn(PILL, 'min-h-8')}>
          <Check className="w-4 h-4 text-accent-aqua" aria-hidden="true" />
          {offlineStatusLabel(summary)}
        </span>
      </div>
    );
  }

  const label =
    summary.overall === 'partial' && summary.hasError
      ? `Offline download incomplete · ${RETRY_LABEL}`
      : summary.overall === 'partial'
        ? offlineStatusLabel(summary, undefined, hasMap)
        : isDownloading || summary.overall === 'syncing'
          ? 'Downloading for offline…'
          : offlineStatusLabel(summary, undefined, hasMap);
  const busy = isDownloading || summary.overall === 'syncing';
  // Downloading needs signal: offline, say so and disable instead of failing every step.
  const offlineBlocked = offlineMode && !busy;

  // The web side of the day-before reminder: from 18:00 festival time on the
  // eve of day 1 until the pack is ready or the festival is over.
  const remindAt =
    remind && currentFestival?.id === festivalId && festivalPhase(currentFestival, days) !== 'post'
      ? offlineReminderAt(days, { timeZone: resolveFestivalTimeZone(currentFestival), packReady: false })
      : null;
  const showReminder = remindAt !== null && Date.now() >= remindAt;

  const button = (
    <button
      type="button"
      onClick={() => void download()}
      disabled={busy || offlineBlocked}
      aria-busy={busy || undefined}
      className={cn(
        PILL,
        'min-h-11 shrink-0 hover:text-text-primary disabled:opacity-60 disabled:cursor-not-allowed',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua',
      )}
    >
      <Download className="w-4 h-4" aria-hidden="true" />
      {offlineBlocked ? offlineActionLabel(summary, true) : label}
    </button>
  );

  // The reminder and its button are one neutral row. Amber is for a real fault, and this is a plain to-do.
  return (
    <div className={cn('flex flex-wrap items-center gap-2 text-xs tabular-nums', className)}>
      {showReminder ? (
        // Compact (the chip shares a row with other chips): below sm the box and its sentence give way to the button
        // alone. The sentence stays for screen readers. Standing alone, the sentence is the reminder, so it stays visible.
        <div
          className={cn(
            'flex items-center gap-x-3 gap-y-1',
            compact
              ? 'sm:basis-full sm:flex-wrap sm:justify-between sm:rounded-lg sm:border sm:border-border sm:bg-bg-secondary sm:px-3 sm:py-1'
              : 'basis-full flex-wrap justify-between rounded-lg border border-border bg-bg-secondary px-3 py-1',
          )}
        >
          <p className={cn('min-w-0 flex-1 text-sm text-text-secondary', compact && 'max-sm:sr-only')}>{offlineReminderText(hasMap)}</p>
          {button}
        </div>
      ) : (
        button
      )}
    </div>
  );
}

/**
 * One-line offline status for a screen header. Renders nothing for guests or a hidden summary.
 * With `remind`, it also shows the day-before offline banner; pass it on the festival home only. With `compact`, the banner
 * shrinks to its button below sm so the chip can share a row.
 */
export default function OfflineStatusChip({
  className,
  remind = false,
  compact = false,
}: {
  className?: string;
  remind?: boolean;
  compact?: boolean;
}) {
  const user = useAuthStore((s) => s.user);
  const festivalId = useFestivalStore((s) => s.currentFestival?.id ?? null);
  if (!user || !festivalId) return null;
  return <Chip festivalId={festivalId} className={className} remind={remind} compact={compact} />;
}
