import { COPY } from '@festie/shared/constants';

// Same width and column split as the loaded page (routes/festival-mode.tsx), so nothing jumps when it arrives.
const PAGE = 'w-full min-w-0 max-w-[560px] lg:max-w-5xl mx-auto pb-[calc(20px+env(safe-area-inset-bottom,0px))]';

function SkeletonCard() {
  return (
    <div className="flex flex-col gap-2 w-full rounded-lg border border-border bg-bg-card p-4">
      <div className="skeleton-shimmer h-[22px] w-[65%]" />
      <div className="skeleton-shimmer h-3.5 w-2/5" />
      <div className="skeleton-shimmer h-3 w-[35%]" />
    </div>
  );
}

function SkeletonSection({ label, cards }: { label: string; cards: number }) {
  return (
    <section className="flex flex-col gap-2" aria-hidden="true">
      <h2 className="type-label font-semibold text-text-primary">{label}</h2>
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
    <div className={PAGE} aria-busy="true" aria-label={`Loading ${COPY.nowNext.name}`} role="status" aria-live="polite">
      <h1 className="sr-only">{COPY.nowNext.name}</h1>
      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-2 lg:gap-8 lg:items-start">
        <div className="flex flex-col gap-6">
          <SkeletonSection label="Now" cards={1} />
          <SkeletonSection label="Up next" cards={2} />
        </div>
        <SkeletonSection label="Crew" cards={1} />
      </div>
    </div>
  );
}
