import type { ReactNode } from 'react';
import { View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useHeaderTopInset } from '../contexts/TopBannerContext';
import DisplayWords from './DisplayWords';
import AppPressable from './AppPressable';
import InboxBell from './InboxBell';

interface ScreenHeaderProps {
  /** Primary heading text. */
  title: string;
  /** Optional secondary line under the title. */
  subtitle?: string;
  /** Optional node rendered on the trailing edge (e.g. a button). */
  right?: ReactNode;
  /** No longer drawn; callers are being cleaned up. */
  icon?: keyof typeof Ionicons.glyphMap;
  /** Leaves out the notification bell; only the festival picker does. */
  hideBell?: boolean;
  /** Makes the title a button (shows a chevron). */
  onTitlePress?: () => void;
  /** Spoken name of the title button; used only with `onTitlePress`. */
  titleAccessibilityLabel?: string;
  /** Max title lines before shrinking; 1 unless a screen opts in to wrapping. */
  titleLines?: number;
  /** Puts `right` and the bell on their own line, so the title gets the full width. */
  actionsBelow?: boolean;
  /** Shows a 44pt back chevron before the title; for pushed screens that hide the native header. */
  onBack?: () => void;
}

/**
 * Standard screen header: a title with optional subtitle, and an optional
 * trailing slot. Not purely presentational: it
 * reads the auth and inbox stores (via InboxBell) to show the notification bell.
 *
 * ## Adoption rule
 * Use ScreenHeader on **tab-root screens** (Schedule, Picks, Crew, Account)
 * and on privacy, which passes `onBack` and hides the native header so the
 * top banners never cover its title or back button. Other pushed
 * non-sheet screens (map, compass, find, plan-share,
 * crew-compare, festival-mode, wrap, crew-plan) use the native Stack
 * header (`Stack.Screen options={{ headerShown: true, title: '...' }}`) so the
 * platform back chevron is always visible — the root Stack in `_layout.tsx`
 * already styles those headers dark to match the app.
 *
 * ## Documented exceptions (do NOT migrate these to ScreenHeader)
 * - **Auth hero screens** (`(auth)/login`, `register`, `forgot-password`,
 *   `reset-password`): full-bleed hero layout with branding; the inset is
 *   consumed inline alongside the auth illustration — no back affordance is
 *   needed because auth screens are never pushed onto a stack.
 * - **`set/[setId]` formSheet**: rendered as a native form sheet
 *   (`presentation: 'formSheet'`) with a real grabber + detents; safe-area
 *   geometry is different from a card push and the sheet is dismissed by
 *   swipe-down, not a back chevron.
 */
export default function ScreenHeader({
  title,
  subtitle,
  right,
  hideBell = false,
  onTitlePress,
  titleAccessibilityLabel,
  titleLines = 1,
  actionsBelow = false,
  onBack,
}: ScreenHeaderProps) {
  const t = useTokens();
  const styles = useStyles();
  const topInset = useHeaderTopInset();
  const wraps = titleLines > 1;
  const titleText = (
    <Text
      style={styles.title}
      numberOfLines={titleLines}
      adjustsFontSizeToFit
      // Floor the shrink at 70% so very long names stay legible instead of
      // collapsing to an unreadable size (pairs with adjustsFontSizeToFit).
      minimumFontScale={0.7}
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      // The title button owns the name when the title is pressable.
      accessibilityRole={onTitlePress ? undefined : 'header'}
    >
      <DisplayWords text={title} fontSize={styles.title.fontSize} />
      {/* A wrapped text box is as wide as the row, so a chevron beside it would float away from the words. */}
      {onTitlePress && wraps ? <>{'\u00A0'}<TitleChevron /></> : null}
    </Text>
  );
  const subtitleText = subtitle ? (
    <Text style={styles.subtitle} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE}>
      {/* Trailing NBSP absorbs Fabric's single-line under-measure that ellipsized "3 members" (see OfflineStatusChip). */}
      {subtitle + '\u00A0'}
    </Text>
  ) : null;
  return (
    <View style={[styles.row, actionsBelow && styles.rowWrapped, { paddingTop: topInset + t.spacing[2] }]}>
      {onBack ? (
        <AppPressable
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={styles.back}
          borderless
        >
          <Ionicons name="chevron-back" size={t.iconSize.lg} color={t.colors.accent.aqua} />
        </AppPressable>
      ) : null}
      <View style={styles.titleBlock}>
        {/* Shrink-to-fit instead of truncating: the brand heading is a wide
            24px Clash Display face, so medium/long festival & crew names
            (e.g. "North Coast Festival 2026") used to clip to "…". Single-line
            + adjustsFontSizeToFit is the reliable RN path (the title column is
            width-bounded by titleBlock flex:1). Multi-line is opt-in via
            titleLines; Android wraps at full size instead of shrinking.
            maxFontSizeMultiplier caps Dynamic Type at 1.4× so the heading
            doesn't overflow the header row at AX sizes; body/notes text in
            the screen body is left uncapped to scale fully (F12). */}
        {onTitlePress ? (
          <AppPressable
            onPress={onTitlePress}
            accessibilityRole="button"
            // A screen reader reads the label in place of the text inside, so the label carries the subtitle too.
            accessibilityLabel={[titleAccessibilityLabel ?? title, subtitle].filter(Boolean).join('. ')}
          >
            <View style={styles.titleRow}>
              <View style={styles.titleButtonText}>{titleText}</View>
              {wraps ? null : <TitleChevron />}
            </View>
            {subtitleText}
          </AppPressable>
        ) : (
          <>
            <View style={styles.titleLine}>{titleText}</View>
            {subtitleText}
          </>
        )}
      </View>
      <View style={[styles.right, actionsBelow && styles.rightBelow]}>
        {right}
        {/* Last, so the bell keeps its place on every tab. */}
        {hideBell ? null : <InboxBell />}
      </View>
    </View>
  );
}

function TitleChevron() {
  const t = useTokens();
  return <Ionicons name="chevron-down" size={t.iconSize.action} color={t.colors.text.secondary} />;
}

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: 'row',
    // The title line, the back chevron and the right slot are each 44pt tall, so from the top they share one
    // line on every screen, whatever stands below the title.
    alignItems: 'flex-start',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[4],
    // Top padding is supplied inline: `useHeaderTopInset() + spacing[2]`, so the header owns the top
    // safe-area inset exactly once, with or without a root banner above it. Only the bottom is
    // declared here so the symmetric value doesn't read as a double-applied top.
    // spacing[2] is enough: the 44pt targets in the row already bring air around the title.
    paddingBottom: t.spacing[2],
  },
  rowWrapped: {
    flexWrap: 'wrap',
  },
  titleBlock: {
    flex: 1,
  },
  title: {
    ...typeStyle('heading'),
    // Drop the baked lineHeight so that when adjustsFontSizeToFit shrinks the
    // glyphs they re-center vertically (a fixed lineHeight clips descenders of
    // the smaller text on Android).
    lineHeight: undefined,
    color: t.colors.text.primary,
  },
  back: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -t.spacing[2],
  },
  titleLine: {
    justifyContent: 'center',
    minHeight: 44,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    gap: t.spacing[1],
  },
  titleButtonText: {
    flexShrink: 1,
  },
  subtitle: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    // The 44pt title line already leaves air under the words.
    marginTop: -t.spacing[1],
  },
  right: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  rightBelow: {
    flexBasis: '100%',
    justifyContent: 'flex-end',
  },
}));
