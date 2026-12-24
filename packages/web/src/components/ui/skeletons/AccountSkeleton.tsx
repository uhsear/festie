/**
 * Skeleton for /account — avatar, username field, password section, and
 * push-notifications block. Matches the columns of AccountPage.
 */
export default function AccountSkeleton() {
  return (
    <div
      className="mx-auto max-w-[600px] space-y-4 px-4 pb-24 lg:grid lg:max-w-[60rem] lg:grid-cols-[16rem_minmax(0,1fr)] lg:items-start lg:gap-8 lg:space-y-0 lg:px-0"
      aria-busy="true"
      aria-label="Loading account" role="status" aria-live="polite"
    >
      <span className="sr-only">Loading account…</span>
      {/* avatar row */}
      <div className="flex items-center gap-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-card)] p-4">
        <div className="skeleton-shimmer h-16 w-16 rounded-full" />
        <div className="flex flex-1 flex-col gap-2">
          <div className="skeleton-shimmer h-3.5 w-1/2" />
          <div className="skeleton-shimmer h-8 w-[120px] rounded-md" />
        </div>
      </div>

      {/* form cards */}
      <div className="space-y-4">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="flex flex-col gap-2.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-card)] p-4"
          >
            <div className="skeleton-shimmer h-4 w-2/5" />
            <div className="skeleton-shimmer h-10 w-full rounded-md" />
            {i !== 2 && (
              <div className="skeleton-shimmer h-10 w-full rounded-md" />
            )}
            <div className="skeleton-shimmer mt-1 h-9 w-[120px] rounded-md" />
          </div>
        ))}
      </div>
    </div>
  );
}
