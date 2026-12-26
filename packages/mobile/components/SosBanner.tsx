import { useEffect, useLayoutEffect, useState } from 'react';
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';
import Animated, {
  FadeInDown,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useAuthStore, useFestivalDataStore } from '@festie/shared/stores';
import { useActiveSos, useLiveLocationCrewSync } from '@festie/shared/hooks';
import { sosHeadline, sosPillText, sosSeenLabel, sosStageName, sosWhen } from '@festie/shared/utils';
import { ACTIVE_SOS_COPY } from '@festie/shared/constants';
import { GUIDE_BUTTON } from '@festie/shared/constants/guideCopy';
import { colors as stageColors, duration, durationEffects, durationSpatial } from '@festie/shared/tokens';
import { makeStyles, typeStyle, useTokens, iconSize, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useNow } from '../hooks/useNow';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { sosBannerHref } from '../lib/dayOfRoutes';
import { GUIDE_PATH } from '../lib/guideRoute';
import { openSos } from '../lib/leaveSheet';
import AppPressable from './AppPressable';

/** Same hold as the web banner: two flashes, then two seconds, before the card shrinks to a pill. */
const FULL_WIDTH_MS = duration.slow * 2 + 2_000;

/** A safety control needs a 44 pt tap target, also as a pill. */
const MIN_TAP_TARGET = 44;

interface SosBannerProps {
  /** Pad for the status bar. False when a bar above (OfflineBanner) already does. */
  padTop: boolean;
  /** Reports whether the card or its pill is showing, so the chrome applies the top inset once. */
  onActiveChange?: (active: boolean) => void;
}

/**
 * App-wide SOS banner, mounted at the root under the OfflineBanner. While any
 * crew member's SOS is active it shows on every screen as a card in filled coral
 * (coralStrong behind white, the AA-safe fill), names who and when, and opens
 * "Guide me" to a lone raiser, else the crew logistics tab, in one tap. It has no
 * dismiss control: it clears when the SOS does. Screen readers hear it once
 * per change in who raised an SOS, not on every minute tick. It slides in at the medium spatial
 * duration and flashes coral twice for each new raiser; Reduce Motion shows it with neither.
 * It sits in flow above the navigator, so its arrival pushes the screen down.
 * After FULL_WIDTH_MS it shrinks to a 44 pt pill with the name and the minutes, in a row of its own.
 */
