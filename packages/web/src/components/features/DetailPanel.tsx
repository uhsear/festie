import React, { memo, useState, useEffect, useCallback, useRef, type ComponentProps } from 'react';
import { FestivalSet, Priority } from '@festie/shared/types';
import { setShareText, artistDisplayName, hasSetStarted, buildSetUrl, formatSetTimeRange, formatSetWhen, spokenSetTimeRange, primarySpotifyArtist, spotifyAttributionFor, stageCoord, resolveFestivalTimeZone, getSetTimeBounds, MAP_COPY } from '@festie/shared/utils';
import { useDebouncedNote, useSpotifyPreview, usePickClear, useCanPick, useSetMove, useViewAs, useFestivalEnded, useFestivalReadOnly } from '@festie/shared/hooks';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { GUEST_PROMPT_COPY, MODERATION_COPY, SET_SHEET_COPY } from '@festie/shared/constants';
import { useAuthStore, useFestivalStore } from '@festie/shared/stores';
import { useFestivalDataStore } from '@festie/shared/stores/festivalDataStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import * as RadixDialog from '@radix-ui/react-dialog';
import { useNavigate, useLocation } from '@tanstack/react-router';
import RatingButtons from './RatingButtons';
import DetailArtistHeader from './DetailArtistHeader';
import DetailArtistLinks from './DetailArtistLinks';
import DetailSpotifySection from './DetailSpotifySection';
import SpotifyAttribution from './SpotifyAttribution';
import DetailReminderNotePanel from './DetailReminderNotePanel';
import ClashPrompt from './ClashPrompt';
import DetailPriorityPicker from './DetailPriorityPicker';
import DetailCrewSection from './DetailCrewSection';
import AlsoPlaysSection from './AlsoPlaysSection';
import SetContextSection from './SetContextSection';
import { isSchedulePath } from '../layout/ScheduleViewSwitcher';
import AlsoPickedSection from './AlsoPickedSection';
import { useDetailPanelData } from './useDetailPanelData';
import { useHaptics } from '../../hooks/useHaptics';
import { useNow, useSetStatus } from '../../hooks/useSetStatus';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { whenIdle } from '../../hooks/useMountLimit';
import { mainRegion, useReturnFocus } from '../../hooks/useReturnFocus';
import { useBackCloses } from '../../hooks/useBackCloses';
import { useSheetDrag } from '../../hooks/useSheetDrag';
import { useToast } from '../../lib/toastContext';
import { leaveToDialogOnTop } from '../../lib/dialogOnTop';
import { keepOpenForToast } from '../../lib/toastPress';
import { useUndoNotifier } from '../../hooks/useUndoNotifier';
import { Flag, MapPin, Share2, X } from 'lucide-react';
import LiveBadge from './LiveBadge';
import Button from '../ui/Button';
import IconButton from '../ui/IconButton';
import { CHIP_TINT_ALPHA, inactiveChipTextColor } from '../ui/StageBadge';
import SectionLabel from './SectionLabel';
import { createLazyMount } from '../../lib/lazyMount';

// Every visit loads this sheet while the page is idle; few people report a set. The shared files come first (see createLazyMount).
const lazyReportSet = createLazyMount(async () => {
  await Promise.all([import('../ui/Radio'), import('@festie/shared/services/moderation')]);
  await import('./ReportDialog');
  return import('./ReportSetDialog');
});

interface DetailPanelProps {
  set: FestivalSet;
  onClose: () => void;
  autoOpenSpotify?: boolean;
  /** Turn it false to close: the panel stays mounted while it slides away. */
  open?: boolean;
  /** A finger caught the panel as it left: set `open` again, and keep the panel mounted. */
  onCatch?: () => void;
  /** Holds the control that opened the sheet, for a parent that remounts the panel while it is open. */
  openerRef?: React.RefObject<HTMLElement | null>;
}

