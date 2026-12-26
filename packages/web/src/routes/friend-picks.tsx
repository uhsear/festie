import { useEffect, useMemo, useRef, useState } from 'react';
import Checkbox from '../components/ui/Checkbox';
import { useLocation, useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useFestivalEnded } from '@festie/shared/hooks';
import { selectMyPicks, useAuthStore, useFestivalStore } from '@festie/shared/stores';
import { fetchSharedPicks } from '@festie/shared/services';
import {
  SHARED_PICKS_BAD_LINK as BAD_LINK,
  bulkSaveByPriority,
  compareSharedPicks,
  defaultSharedPickTicks,
  isSharedPicksFestivalOver,
  isSharedPicksRetryable,
  parseSharedPicksRef,
  planSharedPicksAdd,
  resolveStageColor,
  sharedPicksErrorText,
  type ComparedSet,
} from '@festie/shared/utils';
import { COPY, PRIORITY_SYMBOLS, SET_SHEET_COPY, signInTo } from '@festie/shared/constants';
import type { Priority } from '@festie/shared/types';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';
import Button from '../components/ui/Button';
import StageBadge from '../components/ui/StageBadge';
import PriorityIcon from '../components/ui/PriorityIcon';
import { useToast } from '../lib/toastContext';
import { ArtistNameButton } from '../components/features/ArtistName';

export default function FriendPicksView() {
  return (
    <RenderErrorBoundary name="friend-picks">
      <FriendPicksInner />
    </RenderErrorBoundary>
  );
}

function PriorityMark({ label, priority }: { label: string; priority?: Priority }) {
  if (!priority) return null;
  return (
    <span className="inline-flex items-center gap-1 type-meta text-text-secondary">
      <PriorityIcon priority={priority} className="w-4 h-4" filled />
      {label}: {PRIORITY_SYMBOLS[priority].label}
    </span>
  );
}

function Row({
  row,
  username,
  check,
  reserveSlot,
  compared,
}: {
  row: ComparedSet;
  username: string;
  check?: { ticked: boolean; onToggle: () => void };
  /** Keeps the checkbox column's width on rows with no box, so times line up. */
  reserveSlot?: boolean;
  /** False when the viewer has no picks to compare, so 'Only <friend>' would be false. */
  compared: boolean;
}) {
  const mark = row.bucket === 'both' ? 'Both' : row.bucket === 'theirs' ? `Only ${username}` : 'Only you';
  return (
    <li className="flex flex-col gap-1 py-2 border-b border-border-subtle">
      <div className="flex items-center gap-2 flex-wrap">
        {!check && reserveSlot && <span className="min-w-11 shrink-0" aria-hidden="true" />}
        {check && (
          <Checkbox
            label={<span className="sr-only">{`${row.artist}, ${row.time}`}</span>}
            className="min-w-11 shrink-0 justify-center"
            checked={check.ticked}
            onChange={check.onToggle}
          />
        )}
        <span className="type-meta text-text-muted tabular-nums">{row.time}</span>
        <span className="font-semibold">
          <ArtistNameButton name={row.artist} />
        </span>
        {row.stage && (
          <StageBadge
            stageName={row.stage}
            stageColor={resolveStageColor(row.stageColor ?? undefined, 'var(--color-stage-fallback)')}
          />
        )}
        {compared && <span className="type-meta font-semibold ml-auto">{mark}</span>}
      </div>
      <div className="flex gap-3 flex-wrap">
        <PriorityMark label={username} priority={row.theirs} />
        <PriorityMark label="You" priority={row.mine} />
      </div>
    </li>
  );
}

function Message({ text, onRetry }: { text: string; onRetry?: () => void }) {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  return (
    <>
      <div className="max-w-2xl mx-auto py-12 px-6 text-center flex flex-col items-center gap-4">
        <h1 className="type-heading text-text-primary">Friend picks</h1>
        <p role="alert" className="text-[length:var(--font-size-14)] text-text-secondary">
          {text}
        </p>
        <div className="flex gap-2 flex-wrap justify-center">
          {onRetry && (
            <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
              Try again
            </Button>
          )}
          <Button type="button" variant="primary" size="sm" onClick={() => navigate({ to: '/' })}>
            Open Festie
          </Button>
          {!user && (
            <Button type="button" variant="secondary" size="sm" onClick={() => navigate({ to: '/register' })}>
              Create account
            </Button>
          )}
        </div>
      </div>
    </>
  );
}

function Banner({ text, children }: { text: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border-subtle p-3 flex flex-col gap-2">
      <p className="text-sm">{text}</p>
      <div className="flex gap-2 flex-wrap">{children}</div>
    </div>
  );
}

// Enough rows to push the guest footer below the fold, as the loaded list does, so it does not jump when the picks arrive.
const SKELETON_ROWS = 10;

