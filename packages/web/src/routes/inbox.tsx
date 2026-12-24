import React, { useEffect, useRef } from 'react';
import { ChevronRight } from 'lucide-react';
import { useNavigate } from '@tanstack/react-router';
import { useFestivalStore } from '@festie/shared/stores/festivalStore';
import { useInboxStore, isInboxItemUnread, INBOX_SAVED_NOTICE, type InboxItem } from '@festie/shared/stores/inboxStore';
import { INBOX_COPY, inboxRowLabel } from '@festie/shared/constants/inboxCopy';
import { NOTIFICATION_SETTINGS_LABEL, timeAgo } from '@festie/shared/utils';
import { inboxItemHasTarget, openInboxItem } from '../lib/pushTargetPath';
import ArtistName from '../components/features/ArtistName';
import EmptyState from '../components/ui/EmptyState';
import Skeleton, { SkeletonGroup } from '../components/ui/Skeleton';

const FOCUS_RING = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua';

function ErrorLine({ onRetry, message }: { onRetry: () => void; message: string }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 py-3 text-sm text-text-secondary">
      <span>{message}</span>
      <button
        type="button"
        onClick={onRetry}
        className={`min-h-11 px-3 font-medium text-accent-aqua underline underline-offset-2 ${FOCUS_RING}`}
      >
        {INBOX_COPY.retry}
      </button>
    </div>
  );
}

/** The artist a notification is about, as its own button under the row. Hidden when the set is not loaded. */
function InboxArtist({ setId }: { setId?: string }) {
  const set = useFestivalStore((s) => (setId ? s.sets.find((x) => x.id === setId) : undefined));
  const separator = useFestivalStore((s) => s.currentFestival?.b2bSeparator);
  if (!set) return null;
  return (
    <div className="pb-2 pl-5 text-sm text-text-secondary">
      Artist: <ArtistName set={set} separator={separator} className="font-medium text-text-primary" />
    </div>
  );
}

export default function InboxView() {
  const navigate = useNavigate();
  const items = useInboxStore((s) => s.items);
  const loaded = useInboxStore((s) => s.loaded);
  const loading = useInboxStore((s) => s.loading);
  const error = useInboxStore((s) => s.error);
  const load = useInboxStore((s) => s.load);
  // Rows unread before this visit keep their dot during it.
  const seenAtOnOpen = useRef(useInboxStore.getState().seenAt);

  useEffect(() => {
    void (async () => {
      await useInboxStore.getState().load();
      await useInboxStore.getState().markAllSeen();
    })();
  }, []);

  const open = (item: InboxItem) => openInboxItem(item, navigate as unknown as Parameters<typeof openInboxItem>[1]);

  return (
    <div className="max-w-2xl mx-auto py-4">
      <h1 className="text-xl font-display font-bold text-text-primary mb-2">{INBOX_COPY.title}</h1>

      {!loaded && loading && items.length === 0 && (
        <SkeletonGroup className="space-y-4 py-3">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex gap-3 pl-5">
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="w-2/3" />
                <Skeleton />
                <Skeleton className="w-1/3" />
              </div>
            </div>
          ))}
        </SkeletonGroup>
      )}

      {error && items.length > 0 && <ErrorLine message={INBOX_SAVED_NOTICE} onRetry={() => void load()} />}

      {error && items.length === 0 && (
        <EmptyState
          illustration="loadError"
          title={INBOX_COPY.error}
          description={error === INBOX_COPY.error ? undefined : error}
          cta={{ label: INBOX_COPY.retry, onClick: () => void load() }}
        />
      )}

      {loaded && items.length === 0 && !error && (
        <EmptyState
          ghostRow="inbox"
          title={INBOX_COPY.emptyTitle}
          description={INBOX_COPY.emptyBody}
          cta={{ label: NOTIFICATION_SETTINGS_LABEL, onClick: () => void navigate({ to: '/account', hash: 'notifications' }) }}
        />
      )}

      {items.length > 0 && (
        <ul className="m-0 list-none divide-y divide-border-subtle p-0">
          {items.map((item) => {
            const unread = isInboxItemUnread(item, seenAtOnOpen.current);
            const ago = timeAgo(Date.parse(item.createdAt));
            const tappable = inboxItemHasTarget(item);
            const rowBody = (
              <>
                  <span
                    aria-hidden="true"
                    className={`mt-2 h-2 w-2 shrink-0 rounded-full ${unread ? 'bg-accent-aqua' : 'bg-transparent'}`}
                  />
                  <span className="min-w-0 flex-1">
                    <span className={`block text-text-primary [overflow-wrap:anywhere] ${unread ? 'font-semibold' : 'font-medium'}`}>{item.title}</span>
                    <span className="block text-sm text-text-secondary [overflow-wrap:anywhere]">{item.body}</span>
                    {/* One meta line, the same shape on every row. */}
                    <span className="block text-xs text-text-secondary [overflow-wrap:anywhere]">
                      {[ago, item.festivalName].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  {tappable && <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-text-muted" aria-hidden="true" />}
              </>
            );
            return (
              <li key={item.id}>
                {tappable ? (
                  <button
                    type="button"
                    onClick={() => open(item)}
                    aria-label={inboxRowLabel(item, ago, unread)}
                    className={`-mx-2 flex w-[calc(100%+1rem)] min-h-11 items-start gap-3 rounded-lg px-2 py-3 text-left hover:bg-bg-card-hover ${FOCUS_RING}`}
                  >
                    {rowBody}
                  </button>
                ) : (
                  <div role="group" aria-label={inboxRowLabel(item, ago, unread)} className="flex w-full min-h-11 items-start gap-3 py-3">
                    {rowBody}
                  </div>
                )}
                <InboxArtist setId={item.data.setId} />
              </li>
            );
          })}
        </ul>
      )}

      {loaded && <p className="mt-4 text-xs text-text-secondary">{INBOX_COPY.footnote}</p>}
    </div>
  );
}
