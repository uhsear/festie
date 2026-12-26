import type { Ref } from 'react';
import { Pressable, Platform, StyleSheet, View } from 'react-native';
import type { HostInstance, PressableProps, StyleProp, ViewStyle } from 'react-native';
import { useTokens } from '../hooks/useTokens';

/**
 * The press shared by all large touch surfaces (cards, list rows, tab pills).
 *
 * Why this exists: a native press looks different on each platform, and this wrapper gives
 * each platform its convention from one call site:
 *   - Android: `android_ripple` (bounded, or `borderless` for round icon hits)
 *   - iOS / web: a soft tint over the ground. It lies between the ground and the content, so a
 *     filled button keeps its colour and words never fade.
 *
 * RULE: prefer this over raw `TouchableOpacity` in new code. Use {@link PressableScale}
 * instead for small controls that should squish (buttons, chips, pills, priority/rating
 * buttons); use AppPressable for large surfaces (cards, rows) where a tint/ripple
 * reads better than a scale.
 */
export interface AppPressableProps extends Omit<PressableProps, 'style' | 'android_ripple'> {
  /** To move the focus of a screen reader here. */
  ref?: Ref<HostInstance>;
  /** Static style for the surface. */
  style?: StyleProp<ViewStyle>;
  /** Old prop, draws nothing: a press tints the ground and no longer fades the content. */
  activeOpacity?: number;
  /**
   * Borderless ripple for round/icon-only hit targets (the ripple is unbounded
   * and centered). The tint on iOS/web is round. Default false (bounded).
   */
  borderless?: boolean;
  /** Override the colour of the ripple and the tint. Defaults to a subtle overlay. */
  rippleColor?: string;
}

export default function AppPressable({
  style,
  activeOpacity: _activeOpacity,
  borderless = false,
  rippleColor,
  children,
  ...rest
}: AppPressableProps) {
  const t = useTokens();
  const pressColor = rippleColor ?? t.colors.overlay[4];

  if (Platform.OS === 'android') {
    return (
      <Pressable style={style} android_ripple={{ color: pressColor, borderless }} {...rest}>
        {children}
      </Pressable>
    );
  }

  return (
    <Pressable style={style} {...rest}>
      {(state) => (
        <>
          {state.pressed ? <PressTint style={style} color={pressColor} round={borderless} /> : null}
          {typeof children === 'function' ? children(state) : children}
        </>
      )}
    </Pressable>
  );
}

/** Covers the ground of the pressed surface, with the same corners. */
function PressTint({ style, color, round }: { style: StyleProp<ViewStyle>; color: string; round: boolean }) {
  const t = useTokens();
  const { borderRadius, borderTopLeftRadius, borderTopRightRadius, borderBottomLeftRadius, borderBottomRightRadius } =
    StyleSheet.flatten(style) ?? {};
  return (
    <View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        { backgroundColor: color, borderRadius, borderTopLeftRadius, borderTopRightRadius, borderBottomLeftRadius, borderBottomRightRadius },
        round && { borderRadius: t.radii.pill },
      ]}
    />
  );
}
