import React, { memo, useEffect, useRef, useState, useMemo } from 'react';
import { Play, AlertTriangle, StickyNote, ArrowRightLeft } from 'lucide-react';
import { FestivalSet, Priority } from '@festie/shared/types';
import { useFestivalReadOnly, useMyPick, useMyNote, usePickActions, usePickSync, usePickClear, useInterestClear, useSetMove } from '@festie/shared/hooks';
import { COPY } from '@festie/shared/constants';
import { useInterest } from '@festie/shared/hooks/useInterest';
import { formatTime, formatSetTimeRange, artistDisplayName, artistSubtitle, festivalPhase, isAfterMidnight, primarySpotifyArtist, PRIORITY_RANK } from '@festie/shared/utils';
import { useFestivalStore, useCrewStore } from '@festie/shared/stores';
import { useSetStatus } from '@/hooks/useSetStatus';
import { useUndoNotifier } from '@/hooks/useUndoNotifier';
import { useHaptics } from '@/hooks/useHaptics';
import { cn } from '@/lib/utils';
import LiveBadge from './LiveBadge';
import SetPickControl from './SetPickControl';
import ArtistName from './ArtistName';
import CrewOverlapAvatars from './CrewOverlapAvatars';
import { ClashMark } from '../ui/ClashHatch';
import Skeleton from '../ui/Skeleton';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

interface SetCardProps {
  set: FestivalSet;
  onTap: () => void;
  onPreview?: () => void;
  showPicks?: boolean;
  /** True while the profile loads: grey placeholders hold the pick buttons' place. */
  picksLoading?: boolean;
  stageName?: string;
  stageColor?: string;
  friendProfiles?: Array<{
    profileId?: string;
    name?: string;
    avatarUrl?: string | null;
    priority: Priority;
    color?: string;
    initials?: string;
  }>;
  clashLabel?: string | null;
  /** Other clashing sets beyond the one `clashLabel` names; shown as its own chip so it stays apart from the wrapping label. */
  clashMore?: number;
  b2bSeparator?: string;
  /**
   * Set for an act with no set yet (`set` is then its lineupEntryCardSet placeholder). The pick row
   * writes the act's interest mark, which becomes a real pick when a set covers the act.
   */
  entryId?: string;
  /** The act has no announced day either, so the time line says so: the card is listed under every day. */
  dayTba?: boolean;
}

const NO_PROFILES: ReturnType<typeof useFestivalStore.getState>['allProfiles'] = [];
const NO_MEMBERS: ReturnType<typeof useCrewStore.getState>['crewMembers'] = [];

const PRI_MAP:Record<string, string> = {
  must: 'must',
  'want-to-see': 'want',
  maybe: 'maybe',
};

