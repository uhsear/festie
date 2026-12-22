import { NOTIFICATION_TOPIC_COPY } from '../constants/accountSettings';
import { useUIStore } from './uiStore';

/** The toast for a notification setting that did not save. Call it when the save fails, not during render. */
export function notificationSaveErrorMessage(): string {
  return useUIStore.getState().offlineMode ? NOTIFICATION_TOPIC_COPY.updateFailedOffline : NOTIFICATION_TOPIC_COPY.updateFailed;
}
