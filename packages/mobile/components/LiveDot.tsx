import { View, Text } from 'react-native';
import { makeStyles, typeStyle } from '../hooks/useTokens';

interface LiveDotProps {
  /** Optional label rendered next to the dot. Defaults to "NOW". */
  label?: string;
  /**
   * Whether something is actually live right now. When `false` the indicator
   * renders nothing, so it never says "NOW" before a festival has started.
   */
  live?: boolean;
}

/** The NOW indicator: a green dot that stands still, and the word. */
export default function LiveDot({ label = 'NOW', live = true }: LiveDotProps) {
  const s = useStyles();
  if (!live) return null;

  return (
    <View style={s.row} accessible accessibilityRole="text" accessibilityLabel={`${label}, live`}>
      <View style={s.dot} />
      <Text style={s.label}>{label}</Text>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.live.fill,
  },
  label: {
    ...typeStyle('label', 600, { brandFace: true }),
    flexShrink: 1,
    color: t.colors.text.primary,
  },
}));
