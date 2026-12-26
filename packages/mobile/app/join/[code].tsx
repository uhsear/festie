import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuthStore, useCrewStore, useFestivalStore, useUIStore } from '@festie/shared/stores';
import { useJoinCrewByInvite } from '@festie/shared/hooks';
import { AUTH_COPY } from '@festie/shared/constants';
import { inviteIsDead, inviteStatusMessage, isValidInviteCode, type InviteStatus } from '@festie/shared/utils';
import type { InvitePreview } from '@festie/shared/types';
import Button from '../../components/Button';
import AuthDone from '../../components/AuthDone';
import BrandWordmark from '../../components/BrandWordmark';
import InviteCard from '../../components/InviteCard';
import LiveText from '../../components/LiveText';
import DisplayWords from '../../components/DisplayWords';
import { useAnnounce } from '../../hooks/useAnnounce';
import { useHaptics } from '../../hooks/useHaptics';
import { leaveLink } from '../../lib/leaveSheet';
import { setPendingInvite } from '../../lib/pendingInvite';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useAuthStyles } from '../../hooks/useAuthStyles';

const INVALID_LINK_MESSAGE = 'This invite link is not valid. Ask the crew owner to share it again.';

const useStyles = makeStyles((t) => ({
  body: { ...typeStyle('label', 400), color: t.colors.text.secondary, marginTop: t.spacing[4] },
  full: { ...typeStyle('body'), color: t.colors.text.secondary, marginTop: t.spacing[4] },
  error: { ...typeStyle('label'), color: t.colors.text.danger, marginTop: t.spacing[4] },
  actions: { marginTop: t.spacing[6], gap: t.spacing[3] },
  quiet: { flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing[2] },
}));

/**
 * Invite landing screen for `/join/<code>`. A guest sees the crew that waits and is
 * sent to sign up or sign in; a signed-in user confirms before joining, so a bare
 * link never enrolls anyone.
 */
