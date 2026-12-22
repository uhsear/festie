import { describe, expect, it } from 'vitest';
import { NOTIFICATION_TOPIC_COPY } from '../constants/accountSettings';
import { notificationSaveErrorMessage } from './notificationSaveError';
import { useUIStore } from './uiStore';

describe('notificationSaveErrorMessage', () => {
  it('reads the offline state at call time', () => {
    useUIStore.setState({ offlineMode: false });
    expect(notificationSaveErrorMessage()).toBe(NOTIFICATION_TOPIC_COPY.updateFailed);
    useUIStore.setState({ offlineMode: true });
    expect(notificationSaveErrorMessage()).toBe(NOTIFICATION_TOPIC_COPY.updateFailedOffline);
  });
});
