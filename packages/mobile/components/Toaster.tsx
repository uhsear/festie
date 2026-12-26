import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { useSegments } from 'expo-router';
import { AccessibilityInfo, Platform, Pressable, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeOut, LinearTransition } from 'react-native-reanimated';
import { FullWindowOverlay } from 'react-native-screens';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useUIStore, type Toast } from '@festie/shared/stores';
import { durationEffects, durationSpatial, elevation, spacing } from '@festie/shared/tokens';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { useListBottomInset } from '../hooks/useListBottomInset';
import { haptic } from '../hooks/useHaptics';
import { Ionicons } from '@expo/vector-icons';
import Notice from './Notice';
import { SOS_CLEARANCE } from './SosControl';

const TOAST_ICON = {
  info: 'information-circle',
  success: 'checkmark-circle',
  warning: 'warning',
  error: 'alert-circle',
} as const;
// Clears the tab bar (Android's is 80 tall). Pushed screens have none, so they get the plain list cushion.
const TAB_BAR_CLEARANCE = Platform.OS === 'android' ? 92 : 72;
// Screens with the SOS button at the bottom right. Tapping it shows "Hold to send SOS", which must not cover it.
const SOS_SCREENS = ['(tabs)/crew', '(tabs)/map', 'festival-mode'];
// A toast stays card-sized on a tablet instead of spanning the screen.
const TOAST_MAX_WIDTH = 480;

// Android: an RN Modal is its own window above the root view, so the root host is hidden while a
// sheet or dialog is open. Each open SheetShell/DialogShell mounts a ModalToastHost; the root host
// then drops its live region so the same toast is not announced twice.
let openModalHosts = 0;
const modalHostListeners = new Set<() => void>();
const subscribeModalHosts = (listener: () => void) => {
  modalHostListeners.add(listener);
  return () => modalHostListeners.delete(listener);
};
const getOpenModalHosts = () => openModalHosts;

function ToastCard({ toast, newest, reduceMotion, passive = false }: { toast: Toast; newest: boolean; reduceMotion: boolean; passive?: boolean }) {
  const t = useTokens();
  const styles = useStyles();
  const dismissToast = useUIStore((s) => s.dismissToast);
  const accent = {
    info: t.colors.accent.aqua,
    success: t.colors.accent.aqua,
    warning: t.colors.accent.amber,
    // Coral for a failed action, amber for pending and offline (owner decision 2026-12-15).
    error: t.colors.accent.coral,
  }[toast.kind];

  // Mount-only: announce and buzz once when the toast appears.
  useEffect(() => {
    if (passive) return;
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(toast.message);
    if (toast.kind === 'error' || toast.kind === 'warning' || toast.kind === 'success') haptic(toast.kind);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only: announce and buzz once when the toast appears
  }, []);

  // The root Toaster owns the timer (a modal host only mirrors it). An undo toast must not outlive its
  // delete timer, so only a plain toast is lengthened, and only for a screen-reader user who needs time
  // to move focus to it (WCAG 2.2.1).
  const hasUndo = !!toast.onUndo;
  // Holding a plain toast pauses its timer, as hover and focus do on web. Undo keeps its fixed timer.
  const timer = useRef<{ id: ReturnType<typeof setTimeout>; startedAt: number; remaining: number } | null>(null);
  const paused = useRef(false);
  useEffect(() => {
    if (passive) return;
    let cancelled = false;
    const start = (ms: number) => {
      if (cancelled) return;
      timer.current = { id: setTimeout(() => dismissToast(toast.id), ms), startedAt: Date.now(), remaining: ms };
    };
    if (hasUndo) {
      start(toast.durationMs);
    } else {
      void (async () => {
        try {
          if (!(await AccessibilityInfo.isScreenReaderEnabled())) return start(toast.durationMs);
          const recommended = (await AccessibilityInfo.getRecommendedTimeoutMillis?.(toast.durationMs)) ?? 0;
          start(Math.max(toast.durationMs * 2, recommended));
        } catch {
          start(toast.durationMs);
        }
      })();
    }
    return () => {
      cancelled = true;
      if (timer.current) clearTimeout(timer.current.id);
      timer.current = null;
      paused.current = false;
    };
  }, [toast.id, toast.durationMs, dismissToast, passive, hasUndo]);

  const holdToast = useCallback(() => {
    const cur = timer.current;
    if (hasUndo || passive || !cur || paused.current) return;
    paused.current = true;
    clearTimeout(cur.id);
    cur.remaining = Math.max(0, cur.remaining - (Date.now() - cur.startedAt));
  }, [hasUndo, passive]);
  const releaseToast = useCallback(() => {
    const cur = timer.current;
    if (!cur || !paused.current) return;
    paused.current = false;
    cur.startedAt = Date.now();
    cur.id = setTimeout(() => dismissToast(toast.id), cur.remaining);
  }, [dismissToast, toast.id]);

  const { onUndo } = toast;
  return (
    <Animated.View
      entering={reduceMotion ? undefined : FadeInDown.duration(durationSpatial.med)}
      exiting={reduceMotion ? undefined : FadeOut.duration(durationEffects.fast)}
      // The other toasts glide to their new place when one arrives or leaves.
      layout={reduceMotion ? undefined : LinearTransition.duration(durationSpatial.fast)}
      style={[styles.card, !newest && styles.waiting]}
      accessibilityRole={toast.kind === 'error' || toast.kind === 'warning' ? 'alert' : undefined}
    >
      <Notice
        sign={(size) => <Ionicons name={TOAST_ICON[toast.kind]} size={size} color={accent} />}
        style={styles.notice}
        action={
          onUndo ? (
            <Pressable
              onPress={() => {
                onUndo();
                dismissToast(toast.id);
              }}
              android_ripple={{ color: t.colors.overlay[4], borderless: true }}
              style={styles.undo}
              accessibilityRole="button"
              accessibilityLabel={`Undo: ${toast.message}`}
            >
              <Text style={styles.undoText}>Undo</Text>
            </Pressable>
          ) : null
        }
        onClose={() => dismissToast(toast.id)}
      >
        <Pressable
          onPress={() => dismissToast(toast.id)}
          onPressIn={holdToast}
          onPressOut={releaseToast}
          android_ripple={{ color: t.colors.overlay[4] }}
          style={styles.messageHit}
          accessibilityRole="button"
          accessibilityLabel={`${toast.message}. Dismiss`}
        >
          <Text style={styles.message}>{toast.message}</Text>
        </Pressable>
      </Notice>
    </Animated.View>
  );
}