export default function JoinInviteScreen() {
  const frame = useAuthStyles();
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
  const full = !!preview && preview.spotsLeft <= 0;
  const switchesFestival = !!preview?.festivalId && !!preview.festivalName && preview.festivalId !== currentFestivalId;

  const checking = inviteStatus === 'loading';
  // Only the server knows that an invite is old, so only then the title says it.
  const deadTitle = inviteStatus === 'expired' ? AUTH_COPY.inviteExpiredTitle : AUTH_COPY.inviteDeadTitle;
  const deadLine = (validCode && inviteStatusMessage(inviteStatus, !!user)) || INVALID_LINK_MESSAGE;
  // The message takes the place of the whole screen, so nothing on it is a live region.
  useAnnounce(inviteUsable ? null : `${deadTitle}. ${deadLine}`);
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
        leaveLink(router, { pathname: '/(tabs)/crew', params: { tab: 'members', joined: outcome.crew.id } });
        return;
      }
      if (outcome.kind === 'already') {
        useUIStore.getState().showToast(`You're already in ${outcome.crew.name}`, { kind: 'info' });
        leaveLink(router, { pathname: '/(tabs)/crew', params: { tab: 'members' } });
        return;
      }
      if (outcome.kind === 'queued') {
        // A toast, not screen text: the global Toaster outlives the replace below.
        useUIStore.getState().showToast("We'll join you when you're back online.", { kind: 'info' });
      }
      leaveLink(router, '/(tabs)/crew');
    } catch {
      // Error is set in the store.
    } finally {
      joinInFlight.current = false;
      setJoining(false);
    }
  };

  const leave = () => {
    setPendingInvite(null);
    leaveLink(router, '/(tabs)');
  };

  // Without a crew to return to, sign-in and sign-up go on to the app.
  const goWithoutInvite = (path: '/(auth)/register' | '/(auth)/login') => {
    setPendingInvite(null);
    router.push(path);
  };
  const typeCode =
    user && (!validCode || inviteDead || full) ? (
      <Button
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        label="Type an invite code"
        size="lg"
        onPress={() => {
          setPendingInvite(null);
          leaveLink(router, { pathname: '/(tabs)/crew', params: { sheet: 'join' } });
        }}
      />
    ) : null;
  const plainAccount = (
    <>
      <Button maxFontSizeMultiplier={MAX_FONT_SCALE} label="Create account" size="lg" onPress={() => goWithoutInvite('/(auth)/register')} />
      <Button maxFontSizeMultiplier={MAX_FONT_SCALE} label="Sign in" size="lg" variant="secondary" onPress={() => goWithoutInvite('/(auth)/login')} />
    </>
  );

  if (!inviteUsable) {
    return (
      <View style={[frame.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <Stack.Screen options={{ headerShown: false, title: 'Crew invite' }} />
        <ScrollView contentContainerStyle={[frame.inner, frame.innerDone]}>
          <AuthDone picture="notFound" title={deadTitle} line={deadLine}>
            {typeCode ?? plainAccount}
            <Button maxFontSizeMultiplier={MAX_FONT_SCALE} label="Not now" size="lg" variant="quiet" onPress={leave} />
          </AuthDone>
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={frame.container}>
      <Stack.Screen options={{ headerShown: false, title: 'Crew invite' }} />
      <ScrollView
        contentContainerStyle={[
          frame.inner,
          { paddingTop: insets.top + t.spacing[6], paddingBottom: insets.bottom + t.spacing[6] },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <BrandWordmark />
        {/* The crew name is the title as soon as it is known. */}
        {preview ? null : (
          <Text style={[frame.screenLine, { marginBottom: t.spacing[6] }]} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
            <DisplayWords text="Crew invite" fontSize={frame.screenLine.fontSize} />
          </Text>
        )}

        <InviteCard code={validCode} page onStatus={handleStatus} />
        {!full && !checking ? (
          <Text style={styles.body}>
            Crew members can see your picks and your status.
          </Text>
        ) : null}
        {user && switchesFestival ? <Text style={styles.body}>Joining switches you to {preview?.festivalName}.</Text> : null}
        {full ? (
          <Text style={styles.full} accessibilityLiveRegion="assertive" maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {AUTH_COPY.inviteFull}
          </Text>
        ) : null}

        {error ? (
          <LiveText style={styles.error} maxFontSizeMultiplier={MAX_FONT_SCALE}>{error}</LiveText>
        ) : null}

        <View style={styles.actions}>
          {inviteUsable && user && !full ? (
            <Button
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              label={preview ? `Join ${preview.crewName}` : 'Join crew'}
              testID="join-crew-button"
              size="lg"
              onPress={handleJoin}
              loading={joining}
              disabled={checking}
            />
          ) : null}
          {typeCode}
          {inviteUsable && !user && full ? plainAccount : null}
          {inviteUsable && !user && !full ? (
            <>
              <Button maxFontSizeMultiplier={MAX_FONT_SCALE} label="Create account to join" size="lg" onPress={() => router.push('/(auth)/register')} />
              <Button maxFontSizeMultiplier={MAX_FONT_SCALE} label="Sign in" size="lg" variant="secondary" onPress={() => router.push('/(auth)/login')} />
            </>
          ) : null}
          <View style={styles.quiet}>
            {!user && preview?.festivalId ? (
              <Button
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                label={AUTH_COPY.inviteSeeLineup}
                variant="quiet"
                loading={lineupBusy}
                onPress={() => {
                  if (lineupBusy) return;
                  // The pending invite stays so sign-up returns to this screen.
                  keepInvite.current = true;
                  setLineupBusy(true);
                  selectFestival(preview.festivalId!).then(
                    () => leaveLink(router, '/(tabs)'),
                    (err: unknown) => {
                      Sentry.captureException(err);
                      keepInvite.current = false;
                      setLineupBusy(false);
                      useUIStore.getState().showToast("Couldn't open the lineup. Try again.", { kind: 'error' });
                    },
                  );
                }}
              />
            ) : null}
            <Button maxFontSizeMultiplier={MAX_FONT_SCALE} label="Not now" variant="quiet" onPress={leave} />
          </View>
        </View>
      </ScrollView>
    </View>
  );
}
