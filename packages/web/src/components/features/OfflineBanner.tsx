import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CloudOff } from 'lucide-react';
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

// The review sheet (and the dialog shell under it) loads once a change has failed to sync, which is the only way to reach it.
const lazyPendingSyncSheet = createLazyMount(() => import('./PendingSyncSheet'));

const RECOVERED_MS = 3000;

/**
 * Banner surfacing the offline-sync state. Four states, in priority order:
 *
 *  1. FAILED  — failedSync.length > 0: a coral (delivery.failed) bar "{n} change(s)
 *     couldn't sync" (plus "You're offline, N waiting" when offline) with a button that opens
 *     the PendingSyncSheet to retry or dismiss each one. Highest priority because dropped writes are the thing
 *     the user most needs to know about.
 *  2. SIGNED OUT with pendingSync > 0 (an expired session keeps its queue): the slim row of 3, asking for the
 *     sign-in that sends the changes. No Sync now, since a drain sends nothing without a user.
 *  3. OFFLINE — offlineMode: a slim, persistent status row (neutral ground, amber on the
 *     icon only) "Offline, N changes waiting. They send when you reconnect." (or the saved-schedule line with none). It carries
 *     no action, so it cannot be dismissed and the state stays visible while it is true.
 *  4. SYNCING — online with pendingSync > 0: aqua "Syncing {n} change(s)…" with
 *     a Sync-now escape hatch.
 *
 * The banner is kept for actions: FAILED (Review) and SYNCING (Sync now) are full bars.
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
  let tone = '';
  let message = '';
  // Count-free words for the live region, so a drain of N writes is not N announcements. They change only with the state.
  let spoken = '';
  if (showRecovered) {
    tone = 'bg-bg-secondary border-b border-border text-text-secondary';
    message = recovered;
    spoken = recovered;
  } else if (showFailed) {
    tone = 'bg-delivery-failed border-b border-delivery-failed/60 text-[var(--text-on-light-accent)]';
    // Offline too: keep that state and the waiting count, or Retry looks like it should work.
    message = failedBarText(failedCount, offlineMode, pendingSync);
    spoken = `${failedCount} change${failedCount === 1 ? '' : 's'} couldn't sync. Review them.`;
  } else if (showSignIn) {
    tone = 'bg-bg-secondary border-b border-border text-text-secondary';
    message = `${offlineMode ? 'Offline, ' : ''}${pluralize(pendingSync, 'change')} waiting. Sign in to send ${pendingSync === 1 ? 'it' : 'them'}.`;
    spoken = `${offlineMode ? 'No connection. ' : ''}Sign in to send your changes.`;
  } else if (showOffline) {
    tone = 'bg-bg-secondary border-b border-border text-text-secondary';
    message = offlineBarText(pendingSync);
    spoken = OFFLINE_SPOKEN_COPY;
  } else if (showSyncing) {
    tone = 'bg-accent-aqua/90 border-b border-accent-aqua/20 text-[var(--text-on-light-accent)]';
    message = `Syncing ${pendingSync} pending change${pendingSync === 1 ? '' : 's'}…`;
    spoken = 'Syncing changes…';
  }

  return (
    <>
      <div
        className={cn(
          'shrink-0',
          (active || showRecovered) && 'relative z-40 pl-[max(1rem,env(safe-area-inset-left))] pr-4 flex items-center justify-between gap-3',
          (active || showRecovered) && (isSlimRow || showRecovered ? 'py-1' : 'py-2 backdrop-blur-xl'),
          tone,
        )}
        role="status"
        aria-live="polite"
      >
        {(active || showRecovered) && (<>
        <div className="flex items-center gap-3 min-w-0">
          {showRecovered ? null : isSlimRow ? (
            <CloudOff className="w-4 h-4 text-accent-amber flex-shrink-0" aria-hidden="true" />
          ) : showFailed ? (
            <AlertTriangle className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
          ) : (
            <div aria-hidden="true" className="w-2 h-2 rounded-full bg-bg-primary animate-pulse motion-reduce:animate-none flex-shrink-0" />
          )}
          <span className="font-medium text-sm" aria-hidden="true">{message}</span>
          <span className="sr-only">{spoken}</span>
        </div>

        <div className="flex items-center gap-2 flex-shrink-0">
          {showFailed && (
            <button
              onClick={() => setSheetOpen(true)}
              aria-label="Review changes that couldn't sync"
              className="text-xs font-bold text-inherit px-2 py-1 rounded bg-bg-primary/10 hover:bg-bg-primary/20 min-h-[44px]"
            >
              Review
            </button>
          )}
          {!showFailed && showSyncing && (
            <button
              onClick={() => void handleFlush()}
              aria-disabled={flushing}
              aria-busy={flushing}
              className="text-xs font-bold text-inherit px-2 py-1 rounded bg-bg-primary/10 hover:bg-bg-primary/20 min-h-[44px] aria-disabled:opacity-60"
            >
              {flushing ? 'Syncing…' : 'Sync now'}
            </button>
          )}
        </div>
        </>)}
      </div>

      {sheetOpen && PendingSyncSheet && <PendingSyncSheet onClose={() => setSheetOpen(false)} />}
    </>
  );
}
