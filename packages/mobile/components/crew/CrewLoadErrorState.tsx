import { View } from 'react-native';
import ScreenHeader from '../ScreenHeader';
import CrewStatusBody from './CrewStatusBody';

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
  return (
  <View style={styles.screen} testID="crew-screen">
    <ScreenHeader title="Crew" icon="people" />
    <CrewStatusBody status="error" error={error} retry={retry} />
  </View>
  );
}
