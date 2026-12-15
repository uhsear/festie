import { View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import ScreenHeader from '../ScreenHeader';
import LoadErrorState from '../LoadErrorState';

import { useStyles } from './styles';

interface CrewJoiningStateProps {
  tabBodyStyle?: StyleProp<ViewStyle>;
}

export default function CrewJoiningState({ tabBodyStyle }: CrewJoiningStateProps) {
  const styles = useStyles();
  return (
  <View style={[styles.screen, tabBodyStyle]} testID="crew-screen">
    <ScreenHeader title="Crew" icon="people" />
    <LoadErrorState
      illustration="offline"
      title="Joining when you're back online"
      message="Your join is saved on this device. The crew opens once you reconnect."
    />
  </View>
  );
}
