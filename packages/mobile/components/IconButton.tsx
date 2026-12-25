import type { ReactElement, Ref } from 'react';
import type { PressableProps, StyleProp, ViewInstance, ViewStyle } from 'react-native';
import { elevation, iconButton } from '@festie/shared/tokens';
import { makeStyles, useTokens } from '../hooks/useTokens';
import CountBadge from './CountBadge';
import PressableScale from './PressableScale';

interface IconButtonProps extends Omit<PressableProps, 'style' | 'children' | 'accessibilityLabel'> {
  /** Draws the sign: `(size, color) => <Sign size={size} color={color} />`. */
  sign: (size: number, color: string) => ReactElement;
  /** Spoken name. Put the count in it too: the badge itself is not read. */
  label: string;
  /** A button that turns something on and off. When on: chosen tint and ink. */
  on?: boolean;
  /** Over a map or a picture: larger, with a solid ground, line and shadow. */
  floating?: boolean;
  /** Drawn at the top right corner. */
  count?: string | number | null;
  style?: StyleProp<ViewStyle>;
  /** To move the focus of a screen reader here. */
  ref?: Ref<ViewInstance>;
}

/** Icon-only round button, the twin of the web IconButton. */
export default function IconButton({ sign, label, on, floating = false, count, disabled = false, style, ...rest }: IconButtonProps) {
  const t = useTokens();
  const styles = useStyles();
  const color = disabled
    ? t.colors.text.disabled
    : on
      ? t.colors.text.chosen
      : floating
        ? t.colors.text.primary
        : t.colors.text.secondary;

  return (
    <PressableScale
      style={[styles.base, floating && styles.floating, on && styles.on, disabled && styles.disabled, style]}
      aria-selected={on}
      {...rest}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      {sign(iconButton.icon, color)}
      {count ? (
        <CountBadge style={styles.count} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {count}
        </CountBadge>
      ) : null}
    </PressableScale>
  );
}

const useStyles = makeStyles((t) => ({
  base: {
    width: iconButton.size,
    height: iconButton.size,
    borderRadius: t.radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floating: {
    width: iconButton.floating,
    height: iconButton.floating,
    backgroundColor: t.colors.bg.card,
    borderWidth: 1,
    borderColor: t.colors.border.edge,
    ...elevation.low,
  },
  on: {
    backgroundColor: t.colors.bg.chosen,
  },
  disabled: {
    backgroundColor: t.colors.bg.disabled,
    borderColor: 'transparent',
  },
  // The ring in the ground colour parts the disc from the sign.
  count: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 24,
    minHeight: 24,
    paddingHorizontal: 2,
    borderWidth: 2,
    borderColor: t.colors.bg.primary,
  },
}));
