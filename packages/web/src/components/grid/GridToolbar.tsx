import { Share2, ZoomIn, ZoomOut } from 'lucide-react';
import { COPY, clashChip, clashChipA11y } from '@festie/shared/constants';
import { GRID_ZOOM_LEVELS } from '@festie/shared/utils';
import { cn } from '../../lib/utils';
import ClashHatch from '../ui/ClashHatch';

interface GridToolbarProps {
  clashCount: number;
  pickedCount: number;
  viewAsOn: boolean;
  onShowClash: () => void;
  zoom: number;
  onZoom: (next: number) => void;
  exporting: boolean;
  onExport: () => void;
}

const ZOOM_BUTTON = cn(
  'inline-flex items-center justify-center min-h-11 min-w-11 rounded-md cursor-pointer',
  'text-text-secondary hover:text-text-primary hover:bg-bg-secondary',
  'focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2',
  'aria-disabled:opacity-40 aria-disabled:cursor-not-allowed',
);

/** Clash chip, zoom buttons and image export for the schedule grid. */
export default function GridToolbar({
  clashCount,
  pickedCount,
  viewAsOn,
  onShowClash,
  zoom,
  onZoom,
  exporting,
  onExport,
}: GridToolbarProps) {
  return (
    <div className="flex items-center gap-1.5">
      {clashCount > 0 && (
        <button
          type="button"
          onClick={onShowClash}
          aria-label={clashChipA11y(clashCount)}
          className={cn(
            'inline-flex items-center gap-1.5 cursor-pointer',
            'bg-[var(--color-clash-tint)] border border-[var(--color-clash)] text-text-primary rounded-full min-h-11 px-3',
            'text-[length:var(--font-size-12)] font-semibold',
            'focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2',
          )}
        >
          <ClashHatch className="h-4 w-1.5" />
          <span>{clashChip(clashCount)}</span>
        </button>
      )}
      {clashCount === 0 && pickedCount > 0 && !viewAsOn && (
        <span className="inline-flex items-center min-h-11 px-3 text-[length:var(--font-size-12)] text-text-muted">
          {COPY.clash.none}
        </span>
      )}
      {/* The toolbar row scrolls away with the day, so zoom and share float at every width: above the tab bar on phones, left of the Jump to now button on desktop. */}
      <div
        className={cn(
          'flex items-center gap-1.5',
          'fixed left-3 z-30 rounded-full px-1',
          'bottom-[calc(var(--bottom-nav-h,88px)+8px+env(safe-area-inset-bottom,0px))]',
          'lg:bottom-[calc(24px+var(--sos-dock-h,0px))]',
          'bg-bg-card border border-border shadow-lg',
        )}
      >
        <button
          type="button"
          className={ZOOM_BUTTON}
          onClick={() => zoom > 0 && onZoom(zoom - 1)}
          aria-disabled={zoom <= 0 ? 'true' : undefined}
          aria-label={COPY.grid.zoomOut}
          title={COPY.grid.zoomOutHint}
        >
          <ZoomOut aria-hidden="true" className="w-4 h-4" />
        </button>
        <button
          type="button"
          className={ZOOM_BUTTON}
          onClick={() => zoom < GRID_ZOOM_LEVELS.length - 1 && onZoom(zoom + 1)}
          aria-disabled={zoom >= GRID_ZOOM_LEVELS.length - 1 ? 'true' : undefined}
          aria-label={COPY.grid.zoomIn}
          title={COPY.grid.zoomInHint}
        >
          <ZoomIn aria-hidden="true" className="w-4 h-4" />
        </button>
        <span className="sr-only" role="status">
          {COPY.grid.zoomLevelOf.replace('{step}', String(zoom + 1)).replace('{total}', String(GRID_ZOOM_LEVELS.length))}
        </span>
        <button
          className={cn(
            'inline-flex items-center justify-center w-11 h-11 rounded-md cursor-pointer',
            'text-accent-aqua',
            'transition-[background-color,scale]',
            'hover:bg-[color-mix(in_srgb,var(--color-accent-aqua)_24%,transparent)]',
            'press-scale',
            'focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2',
            'aria-busy:opacity-70 aria-busy:cursor-progress',
          )}
          style={{
            background: 'color-mix(in srgb, var(--color-accent-aqua) 12%, transparent)',
            border: '1px solid color-mix(in srgb, var(--color-accent-aqua) 35%, transparent)',
          }}
          onClick={() => !exporting && onExport()}
          title={COPY.grid.shareImageA11y}
          aria-label={COPY.grid.shareImageA11y}
          aria-busy={exporting ? 'true' : 'false'}
          aria-disabled={exporting ? 'true' : undefined}
          type="button"
        >
          <Share2 size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
