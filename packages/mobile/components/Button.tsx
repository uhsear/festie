import { ActivityIndicator, Text, type GestureResponderEvent, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { ButtonVariant as SharedButtonVariant } from '@festie/shared/tokens';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { inkOnFill } from '../lib/inkOnFill';
import AppPressable, { type AppPressableProps } from './AppPressable';

/**
 * Canonical button for the mobile app — the single definition of the aqua
 * primary / aqua-outline secondary / coral danger CTA that was previously
 * re-declared ~12 times across the crew components with height/padding/disabled
 * drift (design-hardening F8).
 *
 * Accent rule (packages/shared/src/tokens/colors.ts): aqua = primary/positive
 * with dark ink (onLightAccent); coral is danger only and a FILLED coral button
 * uses coralStrong behind white text to clear WCAG AA (~6.04:1), mirroring the
 * solved CrewSos pattern.
 *
 * Variants:
 *   - primary   — aqua fill + dark ink
 *   - secondary — aqua border + aqua text (borderless fill)
 *   - ghost     — borderless muted text
 *   - danger    — coralStrong fill + white text
 *   - utility   — bordered input-bg tonal button (e.g. "Use my location")
 *   - dangerOutline — coral ring + danger text, for an action that only opens a confirm
 *     dialog; the filled coral button stays for SOS and the confirm inside the dialog
 */
type ButtonVariant = SharedButtonVariant | 'dangerOutline';
type ButtonSize = 'md' | 'sm';

export interface ButtonProps extends Omit<AppPressableProps, 'style'> {
  label: string;
  onPress?: (e: GestureResponderEvent) => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  /** Leading Ionicons glyph rendered before the label. */
  icon?: keyof typeof Ionicons.glyphMap;
  /** Loading copy substituted for the label while `loading` is true. */
  loadingLabel?: string;
  /**
   * Max label lines. Default (undefined) lets the label lay out naturally —
   * short labels stay one line; long ones wrap instead of tail-clipping. A hard
   * `numberOfLines={1}` triggers Android/Fabric's centered single-line
   * under-measurement, which false-clips the last glyph even with room to spare
   * ("Switch fest…"). Pass an explicit value only if a hard line cap is required.
   */
  numberOfLines?: number;
  /** Caps the label's Dynamic Type scaling, e.g. `MAX_FONT_SCALE` to keep a label on one line. */
  maxFontSizeMultiplier?: number;
  style?: StyleProp<ViewStyle>;
}

export default function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  icon,
  loadingLabel,
  numberOfLines,
  maxFontSizeMultiplier,
  style,
  accessibilityLabel,
  ...rest
}: ButtonProps) {
  const t = useTokens();
  const styles = useStyles();

  const isDisabled = disabled || loading;
  const iconColor = isDisabled ? t.colors.text.disabled : ICON_COLOR[variant](t);
  const primaryInkColor = primaryInk(t);

  return (
    <AppPressable
      style={[
        styles.base,
        size === 'sm' && styles.sizeSm,
        icon && !loading && (size === 'sm' ? styles.iconPadSm : styles.iconPad),
        VARIANT_CONTAINER[variant](styles),
        isDisabled && variant !== 'ghost' && (variant === 'dangerOutline' ? styles.disabledOutline : styles.disabled),
        style,
      ]}
      onPress={onPress}
      disabled={isDisabled}
      activeOpacity={0.8}
      {...rest}
      accessibilityRole="button"
      accessibilityLabel={loading ? (loadingLabel ?? label) : (accessibilityLabel ?? label)}
      accessibilityState={{ ...rest.accessibilityState, disabled, busy: loading }}
    >
      {loading ? <ActivityIndicator size="small" color={iconColor} /> : null}
      {!loading && icon ? <Ionicons name={icon} size={size === 'sm' ? t.iconSize.sm : t.iconSize.action} color={iconColor} style={styles.icon} /> : null}
      <Text
        style={[
          styles.label,
          VARIANT_TEXT[variant](styles),
          variant === 'primary' && { color: primaryInkColor },
          isDisabled && styles.labelDisabled,
          loading && styles.loadingLabel,
        ]}
        numberOfLines={numberOfLines}
        maxFontSizeMultiplier={maxFontSizeMultiplier}
      >
        {/* Trailing NBSP when a leading icon exists: Android under-measures
            a Text following an icon-font sibling and clips the last glyph;
            the sacrificial space absorbs the shortfall. */}
        {(loading ? (loadingLabel ?? label) : label) + (icon && !loading ? ' ' : '')}
      </Text>
    </AppPressable>
  );
}

type Styles = ReturnType<typeof useStyles>;
type Tokens = ReturnType<typeof useTokens>;

