import { useRef, useState } from 'react';
import { ScrollView, Text, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import { DISCORD_MOBILE_COPY } from '@festie/shared/constants/discordMobileCopy';
import { mapErrorToUserMessage } from '@festie/shared/services';
import { setDiscordSharing } from '@festie/shared/services/discordSharing';
import Button from './Button';
import DialogShell from './DialogShell';
import DiscordFailure from './DiscordFailure';
import DisplayWords from './DisplayWords';
import { closeDiscordConsent, notifyDiscordSharingChanged, useDiscordConsentOpen } from '../lib/discordConsent';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { makeStyles, MAX_FONT_SCALE, typeStyle, useLargeText } from '../hooks/useTokens';

/** Asks once, right after a Discord link or signup, whether people in party favors may compare this user's picks. Sharing stays off until Allow. After a failed save it stays open with the reason. */
export default function DiscordConsentHost() {
  const styles = useStyles();
  const open = useDiscordConsentOpen();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const words = useRef<ScrollViewInstance>(null);
  const reduceMotion = useReduceMotion();
  const large = useLargeText();
  const stacked = useWindowDimensions().width < 360 || large;

  const close = () => {
    setFailed(null);
    closeDiscordConsent();
  };

  /** The reason stands after the words, so scroll them to their end when it comes. */
  const showReason = () => {
    if (failed) words.current?.scrollToEnd({ animated: !reduceMotion });
  };

  const allow = async () => {
    setBusy(true);
    setFailed(null);
    try {
      await setDiscordSharing(true);
      notifyDiscordSharingChanged();
      close();
    } catch (err) {
      console.warn('discord sharing: could not turn on', err);
      setFailed(mapErrorToUserMessage(err, DISCORD_MOBILE_COPY.sharingFailed));
    } finally {
      setBusy(false);
    }
  };

  return (
    // While a save runs the question stays open, so its reason cannot wait for the next one.
    <DialogShell visible={open} onClose={() => { if (!busy) close(); }} cardStyle={styles.card}>
      <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityRole="header">
        <DisplayWords text={DISCORD_MOBILE_COPY.consentTitle} fontSize={styles.title.fontSize} />
      </Text>
      {/* Only the words scroll: both answers stay in view. */}
      <ScrollView ref={words} bounces={false} style={styles.words} contentContainerStyle={styles.content} onContentSizeChange={showReason}>
        <Text style={styles.body}>{DISCORD_MOBILE_COPY.consentBody}</Text>
        <Text style={styles.body}>{DISCORD_MOBILE_COPY.roleNotice}</Text>
        {/* With the words, not above the answers: at large text it would leave the words no room. */}
        {failed ? <DiscordFailure text={failed} /> : null}
      </ScrollView>
      {/* Both choices are the same Button at the same size and variant, so neither one is pushed. */}
      <View style={[styles.answers, !stacked && styles.sideBySide]}>
        <Button variant="secondary" size="lg" style={!stacked && styles.half} label={DISCORD_MOBILE_COPY.consentDeny} disabled={busy} onPress={close} />
        <Button variant="secondary" size="lg" style={!stacked && styles.half} label={DISCORD_MOBILE_COPY.consentAllow} loading={busy} onPress={() => void allow()} />
      </View>
    </DialogShell>
  );
}

const useStyles = makeStyles((t) => ({
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: t.colors.bg.card,
    borderRadius: t.radii.lg,
    borderWidth: 1,
    borderColor: t.colors.border.edge,
    padding: t.spacing[5],
  },
  title: { ...typeStyle('display-sm'), color: t.colors.text.primary, marginBottom: t.spacing[3] },
  // Takes the room that the title and the answers leave.
  words: { flexGrow: 0, flexShrink: 1 },
  content: { gap: t.spacing[3] },
  body: { ...typeStyle('body'), color: t.colors.text.secondary },
  answers: { gap: t.spacing[2], borderTopWidth: 1, borderTopColor: t.colors.border.edge, marginTop: t.spacing[3], paddingTop: t.spacing[4] },
  sideBySide: { flexDirection: 'row' },
  half: { flex: 1 },
}));
