import React, { useEffect, useRef } from 'react';
import { CalendarDays, ChevronRight, Megaphone, Settings, Wallet, type LucideIcon } from 'lucide-react';
import { useNavigate } from '@tanstack/react-router';
import { useAnnouncementStore } from '@festie/shared/stores/announcementStore';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import { useFestivalStore } from '@festie/shared/stores/festivalStore';
import { useInboxStore, isInboxItemUnread, INBOX_SAVED_NOTICE, type InboxItem } from '@festie/shared/stores/inboxStore';
import { INBOX_COPY, inboxRowLabel, inboxRowLine } from '@festie/shared/constants/inboxCopy';
import { NOTIFICATION_SETTINGS_LABEL, crewMemberName, groupActivityByDay, memberAvatarUrl } from '@festie/shared/utils';
import {
  inboxAge,
  inboxAgo,
  inboxRowPerson,
  inboxRowSign,
  isUrgentInboxItem,
  type InboxSignName,
} from '@festie/shared/utils/inboxRow';
import { inboxItemHasTarget, openInboxItem } from '../lib/pushTargetPath';
import { AlertsSign, CrewsSign, FailedSign, PollSign, RideSign, TimeSign } from '../lib/conceptIcons';
import { cn } from '../lib/utils';
import ArtistName from '../components/features/ArtistName';
import SectionLabel from '../components/features/SectionLabel';
import Avatar from '../components/ui/Avatar';
import Button from '../components/ui/Button';
import EmptyState from '../components/ui/EmptyState';
import FestieIcon from '../components/ui/FestieIcon';
import IconButton from '../components/ui/IconButton';
import Skeleton, { SkeletonGroup } from '../components/ui/Skeleton';

const SIGN_ICON: Record<Exclude<InboxSignName, 'flag'>, LucideIcon> = {
  bell: AlertsSign,
  'calendar-days': CalendarDays,
  car: RideSign,
  'circle-alert': FailedSign,
  clock: TimeSign,
  megaphone: Megaphone,
  users: CrewsSign,
  vote: PollSign,
  wallet: Wallet,
};

const TONE_INK = { danger: 'text-text-danger', warning: 'text-status-warning' };

