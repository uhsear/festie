import type { ReactNode } from 'react';
import { View } from 'react-native';
import { usePaneWidth } from '../../lib/columns';
import { useStyles } from './styles';

interface CrewColumnsProps {
  left: ReactNode;
  right: ReactNode;
}

/** The body of a crew tab: two columns side by side on a wide screen, else `left` and then `right`. */
export default function CrewColumns({ left, right }: CrewColumnsProps) {
  const styles = useStyles();
  // With nothing on one side, the other takes the full width.
  const split = usePaneWidth() !== null && !!left && !!right;
  const column = [styles.column, split && styles.columnSplit];
  // One tree for both shapes: unfolding the phone must not remount a half-filled form.
  return (
    <View style={[styles.column, split && styles.columnsRow]}>
      {left ? <View style={column}>{left}</View> : null}
      {right ? <View style={column}>{right}</View> : null}
    </View>
  );
}
