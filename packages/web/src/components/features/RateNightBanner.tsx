import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { buttonClasses } from '../ui/Button';
import { useFestivalReadOnly } from '@festie/shared/hooks';
import { fetchWrap } from '@festie/shared/services';
import { useAuthStore, useFestivalStore } from '@festie/shared/stores';
import type { WrapResponse } from '@festie/shared/types';
import { festivalPhase, selectSetsToRate } from '@festie/shared/utils';

/** Picks-tab prompt: shown while the festival is live or over and picked sets are still unrated. */
export default function RateNightBanner() {
  const user = useAuthStore((s) => s.user);
  const festival = useFestivalStore((s) => s.currentFestival);
  const days = useFestivalStore((s) => s.days);
  const phase = festivalPhase(festival, days);
  const festivalId = festival?.id;
  const readOnly = useFestivalReadOnly();
  const eligible = !!user && !readOnly && (phase === 'live' || phase === 'post');

  const { data } = useQuery<WrapResponse>({
    queryKey: ['wrap', festivalId],
    queryFn: () => fetchWrap(festivalId!),
    enabled: !!festivalId && eligible,
  });

  if (!festivalId || !data || !eligible) return null;
  const count = selectSetsToRate([...data.planned, ...(data.caughtExtra ?? [])], data.festival).length;
  if (count === 0) return null;

  return (
    <div className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-border bg-bg-card p-4">
      <div className="min-w-0">
        <div className="text-sm font-semibold text-text-primary">
          {count} {count === 1 ? 'set' : 'sets'} to rate
        </div>
        <div className="text-xs text-text-secondary">Rate them while you still remember.</div>
      </div>
      <Link
        to="/rate"
        search={{ festival: festivalId }}
        className={buttonClasses({ size: 'sm', className: 'shrink-0' })}
      >
        Rate now
      </Link>
    </div>
  );
}
