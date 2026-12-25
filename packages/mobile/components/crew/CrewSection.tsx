import type { ReactNode } from 'react';
import { View } from 'react-native';
import { LayoutAnimationConfig } from 'react-native-reanimated';
import { useStyles } from './styles';

/**
 * The body of one crew tab. A section mounts on each switch, so it stands there at once with its rows in
 * place; only a row that is added later fades in by itself.
 */
export default function CrewSection({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.flex1}>
      <LayoutAnimationConfig skipEntering>{children}</LayoutAnimationConfig>
    </View>
  );
}
