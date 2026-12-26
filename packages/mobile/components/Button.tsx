import type { ReactElement, Ref } from 'react';
import {
  ActivityIndicator,
  Text,
  useWindowDimensions,
  View,
  type GestureResponderEvent,
  type PressableProps,
  type StyleProp,
  type TextStyle,
  type ViewInstance,
  type ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { buttonSize, elevation, type ButtonVariant as SharedButtonVariant } from '@festie/shared/tokens';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import PressableScale from './PressableScale';

/**
 * The one button of the mobile app. Kinds and sizes are the table in
 * packages/shared/src/tokens/buttons.ts, the same as on the web.
 *
 * Accent rule (packages/shared/src/tokens/colors.ts): aqua = primary/positive
 * with dark ink (onLightAccent); coral is danger only and a FILLED coral button
 * uses coralStrong behind white text to clear WCAG AA (~5.8:1), mirroring the
 * solved CrewSos pattern.
 *
 * `ghost` and `utility` are old names and draw quiet. `dangerOutline` is the old
 * name of a quiet button with `tone="danger"`.
 */
type ButtonVariant = SharedButtonVariant | 'dangerOutline';

type IoniconName = keyof typeof Ionicons.glyphMap;

export interface ButtonProps extends Omit<PressableProps, 'style' | 'children'> {
  label: string;
  onPress?: (e: GestureResponderEvent) => void;
  variant?: ButtonVariant;
  /** Red words on a quiet button, for an act that asks first. */
  tone?: 'danger';
  /** `sm` is an old name and draws md. `lg` is for the last row of a sheet or form and the main action of a page. */
  size?: 'sm' | 'md' | 'lg';
  /** A button that turns something on and off. When on: chosen tint and a check in place of the icon. */
  on?: boolean;
  /** A quiet button over a map or a picture: solid ground, line and shadow. */
  floating?: boolean;
  fullWidth?: boolean;
  loading?: boolean;
  /** Leading sign before the label: an Ionicons name, or a function that draws one. */
  icon?: IoniconName | ((size: number, color: string) => ReactElement);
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
  /** To move the focus of a screen reader here. */
  ref?: Ref<ViewInstance>;
}

/** Large words are 16 px already, so they stop growing at 130 %. */
const LARGE_WORDS_CAP = 1.3;

export default function Button({
  label,
  onPress,
  variant: kind = 'primary',
  tone,
  size: asked = 'md',
  on,
  floating = false,
  fullWidth = false,
  loading = false,
  disabled = false,
  icon: ownIcon,
  loadingLabel,
  numberOfLines,
  maxFontSizeMultiplier,
  style,
  accessibilityLabel,
  ...rest
}: ButtonProps) {
  const t = useTokens();
  const styles = useStyles();
  const { width } = useWindowDimensions();

  const variant = tone === 'danger' ? 'dangerOutline' : kind;
  // Here `sm` is md on a phone under 360 px: the same height with 12 px sides.
  const size = asked === 'lg' ? 'lg' : width < 360 ? 'sm' : 'md';
  const icon = on ? 'checkmark' : ownIcon;
  const isDisabled = !!disabled;
  const chosen = on && !isDisabled;
  const filled = !on && (variant === 'primary' || variant === 'danger');
  const signColor = chosen ? t.colors.text.chosen : isDisabled ? t.colors.text.disabled : ICON_COLOR[variant](t);
  const signSize = buttonSize[size === 'lg' ? 'lg' : 'md'].icon;

  return (
    <PressableScale
      style={[
        styles.base,
        size === 'sm' && styles.sizeSm,
        size === 'lg' && styles.sizeLg,
        icon && !loading && (size === 'sm' ? styles.iconPadSm : styles.iconPad),
        icon && !loading && size === 'lg' && styles.iconPadLg,
        VARIANT_CONTAINER[variant](styles),
        floating && styles.floating,
        chosen && styles.chosen,
        isDisabled && styles.disabled,
        fullWidth && styles.fullWidth,
        style,
      ]}
      onPress={onPress}
      aria-selected={on}
      {...rest}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={loading ? (loadingLabel ?? label) : (accessibilityLabel ?? label)}
      accessibilityState={{ ...rest.accessibilityState, disabled, busy: loading }}
    >
      {loading ? <ActivityIndicator size="small" color={signColor} /> : null}
      {!loading && icon ? (
        typeof icon === 'function' ? (
          <View style={styles.icon}>{icon(signSize, signColor)}</View>
        ) : (
          <Ionicons name={icon} size={signSize} color={signColor} style={styles.icon} />
        )
      ) : null}
      <Text
        style={[
          styles.label,
          size === 'lg' ? (filled ? styles.labelLgFilled : styles.labelLg) : filled && styles.labelFilled,
          VARIANT_TEXT[variant](styles),
          chosen && styles.labelChosen,
          isDisabled && styles.labelDisabled,
          loading && styles.loadingLabel,
        ]}
        numberOfLines={numberOfLines}
        maxFontSizeMultiplier={maxFontSizeMultiplier ?? (size === 'lg' ? LARGE_WORDS_CAP : undefined)}
      >
        {/* Trailing NBSP when a leading icon exists: Android under-measures
            a Text following an icon-font sibling and clips the last glyph;
            the sacrificial space absorbs the shortfall. */}
        {(loading ? (loadingLabel ?? label) : label) + (icon && !loading ? '\u00A0' : '')}
      </Text>
    </PressableScale>
  );
}

type Styles = ReturnType<typeof useStyles>;
type Tokens = ReturnType<typeof useTokens>;

const VARIANT_CONTAINER: Record<ButtonVariant, (s: Styles) => ViewStyle> = {
  primary: (s) => s.primary,
  secondary: (s) => s.secondary,
  quiet: (s) => s.quiet,
  danger: (s) => s.danger,
  ghost: (s) => s.quiet,
  utility: (s) => s.quiet,
  dangerOutline: (s) => s.quiet,
};

const VARIANT_TEXT: Record<ButtonVariant, (s: Styles) => TextStyle> = {
  primary: (s) => s.labelPrimary,
  secondary: (s) => s.labelSecondary,
  quiet: (s) => s.labelGhost,
  danger: (s) => s.labelDanger,
  ghost: (s) => s.labelGhost,
  utility: (s) => s.labelGhost,
  dangerOutline: (s) => s.labelDangerOutline,
};

const ICON_COLOR: Record<ButtonVariant, (t: Tokens) => string> = {
  primary: (t) => t.colors.text.onLightAccent,
  secondary: (t) => t.colors.text.primary,
  quiet: (t) => t.colors.text.primary,
  danger: (t) => t.colors.text.onAccent,
  ghost: (t) => t.colors.text.primary,
  utility: (t) => t.colors.text.primary,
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
    minWidth: 44,
    minHeight: buttonSize.md.height,
    paddingVertical: 6,
    paddingHorizontal: buttonSize.md.side,
    borderRadius: t.radii.pill,
  },
  sizeSm: {
    minHeight: 44,
    paddingHorizontal: t.spacing[3],
  },
  sizeLg: {
    minHeight: buttonSize.lg.height,
    paddingVertical: t.spacing[2],
    paddingHorizontal: buttonSize.lg.side,
  },
  // Optical alignment: the icon side gets 2px less padding than the text side.
  iconPad: {
    paddingLeft: t.spacing[4] - 2,
  },
  iconPadSm: {
    paddingLeft: t.spacing[3] - 2,
  },
  iconPadLg: {
    paddingLeft: buttonSize.lg.side,
    paddingRight: buttonSize.lg.side + 2,
  },
  fullWidth: {
    alignSelf: 'stretch',
  },
  // accent rule: aqua primary + dark ink (coral = danger/SOS only; coral-on-white failed AA)
  primary: {
    backgroundColor: t.colors.accent.aqua,
  },
  secondary: {
    borderWidth: 1,
    borderColor: t.colors.aquaAlpha[70],
  },
  quiet: {
    backgroundColor: t.colors.overlay[5],
  },
  // Filled danger: coralStrong clears WCAG AA behind white text (~5.8:1); plain
  // coral only reaches ~3.55:1. Mirrors the solved CrewSos sosButton pattern.
  danger: {
    backgroundColor: t.colors.accent.coralStrong,
  },
  floating: {
    backgroundColor: t.colors.bg.card,
    borderWidth: 1,
    borderColor: t.colors.border.edge,
    ...elevation.low,
  },
  chosen: {
    backgroundColor: t.colors.bg.chosen,
    borderColor: 'transparent',
  },
  // Disabled is a token pair (bg.disabled fill, text.disabled ink), never an opacity,
  // so a dimmed primary does not mint a third teal.
  disabled: {
    backgroundColor: t.colors.bg.disabled,
    borderColor: 'transparent',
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
  // The words of a filled button are 700. The label role is 14 px and the body role is 16 px.
  labelFilled: typeStyle('label', 700, { brandFace: true }),
  labelLg: typeStyle('body', 600),
  labelLgFilled: typeStyle('body', 700),
  loadingLabel: {
    marginLeft: t.spacing[2],
  },
  labelPrimary: {
    color: t.colors.text.onLightAccent,
  },
  // Not aqua, so the solid primary stays the only loud element; not text.secondary,
  // which is dimmer than disabled ink and made the button look switched off.
  labelSecondary: {
    color: t.colors.text.primary,
  },
  labelGhost: {
    color: t.colors.text.primary,
  },
  labelDanger: {
    color: t.colors.text.onAccent,
  },
  labelDangerOutline: {
    color: t.colors.text.danger,
  },
  labelChosen: {
    color: t.colors.text.chosen,
  },
}));
