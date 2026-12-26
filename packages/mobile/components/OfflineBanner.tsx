import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, Alert, AccessibilityInfo, AppState, Platform, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Sentry from '@sentry/react-native';
import { useAuthStore, useFestivalDataStore, useUIStore } from '@festie/shared/stores';
import type { FailedSyncItem } from '@festie/shared/stores';
import * as offlineQueue from '@festie/shared/services/offlineQueue';
import { RETRY_ALL_LABEL, RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import { useSocketDownCue, SOCKET_DOWN_COPY } from '@festie/shared/hooks/useSocketDownCue';
import { failedBarText, offlineBarText, timeAgo } from '@festie/shared/utils';
import { OFFLINE_SPOKEN_COPY } from '@festie/shared/utils/writeOutcome';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { useSyncingLong } from '../hooks/useSyncingLong';
import AppPressable from './AppPressable';
import SheetShell from './SheetShell';

// Sheet rows only (not a top bar): room for the failure reason and its next step.
const FAILED_META_LINES = 4;
// The change name wraps to a second line instead of truncating to a few letters at large text sizes.
const FAILED_LABEL_LINES = 2;
// Above this system text scale the Retry and Dismiss buttons stack under the change name, so it stays readable.
const STACK_ACTIONS_FONT_SCALE = 1.3;

const toast = (message: string, kind: 'info' | 'error') => useUIStore.getState().showToast(message, { kind });

/**
 * Retry failed mutations one after another via the shared queue helper, which re-enqueues each,
 * clears it from failedSync, and drains immediately when back online. Tells the user what happened.
 */
async function retryItems(items: FailedSyncItem[]): Promise<void> {
  toast(
    offlineQueue.isOffline()
      ? "Queued. It will send when you're back online."
      : `Retrying ${items.length} change${items.length === 1 ? '' : 's'}`,
    'info',
  );
  try {
    for (const item of items) {
      // Dismissed while an earlier row was re-queuing: the user discarded it, so do not bring it back.
      if (!useUIStore.getState().failedSync.some((f) => f.clientId === item.clientId)) continue;
      await offlineQueue.retryFailed(item);
    }
  } catch (e) {
    Sentry.captureException(e);
    toast("Couldn't queue the retry. It stays in the list. Try again.", 'error');
  }
}

/**
 * Manual drain for the Syncing bar, so a stuck queue on a flaky connection has a retry.
 * Says so when nothing left the queue, so a tap is never silent.
 */
async function syncNow(): Promise<void> {
  const before = useUIStore.getState().pendingSync;
  let result: offlineQueue.DrainResult | null = null;
  try {
    result = await offlineQueue.drainQueue();
  } catch (e) {
    Sentry.captureException(e);
  }
  if (result?.busy || useUIStore.getState().pendingSync >= before) {
    toast(offlineQueue.syncNowCopy(result), 'info');
  }
}

/** Dismiss a failed mutation from the sheet, storage and its optimistic row, so it stays gone after a restart. */
function dismissFailed(clientId: string): void {
  offlineQueue
    .dismissFailed(clientId)
    .then(() => toast('Change discarded', 'info'), (e) => Sentry.captureException(e));
}

/** Discarding an unsynced edit cannot be undone, so every dismiss asks first. */
function confirmDismiss(title: string, message: string, confirmLabel: string, onConfirm: () => void): void {
  Alert.alert(
    title,
    message,
    [
      { text: 'Cancel', style: 'cancel' },
      { text: confirmLabel, style: 'destructive', onPress: onConfirm },
    ],
    { cancelable: true },
  );
}

/**
 * Offline banner — the mobile analog of the web OfflineBanner. Reads the
 * shared uiStore (connectivity and drain are wired in app/_layout.tsx) and
 * surfaces three states (priority order):
 *
 *  1. FAILED  — failedSync.length > 0: a coral bar "{n} couldn't sync" (plus the offline
 *     state and waiting count when offline) that opens a modal listing each item with
 *     Retry / Dismiss.
 *  2. OFFLINE — offlineMode: a slim persistent status row (neutral ground, amber on the
 *     icon only) "Offline, N changes waiting". It carries no action, so it has no dismiss.
 *  3. SYNCING — online with pendingSync > 0: "Syncing {n}…" in the slim neutral row. A drain that
 *     lasts 2 s turns into the filled bar with Sync now.
 *  4. SOCKET DOWN — online with a profile in the open festival, but the live-updates socket has been
 *     down for 5 s: the same slim neutral row, "Live updates paused, reconnecting…". Lowest priority.
 *
 * Mounted once at the app root, in flow above the navigator, so a bar pushes every screen down.
 */
interface OfflineBannerProps {
  /**
   * Reports whether a bar is currently rendered (any of FAILED / OFFLINE /
   * SYNCING). The chrome uses this to tell ScreenHeader the top safe-area inset
   * is already consumed by the banner, so the header doesn't double-apply it.
   */
  onActiveChange?: (active: boolean) => void;
  /**
   * Reports whether the bar has a coloured fill (FAILED, or SYNCING after 2 s), whose ink is the
   * opposite of the theme's. The root flips the status bar icons over it; the neutral rows keep the
   * theme's icons.
   */
  onFilledChange?: (filled: boolean) => void;
}

export default function OfflineBanner({ onActiveChange, onFilledChange }: OfflineBannerProps = {}) {
  const t = useTokens();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const stackActions = fontScale > STACK_ACTIONS_FONT_SCALE;

  const offlineMode = useUIStore((s) => s.offlineMode);
  const pendingSync = useUIStore((s) => s.pendingSync);
  const failedSync = useUIStore((s) => s.failedSync);
  const [sheetOpen, setSheetOpen] = useState(false);
  // clientIds being re-queued, so only those rows read 'Retrying…' (matches the web sheet).
  const [retryingIds, setRetryingIds] = useState<ReadonlySet<string>>(new Set());
  const retrying = retryingIds.size > 0;
  const retryingAll = retrying && failedSync.every((f) => retryingIds.has(f.clientId));
  const [flushing, setFlushing] = useState(false);
  const connected = useUIStore((s) => s.connected);
  const hasUser = useAuthStore((s) => !!s.userToken);
  // The server refuses the socket of a user without a profile in the festival, so there is nothing to reconnect.
  const inFestival = useFestivalDataStore((s) => !!s.currentFestivalId && !!s.currentProfile);
  // The socket is dropped on purpose while backgrounded, so only a foreground drop counts.
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => setForeground(next === 'active'));
    return () => sub.remove();
  }, []);
  const socketDown = useSocketDownCue(hasUser && inFestival && foreground && !offlineMode && !connected);

  const failedCount = failedSync.length;
  // Close the review sheet once the last failure is dismissed or retried away (render-time reset, no effect).
  if (sheetOpen && failedCount === 0) setSheetOpen(false);

  // ── State resolution (FAILED > OFFLINE > SYNCING) ─────────────────
  const showFailed = failedCount > 0;
  const showOffline = offlineMode;
  const showSyncing = !offlineMode && pendingSync > 0;
  const showSocketDown = socketDown && !showFailed && !showOffline && !showSyncing;
  const syncingLong = useSyncingLong(showSyncing);
  const active = showFailed || showOffline || showSyncing || showSocketDown;

  // Report the bar's live presence to the chrome so the stack below it knows whether a bar
  // already paints behind the status bar. The bars sit in flow above the navigator; the root
  // zeroes the navigator's top inset while one shows. A layout effect, so both change in the same frame.
  // Reset to false on unmount so a stale "active" can't strand the inset.
  useLayoutEffect(() => {
    onActiveChange?.(active);
    return () => onActiveChange?.(false);
  }, [active, onActiveChange]);

  const filled = showFailed || syncingLong;
  useEffect(() => {
    onFilledChange?.(filled);
    return () => onFilledChange?.(false);
  }, [filled, onFilledChange]);

  const confirmDismissAll = () =>
    confirmDismiss(
      'Dismiss all?',
      `These ${failedCount} change${failedCount === 1 ? '' : 's'} will be discarded and will not sync.`,
      'Dismiss all',
      () => void offlineQueue.dismissAllFailed().then(() => toast('Changes discarded', 'info')),
    );

  const confirmDismissOne = (item: FailedSyncItem) =>
    confirmDismiss('Dismiss this change?', 'This change will be discarded and will not sync.', 'Dismiss', () =>
      dismissFailed(item.clientId),
    );

  // One at a time: a second tap while the first is re-queuing would enqueue the same write twice.
  const retry = async (items: FailedSyncItem[]) => {
    if (retrying) return;
    setRetryingIds(new Set(items.map((item) => item.clientId)));
    try {
      await retryItems(items);
    } finally {
      setRetryingIds(new Set());
    }
  };

  // One drain at a time, so a second tap on a flaky link does not queue another.
  const flush = async () => {
    if (flushing) return;
    setFlushing(true);
    try {
      await syncNow();
    } finally {
      setFlushing(false);
    }
  };

  const failedText = failedBarText(failedCount, offlineMode, pendingSync);
  // Count-free words for screen readers, so a drain of N writes is not N announcements. They change only with the state.
  const stateText = showFailed
    ? `${failedCount} change${failedCount === 1 ? '' : 's'} couldn't sync`
    : showOffline
      ? OFFLINE_SPOKEN_COPY
      : showSyncing
        ? 'Syncing changes…'
        : SOCKET_DOWN_COPY;
  const barText = showFailed
    ? failedText
    : showOffline
      ? offlineBarText(pendingSync)
      : showSyncing
        ? `Syncing ${pendingSync} change${pendingSync === 1 ? '' : 's'}…`
        : SOCKET_DOWN_COPY;
  // accessibilityLiveRegion is Android-only; VoiceOver is told when the bar appears or its words change.
  useEffect(() => {
    if (active && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(stateText);
  }, [active, stateText]);

  // Offline or syncing ended with nothing failed: the bar vanishes silently, so confirm it in words.
  const waiting = showOffline || showSyncing;
  // What the running wait holds, '' while none runs. An organizer's edit is never in the queue, so only a wait
  // that ends by emptying the queue may say "All changes synced".
  const lastWait = useRef<'' | 'queued' | 'empty'>('');
  const queued = pendingSync > 0;
  useEffect(() => {
    const ended = lastWait.current;
    lastWait.current = !waiting ? '' : queued ? 'queued' : 'empty';
    // The toast announces itself on iOS, so no explicit announcement here.
    if (ended && !waiting && !showFailed) {
      toast(ended === 'queued' ? offlineQueue.SYNC_RECOVERED_COPY : offlineQueue.BACK_ONLINE_COPY, 'info');
    }
  }, [waiting, showFailed, queued]);

  const renderBar = () => {
    if (showFailed) {
      return (
        <AppPressable
          // A 44 pt target under the status-bar inset on every screen, whatever header sits below.
          style={[styles.banner, styles.bannerFailed, { paddingTop: insets.top, minHeight: insets.top + 44 }]}
          onPress={() => setSheetOpen(true)}
          accessibilityRole="button"
          accessibilityLiveRegion="polite"
          accessibilityLabel={`${stateText}. Review`}
        >
          <Ionicons name="warning" size={t.iconSize.compact} color={t.colors.bg.primary} />
          <Text style={styles.text}>
            {failedText}.
          </Text>
          {/* Its own element, so large text truncates the count and never the tap cue. */}
          <Text style={styles.reviewCue}>Review</Text>
          <Ionicons name="chevron-forward" size={t.iconSize.compact} color={t.colors.bg.primary} />
        </AppPressable>
      );
    }
    if (showOffline || showSocketDown || (showSyncing && !syncingLong)) {
      return (
        <View
          style={[styles.statusRow, { paddingTop: insets.top }]}
          accessible
          accessibilityLabel={stateText}
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          {showOffline ? (
            <View style={styles.waitDot} />
          ) : (
            <Ionicons name="sync" size={t.iconSize.compact} color={t.colors.accent.amber} />
          )}
          <Text style={styles.statusText}>
            {barText}
          </Text>
        </View>
      );
    }
    if (showSyncing) {
      return (
        <View
          style={[styles.banner, styles.bannerSyncing, { paddingTop: insets.top, minHeight: insets.top + 44 }]}
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          <View style={styles.dot} />
          <Text style={styles.text}>
            Syncing {pendingSync} change{pendingSync === 1 ? '' : 's'}…
          </Text>
          <AppPressable
            onPress={() => void flush()}
            disabled={flushing}
            style={[styles.syncNow, flushing && styles.disabledBtn]}
            accessibilityRole="button"
            accessibilityState={{ disabled: flushing, busy: flushing }}
            accessibilityLabel={flushing ? 'Syncing' : 'Sync now'}
          >
            {/* The fill sits inside the 44 pt target: on the target it would paint the full bar height. */}
            <View style={styles.syncNowFill}>
              <Text style={styles.syncNowText}>{flushing ? 'Syncing…' : 'Sync now'}</Text>
            </View>
          </AppPressable>
        </View>
      );
    }
    return null;
  };

  return (
    <>
      {renderBar()}

      {/* SheetShell owns the scrim, the one named Close (grabber), safe-area padding and the toast host. */}
      <SheetShell visible={sheetOpen} onClose={() => setSheetOpen(false)} backdropLabel="Close" maxHeight="70%">
        <View style={styles.sheetHeader}>
          <Text style={styles.sheetTitle} accessibilityRole="header">
            {failedCount} change{failedCount === 1 ? '' : 's'} couldn&apos;t sync
          </Text>
        </View>

        <ScrollView style={styles.sheetList}>
          {failedSync.map((item) => (
            <View key={item.clientId} style={[styles.failedRow, stackActions && styles.failedRowStacked]}>
              <View style={styles.failedInfo}>
                <Text style={styles.failedLabel} numberOfLines={FAILED_LABEL_LINES}>
                  {item.label}
                </Text>
                <Text style={styles.failedMeta} numberOfLines={FAILED_META_LINES}>
                  <Text style={styles.failedError}>{item.error?.replace(/\.$/, '')}</Text>, {timeAgo(item.at)}
                </Text>
              </View>
              <View style={styles.rowActions}>
                <AppPressable
                  onPress={() => void retry([item])}
                  disabled={retrying}
                  style={[styles.retryBtn, retrying && styles.disabledBtn]}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: retrying, busy: retryingIds.has(item.clientId) }}
                  accessibilityLabel={`${retryingIds.has(item.clientId) ? 'Retrying' : RETRY_LABEL} ${item.label}`}
                >
                  <Text style={styles.retryText}>{retryingIds.has(item.clientId) ? 'Retrying…' : RETRY_LABEL}</Text>
                </AppPressable>
                <AppPressable
                  onPress={() => confirmDismissOne(item)}
                  disabled={retryingIds.has(item.clientId)}
                  style={[styles.dismissBtn, retryingIds.has(item.clientId) && styles.disabledBtn]}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: retryingIds.has(item.clientId) }}
                  accessibilityLabel={`Dismiss ${item.label}`}
                >
                  <Text style={styles.dismissText}>Dismiss</Text>
                </AppPressable>
              </View>
            </View>
          ))}
        </ScrollView>

        <View style={styles.sheetFooter}>
          <AppPressable
            onPress={confirmDismissAll}
            disabled={retrying}
            style={[styles.dismissBtn, retrying && styles.disabledBtn]}
            accessibilityRole="button"
            accessibilityState={{ disabled: retrying }}
            accessibilityLabel="Dismiss all"
          >
            <Text style={styles.dismissText}>Dismiss all</Text>
          </AppPressable>
          <AppPressable
            onPress={() => void retry([...failedSync])}
            disabled={retrying}
            style={[styles.retryBtn, retrying && styles.disabledBtn]}
            accessibilityRole="button"
            accessibilityState={{ disabled: retrying, busy: retryingAll }}
            accessibilityLabel={retryingAll ? 'Retrying all' : RETRY_ALL_LABEL}
          >
            <Text style={styles.retryText}>{retryingAll ? 'Retrying…' : RETRY_ALL_LABEL}</Text>
          </AppPressable>
        </View>
      </SheetShell>
    </>
  );
}