/** The face of the member a row is about, or the sign of the thing, with the unread dot on it. */
function InboxLead({ item, urgent, unread }: { item: InboxItem; urgent: boolean; unread: boolean }) {
  const person = useCrewStore((s) => inboxRowPerson(item, s.crewMembers, s.activeCrew?.id));
  const sign = inboxRowSign(item, urgent);
  const Icon = sign && sign.name !== 'flag' ? SIGN_ICON[sign.name] : null;
  return (
    <span aria-hidden="true" className="relative flex shrink-0">
      {person ? (
        <Avatar name={crewMemberName(person)} image={memberAvatarUrl(person)} size="md" decorative />
      ) : (
        <span
          className={cn(
            'flex-center size-10 rounded-full bg-[var(--color-overlay-5)] text-text-primary',
            sign?.tone && TONE_INK[sign.tone],
            // News of a kind this version does not know: drawn unsure.
            !sign && 'border-2 border-dashed border-text-secondary bg-transparent',
          )}
        >
          {Icon ? <Icon className="size-5" /> : sign && <FestieIcon name="meet" className="size-5" />}
        </span>
      )}
      {unread && <span className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-accent-aqua ring-2 ring-bg-primary" />}
    </span>
  );
}

/** The artist a notification is about, as its own button under the row. Hidden when the set is not loaded. */
function InboxArtist({ setId }: { setId?: string }) {
  const set = useFestivalStore((s) => (setId ? s.sets.find((x) => x.id === setId) : undefined));
  const separator = useFestivalStore((s) => s.currentFestival?.b2bSeparator);
  if (!set) return null;
  return (
    <div className="pb-3 pl-14 text-sm text-text-secondary [overflow-wrap:anywhere]">
      Artist: <ArtistName set={set} separator={separator} className="font-medium text-text-primary" />
    </div>
  );
}

function InboxRow({ item, ms, unread, urgent, onOpen }: { item: InboxItem; ms: number; unread: boolean; urgent: boolean; onOpen: (item: InboxItem) => void }) {
  const age = inboxAge(ms);
  const tappable = inboxItemHasTarget(item);
  const line = inboxRowLine(item, urgent);
  const label = inboxRowLabel({ title: item.title, body: line }, inboxAgo(age), unread);
  const row = 'flex min-h-14 items-start gap-x-4 py-3 @max-[14rem]:flex-wrap';
  const rowBody = (
    <>
      <InboxLead item={item} urgent={urgent} unread={unread} />
      <span className="min-w-0 flex-1">
        <span className={cn('block text-text-primary [overflow-wrap:anywhere]', unread ? 'font-semibold' : 'font-medium')}>{item.title}</span>
        {/* Without the spaces the row reads as one word to a check of its name. */}{' '}
        <span className="block text-sm text-text-secondary [overflow-wrap:anywhere]">{line}</span>{' '}
      </span>
      {/* As high as the first line of the title, so the age stands beside it. With large text it goes under the words. */}
      <span className="flex h-6 shrink-0 items-center gap-1 text-xs tabular-nums text-text-secondary @max-[14rem]:basis-full @max-[14rem]:pl-14">
        {age}
        {tappable && <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />}
      </span>
    </>
  );
  return (
    <li className="@container">
      {tappable ? (
        <button
          type="button"
          onClick={() => onOpen(item)}
          aria-label={label}
          className={cn(
            row,
            '-mx-2 w-[calc(100%+1rem)] rounded px-2 text-left hover:bg-[var(--color-overlay-4)]',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua',
          )}
        >
          {rowBody}
        </button>
      ) : (
        <div role="group" aria-label={label} className={row}>
          {rowBody}
        </div>
      )}
      <InboxArtist setId={item.data.setId} />
    </li>
  );
}

export default function InboxView() {
  const navigate = useNavigate();
  const items = useInboxStore((s) => s.items);
  const loaded = useInboxStore((s) => s.loaded);
  const loading = useInboxStore((s) => s.loading);
  const error = useInboxStore((s) => s.error);
  const load = useInboxStore((s) => s.load);
  const announcements = useAnnouncementStore((s) => s.items);
  // Rows unread before this visit keep their dot during it.
  const seenAtOnOpen = useRef(useInboxStore.getState().seenAt);

  useEffect(() => {
    void (async () => {
      await useInboxStore.getState().load();
      await useInboxStore.getState().markAllSeen();
    })();
  }, []);

  const open = (item: InboxItem) => openInboxItem(item, navigate as unknown as Parameters<typeof openInboxItem>[1]);
  const openSettings = () => void navigate({ to: '/account', hash: 'notifications' });
  const empty = loaded && items.length === 0 && !error;

  return (
    <div className="mx-auto w-full max-w-160">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h1 className="type-heading m-0 text-text-primary">{INBOX_COPY.title}</h1>
        {/* The empty state has the same way in words. */}
        {!empty && <IconButton icon={<Settings aria-hidden="true" />} label={NOTIFICATION_SETTINGS_LABEL} onClick={openSettings} />}
      </div>

      {!loaded && loading && items.length === 0 && (
        <SkeletonGroup className="mt-6 space-y-6">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex gap-4">
              <Skeleton variant="circle" className="shrink-0" />
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="w-2/3" />
                <Skeleton className="w-5/6" />
              </div>
            </div>
          ))}
        </SkeletonGroup>
      )}

      {error && items.length > 0 && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 pt-3 text-sm text-text-secondary">
          <span>{INBOX_SAVED_NOTICE}</span>
          <Button variant="quiet" onClick={() => void load()}>
            {INBOX_COPY.retry}
          </Button>
        </div>
      )}

      {error && items.length === 0 && (
        <EmptyState
          illustration="loadError"
          title={INBOX_COPY.error}
          description={error === INBOX_COPY.error ? undefined : error}
          cta={{ label: INBOX_COPY.retry, onClick: () => void load() }}
        />
      )}

      {empty && (
        <EmptyState
          illustration="alerts"
          title={INBOX_COPY.emptyTitle}
          description={INBOX_COPY.emptyBody}
          cta={{ label: NOTIFICATION_SETTINGS_LABEL, onClick: openSettings }}
        />
      )}

      {groupActivityByDay(items).map((day) => (
        <section key={day.items[0]!.entry.id}>
          <SectionLabel as="h2" className="mb-1 mt-6 text-sm">
            {day.heading}
          </SectionLabel>
          <ul className="m-0 list-none divide-y divide-border-edge p-0">
            {day.items.map(({ entry, ms }) => (
              <InboxRow
                key={entry.id}
                item={entry}
                ms={ms}
                unread={isInboxItemUnread(entry, seenAtOnOpen.current)}
                urgent={isUrgentInboxItem(entry, announcements)}
                onOpen={open}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
