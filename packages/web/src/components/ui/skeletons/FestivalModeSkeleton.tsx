// Same width and column split as the loaded page (routes/festival-mode.tsx), so nothing jumps when it arrives.
const PAGE = 'w-full min-w-0 max-w-[560px] lg:max-w-5xl mx-auto pb-[calc(20px+env(safe-area-inset-bottom,0px))]';

function SkeletonCard() {
  return (
    <div className="fm-card-enter block w-full text-left py-3.5 px-4 bg-glass rounded-lg border border-[var(--color-aqua-a08)] flex flex-col gap-2">
      <div className="skeleton-shimmer h-[22px] w-[65%]" />
      <div className="skeleton-shimmer h-3.5 w-2/5" />
      <div className="skeleton-shimmer h-3 w-[35%]" />
    </div>
  );
}

function SkeletonSection({ label, cards }: { label: string; cards: number }) {
  return (
    <section className="flex flex-col gap-2" aria-hidden="true">
      <h2 className="text-xs font-bold uppercase tracking-[0.08em] text-text-secondary leading-[1.15] font-display">
        {label}
      </h2>
      {Array.from({ length: cards }, (_, i) => (
        <SkeletonCard key={i} />
      ))}
    </section>
  );
}

/**
 * Skeleton for /festival-mode. It reserves the NOW and UP NEXT cards in the left column and
 * the crew card beside them on desktop, matching the loaded layout (the title and clock live
 * in the SubHeader, so there is no header row here).
 */
export default function FestivalModeSkeleton() {
  return (
    <div className={PAGE} aria-busy="true" aria-label="Loading Now & Next" role="status" aria-live="polite">
      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-2 lg:gap-8 lg:items-start">
        <div className="flex flex-col gap-6">
          <SkeletonSection label="NOW" cards={1} />
          <SkeletonSection label="UP NEXT" cards={2} />
        </div>
        <SkeletonSection label="CREW" cards={1} />
      </div>
    </div>
  );
}
