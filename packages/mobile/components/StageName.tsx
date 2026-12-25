import { Text, View, useWindowDimensions } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { resolveStageColor } from '@festie/shared/utils/stageColor';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';

interface StageRailProps {
  color?: string | null;
  style?: StyleProp<ViewStyle>;
}

/** The colour of a stage as an upright rail. Alone it is the `lead` of a Row, as high as the row. Decorative: name the stage. */
export function StageRail({ color, style }: StageRailProps) {
  const t = useTokens();
  const styles = useStyles();
  return <View style={[styles.rail, { backgroundColor: resolveStageColor(color, t.colors.text.muted) }, style]} />;
}

interface StageNameProps {
  color?: string | null;
  name: string;
  /** sm: 14, md: 16. */
  size?: 'sm' | 'md';
}

/** A stage: its colour as a rail, its name in text ink. */
export default function StageName({ color, name, size = 'sm' }: StageNameProps) {
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  const text = size === 'md' ? styles.md : styles.sm;
  // One em high, on the middle of the first line.
  const em = (text.fontSize ?? 14) * fontScale;
  const line = (text.lineHeight ?? 18) * fontScale;
  return (
    <View style={styles.row}>
      <StageRail color={color} style={{ alignSelf: 'flex-start', height: em, marginTop: (line - em) / 2 }} />
      <Text style={text}>{name}</Text>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: 'row',
    flexShrink: 1,
    gap: t.spacing[2],
  },
  rail: {
    width: 4,
    alignSelf: 'stretch',
    borderRadius: t.radii.pill,
  },
  sm: {
    ...typeStyle('label', 400, { brandFace: true }),
    flexShrink: 1,
    color: t.colors.text.primary,
  },
  md: {
    ...typeStyle('body'),
    flexShrink: 1,
    color: t.colors.text.primary,
  },
}));
