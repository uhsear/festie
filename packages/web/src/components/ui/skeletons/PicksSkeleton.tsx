/**
 * Skeleton for /picks -- a view-tab toolbar, then the default By-day layout:
 * a day header with plan-row cards, mirroring PicksPlanRow so the page does not jump on load.
 */
export default function PicksSkeleton() {
  return (
    <div className="pb-5" aria-busy="true" aria-label="Loading picks" role="status" aria-live="polite">
      <div className="mb-3 flex flex-wrap gap-2 pointer-events-none" data-testid="picks-skeleton-toolbar">
        {[88, 72, 96, 64].map((w) => (
          <div key={w} className="skeleton-shimmer h-11 rounded-full" style={{ width: w }} />
        ))}
      </div>
      {[3, 2].map((count, day) => (
        <div key={day} className="mb-4">
          <div className="mb-3 pb-2.5 border-b border-border-light">
            <div className="skeleton-shimmer h-4 w-[30%]" />
          </div>
          {Array.from({ length: count }).map((_, i) => (
            <div
              key={i}
              className="pick-item flex flex-col gap-1.5 pl-4 pr-2 py-3 bg-bg-card border border-border rounded-lg mb-2 pointer-events-none"
            >
              <div className="skeleton-shimmer h-4 w-[70%]" />
              <div className="skeleton-shimmer h-3 w-[35%]" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