interface DetailPanelBodyProps {
  set: FestivalSet;
  onClose: () => void;
  autoOpenSpotify: boolean;
  isLg: boolean;
  snap: number;
  setSnap: (snap: number) => void;
  closeBtnRef: React.RefObject<HTMLButtonElement | null>;
}

const PEEK = 0.5;
const LATE_BODY_TIMEOUT_MS = 300;
const SNAP_POINTS = [PEEK, 1];

// Share and Close float over the sheet corner. On phones they end where the scroll area starts (52 px, with the handle's
// margin), so scrolled text never runs under them. IconButton owns the 44px target, label and focus ring.
const overlayButtonClass =
  'transition-[background-color,color,border-color,scale] duration-(--duration-med) ease-(--ease-standard) absolute top-2 lg:top-4 rounded-full bg-bg-card border border-border-light text-text-secondary hover:bg-accent-aqua hover:text-[var(--text-on-light-accent)] hover:border-accent-aqua focus-visible:border-accent-aqua z-10';

type PersonalNotePanelProps = Omit<ComponentProps<typeof DetailReminderNotePanel>, 'personalNote' | 'onPersonalChange' | 'personalStatus' | 'onRetryPersonal'> & {
  festivalId: string | undefined;
  profileId: string;
  setId: string;
  storedNote: string;
};

/** Holds the note draft here, so typing redraws this block and not the whole panel. */
function PersonalNotePanel({ festivalId, profileId, setId, storedNote, ...props }: PersonalNotePanelProps) {
  const { success, warning } = useHaptics();
  const note = useDebouncedNote({ festivalId, profileId, noteKey: setId, initialValue: storedNote, onSaved: success, onError: warning });
  return (
    <DetailReminderNotePanel
      {...props}
      personalNote={note.value}
      onPersonalChange={note.setValue}
      personalStatus={note.status}
      onRetryPersonal={note.retry}
    />
  );
}

/**
 * Everything inside the panel. Keyed by set id, so each set starts with its own notes, player and scroll position.
 * Memoised so a close renders only the shell and the slide starts at once.
 */
