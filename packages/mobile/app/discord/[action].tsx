import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { PROVIDER_COPY } from '@festie/shared/constants';
import { DISCORD_COPY } from '@festie/shared/constants/discordCopy';
import { DISCORD_MOBILE_COPY } from '@festie/shared/constants/discordMobileCopy';
import { useAuthStore } from '@festie/shared/stores';
import { mapErrorToUserMessage, withReauth } from '@festie/shared/services';
import Button from '../../components/Button';
import EmptyState from '../../components/EmptyState';
import LiveText from '../../components/LiveText';
import LoadingState from '../../components/LoadingState';
import MessagePage from '../../components/MessagePage';
import { stashPendingSignup } from '../../components/ProviderButtons';
import { useReauthPrompt } from '../../components/admin';
import { discordLink as startDiscordLink, discordLogin, discordStartBlock } from '../../lib/discordAuth';
import { afterSignedIn } from '../../lib/afterSignedIn';
import { onHydrated } from '../../lib/hydrationGate';
import { requestDiscordConsent } from '../../lib/discordConsent';
import { setReturnTo } from '../../lib/returnTo';
import { makeStyles, typeStyle } from '../../hooks/useTokens';

const useStyles = makeStyles((t) => ({
  // Not red: nothing is in danger. The width follows the line of EmptyState.
  error: { ...typeStyle('body'), color: t.colors.text.secondary, textAlign: 'center', marginTop: t.spacing[3], marginHorizontal: t.spacing[6] },
  actions: { alignSelf: 'center', maxWidth: '100%', gap: t.spacing[2], marginTop: t.spacing[5] },
}));

/** Why the flow stands still. `cancelled`: the user closed the browser or the re-auth prompt of a link. */
type Stop =
  | { kind: 'off'; reason: string }
  | { kind: 'failed'; reason: string }
  | { kind: 'providers' }
  | { kind: 'linked' }
  | { kind: 'cancelled' };

function stopWords(stop: Exclude<Stop, { kind: 'cancelled' }>): { title: string; line: string } {
  switch (stop.kind) {
    case 'off':
      return { title: DISCORD_COPY.unavailableTitle, line: stop.reason };
    case 'providers':
      return { title: PROVIDER_COPY.loadFailedTitle, line: PROVIDER_COPY.loadFailedLine };
    case 'linked':
      return { title: PROVIDER_COPY.linked(PROVIDER_COPY.providerLabel.discord), line: DISCORD_COPY.alreadyLinked };
    case 'failed':
      // The title already says what the general sentence says.
      return { title: DISCORD_COPY.failedTitle, line: stop.reason === DISCORD_MOBILE_COPY.failed ? DISCORD_COPY.failedLine : stop.reason };
  }
}

/**
 * Target of festie.us/discord/signin and /discord/link, the buttons in the Discord server. The OS sends these
 * links here only after the deep-link switch (plan 6.12). Signin starts the Discord login when signed out.
 * Link needs a session first, so a signed-out user goes to sign in and comes back here.
 * The states and their words are those of the web pages in routes/discord-entry.tsx.
 */
