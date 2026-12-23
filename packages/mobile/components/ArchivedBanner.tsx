import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePathname } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ARCHIVE_COPY } from '@festie/shared/constants';
import { useFestivalReadOnly } from '@festie/shared/hooks';
import AppPressable from './AppPressable';
import { useFestivalPickerOpen } from '../contexts/TopBannerContext';
import { makeStyles, typeStyle, useTokens, iconSize, MAX_FONT_SCALE } from '../hooks/useTokens';

interface ArchivedBannerProps {
  /** Pad for the status bar. False when a bar above already does. */
  padTop: boolean;
  /** Reports whether the banner is showing, so the chrome applies the top inset once. */
  onActiveChange?: (active: boolean) => void;
}

/**
 * Shown while the festival on screen is archived: kept for good, read-only. The title alone shows; a tap opens the detail.
 * The More tab with its pages and the festival picker are not about that festival, so it hides there.
 */
export default function ArchivedBanner({ padTop, onActiveChange }: ArchivedBannerProps) {
  const t = useTokens();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const readOnly = useFestivalReadOnly();
  const path = usePathname();
  const onMore = path === '/account' || path === '/privacy' || path.startsWith('/settings/');
  const pickerOpen = useFestivalPickerOpen();
  const visible = readOnly && !onMore && !pickerOpen;
  const [open, setOpen] = useState(false);

  useEffect(() => {
    onActiveChange?.(visible);
    return () => onActiveChange?.(false);
  }, [visible, onActiveChange]);

  const label = ARCHIVE_COPY.banner;

  // Android announces through accessibilityLiveRegion; iOS has no live regions, so announce the switch by hand.
  // Tied to readOnly, not visible, so closing the picker does not speak it again.
  useEffect(() => {
    if (readOnly && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(label);
  }, [readOnly, label]);

  if (!visible) return null;

  return (
    <View testID="archived-banner" style={[s.banner, { paddingTop: padTop ? insets.top : 0 }]}>
      <AppPressable
        // The 44pt target reaches up into the status-bar inset, so the bar looks thinner than it taps. hitSlop cannot do
        // this: the banner stack is a ScrollView, which clips touches.
        style={[s.toggle, padTop && { marginTop: -Math.min(insets.top, t.spacing[3]) }]}
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded: open }}
      >
        <Text style={s.title} accessibilityLiveRegion="polite" maxFontSizeMultiplier={MAX_FONT_SCALE}>{ARCHIVE_COPY.banner}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={iconSize.sm} color={t.colors.text.secondary} />
      </AppPressable>
      {open ? <Text style={s.detail} maxFontSizeMultiplier={MAX_FONT_SCALE}>{ARCHIVE_COPY.bannerDetail}</Text> : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  banner: {
    paddingHorizontal: t.spacing[4],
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
    ...typeStyle('caption', 600),
    color: t.colors.text.primary,
  },
  detail: {
    ...typeStyle('label'),
    color: t.colors.text.secondary,
    paddingBottom: t.spacing[2],
  },
}));
