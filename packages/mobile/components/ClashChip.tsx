import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { clashChip, clashChipA11y, COPY } from '@festie/shared/constants';
import { useViewAs } from '@festie/shared/hooks';
import { makeStyles, typeStyle } from '../hooks/useTokens';
import AppPressable from './AppPressable';
import ClashNote from './ClashNote';

// 32 tall plus 6 on each side keeps the 44 target.
const COMPACT_HIT_SLOP = { top: 6, bottom: 6, left: 6, right: 6 };

interface ClashChipProps {
  count: number;
  picked: number;
  /** Slim variant for the schedule status line. */
  compact?: boolean;
}

/** The number of clashes as a ClashNote that opens them in Picks. */
export default function ClashChip({ count, picked, compact }: ClashChipProps) {
  const styles = useStyles();
  const router = useRouter();
  const { target } = useViewAs();
  if (count === 0) {
    // View as shows someone else's sets, so "No clashes" would mislead.
    if (picked === 0 || target !== null) return null;
    return (
      <View style={[styles.line, compact && styles.compact]} accessible accessibilityRole="text">
        <Text style={styles.noneText}>{COPY.clash.none}</Text>
      </View>
    );
  }
  return (
    <AppPressable
      style={[styles.line, compact && styles.compact]}
      hitSlop={compact ? COMPACT_HIT_SLOP : undefined}
      onPress={() => router.navigate({ pathname: '/(tabs)/picks', params: { show: 'clashes' } })}
      accessibilityRole="button"
      accessibilityLabel={clashChipA11y(count)}
    >
      <ClashNote>{clashChip(count)}</ClashNote>
    </AppPressable>
  );
}

const useStyles = makeStyles((t) => ({
  line: {
    justifyContent: 'center',
    minHeight: 44,
  },
  compact: {
    minHeight: 32,
  },
  noneText: {
    ...typeStyle('label', 400, { brandFace: true }),
    color: t.colors.text.secondary,
  },
}));
