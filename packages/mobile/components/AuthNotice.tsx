import { Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { FESTIE_ICON_TAB_STROKE, FESTIE_ICON_VIEWBOX } from '@festie/shared/brand';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';

/** What went wrong with a whole form, above its button. TalkBack says it at once; the screen tells VoiceOver with useAnnounceIos. */
// shortcut: the same card as the Notice of the kit, use that one when it is on main.
export default function AuthNotice({ text }: { text: string }) {
  const t = useTokens();
  const styles = useStyles();
  return (
    <View style={styles.card} accessible accessibilityRole="alert" accessibilityLiveRegion="assertive">
      <Svg
        width={t.iconSize.md}
        height={t.iconSize.md}
        viewBox={FESTIE_ICON_VIEWBOX}
        fill="none"
        stroke={t.colors.text.danger}
        strokeWidth={FESTIE_ICON_TAB_STROKE}
        strokeLinecap="round"
      >
        <Path d="M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0 -18M12 8v5M12 16h.01" />
      </Svg>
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
