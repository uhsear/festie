// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useEffect, useState } from 'react';
import { Text, ScrollView, Share, Linking, Platform } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useFestivalDataStore, useAuthStore, useUIStore } from '@festie/shared/stores';
import { fetchShareLink, mapErrorToUserMessage } from '@festie/shared/services';
import { nativeSharePayload, picksShareText } from '@festie/shared/utils';
import { COPY, GUEST_PROMPT_COPY, SHARE_FAILED_COPY } from '@festie/shared/constants';
import { setReturnTo } from '../lib/returnTo';
import { useTokens, makeStyles, typeStyle } from '../hooks/useTokens';
import { useListBottomInset } from '../hooks/useListBottomInset';
import { useAnnounceIos } from '../hooks/useAnnounce';
import Button from './Button';
import LoadingState from './LoadingState';
import EmptyState from './EmptyState';

const NO_PROFILE = 'Pick a set at this festival first, then share your picks.';
const SIGNED_OUT = 'Sign in to get a link to your picks. Show QR works without an account.';

type LinkState =
  | { status: 'loading' }
  | { status: 'ready'; url: string; forId: string }
  | { status: 'error'; message: string; forId: string };

/**
 * The Link tab of the share screen: a revocable public link to the user's picks
 * for the current festival, plus the status of the public schedule page.
 */
export default function PlanLinkPanel() {
  const t = useTokens();
  const styles = useStyles();
  const bottomPad = useListBottomInset();
  const festival = useFestivalDataStore((s) => s.currentFestival);
  const publicSchedule = useAuthStore((s) => s.user?.publicSchedule === true);
  const signedIn = useAuthStore((s) => !!s.user);
  const festivalId = festival?.id;
  const [state, setState] = useState<LinkState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [copied, setCopied] = useState(false);
  // Android reads the live region below; VoiceOver needs the explicit announcement.
  useAnnounceIos(copied ? 'Copied' : null);
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 2500);
    return () => clearTimeout(id);
  }, [copied]);

  useEffect(() => {
    if (!festivalId || !signedIn) return;
    let cancelled = false;
    fetchShareLink(festivalId)
      .then(({ url }) => {
        if (!cancelled) setState({ status: 'ready', url, forId: festivalId });
      })
      .catch((e: unknown) => {
        const notFound = (e as { status?: number } | null)?.status === 404;
        if (!cancelled) setState({ status: 'error', message: notFound ? NO_PROFILE : mapErrorToUserMessage(e, "Couldn't get your link. Try again."), forId: festivalId });
      });
    return () => {
      cancelled = true;
    };
  }, [festivalId, signedIn, attempt]);

  if (!festival) {
    return (
      <EmptyState
        icon="qr-code-outline"
        title="No picks to share yet"
        message="Open a festival and add a few picks, then come back to share them."
      />
    );
  }

  // A result for another festival counts as loading, so the old URL never shows.
  const view: LinkState = state.status !== 'loading' && state.forId !== festivalId ? { status: 'loading' } : state;
  const goAccount = () => router.push('/(tabs)/account');

  if (!signedIn) {
    return (
      <EmptyState
        icon="link-outline"
        title={COPY.auth.signInRequired}
        message={SIGNED_OUT}
        action={{
          label: GUEST_PROMPT_COPY.createAccount,
          onPress: () => {
            setReturnTo('/plan-share');
            router.push('/(auth)/register');
          },
        }}
        secondaryAction={{
          label: GUEST_PROMPT_COPY.signIn,
          onPress: () => {
            setReturnTo('/plan-share');
            router.push('/(auth)/login');
          },
        }}
      />
    );
  }

  return (
    <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottomPad }]}>
      <Text accessibilityRole="header" style={styles.heading}>Send a link</Text>
      <Text style={styles.body}>
        {`Anyone with this link can see your ${festival.name} picks. It stays up to date as you change them.`}
      </Text>

      {view.status === 'loading' ? (
        <LoadingState label="Getting your link…" />
      ) : null}
      {view.status === 'error' && view.message === NO_PROFILE ? (
        <>
          <Text style={styles.body} accessibilityLiveRegion="polite">
            {view.message}
          </Text>
          <Button label="Browse the lineup" variant="secondary" onPress={() => router.navigate('/(tabs)')} />
        </>
      ) : null}
      {view.status === 'error' && view.message !== NO_PROFILE ? (
        <>
          <Text style={styles.error} accessibilityLiveRegion="polite">
            {view.message}
          </Text>
          <Button label="Try again" variant="secondary" onPress={() => {
              setState({ status: 'loading' });
              setAttempt((n) => n + 1);
            }} />
        </>
      ) : null}
      {view.status === 'ready' ? (
        <>
          <Text style={styles.url} selectable>
            {view.url}
          </Text>
          <Button
            label="Share link"
            icon="share-outline"
            onPress={() =>
              void Share.share(nativeSharePayload(picksShareText(festival.name), view.url, Platform.OS === 'ios')).catch(() =>
                useUIStore.getState().showToast(SHARE_FAILED_COPY, { kind: 'error' }),
              )
            }
          />
          <Button
            label="Copy link"
            icon="copy-outline"
            variant="secondary"
            onPress={() =>
              void Clipboard.setStringAsync(view.url)
                .then(() => setCopied(true))
                .catch(() => useUIStore.getState().showToast("Couldn't copy the link. Try again.", { kind: 'error' }))
            }
          />
          {copied ? (
            <Text style={styles.muted} accessibilityLiveRegion="polite">
              Copied
            </Text>
          ) : null}
          <Button label="Open link" icon="open-outline" variant="secondary" onPress={() => void Linking.openURL(view.url)} />
        </>
      ) : null}

      <Text style={[styles.muted, { color: t.colors.text.secondary }]}>
        {publicSchedule
          ? 'Public schedule page is on. It shows your newest festival.'
          : 'Public schedule page is off.'}
      </Text>
      <Button label="Change page or reset links in More" variant="ghost" onPress={goAccount} />
    </ScrollView>
  );
}

const useStyles = makeStyles((t) => ({
  content: {
    padding: t.spacing[4],
    gap: t.spacing[3],
  },
  heading: {
    ...typeStyle('title'),
    color: t.colors.text.primary,
  },
  body: {
    ...typeStyle('body'),
    color: t.colors.text.secondary,
  },
  url: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  error: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
  },
  muted: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
}));
