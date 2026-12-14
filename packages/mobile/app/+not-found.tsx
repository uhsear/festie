import { Stack, useRouter } from 'expo-router';
import EmptyState from '../components/EmptyState';

/** Unknown routes and deep links land here; the copy matches web routes/not-found.tsx. */
export default function NotFoundScreen() {
  const router = useRouter();
  return (
    <>
      {/* Headerless route: the title still names the screen for TalkBack and VoiceOver. */}
      <Stack.Screen options={{ title: 'Page not found' }} />
      <EmptyState
        headerless
        illustration="notFound"
        title="Page not found"
        message="That link does not match anything in Festie. It may have moved, or the address has a typo."
        action={{ label: 'Back to the schedule', onPress: () => router.replace('/(tabs)') }}
      />
    </>
  );
}