function SetCard({
  set,
  onTap,
  onPreview,
  showPicks = true,
  picksLoading = false,
  stageName = set.stageName || COPY.tba.stage,
  stageColor = 'var(--color-stage-fallback)',
  friendProfiles = [],
  clashLabel,
  clashMore = 0,
  b2bSeparator,
  entryId,
  dayTba = false,
}: SetCardProps) {
  // Only this card says it, so it stays out of COPY, which loads with the first paint.
  const noTime = dayTba ? 'Day and time TBA' : COPY.tba.time;
  const setPick = useMyPick(set.id);
  const interest = useInterest(entryId ?? '');
  const myPick = entryId ? interest.priority : setPick;
  const myNote = useMyNote(set.id);
  const { savePick } = usePickActions();
  const { sync: pickSync, retry: retryPick } = usePickSync(set.id);
  const [retrying, setRetrying] = useState(false);
  const [stillFailed, setStillFailed] = useState(false);
  const pickFailed = pickSync?.state === 'failed';
  // A later, unrelated failure is a fresh "not saved", not "still".
  useEffect(() => {
    if (!pickFailed && !retrying) setStillFailed(false);
  }, [pickFailed, retrying]);
  const currentFestival = useFestivalStore((state) => state.currentFestival);
  // Read-only joins for the crew-overlap cluster: profiles supply the
  // profileId -> userId link, crew members supply the name when a profile has
  // none. Both are already persisted (Foundations F1), so the cluster renders offline.
  // Only a card that shows friends reads them, so a crew mate's pick re-renders just those cards.
  const hasFriends = friendProfiles.length > 0;
  const allProfiles = useFestivalStore((state) => (hasFriends ? state.allProfiles : NO_PROFILES));
  const crewMembers = useCrewStore((state) => (hasFriends ? state.crewMembers : NO_MEMBERS));
  const undoNotifier = useUndoNotifier();
  const clearPick = usePickClear(undoNotifier);
  const clearInterest = useInterestClear(undoNotifier);
  const { tap, select, warning } = useHaptics();
  const [saving, setSaving] = useState(false);
  // Archived festivals are read-only: a pick shows as a label.
  const readOnly = useFestivalReadOnly();
  const setStatus = useSetStatus(set);
  const move = useSetMove(set);
  const days = useFestivalStore((state) => state.days);
  // Dim ended sets only while the festival is running; before/after, every set reads the same.
  const dimmed = setStatus.status === 'past' && festivalPhase(currentFestival, days) === 'live';
  const cardRef = useRef<HTMLDivElement | null>(null);
  // Live, soon and upcoming carry their countdown. An ended set says so too while the festival runs.
  const statusChip = ['live', 'soon', 'upcoming'].includes(setStatus.status)
    ? { status: setStatus.status, label: setStatus.label }
    : dimmed
      ? { status: setStatus.status, label: 'Ended' }
      : null;

  // R12: spotlight follows the pointer. Writes CSS vars straight to the node
  // (no React state, so no render per mousemove), one write per frame, and
  // only for a real hover pointer.
  useEffect(() => {
    const card = cardRef.current;
    if (!card || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    let frame = 0;
    const setPos = (x: string, y: string) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        card.style.setProperty('--mx', x);
        card.style.setProperty('--my', y);
      });
    };
    const onMove = (e: MouseEvent) => {
      const rect = card.getBoundingClientRect();
      setPos(`${e.clientX - rect.left}px`, `${e.clientY - rect.top}px`);
    };
    const onLeave = () => setPos('50%', '50%');
    card.addEventListener('mousemove', onMove);
    card.addEventListener('mouseleave', onLeave);
    return () => {
      cancelAnimationFrame(frame);
      card.removeEventListener('mousemove', onMove);
      card.removeEventListener('mouseleave', onLeave);
    };
  }, []);

  const artistName = artistDisplayName(set, b2bSeparator);
  const subtitle = artistSubtitle(set, b2bSeparator);

  const pri = myPick ? PRI_MAP[myPick] : null;
  const hasConflict = !!clashLabel;
  // Only a clash that a pick just made fades in; one that was there from the start must not fade as the card scrolls into view.
  const [clashAtMount] = useState(hasConflict);
  const clashFade = !clashAtMount && 'transition-opacity duration-(--duration-fast) starting:opacity-0';

  // Enrich + group the crew-overlap cluster:
  //  1. join a friend with no profile name (profileId -> profile.userId ->
  //     crewMember) to the name in the crew roster;
  //  2. sort must > want > maybe so the cluster reads priority-first.
  // Pure reads of already-persisted state, so this stays correct offline.
  const groupedFriends = useMemo(() => {
    if (friendProfiles.length === 0) return [];
    const userIdByProfileId = new Map<string, string>();
    for (const p of allProfiles) userIdByProfileId.set(p.id, p.userId);
    const memberByUserId = new Map<string, (typeof crewMembers)[number]>();
    for (const m of crewMembers) memberByUserId.set(m.userId, m);

    return friendProfiles
      .map((f) => {
        const userId = f.profileId ? userIdByProfileId.get(f.profileId) : undefined;
        const member = userId ? memberByUserId.get(userId) : undefined;
        return {
          ...f,
          name: f.name ?? member?.name,
        };
      })
      .sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);
  }, [friendProfiles, allProfiles, crewMembers]);

  const handlePriorityChange = async (priority: string, currentlyActive: boolean) => {
    // Haptic tick fires BEFORE the optimistic store update so the vibration
    // aligns with the finger lift, not the server round-trip. savePick is
    // already optimistic (see festivalStore.savePick) so the star fills
    // instantly either way — haptic just reinforces the state change.
    select();
    if (entryId) {
      // Clearing offers Undo, as a set pick does. setInterestPriority rolls the mark back and sets the store error when the write fails.
      if (currentlyActive) clearInterest(entryId, artistName);
      else interest.setPriority(priority as Priority).catch(() => warning());
      return;
    }
    if (currentlyActive) {
      clearPick(set.id, artistName);
      return;
    }
    setSaving(true);
    try {
      if (currentFestival) {
        await savePick(currentFestival.id, set.id, priority as Priority);
      }
    } catch {
      // The failed-pick chip under the priority row is the visible error.
      warning();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      ref={cardRef}
      className={cn(
        // Keep CSS class names for container query selectors (Phase 4 cleanup)
        'set-card',
        // Base styles: tonal card (DESIGN.md: glass is chrome only). Time leads and a 6px stage
        // rail on the left carries the stage colour, with the stage name in text-primary.
        'relative bg-bg-card border border-glass-border rounded-lg',
        'p-4 cursor-pointer overflow-hidden',
        stageName && 'pl-6',
        // Tailwind writes -translate-y-* to `translate`, so the list names `translate`.
        'transition-[background-color,box-shadow,translate] duration-(--duration-med) ease-(--ease-out)',
        'motion-reduce:transition-none motion-reduce:hover:translate-y-0',
        // Hover — gentle lift + surface shift + light glow (no heavy drop shadow).
        // R12: Aqua spotlight effect with a 160ms ease-out transition.
        'hover:bg-bg-card-hover hover:-translate-y-0.5',
        'hover:shadow-[0_0_12px_var(--color-aqua-a25),0_0_1px_var(--color-aqua-a4)]',
        // R12: Radial spotlight gradient via ::after pseudo-element.
        'after:content-[""] after:absolute after:inset-0 after:rounded-[inherit]',
        'after:opacity-0 after:transition-opacity after:duration-(--duration-med) after:pointer-events-none',
        'after:pointer-events-none',
        'hover:after:opacity-100',
        // Live card: static live border plus an opacity glow (no animated gradient).
        setStatus.status === 'live' && 'live',
        // Priority variants — lighter, static glow (no infinite pulse for list perf).
        pri === 'must' && ['priority-must', 'shadow-[var(--shadow-glow-coral)]'],
        pri === 'want' && ['priority-want', 'shadow-[var(--shadow-glow-aqua)]'],
        pri === 'maybe' && ['priority-maybe', 'shadow-[var(--shadow-glow-amber)]'],
        // Conflict marker class (for tests + potential styling)
        hasConflict && 'has-conflict',
      )}
      data-testid="set-card"
      data-artist={artistName}
    >
      {/* Click/keyboard target — positioned absolute to fill the card so the
          outer div can stay non-interactive (avoids nested-interactive axe
          violation when footer buttons render as children). Footer buttons
          are positioned above via z-index. */}
      <button
        type="button"
        className={cn(
          'set-card-click-target',
          'absolute inset-0 z-[1] cursor-pointer border-0 bg-transparent p-0 m-0',
          'focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-[-2px] focus-visible:rounded-[inherit]',
        )}
        aria-label={`${artistName}${subtitle ? `, with ${subtitle}` : ''}${stageName ? ` — ${stageName}` : ''}, ${
          set.startTime && set.endTime
            ? `${formatTime(set.startTime)} to ${formatTime(set.endTime)}`
            : set.startTime
              ? `starts at ${formatTime(set.startTime)}`
              : noTime
        }${move ? `, ${move.a11y}` : ''}`}
        onClick={() => {
          tap();
          onTap();
        }}
      />

      {/* Stage rail: decorative colour. The stage name below carries the meaning in text-primary. */}
      {stageName && (
        <span
          data-testid="set-card-rail"
          aria-hidden="true"
          className="card-rail pointer-events-none absolute inset-y-0 left-0 w-1.5"
          style={{ background: dimmed ? 'var(--color-overlay-3)' : stageColor }}
        />
      )}

      {/* Listen: an icon button in the top-right corner, above the click target. Opens the set with the player open. */}
      {/* An act with no set has no player to open, so its card has no Listen button. */}
      {primarySpotifyArtist(set) && !entryId && (
        <button
          className={cn(
            'card-preview-btn',
            'absolute top-2 right-2 z-[2]',
            'border bg-[var(--color-overlay-3)] border-border-light text-text-secondary hover:text-text-primary',
            'size-11 rounded-full cursor-pointer',
            'flex items-center justify-center',
            'transition-[background-color,border-color,scale] duration-(--duration-fast) ease-(--ease-out) press-scale',
          )}
          type="button"
          aria-label={`Listen to ${artistName}`}
          onClick={(e) => {
            e.stopPropagation();
            tap();
            (onPreview ?? onTap)();
          }}
        >
          <Play className="w-4 h-4" fill="currentColor" aria-hidden="true" />
        </button>
      )}

      {/* Decorative: the artist, stage and time are already announced by the click-target
          button's aria-label, so these visible copies are aria-hidden to avoid double-announcing.
          The artist is the largest line. Time stays first as the spine (DP-35) but is a quiet 14px
          label with the stage beside it. */}
      <div
        className={cn(
          'relative z-[2] pointer-events-none flex items-baseline gap-x-2 flex-wrap mb-1',
          primarySpotifyArtist(set) && 'pr-11',
        )}
        aria-hidden="true"
      >
        <div
          className={cn('card-time', 'type-label font-semibold tabular-nums', 'text-text-secondary')}
        >
          <span>{formatSetTimeRange(set) || noTime}</span>
          {isAfterMidnight(set, days) && (
            <span className="ml-2 text-[length:var(--font-size-12)] font-semibold uppercase tracking-wide text-text-muted">
              Late
            </span>
          )}
        </div>
        {stageName && (
          <div
            className={cn(
              'card-stage',
              'max-w-full truncate type-caption font-semibold',
              dimmed ? 'text-text-secondary' : 'text-text-primary',
            )}
          >
            {stageName}
          </div>
        )}
      </div>

      {/* Artist name */}
      <div
        className={cn(
          'card-artist',
          'relative z-[2] pointer-events-none',
          // 24px display role: the artist is the largest line on the card. (The container-query sizes in
          // components.css have no container ancestor here, so they never applied.)
          'type-heading mb-1 break-words',
          dimmed ? 'text-text-secondary' : 'text-text-primary',
        )}
      >
        <ArtistName set={set} separator={b2bSeparator} />
      </div>
      {subtitle && (
        <div
          className={cn(
            'card-artist-sub',
            'relative z-[2] pointer-events-none',
            'text-[length:var(--font-size-12)] font-medium leading-[1.35] text-text-muted mt-0.5',
            'overflow-hidden text-ellipsis',
            '[-webkit-line-clamp:2] [-webkit-box-orient:vertical] [display:-webkit-box]',
            'break-words max-h-[2.7em]',
          )}
          aria-hidden="true"
        >
          {subtitle}
        </div>
      )}

      {/* One status row: state chip, clash, move, note. Only mounted when there is one. */}
      {(myNote || hasConflict || move || statusChip) && (
        <div className={cn('card-indicators', 'relative z-[2] pointer-events-none', 'flex items-center gap-2 flex-wrap', 'type-caption text-text-secondary mt-1')}>
          {statusChip && <LiveBadge status={statusChip.status} label={statusChip.label} />}
          {myNote && (
            <span className="card-note-indicator inline-flex text-text-muted" role="img" aria-label="Has note">
              <StickyNote className="w-4 h-4" aria-hidden="true" />
            </span>
          )}
          {hasConflict && (
            <span
              className={cn(
                'inline-flex items-center gap-1 min-w-0 max-w-full',
                'text-[length:var(--font-size-12)] font-bold py-0.5 px-1.5 rounded-sm leading-tight',
                'bg-[var(--color-clash-tint)] text-text-primary',
                clashFade,
              )}
              title={clashMore > 0 ? `${clashLabel} +${clashMore} more` : clashLabel}
            >
              <ClashMark />
              <span className="min-w-0 break-words">{clashLabel}</span>
            </span>
          )}
          {hasConflict && clashMore > 0 && (
            <span
              data-testid="clash-more-chip"
              className={cn(
                'inline-flex shrink-0 items-center text-[length:var(--font-size-12)] font-bold py-0.5 px-1.5 rounded-sm leading-tight bg-[var(--color-clash-tint)] text-text-primary',
                clashFade,
              )}
            >
              +{clashMore} more
            </span>
          )}
          {move && (
            <span
              data-testid="set-moved-chip"
              aria-hidden="true"
              title={move.line}
              className="inline-flex items-center gap-1 text-[length:var(--font-size-12)] font-bold py-0.5 px-1.5 rounded-sm leading-tight border border-border text-text-secondary"
            >
              <ArrowRightLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
              {move.chip}
            </span>
          )}
        </div>
      )}

      {/* Footer with the pick control and crew overlap */}
      {/* Only the controls take the pointer, so a press on the space between them opens the set. */}
      <div className={cn('card-footer', 'relative z-[2] pointer-events-none [&>button]:pointer-events-auto [&>[role=group]]:pointer-events-auto', 'empty:hidden flex flex-wrap gap-y-2 items-center justify-between mt-3')}>
        {showPicks && dimmed && myPick && (
          // An ended pick is over: the action now is the rating, which lives on the set page.
          <button
            type="button"
            className="card-rate-btn h-11 min-w-11 px-4 rounded-full border border-border-light bg-[var(--color-overlay-3)] text-sm font-semibold text-text-primary cursor-pointer transition-[scale] duration-(--duration-fast) ease-(--ease-out) press-scale focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-[-2px]"
            aria-label={`Rate ${artistName}`}
            onClick={(e) => {
              e.stopPropagation();
              tap();
              onTap();
            }}
          >
            Rate
          </button>
        )}
        {showPicks && !(dimmed && myPick) && (
          <SetPickControl
            artistName={artistName}
            myPick={myPick}
            syncState={pickSync?.state === 'saving' || pickSync?.state === 'queued' ? pickSync.state : null}
            saving={saving}
            readOnly={readOnly}
            onSelect={handlePriorityChange}
          />
        )}

        {!showPicks && picksLoading && (
          <div className="flex gap-3" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} variant="circle" />
            ))}
          </div>
        )}

        {/* Crew overlap / who's going */}
        {groupedFriends.length > 0 && <CrewOverlapAvatars friends={groupedFriends} artistName={artistName} onClick={onTap} />}
      </div>

      {/* Always mounted so a screen reader announces the text when it fills in. */}
      <div role="status" className="sr-only">
        {!showPicks
          ? ''
          : retrying
            ? 'Saving…'
            : pickSync?.state === 'failed'
              ? stillFailed
                ? `Still not saved for ${artistName}.`
                : `Pick not saved for ${artistName}.`
              : ''}
      </div>
      {showPicks && (pickSync?.state === 'failed' || retrying) && (
        <div className={cn('relative z-[2] mt-2 inline-flex items-center gap-2 text-xs font-medium', retrying ? 'text-accent-amber' : 'text-text-danger')}>
          <AlertTriangle className="w-4 h-4" aria-hidden="true" />
          <span aria-hidden="true">{retrying ? 'Saving…' : 'Pick not saved.'}</span>
          <button
            type="button"
            disabled={retrying}
            aria-label={`${RETRY_LABEL}: save your pick for ${artistName}`}
            className="min-h-[44px] min-w-[44px] px-2 underline cursor-pointer disabled:opacity-60 disabled:cursor-default focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setRetrying(true);
              setStillFailed(false);
              // retryPick never rejects: a second failure shows as the entry being `failed` again.
              retryPick()
                .catch(() => warning())
                .finally(() => {
                  setRetrying(false);
                  setStillFailed(true);
                });
            }}
          >
            {RETRY_LABEL}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Shallow-compare the props that actually affect rendered output.
 *
 * Callback props (onTap, onPreview) are intentionally skipped — parent
 * components pass inline arrows whose references change every render, but
 * whose behavior is stable (they close over the same set object captured in
 * the loop). Comparing them would defeat memoization entirely.
 *
 * Array props (friendProfiles) are compared by length + element
 * identity so we re-render when the list content changes but not when the
 * parent builds a new array reference with identical items.
 */
