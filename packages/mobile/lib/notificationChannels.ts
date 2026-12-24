import { NOTIFICATION_TYPE_CHANNEL, NOTIFICATION_TYPE_PREF } from '@festie/shared/constants/notificationRouting';
import type { NotificationBoolKey } from '@festie/shared/utils';

const PREF_TYPES = Object.keys(NOTIFICATION_TYPE_PREF) as (keyof typeof NOTIFICATION_TYPE_PREF)[];

/** Preference keys whose Android channel the user muted (importance equals `noneImportance`). */
export function mutedPrefKeys(
  channels: { id: string; importance: number }[],
  noneImportance: number,
): Set<NotificationBoolKey> {
  const mutedChannels = new Set(channels.filter((ch) => ch.importance === noneImportance).map((ch) => ch.id));
  return new Set(
    PREF_TYPES.filter((type) => mutedChannels.has(NOTIFICATION_TYPE_CHANNEL[type])).map((type) => NOTIFICATION_TYPE_PREF[type]),
  );
}
