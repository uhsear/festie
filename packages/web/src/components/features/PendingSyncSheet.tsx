import React from 'react';
import { useUIStore } from '@festie/shared/stores/uiStore';
import type { FailedSyncItem } from '@festie/shared/stores/uiStore';
import { timeAgo } from '@festie/shared/utils';
import { dismissAllFailed, dismissFailed, forgetFailed, retryIdempotencyKey } from '@festie/shared/services';
import type { FailedSyncRecord, OfflineQueueBridge } from '@festie/shared/services';
import { useOfflineQueueContext } from '../../hooks/useOfflineQueueBridge';
import { useToast } from '../../lib/toastContext';
import { RETRY_ALL_LABEL, RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import ConfirmDialog from '../ui/ConfirmDialog';
import Sheet from '../ui/Sheet';

/**
 * Re-enqueue a single failed mutation through the web offline queue and kick a drain, then drop it
 * from the failed list. Returns false, leaving the row listed, when it could not be re-queued
 * (the bridge is not mounted yet, the write to storage failed, or a newer edit of the same thing is
 * queued), so a retry never loses a write.
 */
async function retryItem(item: FailedSyncItem, q: OfflineQueueBridge | null): Promise<boolean> {
  if (!q) return false;
  // Dismissed while the retry was starting: the user discarded it, so do not bring it back.
  if (!useUIStore.getState().failedSync.some((f) => f.clientId === item.clientId)) return true;
  const { maybeSent, idempotencyKey, madeAt } = item as FailedSyncRecord;
  try {
    const queued = await q.queueMutation({
      type: 'api',
      url: item.url,
      method: item.method,
      body: item.body,
      clientId: item.clientId,
      // Reuse the key when an earlier attempt may have reached the server, so it dedups instead of duplicating.
      idempotencyKey: retryIdempotencyKey({ maybeSent, idempotencyKey }),
      maybeSent,
      // The person chose to send it, so the queue's limit for a create that may be saved counts from now.
      sentAt: Date.now(),
      label: item.label,
      onlyIfAbsent: true,
      startedAt: madeAt,
    });
    if (queued === null) return false;
  } catch {
    return false;
  }
  // Clear it (store and storage), keeping the optimistic row: the queue now owns the write.
  // If the retry fails again the queue re-reports it.
  await forgetFailed(item.clientId);
  await q.processQueue().catch(() => {
    /* a re-failure will re-add it to the list via processQueue */
  });
  return true;
}

/** Drop a failed item the user discarded: from the list, storage and the optimistic row. */
function dismissItem(clientId: string, onDone: () => void): void {
  dismissFailed(clientId).then(onDone, (err) => console.warn('PendingSyncSheet: dismiss failed', err));
}

const DISCARDED_COPY = 'Change discarded';

interface PendingSyncSheetProps {
  onClose: () => void;
}

/**
 * A bottom sheet (shared ui/Sheet) listing offline writes that couldn't sync (uiStore
 * failedSync). Each row offers Try again (re-enqueue + drain) and Dismiss; the
 * footer offers Try again for all / Dismiss all. Opened from OfflineBanner's failed
 * state — this is the user-facing half of the "no silent drops" contract.
 */
export default function PendingSyncSheet({ onClose }: PendingSyncSheetProps) {
  const failedSync = useUIStore((state) => state.failedSync);
  const offlineMode = useUIStore((state) => state.offlineMode);
  const queue = useOfflineQueueContext();
  const { toast } = useToast();
  const [confirmingDismissAll, setConfirmingDismissAll] = React.useState(false);
  const [confirmingItem, setConfirmingItem] = React.useState<FailedSyncItem | null>(null);

  // Rows are dismissed before a retry resolves, so hold the sheet open until
  // every retry settles; a re-failure then re-adds the rows instead of closing it.
  const [retrying, setRetrying] = React.useState(0);
  // Which rows are in flight, so only those read "Retrying…".
  const [retryingIds, setRetryingIds] = React.useState<ReadonlySet<string>>(new Set());

  // If the list empties (e.g. user dismissed the last item), close the sheet.
  React.useEffect(() => {
    if (failedSync.length === 0 && retrying === 0) onClose();
  }, [failedSync.length, retrying, onClose]);

  const handleRetry = (items: FailedSyncItem[]) => {
    if (retrying > 0) return;
    setRetrying((n) => n + 1);
    setRetryingIds(new Set(items.map((item) => item.clientId)));
    toast(
      offlineMode
        ? "Queued. It will send when you're back online."
        : `Retrying ${items.length} change${items.length === 1 ? '' : 's'}`,
      'info',
    );
    void Promise.all(items.map((item) => retryItem(item, queue)))
      .then((results) => {
        if (results.includes(false)) toast("Couldn't queue the retry. It stays in the list. Try again.", 'error', 5000);
      })
      .finally(() => {
        setRetrying((n) => n - 1);
        setRetryingIds(new Set());
      });
  };

  // Snapshot before mutating the store as we iterate.
  const handleRetryAll = () => handleRetry([...failedSync]);
  // "Retrying…" only when every row is in flight, as on mobile.
  const retryingAll = failedSync.length > 0 && failedSync.every((f) => retryingIds.has(f.clientId));

  if (failedSync.length === 0 && retrying === 0) return null;

  return (
    <>
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={
        failedSync.length === 0
          ? 'Retrying your changes'
          : `${failedSync.length} change${failedSync.length === 1 ? '' : 's'} couldn't sync`
      }
    >
      {failedSync.length === 0 && (
        <p role="status" className="text-sm text-text-secondary">
          Retrying…
        </p>
      )}
      <ul className="divide-y divide-border-default">
        {failedSync.map((item) => (
          <li key={item.clientId} className="py-3 flex flex-col min-[480px]:flex-row items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-text-primary line-clamp-2 break-words" title={item.label}>
                {item.label}
              </p>
              <p className="text-xs text-text-secondary mt-0.5">
                <span className="text-[var(--color-text-danger)]">{item.error}</span>
                <span className="mx-1">·</span>
                {timeAgo(item.at)}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <button
                onClick={() => handleRetry([item])}
                aria-disabled={retrying > 0}
                aria-busy={retryingIds.has(item.clientId) || undefined}
                aria-label={`${retryingIds.has(item.clientId) ? 'Retrying' : RETRY_LABEL} ${item.label}`}
                className="text-xs font-bold px-3 rounded bg-accent-aqua/15 text-accent-aqua hover:bg-accent-aqua/25 min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua aria-disabled:opacity-50"
              >
                {retryingIds.has(item.clientId) ? 'Retrying…' : RETRY_LABEL}
              </button>
              <button
                onClick={() => {
                  if (!retryingIds.has(item.clientId)) setConfirmingItem(item);
                }}
                aria-disabled={retryingIds.has(item.clientId)}
                aria-label={`Dismiss ${item.label}`}
                className="text-xs font-medium px-3 rounded text-text-secondary hover:text-text-primary min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua aria-disabled:opacity-50"
              >
                Dismiss
              </button>
            </div>
          </li>
        ))}
      </ul>

      {failedSync.length > 0 && (
      <div className="sticky bottom-0 -mx-5 flex items-center justify-end gap-2 bg-inherit px-5 pt-3 border-t border-border-default">
        <button
          onClick={() => {
            if (retrying === 0) setConfirmingDismissAll(true);
          }}
          aria-disabled={retrying > 0}
          className="text-xs font-medium px-3 min-h-11 rounded text-text-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua aria-disabled:opacity-50"
        >
          Dismiss all
        </button>
        <button
          onClick={handleRetryAll}
          aria-disabled={retrying > 0}
          aria-busy={retryingAll || undefined}
          className="text-xs font-bold px-3 min-h-11 rounded bg-accent-aqua/15 text-accent-aqua hover:bg-accent-aqua/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua aria-disabled:opacity-50"
        >
          {retryingAll ? 'Retrying…' : RETRY_ALL_LABEL}
        </button>
      </div>
      )}
    </Sheet>
    {/* Same copy as the mobile sheet (components/OfflineBanner.tsx): discarding unsynced edits is not undoable. */}
    <ConfirmDialog
      open={confirmingDismissAll}
      onOpenChange={setConfirmingDismissAll}
      title="Dismiss all?"
      description={`These ${failedSync.length} change${failedSync.length === 1 ? '' : 's'} will be discarded and will not sync.`}
      confirmLabel="Dismiss all"
      destructive
      onConfirm={() => {
        setConfirmingDismissAll(false);
        void dismissAllFailed().then(() => toast(DISCARDED_COPY, 'info'));
      }}
    />
    <ConfirmDialog
      open={confirmingItem !== null}
      onOpenChange={(open) => {
        if (!open) setConfirmingItem(null);
      }}
      title="Dismiss this change?"
      description="This change will be discarded and will not sync."
      confirmLabel="Dismiss"
      destructive
      onConfirm={() => {
        if (confirmingItem) dismissItem(confirmingItem.clientId, () => toast(DISCARDED_COPY, 'info'));
        setConfirmingItem(null);
      }}
    />
    </>
  );
}
