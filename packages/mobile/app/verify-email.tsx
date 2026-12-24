import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuthStore } from '@festie/shared/stores';
import { verifyEmailFailure } from '@festie/shared/services';
import { AUTH_COPY } from '@festie/shared/constants';
import BrandMark from '../components/BrandMark';
import Button from '../components/Button';
import { makeStyles, typeStyle } from '../hooks/useTokens';
import { useAnnounce } from '../hooks/useAnnounce';

/**
 * Verify-email screen reached via the link festie.us/verify-email?token=… (Android App Link,
 * iOS Universal Link). Mirrors the web route: confirm, then done / moved / expired / taken.
 * The link opens in the app already, so the token is consumed on arrival.
 */

type Outcome =
  | { kind: 'busy' }
  | { kind: 'done'; moved: boolean }
  | { kind: 'dead'; message?: string }
  | { kind: 'error'; message: string };

const useStyles = makeStyles((t) => ({
  container: { flex: 1, backgroundColor: t.colors.bg.primary, justifyContent: 'center', paddingHorizontal: t.spacing[6] },
  // The container paints the whole screen, so the readable width sits on this inner column.
  column: { width: '100%', maxWidth: 480, alignSelf: 'center' as const },
  icon: { alignSelf: 'center' as const, marginBottom: t.spacing[3] },
  title: { ...typeStyle('title'), color: t.colors.text.primary, textAlign: 'center', marginBottom: t.spacing[2] },
  body: { ...typeStyle('body'), color: t.colors.text.secondary, textAlign: 'center', marginBottom: t.spacing[6] },
}));

export default function VerifyEmailScreen() {
  const styles = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { token } = useLocalSearchParams<{ token?: string }>();
  const [outcome, setOutcome] = useState<Outcome>(token ? { kind: 'busy' } : { kind: 'dead' });
  // A link token works once, so a re-render or remount must not spend it twice.
  const started = useRef(false);

  const confirm = useCallback(() => {
    if (!token) return;
    useAuthStore
      .getState()
      .verifyEmail(token)
      .then(({ sessionsRevoked }) => setOutcome({ kind: 'done', moved: sessionsRevoked }))
      .catch((err: unknown) => {
        const failure = verifyEmailFailure(err, AUTH_COPY.verifyFailed);
        setOutcome(failure.dead ? { kind: 'dead', message: failure.message } : { kind: 'error', message: failure.message });
      });
  }, [token]);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    confirm();
  }, [token, confirm]);

  const retry = () => {
    setOutcome({ kind: 'busy' });
    confirm();
  };

  let title: string = AUTH_COPY.verifyEmailTitle;
  // Nothing to press while the automatic confirm runs, so the text must not ask for it.
  let body: string = outcome.kind === 'busy' ? AUTH_COPY.verifyEmailBusy : AUTH_COPY.verifyEmailBody;
  let action: { label: string; onPress: () => void } | null = null;
  if (outcome.kind === 'done') {
    title = outcome.moved ? AUTH_COPY.verifyEmailMovedTitle : AUTH_COPY.verifyEmailDone;
    body = outcome.moved ? AUTH_COPY.verifyEmailMovedBody : AUTH_COPY.verifyEmailDoneBody;
    action = outcome.moved
      ? { label: AUTH_COPY.backToSignIn, onPress: () => router.replace('/(auth)/login') }
      : { label: AUTH_COPY.openFestie, onPress: () => router.replace('/') };
  } else if (outcome.kind === 'dead') {
    title = outcome.message ? AUTH_COPY.verifyEmailTakenTitle : AUTH_COPY.verifyEmailExpiredTitle;
    body = outcome.message ?? AUTH_COPY.verifyEmailExpiredBody;
    action = { label: AUTH_COPY.openFestie, onPress: () => router.replace('/') };
  } else if (outcome.kind === 'error') {
    body = outcome.message;
    action = { label: AUTH_COPY.openFestie, onPress: () => router.replace('/') };
  }

  // The card swaps in place, so the removed node cannot speak for it.
  useAnnounce(outcome.kind === 'busy' ? null : `${title}. ${body}`);

  return (
    <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <View style={styles.column}>
        <View style={styles.icon}>
          <BrandMark />
        </View>
        <Text accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
        <Text style={styles.body}>{body}</Text>
        {outcome.kind === 'busy' ? <ActivityIndicator /> : null}
        {outcome.kind === 'error' ? <Button label={AUTH_COPY.tryAgain} onPress={retry} /> : null}
        {action ? (
          <Button label={action.label} onPress={action.onPress} variant={outcome.kind === 'error' ? 'ghost' : 'primary'} />
        ) : null}
      </View>
    </View>
  );
}
