import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import { api, isApiClientError, mapErrorToUserMessage } from '@festie/shared/services';
import { isTransientAuthError, useAuthStore } from '@festie/shared/stores/authStore';
import { useFestivalDataStore } from '@festie/shared/stores/festivalDataStore';
import { useNotificationPrefsStore } from '@festie/shared/stores/notificationPrefsStore';
import { createSendGuard, isRateLimited } from '../lib/pushSendGuard';

const TOKEN_KEY = 'festie-push-token';
// Festival id last reported to the server as covered by on-device reminders.
const LOCAL_FESTIVAL_KEY = 'festie-push-local-festival';
// Fire time (epoch ms) of the last local reminder; the server still pushes later ones.
const LOCAL_COVERS_KEY = 'festie-push-local-covers-until';
const NO_FESTIVAL = '';
// Reconciles run concurrently; this dedupes their identical POSTs and backs off after a 429.
const localRemindersGuard = createSendGuard();
const RELINK_RETRY_MS = 60_000;
// Mounted useMobilePush instances, told to read the token again when a relink drops it.
const tokenDroppedListeners = new Set<() => void>();

/** The cached push token, or null when signed out: a session that ran out leaves the token cached. */
async function signedInToken(): Promise<string | null> {
  return useAuthStore.getState().userToken ? AsyncStorage.getItem(TOKEN_KEY) : null;
}

// A relink and a reminder report write the same server row. One at a time, each reading the stored keys
// when its turn comes, so the older values never land last.
let lastTokenPost: Promise<void> = Promise.resolve();
function afterLastTokenPost(send: () => Promise<void>): Promise<void> {
  const sent = lastTokenPost.then(send);
  // The caller handles the failure; it must not block the next send.
  lastTokenPost = sent.catch(() => {});
  return sent;
}

// The last coverage this phone reported, also without a token, so register() can send it with a new one.
// Every path that cancels the reminders must clear it, or register() must check for that path: a stale value turns the server push off and the user gets no reminder.
let lastCoverage: { userId: string | undefined; festivalId: string | null; cutoff: number | null } | null = null;

// The server forgets this phone's coverage when another device adds a reminder. Only a profile reload brings a
// new version, never a local pick, so a report per version restores it without a request per pick.
let reportedVersion: string | undefined;

/**
 * Tell the server which festival this phone schedules local set reminders for,
 * so the reminder scheduler skips the duplicate push. Pass null to turn the
 * skip off. `coversUntil` limits the skip to reminders firing at or before that
 * time (the phone holds only its soonest 64); null covers the whole festival.
 * Sends nothing without a registered token, or when the values and the loaded profile version are unchanged.
 */
export async function reportLocalRemindersFestival(festivalId: string | null, coversUntil: number | null = null): Promise<void> {
  const cutoff = festivalId ? coversUntil : null;
  // Recorded now, not on its turn: a sign-out while it waits must be able to clear it.
  lastCoverage = { userId: useAuthStore.getState().user?.id, festivalId, cutoff };
  const version = useFestivalDataStore.getState().currentProfile?.updatedAt;
  try {
    await afterLastTokenPost(() => postLocalReminders(festivalId, cutoff, version));
  } catch (e) {
    if (!isRateLimited(e)) Sentry.captureException(e);
  }
}

async function postLocalReminders(festivalId: string | null, cutoff: number | null, version: string | undefined): Promise<void> {
  const token = await signedInToken();
  if (!token) return;
  const reported = await AsyncStorage.getItem(LOCAL_FESTIVAL_KEY);
  const reportedUntil = await AsyncStorage.getItem(LOCAL_COVERS_KEY);
  if (reported === (festivalId ?? NO_FESTIVAL) && (reportedUntil || null) === (cutoff === null ? null : String(cutoff))) {
    // After a launch the relink has just sent these values, so the first version needs no report.
    reportedVersion ??= version;
    if (!festivalId || !version || version === reportedVersion) return;
  }
  await localRemindersGuard.run(JSON.stringify([token, festivalId, cutoff, version]), async () => {
    await api.post('/notifications/token', {
      token,
      platform: Platform.OS,
      linkSession: true,
      localRemindersFestivalId: festivalId,
      localRemindersCoversUntil: cutoff,
    });
    reportedVersion = version;
    await storeReported(festivalId, cutoff);
  });
}

async function storeReported(festivalId: string | null, cutoff: number | null): Promise<void> {
  await AsyncStorage.setItem(LOCAL_FESTIVAL_KEY, festivalId ?? NO_FESTIVAL);
  if (cutoff === null) await AsyncStorage.removeItem(LOCAL_COVERS_KEY);
  else await AsyncStorage.setItem(LOCAL_COVERS_KEY, String(cutoff));
}

