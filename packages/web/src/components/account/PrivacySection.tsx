import { useCallback, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { useAuthStore } from '@festie/shared/stores/authStore';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import { useModerationStore } from '@festie/shared/stores/moderationStore';
import { useLiveLocationStore } from '@festie/shared/stores/liveLocationStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { ACCOUNT_COPY, MODERATION_COPY, PRIVACY_COPY } from '@festie/shared/constants';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { buildPrivacySummary } from '@festie/shared/utils/privacySummary';
import { stopAllSharing, type SharingStatus } from '@festie/shared/services/sharing';
import { DISCORD_SHARING_KEY, SHARING_STATUS_KEY } from '../../hooks/useDiscordSharing';
import { useSharingStatus } from '../../hooks/useSharingStatus';
import { useToast } from '../../lib/toastContext';
import Button from '../ui/Button';
import ConfirmDialog from '../ui/ConfirmDialog';
import { Card } from '../ui/Card';

const formatClock = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** "Who can see what": one place that lists every way the user's data is shared, with a stop-all button. */
export default function PrivacySection() {
  const { toast, toastError } = useToast();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const shareIntent = useLiveLocationStore((s) => s.shareIntent);
  const crews = useCrewStore((s) => s.crews);
  const activeCrew = useCrewStore((s) => s.activeCrew);
  const crewStatuses = useCrewStore((s) => s.crewStatuses);
  const offlineMode = useUIStore((s) => s.offlineMode);
  const { status, loading: statusLoading, failed: statusFailed, refetch: refetchStatus } = useSharingStatus();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [stopping, setStopping] = useState(false);
  const blockedUsers = useModerationStore((s) => s.blockedUsers);
  const blockedLoaded = useModerationStore((s) => s.loaded);
  const [blockedFailed, setBlockedFailed] = useState(false);
  const [unblockingId, setUnblockingId] = useState<string | null>(null);

  const loadBlocked = useCallback(() => {
    if (!user) return;
    useModerationStore.getState().load().catch((err) => {
      console.error('Could not load blocked people', err);
      setBlockedFailed(true);
    });
  }, [user]);

  useEffect(() => {
    loadBlocked();
  }, [loadBlocked]);

  if (!user) return null;

  const myStatus = crewStatuses.find((s) => s.user_id === user.id) ?? null;
  const { rows, canStop, statusKnown } = buildPrivacySummary({
    user,
    shareIntent,
    statusLocations: status?.statusLocations ?? null,
    myStatus,
    crewNameById: (id) => crews.find((c) => c.id === id)?.name ?? null,
    activeCrewName: activeCrew?.name ?? null,
    formatClock,
    statusLoading,
    statusFailed,
    discordSharing: status?.sharePicksDiscord,
  });

  const stopDescribedBy =
    [
      offlineMode && ACCOUNT_COPY.offlineNoteId,
      statusLoading && 'privacy-stop-status',
      !canStop && statusKnown && 'privacy-stop-hint',
    ]
      .filter(Boolean)
      .join(' ') || undefined;

  const handleStop = async () => {
    setStopping(true);
    try {
      await stopAllSharing();
      // A read that started before the stop would put the old answer back.
      await Promise.all(
        [SHARING_STATUS_KEY, DISCORD_SHARING_KEY].map((queryKey) => queryClient.cancelQueries({ queryKey })),
      );
      // Not setQueryData: if the user has left the page, that would add an entry that outlives the hook's gcTime.
      queryClient.setQueriesData<SharingStatus>({ queryKey: SHARING_STATUS_KEY }, (old) => ({
        linksResetAt: null,
        ...old,
        publicSchedule: false,
        publicFestival: null,
        sharePicksDiscord: false,
        statusLocations: [],
      }));
      queryClient.setQueryData(DISCORD_SHARING_KEY, { enabled: false });
      toast(PRIVACY_COPY.done, 'success');
    } catch {
      toast(PRIVACY_COPY.error, 'error');
      void refetchStatus();
    } finally {
      setStopping(false);
      setConfirmOpen(false);
    }
  };

  const handleUnblock = async (userId: string) => {
    setUnblockingId(userId);
    try {
      await useModerationStore.getState().unblock(userId);
      toast(MODERATION_COPY.unblockDone, 'success');
    } catch (err) {
      toastError(err, mapErrorToUserMessage(err, MODERATION_COPY.unblockFailed));
    } finally {
      setUnblockingId(null);
    }
  };

  return (
    <Card variant="section" className="space-y-3">
      <h3 className="text-sm font-semibold text-text-secondary flex items-center gap-2">
        <ShieldCheck className="w-4 h-4" aria-hidden="true" />
        {PRIVACY_COPY.title}
      </h3>

      <dl className="space-y-2">
        {rows.map((row) => (
          <div key={row.key} className="flex flex-col gap-0.5 sm:grid sm:grid-cols-[minmax(0,12rem)_1fr] sm:gap-3">
            <dt className="text-sm font-medium text-text-primary flex items-start gap-2">
              <span
                aria-hidden="true"
                className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${row.active ? 'bg-accent-aqua' : 'bg-transparent'}`}
              />
              {row.label}
            </dt>
            <dd className="text-sm text-text-secondary">{row.value}</dd>
          </div>
        ))}
      </dl>

      <p className="text-xs text-text-muted">{PRIVACY_COPY.noFriendGraph}</p>
      <p className="text-xs text-text-muted">{PRIVACY_COPY.freeOffline}</p>

      {statusFailed && (
        <div className="flex items-center justify-between gap-3">
          <p role="alert" className="text-sm text-text-danger">{PRIVACY_COPY.checkFailed}</p>
          <Button variant="ghost" size="sm" className="min-h-[44px]" onClick={() => void refetchStatus()}>
            {PRIVACY_COPY.checkRetry}
          </Button>
        </div>
      )}
      <Button
        variant="secondary"
        fullWidth
        disabled={!canStop || offlineMode || stopping}
        aria-describedby={stopDescribedBy}
        onClick={() => setConfirmOpen(true)}
        className="min-h-[44px] text-text-danger"
      >
        {PRIVACY_COPY.stopButton}
      </Button>
      {statusLoading && (
        <p id="privacy-stop-status" role="status" className="text-xs text-text-muted">
          {ACCOUNT_COPY.checkingSharing}
        </p>
      )}
      {!canStop && statusKnown && (
        <p id="privacy-stop-hint" className="text-xs text-text-muted">
          {PRIVACY_COPY.stopHintNone}
        </p>
      )}

      <div className="space-y-1">
        <h4 className="text-sm font-medium text-text-primary">{MODERATION_COPY.blockedListTitle}</h4>
        {blockedUsers.length === 0 && !blockedLoaded ? (
          blockedFailed ? (
            <div role="alert" className="flex items-center justify-between gap-3">
              <p className="text-xs text-text-danger">{MODERATION_COPY.blockedListLoadFailed}</p>
              <Button variant="secondary" onClick={() => { setBlockedFailed(false); loadBlocked(); }} className="min-h-[44px]">
                {ACCOUNT_COPY.tryAgain}
              </Button>
            </div>
          ) : (
            <p role="status" className="text-xs text-text-muted">{MODERATION_COPY.blockedListChecking}</p>
          )
        ) : blockedUsers.length === 0 ? (
          <p className="text-xs text-text-muted">{MODERATION_COPY.blockedListEmpty}</p>
        ) : (
          <ul>
            {blockedUsers.map((b) => (
              <li key={b.userId} className="flex items-center justify-between gap-3">
                <span className="text-sm text-text-secondary truncate">{b.name || b.username}</span>
                <Button
                  variant="secondary"
                  disabled={offlineMode || unblockingId === b.userId}
                  aria-describedby={offlineMode ? ACCOUNT_COPY.offlineNoteId : undefined}
                  onClick={() => void handleUnblock(b.userId)}
                  className="min-h-[44px]"
                  aria-label={`${MODERATION_COPY.unblockAction} ${b.name || b.username}`}
                >
                  {MODERATION_COPY.unblockAction}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <a
        href="/privacy.html"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center min-h-11 text-sm text-accent-aqua underline"
      >
        {PRIVACY_COPY.policyLink}
        <span className="sr-only"> {ACCOUNT_COPY.newTabSr}</span>
      </a>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={PRIVACY_COPY.confirmTitle}
        description={PRIVACY_COPY.confirmBody}
        confirmLabel={PRIVACY_COPY.confirmButton}
        cancelLabel={PRIVACY_COPY.cancel}
        destructive
        busy={stopping}
        onConfirm={handleStop}
      />
    </Card>
  );
}
