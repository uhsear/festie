import { View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import ScreenHeader from '../ScreenHeader';
import CrewStatusBody from './CrewStatusBody';

import { useStyles } from './styles';

interface CrewJoiningStateProps {
  tabBodyStyle?: StyleProp<ViewStyle>;
}

export default function CrewJoiningState({ tabBodyStyle }: CrewJoiningStateProps) {
  const styles = useStyles();
  return (
  <View style={[styles.screen, tabBodyStyle]} testID="crew-screen">
    <ScreenHeader title="Crew" icon="people" />
    <CrewStatusBody status="joining" />
  </View>
  );
}
