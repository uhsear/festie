import { useEffect, useState } from 'react';
import { View, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuthStore, useFestivalDataStore, useUIStore } from '@festie/shared/stores';
import { AUTH_COPY } from '@festie/shared/constants';
import { useInvitePreview } from '@festie/shared/hooks';
import { describeInvitePreview, inviteIsDead, inviteStatusMessage, type InviteStatus } from '@festie/shared/utils';
import type { InvitePreview } from '@festie/shared/types';
import { makeStyles, typeScaleCap, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';
import DisplayWords from './DisplayWords';
import Button from './Button';
import { useAnnounceIos } from '../hooks/useAnnounce';

const useStyles = makeStyles((t) => ({
  // A row between two hairlines, on the ground of the screen.
  row: {
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: t.colors.border.edge,
    paddingVertical: t.spacing[4],
    marginBottom: t.spacing[6],
  },
  // Roughly the height of the ready row, so the form below does not jump when the preview arrives.
  loading: { minHeight: 120, justifyContent: 'center' },
  action: { marginTop: t.spacing[3], alignSelf: 'flex-start' as const },
  name: {
    ...typeStyle('body', 600),
    color: t.colors.text.primary,
  },
  detail: {
    ...typeStyle('label', 400),
    color: t.colors.text.secondary,
    marginTop: t.spacing[1],
  },
  bigName: {
    ...typeStyle('display-xl'),
    color: t.colors.text.primary,
  },
  spot: {
    ...typeStyle('body', 600),
    color: t.colors.text.primary,
    marginTop: t.spacing[1],
    marginBottom: t.spacing[4],
  },
}));

/**
 * Shows what a person joins: the crew leads, then the room, the festival and the owner. The server does not know who sent the link, so no line says so.
 * Renders nothing without a code, and a fixed-height placeholder while loading, so it is safe on every auth screen.
 */
export default function InviteCard(props: {
  code: string | null;
  /** The join screen: the crew name is the title there, and that screen draws a dead invite and all buttons itself. */
  page?: boolean;
  onStatus?: (status: InviteStatus, preview: InvitePreview | null) => void;
}) {
  // A new key remounts the card, which fetches the preview again: the shared hook has no retry of its own.
  const [attempt, setAttempt] = useState(0);
  return <InviteCardBody key={attempt} {...props} onRetry={() => setAttempt((n) => n + 1)} />;
}

function InviteCardBody({
  code,
  page = false,
  onStatus,
  onRetry,
}: {
  code: string | null;
  page?: boolean;
  onStatus?: (status: InviteStatus, preview: InvitePreview | null) => void;
  onRetry: () => void;
}) {
  const styles = useStyles();
  const user = useAuthStore((s) => s.user);
  const router = useRouter();
  const { status, preview } = useInvitePreview(code);

  useEffect(() => {
    onStatus?.(status, preview);
    // onStatus is a state setter in the only caller that passes it; excluding it avoids loops on identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onStatus is a state setter in its only caller; identity changes must not re-run
  }, [status, preview]);

  const drawnByPage = page && inviteIsDead(status);
  const statusMessage = code && !drawnByPage && status !== 'loading' && (status !== 'ready' || !preview) ? inviteStatusMessage(status, !!user) : null;
  // accessibilityLiveRegion is Android-only, so VoiceOver needs the explicit announcement.
  useAnnounceIos(statusMessage);

  if (!code || drawnByPage) return null;

  if (status === 'loading') {
    return (
      <View style={[styles.row, styles.loading]} accessible accessibilityLiveRegion="polite" accessibilityLabel={AUTH_COPY.inviteChecking}>
        <Text style={styles.detail} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {AUTH_COPY.inviteChecking}
        </Text>
      </View>
    );
  }

  if (status !== 'ready' || !preview) {
    return (
      <View style={styles.row} accessibilityRole="alert" accessibilityLiveRegion="assertive">
        <Text style={styles.detail} maxFontSizeMultiplier={MAX_FONT_SCALE}>{statusMessage}</Text>
        {inviteIsDead(status) ? null : <Button label={AUTH_COPY.tryAgain} variant="quiet" onPress={onRetry} maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.action} />}
      </View>
    );
  }

  const { title, stateLine, festivalLine, ownerLine } = describeInvitePreview(preview);
  const facts = [stateLine, festivalLine, ownerLine].filter((l): l is string => !!l);
  const full = preview.spotsLeft <= 0;
  if (page) {
    return (
      <View>
        <Text style={styles.bigName} accessibilityRole="header" maxFontSizeMultiplier={typeScaleCap('display-xl')}>
          <DisplayWords text={title} fontSize={styles.bigName.fontSize} />
        </Text>
        {full ? null : <Text style={styles.spot} maxFontSizeMultiplier={MAX_FONT_SCALE}>{AUTH_COPY.inviteSavedSpot}</Text>}
        {facts.map((fact) => (
          <Text key={fact} style={styles.detail}>{fact}</Text>
        ))}
      </View>
    );
  }

  const lines = [
    full ? null : AUTH_COPY.inviteSavedSpot,
    ...facts,
    user ? null : full ? AUTH_COPY.inviteFull : AUTH_COPY.inviteNextStep,
  ].filter((l): l is string => !!l);
  // The pending join code stays in memory, so the join resumes after sign-up.
  const openLineup = async () => {
    try {
      await useFestivalDataStore.getState().selectFestival(preview.festivalId!);
    } catch {
      useUIStore.getState().showToast(AUTH_COPY.inviteOpenFailed, { kind: 'error' });
      return;
    }
    router.replace('/(tabs)');
  };

  return (
    <View style={styles.row}>
      {/* The words read as one element; the button below stays its own control. */}
      <View accessible accessibilityLabel={[title, ...lines].join('. ')}>
        <Text style={styles.name} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {title}
        </Text>
        {lines.map((line) => (
          <Text key={line} style={styles.detail} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {line}
          </Text>
        ))}
      </View>
      {!user && preview.festivalId ? (
        <Button
          label={AUTH_COPY.inviteSeeLineup}
          variant="quiet"
          onPress={openLineup}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={styles.action}
        />
      ) : null}
    </View>
  );
}
