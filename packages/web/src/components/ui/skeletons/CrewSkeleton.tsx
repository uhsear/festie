/**
 * Skeleton for /crew, in the order the loaded page draws: crew selector, tab row, status
 * chips, faces row, then the Home Base card (Find is the default tab). Pass
 * `withSelector={false}` when the page already shows the real selector, so two
 * switchers never stack.
 */
const TAB_COUNT = 4;

export default function CrewSkeleton({ withSelector = true }: { withSelector?: boolean }) {
  return (
    <div className="crew-page space-y-4" aria-busy="true" role="status" aria-live="polite">
      <span className="sr-only">Loading crew…</span>
      {withSelector && <div className="skeleton-shimmer h-10 w-full rounded-xl" data-testid="crew-selector-skeleton" />}

      <div className="space-y-4">
        {/* tab row */}
        <div className="grid grid-cols-4 gap-1">
          {Array.from({ length: TAB_COUNT }).map((_, i) => (
            <div key={i} className="skeleton-shimmer h-11 rounded-md" data-testid="crew-tab-chip" />
          ))}
        </div>

        {/* status chips */}
        <div className="flex gap-2">
          <div className="skeleton-shimmer h-6 w-24 rounded-full" />
          <div className="skeleton-shimmer h-6 w-20 rounded-full" />
        </div>

        {/* faces row */}
        <div className="skeleton-shimmer h-14 w-full rounded-lg opacity-70" />

        {/* home-base card */}
        <div className="skeleton-shimmer h-24 w-full rounded-lg opacity-70" />
      </div>
    </div>
  );
}
