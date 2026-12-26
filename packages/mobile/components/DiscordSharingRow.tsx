import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { PROVIDER_COPY } from '@festie/shared/constants';
import { DISCORD_MOBILE_COPY } from '@festie/shared/constants/discordMobileCopy';
import { mapErrorToUserMessage } from '@festie/shared/services';
import { getDiscordSharing, setDiscordSharing } from '@festie/shared/services/discordSharing';
import AppSwitch from './AppSwitch';
import Button from './Button';
import DiscordFailure from './DiscordFailure';
import Sign from './Sign';
import { notifyDiscordSharingChanged, useDiscordSharingVersion } from '../lib/discordConsent';
import { makeStyles, typeStyle, useLargeText } from '../hooks/useTokens';

/** "Share my picks in Discord" for an account that linked Discord. Off until the user turns it on. */
export default function DiscordSharingRow({ disabled }: { disabled?: boolean }) {
  const styles = useStyles();
  const large = useLargeText();
  // null while the first read is in flight or failed: the switch stays disabled rather than showing a guess.
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  // A save that failed, with the answer that "Try again" sends once more.
  const [failed, setFailed] = useState<{ reason: string; next: boolean } | null>(null);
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
    setFailed(null);
    try {
      setEnabled(await setDiscordSharing(next));
      notifyDiscordSharingChanged();
    } catch (err) {
      setFailed({ reason: mapErrorToUserMessage(err, DISCORD_MOBILE_COPY.sharingFailed), next });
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
          <Button
            variant="quiet"
            icon={(size, color) => <Sign name="info" size={size} color={color} />}
            style={styles.textButton}
            label={DISCORD_MOBILE_COPY.sharingDetails}
            onPress={() => setDetailsOpen((o) => !o)}
            accessibilityState={{ expanded: detailsOpen }}
          />
        </>
      ) : null}
      {!sharingOn || detailsOpen ? <Text style={styles.help}>{DISCORD_MOBILE_COPY.sharingHelp}</Text> : null}
      {failed ? (
        <DiscordFailure
          text={failed.reason}
          action={<Button variant="quiet" label={PROVIDER_COPY.tryAgain} disabled={disabled} onPress={() => void change(failed.next)} />}
        />
      ) : null}
      {loadFailed && !disabled ? (
        <DiscordFailure
          text={DISCORD_MOBILE_COPY.sharingLoadFailed}
          action={<Button variant="quiet" label={PROVIDER_COPY.tryAgain} onPress={() => setAttempt((n) => n + 1)} />}
        />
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
  title: { ...typeStyle('body', 600), color: t.colors.text.primary, flex: 1 },
  help: { ...typeStyle('label', 400, { brandFace: true }), color: t.colors.text.secondary },
  textButton: { minHeight: 44, alignSelf: 'flex-start', marginTop: t.spacing[1] },
}));
