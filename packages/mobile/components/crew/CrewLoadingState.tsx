import { View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { useTokens } from '../../hooks/useTokens';
import ScreenHeader from '../ScreenHeader';
import { Skeleton } from '../Skeleton';

import { useStyles } from './styles';

interface CrewLoadingStateProps {
  tabletInset: { paddingHorizontal: number } | null;
  tabBodyStyle?: StyleProp<ViewStyle>;
}

export default function CrewLoadingState({
  tabletInset,
  tabBodyStyle,
}: CrewLoadingStateProps) {
  const styles = useStyles();
  const t = useTokens();
  return (
  <View style={[styles.screen, tabBodyStyle]} testID="crew-screen">
    <ScreenHeader title="Crew" icon="people" />
    <View
      style={[styles.crewChrome, tabletInset]}
      accessible accessibilityRole="progressbar" accessibilityState={{ busy: true }}
      accessibilityLabel="Loading your crews"
    >
      <Skeleton height={44} radius={t.radii.default} />
      <View style={styles.skeletonList}>
        {/* faces row, check-in, Home Base */}
        <Skeleton height={80} />
        <Skeleton height={56} card />
        <Skeleton height={96} card />
      </View>
    </View>
  </View>
  );
}
