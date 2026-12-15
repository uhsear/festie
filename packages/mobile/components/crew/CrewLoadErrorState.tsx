import { View } from 'react-native';
import { useUIStore } from '@festie/shared/stores';
import ScreenHeader from '../ScreenHeader';
import LoadErrorState from '../LoadErrorState';

import { useStyles } from './styles';

interface CrewLoadErrorStateProps {
  retry: () => void;
  /** `error` from useActiveCrew: the crew load's own failure in user words (never the shared store error). */
  message?: string | null;
}

export default function CrewLoadErrorState({
  retry,
  message,
}: CrewLoadErrorStateProps) {
  const styles = useStyles();
  const offlineMode = useUIStore((s) => s.offlineMode);
  return (
  <View style={styles.screen} testID="crew-screen">
    <ScreenHeader title="Crew" icon="people" />
    <LoadErrorState
      illustration={offlineMode ? 'offline' : 'loadError'}
      title="Couldn't load your crew"
      message={message ?? 'Something went wrong. Try again.'}
      action={{ label: 'Try again', onPress: retry }}
    />
  </View>
  );
}
