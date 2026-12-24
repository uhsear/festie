import Skeleton, { SkeletonGroup } from '../Skeleton';

/**
 * Skeleton for /crew-plan — back link, title line with a chip on the right,
 * the "Meet up" and Home Base card and one list card with 4 rows. Matches crew-plan.tsx.
 */
export default function CrewPlanSkeleton() {
  return (
    <SkeletonGroup className="space-y-4 pb-6 max-w-[600px] lg:max-w-6xl mx-auto w-full">
      <h1 className="sr-only">Crew plan</h1>
      {/* back link: the real link is min-h-11 */}
      <div className="flex min-h-11 items-center">
        <Skeleton className="h-4 w-24" />
      </div>

      {/* title + chip */}
      <div className="flex items-center justify-between gap-2">
        <Skeleton className="h-7 w-[55%]" />
        <Skeleton className="h-6 w-20 rounded-full" />
      </div>

      <div className="page-panes space-y-4 lg:space-y-0">
        {/* Meet up + Home Base card: two sections in one card */}
        <div className="space-y-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-card)] p-4">
          {[0, 1].map((i) => (
            <div key={i} className="space-y-2">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-3.5 w-[60%]" />
              <Skeleton className="h-3 w-[40%]" />
            </div>
          ))}
        </div>

        {/* list card, 4 rows: priority pill, text, trailing Add button */}
        <div className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-card)] p-4">
          <Skeleton className="h-4 w-24" />
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex items-center gap-2" data-testid="crew-plan-row">
              <Skeleton className="h-6 w-16 rounded" />
              <div className="flex flex-1 flex-col gap-1.5">
                <Skeleton className="h-3.5 w-[55%]" />
                <Skeleton className="h-2.5 w-[30%]" />
              </div>
              <Skeleton className="h-9 w-14 rounded-full" />
            </div>
          ))}
        </div>
      </div>
    </SkeletonGroup>
  );
}
