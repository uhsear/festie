import { View } from 'react-native';
import type { SetStatus } from '@festie/shared/utils';
import { SET_STATUS_WORD } from '@festie/shared/utils/facts';
import StatusWord from './StatusWord';

interface LiveBadgeProps {
  status: SetStatus;
  label: string;
  /** The text cap of what stands beside it, so both grow alike. */
  maxScale?: number;
}

/**
 * The status of a set as a StatusWord, mirroring the web LiveBadge. Renders for
 * live / soon / upcoming and for an ended set (past); other statuses
 * return null since the card already shows the start–end time.
 */
export default function LiveBadge({ status, label, maxScale }: LiveBadgeProps) {
  if (status === 'later' || status === 'tba') return null;
  return (
    <View
      style={{ flexShrink: 1 }}
      accessible accessibilityRole="text"
      accessibilityLabel={status === 'soon' ? `Starting soon, ${label}` : label}
    >
      <StatusWord kind={SET_STATUS_WORD[status]} maxScale={maxScale}>{label}</StatusWord>
    </View>
  );
}
