import type { ReactNode } from 'react';
import Animated, { FadeIn, LayoutAnimationConfig } from 'react-native-reanimated';
import { duration as motionDuration } from '@festie/shared/tokens';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { useStyles } from './styles';

/**
 * The body of one crew tab. A section mounts on each switch, so it fades in whole, with its rows
 * already in place; only a row that is added later fades in by itself.
 */
export default function CrewSection({ children }: { children: ReactNode }) {
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  return (
    <Animated.View style={styles.flex1} entering={reduceMotion ? undefined : FadeIn.duration(motionDuration.fast)}>
      <LayoutAnimationConfig skipEntering>{children}</LayoutAnimationConfig>
    </Animated.View>
  );
}
