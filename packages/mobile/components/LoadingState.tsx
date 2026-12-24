import { useEffect } from 'react';
import { View, Text, ActivityIndicator } from 'react-native';
import { useIsFocused } from 'expo-router';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import LivingFlag, { FLAG_WAIT_MS } from './LivingFlag';

const FLAG_SIZE = 48;

interface LoadingStateProps {
  /** Optional label rendered beneath the flag. */
  label?: string;
  /** Inside a panel or a sheet: the small spinner in place of the flag. */
  compact?: boolean;
}

/**
 * Centered loading state: the waving flag with an optional label. Use while a screen or list is fetching
 * its initial data. The box and its name for a screen reader are there at once; the picture shows only
 * when the wait passes 300 ms, so a quick screen opens with no loader.
 */
export default function LoadingState({ label, compact = false }: LoadingStateProps) {
  const t = useTokens();
  const styles = useStyles();
  // Native tabs keep a hidden screen mounted, so the flag waves only where someone can see it.
  const focused = useIsFocused();
  const opacity = useSharedValue(0);
  useEffect(() => {
    // Never: with Reduce Motion on, withDelay would skip the wait. Nothing moves here.
    opacity.value = withDelay(FLAG_WAIT_MS, withTiming(1, { duration: 0 }), ReduceMotion.Never);
  }, [opacity]);
  const shownStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <View
      style={styles.container}
      accessible
      accessibilityState={{ busy: true }}
      accessibilityRole="progressbar"
      accessibilityLabel={label ?? 'Loading'}
    >
      <Animated.View style={[styles.picture, shownStyle]}>
        {compact ? (
          <ActivityIndicator color={t.colors.accent.aqua} />
        ) : (
          <LivingFlag size={FLAG_SIZE} color={t.colors.accent.aqua} motion={focused ? 'breeze' : 'still'} />
        )}
        {label ? <Text style={styles.label}>{label}</Text> : null}
      </Animated.View>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: t.spacing[6],
  },
  picture: {
    alignItems: 'center',
    gap: t.spacing[3],
  },
  label: {
    ...typeStyle('body'),
    color: t.colors.text.secondary,
    textAlign: 'center',
  },
}));
