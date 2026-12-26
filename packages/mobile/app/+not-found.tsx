import { Stack, useRouter } from 'expo-router';
import { COPY } from '@festie/shared/constants';
import EmptyState from '../components/EmptyState';

/** Unknown routes and deep links land here; both read COPY.notFound, as web routes/not-found.tsx does. */
export default function NotFoundScreen() {
  const router = useRouter();
  return (
    <>
      {/* Headerless route: the title still names the screen for TalkBack and VoiceOver. */}
      <Stack.Screen options={{ title: COPY.notFound.title }} />
      <EmptyState
        headerless
        page
        illustration="notFound"
        title={COPY.notFound.title}
        message={COPY.notFound.description}
        action={{ label: COPY.notFound.cta, onPress: () => router.replace('/(tabs)') }}
      />
    </>
  );
}
