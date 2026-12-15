import { View, Text } from 'react-native';
import type { SetStatus } from '@festie/shared/utils';
import { makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';

interface LiveBadgeProps {
  status: SetStatus;
  label: string;
}

/**
 * Compact status pill for a set card, mirroring the web LiveBadge. Renders for
 * live / soon / upcoming and for an ended set (past); other statuses
 * return null since the card already shows the start–end time. The "live" dot
 * is static (no per-card animation) to stay light inside long scrolling lists.
 *
 * R6: 9999px radius, 3px/10px padding, 12px Space Grotesk 500, 0.04em tracking.
 * Color assignments:
 *   live     → live.fill + onLightAccent ink (OD-3: live is green, never coral)
 *   soon     → aqua fill + onLightAccent dark ink (R6 NOW PLAYING, AA)
 *   upcoming → transparent + 1px aqua/40% border + aqua text (R6 UP NEXT)
 *   past     → bg.secondary + muted text (web neutral pill)
 */
export default function LiveBadge({ status, label }: LiveBadgeProps) {
  const styles = useStyles();

  if (status === 'live') {
    return (
      <View style={[styles.pill, styles.livePill]} accessible accessibilityRole="text" accessibilityLabel={label}>
        <View style={styles.liveDot} />
        <Text style={styles.liveText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {label}
        </Text>
      </View>
    );
  }

  if (status === 'soon') {
    return (
      <View style={[styles.pill, styles.soonPill]} accessible accessibilityRole="text" accessibilityLabel={`Starting soon, ${label}`}>
        <View style={styles.soonDot} />
        <Text style={styles.soonText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {label}
        </Text>
      </View>
    );
  }

  if (status === 'upcoming') {
    return (
      <View style={[styles.pill, styles.upcomingPill]} accessible accessibilityRole="text" accessibilityLabel={label}>
        <Text style={styles.upcomingText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {label}
        </Text>
      </View>
    );
  }

  if (status === 'past') {
    return (
      <View style={[styles.pill, styles.pastPill]} accessible accessibilityRole="text" accessibilityLabel={label}>
        <Text style={styles.pastText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {label}
        </Text>
      </View>
    );
  }

  return null;
}

// R6 shared text style: Space Grotesk 500, caption size, 0.04em tracking, uppercase.
// typeStyle('caption', 500) resolves to SpaceGrotesk_500Medium on native.
// letterSpacing is overridden to 0.04em (spec) from the caption default.
const _pillText = typeStyle('caption', 500);
const PILL_TEXT_BASE = {
  ..._pillText,
  textTransform: 'uppercase' as const,
  letterSpacing: (_pillText.fontSize ?? 12) * 0.04,
};

const useStyles = makeStyles((t) => ({
  // R6 base: 9999px radius, 3px vertical / 10px horizontal padding.
  pill: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: t.spacing[1],
    borderRadius: 9999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  // Live: live.fill with onLightAccent ink (the same pairing passes AA in both themes).
  livePill: {
    backgroundColor: t.colors.live.fill,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: t.colors.text.onLightAccent,
  },
  liveText: {
    ...PILL_TEXT_BASE,
    color: t.colors.text.onLightAccent,
  },
  // R6 NOW PLAYING (soon): aqua fill + onLightAccent dark ink. AA.
  soonPill: {
    backgroundColor: t.colors.accent.aqua,
  },
  soonDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: t.colors.text.onLightAccent,
  },
  soonText: {
    ...PILL_TEXT_BASE,
    color: t.colors.text.onLightAccent,
  },
  // R6 UP NEXT (upcoming): transparent + 1px aqua/40% border + aqua text.
  upcomingPill: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: t.colors.aquaAlpha[40],
  },
  upcomingText: {
    ...PILL_TEXT_BASE,
    color: t.colors.accent.aqua,
  },
  // Past: the neutral pill, same tokens as web (bg-secondary, text-muted).
  pastPill: {
    backgroundColor: t.colors.bg.secondary,
  },
  pastText: {
    ...PILL_TEXT_BASE,
    color: t.colors.text.muted,
  },
}));
