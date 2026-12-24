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
import { makeStyles, typeStyle, useLargeText } from '../hooks/useTokens';

/** "Share my picks in Discord" for an account that linked Discord. Off until the user turns it on. */
export default function DiscordSharingRow({ disabled }: { disabled?: boolean }) {
  const styles = useStyles();
  const large = useLargeText();
  // null while the first read is in flight or failed: the switch stays disabled rather than showing a guess.
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const version = useDiscordSharingVersion();
  const [loadFailed, setLoadFailed] = useState(false);
  // Bumping this re-runs the read after a failure.
  const [attempt, setAttempt] = useState(0);
  const [detailsOpen, setDetailsOpen] = useState(false);
  // Turning the switch on records consent to the full text, so that text stays on screen until sharing is known to be on.
  const sharingOn = enabled === true && !loadFailed;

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
    <View style={[styles.block, large && styles.blockLarge]}>
      <View style={styles.row}>
        <Text style={styles.title}>{DISCORD_MOBILE_COPY.sharingTitle}</Text>
        <AppSwitch
          style={{ alignSelf: 'center' }}
          value={enabled === true}
          onValueChange={(v) => void change(v)}
          disabled={enabled === null || saving || disabled}
          accessibilityLabel={DISCORD_MOBILE_COPY.sharingTitle}
        />
      </View>
      {sharingOn ? (
        <>
          <Text style={styles.help}>{DISCORD_MOBILE_COPY.sharingShort}</Text>
          <AppPressable
            style={styles.textButton}
            onPress={() => setDetailsOpen((o) => !o)}
            accessibilityRole="button"
            accessibilityLabel={DISCORD_MOBILE_COPY.sharingDetails}
            accessibilityState={{ expanded: detailsOpen }}
          >
            <Text style={styles.textButtonLabel}>{DISCORD_MOBILE_COPY.sharingDetails}</Text>
          </AppPressable>
        </>
      ) : null}
      {!sharingOn || detailsOpen ? <Text style={styles.help}>{DISCORD_MOBILE_COPY.sharingHelp}</Text> : null}
      {error ? <LiveText style={styles.error}>{error}</LiveText> : null}
      {loadFailed && !disabled ? (
        <>
          <LiveText style={styles.error}>{DISCORD_MOBILE_COPY.sharingLoadFailed}</LiveText>
          <AppPressable
            style={styles.textButton}
            onPress={() => setAttempt((n) => n + 1)}
            accessibilityRole="button"
            accessibilityLabel={PROVIDER_COPY.tryAgain}
          >
            <Text style={styles.textButtonLabel}>{PROVIDER_COPY.tryAgain}</Text>
          </AppPressable>
        </>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  // The left inset is the icon column (24) plus its gap, so the row starts where the provider names start.
  block: {
    gap: t.spacing[1],
    paddingLeft: t.spacing[4] + 24 + t.spacing[3],
    paddingRight: t.spacing[4],
    paddingBottom: t.spacing[3],
  },
  // The logo is hidden at large text, so the names start at the card padding.
  blockLarge: { paddingLeft: t.spacing[4] },
  row: { flexDirection: 'row', alignItems: 'center', gap: t.spacing[3], minHeight: 48 },
  title: { ...typeStyle('body'), color: t.colors.text.primary, flex: 1 },
  help: { ...typeStyle('caption'), color: t.colors.text.secondary },
  error: { ...typeStyle('caption'), color: t.colors.text.danger },
  textButton: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  textButtonLabel: { ...typeStyle('label', 600), color: t.colors.accent.aqua },
}));
