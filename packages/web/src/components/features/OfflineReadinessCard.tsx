import { useEffect, useRef, useState } from 'react';
import { Check, AlertCircle, ChevronDown, Download, RefreshCw } from 'lucide-react';
import type { SectionReadiness } from '@festie/shared/stores/offlineReadinessStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { OFFLINE_MAP_COPY } from '@festie/shared/constants';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import { offlineActionLabel, offlineCardTitle, timeAgo } from '@festie/shared/utils';
import { useOfflineDownload } from '../../hooks/useOfflineDownload';
import { useVisibleInterval } from '../../hooks/useVisibleInterval';
import { cn } from '../../lib/utils';
import Button from '../ui/Button';
import Skeleton from '../ui/Skeleton';

interface Props {
  festivalId: string;
  /** Shown above the status on a page that is not about one festival. */
  festivalName?: string;
  className?: string;
}

// R18: per-step state renderer.
// pending  -> 8px muted dot
// active   -> 8px aqua pulsing dot + shimmer placeholder label
// done     -> aqua check icon + "saved N ago"
// error    -> coral alert icon + label text + inline retry button
function StepRow({
  label,
  section,
  tick,
  onRetry,
}: {
  label: string;
  section: SectionReadiness;
  tick: number;
  onRetry?: () => void;
}) {
  // tick forces re-render so "saved N ago" advances from the device clock.
  void tick;

  const isPending = section.status === 'idle';
  const isActive = section.status === 'syncing';
  const isDone = section.status === 'ready';
  const isError = section.status === 'error';

  return (
    <li className="flex flex-wrap items-center gap-x-3 py-2">
      {/* Step indicator: pending dot / active pulse / done check / error icon */}
      <span className="flex-shrink-0 flex items-center justify-center w-5 h-5">
        {isDone ? (
          <Check className="w-4 h-4 text-accent-aqua" aria-hidden="true" />
        ) : isError ? (
          <AlertCircle className="w-4 h-4 text-text-danger" aria-hidden="true" />
        ) : isActive ? (
          <span
            className="ambient-loop block w-2 h-2 rounded-full motion-reduce:opacity-60"
            style={{ background: 'var(--color-accent-aqua)', animation: 'offline-step-pulse 900ms ease-in-out infinite' }}
            aria-hidden="true"
          />
        ) : (
          <span className="block w-2 h-2 rounded-full" style={{ background: 'var(--color-border-light)' }} aria-hidden="true" />
        )}
      </span>

      {/* Step label */}
      <span
        className={cn(
          'text-sm font-medium flex-1',
          isDone && 'text-text-primary',
          isActive && 'text-text-secondary',
          isPending && 'text-text-muted',
          isError && 'text-text-danger',
        )}
      >
        {label}
      </span>

      {/* Right-side: status text or retry */}
      <span className="ml-auto flex items-center gap-1.5 text-xs tabular-nums">
        {isPending && <span className="text-text-muted">Not saved</span>}
        {isDone && (
          <span className="text-accent-aqua">
            {section.syncedAt != null ? `saved ${timeAgo(section.syncedAt)}` : 'ready'}
          </span>
        )}
        {isActive && (
          /* Shimmer placeholder while downloading */
          <Skeleton className="h-2.5 w-20 rounded" />
        )}
        {isError && onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="-my-2 inline-flex min-h-11 items-center gap-1 px-2 text-text-danger hover:text-text-primary transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua rounded"
            aria-label={`${RETRY_LABEL} ${label}`}
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            {RETRY_LABEL}
          </button>
        )}
        {isError && !onRetry && (
          <span className="text-text-danger">
            {section.syncedAt != null ? `failed · ${timeAgo(section.syncedAt)}` : 'failed'}
          </span>
        )}
      </span>
    </li>
  );
}

// The map's saved state loads after the first render, so a result counts as news only once a download has run here.
function DownloadAnnouncer({ summary }: { summary: ReturnType<typeof useOfflineDownload>['summary'] }) {
  const isSyncing = summary.overall === 'syncing';
  const [sawDownload, setSawDownload] = useState(isSyncing);
  if (isSyncing && !sawDownload) setSawDownload(true);

  let announcement = '';
  if (isSyncing) announcement = 'Offline download started';
  else if (sawDownload && summary.overall === 'ready') announcement = 'Offline download complete';
  else if (sawDownload && summary.hasError) announcement = 'Offline download failed';

  return (
    <p role="status" className="sr-only">
      {announcement}
    </p>
  );
}

/**
 * Offline download card. One header row (status, action, chevron) with the
 * per-step checklist collapsed by default. State comes from useOfflineDownload,
 * which adds the web-only map archive to the five store sections.
 *
 * The "saved N ago" labels advance from the device clock via a 30s tick,
 * the same offline-honesty pattern as FreshnessChip.
 */
