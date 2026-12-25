import { usePushNotifications } from '../../hooks/usePushNotifications';

/** Keeps this browser's alerts signed up. AppShell loads it only once the browser allows alerts, so most visits never do. */
export default function PushRefresh() {
  usePushNotifications({ deferKeyUntilGranted: true });
  return null;
}
