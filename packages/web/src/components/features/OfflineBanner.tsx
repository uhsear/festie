import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, Circle, RefreshCw } from 'lucide-react';
import { useAuthStore } from '@festie/shared/stores/authStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { BACK_ONLINE_COPY, SYNC_RECOVERED_COPY, syncNowCopy } from '@festie/shared/services';
import type { DrainResult } from '@festie/shared/services';
import { pluralize } from '@festie/shared/utils';
import { failedBarText, offlineBarText, OFFLINE_SPOKEN_COPY } from '@festie/shared/utils/writeOutcome';
import { cn } from '../../lib/utils';
import { useOfflineQueueContext } from '../../hooks/useOfflineQueueBridge';
import { usePageBackCloses } from '../../hooks/usePageBackCloses';
import { useToast } from '../../lib/toastContext';
import { createLazyMount } from '../../lib/lazyMount';
import Button from '../ui/Button';
import Notice from '../ui/Notice';

// The review sheet (and the dialog shell under it) loads once a change has failed to sync, which is the only way to reach it.
const lazyPendingSyncSheet = createLazyMount(() => import('./PendingSyncSheet'));

const RECOVERED_MS = 3000;

/**
 * Banner surfacing the offline-sync state. Four states, in priority order:
 *
 *  1. FAILED  — failedSync.length > 0: a Notice with the red sign "{n} change(s)
 *     couldn't sync" (plus "You're offline, N waiting" when offline) with a button that opens
 *     the PendingSyncSheet to retry or dismiss each one. Highest priority because dropped writes are the thing
 *     the user most needs to know about.
 *  2. SIGNED OUT with pendingSync > 0 (an expired session keeps its queue): the slim row of 3, asking for the
 *     sign-in that sends the changes. No Sync now, since a drain sends nothing without a user.
 *  3. OFFLINE — offlineMode: a slim, persistent status row (neutral ground, a hollow
 *     amber dot) "Offline, N changes waiting. They send when you reconnect." (or the saved-schedule line with none). It carries
 *     no action, so it cannot be dismissed and the state stays visible while it is true.
 *  4. SYNCING — online with pendingSync > 0: a Notice "Syncing {n} change(s)…" with
 *     a Sync-now escape hatch.
 *
 * A Notice is kept for actions: FAILED (Review) and SYNCING (Sync now).
 * Neither is dismissible, so a silent drop can't slip by.
 */
