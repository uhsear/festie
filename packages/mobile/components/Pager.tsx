import { Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import PressableScale from './PressableScale';

/** Two arrows and eight 24 dp dots fill a 320 dp phone with its gutters. More pages than that show "3 of 12". */
const MAX_DOTS = 8;
const LEFT = 'M15 5L8 12L15 19';
const RIGHT = 'M9 5L16 12L9 19';

interface PagerProps {
  /** What one page is, in lower case: "card" gives "Previous card". */
  noun: string;
  count: number;
  index: number;
  onGo: (index: number) => void;
  /** The name of a dot. Say what is on the page. The default is "card 2 of 5". */
  pageLabel?: (index: number) => string;
  style?: StyleProp<ViewStyle>;
}

/** Arrow, one dot for each page, arrow: the twin of the web Pager. It draws nothing for a single page. */
export default function Pager({ noun, count, index, onGo, pageLabel, style }: PagerProps) {
  const t = useTokens();
  const styles = useStyles();
  if (count < 2) return null;
  const arrow = (to: number, label: string, path: string) => {
    const atEnd = to < 0 || to >= count;
    return (
      <PressableScale
        style={styles.arrow}
        disabled={atEnd}
        onPress={() => onGo(to)}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: atEnd }}
      >
        <Svg
          width={t.iconSize.action}
          height={t.iconSize.action}
          viewBox="0 0 24 24"
          fill="none"
          stroke={atEnd ? t.colors.text.disabled : t.colors.text.primary}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <Path d={path} />
        </Svg>
      </PressableScale>
    );
  };
  return (
    <View style={[styles.row, style]}>
      {arrow(index - 1, `Previous ${noun}`, LEFT)}
      {count > MAX_DOTS ? (
        <Text style={styles.count} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {`${index + 1} of ${count}`}
        </Text>
      ) : (
        Array.from({ length: count }, (_, i) => (
          <PressableScale
            key={i}
            style={styles.dotTarget}
            onPress={() => {
              if (i !== index) onGo(i);
            }}
            accessibilityRole="button"
            accessibilityLabel={pageLabel?.(i) ?? `${noun} ${i + 1} of ${count}`}
            accessibilityState={{ selected: i === index }}
          >
            <View style={[styles.dot, { backgroundColor: i === index ? t.colors.accent.aqua : t.colors.text.muted }]} />
          </PressableScale>
        ))
      )}
      {arrow(index + 1, `Next ${noun}`, RIGHT)}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  arrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: t.radii.pill },
  dotTarget: { width: 24, height: 44, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: t.radii.pill },
  count: { ...typeStyle('label', 600, { tabular: true }), minWidth: 80, textAlign: 'center', color: t.colors.text.secondary },
}));
