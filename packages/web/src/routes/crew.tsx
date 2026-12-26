import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useIsRestoring, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCrewStore } from '@festie/shared/stores';
import { useAuthStore, useUIStore } from '@festie/shared/stores';
import { useFestivalStore } from '@festie/shared/stores';
import CrewSelector from '../components/features/CrewSelector';
import FreshnessChip from '../components/features/FreshnessChip';
import CrewFacesRow from '../components/crew/CrewFacesRow';
import CrewHeader from '../components/crew/CrewHeader';
import CrewSkeleton from '../components/ui/skeletons/CrewSkeleton';
import OfflineStatusChip from '../components/features/OfflineStatusChip';
import EmptyState from '../components/ui/EmptyState';
import { Card } from '../components/ui/Card';
import HomeBaseCard from '../components/crew/HomeBaseCard';
import CrewTotemCard from '../components/crew/CrewTotemCard';
import CrewPhotosCard from '../components/crew/CrewPhotosCard';
import CrewInviteBar from '../components/crew/CrewInviteBar';
import ReformCrewButton from '../components/crew/ReformCrewButton';
import StaleNote from '../components/crew/StaleNote';
import CrewTabBar from '../components/crew/CrewTabBar';
import CrewTabContent from '../components/crew/CrewTabContent';
import CreateCrewDialog from '../components/crew/CreateCrewDialog';
import HandOverDialog from '../components/crew/HandOverDialog';
import RenameCrewDialog from '../components/crew/RenameCrewDialog';
import GuestTeaser from '../components/features/GuestTeaser';
import { useCrewAdmin } from '../components/crew/useCrewAdmin';
import { createLazyMount } from '../lib/lazyMount';
import { guardCrewRows, showWaitingRows } from '../lib/queryPersist';
import { useToast } from '../lib/toastContext';
import { sectionHeading } from '../lib/styles';
import { cn } from '../lib/utils';
import PromptDialog from '../components/ui/PromptDialog';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';
import { useActiveCrew, useFestivalEnded, useFestivalReadOnly } from '@festie/shared/hooks';
import { mapErrorToUserMessage } from '@festie/shared/services/errors';
import { fetchCrewSettlementPlan } from '@festie/shared/services';
import { balancesQueryOptions, pollsQueryOptions } from '../hooks/useCrewAttention';
import {
  DEFAULT_CREW_TAB,
  balanceCents,
  hasUnsettledBalance as isUnsettled,
  openPollIds,
  crewCopy,
  crewMemberLabel,
  deleteCrewConfirmMessage,
  exitBalanceNotice,
  handOverCandidates,
  leaveCrewConfirmMessage,
  parseInviteCode,
  removeMemberConfirmMessage,
  isCrewOwner,
} from '@festie/shared/utils';
import type { Crew, CrewMember } from '@festie/shared/types';
import type { CrewTabKey } from '@festie/shared/utils';

const lazyJoinCrew = createLazyMount(() => import('../components/crew/JoinCrewSheet'));
const lazyUserPicker = createLazyMount(() => import('../components/admin/UserPickerDialog'));

interface CrewWithHomeBase extends Crew {
  createdBy?: string;
}

export default function CrewView() {
  return (
    <RenderErrorBoundary name="crew">
      <CrewViewInner />
    </RenderErrorBoundary>
  );
}

