import { View } from 'react-native';
import { useUIStore } from '@festie/shared/stores';
import { FAILED_ROW_LABEL, FAILED_ROW_SHORT_LABEL, PENDING_ROW_LABEL, rowSyncState } from '@festie/shared/utils';
import { useTokens } from '../hooks/useTokens';
import StatusWord from './StatusWord';

/**
 * Row marker for a crew write that has not reached the server. A queued row
 * reads "Not sent yet"; a failed replay points at the PendingSyncSheet, which
 * the offline banner opens (the screen reader hears only the short label; the banner carries the instruction). Renders nothing for a synced row.
 */
export default function CrewSyncMarker({ item }: { item: { id: string; _optimistic?: boolean } }) {
  const t = useTokens();
  const failedIds = useUIStore((s) => s.failedSync).map((f) => f.clientId);
  const state = rowSyncState(item, failedIds);
  if (!state) return null;
  const failed = state === 'failed';
  // A row that waits is calm: the amber is in its sign, not in its words.
  const color = failed ? t.colors.text.danger : t.colors.text.secondary;
  return (
    <View accessible accessibilityLabel={failed ? FAILED_ROW_SHORT_LABEL : PENDING_ROW_LABEL}>
      <StatusWord kind={failed ? 'failed' : 'waiting'} style={{ color }}>
        {failed ? FAILED_ROW_LABEL : PENDING_ROW_LABEL}
      </StatusWord>
    </View>
  );
}
