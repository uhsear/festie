import { useRef, useState } from 'react';
import { ScrollView, Text, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import { DISCORD_MOBILE_COPY } from '@festie/shared/constants/discordMobileCopy';
import { mapErrorToUserMessage } from '@festie/shared/services';
import { setDiscordSharing } from '@festie/shared/services/discordSharing';
import Button from './Button';
import DialogShell from './DialogShell';
import DiscordFailure from './DiscordFailure';
import SheetTitle from './SheetTitle';
import { closeDiscordConsent, notifyDiscordSharingChanged, useDiscordConsentOpen } from '../lib/discordConsent';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { makeStyles, typeStyle, useLargeText } from '../hooks/useTokens';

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
    <DialogShell visible={open} onClose={() => { if (!busy) close(); }} cardStyle={styles.question}>
      {/* Only the words scroll, as in AskHost: both answers stay in view. */}
      <ScrollView ref={words} bounces={false} style={styles.words} contentContainerStyle={styles.content} onContentSizeChange={showReason}>
        <SheetTitle>{DISCORD_MOBILE_COPY.consentTitle}</SheetTitle>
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
  question: { gap: t.spacing[5] },
  words: { flexGrow: 0 },
  content: { gap: t.spacing[2] },
  body: { ...typeStyle('body'), color: t.colors.text.secondary },
  answers: { gap: t.spacing[2] },
  sideBySide: { flexDirection: 'row' },
  half: { flex: 1 },
}));
