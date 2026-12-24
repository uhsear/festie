import { NOTIFICATION_SAVE_COPY } from '../constants/accountFirstLoadCopy';
import { useUIStore } from './uiStore';

/** The toast for a notification setting that did not save. Call it when the save fails, not during render. */
export function notificationSaveErrorMessage(): string {
  return useUIStore.getState().offlineMode ? NOTIFICATION_SAVE_COPY.updateFailedOffline : NOTIFICATION_SAVE_COPY.updateFailed;
}
