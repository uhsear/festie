import { useEffect, useLayoutEffect, useState } from 'react';
import { AccessibilityInfo, Platform, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, usePathname } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ARCHIVE_COPY, COPY } from '@festie/shared/constants';
import { useFestivalReadOnly } from '@festie/shared/hooks';
import { useAuthStore } from '@festie/shared/stores';
import AppPressable from './AppPressable';
import { useFestivalPickerOpen } from '../contexts/TopBannerContext';
import { makeStyles, typeStyle, useTokens, iconSize, MAX_FONT_SCALE } from '../hooks/useTokens';
import { leaveSheet } from '../lib/leaveSheet';

interface ArchivedBannerProps {
  /** Pad for the status bar. False when a bar above already does. */
  padTop: boolean;
  /** Reports whether the banner is showing, so the chrome applies the top inset once. */
  onActiveChange?: (active: boolean) => void;
}

/**
 * Shown while the festival on screen is archived: kept for good, read-only. The title alone shows; a tap opens the detail.
 * It stays on every tab, More included, so the page titles do not move on a tab switch. It hides on the Wrap,
 * which says by itself that the festival is over, and while the festival picker is open, which is not about that festival.
 */
export default function ArchivedBanner({ padTop, onActiveChange }: ArchivedBannerProps) {
  const t = useTokens();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const readOnly = useFestivalReadOnly();
  const signedIn = useAuthStore((st) => !!st.user);
  const onWrap = usePathname() === '/wrap';
  const pickerOpen = useFestivalPickerOpen();
  const visible = readOnly && !onWrap && !pickerOpen;
  const [open, setOpen] = useState(false);

  // A layout effect, so the header below takes or gives back the top inset in the same frame.
  useLayoutEffect(() => {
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
      {open && signedIn ? (
        <AppPressable style={s.wrapLink} onPress={() => leaveSheet(() => router.push('/wrap'))} accessibilityRole="button">
          <Text style={s.wrapLinkText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{COPY.wrap.openNeutral}</Text>
        </AppPressable>
      ) : null}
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
  wrapLink: {
    alignSelf: 'flex-start',
    justifyContent: 'center',
    minHeight: 44,
  },
  wrapLinkText: {
    ...typeStyle('label', 600),
    color: t.colors.accent.aqua,
  },
}));
