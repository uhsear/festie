import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { describeEngagementCount, fetchManageEngagement, rankEngagementSets } from '@festie/shared/services/organizer';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import EmptyState from '../ui/EmptyState';
import LoadingState from '../ui/LoadingState';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import { PANEL_CLASS } from '../admin/adminStyles';

interface Props {
  festivalId: string;
  /** The festival's days and stages, only to name the sets. */
  days?: Parameters<typeof rankEngagementSets>[1];
  stages?: Parameters<typeof rankEngagementSets>[2];
}

const TOP_ROWS = 20;

/**
 * How many people picked each set, for a verified organization's own live festival (plan-v3 6.6). The server
 * sends nothing until 20 people joined and hides every count below 5, so this shows no single person.
 */
export default function ManageInterest({ festivalId, days, stages }: Props) {
  const [showAll, setShowAll] = useState(false);
  const interest = useQuery({
    queryKey: ['manage', 'engagement', festivalId],
    queryFn: () => fetchManageEngagement(festivalId),
    retry: false,
  });
  const failed = interest.isError;
  const loaded = interest.data;
  const { available, minJoined, minCount, sets } = loaded ?? { available: false, minJoined: 0, minCount: 0, sets: {} };
  const rows = rankEngagementSets(sets, days, stages);
  return (
    <section aria-label="Interest" className={`space-y-3 ${PANEL_CLASS} p-4`}>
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
              {(showAll ? rows : rows.slice(0, TOP_ROWS)).map((row) => (
                <tr key={row.id} className="border-t border-glass-border text-text-primary">
                  <td className="min-w-0 break-words py-1 pr-2">
                    {row.title}
                    {row.detail && <span className="block text-xs text-text-muted">{row.detail}</span>}
                  </td>
                  <td className="py-1 pr-2 text-right tabular-nums">{describeEngagementCount(row.picks, minCount)}</td>
                  <td className="py-1 text-right tabular-nums">{describeEngagementCount(row.reminders, minCount)}</td>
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
