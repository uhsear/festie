import { Archive } from 'lucide-react';
import { ARCHIVE_COPY } from '@festie/shared/constants';
import { useFestivalReadOnly } from '@festie/shared/hooks';

/** Shown under the header while the festival on screen is archived: kept for good, read-only. */
export default function ArchivedBanner() {
  const readOnly = useFestivalReadOnly();
  // The status region is always mounted and filled later, so screen readers announce the switch to archived.
  return (
    <div role="status">
      {readOnly && (
        <div
          data-testid="archived-banner"
          className="mx-3 my-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg border border-border bg-bg-card px-4 py-2 text-sm text-text-primary"
        >
          <Archive className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
          <span className="font-semibold">{ARCHIVE_COPY.banner}</span>
          <span className="min-w-0 text-text-muted">{ARCHIVE_COPY.bannerDetail}</span>
        </div>
      )}
    </div>
  );
}
