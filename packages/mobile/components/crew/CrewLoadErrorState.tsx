import { View } from 'react-native';
import { useUIStore } from '@festie/shared/stores';
import ScreenHeader from '../ScreenHeader';
import LoadErrorState from '../LoadErrorState';

import { useStyles } from './styles';

interface CrewLoadErrorStateProps {
  /** Why the crew load failed, from useActiveCrew; null falls back to a generic line. */
  error: string | null;
  retry: () => void;
}

export default function CrewLoadErrorState({
  error,
  retry,
}: CrewLoadErrorStateProps) {
  const styles = useStyles();
  const offlineMode = useUIStore((s) => s.offlineMode);
  return (
  <View style={styles.screen} testID="crew-screen">
    <ScreenHeader title="Crew" icon="people" />
    <LoadErrorState
      illustration={offlineMode ? 'offline' : 'loadError'}
      title="Couldn't load your crew"
      message={
        offlineMode ? "You're offline. Check your connection and try again." : (error ?? 'Check your connection, then try again.')
      }
      action={{ label: 'Try again', onPress: retry }}
    />
  </View>
  );
}
