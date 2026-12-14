import { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, Modal, ScrollView, Alert } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import * as Sentry from '@sentry/react-native';
import { useUIStore } from '@festie/shared/stores';
import type { FailedSyncItem } from '@festie/shared/stores';
import * as offlineQueue from '@festie/shared/services/offlineQueue';
import { timeAgo } from '@festie/shared/utils';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { useHeaderPadsBelowBanner } from '../contexts/TopBannerContext';

// Sheet rows only (not a top bar): two lines so the failure reason is readable.
const FAILED_META_LINES = 2;
// Top bars wrap to two lines so large Dynamic Type keeps "tap to review" and the pending count.
const BAR_LINES = 2;

/**
 * Retry a single failed mutation via the shared queue helper, which re-enqueues
 * it, clears it from failedSync, and drains immediately when back online.
 */
function retryFailed(item: FailedSyncItem): void {
  Promise.resolve(offlineQueue.retryFailed(item)).catch((e) => Sentry.captureException(e));
}

/** Manual drain for the Syncing bar, so a stuck queue on a flaky connection has a retry. */
function syncNow(): void {
  offlineQueue.drainQueue().catch((e) => Sentry.captureException(e));
}

/** Dismiss a failed mutation from the sheet and from storage, so it stays gone after a restart. */
function dismissFailed(clientId: string): void {
  offlineQueue.dismissFailed(clientId).catch((e) => Sentry.captureException(e));
}

/**
 * Offline banner — the mobile analog of the web OfflineBanner. Reads the
 * shared uiStore (connectivity and drain are wired in app/_layout.tsx) and
 * surfaces three states (priority order):
 *
 *  1. FAILED  — failedSync.length > 0: a coral bar "{n} couldn't sync" that
 *     opens a modal listing each item with Retry / Dismiss.
 *  2. OFFLINE — offlineMode: a slim persistent status row (neutral ground, amber on the
 *     icon only) "Offline, N changes waiting". It carries no action, so it has no dismiss.
 *  3. SYNCING — online with pendingSync > 0: "Syncing {n}…".
 *
 * Mounted once at the app root so it overlays every screen.
 */
interface OfflineBannerProps {
  /**
   * Reports whether a bar is currently rendered (any of FAILED / OFFLINE /
   * SYNCING). The chrome uses this to tell ScreenHeader the top safe-area inset
   * is already consumed by the banner, so the header doesn't double-apply it.
   */
  onActiveChange?: (active: boolean) => void;
}

