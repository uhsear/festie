import { useEffect } from 'react';
import { AccessibilityInfo, Platform, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { ARCHIVE_COPY } from '@festie/shared/constants';
import { useFestivalReadOnly } from '@festie/shared/hooks';
import { makeStyles, typeStyle, useTokens, iconSize, MAX_FONT_SCALE } from '../hooks/useTokens';

interface ArchivedBannerProps {
  /** Pad for the status bar. False when a bar above already does. */
  padTop: boolean;
  /** Reports whether the banner is showing, so the chrome applies the top inset once. */
  onActiveChange?: (active: boolean) => void;
}

/** Shown while the festival on screen is archived: kept for good, read-only. */
export default function ArchivedBanner({ padTop, onActiveChange }: ArchivedBannerProps) {
  const t = useTokens();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const readOnly = useFestivalReadOnly();

  useEffect(() => {
    onActiveChange?.(readOnly);
    return () => onActiveChange?.(false);
  }, [readOnly, onActiveChange]);

  const label = `${ARCHIVE_COPY.banner}. ${ARCHIVE_COPY.bannerDetail}`;

  // Android announces through accessibilityLiveRegion; iOS has no live regions, so announce the switch by hand.
  useEffect(() => {
    if (readOnly && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(label);
  }, [readOnly, label]);

  if (!readOnly) return null;

  return (
    <View
      testID="archived-banner"
      style={[s.banner, { paddingTop: (padTop ? insets.top : 0) + t.spacing[2] }]}
      accessible
      accessibilityRole="text"
      accessibilityLiveRegion="polite"
      accessibilityLabel={label}
    >
      <Ionicons name="archive-outline" size={iconSize.md} color={t.colors.text.secondary} />
      <View style={s.body}>
        <Text style={s.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>{ARCHIVE_COPY.banner}</Text>
        <Text style={s.detail} maxFontSizeMultiplier={MAX_FONT_SCALE}>{ARCHIVE_COPY.bannerDetail}</Text>
      </View>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[4],
    paddingBottom: t.spacing[2],
    minHeight: 48,
    backgroundColor: t.colors.bg.secondary,
    borderBottomWidth: 1,
    borderColor: t.colors.border.default,
  },
  body: {
    flex: 1,
  },
  title: {
    ...typeStyle('label', 600),
    color: t.colors.text.primary,
  },
  detail: {
    ...typeStyle('label'),
    color: t.colors.text.secondary,
  },
}));