const useStyles = makeStyles((t) => ({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[4],
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[4],
    backgroundColor: t.colors.bg.secondary,
    borderBottomWidth: 1,
    borderBottomColor: t.colors.border.edge,
  },
  // Hollow: the changes wait.
  waitDot: {
    width: 8,
    height: 8,
    borderRadius: t.radii.pill,
    borderWidth: 2,
    borderColor: t.colors.accent.amber,
  },
  statusText: {
    ...typeStyle('label', 400),
    color: t.colors.text.secondary,
    flex: 1,
    // One line makes a row of 36 under the status bar; more lines make it grow.
    paddingVertical: 7,
  },
  bannerFailed: {
    backgroundColor: t.colors.delivery.failed,
  },
  bannerSyncing: {
    backgroundColor: t.colors.accent.aqua,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: t.colors.bg.primary,
  },
  text: {
    ...typeStyle('caption', 600),
    color: t.colors.bg.primary,
    flex: 1,
    paddingVertical: t.spacing[1],
  },
  reviewCue: {
    ...typeStyle('caption', 700),
    color: t.colors.bg.primary,
    flexShrink: 0,
  },
  syncNow: {
    minHeight: 44,
    justifyContent: 'center',
  },
  syncNowFill: {
    paddingHorizontal: t.spacing[2],
    paddingVertical: t.spacing[1],
    borderRadius: t.radii.default,
    backgroundColor: t.colors.shade[4],
  },
  syncNowText: {
    ...typeStyle('caption', 700),
    color: t.colors.bg.primary,
  },
  // ── Failed-items sheet (chrome comes from SheetShell) ───────────────
  sheetHeader: {
    paddingBottom: t.spacing[2],
    borderBottomWidth: 1,
    borderBottomColor: t.colors.border.edge,
  },
  sheetTitle: {
    ...typeStyle('display-sm'),
    color: t.colors.text.primary,
    flex: 1,
  },
  sheetList: {
    flexGrow: 0,
    flexShrink: 1,
  },
  failedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    paddingVertical: t.spacing[3],
    borderBottomWidth: 1,
    borderBottomColor: t.colors.border.edge,
  },
  failedRowStacked: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: t.spacing[2],
  },
  disabledBtn: {
    opacity: 0.5,
  },
  failedInfo: {
    flex: 1,
    gap: t.spacing[1],
  },
  failedLabel: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  failedMeta: {
    ...typeStyle('label', 400),
    color: t.colors.text.secondary,
  },
  failedError: {
    color: t.colors.text.danger,
  },
  retryBtn: {
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[2],
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.overlay[5],
  },
  retryText: {
    ...typeStyle('label', 600),
    color: t.colors.text.primary,
  },
  dismissBtn: {
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[2],
    minHeight: 44,
    justifyContent: 'center',
  },
  dismissText: {
    ...typeStyle('label', 600),
    color: t.colors.text.secondary,
  },
  sheetFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: t.spacing[2],
    paddingTop: t.spacing[3],
    borderTopWidth: 1,
    borderTopColor: t.colors.border.edge,
  },
}));
