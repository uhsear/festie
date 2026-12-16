import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { describeEngagementCount, fetchManageEngagement } from '@festie/shared/services/organizer';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { formatFestivalDate, formatTime } from '@festie/shared/utils';
import EmptyState from '../ui/EmptyState';
import LoadingState from '../ui/LoadingState';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

interface SetLike {
  id: string;
  artist?: string;
  stageName?: string | null;
  startTime?: string | null;
}

interface Props {
  festivalId: string;
  /** The festival's days, only to name the sets by artist. */
  days?: Array<{ label?: string; date?: string; sets?: SetLike[] }>;
}

const TOP_ROWS = 20;

/**
 * How many people picked each set, for a verified organization's own live festival (plan-v3 6.6). The server
 * sends nothing until 20 people joined and hides every count below 5, so this shows no single person.
 */
export default function ManageInterest({ festivalId, days }: Props) {
  const [showAll, setShowAll] = useState(false);
  const interest = useQuery({
    queryKey: ['manage', 'engagement', festivalId],
    queryFn: () => fetchManageEngagement(festivalId),
    retry: false,
  });
  // The day, stage and start time tell apart the same artist on two days or stages.
  const names = new Map<string, { title: string; detail: string }>();
  for (const day of days ?? []) {
    for (const set of day.sets ?? []) {
      names.set(set.id, { title: set.artist || 'Unnamed set', detail: [day.label || formatFestivalDate(day.date), set.stageName, formatTime(set.startTime ?? undefined)].filter(Boolean).join(' · ') });
    }
  }

  const failed = interest.isError;
  const loaded = interest.data;
  const { available, minJoined, minCount, sets } = loaded ?? { available: false, minJoined: 0, minCount: 0, sets: {} };
  // Most-picked first; a hidden count (null) sorts last. Ties go by reminders, then title, so the order holds between loads.
  // A removed set sorts after every real one.
  const rows = Object.entries(sets).sort(([idA, a], [idB, b]) => {
    const known = (id: string) => (names.has(id) ? 0 : 1);
    return (
      known(idA) - known(idB) ||
      (b.picks ?? -1) - (a.picks ?? -1) ||
      (b.reminders ?? -1) - (a.reminders ?? -1) ||
      (names.get(idA)?.title ?? '').localeCompare(names.get(idB)?.title ?? '') ||
      idA.localeCompare(idB)
    );
  });
  return (
    <section aria-label="Interest" className="space-y-3 rounded-xl border border-glass-border bg-bg-card/60 p-4">
      <h3 className="type-heading text-text-primary">Interest</h3>
      {interest.isPending ? (
        <LoadingState label="Loading interest…" />
      ) : failed ? (
        <EmptyState
          headingLevel={4}
          illustration="loadError"
          title="Couldn't load interest"
          description={mapErrorToUserMessage(interest.error, 'Check your connection, then try again.')}
          cta={{ label: RETRY_LABEL, onClick: () => void interest.refetch() }}
        />
      ) : !available ? (
        <p className="text-sm text-text-muted">
          Counts show once {minJoined} people have joined this festival. This protects the people who joined.
        </p>
      ) : days === undefined ? (
        <LoadingState label="Loading the lineup…" />
      ) : rows.length === 0 ? (
        <p className="text-sm text-text-muted">Nobody has picked a set yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">How many people picked each set</caption>
            <thead>
              <tr className="text-left text-text-muted">
                <th scope="col" className="py-1 pr-2 font-medium">
                  Set
                </th>
                <th scope="col" className="py-1 pr-2 text-right font-medium">
                  Picks
                </th>
                <th scope="col" className="py-1 text-right font-medium">
                  Reminders
                </th>
              </tr>
            </thead>
            <tbody>
              {(showAll ? rows : rows.slice(0, TOP_ROWS)).map(([setId, counts]) => (
                <tr key={setId} className="border-t border-glass-border text-text-primary">
                  <td className="min-w-0 break-words py-1 pr-2">
                    {names.get(setId)?.title ?? 'Removed set'}
                    {names.get(setId)?.detail && <span className="block text-xs text-text-muted">{names.get(setId)?.detail}</span>}
                  </td>
                  <td className="py-1 pr-2 text-right tabular-nums">{describeEngagementCount(counts.picks, minCount)}</td>
                  <td className="py-1 text-right tabular-nums">{describeEngagementCount(counts.reminders, minCount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > TOP_ROWS && (
            <button
              type="button"
              aria-expanded={showAll}
              onClick={() => setShowAll((v) => !v)}
              className="mt-2 inline-flex min-h-11 items-center text-sm text-accent-aqua underline"
            >
              {showAll ? `Show top ${TOP_ROWS}` : `Show all ${rows.length} sets`}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
