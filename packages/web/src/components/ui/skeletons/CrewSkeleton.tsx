/**
 * Skeleton for /crew — crew selector + home-base card + 4 tab chips (one per
 * CrewTabBar tab) + the Meet panel (status card + live-location card). Matches
 * what CrewView shows first so the page doesn't jolt when the chunk + crew
 * fetch resolve.
 */
const TAB_COUNT = 4;

export default function CrewSkeleton() {
  return (
    <div className="crew-page space-y-4" aria-busy="true" role="status" aria-live="polite">
      <span className="sr-only">Loading crew…</span>
      {/* crew selector */}
      <div className="skeleton-shimmer h-10 w-full rounded-xl" />

      <div className="space-y-4">
        {/* home-base card */}
        <div className="skeleton-shimmer h-24 w-full rounded-lg opacity-70" />

        {/* tab row */}
        <div className="grid grid-cols-4 gap-1">
          {Array.from({ length: TAB_COUNT }).map((_, i) => (
            <div key={i} className="skeleton-shimmer h-11 rounded-md" data-testid="crew-tab-chip" />
          ))}
        </div>

        {/* Meet panel: status card + live-location card */}
        <div className="skeleton-shimmer h-32 w-full rounded-lg opacity-70" />
        <div className="skeleton-shimmer h-40 w-full rounded-lg opacity-70" />
      </div>
    </div>
  );
}
