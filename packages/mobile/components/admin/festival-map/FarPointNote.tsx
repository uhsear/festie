import { View, Text } from 'react-native';
import { swapPointLabel, type FarPoint, type Vertex } from '@festie/shared/utils';
import Button from '../../Button';
import { useStyles } from './styles';

interface FarPointNoteProps {
  far: FarPoint | null | undefined;
  /** Sets the swapped pair. Left out for a zone, which offers no swap. */
  onSwap?: (coord: Vertex) => void;
}

/** Warns that a map point lies far from the site (web FarPointNote). The point moves only when the person presses the button. */
export default function FarPointNote({ far, onSwap }: FarPointNoteProps) {
  const styles = useStyles();
  if (!far) return null;
  const { swap } = far;
  return (
    <View style={styles.farNote}>
      <Text style={styles.farText} accessibilityRole="alert" accessibilityLiveRegion="polite">
        {far.text}
      </Text>
      {swap && onSwap ? (
        <Button label={swapPointLabel(swap)} variant="secondary" size="sm" style={styles.farSwap} onPress={() => onSwap(swap)} />
      ) : null}
    </View>
  );
}
