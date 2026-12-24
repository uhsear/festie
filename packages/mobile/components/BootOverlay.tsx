import { useEffect, useState } from 'react';
import { AccessibilityInfo, StyleSheet, Text } from 'react-native';
import Animated, { FadeOut } from 'react-native-reanimated';
import NetInfo from '@react-native-community/netinfo';
import * as SplashScreen from 'expo-splash-screen';
import { duration as motionDuration } from '@festie/shared/tokens';
import { tokens, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { BOOT_STATUS_DELAY_MS, bootStatusLine } from '../lib/bootStatus';
import LivingFlag from './LivingFlag';

// Must match the expo-splash-screen plugin in app.json: the same art, centred, 200 wide, so the
// native splash hands off to this view without the mark moving.
const SPLASH_MARK_SIZE = 200;
// The canvas of assets/splash-icon.png in mark units. boot-overlay.test.ts compares the two drawings.
const SPLASH_MARK_VIEWBOX = '-182.23 -194.63 885.11 885.11';

// The native splash is one dark ground in every theme (app.json has no Daylight variant), so the
// overlay paints Stage tokens too. The theme change then happens in the fade-out, not as a hard cut.
const t = tokens;
const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: t.colors.bg.primary,
  },
  // Sits under the centred mark so the mark never moves when the line appears.
  status: {
    position: 'absolute',
    top: '50%',
    marginTop: SPLASH_MARK_SIZE / 2 + t.spacing[3],
    paddingHorizontal: t.spacing[4],
    textAlign: 'center',
    color: t.colors.text.secondary,
    ...typeStyle('caption'),
  },
});

/** Covers the app while the root loads: the flag where the native splash drew it, a breeze after 300 ms, then a status line after 1.5 s. */
export default function BootOverlay({ hydrated }: { hydrated: boolean }) {
  const reduceMotion = useReduceMotion();
  const [offline, setOffline] = useState<boolean | null>(null);
  const [laidOut, setLaidOut] = useState(false);

  // Lift the native splash only once this view has painted, so the mark is on screen under it.
  // The root's `!loading` call stays as the backstop.
  useEffect(() => {
    if (laidOut) SplashScreen.hideAsync().catch(() => {});
  }, [laidOut]);

  useEffect(() => {
    let live = true;
    const id = setTimeout(() => {
      NetInfo.fetch()
        .then((s) => live && setOffline(s.isConnected === false))
        .catch(() => live && setOffline(false));
    }, BOOT_STATUS_DELAY_MS);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, []);

  // The root is one accessibility element, so the status line is folded into its label and announced.
  const statusLine = offline === null ? null : bootStatusLine({ offline, hydrated });
  useEffect(() => {
    if (statusLine) AccessibilityInfo.announceForAccessibility(statusLine);
  }, [statusLine]);

  return (
    <Animated.View
      style={styles.root}
      pointerEvents="auto"
      // The app tree is hidden while this shows, so name the screen for a screen reader from the first frame.
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={statusLine ? `Festie, loading. ${statusLine}` : 'Festie, loading'}
      onLayout={() => setLaidOut(true)}
      exiting={reduceMotion ? undefined : FadeOut.duration(motionDuration.med)}
    >
      <LivingFlag
        size={SPLASH_MARK_SIZE}
        color={t.colors.accent.aqua}
        viewBox={SPLASH_MARK_VIEWBOX}
        motion={laidOut ? 'breeze' : 'still'}
      />
      {statusLine && (
        <Text style={styles.status} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {statusLine}
        </Text>
      )}
    </Animated.View>
  );
}
