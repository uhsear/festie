import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { ARCHIVE_COPY } from '@festie/shared/constants';
import { useFestivalReadOnly } from '@festie/shared/hooks';
import AppPressable from './AppPressable';
import { makeStyles, typeStyle, useTokens, iconSize, MAX_FONT_SCALE } from '../hooks/useTokens';

interface ArchivedBannerProps {
  /** Pad for the status bar. False when a bar above already does. */
  padTop: boolean;
  /** Reports whether the banner is showing, so the chrome applies the top inset once. */
  onActiveChange?: (active: boolean) => void;
}

/** Shown while the festival on screen is archived: kept for good, read-only. The title alone shows; a tap opens the detail. */
export default function ArchivedBanner({ padTop, onActiveChange }: ArchivedBannerProps) {
  const t = useTokens();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const readOnly = useFestivalReadOnly();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    onActiveChange?.(readOnly);
    return () => onActiveChange?.(false);
  }, [readOnly, onActiveChange]);

  const label = ARCHIVE_COPY.banner;

  // Android announces through accessibilityLiveRegion; iOS has no live regions, so announce the switch by hand.
  useEffect(() => {
    if (readOnly && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(label);
  }, [readOnly, label]);

  if (!readOnly) return null;

  return (
    <View
      testID="archived-banner"
      style={[s.banner, { paddingTop: (padTop ? insets.top : 0) + t.spacing[2] }]}
    >
      <AppPressable
        style={s.toggle}
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded: open }}
      >
        <Ionicons name="archive-outline" size={iconSize.md} color={t.colors.text.secondary} />
        <Text style={s.title} accessibilityLiveRegion="polite" maxFontSizeMultiplier={MAX_FONT_SCALE}>{ARCHIVE_COPY.banner}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={iconSize.md} color={t.colors.text.secondary} />
      </AppPressable>
      {open ? <Text style={s.detail} maxFontSizeMultiplier={MAX_FONT_SCALE}>{ARCHIVE_COPY.bannerDetail}</Text> : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  banner: {
    paddingHorizontal: t.spacing[4],
    paddingBottom: t.spacing[2],
    backgroundColor: t.colors.bg.secondary,
    borderBottomWidth: 1,
    borderColor: t.colors.border.default,
  },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    minHeight: 44,
  },
  title: {
    flex: 1,
    ...typeStyle('label', 600),
    color: t.colors.text.primary,
  },
  detail: {
    ...typeStyle('label'),
    color: t.colors.text.secondary,
    paddingBottom: t.spacing[2],
  },
}));
