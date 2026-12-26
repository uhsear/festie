import React from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { api, parseActivityPage, useAuthStore, useCrewStore, useFestivalStore, resolveFestivalTimeZone } from '@festie/shared';
import { useLiveLocationStore } from '@festie/shared/stores/liveLocationStore';
import type { CrewActivityEntry } from '@festie/shared/types';
import { activityTimeLabel, describeCrewActivity, visibleCrewActivity, crewCopy } from '@festie/shared/utils';
import EmptyState from '../ui/EmptyState';
import StaleNote from './StaleNote';
import Avatar from '../ui/Avatar';
import Skeleton, { SkeletonGroup } from '../ui/Skeleton';
import { loadErrorMessage } from './loadErrorMessage';
import Button from '../ui/Button';
import { Activity } from 'lucide-react';
import { useNow } from '@/hooks/useSetStatus';
import { useShowMoreFocus } from '@/hooks/useShowMoreFocus';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

interface Props {
  crewId: string;
}

interface ActivityPage {
  items: CrewActivityEntry[];
  nextCursor: string | null;
}

// The server returns { items, nextCursor }; event type labels come from CREW_ACTIVITY_LABELS.
// crew:activity (lib/emitter.ts) pushes new events and useCrewQuerySink invalidates
// ['crew-activity', crewId] on it (the 'pages' key below shares that prefix). The 30s
// poll stays as the safety net.
// Web cards are tall, so the feed shows a short list and keeps the rest behind Show more.
const COLLAPSED_LIMIT = 5;

export default function ActivityTab({ crewId }: Props) {
  const navigate = useNavigate();
  const [expanded, setExpanded] = React.useState(false);
  useNow(); // re-render each minute so the relative times keep ticking between refetches
  const members = useCrewStore((s) => s.activeCrew?.members);
  const timeZone = useFestivalStore((s) => resolveFestivalTimeZone(s.currentFestival));
  const sosByUser = useLiveLocationStore((s) => s.sosByUser);
  const selfId = useAuthStore((s) => s.user?.id);
  // Only an SOS with a position has a marker to show, and the link of your own SOS opens its card instead.
  const sosOnMapUserIds = React.useMemo(
    () =>
      new Set(
        Object.values(sosByUser)
          .filter((e) => e.crewId === crewId && e.position && e.userId !== selfId)
          .map((e) => e.userId),
      ),
    [sosByUser, crewId, selfId],
  );
  const { data, error, isLoading, isError, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } = useInfiniteQuery({
    queryKey: ['crew-activity', crewId, 'pages'],
    queryFn: async ({ pageParam }): Promise<ActivityPage> => {
      const url = `/crews/${crewId}/activity${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ''}`;
      const res = await api.get<unknown>(url);
      const cursor = (res as { nextCursor?: unknown } | null)?.nextCursor;
      return { items: parseActivityPage(res), nextCursor: typeof cursor === 'string' && cursor ? cursor : null };
    },
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: !!crewId,
    refetchInterval: 30_000,
  });
  const items = visibleCrewActivity(data?.pages.flatMap((p) => p.items) ?? []);
  const listRef = React.useRef<HTMLUListElement>(null);
  const focusNewRows = useShowMoreFocus();

  if (isLoading) {
    return (
      <SkeletonGroup className="space-y-2">
        <Skeleton variant="text" />
        <Skeleton variant="text" />
        <Skeleton variant="text" />
      </SkeletonGroup>
    );
  }
  if (isError && items.length === 0) {
    return (
      <div>
        <EmptyState
          icon={<Activity className="w-12 h-12" aria-hidden="true" />}
          title="Couldn't load activity"
          description={loadErrorMessage(error, 'Something went wrong loading crew activity.')}
          cta={{ label: RETRY_LABEL, onClick: () => refetch() }}
        />
      </div>
    );
  }
  if (items.length === 0) {
    return (
      <div className="space-y-2">
        <EmptyState
          icon={<Activity className="w-12 h-12" aria-hidden="true" />}
          compact
          title={crewCopy.activityEmptyTitle}
          description={crewCopy.activityEmptyBody}
        />
        {/* A page can filter to nothing while older pages still hold entries. */}
        {hasNextPage && (
          <Button variant="secondary" fullWidth isLoading={isFetchingNextPage} onClick={() => void fetchNextPage()}>
            Show older
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <StaleNote show={isError} onRetry={() => void refetch()} />
      <ul ref={listRef} aria-label="Crew activity" className="space-y-2">
      {(expanded ? items : items.slice(0, COLLAPSED_LIMIT)).map((it) => {
        const { verb, detail, action } = describeCrewActivity(it, timeZone, { members, activeSosUserIds: sosOnMapUserIds });
        return (
          <li
            key={it.id}
            className="crew-activity-rail p-3 rounded-xl bg-bg-card border border-border flex items-start gap-3"
          >
            <Avatar name={it.username || crewCopy.activityActor} size="sm" decorative />
            <div className="flex-1 min-w-0">
              <div className="text-sm text-text-primary [overflow-wrap:anywhere]">
                <span className="font-semibold">{it.username || crewCopy.activityActor}</span> <span className="text-text-secondary">{verb}</span>
                {detail && <span className="text-text-secondary">: {detail}</span>}
              </div>
              <div className="text-xs text-text-muted mt-0.5">{activityTimeLabel(Date.parse(it.created_at))}</div>
              {action === 'show-sos' && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-2"
                  onClick={() => void navigate({ to: '/crew', search: { sos: it.user_id } })}
                >
                  Show on map
                </Button>
              )}
            </div>
          </li>
        );
      })}
      </ul>
      {!expanded && items.length > COLLAPSED_LIMIT && (
        <Button
          variant="secondary"
          fullWidth
          onClick={(e) => {
            focusNewRows(e.currentTarget, listRef.current?.lastElementChild);
            setExpanded(true);
          }}
        >
          Show {items.length - COLLAPSED_LIMIT} more
        </Button>
      )}
      {(expanded || items.length <= COLLAPSED_LIMIT) && hasNextPage && (
        <Button
          variant="secondary"
          fullWidth
          isLoading={isFetchingNextPage}
          onClick={(e) => {
            focusNewRows(e.currentTarget, listRef.current?.lastElementChild);
            void fetchNextPage();
          }}
        >
          Show older
        </Button>
      )}
    </div>
  );
}
