import { View } from 'react-native';
import { makeStyles } from '../../hooks/useTokens';

interface ProgressLineProps {
  value: number;
  max: number;
  /** What the line counts, for a screen reader: "Sets rated". */
  label: string;
}

/** How far a person is through a list, as a thin line. Write the numbers beside it. */
export default function ProgressLine({ value, max, label }: ProgressLineProps) {
  const s = useStyles();
  const done = Math.min(Math.max(value, 0), max);
  return (
    <View
      style={s.track}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max, now: done, text: `${done} of ${max}` }}
    >
      <View style={[s.done, { width: `${max > 0 ? (done / max) * 100 : 0}%` }]} />
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  track: {
    height: 4,
    borderRadius: t.radii.pill,
    overflow: 'hidden',
    backgroundColor: t.colors.overlay[5],
  },
  done: {
    height: '100%',
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.text.primary,
  },
}));
