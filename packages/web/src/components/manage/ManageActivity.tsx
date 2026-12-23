import React, { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchManageActivity, type ManageActivityEntry } from '@festie/shared/services/organizer';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { activityTargetName, activityTime, auditActionLabel, groupActivityByDay } from '@festie/shared/utils';
import Button from '../ui/Button';
import EmptyState from '../ui/EmptyState';
import LoadingState from '../ui/LoadingState';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

interface Props {
  organizationId: string;
}

const PAGE_SIZE = 20;
// The server's default page (lib/schemas/organization.ts); the client reads no further.
const SERVER_CAP = 50;

/** What happened in the organization lately: teammates by name, Festie staff as "Festie support" (owners only). */
export default function ManageActivity({ organizationId }: Props) {
  const activity = useQuery({
    queryKey: ['manage', 'activity', organizationId],
    queryFn: () => fetchManageActivity(organizationId),
    retry: false,
  });
  const [shown, setShown] = useState(PAGE_SIZE);
  // The button unmounts when the last page loads, so focus moves to the first row it revealed.
  const [focusFrom, setFocusFrom] = useState<number | null>(null);
  const firstNewRow = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (focusFrom !== null) firstNewRow.current?.focus();
  }, [focusFrom]);

  if (activity.isPending) return <LoadingState label="Loading activity…" />;
  if (activity.isError) {
    return (
      <EmptyState
        headingLevel={3}
        illustration="loadError"
        title="Couldn't load the activity"
        description={mapErrorToUserMessage(activity.error, 'Check your connection, then try again.')}
        cta={{ label: RETRY_LABEL, onClick: () => void activity.refetch() }}
      />
    );
  }
  const entries: ManageActivityEntry[] = activity.data;
  if (entries.length === 0) {
    return <EmptyState compact headingLevel={3} title="No activity yet" description="Changes to your festivals and team show up here." />;
  }
  const visible = entries.slice(0, shown);
  const groups = groupActivityByDay(visible);
  return (
    <section aria-label="Activity" className="space-y-3">
      <p className="text-sm text-text-muted">{entries.length === 1 ? 'The latest change' : `The latest ${entries.length} changes`} by your team and by Festie.{entries.length >= SERVER_CAP && ' Older changes are not listed here.'}</p>
      {groups.map((group) => (
        <div key={group.heading} className="space-y-2">
          <h3 className="type-label text-text-primary">{group.heading}</h3>
          <ul className="list-none space-y-2 p-0">
            {group.items.map(({ entry, ms }) => (
              <li
                key={entry.id}
                ref={visible.indexOf(entry) === focusFrom ? firstNewRow : undefined}
                tabIndex={-1}
                className="rounded-xl border border-glass-border p-3 focus-visible:outline-2 focus-visible:outline-accent-aqua"
              >
                <p className="text-sm text-text-primary">{activityTargetName(entry) ? `${auditActionLabel(entry.action)}: ${activityTargetName(entry)}` : auditActionLabel(entry.action)}</p>
                <p className="text-xs text-text-muted">{Number.isNaN(ms) ? entry.actor : `${entry.actor} · ${activityTime(ms)}`}</p>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {entries.length > shown && (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            setFocusFrom(shown);
            setShown((n) => n + PAGE_SIZE);
          }}
        >
          Show older ({entries.length - shown})
        </Button>
      )}
    </section>
  );
}
