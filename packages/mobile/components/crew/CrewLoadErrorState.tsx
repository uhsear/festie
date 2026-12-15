import { View } from 'react-native';
import { useCrewStore } from '@festie/shared/stores';
import ScreenHeader from '../ScreenHeader';
import LoadErrorState from '../LoadErrorState';

import { useStyles } from './styles';

interface CrewLoadErrorStateProps {
  retry: () => void;
}

export default function CrewLoadErrorState({
  retry,
}: CrewLoadErrorStateProps) {
  const styles = useStyles();
  const crewError = useCrewStore((s) => s.error);
  return (
  <View style={styles.screen} testID="crew-screen">
    <ScreenHeader title="Crew" icon="people" />
    <LoadErrorState
      title="Couldn't load your crew"
      message={crewError ?? 'Check your connection, then try again.'}
      action={{ label: 'Try again', onPress: retry }}
    />
  </View>
  );
}
