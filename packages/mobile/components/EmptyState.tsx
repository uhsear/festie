import { useEffect, type ReactNode } from 'react';
import { AccessibilityInfo, Platform, View, Text, ScrollView } from 'react-native';
import type { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Button from './Button';
import DisplayWords from './DisplayWords';
import Picture from './Picture';
import { pictureFor, pictureSlotSmall, type IllustrationName } from '@festie/shared/illustrations';
import { makeStyles, typeScaleCap, typeStyle, useLargeText } from '../hooks/useTokens';

export interface EmptyStateProps {
  /** Old prop that draws nothing. A state shows its picture or words only. */
  icon?: keyof typeof Ionicons.glyphMap;
  /** Headline describing the empty/placeholder condition. */
  title: string;
  /** Optional supporting copy under the title. */
  message?: string;
  /** Optional call-to-action button. `loading` draws it as busy. */
  action?: { label: string; onPress: () => void; loading?: boolean };
  /** Optional second action, rendered under the primary one; `ghost` draws it as plain text. */
  secondaryAction?: { label: string; onPress: () => void; variant?: 'secondary' | 'ghost'; icon?: keyof typeof Ionicons.glyphMap };
  /** One small line under the buttons. */
  help?: string;
  /**
   * The state, drawn as its picture. `loadError` has no picture. `loadError` and `offline` also announce the title.
   * `emptyList` draws nothing: the crew sections that pass it share their screen with others.
   */
  illustration?: IllustrationName | 'emptyList';
  /** A drawing of the caller in place of the picture, such as `<FlagPlants />`. */
  art?: ReactNode;
  /** For a section that shares a screen with others: small words and quiet buttons, with no picture. */
  compact?: boolean;
  /** The person's own search or filter found nothing: words and one quiet button, with no picture. */
  filtered?: boolean;
  /** This state is a page of its own outside the tabs, such as a dead link: the title is one step larger. */
  page?: boolean;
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

/** The words under the title reach 200 % (32 pt). Further, they outgrow the title, which stops at 24 pt x 1.4 = 33.6. */
const MESSAGE_CAP = 2;

/**
 * Centered empty/placeholder state: the picture of the state, a title, optional message,
 * and up to two buttons. Use when a list or screen has no content.
 */
export default function EmptyState({
  title,
  message,
  action,
  secondaryAction,
  help,
  illustration,
  art,
  compact = false,
  filtered = false,
  page = false,
  smallPicture = false,
  headerless = false,
  align = 'center',
}: EmptyStateProps) {
  const styles = useStyles();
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
  const quiet = compact || filtered;
  const titleRole = page ? 'display-lg' : 'heading';
  const titleStyle = compact ? styles.compactTitle : page ? styles.pageTitle : styles.title;
  // The compact title has no cap and the size of its message, so the two grow together.
  const wordsCap = compact ? undefined : MESSAGE_CAP;
  const size = quiet ? 'md' : 'lg';
  return (
    <Content {...contentProps}>
      {quiet ? null : art ? (
        <View style={styles.art}>{art}</View>
      ) : picture ? (
        <View style={styles.art}>
          <Picture name={picture} size={smallPicture ? pictureSlotSmall : undefined} />
        </View>
      ) : null}
      {/* R21: Headline contextual not generic (e.g. "No crew yet" not "Empty"). */}
      <Text style={titleStyle} maxFontSizeMultiplier={compact ? undefined : typeScaleCap(titleRole)} accessibilityRole="header" accessibilityLiveRegion={announces ? 'assertive' : undefined}>
        {compact ? title : <DisplayWords text={title} fontSize={titleStyle.fontSize} />}
      </Text>
      {/* R21: Subtext explains next step. */}
      {message ? <Text style={[compact ? styles.small : styles.message, largeText && styles.wide]} maxFontSizeMultiplier={wordsCap}>{message}</Text> : null}
      {action ? <Button label={action.label} onPress={action.onPress} loading={action.loading} variant={quiet ? 'quiet' : 'primary'} size={size} style={compact ? undefined : styles.firstAction} /> : null}
      {secondaryAction ? (
        <Button
          label={secondaryAction.label}
          onPress={secondaryAction.onPress}
          variant={quiet ? 'quiet' : (secondaryAction.variant ?? 'secondary')}
          size={size}
          icon={secondaryAction.icon}
          style={compact ? undefined : action ? styles.action : styles.firstAction}
        />
      ) : null}
      {help ? <Text style={[styles.small, largeText && styles.wide]} maxFontSizeMultiplier={wordsCap}>{help}</Text> : null}
    </Content>
  );
}

const useStyles = makeStyles((t) => {
  // width:'100%' is load-bearing: inside an alignItems:'center' column RN gives the Text its intrinsic
  // single-line width and clips instead of wrapping (the "…with your" bug).
  const words = { width: '100%', textAlign: 'center' } as const;
  // About 32 signs in a line of 16 px. At large text the line takes the whole width.
  const line = { ...words, maxWidth: 320, color: t.colors.text.secondary } as const;
  return {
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
      gap: t.spacing[3],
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
    art: {
      marginBottom: t.spacing[2],
    },
    title: {
      ...typeStyle('heading'),
      ...words,
      color: t.colors.text.primary,
    },
    pageTitle: {
      ...typeStyle('display-lg'),
      ...words,
      color: t.colors.text.primary,
    },
    compactTitle: {
      ...typeStyle('label', 600, { brandFace: true }),
      ...words,
      color: t.colors.text.primary,
    },
    message: {
      ...typeStyle('body'),
      ...line,
    },
    small: {
      ...typeStyle('label', 400, { brandFace: true }),
      ...line,
    },
    wide: {
      maxWidth: '100%',
    },
    // Layout only: look and size live in components/Button. alignSelf and minWidth keep the pill from collapsing
    // narrower than its label ("Sign" for "Sign in").
    action: {
      alignSelf: 'center',
      minWidth: 120,
    },
    firstAction: {
      alignSelf: 'center',
      minWidth: 120,
      marginTop: t.spacing[2],
    },
  };
});
