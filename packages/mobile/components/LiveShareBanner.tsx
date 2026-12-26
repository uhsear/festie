// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * LiveShareBanner — the "sharing / paused" card with the countdown, the locked-screen rule and Pause/Stop.
 * The caller decides which crew it shows for. It does not announce itself: both tabs can be mounted
 * together, so CrewLiveLocation alone speaks the start, pause and resume.
 */

import { View, Text } from 'react-native';
import { useFestivalDataStore, useLiveLocationStore } from '@festie/shared/stores';
import { LIVE_SHARE_COPY } from '@festie/shared/constants';
import { formatCountdown, fmtZonedClock, resolveFestivalTimeZone } from '@festie/shared/utils';
import { makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import { useNow } from '../hooks/useNow';
import Button from './Button';

export default function LiveShareBanner() {
  const styles = useStyles();
  const haptics = useHaptics();
  const shareIntent = useLiveLocationStore((s) => s.shareIntent);
  const setSharePaused = useLiveLocationStore((s) => s.setSharePaused);
  const endShare = useLiveLocationStore((s) => s.endShare);
  const currentFestival = useFestivalDataStore((s) => s.currentFestival);
  const now = useNow(30_000);

  if (!shareIntent) return null;
  const paused = shareIntent.paused;
  const expiresMs = Date.parse(shareIntent.expiresAt);
  const sub = Number.isFinite(expiresMs)
    ? (paused ? LIVE_SHARE_COPY.pausedSub : LIVE_SHARE_COPY.sharingSub)(
        formatCountdown(expiresMs - now),
        fmtZonedClock(expiresMs, resolveFestivalTimeZone(currentFestival)),
      )
    : null;

  const togglePause = () => {
    setSharePaused(!paused);
    haptics.tap();
  };
  const stop = () => {
    endShare('user');
    haptics.tap();
  };

  return (
    <View style={styles.banner}>
      <View style={[styles.bannerDot, paused && styles.bannerDotPaused]} />
      <View style={styles.bannerBody}>
        <Text style={styles.bannerText} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {paused ? LIVE_SHARE_COPY.pausedTitle : LIVE_SHARE_COPY.sharingTitle}
        </Text>
        {sub ? <Text style={styles.bannerSub} maxFontSizeMultiplier={MAX_FONT_SCALE}>{sub}</Text> : null}
        <Text style={styles.bannerSub} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {shareIntent.background ? LIVE_SHARE_COPY.lockedOnSub : LIVE_SHARE_COPY.lockedOffSub}
        </Text>
      </View>
      <Button
        label={paused ? LIVE_SHARE_COPY.resume : LIVE_SHARE_COPY.pause}
        variant="utility"
        size="sm"
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        onPress={togglePause}
        accessibilityLabel={paused ? LIVE_SHARE_COPY.resumeA11y : LIVE_SHARE_COPY.pauseA11y}
      />
      <Button
        label={LIVE_SHARE_COPY.stop}
        variant="utility"
        size="sm"
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        onPress={stop}
        accessibilityLabel={LIVE_SHARE_COPY.stopA11y}
      />
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  banner: {
    flexDirection: 'row',
    // The buttons drop under the text when the text column would get narrower than its basis.
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.edge,
    backgroundColor: t.colors.bg.card,
  },
  // Live is green and stands still.
  bannerDot: {
    width: 10,
    height: 10,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.accent.green,
  },
  bannerDotPaused: {
    backgroundColor: 'transparent',
    borderWidth: 2,
    borderColor: t.colors.text.muted,
  },
  bannerBody: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 160,
    gap: 2,
  },
  bannerText: {
    ...typeStyle('label', 600),
    color: t.colors.text.primary,
  },
  bannerSub: {
    ...typeStyle('label', 400, { tabular: true }),
    color: t.colors.text.secondary,
  },
}));