const VARIANT_CONTAINER: Record<ButtonVariant, (s: Styles) => Styles[keyof Styles]> = {
  primary: (s) => s.primary,
  secondary: (s) => s.secondary,
  ghost: (s) => s.ghost,
  danger: (s) => s.danger,
  utility: (s) => s.utility,
  dangerOutline: (s) => s.dangerOutline,
};

const VARIANT_TEXT: Record<ButtonVariant, (s: Styles) => Styles[keyof Styles]> = {
  primary: (s) => s.labelPrimary,
  secondary: (s) => s.labelSecondary,
  ghost: (s) => s.labelGhost,
  danger: (s) => s.labelDanger,
  utility: (s) => s.labelUtility,
  dangerOutline: (s) => s.labelDangerOutline,
};

// Aqua is a light fill on Stage and a dark one on Daylight; pick the ink that clears AA on it.
const primaryInk = (t: Tokens) => inkOnFill(t.colors.accent.aqua, t.colors.text.onAccent, t.colors.text.onLightAccent);

const ICON_COLOR: Record<ButtonVariant, (t: Tokens) => string> = {
  primary: (t) => primaryInk(t),
  secondary: (t) => t.colors.text.secondary,
  ghost: (t) => t.colors.text.secondary,
  danger: (t) => t.colors.text.onAccent,
  utility: (t) => t.colors.accent.aqua,
  dangerOutline: (t) => t.colors.text.danger,
};

const useStyles = makeStyles((t) => ({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    // No `gap` here: Android under-measures a centered Text sibling in a
    // gap-spaced row and clips the last glyph ("Uploa"); the icon carries a
    // marginRight instead.
    minHeight: 48, // WCAG 2.5.5 / Apple HIG touch target
    paddingVertical: t.spacing[3],
    paddingHorizontal: t.spacing[4],
    // Pill per the current design language — the recent design pass moved CTAs
    // to pill (login, EmptyState R21, festival-mode); this is the single source.
    borderRadius: t.radii.pill,
  },
  sizeSm: {
    minHeight: 44,
    paddingVertical: t.spacing[2],
    paddingHorizontal: t.spacing[3],
  },
  // Optical alignment: the icon side gets 2px less padding than the text side.
  iconPad: {
    paddingLeft: t.spacing[4] - 2,
  },
  iconPadSm: {
    paddingLeft: t.spacing[3] - 2,
  },
  // accent rule: aqua primary + dark ink (coral = danger/SOS only; coral-on-white failed AA)
  primary: {
    backgroundColor: t.colors.accent.aqua,
  },
  // R3 outline-secondary: 1px aqua/70 border + secondary text. The single solid
  // aqua per screen lives on `primary`; demoted CTAs use this. (No hover on
  // native, so the resting aqua/70 + secondary-text state is authoritative.)
  secondary: {
    borderWidth: 1,
    borderColor: t.colors.aquaAlpha[70],
  },
  ghost: {},
  // Filled danger: coralStrong clears WCAG AA behind white text (~6.04:1); plain
  // coral only reaches ~3.55:1. Mirrors the solved CrewSos sosButton pattern.
  danger: {
    backgroundColor: t.colors.accent.coralStrong,
  },
  dangerOutline: {
    borderWidth: 1,
    borderColor: t.colors.ring.coral,
  },
  utility: {
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.input,
  },
  // Disabled is a token pair (bg.disabled fill, text.disabled ink), never an opacity,
  // so a dimmed primary does not mint a third teal.
  disabled: {
    backgroundColor: t.colors.bg.disabled,
    borderColor: t.colors.border.default,
  },
  disabledOutline: {
    borderColor: t.colors.border.default,
  },
  labelDisabled: {
    color: t.colors.text.disabled,
  },
  // Leading-glyph spacing (replaces the row gap — see `base`).
  icon: {
    marginRight: t.spacing[2],
  },
  label: {
    ...typeStyle('label', 600, { brandFace: true }),
    textAlign: 'center',
  },
  loadingLabel: {
    marginLeft: t.spacing[2],
  },
  labelPrimary: {
    color: t.colors.text.onLightAccent,
  },
  // R3: secondary text on the outline-secondary (was aqua) so the lone solid-aqua
  // primary is the only loud element on screen.
  labelSecondary: {
    color: t.colors.text.secondary,
  },
  labelGhost: {
    color: t.colors.text.secondary,
  },
  labelDanger: {
    color: t.colors.text.onAccent,
  },
  labelDangerOutline: {
    color: t.colors.text.danger,
  },
  labelUtility: {
    color: t.colors.text.primary,
  },
}));