function setCardPropsAreEqual(prev: Readonly<SetCardProps>, next: Readonly<SetCardProps>): boolean {
  // Core identity — if the set changed, re-render
  if (prev.set.id !== next.set.id) return false;

  // Set data that affects display (updatedAt covers field mutations)
  if (prev.set.updatedAt !== next.set.updatedAt) return false;
  if (prev.set.startTime !== next.set.startTime) return false;
  if (prev.set.endTime !== next.set.endTime) return false;
  if (prev.set.movedAt !== next.set.movedAt) return false;
  // A placeholder for an act with no set keeps its updatedAt when an admin renames the act or changes its artists.
  // Real sets bump updatedAt on any edit, so only placeholders compare these (a refetch makes new arrays).
  if (next.entryId && (prev.set.artists !== next.set.artists || prev.set.displayName !== next.set.displayName)) return false;

  // Visual props
  if (prev.stageColor !== next.stageColor) return false;
  if (prev.stageName !== next.stageName) return false;
  if (prev.showPicks !== next.showPicks) return false;
  if (prev.picksLoading !== next.picksLoading) return false;
  if (prev.b2bSeparator !== next.b2bSeparator) return false;
  if (prev.entryId !== next.entryId || prev.dayTba !== next.dayTba) return false;

  // friendProfiles — compare length + element identity
  const prevFriends = prev.friendProfiles ?? [];
  const nextFriends = next.friendProfiles ?? [];
  if (prevFriends.length !== nextFriends.length) return false;
  for (let i = 0; i < prevFriends.length; i++) {
    const pf = prevFriends[i]!;
    const nf = nextFriends[i]!;
    // The cached roster has no photos, so avatarUrl can arrive after the first render.
    if (pf.profileId !== nf.profileId || pf.priority !== nf.priority || pf.avatarUrl !== nf.avatarUrl) return false;
  }

  if (prev.clashLabel !== next.clashLabel || prev.clashMore !== next.clashMore) return false;

  return true;
}

export default memo(SetCard, setCardPropsAreEqual);