/**
 * Register a rotated device token with the server. No-op when this phone has no
 * cached token (not registered, or signed out) or the token is unchanged.
 */
export async function reregisterRotatedToken(newToken: string): Promise<void> {
  try {
    const cached = await signedInToken();
    if (!cached || cached === newToken) return;
    await afterLastTokenPost(() => postPushToken(newToken));
  } catch (e) {
    Sentry.captureException(e);
  }
}

/**
 * Tie this phone's push token to the current session. The server stops pushes when the session that
 * registered the token ends, so every sign-in and every launch must register it again. No-op when
 * notifications are off on this phone. False when a later try can still work; `report` false keeps
 * repeated tries out of Sentry.
 */
export async function relinkPushToken(report = true): Promise<boolean> {
  try {
    const [perm, cached] = await Promise.all([Notifications.getPermissionsAsync(), AsyncStorage.getItem(TOKEN_KEY)]);
    if (perm.status !== 'granted' || !cached) return true;
    const { data } = await Notifications.getDevicePushTokenAsync();
    await afterLastTokenPost(() => postPushToken(String(data)));
    return true;
  } catch (e) {
    // Another account on this phone still holds the token: show notifications as off instead of silently getting none.
    if (isApiClientError(e) && e.status === 400) {
      await AsyncStorage.removeItem(TOKEN_KEY).catch(() => {});
      tokenDroppedListeners.forEach((readAgain) => readAgain());
      return true;
    }
    if (report && !isTransientAuthError(e)) Sentry.captureException(e);
    return false;
  }
}

async function postPushToken(newToken: string): Promise<void> {
  // Signed out while this waited its turn.
  if (!(await signedInToken())) return;
  // Carry the covered festival over so the new server row keeps skipping duplicate pushes.
  const localFestivalId = (await AsyncStorage.getItem(LOCAL_FESTIVAL_KEY)) || undefined;
  const coversUntil = Number(await AsyncStorage.getItem(LOCAL_COVERS_KEY));
  await api.post('/notifications/token', {
    token: newToken,
    platform: Platform.OS,
    linkSession: true,
    deviceName: Device.deviceName ?? undefined,
    localRemindersFestivalId: localFestivalId,
    localRemindersCoversUntil: localFestivalId && coversUntil > 0 ? coversUntil : undefined,
  });
  // A sign-out while the request was out has cleared the token: leave notifications off.
  if (await AsyncStorage.getItem(TOKEN_KEY)) await AsyncStorage.setItem(TOKEN_KEY, newToken);
}

/**
 * Sign-out cleanup, run BEFORE the session is revoked so DELETE /notifications/token
 * is still authenticated: drop this device's token server-side, forget it locally,
 * and cancel on-device reminders so the next account does not get them. Never throws.
 */
export async function unregisterPushOnSignOut(): Promise<void> {
  try {
    const signedIn = !!useAuthStore.getState().userToken;
    const token = await AsyncStorage.getItem(TOKEN_KEY);
    if (token) await api.delete('/notifications/token', { body: { token } }).catch(() => {});
    // The session had already run out, so the server refused the delete and still holds the token: keep it for the next sign-in.
    if (signedIn && !useAuthStore.getState().userToken) return await resetRemindersOnForcedSignOut();
    lastCoverage = null;
    localRemindersGuard.reset();
    await AsyncStorage.removeMany([TOKEN_KEY, LOCAL_FESTIVAL_KEY, LOCAL_COVERS_KEY]);
    await Notifications.cancelAllScheduledNotificationsAsync();
  } catch (e) {
    Sentry.captureException(e);
  }
}

/**
 * The session ended without a tap on Sign out. If it only ran out, the server keeps this phone's alerts, so keep
 * the token: the next sign-in ties the phone to that account. On-device reminders stop, as after any sign-out.
 */
export async function resetRemindersOnForcedSignOut(): Promise<void> {
  try {
    lastCoverage = null;
    localRemindersGuard.reset();
    await AsyncStorage.removeMany([LOCAL_FESTIVAL_KEY, LOCAL_COVERS_KEY]);
    await Notifications.cancelAllScheduledNotificationsAsync();
  } catch (e) {
    Sentry.captureException(e);
  }
}

// Show a banner for notifications that arrive while the app is foregrounded.
// Time-critical local set reminders (scheduled with sound:true + data.kind
// 'local-set-reminder') must still CHIME when foregrounded — the user may be on
// another screen and the set is about to start. Everything else stays silent
// in-app to avoid interrupting active use. (R4: the old blanket
// shouldPlaySound:false muted reminders even when they mattered.)
Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const isSetReminder = notification.request?.content?.data?.kind === 'local-set-reminder';
    return {
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: isSetReminder,
      shouldSetBadge: false,
    };
  },
});

