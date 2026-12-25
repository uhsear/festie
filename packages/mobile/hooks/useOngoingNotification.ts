import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Sentry from '@sentry/react-native';
import { useAuthStore, useFestivalDataStore, useCrewStore } from '@festie/shared/stores';
import {
  artistDisplayName,
  buildOngoingNotificationModel,
  getSetTimeBounds,
  resolveFestivalTimeZone,
  stageMark,
  type OngoingSetInput,
} from '@festie/shared/utils';
import type { FestivalSet } from '@festie/shared/types';
import { startOrUpdateLiveActivity, endLiveActivity, updateWidgetSnapshot, clearWidgetSnapshot } from '../lib/liveActivity';

/**
 * M6 — Android ongoing (sticky) notification.
 *
 * Presents a single, non-dismissable Android notification showing the user's
 * CURRENT (or NEXT) picked set + countdown and the active crew meeting point,
 * refreshed on a local 60s timer while the festival window is active. It is
 * driven ENTIRELY by the on-device timed-set model (shared getSetTimeBounds) and
 * the last-cached crew meeting points — NEVER from push. The meeting-point line
 * is framed "last-synced" so it never implies live/real-time data.
 *
 * Cross-platform: the Android sticky-notification effects are guarded by
 * Platform.OS === 'android'. On iOS the SAME model is presented as a Live
 * Activity via expo-widgets (lib/liveActivity.ios.ts). The widget extension is
 * native-build functionality, so Expo Go keeps the platform boundary inert.
 *
 * Offline-honest + on-device: no network, no push. Cancels itself when the
 * festival window ends (or when the app root unmounts / festival is cleared).
 */

// Stable identifier so each refresh UPDATES the same notification rather than
// stacking new ones. Reusing the identifier in scheduleNotificationAsync
// replaces the existing notification in place.
const ONGOING_ID = 'festie-ongoing-festival';

// Dedicated Android channel. LOW importance keeps it persistent-but-quiet (no
// sound/heads-up each refresh) — appropriate for an always-present status card.
const CHANNEL_ID = 'ongoing';

const REFRESH_MS = 60_000;

async function ensureOngoingChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'Festival status',
    description: 'One sticky card with your current or next picked set, and your crew meeting point.',
    importance: Notifications.AndroidImportance.LOW,
    // No sound/vibration: this is a sticky status card, not an alert.
    sound: null,
    vibrationPattern: null,
    showBadge: false,
  });
}

async function presentOngoing(title: string, body: string): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    identifier: ONGOING_ID,
    content: {
      title,
      body,
      sticky: true, // Android isOngoing — cannot be swiped away.
      priority: Notifications.AndroidNotificationPriority.LOW,
      sound: false,
      // Belt-and-suspenders: keep it out of the alerting path on every refresh.
      vibrate: [],
    },
    // null trigger = present immediately; channelId routes it to our LOW channel.
    trigger: { channelId: CHANNEL_ID } as Notifications.ChannelAwareTriggerInput,
  });
}

async function cancelOngoing(): Promise<void> {
  if (Platform.OS !== 'android') return;
  // Remove whether it is currently shown or (defensively) still scheduled.
  await Notifications.dismissNotificationAsync(ONGOING_ID).catch(() => {});
  await Notifications.cancelScheduledNotificationAsync(ONGOING_ID).catch(() => {});
}

/**
 * Mounts the ongoing-notification lifecycle once at the app root. Returns
 * nothing — its effect is the platform glanceable surface.
 *
 * `enabled` lets the host gate the behavior (e.g. a settings toggle); defaults
 * to true. On non-Android platforms the hook short-circuits to a no-op.
 */