export default function OfflineBanner() {
  const offlineMode = useUIStore((state) => state.offlineMode);
  const pendingSync = useUIStore((state) => state.pendingSync);
  const failedSync = useUIStore((state) => state.failedSync);
  const failedCount = failedSync.length;
  const signedIn = useAuthStore((state) => !!state.user);
  const queue = useOfflineQueueContext();
  const { toast } = useToast();

  const [sheetOpen, setSheetOpen] = useState(false);
  const PendingSyncSheet = lazyPendingSyncSheet.useLazyMount(sheetOpen, () => setSheetOpen(false));
  usePageBackCloses(() => setSheetOpen(false));
  const [flushing, setFlushing] = useState(false);

  // One drain at a time. If the count did not drop, say why and that nothing is lost.
  const handleFlush = async () => {
    if (flushing) return;
    setFlushing(true);
    const before = useUIStore.getState().pendingSync;
    let failed = false;
    let result: DrainResult | null = null;
    try {
      result = (await queue?.processQueue()) ?? null;
    } catch {
      failed = true;
    } finally {
      setFlushing(false);
    }
    // The session ended during the drain: the bar now asks for a sign-in, and the server is not the reason.
    if (!useAuthStore.getState().user) return;
    if (failed || useUIStore.getState().pendingSync >= before) {
      toast(syncNowCopy(result), 'info', 5000);
    }
  };

  // ── State resolution (FAILED > SIGNED OUT > OFFLINE > SYNCING) ────
  const showFailed = failedCount > 0;
  const showSignIn = !signedIn && pendingSync > 0;
  const showOffline = offlineMode && !showSignIn;
  const showSyncing = !offlineMode && !showSignIn && pendingSync > 0;

  const active = showFailed || showSignIn || showOffline || showSyncing;
  useEffect(() => {
    if (showFailed) lazyPendingSyncSheet.prefetch();
  }, [showFailed]);

  // Offline or syncing ended with nothing failed: say so, since an emptied bar is silent to a screen reader.
  const [recovered, setRecovered] = useState('');
  // The words for the end of this wait, '' while none runs. An organizer's edit is never in the queue, so only a wait
  // that ends by emptying the queue may say "All changes synced".
  const recoveredCopy = useRef('');
  const waiting = showOffline || showSyncing;
  const unsent = showFailed || showSignIn;
  const queued = pendingSync > 0;
  useEffect(() => {
    const copy = recoveredCopy.current;
    recoveredCopy.current = !waiting ? '' : queued ? SYNC_RECOVERED_COPY : BACK_ONLINE_COPY;
    if (!copy || waiting || unsent) {
      if (waiting || unsent) setRecovered('');
      return undefined;
    }
    setRecovered(copy);
    const timer = setTimeout(() => setRecovered(''), RECOVERED_MS);
    return () => clearTimeout(timer);
  }, [waiting, unsent, queued]);

  // The status region stays mounted while idle (empty), so a screen reader has it registered
  // before the first message lands and announces it. The failed sheet can open with no bar active.
  // FAILED takes the bar; the others render only when there's no failure.
  const isSlimRow = (showOffline || showSignIn) && !showFailed;
  const showRecovered = recovered && !active;
  const isSlim = isSlimRow || showRecovered;
  let message = '';
  // Count-free words for the live region, so a drain of N writes is not N announcements. They change only with the state.
  let spoken = '';
  if (showRecovered) {
    message = recovered;
    spoken = recovered;
  } else if (showFailed) {
    // Offline too: keep that state and the waiting count, or Retry looks like it should work.
    message = failedBarText(failedCount, offlineMode, pendingSync);
    spoken = `${failedCount} change${failedCount === 1 ? '' : 's'} couldn't sync. Review them.`;
  } else if (showSignIn) {
    message = `${offlineMode ? 'Offline, ' : ''}${pluralize(pendingSync, 'change')} waiting. Sign in to send ${pendingSync === 1 ? 'it' : 'them'}.`;
    spoken = `${offlineMode ? 'No connection. ' : ''}Sign in to send your changes.`;
  } else if (showOffline) {
    message = offlineBarText(pendingSync);
    spoken = OFFLINE_SPOKEN_COPY;
  } else if (showSyncing) {
    message = `Syncing ${pendingSync} pending change${pendingSync === 1 ? '' : 's'}…`;
    spoken = 'Syncing changes…';
  }
  const words = (
    <>
      <span aria-hidden="true">{message}</span>
      <span className="sr-only">{spoken}</span>
    </>
  );

  return (
    <>
      <div
        className={cn(
          'shrink-0',
          active && !isSlim && 'w-full pl-[max(0.75rem,env(safe-area-inset-left))] pr-3 pt-2',
          isSlim &&
            'w-full min-h-9 pl-[max(1rem,env(safe-area-inset-left))] pr-4 py-1 flex items-center gap-2.5 border-b border-border-edge bg-bg-secondary text-sm text-left text-text-secondary',
        )}
        role="status"
        aria-live="polite"
        // The shell then shows one other notice, not two.
        data-failed={showFailed || undefined}
      >
        {isSlim ? (
          <>
            {showRecovered ? (
              <Check className="h-4 w-4 shrink-0 text-accent-aqua" aria-hidden="true" />
            ) : (
              // A hollow dot: the changes wait.
              <Circle className="h-2.5 w-2.5 shrink-0 text-accent-amber" strokeWidth={5} aria-hidden="true" />
            )}
            {words}
          </>
        ) : active ? (
          <Notice
            sign={showFailed ? AlertCircle : RefreshCw}
            tone={showFailed ? 'failed' : 'wait'}
            title={words}
            action={
              showFailed ? (
                <Button
                  variant="utility"
                  onClick={() => setSheetOpen(true)}
                  aria-label="Review changes that couldn't sync"
                  className="text-inherit"
                >
                  Review
                </Button>
              ) : (
                <Button variant="utility" onClick={() => void handleFlush()} isLoading={flushing} loadingLabel="Syncing…">
                  Sync now
                </Button>
              )
            }
          />
        ) : null}
      </div>

      {sheetOpen && PendingSyncSheet && <PendingSyncSheet onClose={() => setSheetOpen(false)} />}
    </>
  );
}