export default function OfflineBanner({ onActiveChange }: OfflineBannerProps = {}) {
  const t = useTokens();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const headerPadsBelow = useHeaderPadsBelowBanner();

  const offlineMode = useUIStore((s) => s.offlineMode);
  const theme = useUIStore((s) => s.theme);
  const pendingSync = useUIStore((s) => s.pendingSync);
  const failedSync = useUIStore((s) => s.failedSync);
  const clearFailedSync = useUIStore((s) => s.clearFailedSync);
  const [sheetOpen, setSheetOpen] = useState(false);

  const failedCount = failedSync.length;
  // Close the review sheet once the last failure is dismissed or retried away (render-time reset, no effect).
  if (sheetOpen && failedCount === 0) setSheetOpen(false);

  // ── State resolution (FAILED > OFFLINE > SYNCING) ─────────────────
  const showFailed = failedCount > 0;
  const showOffline = offlineMode;
  const showSyncing = !offlineMode && pendingSync > 0;
  const active = showFailed || showOffline || showSyncing;

  // Report the bar's live presence to the chrome so the stack below it knows whether a bar
  // already paints behind the status bar. The bars float over the screen; the root reports
  // the overlay's height (TopBannerContext), so a screen header pads below them. Reset to
  // false on unmount so a stale "active" can't strand the inset.
  useEffect(() => {
    onActiveChange?.(active);
    return () => onActiveChange?.(false);
  }, [active, onActiveChange]);

  const confirmDismissAll = () => {
    Alert.alert(
      'Dismiss all?',
      `These ${failedCount} change${failedCount === 1 ? '' : 's'} will be discarded and will not sync.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Dismiss all',
          style: 'destructive',
          onPress: () => {
            clearFailedSync();
            void offlineQueue.clearPersistedFailed();
          },
        },
      ],
      { cancelable: true },
    );
  };

  const renderBar = () => {
    if (showFailed) {
      return (
        <TouchableOpacity
          style={[styles.banner, styles.bannerFailed, { paddingTop: insets.top }, headerPadsBelow && { minHeight: insets.top + 44 }]}
          onPress={() => setSheetOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={`${failedCount} change${failedCount === 1 ? '' : 's'} couldn't sync — review`}
        >
          <Ionicons name="warning" size={t.iconSize.compact} color={t.colors.bg.primary} />
          <Text style={styles.text} numberOfLines={BAR_LINES}>
            {failedCount} change{failedCount === 1 ? '' : 's'} couldn&apos;t sync — tap to review
          </Text>
          <Ionicons name="chevron-forward" size={t.iconSize.compact} color={t.colors.bg.primary} />
        </TouchableOpacity>
      );
    }
    if (showOffline) {
      return (
        <View
          style={[styles.statusRow, { paddingTop: insets.top }]}
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          {/* The root status bar flips its icons for the coloured bars; this row is neutral ground, so
              the later-mounted bar restores the theme's icon colour while the row shows. */}
          <StatusBar style={theme === 'daylight' ? 'dark' : 'light'} />
          <Ionicons name="cloud-offline" size={t.iconSize.compact} color={t.colors.accent.amber} />
          <Text style={styles.statusText} numberOfLines={BAR_LINES}>
            {pendingSync > 0
              ? `Offline, ${pendingSync} change${pendingSync === 1 ? '' : 's'} waiting`
              : 'Offline, showing your saved schedule'}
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
          <Text style={styles.text} numberOfLines={BAR_LINES}>
            Syncing {pendingSync} change{pendingSync === 1 ? '' : 's'}…
          </Text>
          <TouchableOpacity
            onPress={syncNow}
            style={styles.syncNow}
            accessibilityRole="button"
            accessibilityLabel="Sync now"
          >
            <Text style={styles.syncNowText}>Sync now</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return null;
  };

  return (
    <>
      {renderBar()}

      <Modal visible={sheetOpen} transparent animationType="slide" onRequestClose={() => setSheetOpen(false)}>
        <View style={styles.modalBackdrop}>
          <TouchableOpacity
            style={styles.modalDismissArea}
            activeOpacity={1}
            onPress={() => setSheetOpen(false)}
            accessibilityRole="button"
            accessibilityLabel="Close"
          />
          <View
            style={[styles.sheet, { paddingBottom: insets.bottom + t.spacing[3] }]}
            accessibilityViewIsModal
          >
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>
                {failedCount} change{failedCount === 1 ? '' : 's'} couldn&apos;t sync
              </Text>
              <TouchableOpacity
                onPress={() => setSheetOpen(false)}
                accessibilityRole="button"
                accessibilityLabel="Close"
                style={styles.dismiss}
              >
                <Ionicons name="close" size={t.iconSize.md} color={t.colors.text.secondary} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.sheetList}>
              {failedSync.map((item) => (
                <View key={item.clientId} style={styles.failedRow}>
                  <View style={styles.failedInfo}>
                    <Text style={styles.failedLabel} numberOfLines={1}>
                      {item.label}
                    </Text>
                    <Text style={styles.failedMeta} numberOfLines={FAILED_META_LINES}>
                      <Text style={styles.failedError}>{item.error}</Text> · {timeAgo(item.at)}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => retryFailed(item)}
                    style={styles.retryBtn}
                    accessibilityRole="button"
                    accessibilityLabel={`Retry ${item.label}`}
                  >
                    <Text style={styles.retryText}>Retry</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => dismissFailed(item.clientId)}
                    style={styles.dismissBtn}
                    accessibilityRole="button"
                    accessibilityLabel={`Dismiss ${item.label}`}
                  >
                    <Text style={styles.dismissText}>Dismiss</Text>
                  </TouchableOpacity>
                </View>
              ))}
            </ScrollView>

            <View style={styles.sheetFooter}>
              <TouchableOpacity
                onPress={confirmDismissAll}
                style={styles.dismissBtn}
                accessibilityRole="button"
                accessibilityLabel="Dismiss all"
              >
                <Text style={styles.dismissText}>Dismiss all</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => failedSync.forEach(retryFailed)}
                style={styles.retryBtn}
                accessibilityRole="button"
                accessibilityLabel="Retry all"
              >
                <Text style={styles.retryText}>Retry all</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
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
    borderBottomColor: t.colors.border.default,
  },
  statusText: {
    ...typeStyle('caption', 600),
    color: t.colors.text.secondary,
    flex: 1,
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
  },
  syncNow: {
    minHeight: 44,
    paddingHorizontal: t.spacing[2],
    justifyContent: 'center',
  },
  syncNowText: {
    ...typeStyle('caption', 700),
    color: t.colors.bg.primary,
  },
  dismiss: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // ── Failed-items modal ──────────────────────────────────────────
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: t.colors.shade[9], // modal scrim (rgba(0,0,0,0.45))
  },
  modalDismissArea: {
    flex: 1,
  },
  sheet: {
    backgroundColor: t.colors.bg.secondary,
    borderTopLeftRadius: t.radii.lg,
    borderTopRightRadius: t.radii.lg,
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[3],
    maxHeight: '70%',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: t.spacing[2],
    borderBottomWidth: 1,
    borderBottomColor: t.colors.border.default,
  },
  sheetTitle: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
    flex: 1,
  },
  sheetList: {
    marginVertical: t.spacing[2],
  },
  failedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    paddingVertical: t.spacing[3],
    borderBottomWidth: 1,
    borderBottomColor: t.colors.border.light,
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
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  failedError: {
    color: t.colors.text.danger,
  },
  retryBtn: {
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[2],
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: t.radii.default,
    backgroundColor: t.colors.aquaAlpha[15],
  },
  retryText: {
    ...typeStyle('caption', 700),
    color: t.colors.accent.aqua,
  },
  dismissBtn: {
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[2],
    minHeight: 44,
    justifyContent: 'center',
  },
  dismissText: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  sheetFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: t.spacing[2],
    paddingTop: t.spacing[3],
    borderTopWidth: 1,
    borderTopColor: t.colors.border.default,
  },
}));
