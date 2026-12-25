import { View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { useRouter } from 'expo-router';
import { setReturnTo } from '../../lib/returnTo';
import { GUEST_PROMPT_COPY } from '@festie/shared/constants';
import ScreenHeader from '../ScreenHeader';
import EmptyState from '../EmptyState';
import GuestLegalFooter from '../GuestLegalFooter';

import { useStyles } from './styles';

interface CrewGuestStateProps {
  /** Lifts the footer above the floating iOS tab bar. */
  tabBodyStyle?: StyleProp<ViewStyle>;
}

export default function CrewGuestState({ tabBodyStyle }: CrewGuestStateProps) {
  const styles = useStyles();
  const router = useRouter();
  return (
  <View style={[styles.screen, tabBodyStyle]} testID="crew-screen">
    <ScreenHeader title="Crew" icon="people" />
    <EmptyState
      illustration="crew"
      title={GUEST_PROMPT_COPY.teasers.crew.title}
      message={GUEST_PROMPT_COPY.teasers.crew.message}
      action={{
        label: GUEST_PROMPT_COPY.createAccount,
        onPress: () => {
          setReturnTo('/(tabs)/crew');
          router.push('/(auth)/register');
        },
      }}
      secondaryAction={{
        label: GUEST_PROMPT_COPY.signIn,
        onPress: () => {
          setReturnTo('/(tabs)/crew');
          router.push('/(auth)/login');
        },
      }}
    />
    <View style={{ alignItems: 'center' }}>
      <GuestLegalFooter />
    </View>
  </View>
  );
}
