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
          className="ml-[max(0.75rem,env(safe-area-inset-left))] mr-3 my-1 rounded-lg border border-border bg-bg-card text-sm text-text-primary"
        >
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="flex min-h-11 w-full items-center gap-x-2 px-4 py-2 text-left"
          >
            <Archive className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
            <span className="min-w-0 flex-1 font-semibold">{ARCHIVE_COPY.banner}</span>
            <ChevronDown className={cn('h-4 w-4 shrink-0 text-text-secondary transition-transform', open && 'rotate-180')} aria-hidden="true" />
          </button>
          {open && <p className="px-4 pb-2 text-text-muted">{ARCHIVE_COPY.bannerDetail}</p>}
        </div>
      )}
    </div>
  );
}