/** Placeholder sized like the loaded page: title, the guest sign-in banner, a day heading, then rows of the same height. */
function PicksSkeleton({ guest }: { guest: boolean }) {
  return (
    <div className="max-w-2xl mx-auto w-full py-6 px-4 flex flex-col gap-4" role="status">
      <span className="sr-only">Loading picks…</span>
      <div aria-hidden="true" className="skeleton-shimmer h-[26px] w-2/3 rounded" />
      {guest && <div aria-hidden="true" className="skeleton-shimmer h-[98px] w-full rounded-lg" />}
      <div aria-hidden="true">
        <div className="skeleton-shimmer mb-1 h-7 w-1/3 rounded" />
        {Array.from({ length: SKELETON_ROWS }, (_, i) => (
          <div key={i} className="flex h-[69px] flex-col justify-center gap-2 border-b border-border-subtle">
            <div className="skeleton-shimmer h-4 w-2/3 rounded" />
            <div className="skeleton-shimmer h-3 w-1/3 rounded" />
          </div>
        ))}
      </div>
    </div>
  );
}

function FriendPicksInner() {
  const search = useSearch({ strict: false }) as { from?: string };
  const navigate = useNavigate();
  const location = useLocation();
  const { toast, toastUndo, toastError } = useToast();
  const user = useAuthStore((s) => s.user);
  const currentFestivalId = useFestivalStore((s) => s.currentFestivalId);
  const currentProfile = useFestivalStore((s) => s.currentProfile);
  const myPicks = useFestivalStore(selectMyPicks) ?? undefined;
  // Over or archived: a comparison only. Adding their picks would change the user's record of the festival.
  const readOnly = useFestivalEnded();
  const festivals = useFestivalStore((s) => s.festivals);
  // On a hard load the festival list is still empty, so a null current festival is not yet a real choice.
  const festivalsPending = useFestivalStore((s) => s.isLoading || (s.festivals.length === 0 && !s.error));
  const ref = parseSharedPicksRef(search.from);

  const query = useQuery({
    queryKey: ['shared-picks', ref],
    queryFn: () => fetchSharedPicks(ref as string),
    enabled: ref !== null,
    retry: false,
  });
  const payload = query.data;

  // During a festival switch the store still holds the other festival's profile, so its picks do not count here.
  const otherProfile = !!currentProfile && currentProfile.festivalId !== payload?.festivalId;
  const mine = payload && currentFestivalId === payload.festivalId && !otherProfile ? myPicks : undefined;
  const comparison = useMemo(() => (payload ? compareSharedPicks(payload, mine) : null), [payload, mine]);

  const [userTicks, setUserTicks] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [joining, setJoining] = useState(false);
  // The Join button leaves with its banner, so its focus moves to the Add section.
  const joinedHere = useRef(false);
  const ticked = useMemo(() => userTicks ?? defaultSharedPickTicks(comparison), [userTicks, comparison]);

  useEffect(() => {
    // RouteAnnouncer leaves this route's title alone, so set the generic one until the payload loads.
    document.title = payload ? `${payload.username}'s ${payload.festivalName} picks · Festie` : 'Friend picks · Festie';
  }, [payload]);

  const canTick = !!user && !!currentProfile && mine !== undefined && !readOnly;
  const scrolled = useRef(false);
  useEffect(() => {
    // The add section renders only once the profile is in, which can be after the picks.
    const fromAddLink = window.location.hash === '#add';
    if (!canTick || scrolled.current || !(fromAddLink || joinedHere.current)) return;
    scrolled.current = true;
    if (fromAddLink) document.getElementById('add')?.scrollIntoView();
    document.getElementById('add-heading')?.focus({ preventScroll: true });
  }, [canTick]);

  if (ref === null) return <Message text={BAD_LINK} />;
  if (query.isPending) return <PicksSkeleton guest={!user} />;
  if (query.isError || !payload || !comparison) {
    return (
      <Message
        text={sharedPicksErrorText(query.error)}
        onRetry={query.isError && isSharedPicksRetryable(query.error) ? () => void query.refetch() : undefined}
      />
    );
  }

  const { username, festivalName } = payload;
  // No festival selected counts as another festival, as on mobile, so Switch is offered.
  const otherFestival = currentFestivalId !== payload.festivalId && !(currentFestivalId === null && festivalsPending);
  // readOnly speaks for the selected festival only, and a guest can open a link to another one.
  const linkOver =
    currentFestivalId === payload.festivalId && !festivalsPending ? readOnly : isSharedPicksFestivalOver(payload, festivals);
  const notJoined = !otherFestival && !!user && !currentProfile && !readOnly;
  const addableCount = comparison.days.flatMap((d) => d.rows).filter((r) => r.addable).length;
  const plan = planSharedPicksAdd(comparison, ticked);

  const toggle = (id: string) => {
    const next = new Set(ticked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setUserTicks(next);
  };

  const handleJoin = async () => {
    if (joining) return;
    setJoining(true);
    joinedHere.current = true;
    try {
      await useFestivalStore.getState().joinFestival(payload.festivalId);
    } catch (err) {
      joinedHere.current = false;
      toastError(err, SET_SHEET_COPY.join.failure);
    } finally {
      setJoining(false);
    }
  };

  const handleAdd = async () => {
    if (busy || plan.total === 0) return;
    setBusy(true);
    try {
      const added = await bulkSaveByPriority(plan.byPriority, useFestivalStore.getState().bulkSavePicks);
      setUserTicks(new Set());
      // The Add bar and checkboxes unmount once nothing is addable; hand focus to the section heading.
      document.getElementById('add-heading')?.focus();
      toastUndo(COPY.picks.added(added), () => {
        void useFestivalStore
          .getState()
          .restorePicks(plan.previous)
          .then(() => toast(COPY.picks.undone, 'success'))
          .catch((err: unknown) => toastError(err, "Couldn't undo. Try again."));
      });
    } catch (err) {
      toastError(err, "Couldn't add the picks. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto py-6 px-4 flex flex-col gap-4 [overflow-wrap:anywhere]">
      <header>
        <h1 className="type-title">{`${username}'s ${festivalName} picks`}</h1>
        {mine !== undefined && (
          <p className="type-meta text-text-secondary">
            {`${comparison.counts.both} in common · ${comparison.counts.theirsOnly} only ${username} · ${comparison.counts.mineOnly} only you`}
          </p>
        )}
        {canTick && addableCount > 0 && (
          <p className="type-meta text-text-secondary mt-1">
            Their Must See picks are ticked. Nothing changes until you tap Add. A pick you already rated higher stays as
            it is.
          </p>
        )}
      </header>

      {!user ? (
        <Banner text={signInTo(location.hash === 'add' && !linkOver ? 'add these picks' : 'compare these picks with yours')}>
          <Button type="button" variant="primary" size="sm" onClick={() => navigate({ to: '/login', search: { next: location.href } })}>
            {COPY.auth.signIn}
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={() => navigate({ to: '/register', search: { next: location.href } })}>
            {COPY.auth.createAccount}
          </Button>
        </Banner>
      ) : otherFestival ? (
        <Banner text={`These picks are for ${festivalName}.`}>
          <Button
            type="button"
            variant="primary" size="sm"
            isLoading={switching}
            onClick={async () => {
              if (switching) return;
              setSwitching(true);
              try {
                await useFestivalStore.getState().selectFestival(payload.festivalId);
              } catch (err) {
                toastError(err, "Couldn't switch festivals. Try again.");
              } finally {
                setSwitching(false);
              }
            }}
          >
            {`Switch to ${festivalName}`}
          </Button>
        </Banner>
      ) : notJoined ? (
        <Banner text={`You haven't joined ${festivalName} yet. Join it to compare and add picks.`}>
          <Button
            type="button"
            variant="primary"
            size="sm"
            isLoading={joining}
            loadingLabel={SET_SHEET_COPY.join.busy}
            onClick={handleJoin}
            className="break-normal"
          >
            {SET_SHEET_COPY.join.cta}
          </Button>
        </Banner>
      ) : null}

      {comparison.days.length === 0 && (
        <p className="text-sm">{`${username} has no picks for ${festivalName} yet.`}</p>
      )}
      {comparison.days.map((day) => (
        <section key={day.dayIndex}>
          <h2 className="type-heading mb-1">{day.label}</h2>
          <ul>
            {day.rows.map((row) => (
              <Row
                key={row.setId}
                row={row}
                username={username}
                reserveSlot={canTick}
                compared={mine !== undefined}
                check={canTick && row.addable ? { ticked: ticked.has(row.setId), onToggle: () => toggle(row.setId) } : undefined}
              />
            ))}
          </ul>
        </section>
      ))}
      {comparison.missing > 0 && (
        <p className="type-meta text-text-muted">{`${comparison.missing} of their picks are no longer in the lineup.`}</p>
      )}

      {canTick && (
        <section id="add" className="flex flex-col gap-2">
          <h2 id="add-heading" tabIndex={-1} className="type-heading focus-visible:outline-2 focus-visible:outline-accent-aqua">
            {COPY.picks.addTheirs}
          </h2>
          {addableCount === 0 && (
            <p role="status" className="text-sm">
              You already have all of their picks.
            </p>
          )}
        </section>
      )}

      {/* Last child of the page wrapper so its containing block spans the whole list and it stays pinned.
          -bottom-4 cancels the scroller's py-4 so no content shows below the docked bar. */}
      {canTick && addableCount > 0 && (
        <div className="sticky -bottom-4 z-10 -mx-8 border-t border-border-subtle bg-bg-primary px-8 py-3 sm:-mx-4 sm:px-4">
          <Button type="button" variant="primary" size="sm" disabled={busy || plan.total === 0} onClick={handleAdd}>
            {plan.total === 0 ? 'Tick sets to add' : COPY.picks.addCount(plan.total)}
          </Button>
        </div>
      )}
    </div>
  );
}
