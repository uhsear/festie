import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuthStore, useCrewStore, useFestivalStore, useUIStore } from '@festie/shared/stores';
import { useJoinCrewByInvite } from '@festie/shared/hooks';
import { inviteIsDead, isValidInviteCode, type InviteStatus } from '@festie/shared/utils';
import type { InvitePreview } from '@festie/shared/types';
import Button from '../../components/Button';
import BrandMark from '../../components/BrandMark';
import InviteCard from '../../components/InviteCard';
import LiveText from '../../components/LiveText';
import DisplayWords from '../../components/DisplayWords';
import { useAnnounceIos } from '../../hooks/useAnnounce';
import { useHaptics } from '../../hooks/useHaptics';
import { setPendingInvite } from '../../lib/pendingInvite';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';

const INVALID_LINK_MESSAGE = 'This invite link is not valid. Ask the crew owner to share it again.';

const useStyles = makeStyles((t) => ({
  container: { flex: 1, backgroundColor: t.colors.bg.primary },
  inner: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: t.spacing[6], width: '100%', maxWidth: 528, alignSelf: 'center' },
  title: {
    ...typeStyle('heading'),
    color: t.colors.text.primary,
    textAlign: 'center',
    marginBottom: t.spacing[4],
  },
  body: {
    ...typeStyle('body'),
    color: t.colors.text.secondary,
    textAlign: 'center',
    marginBottom: t.spacing[6],
  },
  error: {
    ...typeStyle('label'),
    color: t.colors.text.danger,
    textAlign: 'center',
    marginBottom: t.spacing[4],
  },
  secondary: { marginTop: t.spacing[3] },
}));

/**
 * Invite landing screen for `/join/<code>`. A guest sees who invited them and is
 * sent to sign up or sign in; a signed-in user confirms before joining, so a bare
 * link never enrolls anyone.
 */