export default function SosBanner({ padTop, onActiveChange }: SosBannerProps) {
  const t = useTokens();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  useLiveLocationCrewSync();
  const entries = useActiveSos();
  const selfId = useAuthStore((st) => st.user?.id);
  const stages = useFestivalDataStore((st) => st.stages);
  useNow(60_000); // keeps "SOS 4m ago" current
  const reduceMotion = useReduceMotion();
  const flash = useSharedValue(0);

  const active = entries.length > 0;
  const headline = sosHeadline(entries, selfId);

  const newest = entries[0];
  const arrivalKey = newest ? `${newest.userId}|${newest.raisedAt}` : null;
  // The arrival that has already shrunk, so a new raiser is full width again without a reset.
  const [compactFor, setCompactFor] = useState<string | null>(null);
  const compact = arrivalKey !== null && compactFor === arrivalKey;
  useEffect(() => {
    if (!arrivalKey) return;
    const id = setTimeout(() => setCompactFor(arrivalKey), FULL_WIDTH_MS);
    return () => clearTimeout(id);
  }, [arrivalKey]);

  // A layout effect, so the header below takes or gives back the top inset in the same frame.
  useLayoutEffect(() => {
    onActiveChange?.(active);
    return () => onActiveChange?.(false);
  }, [active, onActiveChange]);

  useEffect(() => {
    if (headline) AccessibilityInfo.announceForAccessibility(headline);
  }, [headline]);

  useEffect(() => {
    if (!arrivalKey || reduceMotion) return;
    const half = durationEffects.fast;
    flash.value = withRepeat(withSequence(withTiming(0.6, { duration: half }), withTiming(0, { duration: half })), 2);
    return () => cancelAnimation(flash);
  }, [arrivalKey, reduceMotion, flash]);
  const flashStyle = useAnimatedStyle(() => ({ opacity: flash.value }));

  if (!active) return null;
  if (!newest) return null;
  const topInset = padTop ? insets.top : 0;
  const own = newest.userId === selfId;
  const href = sosBannerHref(entries, selfId);
  const guide = typeof href !== 'string' && href.pathname === GUIDE_PATH ? href : null;
  // An open sheet closes first. An open guide takes the tap itself: `navigate` never puts a second one on it. `at` tells it
  // about each tap, so a guide that went on to another place comes back to the SOS.
  const open = () =>
    guide
      ? openSos({ push: router.navigate, dismissTo: router.dismissTo }, { ...guide, params: { ...guide.params, at: String(Date.now()) } })
      : openSos(router, href);
  const stage = sosStageName(entries, stages, selfId);
  const when = sosWhen(entries) + (own ? `. ${sosSeenLabel(newest)}` : stage ? `, by ${stage}` : '');

  return (
    <Animated.View
      entering={reduceMotion ? undefined : FadeInDown.duration(durationSpatial.med)}
      style={[s.row, { minHeight: topInset + MIN_TAP_TARGET }]}
    >
      {/* Red behind the status bar for as long as the SOS lasts, because the root draws its icons white over an SOS. */}
      {topInset > 0 ? <View style={[s.statusGround, { height: topInset }]} /> : null}
      <AppPressable
        style={[s.fill, compact ? s.pill : s.card]}
        onPress={open}
        accessibilityRole="button"
        accessibilityLabel={`${headline}, ${when}. ${own ? ACTIVE_SOS_COPY.ownHint : guide ? `${GUIDE_BUTTON.guide} to them` : 'Open crew to find them'}`}
        rippleColor={t.colors.shade[9]}
      >
        {compact ? (
          <>
            <Ionicons name="alert-circle-outline" size={iconSize.md} color={t.colors.text.onAccent} />
            <Text style={s.pillText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{sosPillText(entries, selfId)}</Text>
          </>
        ) : (
          <>
            <Text style={s.headline} maxFontSizeMultiplier={MAX_FONT_SCALE}>{headline}</Text>
            <Text style={s.when} maxFontSizeMultiplier={MAX_FONT_SCALE}>{when}</Text>
            <View style={s.cta}>
              <Text style={s.ctaText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{own ? ACTIVE_SOS_COPY.ownAction : guide ? GUIDE_BUTTON.guide : 'Open Crew'}</Text>
            </View>
          </>
        )}
        <Animated.View pointerEvents="none" style={[s.flash, flashStyle]} />
      </AppPressable>
    </Animated.View>
  );
}

const useStyles = makeStyles((t) => ({
  row: {
    backgroundColor: t.colors.bg.primary,
  },
  statusGround: {
    backgroundColor: t.colors.accent.coralStrong,
  },
  fill: {
    marginTop: t.spacing[2],
    marginHorizontal: t.spacing[4],
    marginBottom: t.spacing[2],
    paddingHorizontal: t.spacing[4],
    overflow: 'hidden',
    backgroundColor: t.colors.accent.coralStrong,
  },
  card: {
    paddingTop: 14,
    paddingBottom: t.spacing[4],
    borderRadius: t.radii.lg,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-end',
    gap: t.spacing[2],
    minHeight: MIN_TAP_TARGET,
    borderRadius: t.radii.pill,
  },
  pillText: {
    ...typeStyle('label', 600),
    color: t.colors.text.onAccent,
    flexShrink: 1,
  },
  flash: {
    ...StyleSheet.absoluteFill,
    backgroundColor: t.colors.accent.coral,
  },
  headline: {
    ...typeStyle('display-sm'),
    color: t.colors.text.onAccent,
  },
  when: {
    ...typeStyle('numeral'),
    color: t.colors.text.onAccent,
  },
  cta: {
    minHeight: 52,
    marginTop: 10,
    paddingHorizontal: t.spacing[4],
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.text.onAccent,
  },
  ctaText: {
    ...typeStyle('body', 700),
    // White ground in both themes, so the dark ink of the stage theme in both.
    color: stageColors.text.onLightAccent,
  },
}));