const DetailPanelBody = memo(function DetailPanelBodyImpl({ set, onClose, autoOpenSpotify, isLg, snap, setSnap, closeBtnRef }: DetailPanelBodyProps) {
  const theme = useUIStore((s) => s.theme);
  const user = useAuthStore((s) => s.user);
  const canPick = useCanPick();
  // An archived festival is read-only: the controls stay visible but disabled, and one line in the sheet says why.
  const readOnly = useFestivalReadOnly();
  const over = useFestivalEnded();
  const navigate = useNavigate();
  const location = useLocation();
  const viewAs = useViewAs();
  const stages = useFestivalStore((s) => s.stages);
  const coord = stageCoord(stages, set.stageId);
  const {
    currentFestival,
    festivalDays,
    currentProfile,
    b2bSeparator,
    stageColor,
    stageName,
    myPick,
    myReminder,
    reminderIsDefault,
    artistName,
    sub,
    artistLinks,
    isB2B,
    primaryArtist,
    allGenres,
    conflicts,
    others,
    whoTitle,
    whoTotal,
    savePick,
    saveReminder,
    getMyPick,
  } = useDetailPanelData(set);

  const { select: selectHaptic } = useHaptics();
  const { toast } = useToast();
  const joinFestival = useFestivalDataStore((s) => s.joinFestival);
  const [joining, setJoining] = useState(false);
  const handleJoin = useCallback(async () => {
    if (!currentFestival || joining) return;
    setJoining(true);
    try {
      await joinFestival(currentFestival.id);
    } catch (err) {
      toast(mapErrorToUserMessage(err, SET_SHEET_COPY.join.failure), 'error');
    } finally {
      setJoining(false);
    }
  }, [currentFestival, joining, joinFestival, toast]);
  const clearPick = usePickClear(useUndoNotifier());
  const move = useSetMove(set);
  const whenLine = formatSetWhen(set, festivalDays, null);

  const storedNote = currentProfile?.notes?.[set.id] || '';
  const [reportOpen, setReportOpen] = useState(false);
  const ReportSetDialog = lazyReportSet.useLazyMount(reportOpen, () => setReportOpen(false));
  const [spotifyVisible, setSpotifyVisible] = useState(false);
  const [priorityBusy, setPriorityBusy] = useState<Priority | null | 'clear'>(null);
  const [reminderBusy, setReminderBusy] = useState<number | null | 'clear'>(null);

  const status = useSetStatus(set);
  const nowMs = useNow();
  const { status: spotifyStatus, preview: spotifyPreview } = useSpotifyPreview(set.id);
  const spotifyArtist = primarySpotifyArtist(set);
  const spotifyAttribution = spotifyAttributionFor(set.artists);
  const canRemind = !!set.startTime && !(currentFestival && hasSetStarted(set, currentFestival, festivalDays));

  // Mostly below the peek fold and last in the column, so mounting it late moves nothing and a slow phone starts the
  // slide sooner. Once built, it stays: it holds drafts.
  const [bodyReady, setBodyReady] = useState(false);
  if (!bodyReady && (isLg || snap === 1 || autoOpenSpotify)) setBodyReady(true);
  useEffect(() => {
    if (bodyReady) return;
    let cancel = () => {};
    // A frame first: without requestIdleCallback the timer would run before the sheet has painted.
    const frame = requestAnimationFrame(() => {
      cancel = whenIdle(() => setBodyReady(true), LATE_BODY_TIMEOUT_MS);
    });
    return () => {
      cancelAnimationFrame(frame);
      cancel();
    };
  }, [bodyReady]);

  // Open the player once the preview is ready, when the card's Listen button asked for it.
  useEffect(() => {
    if (autoOpenSpotify && spotifyStatus === 'ready') setSpotifyVisible(true);
  }, [autoOpenSpotify, spotifyStatus]);

  // Toast.tsx puts its keyboard buttons at the foot of the panel, below the fold of a peeking sheet.
  // They come from another React tree, so the body's onFocusCapture never sees them.
  useEffect(() => {
    const panel = closeBtnRef.current?.closest<HTMLElement>('[role="dialog"]');
    const expand = (e: FocusEvent) => {
      if ((e.target as Element).closest('[data-toast-keys]')) setSnap(1);
    };
    panel?.addEventListener('focusin', expand);
    return () => panel?.removeEventListener('focusin', expand);
  }, [closeBtnRef, setSnap]);

  // Share the set's own page (festie.us/set/<id>). Where the browser has no share
  // sheet, copy the link instead.
  const handleShare = useCallback(async () => {
    const text = setShareText(artistName, currentFestival?.name, set.startTime);
    const url = buildSetUrl(set.id);
    const nav = navigator as Navigator & { share?: (data: ShareData) => Promise<void> };
    if (typeof nav.share === 'function') {
      try {
        await nav.share({ title: artistName, text, url });
        return;
      } catch (err) {
        // AbortError = user dismissed the sheet; don't fall through to clipboard.
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast('Link copied', 'success');
    } catch {
      toast("Couldn't share this set. Try again.", 'error');
    }
  }, [set.id, set.startTime, currentFestival?.name, artistName, toast]);

  // Priority picker handler
  const handlePriorityClick = useCallback(
    async (priority: Priority | null) => {
      if (!currentFestival) return;
      selectHaptic();
      if (priority === null) {
        clearPick(set.id, artistDisplayName(set, b2bSeparator));
        return;
      }
      setPriorityBusy(priority ?? 'clear');
      try {
        await savePick(currentFestival.id, set.id, priority);
      } catch (err) {
        toast(mapErrorToUserMessage(err, "Couldn't save your pick. Try again."), 'error');
      } finally {
        setPriorityBusy(null);
      }
    },
    [currentFestival, set, b2bSeparator, savePick, clearPick, selectHaptic, toast],
  );

  const handleReminderClick = useCallback(
    async (minutes: number | null) => {
      if (!currentFestival) return;
      selectHaptic();
      setReminderBusy(minutes ?? 'clear');
      try {
        await saveReminder(currentFestival.id, set.id, minutes);
      } catch (err) {
        toast(mapErrorToUserMessage(err, "Couldn't save your reminder. Try again."), 'error');
      } finally {
        setReminderBusy(null);
      }
    },
    [currentFestival, set.id, saveReminder, selectHaptic, toast],
  );

  // Clash-prompt clear handler: clears one side of a clash, with an Undo toast.
  const handleClashClear = useCallback(
    (setId: string, label: string) => {
      if (readOnly) return;
      selectHaptic();
      clearPick(setId, label);
    },
    [clearPick, selectHaptic, readOnly],
  );

  const goToAuth = useCallback(
    (to: '/login' | '/register') => {
      onClose();
      navigate({ to, search: { next: `/set/${set.id}` } });
    },
    [onClose, navigate, set.id],
  );

  const handleViewAs = useCallback(
    (profileId: string) => {
      viewAs.start(profileId);
      onClose();
      if (!isSchedulePath(location.pathname)) navigate({ to: '/' });
    },
    [viewAs, onClose, navigate, location.pathname],
  );

  const showStage = useCallback(() => {
    onClose();
    navigate({ to: '/map', search: { focusStage: set.stageId } });
  }, [onClose, navigate, set.stageId]);

  // The server refuses ratings once the festival is archived.
  // The labelled scale says what to tap, so the 'Tap to rate' caption would only repeat the heading.
  const ratingBlock =
    currentProfile && currentFestival && !readOnly && hasSetStarted(set, currentFestival, festivalDays) ? (
      <div className="mx-0 text-center">
        <SectionLabel as="h2" className="mt-2">Rate this set</SectionLabel>
        <RatingButtons setId={set.id} festivalId={currentFestival.id} showCaption={false} />
      </div>
    ) : null;
  // Ended sets lead with the rating. A live set leads with its pick, and rating follows.
  const ended = status?.status === 'past';
  // Live, soon and upcoming carry their own countdown chip; an ended set says Ended. A later set has none.
  const statusChip =
    status?.status === 'live' || status?.status === 'soon' || status?.status === 'upcoming'
      ? { status: status.status, label: status.label }
      : status?.status === 'past'
        ? { status: status.status, label: 'Ended' }
        : null;

  return (
    <>
      <button
        type="button"
        aria-label={snap === 1 ? 'Collapse set details' : 'Expand set details'}
        className="mx-auto mt-0.5 mb-1.5 flex min-h-11 w-24 flex-shrink-0 cursor-pointer items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2 lg:hidden"
        onClick={() => setSnap(snap === 1 ? PEEK : 1)}
      >
        <span aria-hidden="true" className="h-1.5 w-12 rounded-full bg-border-light" />
      </button>
      <RadixDialog.Title className="sr-only">{artistDisplayName(set, b2bSeparator)}</RadixDialog.Title>
      <RadixDialog.Description className="sr-only">
        Set details, schedule, and crew info for {artistDisplayName(set, b2bSeparator)}
      </RadixDialog.Description>
      <IconButton
        className={overlayButtonClass + ' right-[calc(max(1rem,env(safe-area-inset-right))+3.25rem)]'}
        label="Share this set"
        icon={<Share2 className="w-5 h-5" aria-hidden="true" />}
        onClick={handleShare}
      />
      <IconButton
        className={overlayButtonClass + ' right-[max(1rem,env(safe-area-inset-right))]'}
        label="Close detail panel"
        icon={<X className="w-5 h-5" aria-hidden="true" />}
        onClick={onClose}
        ref={closeBtnRef}
      />
      <div
        data-sheet-body
        className={`page-fade-in min-h-0 flex flex-col gap-[var(--space-4)] ${isLg || snap === 1 ? 'overflow-y-auto' : 'overflow-hidden'} overscroll-contain pl-[max(1.75rem,env(safe-area-inset-left))] lg:pl-7 pr-[max(1.75rem,env(safe-area-inset-right))] pt-3 lg:pt-[72px] pb-[max(12px,env(safe-area-inset-bottom))]`}
        // The peeking sheet runs past the viewport, so keyboard focus on a control below the fold must open it fully.
        // Pointer taps focus controls too, and must not re-expand a sheet the user just collapsed.
        onFocusCapture={(e) => {
          if ((e.target as Element).matches(':focus-visible')) setSnap(1);
        }}
      >
        <div>
          <div className="mb-3">
          <div className="flex flex-wrap items-center gap-2">
          <div
            className="relative inline-block self-start px-3 py-1 rounded-full type-micro !text-[length:var(--font-size-12)] overflow-hidden"
            // Opaque ground under the tint: the panel is translucent glass, so the text is solved
            // against bg-primary plus the tint, not against whatever shows through the panel.
            style={{ color: inactiveChipTextColor(stageColor, theme), background: 'var(--color-bg-primary)' }}
          >
            {/* tint layer — safe with any CSS color format (hex, rgb, var()) */}
            <span
              className="absolute inset-0 rounded-full"
              style={{ background: stageColor, opacity: CHIP_TINT_ALPHA }}
              aria-hidden="true"
            />
            <span className="relative">{stageName}</span>
          </div>
          {statusChip && <LiveBadge status={statusChip.status} label={statusChip.label} />}
          <div aria-hidden="true" className="text-base text-text-secondary tabular-nums" data-testid="set-when">
            {whenLine}
          </div>
          <span className="sr-only">{whenLine.replace(formatSetTimeRange(set), spokenSetTimeRange(set))}</span>
          </div>
          {move && (
            <div data-testid="set-moved" className="type-caption text-text-secondary">
              <span aria-hidden="true">{move.line}</span>
              <span className="sr-only">{move.a11y}</span>
            </div>
          )}
          </div>

          <DetailArtistHeader
            artistName={artistName}
            subtitle={sub}
            primaryArtist={primaryArtist}
            stageColor={stageColor}
            setArtist={set.artist}
          />
          {spotifyAttribution && <SpotifyAttribution pill href={spotifyAttribution.href} />}
          {/* The action for this moment comes first, then any clash on a pick. */}
          <div data-testid="set-actions" className="mt-3 mb-[var(--space-4)] flex flex-col gap-[var(--space-4)] empty:hidden">
            {/* Only for something of the user's own that is locked; otherwise the Ended chip says enough. */}
            {readOnly && ((canPick && myPick) || storedNote) && (
              <p role="status" className="m-0 text-[length:var(--font-size-14)] text-text-muted">
                {SET_SHEET_COPY.readOnlyNote}
              </p>
            )}
            {ended && ratingBlock}
            {canPick && (
              <DetailPriorityPicker
                setId={set.id}
                myPick={myPick || null}
                priorityBusy={priorityBusy}
                onPriorityClick={handlePriorityClick}
              />
            )}
            {currentProfile && !readOnly && !ended && (
              <ClashPrompt
                currentSet={set}
                conflicts={conflicts}
                b2bSeparator={b2bSeparator}
                days={festivalDays}
                timeZone={resolveFestivalTimeZone(currentFestival)}
                stages={stages}
                nowMs={nowMs}
                getPriority={getMyPick}
                onClear={handleClashClear}
              />
            )}
            {!ended && ratingBlock}
          </div>
          {coord && (
            <Button
              variant="secondary"
              size="sm"
              className="min-h-11 self-start mt-2"
              icon={<MapPin className="w-4 h-4" aria-hidden="true" />}
              onClick={showStage}
            >
              {MAP_COPY.showStageOnMap}
            </Button>
          )}
        </div>

        {bodyReady && (<>
        {/* With no player and the link already under the logo, the section would be empty. */}
        {spotifyArtist && !(spotifyStatus === 'none' && spotifyAttribution?.href === spotifyArtist.url) && (
          <>
            <hr className="border-t border-border -mx-7" />
            <DetailSpotifySection
              status={spotifyStatus}
              preview={spotifyPreview}
              spotifyUrl={spotifyArtist.url}
              logoHref={spotifyAttribution?.href}
              visible={spotifyVisible}
              onToggle={() => setSpotifyVisible((v) => !v)}
              artistName={spotifyArtist.name}
            />
          </>
        )}

        <hr className="border-t border-border -mx-7" />
        <DetailCrewSection
          title={whoTitle}
          others={others}
          total={whoTotal}
          canViewAs={viewAs.canView}
          onViewAs={handleViewAs}
        />

        {user && currentProfile ? (
          <PersonalNotePanel
            festivalId={currentFestival?.id}
            profileId={currentProfile.id}
            setId={set.id}
            storedNote={storedNote}
            myReminder={myReminder}
            reminderIsDefault={reminderIsDefault}
            reminderBusy={reminderBusy}
            onReminderClick={handleReminderClick}
            canRemind={canRemind}
            startMs={getSetTimeBounds(set, festivalDays, resolveFestivalTimeZone(currentFestival))?.startMs}
            onExpand={() => setSnap(1)}
          />
        ) : readOnly ? null : user ? (
          <div className="p-4 rounded-DEFAULT bg-[var(--color-overlay-2)] border border-glass-border">
            <p className="text-[length:var(--font-size-14)] text-text-secondary leading-normal mb-3">
              {over ? GUEST_PROMPT_COPY.joinForNotesOver : GUEST_PROMPT_COPY.joinForNotes}
            </p>
            <Button
              variant="primary"
              type="button"
              isLoading={joining}
              loadingLabel={SET_SHEET_COPY.join.busy}
              onClick={handleJoin}
            >
              {SET_SHEET_COPY.join.cta}
            </Button>
          </div>
        ) : (
          <div className="p-4 rounded-DEFAULT bg-[var(--color-overlay-2)] border border-glass-border">
            <p className="text-[length:var(--font-size-14)] text-text-secondary leading-normal mb-3">
              {over ? GUEST_PROMPT_COPY.setSheetOver : GUEST_PROMPT_COPY.setSheet}
            </p>
            <div className="flex gap-2">
              <Button variant="primary" type="button" onClick={() => goToAuth('/register')}>
                {GUEST_PROMPT_COPY.createAccount}
              </Button>
              <Button variant="secondary" type="button" onClick={() => goToAuth('/login')}>
                {GUEST_PROMPT_COPY.signIn}
              </Button>
            </div>
          </div>
        )}

        {/* The labels in here bring their own 24, so the gap of the panel goes. */}
        <div className="-mt-4 empty:hidden">
          <AlsoPlaysSection set={set} />
          <SetContextSection set={set} />
        </div>

        <AlsoPickedSection set={set} />

        <DetailArtistLinks artistLinks={artistLinks} isB2B={isB2B} genres={allGenres} hideLink={spotifyArtist} />

        {user && currentFestival && (
          <Button
            variant="ghost"
            size="sm"
            className="min-h-11 self-start mt-2"
            icon={<Flag className="w-4 h-4" aria-hidden="true" />}
            onPointerDown={lazyReportSet.prefetch}
            onFocus={lazyReportSet.prefetch}
            onClick={() => setReportOpen(true)}
          >
            {MODERATION_COPY.reportSetAction}
          </Button>
        )}
        </>)}
      </div>
      {currentFestival && ReportSetDialog && (
        <ReportSetDialog
          open={reportOpen}
          onOpenChange={setReportOpen}
          festivalId={currentFestival.id}
          setId={set.id}
          setName={artistName}
        />
      )}
    </>
  );
});

/**
 * The set panel: a bottom sheet on a phone, a side panel from lg up. This shell stays mounted while the panel is open
 * and while it leaves, so a switch to another set changes only the body. Key it per opening, not per set.
 */
export default function DetailPanel({ set, onClose, onCatch, autoOpenSpotify = false, open = true, openerRef }: DetailPanelProps) {
  const isLg = useMediaQuery('(min-width: 1024px)');
  // A landscape phone's half-height sheet hides the pick buttons, so open it full height.
  const isShort = useMediaQuery('(max-height: 500px)');
  const [snap, setSnap] = useState(autoOpenSpotify || isShort ? 1 : PEEK);
  const { sheet, contentRef, overlayRef, forceMount } = useSheetDrag({
    open,
    enabled: !isLg,
    snapPoints: SNAP_POINTS,
    snap,
    onSnap: setSnap,
    onDismiss: onClose,
    onCatch,
  });
  useBackCloses(open);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  // There is no Dialog.Trigger here. Return focus to the opener, then the set's grid cell, then the main region.
  const returnFocus = useReturnFocus(
    () => document.querySelector<HTMLElement>(`[data-set-id="${CSS.escape(set.id)}"] [data-open]`) ?? mainRegion(),
    openerRef,
  );

  // A switch removes the row that was tapped. Radix moves focus only when the panel opens, so move it here.
  const focusedSetId = useRef(set.id);
  useEffect(() => {
    if (focusedSetId.current === set.id) return;
    focusedSetId.current = set.id;
    closeBtnRef.current?.focus();
  }, [set.id]);

  return (
    <RadixDialog.Root
      open={open}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <RadixDialog.Portal forceMount={forceMount}>
        {/* R4: scrim is the shared 60% black token (was bg-black/50) */}
        <RadixDialog.Overlay ref={overlayRef} data-sheet-overlay className="fixed inset-0 z-[var(--z-overlay)] bg-[var(--color-scrim)]" />
        {/* R4: opaque glass-edged surface: dark fill, blur(20px),
            1px light border and an inset top highlight.
            Radii: 24px top-corners on mobile sheet, 16px left-only on the lg side panel.
            detail-glass utility owns all four glass properties; rounded-* owns radii. */}
        <RadixDialog.Content
          ref={contentRef}
          data-sheet="side"
          aria-label="Set detail panel"
          data-focus-sink
          onPointerDownOutside={keepOpenForToast}
          onEscapeKeyDown={(e) => leaveToDialogOnTop(e, sheet)}
          className="fixed bottom-0 inset-x-0 z-[var(--z-modal)] h-[96dvh] flex flex-col
                     rounded-tl-[24px] rounded-tr-[24px] detail-glass outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-aqua
                     lg:inset-y-0 lg:right-0 lg:left-auto lg:bottom-auto lg:h-dvh
                     lg:w-[420px] lg:max-w-full
                     lg:rounded-none lg:rounded-l-[16px]"
          onOpenAutoFocus={(e: Event) => {
            const hadOpener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body;
            returnFocus.onOpenAutoFocus();
            e.preventDefault();
            // A deep link has no opener and no prior input, so a focused button would draw the keyboard ring for a
            // mouse or touch user. The panel itself takes focus then; opened from a control, the close button does.
            const target = hadOpener ? closeBtnRef.current : closeBtnRef.current?.closest<HTMLElement>('[data-focus-sink]');
            target?.focus();
          }}
          onCloseAutoFocus={(e: Event) => {
            // Runs after the unmount. A set still in the store means another opening: its panel owns the focus and the opener.
            if (useUIStore.getState().detailSet) e.preventDefault();
            else returnFocus.onCloseAutoFocus(e);
          }}
        >
          <DetailPanelBody
            key={set.id}
            set={set}
            onClose={onClose}
            autoOpenSpotify={autoOpenSpotify}
            isLg={isLg}
            snap={snap}
            setSnap={setSnap}
            closeBtnRef={closeBtnRef}
          />
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
