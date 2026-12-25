import React from 'react';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { FAILED_ROW_LABEL, PENDING_ROW_LABEL, rowSyncState } from '@festie/shared/utils';
import StatusWord from '../ui/StatusWord';

/**
 * Row marker for a crew write that has not reached the server. A queued row
 * reads "Not sent yet"; a failed replay points at the PendingSyncSheet, which
 * the failed-sync banner opens. Renders nothing for a synced row.
 */
export default function SyncMarker({ item }: { item: { id: string; _optimistic?: boolean } }) {
  const failedIds = useUIStore((s) => s.failedSync).map((f) => f.clientId);
  const state = rowSyncState(item, failedIds);
  if (!state) return null;
  return state === 'failed' ? (
    <StatusWord kind="failed">{FAILED_ROW_LABEL}</StatusWord>
  ) : (
    <StatusWord kind="waiting">{PENDING_ROW_LABEL}</StatusWord>
  );
}