function CrewViewInner() {
  const user = useAuthStore((state) => state.user);
  const crews = useCrewStore((state) => state.crews);
  const crewError = useCrewStore((state) => state.loadError);
  const offlineMode = useUIStore((state) => state.offlineMode);
  const activeCrew = useCrewStore((state) => state.activeCrew);
  const selectCrew = useCrewStore((state) => state.selectCrew);
  const handOverAndLeave = useCrewStore((state) => state.handOverAndLeave);
  const leaveCrew = useCrewStore((state) => state.leaveCrew);
  const deleteCrew = useCrewStore((state) => state.deleteCrew);
  const kickMember = useCrewStore((state) => state.kickMember);
  const transferOwnership = useCrewStore((state) => state.transferOwnership);
  const currentFestival = useFestivalStore((state) => state.currentFestival);
  const festivals = useFestivalStore((state) => state.festivals);
  const loadFestivals = useFestivalStore((state) => state.loadFestivals);
  const { toast, toastError } = useToast();
  const navigate = useNavigate();
  // /crew?tab=<key> keeps the tab across reloads and shared links.
  // /crew?sos=<userId> (SOS banner) opens Find with the map aimed at that raiser.
  const { sos: focusSosUserId, crew: alertCrewId, tab: tabParam, start } = useSearch({ from: '/crew' });
  const tab: CrewTabKey = focusSosUserId ? 'find' : (tabParam ?? DEFAULT_CREW_TAB);
  const handleTabChange = (next: CrewTabKey) => {
    navigate({ to: '/crew', search: { tab: next }, replace: true });
  };

  const { isAdmin, adminOpen, setAdminOpen, adminAddBusy, submitForceAdd, handleForceAdd } = useCrewAdmin(
    user,
    activeCrew?.id,
    activeCrew?.name,
    toast,
  );

  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  // The code the prompt opens with: empty, or the one an invite sheet could not use.
  const [joinDraft, setJoinDraft] = useState('');
  // The Join-with-code button, so focus returns to it after the prompt hands off to the invite sheet.
  const joinOpenerRef = useRef<HTMLElement | null>(null);
  const [joinError, setJoinError] = useState<string | undefined>();
  const [sheetCode, setSheetCode] = useState<string | null>(null);
  const [confirmKind, setConfirmKind] = useState<'leave' | 'delete' | null>(null);
  const [handOverOpen, setHandOverOpen] = useState(false);
  const [handOverBusy, setHandOverBusy] = useState(false);
  const [handOverError, setHandOverError] = useState<string | undefined>();
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [kickTarget, setKickTarget] = useState<CrewMember | null>(null);
  const [transferTarget, setTransferTarget] = useState<CrewMember | null>(null);
  const [switching, setSwitching] = useState(false);
  // Failures of a confirmed action show inside its dialog, where a toast would sit behind the modal.
  const [confirmError, setConfirmError] = useState<string | undefined>();
  const [memberActionError, setMemberActionError] = useState<string | undefined>();
  const [memberActionBusy, setMemberActionBusy] = useState(false);

  const { status, retry, error: loadError, stale } = useActiveCrew();
  const readOnly = useFestivalReadOnly();
  const ended = useFestivalEnded(activeCrew);
  const userId = user?.id;

  // Group labels in the crew picker need festival names; crews of every festival load at once.
  useEffect(() => {
    if (userId && crews.length > 0 && festivals.length === 0) loadFestivals().catch(() => {});
  }, [userId, crews.length, festivals.length, loadFestivals]);

  // After a reload, a refused row exists only in the saved lists, and the tabs refetch those.
  const queryClient = useQueryClient();
  const isRestoring = useIsRestoring();
  useEffect(() => {
    guardCrewRows(queryClient);
    if (!isRestoring) showWaitingRows(queryClient).catch((err) => console.warn('Showing the waiting rows failed', err));
  }, [queryClient, isRestoring]);

  // Tab badge counts. These reuse the exact query keys + endpoints the Polls
  // and Expenses tabs use, so the data is shared from the react-query cache
  // (no extra backend calls beyond what the crew detail view already makes).
  // Declared before the early return below to keep hook order stable.
  const activeCrewId = activeCrew?.id;
  // Each subscription selects only what the page reads, so a crewmate's vote does not re-render it.
  const { data: pollIds } = useQuery({
    ...pollsQueryOptions(activeCrewId),
    select: openPollIds,
  });
  const { data: hasUnsettledBalance = false } = useQuery({
    ...balancesQueryOptions(activeCrewId),
    select: (balances) => isUnsettled(balances.find((b) => b.userId === userId)?.balance),
  });
  // My balance in cents feeds the Crew tab badge's "seen" mark.
  const { data: myCents } = useQuery({
    ...balancesQueryOptions(activeCrewId),
    select: (balances) => balanceCents(balances.find((b) => b.userId === userId)?.balance),
  });
  const markCrewBadgeSeen = useUIStore((state) => state.markCrewBadgeSeen);
  useEffect(() => {
    if (!activeCrewId) return;
    if (tab === 'plan' && pollIds !== undefined) markCrewBadgeSeen(activeCrewId, { pollIds });
    if (tab === 'money' && myCents !== undefined) markCrewBadgeSeen(activeCrewId, { balanceCents: myCents });
  }, [activeCrewId, tab, pollIds, myCents, markCrewBadgeSeen]);

  // /crew?start=create|join (from the intro) opens that prompt once, then drops the param.
  useEffect(() => {
    if (!userId || !start) return;
    if (start === 'create') setCreateOpen(true);
    else {
      setJoinDraft('');
      setJoinOpen(true);
    }
    navigate({ from: '/crew', to: '/crew', search: (prev) => ({ ...prev, start: undefined }), replace: true });
  }, [userId, start, navigate]);

  const JoinCrewSheet = lazyJoinCrew.useLazyMount(sheetCode !== null, () => {
    setSheetCode(null);
    toast("Couldn't open that invite. Try again.", 'error');
    return true;
  });
  const UserPickerDialog = lazyUserPicker.useLazyMount(adminOpen, () => setAdminOpen(false));
  // Each chunk loads one step ahead of its dialog: while the code is typed, and on the tab that holds Add member.
  const pickerNear = isAdmin && tab === 'members';
  useEffect(() => {
    if (joinOpen) lazyJoinCrew.prefetch();
    if (pickerNear) lazyUserPicker.prefetch();
  }, [joinOpen, pickerNear]);

  // /crew?crew=<id> (SOS and check-in browser alerts) opens that crew once, then drops the param so a later pick stays.
  // Below useActiveCrew on purpose: the latest select wins, so this one replaces the crew that hook opens by itself.
  useEffect(() => {
    if (!userId || !alertCrewId) return;
    if (useCrewStore.getState().activeCrew?.id !== alertCrewId)
      selectCrew(alertCrewId).catch((e: unknown) => toastError(e, crewCopy.selectFailed));
    navigate({ from: '/crew', to: '/crew', search: (prev) => ({ ...prev, crew: undefined }), replace: true });
  }, [userId, alertCrewId, selectCrew, toastError, navigate]);

  // Same cache entry as the Money tab: net balances and currency, fetched only while an exit dialog is open.
  const exitingUserId = kickTarget?.userId ?? userId;
  const exitDialogOpen = kickTarget !== null || confirmKind !== null || handOverOpen;
  const { data: exitPlan } = useQuery({
    queryKey: ['settlement-plan', activeCrewId],
    queryFn: () => fetchCrewSettlementPlan(activeCrewId!),
    enabled: exitDialogOpen && !!activeCrewId,
  });
  const exitNotice = (name: string | null, action: 'leave' | 'remove' | 'delete') =>
    exitPlan && exitingUserId
      ? exitBalanceNotice({
          balances: exitPlan.balances,
          userId: exitingUserId,
          name,
          action,
          currency: exitPlan.currency ?? 'USD',
        })
      : '';
  const withNotice = (message: string, notice: string) => (notice ? `${message} ${notice}` : message);

  if (!user)
    return (
      <>
        <h1 className="sr-only">Crew</h1>
        <GuestTeaser mode="crew" />
      </>
    );

  const handleSelectCrew = (crewId: string) => {
    setSwitching(true);
    selectCrew(crewId)
      .catch((e: unknown) => {
        toastError(e, crewCopy.selectFailed);
      })
      .finally(() => setSwitching(false));
  };
  const handleCreateCrew = () => setCreateOpen(true);

  const handleJoinCrew = () => {
    joinOpenerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setJoinError(undefined);
    setJoinDraft('');
    setJoinOpen(true);
  };
  // Not handleJoinCrew: that would take the sheet's own button, about to unmount, as the control to refocus.
  const handleTryAnotherCode = () => {
    setJoinDraft(sheetCode ?? '');
    setSheetCode(null);
    setJoinOpen(true);
  };
  const submitJoinCrew = (input: string) => {
    const code = parseInviteCode(input);
    if (!code) {
      setJoinError(crewCopy.badInviteCode);
      return;
    }
    setJoinError(undefined);
    setJoinOpen(false);
    setSheetCode(code);
  };

  const submitDestroy = async () => {
    if (!activeCrew || !confirmKind) return;
    const deleting = confirmKind === 'delete';
    const crewName = activeCrew.name;
    setConfirmError(undefined);
    setConfirmBusy(true);
    try {
      if (deleting) {
        await deleteCrew(activeCrew.id);
        toast(crewCopy.deleted(crewName), 'success');
      } else {
        await leaveCrew(activeCrew.id);
        toast(crewCopy.left(crewName), 'success');
      }
      setConfirmKind(null);
    } catch (e) {
      setConfirmError(mapErrorToUserMessage(e, deleting ? "Couldn't delete crew. Try again." : "Couldn't leave crew. Try again."));
    } finally {
      setConfirmBusy(false);
    }
  };

  // Members leave directly. An owner with company picks a successor first; a solo owner can only delete.
  const handleLeaveCrew = () => {
    if (!isOwner) setConfirmKind('leave');
    else if (handOverCandidates(members, user.id).length === 0) setConfirmKind('delete');
    else setHandOverOpen(true);
  };

  const submitHandOver = async (newOwnerId: string) => {
    if (!activeCrew) return;
    const heir = members.find((m) => m.userId === newOwnerId);
    const heirName = crewMemberLabel(heir, 'Your pick');
    setHandOverError(undefined);
    setHandOverBusy(true);
    try {
      const outcome = await handOverAndLeave(activeCrew.id, newOwnerId);
      if (outcome === 'left') toast(crewCopy.handedOverAndLeft(activeCrew.name, heirName), 'success');
      else toast(crewCopy.handOverPartial(activeCrew.name, heirName), 'error');
      setHandOverOpen(false);
    } catch (e) {
      setHandOverError(mapErrorToUserMessage(e, "Couldn't hand over the crew. Try again."));
    } finally {
      setHandOverBusy(false);
    }
  };

  const handleTransferOwnership = (member: CrewMember) => {
    if (!activeCrew) return;
    setTransferTarget(member);
  };

  const runMemberAction = async (action: () => Promise<unknown>, success: string, fallback: string, close: () => void) => {
    setMemberActionError(undefined);
    setMemberActionBusy(true);
    try {
      await action();
      toast(success, 'success');
      close();
    } catch (e) {
      setMemberActionError(mapErrorToUserMessage(e, fallback));
    } finally {
      setMemberActionBusy(false);
    }
  };

  const submitTransferOwnership = () => {
    if (!activeCrew || !transferTarget) return;
    void runMemberAction(
      () => transferOwnership(activeCrew.id, transferTarget.userId).then(() => selectCrew(activeCrew.id)),
      crewCopy.transferred(crewMemberLabel(transferTarget)),
      "Couldn't transfer ownership. Try again.",
      () => setTransferTarget(null),
    );
  };

  const handleKick = (member: CrewMember) => {
    if (!activeCrew) return;
    setKickTarget(member);
  };

  const submitKick = () => {
    if (!activeCrew || !kickTarget) return;
    void runMemberAction(
      () => kickMember(activeCrew.id, kickTarget.userId).then(() => selectCrew(activeCrew.id)),
      crewCopy.removed(crewMemberLabel(kickTarget)),
      "Couldn't remove member. Try again.",
      () => setKickTarget(null),
    );
  };

  const crew = activeCrew as CrewWithHomeBase | null;
  const members = crew?.members || [];
  const isOwner = isCrewOwner(crew, members, user.id);

  const selector =
    crews.length > 0 ? (
      <CrewSelector
        crews={crews}
        selectedCrewId={activeCrew?.id}
        onSelectCrew={handleSelectCrew}
        onCreateCrew={handleCreateCrew}
        onJoinCrew={handleJoinCrew}
        festivals={festivals}
        currentFestivalId={currentFestival?.id}
        memberCount={activeCrew ? members.length : undefined}
        switching={switching}
      />
    ) : null;

  return (
    // Only the tabs have two panes to fill a wide window; the no-crew, joining and error states are one short card.
    <div
      className={cn(
        'crew-page space-y-4 pb-6 max-w-[600px] mx-auto min-w-0 w-full',
        (activeCrew || status === 'loading') && 'lg:max-w-6xl',
      )}
    >
      {activeCrew ? (
        <CrewHeader
          crew={activeCrew}
          selector={selector}
          action={
            isOwner && !readOnly && (
              <RenameCrewDialog crewId={activeCrew.id} crewName={activeCrew.name} />
            )
          }
        />
      ) : (
        <>
          <h1 className="sr-only">Crew</h1>
          {status === 'loading' ? (
            // The slot is 66 px, the loaded selector's height, so nothing below it moves when the selector mounts.
            <div className="min-h-[66px]">
              {selector ?? <div className="skeleton-shimmer h-[66px] w-full rounded-xl" data-testid="crew-selector-skeleton" />}
            </div>
          ) : (
            selector
          )}
        </>
      )}

      {!activeCrew ? (
        status === 'loading' ? (
          <CrewSkeleton withSelector={false} />
        ) : status === 'joining' ? (
          <Card padding="lg" className="space-y-4">
            <EmptyState
              illustration="offline"
              title="Joining when you're back online"
              description="Your join is saved on this device. The crew opens once you reconnect."
            />
          </Card>
        ) : status === 'error' ? (
          <Card padding="lg" className="space-y-4">
            <EmptyState
              illustration={offlineMode ? 'offline' : 'loadError'}
              title="Couldn't load your crew"
              description={loadError ?? crewError ?? 'Check your connection, then try again.'}
              cta={{ label: 'Try again', onClick: retry }}
            />
          </Card>
        ) : (
          <Card padding="lg" className="space-y-4">
            <EmptyState
              illustration="crew"
              title="No crew yet"
              description="Plan with your friends. Make a crew, or join one with a code."
              cta={{ label: 'Create crew', onClick: handleCreateCrew }}
              secondaryCta={{ label: 'Join with code', onClick: handleJoinCrew }}
            />
          </Card>
        )
      ) : (
        <div className="crew-content space-y-4 min-w-0">
          {/* From lg the chips sit beside the tabs; long offline text wraps to its own line. */}
          <div className="space-y-4 lg:space-y-0 lg:flex lg:flex-wrap lg:items-center lg:gap-x-6 lg:gap-y-2">
            <div className="lg:flex-1 lg:basis-[26rem]">
              <CrewTabBar
                activeTab={tab}
                onTabChange={handleTabChange}
                badges={{ plan: pollIds?.length ?? 0, money: hasUnsettledBalance }}
              />
            </div>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <FreshnessChip surface="crew" />
              <OfflineStatusChip />
            </div>
          </div>
          <StaleNote show={stale} onRetry={retry} />

          <CrewTabContent
            tab={tab}
            crewId={activeCrew.id}
            currentUserId={user.id}
            isOwner={isOwner}
            isAdmin={isAdmin}
            adminAddBusy={adminAddBusy}
            members={members}
            ownerId={activeCrew.owner}
            onForceAdd={handleForceAdd}
            onTransferOwnership={handleTransferOwnership}
            onKick={handleKick}
            onLeaveCrew={readOnly ? undefined : handleLeaveCrew}
            onDeleteCrew={readOnly ? undefined : () => setConfirmKind('delete')}
            readOnly={readOnly}
            ended={ended}
            maxMembers={crew?.maxMembers}
            focusSosUserId={focusSosUserId}
            membersTail={
              <section aria-labelledby="crew-setup-heading" className="space-y-4 pt-2">
                <h3 id="crew-setup-heading" className={sectionHeading}>
                  Invite and setup
                </h3>
                {activeCrew.inviteCode && (
                  <CrewInviteBar
                    inviteCode={activeCrew.inviteCode}
                    crewId={activeCrew.id}
                    crewName={activeCrew.name}
                    isOwner={isOwner}
                    expiresAt={activeCrew.inviteExpiresAt}
                    memberCount={members.length}
                    maxMembers={activeCrew.maxMembers}
                  />
                )}

                <CrewTotemCard
                  crewId={activeCrew.id}
                  totemName={crew?.totem_name ?? null}
                  totemEmoji={crew?.totem_emoji ?? null}
                  isOwner={isOwner && !readOnly}
                  onSaved={() => selectCrew(activeCrew.id)}
                />

                <ReformCrewButton
                  crewId={activeCrew.id}
                  sourceFestivalId={activeCrew.festivalId}
                  crewName={activeCrew.name}
                />
              </section>
            }
            findLead={
              <>
                <CrewFacesRow />
                {members.length <= 1 && activeCrew.inviteCode && (
                  <Card padding="md" className="space-y-2">
                    <h3 className="text-base font-bold text-text-primary">{crewCopy.inviteCardTitle}</h3>
                    <p className="text-sm text-text-secondary">{crewCopy.inviteCardBody(activeCrew.name)}</p>
                    <CrewInviteBar
                      inviteCode={activeCrew.inviteCode}
                      crewId={activeCrew.id}
                      crewName={activeCrew.name}
                      isOwner={isOwner}
                      expiresAt={activeCrew.inviteExpiresAt}
                      memberCount={members.length}
                      maxMembers={activeCrew.maxMembers}
                    />
                  </Card>
                )}
                <HomeBaseCard
                  crewId={activeCrew.id}
                  currentLocation={crew?.homeBaseLocation ?? null}
                  currentTime={crew?.homeBaseTime ?? null}
                  // After the festival an owner can still correct a Home Base, but the empty card has nothing to offer.
                  isOwner={isOwner && !readOnly && !(ended && !crew?.homeBaseLocation)}
                  onSaved={() => selectCrew(activeCrew.id)}
                />

                <CrewPhotosCard
                  crewId={activeCrew.id}
                  currentUrl={crew?.photoAlbumUrl ?? null}
                  readOnly={readOnly}
                  onSaved={() => selectCrew(activeCrew.id)}
                />
              </>
            }
          />
        </div>
      )}

      <CreateCrewDialog open={createOpen} onOpenChange={setCreateOpen} />
      <PromptDialog
        open={joinOpen}
        onOpenChange={setJoinOpen}
        title="Join crew"
        fieldLabel="Invite code"
        description="Type the 6-character code, or paste the invite link."
        placeholder="e.g. K7XQ2M"
        defaultValue={joinDraft}
        confirmLabel="Join"
        maxLength={64}
        parsePaste={parseInviteCode}
        error={joinError}
        onInputChange={() => setJoinError(undefined)}
        onConfirm={submitJoinCrew}
        returnFocusTo={() => joinOpenerRef.current}
      />
      {JoinCrewSheet && (
        <JoinCrewSheet
          code={sheetCode}
          onClose={() => setSheetCode(null)}
          onTryAnother={handleTryAnotherCode}
          returnFocusTo={() => joinOpenerRef.current}
        />
      )}
      {UserPickerDialog && (
        <UserPickerDialog
          open={adminOpen}
          onOpenChange={setAdminOpen}
          title={`Add a member to ${activeCrew?.name ?? 'this crew'}`}
          existingUserIds={members.map((m) => m.userId)}
          onPick={submitForceAdd}
        />
      )}
      <HandOverDialog
        open={handOverOpen}
        onOpenChange={(open) => {
          setHandOverOpen(open);
          if (!open) setHandOverError(undefined);
        }}
        crewName={activeCrew?.name ?? ''}
        candidates={handOverCandidates(members, user.id)}
        notice={exitNotice(null, 'leave')}
        busy={handOverBusy}
        error={handOverError}
        onConfirm={submitHandOver}
      />
      <ConfirmDialog
        open={confirmKind !== null}
        onOpenChange={(open) => {
          if (!open) {
            setConfirmKind(null);
            setConfirmError(undefined);
          }
        }}
        title={confirmKind === 'delete' ? 'Delete crew' : 'Leave crew'}
        description={
          activeCrew
            ? confirmKind === 'delete'
              ? withNotice(deleteCrewConfirmMessage(activeCrew.name, members.length), exitNotice(null, 'delete'))
              : withNotice(leaveCrewConfirmMessage(activeCrew.name), exitNotice(null, 'leave'))
            : undefined
        }
        confirmLabel={confirmKind === 'delete' ? 'Delete crew' : 'Leave crew'}
        destructive
        busy={confirmBusy}
        error={confirmError}
        onConfirm={submitDestroy}
      />
      <ConfirmDialog
        open={kickTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setKickTarget(null);
            setMemberActionError(undefined);
          }
        }}
        title="Remove member"
        description={withNotice(
          removeMemberConfirmMessage(
            crewMemberLabel(kickTarget, 'this member'),
            activeCrew?.name ?? 'this crew',
          ),
          exitNotice(crewMemberLabel(kickTarget, 'This member'), 'remove'),
        )}
        confirmLabel="Remove"
        destructive
        busy={memberActionBusy}
        error={memberActionError}
        onConfirm={submitKick}
      />
      <ConfirmDialog
        open={transferTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setTransferTarget(null);
            setMemberActionError(undefined);
          }
        }}
        title="Transfer ownership"
        description={`Make ${crewMemberLabel(transferTarget, 'this member')} the crew owner? You will become a regular member.`}
        confirmLabel="Make owner"
        busy={memberActionBusy}
        error={memberActionError}
        onConfirm={submitTransferOwnership}
      />
    </div>
  );
}
