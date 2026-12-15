/**
 * Skeleton for /wrap: the poster block first, then the 44 px tab pills, as in the loaded page.
 * The poster takes the carousel's width rules (full row on phones, 480 px at most), 9:16, so the
 * page does not jump when the wrap lands.
 */
export default function WrapSkeleton() {
  return (
    <div className="max-w-lg mx-auto space-y-4 pb-24" role="status" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading wrap…</span>
      {/* poster */}
      <div className="skeleton-shimmer mx-auto aspect-[9/16] w-full max-w-[480px] rounded-lg" data-testid="wrap-poster" aria-hidden="true" />

      {/* tab pills */}
      <div className="flex gap-2" aria-hidden="true">
        <div className="skeleton-shimmer min-h-11 flex-1 rounded-xl" />
        <div className="skeleton-shimmer min-h-11 flex-1 rounded-xl" />
      </div>
    </div>
  );
}