export default function DiscordActionScreen() {
  const styles = useStyles();
  const router = useRouter();
  const { action } = useLocalSearchParams<{ action?: string }>();
  const user = useAuthStore((s) => s.user);
  const { ask, reauthDialog } = useReauthPrompt();
  // null while a flow runs.
  const [stop, setStop] = useState<Stop | null>(null);
  // Bumping this runs the flow again.
  const [attempt, setAttempt] = useState(0);
  const signedIn = user != null;
  // The session restores from secure storage after this screen mounts, so a cold start from the Discord button sees user as null at first.
  const [hydrated, setHydrated] = useState(() => useAuthStore.persist.hasHydrated());
  useEffect(() => onHydrated(useAuthStore.persist, () => setHydrated(true)), []);
  const started = useRef(false);
  // The person tapped "Not now" or went back. A flow that still waits for the server must then not open the browser over the next screen.
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);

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
      let offered = false;
      try {
        // Discord is hidden elsewhere when the server does not offer it (or iOS lacks Apple); starting anyway would open a raw 404 in the browser session.
        const blocked = await discordStartBlock(action, Platform.OS);
        if (left.current) return;
        if (blocked) {
          setStop({ kind: 'off', reason: blocked });
          return;
        }
        offered = true;
        if (action === 'signin') {
          const outcome = await discordLogin();
          if (outcome.kind === 'needs-signup') {
            router.replace({ pathname: '/(auth)/complete-signup', params: { k: stashPendingSignup(outcome.payload, true) } });
            return;
          }
          if (outcome.kind === 'error') setStop({ kind: 'failed', reason: outcome.message });
          else if (outcome.kind === 'signed-in') afterSignedIn(outcome.reactivated, (href) => router.replace(href));
          else if (outcome.kind === 'cancelled') router.replace('/');
          return;
        }
        const discordLink = () => startDiscordLink(() => left.current);
        const done = await withReauth(discordLink, ask);
        if (!done) {
          setStop({ kind: 'cancelled' });
          return;
        }
        if ('error' in done) {
          setStop(done.error === DISCORD_MOBILE_COPY.errors.PROVIDER_ALREADY_LINKED ? { kind: 'linked' } : { kind: 'failed', reason: done.error });
          return;
        }
        requestDiscordConsent();
        if (!left.current) router.replace('/');
      } catch (err) {
        setStop(offered ? { kind: 'failed', reason: mapErrorToUserMessage(err, DISCORD_MOBILE_COPY.failed) } : { kind: 'providers' });
      }
    })();
  }, [action, signedIn, hydrated, router, ask, attempt]);

  const retry = () => {
    started.current = false;
    setStop(null);
    setAttempt((n) => n + 1);
  };
  const home = () => {
    left.current = true;
    router.replace('/');
  };

  let page: ReactNode;
  if (action === 'signin' && hydrated && signedIn) {
    page = (
      <>
        <EmptyState page align="top" illustration="done" title={DISCORD_MOBILE_COPY.signedIn} />
        <View style={styles.actions}>
          <Button size="lg" label={DISCORD_COPY.openFestie} onPress={home} />
        </View>
      </>
    );
  } else if (stop && stop.kind !== 'cancelled') {
    const { title, line } = stopWords(stop);
    const back = action === 'link' ? home : () => router.replace('/(auth)/login');
    const backLabel = action === 'link' ? DISCORD_COPY.notNow : DISCORD_COPY.backToSignIn;
    page = (
      <>
        <EmptyState page align="top" title={title} />
        <LiveText style={styles.error} accessibilityLiveRegion="assertive">
          {line}
        </LiveText>
        <View style={styles.actions}>
          {stop.kind === 'failed' || stop.kind === 'providers' ? (
            <>
              <Button size="lg" label={PROVIDER_COPY.tryAgain} onPress={retry} />
              {/* A link can open this screen first, and iOS then has no other way out of it. */}
              <Button size="lg" variant="secondary" label={backLabel} onPress={back} />
            </>
          ) : null}
          {stop.kind === 'linked' || (stop.kind === 'off' && action === 'link') ? <Button size="lg" label={DISCORD_COPY.openFestie} onPress={home} /> : null}
          {stop.kind === 'off' && action !== 'link' ? <Button size="lg" label={backLabel} onPress={back} /> : null}
        </View>
      </>
    );
  } else if (action === 'link' && hydrated && signedIn) {
    page = (
      <>
        <EmptyState page align="top" title={DISCORD_COPY.link} message={DISCORD_COPY.roleNotice} />
        <View style={styles.actions}>
          <Button size="lg" label={DISCORD_COPY.link} loading={!stop} onPress={retry} />
          <Button size="lg" variant="secondary" label={DISCORD_COPY.notNow} onPress={home} />
        </View>
      </>
    );
  } else {
    page = <LoadingState label={DISCORD_COPY.connecting} />;
  }

  return (
    <>
      <MessagePage>{page}</MessagePage>
      {reauthDialog}
    </>
  );
}
