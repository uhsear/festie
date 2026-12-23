import { View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { useTokens } from '../../hooks/useTokens';
import ScreenHeader from '../ScreenHeader';
import { Skeleton } from '../Skeleton';
import SosControl, { SOS_CONTROL_SIZE } from '../SosControl';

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
      style={[styles.crewChrome, styles.flex1, tabletInset]}
      accessible accessibilityRole="progressbar" accessibilityState={{ busy: true }}
      accessibilityLabel="Loading your crews"
    >
      <View style={styles.skeletonList}>
        {/* faces row, check-in, Home Base */}
        <Skeleton height={80} />
        <Skeleton height={56} card />
        <Skeleton height={96} card />
      </View>
    </View>
    {/* The crew tabs: the real row without a crew has no button, so the margin keeps its corner free. */}
    <SosControl docked crewId={null}>
      <Skeleton height={44} width="auto" style={{ marginRight: SOS_CONTROL_SIZE + t.spacing[2] }} />
    </SosControl>
  </View>
  );
}
