import { useState } from 'react';
import { useLocation } from '@tanstack/react-router';
import { Archive, ChevronDown } from 'lucide-react';
import { ARCHIVE_COPY } from '@festie/shared/constants';
import { useFestivalReadOnly } from '@festie/shared/hooks';
import { cn } from '../../lib/utils';

/**
 * Shown under the header while the festival on screen is archived: kept for good, read-only. The title alone shows; a tap opens the detail.
 * It hides on the Wrap, which says by itself that the festival is over.
 */
export default function ArchivedBanner() {
  const readOnly = useFestivalReadOnly();
  const onWrap = useLocation().pathname === '/wrap';
  const [open, setOpen] = useState(false);
  // The status region is always mounted and filled later, so screen readers announce the switch to archived.
  return (
    <div role="status">
      {readOnly && !onWrap && (
        <div
          data-testid="archived-banner"
          className="rounded border border-border-edge bg-bg-card text-sm text-text-primary"
        >
          {/* The whole line opens it, so this is the ground of a Notice around one button, not a Notice with a pill. */}
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="flex min-h-11 w-full items-center gap-x-3 rounded px-4 py-2 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-aqua"
          >
            <Archive className="h-5 w-5 shrink-0 text-accent-aqua" aria-hidden="true" />
            <span className="min-w-0 flex-1 font-semibold">{ARCHIVE_COPY.banner}</span>
            <ChevronDown className={cn('h-5 w-5 shrink-0 text-text-secondary transition-transform motion-reduce:transition-none', open && 'rotate-180')} aria-hidden="true" />
          </button>
          {open && <p className="pb-3 pl-12 pr-4 text-text-secondary">{ARCHIVE_COPY.bannerDetail}</p>}
        </div>
      )}
    </div>
  );
}