/**
 * Ensure the Android channels exist. Idempotent — safe to call on every mount.
 *
 * DC7: 'updates' has been split into two channels so users can tune them
 * independently in Android system settings:
 *   - 'set-reminders' (HIGH)   — on-device local set alarms (time-critical).
 *   - 'crew' (DEFAULT)          — FCM crew activity (member actions, status changes).
 *   - 'sos' (MAX, bypassDnd)    — crew_sos alerts (lib/notifications/send.ts
 *                                 CRITICAL_CHANNEL routes type 'crew_sos' here).
 *
 * 'schedule' (HIGH) carries schedule changes; 'news' (DEFAULT) carries lineup,
 * set-times, wrap and rating nudges (TYPE_CHANNEL_MAP in send.ts).
 *
 * The 'updates' fallback channel is kept so existing scheduled local
 * notifications (that still carry channelId='updates') land on a valid
 * channel during the transition — it can be removed once all devices have
 * received a build with the new channels.
 */
export async function ensureAndroidChannels(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('default', {
    name: 'Other alerts',
    description: 'Alerts that do not fit another category.',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
  // DC7 split: personal set reminders get their own HIGH-importance channel.
  await Notifications.setNotificationChannelAsync('set-reminders', {
    name: 'Set reminders',
    description: 'A reminder before a set you asked to be reminded about.',
    importance: Notifications.AndroidImportance.HIGH,
  });
  // DC7 split: crew activity (member updates, status changes, etc.).
  await Notifications.setNotificationChannelAsync('crew', {
    name: 'Crew updates',
    description: 'When your crew changes picks, sets a meeting point, or nudges you.',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
  // Emergency SOS alerts — MAX importance + bypassDnd so it reaches the crew
  // regardless of Do Not Disturb settings. Without this channel, backend
  // pushes routed to channelId 'sos' (crew_sos) have no channel to land on.
  await Notifications.setNotificationChannelAsync('sos', {
    name: 'Crew SOS alerts',
    description: 'Emergency alerts from your crew. These ring through Do Not Disturb.',
    importance: Notifications.AndroidImportance.MAX,
    bypassDnd: true,
  });
  // Schedule changes stay loud; lineup, wrap and rating nudges go to the
  // quieter 'news' channel so they can be silenced separately.
  await Notifications.setNotificationChannelAsync('schedule', {
    name: 'Schedule changes',
    description: 'When a set you picked moves or is removed.',
    importance: Notifications.AndroidImportance.HIGH,
  });
  await Notifications.setNotificationChannelAsync('news', {
    name: 'Festival news',
    description: 'New lineups, days and set times, plus wrap and rating nudges.',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
  await Notifications.setNotificationChannelAsync('announcements', {
    name: 'Festival announcements',
    description: 'Announcements from the festival organizers.',
    importance: Notifications.AndroidImportance.HIGH,
  });
  // Fallback for pushes without a mapped channel. Kept because older
  // scheduled notifications may still carry channelId 'updates'.
  await Notifications.setNotificationChannelAsync('updates', {
    name: 'Other updates',
    description: 'Anything Festie sends that has no channel of its own.',
    importance: Notifications.AndroidImportance.HIGH,
  });
}

/**
 * Keep the server's push token current. Mount once at the app root: the
 * listener catches rotations while the app runs, and the relink on each checked
 * session catches new sign-ins and rotations that happened while it was closed.
 * A failed relink runs again on foreground and every minute while the session lasts.
 */
export function usePushTokenRotation(): void {
  const session = useAuthStore((s) => (s.sessionChecked ? s.userToken : null));
  useEffect(() => {
    if (!session) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let running = false;
    let done = false;
    const relink = async (firstTry: boolean) => {
      if (running || done) return;
      clearTimeout(timer);
      running = true;
      const settled = await relinkPushToken(firstTry);
      running = false;
      done ||= settled;
      if (!done) timer = setTimeout(() => void relink(false), RELINK_RETRY_MS);
    };
    void relink(true);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void relink(false);
    });
    return () => {
      done = true;
      clearTimeout(timer);
      sub.remove();
    };
  }, [session]);

  useEffect(() => {
    const sub = Notifications.addPushTokenListener((t) => {
      void reregisterRotatedToken(String(t.data));
    });
    return () => sub.remove();
  }, []);
}

type PushPermission = 'granted' | 'denied' | 'undetermined';

export interface MobilePush {
  registered: boolean;
  permission: PushPermission | null;
  canAskAgain: boolean;
  busy: boolean;
  error: string | null;
  register: () => Promise<void>;
  unregister: () => Promise<void>;
}

/**
 * Android push registration via FCM. Requests permission, gets the device's
 * FCM token (getDevicePushTokenAsync), and registers it with the backend
 * (POST /notifications/token) — the same /notifications endpoints web uses,
 * so the existing firebase-admin sender delivers to this device. The token is
 * cached locally so the toggle reflects state and can unregister later.
 *
 * Requires a real build (dev-client or production) — Expo Go cannot obtain an
 * FCM device token.
 */
export function useMobilePush(): MobilePush {
  const [registered, setRegistered] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [permission, setPermission] = useState<PushPermission | null>(null);
  const [canAskAgain, setCanAskAgain] = useState(true);
  // register() owns the state while it runs; a foreground read mid-register would see the old empty token.
  const busyRef = useRef(false);

  useEffect(() => {
    // The switch is on only when the OS permission is granted AND a token is
    // cached; revoking permission in system settings turns it off on next focus.
    const readState = () =>
      Promise.all([Notifications.getPermissionsAsync(), AsyncStorage.getItem(TOKEN_KEY)])
        .then(([p, token]) => {
          setPermission(p.status);
          setCanAskAgain(p.canAskAgain);
          setRegistered(p.status === 'granted' && !!token);
        })
        // Best-effort: without a reading the UI keeps the plain switch.
        .catch(() => {});
    void readState();
    const readAgain = () => {
      if (!busyRef.current) void readState();
    };
    tokenDroppedListeners.add(readAgain);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') readAgain();
    });
    return () => {
      tokenDroppedListeners.delete(readAgain);
      sub.remove();
    };
  }, []);

  useEffect(() => {
    // Create/upgrade channels on mount so already-registered users (who won't
    // re-run register) get the correct 'updates' HIGH channel after this update.
    // A failure here means reminders/crew updates arrive silently or at the wrong
    // importance — a real, user-visible problem worth reporting.
    ensureAndroidChannels().catch((e) => Sentry.captureException(e));
  }, []);

  const register = useCallback(async () => {
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const existing = await Notifications.getPermissionsAsync();
      let final = existing;
      if (existing.status !== 'granted') {
        final = await Notifications.requestPermissionsAsync();
      }
      setPermission(final.status);
      setCanAskAgain(final.canAskAgain);
      // The UI shows the way forward (Open Settings), so a refusal is not an error.
      if (final.status !== 'granted') return;

      await ensureAndroidChannels();

      const { data: token } = await Notifications.getDevicePushTokenAsync();
      await afterLastTokenPost(async () => {
        // The preference can be off while useLocalReminders is still cancelling, before it has reported null.
        const remindersOn = useNotificationPrefsStore.getState().prefs.setReminders;
        const coverage = remindersOn && lastCoverage?.userId === useAuthStore.getState().user?.id ? lastCoverage : null;
        await api.post('/notifications/token', {
          token,
          platform: Platform.OS,
          linkSession: true,
          deviceName: Device.deviceName ?? undefined,
          // Null, not left out: the server keeps an older row's festival when the field is missing.
          localRemindersFestivalId: coverage?.festivalId ?? null,
          localRemindersCoversUntil: coverage?.cutoff ?? null,
        });
        await AsyncStorage.setItem(TOKEN_KEY, token);
        localRemindersGuard.reset();
        await AsyncStorage.removeMany([LOCAL_FESTIVAL_KEY, LOCAL_COVERS_KEY]);
        // Changed while the request was out: a newer report sends itself next, and a sign-out must leave nothing stored.
        if (coverage && coverage === lastCoverage) await storeReported(coverage.festivalId, coverage.cutoff);
      });
      setRegistered(true);
    } catch (err) {
      // Native errors (SERVICE_NOT_AVAILABLE, "No projectId found") are not user copy, so only a server error keeps its message.
      setError(mapErrorToUserMessage(isApiClientError(err) ? err : null, "Couldn't enable notifications. Try again."));
      throw err;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  const unregister = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const token = await AsyncStorage.getItem(TOKEN_KEY);
      if (token) {
        await api.delete('/notifications/token', { body: { token } });
        await AsyncStorage.removeItem(TOKEN_KEY);
        localRemindersGuard.reset();
        await AsyncStorage.removeMany([LOCAL_FESTIVAL_KEY, LOCAL_COVERS_KEY]);
      }
      setRegistered(false);
    } catch (err) {
      setError(mapErrorToUserMessage(isApiClientError(err) ? err : null, "Couldn't disable notifications. Try again."));
      throw err;
    } finally {
      setBusy(false);
    }
  }, []);

  return { registered, permission, canAskAgain, busy, error, register, unregister };
}
