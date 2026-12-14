import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchManageActivity, type ManageActivityEntry } from '@festie/shared/services/organizer';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { auditActionLabel } from '@festie/shared/utils';
import EmptyState from '../ui/EmptyState';
import LoadingState from '../ui/LoadingState';

interface Props {
  organizationId: string;
}

/** The festival or organization an entry names; a Festie row carries no details. */
const targetName = (entry: ManageActivityEntry): string => {
  const name = entry.details?.name;
  return typeof name === 'string' ? name : '';
};

const when = (iso: string) => {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? '' : new Date(ms).toLocaleString();
};

/** What happened in the organization lately: teammates by name, Festie staff as "Festie support" (owners only). */
export default function ManageActivity({ organizationId }: Props) {
  const activity = useQuery({
    queryKey: ['manage', 'activity', organizationId],
    queryFn: () => fetchManageActivity(organizationId),
    retry: false,
  });

  if (activity.isPending) return <LoadingState label="Loading activity…" />;
  if (activity.isError) {
    return (
      <EmptyState
        illustration="loadError"
        title="Couldn't load the activity"
        description={mapErrorToUserMessage(activity.error, 'Check your connection, then try again.')}
        cta={{ label: 'Retry', onClick: () => void activity.refetch() }}
      />
    );
  }
  const entries: ManageActivityEntry[] = activity.data;
  if (entries.length === 0) {
    return <EmptyState compact title="No activity yet" description="Changes to your festivals and team show up here." />;
  }
  return (
    <section aria-label="Activity" className="space-y-3">
      <p className="text-sm text-text-muted">{entries.length === 1 ? 'The latest change' : `The latest ${entries.length} changes`} by your team and by Festie.</p>
      <ul className="list-none space-y-2 p-0">
        {entries.map((entry) => (
          <li key={entry.id} className="rounded-xl border border-glass-border p-3">
            <p className="text-sm text-text-primary">{targetName(entry) ? `${auditActionLabel(entry.action)}: ${targetName(entry)}` : auditActionLabel(entry.action)}</p>
            <p className="text-xs text-text-muted">
              {entry.actor} · {when(entry.createdAt)}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