export default function OfflineReadinessCard({ festivalId, festivalName, className }: Props) {
  const { steps, summary, download, isDownloading, mapBytes, hasMap, mapProgress, mapReady, mapMessage, removeMap } =
    useOfflineDownload(festivalId);
  const offlineMode = useUIStore((s) => s.offlineMode);
  const [expanded, setExpanded] = useState(false);

  // 30s tick so "saved N ago" keeps advancing from the device clock.
  const [tick, setTick] = useState(0);
  useVisibleInterval(() => setTick((n) => n + 1), 30_000);

  // Inject the pulse keyframe once. Co-located with the only consumer.
  // prefers-reduced-motion variant collapses the animation.
  const keyframeInjected = useRef(false);
  useEffect(() => {
    if (keyframeInjected.current) return;
    keyframeInjected.current = true;
    const style = document.createElement('style');
    style.dataset.offlineStep = '1';
    style.textContent =
      '@keyframes offline-step-pulse{' +
      '0%,100%{opacity:1;transform:scale(1)}' +
      '50%{opacity:0.45;transform:scale(1.35)}' +
      '}' +
      '@media(prefers-reduced-motion:reduce){' +
      '@keyframes offline-step-pulse{from,to{opacity:0.7;transform:none}}' +
      '}';
    document.head.appendChild(style);
  }, []);

  const deleteMapButton = hasMap && mapReady && (
    <button
      type="button"
      onClick={() => void removeMap()}
      className="mt-2 inline-flex min-h-11 items-center gap-1 px-2 text-xs text-text-secondary hover:text-text-primary transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua rounded"
    >
      Delete downloaded map
    </button>
  );

  // A finished festival offers no download, but a saved map must stay removable.
  if (summary.hidden) return deleteMapButton ? <div className={className}>{deleteMapButton}</div> : null;

  const handleDownload = () => void download();
  const mapMb = mapBytes != null ? ` The map is ${OFFLINE_MAP_COPY.sizeMb(mapBytes)} MB.` : '';
  // The size is visible in the header, before the details open, so people can decide before they download.
  const sizeNote = hasMap && !mapReady && mapBytes != null ? OFFLINE_MAP_COPY.sizeNote(mapBytes) : '';
  const mapPercent = mapProgress != null ? ` Downloading the map: ${Math.round(mapProgress * 100)}%.` : '';
  const description = hasMap
    ? `Saves the schedule, your picks, crew plan, weather, artist art and the festival map so they work with no signal.${mapMb}${mapPercent}`
    : 'Saves the schedule, your picks, crew plan, weather and artist art so they work with no signal. The map needs signal at this festival.';

  return (
    <section
      className={cn('rounded-lg border border-border bg-bg-card px-[min(1rem,16px)]', className)}
      aria-label="Download festival for offline"
    >
      {/* The chevron button's ::after covers the row, so a click on the title opens the details too. Download sits above it. */}
      {/* Laid out from the right end up, so at large text the words move up first and the two buttons share a line while they fit. */}
      <div className="relative isolate flex flex-row-reverse flex-wrap-reverse items-center gap-x-2 gap-y-1 min-h-11 py-1">
        {/* The longest word is "offline", or "Downloading" during a download. */}
        <span className={cn('order-3 flex flex-1 items-center gap-2', isDownloading ? 'min-w-[6.8rem]' : 'min-w-[6.25rem]')}>
          <span className="flex-shrink-0 flex items-center justify-center w-5 h-5">
            {summary.overall === 'ready' ? (
              <Check className="w-4 h-4 text-accent-aqua" aria-hidden="true" />
            ) : summary.overall === 'partial' && summary.hasError ? (
              <AlertCircle className="w-4 h-4 text-text-danger" aria-hidden="true" />
            ) : summary.overall === 'syncing' ? (
              <span
                className="ambient-loop block w-2 h-2 rounded-full motion-reduce:opacity-60"
                style={{ background: 'var(--color-accent-aqua)', animation: 'offline-step-pulse 900ms ease-in-out infinite' }}
                aria-hidden="true"
              />
            ) : (
              <Download className="w-4 h-4 text-text-secondary" aria-hidden="true" />
            )}
          </span>
          <span className="flex-1 min-w-0 text-sm leading-tight font-medium text-text-primary">
            {festivalName && <span className="block text-xs font-normal text-text-secondary">{festivalName}</span>}
            {offlineCardTitle(summary)}
            {sizeNote}
          </span>
        </span>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={handleDownload}
          disabled={offlineMode}
          isLoading={isDownloading}
          loadingLabel={offlineActionLabel(summary, offlineMode)}
          // At large text "Downloading…" is as wide as the card. So the space around it does not grow with the text, and
          // the spinner may stand above it.
          className="order-2 relative z-10 max-w-full flex-wrap gap-y-0 [--spacing:min(0.25rem,4px)]"
        >
          {offlineActionLabel(summary, offlineMode)}
        </Button>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          aria-label="Show offline download details"
          className="order-1 -ml-2 inline-flex flex-shrink-0 items-center justify-center w-11 h-11 rounded-lg text-text-secondary after:content-[''] after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
        >
          <ChevronDown className={cn('w-4 h-4 transition-transform', expanded && 'rotate-180')} aria-hidden="true" />
        </button>
      </div>

      {/* The visible labels stay out of live regions: "saved N ago" ticks every minute and would be re-announced. */}
      <DownloadAnnouncer key={festivalId} summary={summary} />
      {mapMessage && (
        <p role="alert" className="pb-2 text-xs text-text-danger">
          {mapMessage}
        </p>
      )}

      {expanded && (
        <div className="pb-3">
          <p className="text-xs text-text-secondary">{description}</p>
          {mapProgress != null && (
            <progress
              className="mt-2 h-1.5 w-full"
              value={mapProgress}
              max={1}
              aria-label="Map download progress"
            />
          )}
          <ul className="mt-3 divide-y divide-[var(--color-overlay-4)]" aria-label="Offline readiness checklist">
            {steps.map(({ key, label, section }) => (
              <StepRow
                key={key}
                label={label}
                section={section}
                tick={tick}
                onRetry={section.status === 'error' && !offlineMode ? handleDownload : undefined}
              />
            ))}
          </ul>
          {deleteMapButton}
        </div>
      )}
    </section>
  );
}
