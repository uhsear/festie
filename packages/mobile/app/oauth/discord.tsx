import { useEffect, useRef } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { DISCORD_MOBILE_COPY } from '@festie/shared/constants/discordMobileCopy';
import { useUIStore } from '@festie/shared/stores';
import { stashPendingSignup } from '../../components/ProviderButtons';
import { discordErrorMessage, redeemDiscordLogin } from '../../lib/discordAuth';
import { afterSignedIn } from '../../lib/discordSignedIn';
import { discordFlow } from '../../lib/nativeProviders';
import { makeStyles } from '../../hooks/useTokens';

const useStyles = makeStyles((t) => ({
  container: { flex: 1, backgroundColor: t.colors.bg.primary, alignItems: 'center', justifyContent: 'center' },
}));

/**
 * Target of festie://oauth/discord?code=... It finishes only a sign-in this app started and still holds a
 * verifier for (the in-app browser session ended without handing back the link). Any other link, such as a
 * code someone sends the user, finds no verifier and is ignored, so it never signs the app in.
 */
export default function DiscordRedirectScreen() {
  const styles = useStyles();
  const router = useRouter();
  const { code, error } = useLocalSearchParams<{ code?: string; error?: string }>();
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // On Android this screen opens on top of the one that started the flow, so go back to it; replace('/') would strand the user on Home.
    const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));
    const flow = code || error ? discordFlow.claim() : null;
    if (!flow) {
      if ((code || error) && discordFlow.dropEnded()) useUIStore.getState().showToast(DISCORD_MOBILE_COPY.failed, { kind: 'error' });
      leave();
      return;
    }
    if (!code) {
      if (error !== 'cancelled') useUIStore.getState().showToast(discordErrorMessage(error), { kind: 'error' });
      leave();
      return;
    }
    void redeemDiscordLogin(code, flow.verifier).then((outcome) => {
      if (outcome.kind === 'needs-signup') {
        router.replace({ pathname: '/(auth)/complete-signup', params: { k: stashPendingSignup(outcome.payload, true) } });
        return;
      }
      if (outcome.kind === 'error') useUIStore.getState().showToast(outcome.message, { kind: 'error' });
      // A guest who came through an invite link finishes that join instead of going back.
      if (outcome.kind === 'signed-in' && afterSignedIn(outcome.reactivated, (href) => router.replace(href))) return;
      leave();
    });
  }, [code, error, router]);

  return (
    <View style={styles.container}>
      <ActivityIndicator />
    </View>
  );
}