export function useOngoingNotification(enabled: boolean = true): void {
  const currentFestival = useFestivalDataStore((s) => s.currentFestival);
  const sets = useFestivalDataStore((s) => s.sets) as FestivalSet[];
  const days = useFestivalDataStore((s) => s.days);
  const currentProfile = useFestivalDataStore((s) => s.currentProfile);
  const meetingPoints = useCrewStore((s) => s.meetingPoints);
  const meetingPointsSyncedAt = useCrewStore((s) => s._cachedAt);
  // Not useFestival(): it follows the search text and filters, and this hook re-renders the whole app shell.
  const stages = useFestivalDataStore((s) => s.stages);
  // False until the session check ends, so a start never asks a signed-in person to sign in.
  const signedOut = useAuthStore((s) => s.sessionChecked && !s.user);

  const picks = currentProfile?.picks;
  const b2bSeparator = currentFestival?.b2bSeparator;
  const timeZone = resolveFestivalTimeZone(currentFestival);

  // Local 60s tick so the countdown / now-vs-next decision refreshes on-device
  // without any network. Runs on BOTH Android (ongoing notification) and iOS
  // (Live Activity) while enabled. Without this tick on iOS, the model never
  // recomputes and the Live Activity freezes on the initial state.
  const [now, setNow] = useState(() => Date.now());
  // What the platform surface last got: title, body, iOS stage colour and endsAt, or 'off'. The effects below call
  // native code only when it changes. Undefined after a relaunch, so the first run still clears a stale card.
  const lastShownRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => setNow(Date.now()), REFRESH_MS);
    // iOS can end the Live Activity while the app is away, and a failed start reports nothing, so each
    // return restarts it. Not on Android: a card the user swiped away must stay away.
    const sub =
      Platform.OS === 'ios'
        ? AppState.addEventListener('change', (state) => {
            if (state !== 'active') return;
            lastShownRef.current = undefined;
            setNow(Date.now());
          })
        : null;
    return () => {
      clearInterval(id);
      sub?.remove();
    };
  }, [enabled]);

  // Resolve picked sets to the shared model's input shape (name + stage). Done
  // in mobile because artist/stage naming is app-context (b2bSeparator, stage
  // lookup); the shared model stays naming-agnostic.
  const ongoingSets = useMemo<OngoingSetInput[]>(() => {
    if (!picks || !sets.length) return [];
    const out: OngoingSetInput[] = [];
    for (const s of sets) {
      if (!picks[s.id]) continue;
      const stage = stages.find((st) => st.id === s.stageId);
      out.push({
        set: s,
        name: artistDisplayName(s, b2bSeparator),
        stageName: stage?.name ?? null,
        // The card is black in both themes, so a dark stage colour is lifted until its rail shows. No colour gives the neutral one.
        stageColor: stageMark(stage?.color ?? '', 'dark'),
      });
    }
    return out;
  }, [picks, sets, b2bSeparator, stages]);

  const model = useMemo(
    () =>
      buildOngoingNotificationModel({
        sets: ongoingSets,
        days,
        meetingPoints,
        meetingPointSyncedAt: meetingPointsSyncedAt ?? null,
        now,
        timeZone,
        // Android's card cannot tick in the background; iOS has a native timer.
        absoluteTime: Platform.OS === 'android',
      }),
    [ongoingSets, days, meetingPoints, meetingPointsSyncedAt, now, timeZone],
  );

  useEffect(() => {
    // Android-only: drive the ongoing (sticky) notification. iOS uses the Live
    // Activity effect below instead.
    if (Platform.OS !== 'android') return;
    let cancelled = false;

    (async () => {
      try {
        if (!enabled || !currentFestival || !model.active || !model.title || !model.body) {
          if (lastShownRef.current === 'off') return;
          // Reconcile the stable notification ID even after process relaunch:
          // the OS can retain a sticky card while this in-memory ref resets.
          lastShownRef.current = 'off';
          await cancelOngoing();
          return;
        }
        const signature = JSON.stringify([model.title, model.body]);
        if (signature === lastShownRef.current) return;
        await ensureOngoingChannel();
        if (cancelled) return;
        // Recorded before the call, so turning off while it runs still cancels the card.
        lastShownRef.current = signature;
        await presentOngoing(model.title, model.body);
      } catch (e) {
        // The next tick tries again.
        lastShownRef.current = undefined;
        // A failure here means the status card is missing/stale — worth knowing,
        // but must never crash the screen.
        Sentry.captureException(e);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [enabled, currentFestival, model]);

  // iOS: drive the Live Activity from the SAME model through expo-widgets.
  // Plumb endsAt so SwiftUI renders a native countdown while JS is suspended.
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    if (enabled && currentFestival && model.active && model.title && model.body) {
      // Derive endsAt from the focus set's time bounds so the native widget can
      // render a live countdown. When the focus set is unavailable, omit it
      // (the widget falls back to the text body).
      let endsAt: string | null = null;
      if (model.focusSet) {
        const focusSetData = sets.find((s) => s.id === model.focusSet!.id);
        if (focusSetData && days) {
          const bounds = getSetTimeBounds(focusSetData, days, timeZone);
          if (bounds) {
            const targetMs = model.focusSet.kind === 'now' ? bounds.endMs : bounds.startMs;
            endsAt = new Date(targetMs).toISOString();
          }
        }
      }
      const signature = JSON.stringify([model.title, model.body, model.stageColor, endsAt]);
      if (signature === lastShownRef.current) return;
      lastShownRef.current = signature;
      startOrUpdateLiveActivity({ ...model, endsAt });
      // Home-screen widget: push the same model snapshot so the WidgetKit
      // timeline reflects the current set without waiting for a background
      // refresh. Widget failures remain isolated from the main app.
      updateWidgetSnapshot({ ...model, endsAt });
    } else {
      const off = signedOut ? 'off, signed out' : 'off';
      if (lastShownRef.current === off) return;
      lastShownRef.current = off;
      endLiveActivity();
      // Covers festival end, logout, and account switch: model.active/currentFestival
      // goes falsy while this effect is still mounted, so the stale "Now: X" snapshot
      // must be cleared here too, not just on unmount.
      clearWidgetSnapshot(signedOut);
    }
  }, [enabled, currentFestival, model, sets, days, timeZone, signedOut]);

  // Final cleanup: when the app root unmounts, tear
  // down the sticky notification / Live Activity so it can't linger with stale data.
  useEffect(() => {
    return () => {
      void cancelOngoing();
      if (Platform.OS === 'ios') {
        endLiveActivity();
        clearWidgetSnapshot();
      }
    };
  }, []);
}
