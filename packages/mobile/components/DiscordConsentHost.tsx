import { useState } from 'react';
import { Text } from 'react-native';
import { DISCORD_MOBILE_COPY } from '@festie/shared/constants/discordMobileCopy';
import { setDiscordSharing } from '@festie/shared/services/discordSharing';
import { useUIStore } from '@festie/shared/stores';
import AppPressable from './AppPressable';
import Button from './Button';
import DialogShell from './DialogShell';
import { closeDiscordConsent, notifyDiscordSharingChanged, useDiscordConsentOpen } from '../lib/discordConsent';
import { makeStyles, typeStyle } from '../hooks/useTokens';

/** Asks once, right after a Discord link or signup, whether people in party favors may compare this user's picks. Sharing stays off until Allow. */
export default function DiscordConsentHost() {
  const styles = useStyles();
  const open = useDiscordConsentOpen();
  const [busy, setBusy] = useState(false);

  const allow = async () => {
    setBusy(true);
    try {
      await setDiscordSharing(true);
      notifyDiscordSharingChanged();
      closeDiscordConsent();
    } catch (err) {
      console.warn('discord sharing: could not turn on', err);
      useUIStore.getState().showToast(DISCORD_MOBILE_COPY.sharingFailed, { kind: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <DialogShell visible={open} onClose={closeDiscordConsent} cardStyle={styles.card} contentStyle={styles.content} scroll>
      <Text style={styles.title} accessibilityRole="header">
        {DISCORD_MOBILE_COPY.consentTitle}
      </Text>
      <Text style={styles.body}>{DISCORD_MOBILE_COPY.consentBody}</Text>
      <Button label={DISCORD_MOBILE_COPY.consentAllow} loading={busy} onPress={() => void allow()} />
      <AppPressable
        style={styles.notNow}
        onPress={closeDiscordConsent}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={DISCORD_MOBILE_COPY.consentNotNow}
      >
        <Text style={styles.notNowText}>{DISCORD_MOBILE_COPY.consentNotNow}</Text>
      </AppPressable>
    </DialogShell>
  );
}

const useStyles = makeStyles((t) => ({
  card: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.lg,
    borderWidth: 1,
    borderColor: t.colors.border.light,
    padding: t.spacing[5],
  },
  content: { gap: t.spacing[3] },
  title: { ...typeStyle('title'), color: t.colors.text.primary },
  body: { ...typeStyle('body'), color: t.colors.text.secondary },
  notNow: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  notNowText: { ...typeStyle('label', 600), color: t.colors.text.primary },
}));
