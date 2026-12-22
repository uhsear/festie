import { reminderDeliveryProblem } from '@festie/shared/utils';
import type { usePushNotifications } from '../hooks/usePushNotifications';

type Push = Pick<ReturnType<typeof usePushNotifications>, 'checking' | 'permissionState' | 'unsupportedReason' | 'subscribed'>;

/** `reminderDeliveryProblem` for this browser's push state. Takes the caller's `push`: a second hook call would hold its own subscription state. */
export function reminderDeliveryState(push: Push, hasReminder: boolean, setRemindersPref: boolean) {
  // While the subscription is unknown, `subscribed` is false and would flash a false "not-subscribed" problem.
  if (push.checking) return null;
  return reminderDeliveryProblem({
    hasReminder,
    permission:
      push.permissionState === 'unsupported' && push.unsupportedReason === 'ios-needs-install'
        ? 'ios-needs-install'
        : push.permissionState,
    setRemindersPref,
    pushSubscribed: push.subscribed,
  });
}
