/**
 * Skeleton for /crew, in the order the loaded page draws: crew selector, tab row, status
 * chips, faces row, then the Home Base card (Find is the default tab). From lg it takes the
 * page's width and draws the second pane. Pass `withSelector={false}` when the page already
 * shows the real selector, so two switchers never stack.
 */
const TAB_COUNT = 4;

export default function CrewSkeleton({ withSelector = true }: { withSelector?: boolean }) {
  return (
    <div
      className="crew-page space-y-4 max-w-[600px] lg:max-w-6xl mx-auto w-full"
      aria-busy="true"
      role="status"
      aria-live="polite"
    >
      <span className="sr-only">Loading crew…</span>
      {withSelector && <div className="skeleton-shimmer h-10 w-full rounded-xl" data-testid="crew-selector-skeleton" />}

      <div className="space-y-4">
        <div className="space-y-4 lg:space-y-0 lg:flex lg:items-center lg:gap-6">
          {/* tab row */}
          <div className="grid grid-cols-4 gap-1 lg:flex-1">
            {Array.from({ length: TAB_COUNT }).map((_, i) => (
              <div key={i} className="skeleton-shimmer h-11 rounded-md" data-testid="crew-tab-chip" />
            ))}
          </div>

          {/* status chips */}
          <div className="flex gap-2">
            <div className="skeleton-shimmer h-6 w-24 rounded-full" />
            <div className="skeleton-shimmer h-6 w-20 rounded-full" />
          </div>
        </div>

        <div className="page-panes">
          <div className="space-y-4">
            {/* faces row */}
            <div className="skeleton-shimmer h-14 w-full rounded-lg opacity-70" />

            {/* home-base card */}
            <div className="skeleton-shimmer h-24 w-full rounded-lg opacity-70" />
          </div>
          {/* List/Map toggle and meeting points */}
          <div className="max-lg:hidden space-y-4" data-testid="crew-second-pane">
            <div className="skeleton-shimmer h-11 w-full rounded-lg opacity-70" />
            <div className="skeleton-shimmer h-36 w-full rounded-lg opacity-70" />
          </div>
        </div>
      </div>
    </div>
  );
}
