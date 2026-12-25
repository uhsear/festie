import { useRef, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewProps,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { makeStyles, useLargeText, useTokens } from '../hooks/useTokens';

/**
 * Scroll-hint state for a horizontal ScrollView: `more` is true while content
 * lies past the right edge, `less` while it lies past the left edge. Spread
 * `scrollProps` onto the ScrollView and render <EndFade visible={more} /> (and
 * <EndFade side="left" visible={less} />) inside a relative wrapper around it.
 * `vertical` measures a page instead: `more` is then true while content lies below.
 */
export function useScrollMore(vertical = false) {
  const m = useRef({ view: 0, content: 0, x: 0 });
  const [more, setMore] = useState(false);
  const [less, setLess] = useState(false);
  const update = (patch: Partial<typeof m.current>) => {
    Object.assign(m.current, patch);
    const { view, content, x } = m.current;
    setMore(view > 0 && content - view - x > 1);
    setLess(view > 0 && x > 1);
  };
  const scrollProps = {
    onLayout: (e: LayoutChangeEvent) => update({ view: e.nativeEvent.layout[vertical ? 'height' : 'width'] }),
    onContentSizeChange: (w: number, h: number) => update({ content: vertical ? h : w }),
    onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => update({ x: e.nativeEvent.contentOffset[vertical ? 'y' : 'x'] }),
    scrollEventThrottle: 32,
  };
  return { more, less, scrollProps };
}

/**
 * Edge fade into the screen background, or into `color` on another surface: tells the user the row scrolls instead of clipping hard.
 * `chevron` adds a decorative arrow in the fade, so the hint does not rely on the fade alone.
 * side="bottom" fades the end of a vertical page: mount it at the top of the row that stands under the page.
 */
export default function EndFade({
  visible,
  bottom = 0,
  side = 'right',
  chevron = false,
  color,
}: {
  visible: boolean;
  color?: string;
  bottom?: number;
  side?: 'left' | 'right' | 'bottom';
  chevron?: boolean;
}) {
  const t = useTokens();
  const styles = useStyles();
  // Large text leaves fewer letters in the row, so the fade covers less of them.
  const largeText = useLargeText();
  if (!visible) return null;
  const right = side === 'right';
  const down = side === 'bottom';
  const id = `${side}Fade`;
  const ground = color ?? t.colors.bg.primary;
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={down ? [styles.bottom, { height: t.spacing[6] }] : [styles.fade, right ? styles.right : styles.left, { width: largeText ? 28 : t.spacing[8], bottom }]}
    >
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={id} x1={side === 'left' ? '1' : '0'} y1="0" x2={right ? '1' : '0'} y2={down ? '1' : '0'}>
            <Stop offset="0" stopColor={ground} stopOpacity={0} />
            <Stop offset="1" stopColor={ground} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
      {chevron ? (
        <Ionicons name={right ? 'chevron-forward' : 'chevron-back'} size={t.iconSize.xs} color={t.colors.text.secondary} />
      ) : null}
    </View>
  );
}

/** A horizontal ScrollView with a fade and chevron on each side that has hidden content. */
export function FadeScrollRow(props: ScrollViewProps) {
  const styles = useStyles();
  const { more, less, scrollProps } = useScrollMore();
  return (
    <View style={styles.wrap}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} {...props} {...scrollProps}>
      </ScrollView>
      <EndFade side="left" visible={less} chevron />
      <EndFade visible={more} chevron />
    </View>
  );
}

const useStyles = makeStyles(() => ({
  wrap: { position: 'relative' },
  fade: { position: 'absolute', top: 0, alignItems: 'center', justifyContent: 'center' },
  right: { right: 0, alignItems: 'flex-end' },
  left: { left: 0, alignItems: 'flex-start' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: '100%' },
}));
