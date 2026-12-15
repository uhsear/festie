import { useEffect, useState } from 'react';
import { View, Text } from 'react-native';
import { useAuthStore } from '@festie/shared/stores';
import { AUTH_COPY } from '@festie/shared/constants';
import { useInvitePreview } from '@festie/shared/hooks';
import { describeInvitePreview, inviteIsDead, inviteStatusMessage, type InviteStatus } from '@festie/shared/utils';
import type { InvitePreview } from '@festie/shared/types';
import { makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';
import DisplayWords from './DisplayWords';
import Button from './Button';
import { useAnnounceIos } from '../hooks/useAnnounce';

const useStyles = makeStyles((t) => ({
  card: {
    backgroundColor: t.colors.bg.secondary,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    borderRadius: t.radii.default,
    padding: t.spacing[4],
    marginBottom: t.spacing[6],
  },
  // Roughly the height of the ready card, so the form below does not jump when the preview arrives.
  loading: { minHeight: 120, justifyContent: 'center' },
  title: {
    ...typeStyle('heading'),
    color: t.colors.text.primary,
  },
  detail: {
    ...typeStyle('label'),
    color: t.colors.text.secondary,
    marginTop: t.spacing[1],
  },
}));

/**
 * Shows who started the invite: crew name, spots left, festival and dates. Renders
 * nothing without a code, and a fixed-height placeholder while loading, so it is safe on every auth screen.
 */
export default function InviteCard(props: {
  code: string | null;
  onStatus?: (status: InviteStatus, preview: InvitePreview | null) => void;
}) {
  // A new key remounts the card, which fetches the preview again: the shared hook has no retry of its own.
  const [attempt, setAttempt] = useState(0);
  return <InviteCardBody key={attempt} {...props} onRetry={() => setAttempt((n) => n + 1)} />;
}

function InviteCardBody({
  code,
  onStatus,
  onRetry,
}: {
  code: string | null;
  onStatus?: (status: InviteStatus, preview: InvitePreview | null) => void;
  onRetry: () => void;
}) {
  const styles = useStyles();
  const user = useAuthStore((s) => s.user);
  const { status, preview } = useInvitePreview(code);

  useEffect(() => {
    onStatus?.(status, preview);
    // onStatus is a state setter in the only caller that passes it; excluding it avoids loops on identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onStatus is a state setter in its only caller; identity changes must not re-run
  }, [status, preview]);

  const statusMessage = code && status !== 'loading' && (status !== 'ready' || !preview) ? inviteStatusMessage(status, !!user) : null;
  // accessibilityLiveRegion is Android-only, so VoiceOver needs the explicit announcement.
  useAnnounceIos(statusMessage);

  if (!code) return null;

  if (status === 'loading') {
    return (
      <View style={[styles.card, styles.loading]} accessible accessibilityLiveRegion="polite" accessibilityLabel={AUTH_COPY.inviteChecking}>
        <Text style={styles.detail} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {AUTH_COPY.inviteChecking}
        </Text>
      </View>
    );
  }

  if (status !== 'ready' || !preview) {
    return (
      <View style={styles.card} accessibilityRole="alert" accessibilityLiveRegion="assertive">
        <Text style={styles.detail} maxFontSizeMultiplier={MAX_FONT_SCALE}>{statusMessage}</Text>
        {inviteIsDead(status) ? null : <Button label="Try again" variant="ghost" onPress={onRetry} maxFontSizeMultiplier={MAX_FONT_SCALE} />}
      </View>
    );
  }

  const { title, stateLine, festivalLine, ownerLine } = describeInvitePreview(preview);
  const lines = [stateLine, festivalLine, ownerLine].filter((l): l is string => !!l);
  return (
    <View style={styles.card} accessible accessibilityLabel={['Crew invitation', title, ...lines, ...(user ? [] : [AUTH_COPY.inviteNextStep])].join('. ')}>
      <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        <DisplayWords text={title} fontSize={styles.title.fontSize} />
      </Text>
      {lines.map((line) => (
        <Text key={line} style={styles.detail} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {line}
        </Text>
      ))}
      {user ? null : (
        <Text style={styles.detail} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {AUTH_COPY.inviteNextStep}
        </Text>
      )}
    </View>
  );
}