export default function JoinInviteScreen() {
  const styles = useStyles();
  const t = useTokens();
  const router = useRouter();
  const haptics = useHaptics();
  const insets = useSafeAreaInsets();
  const { code } = useLocalSearchParams<{ code?: string }>();
  const user = useAuthStore((s) => s.user);
  const joinByInvite = useJoinCrewByInvite();
  const currentFestivalId = useFestivalStore((s) => s.currentFestival?.id);
  const selectFestival = useFestivalStore((s) => s.selectFestival);
  const error = useCrewStore((s) => s.error);
  const setError = useCrewStore((s) => s.setError);

  // A failure left over from an earlier screen must not show on a fresh invite.
  useEffect(() => {
    setError(null);
  }, [setError]);

  const validCode = isValidInviteCode(code) ? code : null;
  const [inviteStatus, setInviteStatus] = useState<InviteStatus>('loading');
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [lineupBusy, setLineupBusy] = useState(false);
  const [joining, setJoining] = useState(false);
  // The ref blocks a second tap that lands before the joining state re-renders.
  const joinInFlight = useRef(false);
  const handleStatus = useCallback((status: InviteStatus, p: InvitePreview | null) => {
    setInviteStatus(status);
    setPreview(p);
  }, []);
  // Loading and unreachable still allow Join; only a confirmed-dead invite hides the actions.
  const inviteDead = inviteIsDead(inviteStatus);
  const inviteUsable = !!validCode && !inviteDead;
  const full = preview?.spotsLeft === 0;
  const switchesFestival = !!preview?.festivalId && !!preview.festivalName && preview.festivalId !== currentFestivalId;

  const checking = inviteStatus === 'loading';
  useAnnounceIos(validCode ? null : INVALID_LINK_MESSAGE);
  // Keep the code so sign-in and sign-up can show the invite and return here.
  useEffect(() => {
    setPendingInvite(validCode);
  }, [validCode]);

  // Hardware back or a swipe back leaves the screen without "Not now", so drop the code then.
  // "See the lineup first" sets keepInvite: it leaves on purpose and sign-up must still return here.
  const keepInvite = useRef(false);
  useEffect(
    () => () => {
      if (!keepInvite.current) setPendingInvite(null);
    },
    [],
  );

  const handleJoin = async () => {
    if (!validCode || joinInFlight.current) return;
    joinInFlight.current = true;
    setJoining(true);
    setError(null);
    try {
      const outcome = await joinByInvite(validCode);
      setPendingInvite(null);
      if (outcome.kind === 'joined') {
        haptics.success();
        router.dismissTo({ pathname: '/(tabs)/crew', params: { tab: 'members', joined: outcome.crew.id } });
        return;
      }
      if (outcome.kind === 'already') {
        useUIStore.getState().showToast(`You're already in ${outcome.crew.name}`, { kind: 'info' });
        router.dismissTo({ pathname: '/(tabs)/crew', params: { tab: 'members' } });
        return;
      }
      if (outcome.kind === 'queued') {
        // A toast, not screen text: the global Toaster outlives the replace below.
        useUIStore.getState().showToast("We'll join you when you're back online.", { kind: 'info' });
      }
      router.dismissTo('/(tabs)/crew');
    } catch {
      // Error is set in the store.
    } finally {
      joinInFlight.current = false;
      setJoining(false);
    }
  };

  const leave = () => {
    setPendingInvite(null);
    router.dismissTo('/(tabs)');
  };

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ headerShown: false, title: 'Crew invite' }} />
      <ScrollView
        contentContainerStyle={[
          styles.inner,
          { paddingTop: insets.top + t.spacing[6], paddingBottom: insets.bottom + t.spacing[6] },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <BrandMark />
        <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
          <DisplayWords text="Crew invite" fontSize={styles.title.fontSize} />
        </Text>

        <InviteCard code={validCode} onStatus={handleStatus} />
        {!validCode ? (
          <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="assertive" maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {INVALID_LINK_MESSAGE}
          </Text>
        ) : null}

        {error ? (
          <LiveText style={styles.error} maxFontSizeMultiplier={MAX_FONT_SCALE}>{error}</LiveText>
        ) : null}

        {inviteUsable && user ? (
          <>
            {!full && !checking ? (
              <Text style={styles.body} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Crew members can see your picks and your status.
              </Text>
            ) : null}
            {switchesFestival ? (
              <Text style={styles.body} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Joining switches you to {preview?.festivalName}.
              </Text>
            ) : null}
            <Button
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              label={full ? 'Crew is full' : 'Join crew'}
              onPress={handleJoin}
              loading={joining}
              disabled={full || checking}
            />
          </>
        ) : null}

        {user && (!validCode || inviteDead || full) ? (
          <Button
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            label="Type an invite code"
            variant={full ? 'secondary' : 'primary'}
            onPress={() => {
              setPendingInvite(null);
              router.dismissTo({ pathname: '/(tabs)/crew', params: { sheet: 'join' } });
            }}
          />
        ) : null}

        {inviteUsable && !user && full ? (
          <>
            <Text style={styles.body} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              This crew is full. Ask the owner for room, or create an account to plan on your own.
            </Text>
            <Button
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              label="Create account"
              onPress={() => {
                setPendingInvite(null);
                router.push('/(auth)/register');
              }}
            />
            <Button
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              label="Sign in"
              variant="secondary"
              onPress={() => {
                setPendingInvite(null);
                router.push('/(auth)/login');
              }}
              style={styles.secondary}
            />
          </>
        ) : null}

        {inviteUsable && !user && !full ? (
          <>
            <Button
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              label="Create account to join"
              onPress={() => router.push('/(auth)/register')}
            />
            <Button
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              label="Sign in"
              variant="secondary"
              onPress={() => router.push('/(auth)/login')}
              style={styles.secondary}
            />
            {preview?.festivalId ? (
              <Button
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                label="See the lineup first"
                variant="ghost"
                loading={lineupBusy}
                onPress={() => {
                  if (lineupBusy) return;
                  // The pending invite stays so sign-up returns to this screen.
                  keepInvite.current = true;
                  setLineupBusy(true);
                  selectFestival(preview.festivalId!).then(
                    () => router.dismissTo('/(tabs)'),
                    (err: unknown) => {
                      Sentry.captureException(err);
                      keepInvite.current = false;
                      setLineupBusy(false);
                      useUIStore.getState().showToast("Couldn't open the lineup. Try again.", { kind: 'error' });
                    },
                  );
                }}
                style={styles.secondary}
              />
            ) : null}
          </>
        ) : null}

        {(!validCode || inviteDead) && !user ? (
          <>
            <Button
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              label="Create account"
              onPress={() => {
                setPendingInvite(null);
                router.push('/(auth)/register');
              }}
            />
            <Button
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              label="Sign in"
              variant="secondary"
              onPress={() => {
                setPendingInvite(null);
                router.push('/(auth)/login');
              }}
              style={styles.secondary}
            />
          </>
        ) : null}

        <Button
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          label="Not now"
          variant="ghost"
          onPress={leave}
          style={styles.secondary}
        />
      </ScrollView>
    </View>
  );
}