function ToastHost({ modal }: { modal: boolean }) {
  const visible = useUIStore((s) => s.toasts);
  const modalHosts = useSyncExternalStore(subscribeModalHosts, getOpenModalHosts);
  const onTabs = useSegments()[0] === '(tabs)';
  const aboveSos = SOS_SCREENS.includes(useSegments().join('/')) ? SOS_CLEARANCE : 0;
  const bottom = useListBottomInset({ base: (onTabs ? TAB_BAR_CLEARANCE : spacing[6]) + aboveSos });
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  const host = (
    <View
      pointerEvents="box-none"
      accessibilityLiveRegion={!modal && modalHosts > 0 ? 'none' : 'polite'}
      // In a modal the bottom holds the sheet's actions, so the toast sits at the top.
      style={[styles.container, modal ? { top: insets.top + t.spacing[2] } : { bottom }]}
    >
      {/* All stay mounted, so an older Undo keeps its timer and comes back when the newest goes. */}
      {visible.map((toast) => (
        <ToastCard key={toast.id} toast={toast} newest={toast === visible.at(-1)} reduceMotion={reduceMotion} passive={modal} />
      ))}
    </View>
  );
  if (modal) return host;
  // iOS native sheets (the formSheet set screen) cover the root view, so an
  // Undo toast fired from a sheet would sit hidden behind it. The overlay window
  // floats above them and passes touches outside the toasts through.
  // Mounted only while a toast shows: an empty overlay window hides the whole app from iOS accessibility.
  return Platform.OS === 'ios' && visible.length > 0 ? <FullWindowOverlay>{host}</FullWindowOverlay> : host;
}

/** App-wide toast host: renders the shared uiStore toast list, which the store already caps. */
export default function Toaster() {
  return <ToastHost modal={false} />;
}

/**
 * Toast host for inside an RN Modal (SheetShell, DialogShell). Android only: iOS covers sheets
 * with FullWindowOverlay. Without it a failure toast fired while a sheet stays open is invisible.
 */
export function ModalToastHost() {
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    openModalHosts += 1;
    modalHostListeners.forEach((l) => l());
    return () => {
      openModalHosts -= 1;
      modalHostListeners.forEach((l) => l());
    };
  }, []);
  return Platform.OS === 'android' ? <ToastHost modal /> : null;
}

const useStyles = makeStyles((t) => ({
  container: {
    position: 'absolute',
    left: t.spacing[3],
    right: t.spacing[3],
    alignItems: 'center',
  },
  card: {
    width: '100%',
    maxWidth: TOAST_MAX_WIDTH,
  },
  // One at a time: the newest stands, the older ones wait behind it without a place.
  waiting: {
    display: 'none',
  },
  notice: {
    borderColor: t.colors.border.input,
    ...elevation.high,
  },
  messageHit: {
    minHeight: 44,
    // Over the padding of the words, so one line keeps the toast at 60.
    marginVertical: -3,
    justifyContent: 'center',
  },
  message: {
    ...typeStyle('label', 600),
    color: t.colors.text.primary,
  },
  undo: {
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: t.spacing[4],
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.overlay[5],
  },
  undoText: {
    ...typeStyle('label', 600),
    color: t.colors.text.primary,
  },
}));
