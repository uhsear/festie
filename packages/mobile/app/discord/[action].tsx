import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { PROVIDER_COPY } from '@festie/shared/constants';
import { DISCORD_MOBILE_COPY } from '@festie/shared/constants/discordMobileCopy';
import { useAuthStore } from '@festie/shared/stores';
import { mapErrorToUserMessage, withReauth } from '@festie/shared/services';
import Button from '../../components/Button';
import LiveText from '../../components/LiveText';
import { stashPendingSignup } from '../../components/ProviderButtons';
import { useReauthPrompt } from '../../components/admin';
import { discordLink, discordLogin, discordStartBlock } from '../../lib/discordAuth';
import { afterSignedIn } from '../../lib/afterSignedIn';
import { onHydrated } from '../../lib/hydrationGate';
import { requestDiscordConsent } from '../../lib/discordConsent';
import { setReturnTo } from '../../lib/returnTo';
import { makeStyles, typeStyle } from '../../hooks/useTokens';

const useStyles = makeStyles((t) => ({
  container: { flex: 1, backgroundColor: t.colors.bg.primary, alignItems: 'center', justifyContent: 'center', padding: t.spacing[6], gap: t.spacing[3] },
  title: { ...typeStyle('title'), color: t.colors.text.primary, textAlign: 'center' },
  error: { ...typeStyle('label'), color: t.colors.text.danger, textAlign: 'center' },
}));

/**
 * Target of festie.us/discord/signin and /discord/link, the buttons in the Discord server. The OS sends these
 * links here only after the deep-link switch (plan 6.12). Signin starts the Discord login when signed out.
 * Link needs a session first, so a signed-out user goes to sign in and comes back here.
 */
export default function DiscordActionScreen() {
  const styles = useStyles();
  const router = useRouter();
  const { action } = useLocalSearchParams<{ action?: string }>();
  const user = useAuthStore((s) => s.user);
  const { ask, reauthDialog } = useReauthPrompt();
  const [error, setError] = useState<string | null>(null);
  const signedIn = user != null;
  // The session restores from secure storage after this screen mounts, so a cold start from the Discord button sees user as null at first.
  const [hydrated, setHydrated] = useState(() => useAuthStore.persist.hasHydrated());
  useEffect(() => onHydrated(useAuthStore.persist, () => setHydrated(true)), []);
  const started = useRef(false);

  useEffect(() => {
    if (!hydrated || started.current) return;
    if (action === 'link' && !signedIn) {
      started.current = true;
      setReturnTo('/discord/link');
      router.replace('/(auth)/login');
      return;
    }
    if (action !== 'signin' && action !== 'link') {
      started.current = true;
      router.replace('/');
      return;
    }
    if (signedIn && action === 'signin') return;
    started.current = true;
    void (async () => {
      try {
        // Discord is hidden elsewhere when the server does not offer it (or iOS lacks Apple); starting anyway would open a raw 404 in the browser session.
        const blocked = await discordStartBlock(action, Platform.OS);
        if (blocked) {
          setError(blocked);
          return;
        }
        if (action === 'signin') {
          const outcome = await discordLogin();
          if (outcome.kind === 'needs-signup') {
            router.replace({ pathname: '/(auth)/complete-signup', params: { k: stashPendingSignup(outcome.payload, true) } });
            return;
          }
          if (outcome.kind === 'error') setError(outcome.message);
          else if (outcome.kind === 'signed-in') afterSignedIn(outcome.reactivated, (href) => router.replace(href));
          else if (outcome.kind === 'cancelled') router.replace('/');
          return;
        }
        const done = await withReauth(discordLink, ask);
        if (done && 'error' in done) {
          setError(done.error);
          return;
        }
        if (done) requestDiscordConsent();
        router.replace('/');
      } catch (err) {
        setError(mapErrorToUserMessage(err, DISCORD_MOBILE_COPY.failed));
      }
    })();
  }, [action, signedIn, hydrated, router, ask]);

  return (
    <View style={styles.container}>
      {action === 'signin' && hydrated && signedIn ? (
        <>
          <Text style={styles.title} accessibilityRole="header">
            {DISCORD_MOBILE_COPY.signedIn}
          </Text>
          <Button label={DISCORD_MOBILE_COPY.goHome} onPress={() => router.replace('/')} />
        </>
      ) : !error ? (
        <ActivityIndicator accessibilityLabel={PROVIDER_COPY.providerLabel.discord} />
      ) : null}
      {error ? (
        <>
          <LiveText style={styles.error} accessibilityLiveRegion="assertive">
            {error}
          </LiveText>
          <Button label={DISCORD_MOBILE_COPY.goHome} variant="secondary" onPress={() => router.replace('/')} />
        </>
      ) : null}
      {reauthDialog}
    </View>
  );
}
