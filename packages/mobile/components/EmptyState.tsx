import { useEffect } from 'react';
import { AccessibilityInfo, Platform, View, Text, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Button from './Button';
import Picture from './Picture';
import { pictureFor, pictureSlotSmall, type IllustrationName } from '@festie/shared/illustrations';
import { makeStyles, typeStyle, useLargeText, useTokens } from '../hooks/useTokens';

export interface EmptyStateProps {
  /** Ionicons name for the centered glyph. Optional when `illustration` is given. */
  icon?: keyof typeof Ionicons.glyphMap;
  /** Headline describing the empty/placeholder condition. */
  title: string;
  /** Optional supporting copy under the title. */
  message?: string;
  /** Optional call-to-action button. */
  action?: { label: string; onPress: () => void };
  /** Optional second action, rendered under the primary one; `ghost` draws it as plain text. */
  secondaryAction?: { label: string; onPress: () => void; variant?: 'secondary' | 'ghost'; icon?: keyof typeof Ionicons.glyphMap };
  /**
   * The state, drawn as its picture instead of the icon. `loadError` and `offline` also announce the title, with or
   * without the picture. `emptyList` draws nothing: the crew sections that pass it share their screen with others.
   */
  illustration?: IllustrationName | 'emptyList';
  /** For a section that shares a screen with others: words and buttons, with no picture. A caller's own icon stays. */
  compact?: boolean;
  /** The small picture on every window, for a screen where a form follows the words. */
  smallPicture?: boolean;
  /**
   * Set when the EmptyState fills a screen that has NO native header / nav bar
   * of its own (so the top safe-area inset — notch / Dynamic Island on iOS — is
   * unaccounted for). Adds top + bottom inset padding so the centered content
   * isn't pushed off-axis under the status bar or home indicator.
   *
   * Default (false) preserves the existing behavior: the component assumes the
   * parent screen already handles insets — e.g. a native Stack header (map.tsx,
   * compass.tsx) or an inset-aware scroll container — and centers within it.
   */
  headerless?: boolean;
  /**
   * 'top' takes only the content's own height at the top of the caller's scroll view, so an open
   * keyboard does not cover it and what the caller draws next follows directly.
   */
  align?: 'center' | 'top';
}

/**
 * Centered empty/placeholder state: a large icon, a title, optional message,
 * and an optional action button. Use when a list or screen has no content.
 */
export default function EmptyState({ icon, title, message, action, secondaryAction, illustration, compact = false, smallPicture = false, headerless = false, align = 'center' }: EmptyStateProps) {
  const styles = useStyles();
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const largeText = useLargeText();
  const picture = illustration && illustration !== 'emptyList' && !compact ? pictureFor(illustration) : null;
  // Web sets role=alert on loadError; mobile announces it so a screen-reader user hears the spinner give way to the error.
  const announces = illustration === 'loadError' || illustration === 'offline';
  useEffect(() => {
    // iOS has no live regions; Android speaks the title through its live region, so announcing there too would read it twice.
    if (announces && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(title);
  }, [announces, title]);
  const insetStyle = headerless ? { paddingTop: insets.top, paddingBottom: insets.bottom } : null;
  const top = align === 'top';
  const Content = largeText ? ScrollView : View;
  // At large text the title, message and button can outgrow a small screen, so the content scrolls there.
  const contentProps = largeText
    ? { contentContainerStyle: [styles.container, top ? styles.top : styles.grow, insetStyle], style: top ? styles.ownHeight : styles.fill }
    : { style: [top ? styles.top : styles.fill, styles.container, insetStyle] };
  return (
    <Content {...contentProps}>
      {/* R21: Icon 48px in secondary text colour (same token as web), or the picture of the state. */}
      {picture ? (
        <Picture name={picture} size={smallPicture ? pictureSlotSmall : undefined} />
      ) : icon ? (
        <Ionicons
          name={icon}
          size={t.iconSize.xl}
          style={styles.icon}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        />
      ) : null}
      {/* R21: Headline contextual not generic (e.g. "No crew yet" not "Empty"). */}
      <Text style={styles.title} accessibilityRole="header" accessibilityLiveRegion={announces ? 'assertive' : undefined}>{title}</Text>
      {/* R21: Subtext explains next step, max-width 280px. */}
      {message ? <Text style={styles.message}>{message}</Text> : null}
      {/* R21: CTA button aqua pill per R3 spec (canonical Button primitive). */}
      {action ? <Button label={action.label} onPress={action.onPress} style={styles.action} /> : null}
      {secondaryAction ? (
        <Button label={secondaryAction.label} onPress={secondaryAction.onPress} variant={secondaryAction.variant ?? 'secondary'} icon={secondaryAction.icon} style={styles.action} />
      ) : null}
    </Content>
  );
}

const useStyles = makeStyles((t) => ({
  // R21: Empty state container with proper spacing and alignment.
  fill: {
    flex: 1,
  },
  grow: {
    flexGrow: 1,
  },
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing[4],
    paddingHorizontal: t.spacing[6],
  },
  top: {
    paddingTop: t.spacing[6],
  },
  // A ScrollView grows and shrinks by default.
  ownHeight: {
    flexGrow: 0,
    flexShrink: 0,
  },
  // R21: Icon in secondary text colour, 48px per spec.
  icon: {
    color: t.colors.text.secondary,
  },
  // R21: Headline, Space Grotesk 20px weight 600 (weight passed INTO typeStyle
  // so the SemiBold cut loads — a stacked fontWeight literal fake-bolds and
  // clips on Android).
  title: {
    ...typeStyle('title', 600),
    color: t.colors.text.primary,
    textAlign: 'center',
  },
  // R21: Subtext explains the next step. alignSelf:'stretch' is load-bearing:
  // inside an alignItems:'center' column RN gives the Text its intrinsic
  // single-line width and clips instead of wrapping (the "…with your" bug) —
  // stretching it to the padded container width restores wrapping.
  message: {
    ...typeStyle('body'),
    color: t.colors.text.secondary,
    textAlign: 'center',
    alignSelf: 'stretch',
  },
  // R21: CTA layout only — fill/ink/radius live in components/Button (F8).
  // alignSelf + minWidth prevent the pill from collapsing narrower than its
  // label (fixes 'Sign' clipping to 'Sign in' defect).
  action: {
    paddingHorizontal: t.spacing[6],
    marginTop: t.spacing[2],
    alignSelf: 'center',
    minWidth: 120,
  },
}));
