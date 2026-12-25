import type { Ref } from 'react';
import { Text, View, type HostInstance } from 'react-native';
import Sign from './Sign';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';

/** What went wrong with a whole form, above its button. TalkBack says it at once; the screen tells VoiceOver with useAnnounceIos. */
// shortcut: the same card as the Notice of the kit, use that one when it is on main.
export default function AuthNotice({ text, wordsRef }: { text: string; wordsRef: Ref<HostInstance> }) {
  const t = useTokens();
  const styles = useStyles();
  return (
    <View ref={wordsRef} style={styles.card} accessible accessibilityRole="alert" accessibilityLiveRegion="assertive">
      <Sign name="circle-alert" size={t.iconSize.md} color={t.colors.text.danger} />
      <Text style={styles.words}>{text}</Text>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 60,
    paddingVertical: t.spacing[3],
    paddingHorizontal: t.spacing[4],
    marginBottom: t.spacing[4],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.edge,
    backgroundColor: t.colors.bg.card,
  },
  words: { ...typeStyle('label', 400), color: t.colors.text.primary, flex: 1, marginLeft: t.spacing[3] },
}));
