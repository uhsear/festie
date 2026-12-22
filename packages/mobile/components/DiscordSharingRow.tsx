import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { PROVIDER_COPY } from '@festie/shared/constants';
import { DISCORD_MOBILE_COPY } from '@festie/shared/constants/discordMobileCopy';
import { mapErrorToUserMessage } from '@festie/shared/services';
import { getDiscordSharing, setDiscordSharing } from '@festie/shared/services/discordSharing';
import AppPressable from './AppPressable';
import AppSwitch from './AppSwitch';
import LiveText from './LiveText';
import { notifyDiscordSharingChanged, useDiscordSharingVersion } from '../lib/discordConsent';
import { makeStyles, typeStyle } from '../hooks/useTokens';

/** "Share my picks in Discord" for an account that linked Discord. Off until the user turns it on. */
export default function DiscordSharingRow({ disabled }: { disabled?: boolean }) {
  const styles = useStyles();
  // null while the first read is in flight or failed: the switch stays disabled rather than showing a guess.
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const version = useDiscordSharingVersion();
  const [loadFailed, setLoadFailed] = useState(false);
  // Bumping this re-runs the read after a failure.
  const [attempt, setAttempt] = useState(0);

  // Offline mode disables the row, so it reads nothing then and reads again once it is enabled.
  useEffect(() => {
    if (disabled) return;
    let live = true;
    getDiscordSharing()
      .then((v) => {
        if (!live) return;
        setEnabled(v);
        setLoadFailed(false);
      })
      .catch((err) => {
        console.warn('discord sharing: could not load', err);
        if (live) setLoadFailed(true);
      });
    return () => {
      live = false;
    };
  }, [version, disabled, attempt]);

  const change = async (next: boolean) => {
    setSaving(true);
    setError(null);
    try {
      setEnabled(await setDiscordSharing(next));
      notifyDiscordSharingChanged();
    } catch (err) {
      setError(mapErrorToUserMessage(err, DISCORD_MOBILE_COPY.sharingFailed));
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.row}>
      <View style={styles.body}>
        <Text style={styles.title}>{DISCORD_MOBILE_COPY.sharingTitle}</Text>
        <Text style={styles.help}>{DISCORD_MOBILE_COPY.sharingHelp}</Text>
        {error ? <LiveText style={styles.error}>{error}</LiveText> : null}
        {loadFailed && !disabled ? (
          <>
            <LiveText style={styles.error}>{DISCORD_MOBILE_COPY.sharingLoadFailed}</LiveText>
            <AppPressable
              style={styles.retry}
              onPress={() => setAttempt((n) => n + 1)}
              accessibilityRole="button"
              accessibilityLabel={PROVIDER_COPY.tryAgain}
            >
              <Text style={styles.retryText}>{PROVIDER_COPY.tryAgain}</Text>
            </AppPressable>
          </>
        ) : null}
      </View>
      <AppSwitch
        value={enabled === true}
        onValueChange={(v) => void change(v)}
        disabled={enabled === null || saving || disabled}
        accessibilityLabel={DISCORD_MOBILE_COPY.sharingTitle}
      />
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
  },
  body: { flex: 1, gap: t.spacing[1] },
  title: { ...typeStyle('body'), color: t.colors.text.primary },
  help: { ...typeStyle('caption'), color: t.colors.text.secondary },
  error: { ...typeStyle('caption'), color: t.colors.text.danger },
  retry: { minHeight: 44, justifyContent: 'center' },
  retryText: { ...typeStyle('label', 600), color: t.colors.accent.aqua },
}));
