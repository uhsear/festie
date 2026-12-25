import { ScrollView, Text, View } from 'react-native';
import { useCrewFaces, useFestival } from '@festie/shared/hooks';
import { useCrewStore, useFestivalStore } from '@festie/shared/stores';
import { FESTIE_ORIGIN, memberAvatarUrl, resolveFestivalTimeZone } from '@festie/shared/utils';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useNow } from '../../hooks/useNow';
import { useLastKnownFix } from '../../hooks/useLastKnownFix';
import { safeStageColor } from '../../lib/stageColor';
import Avatar from '../Avatar';
import EndFade, { useScrollMore } from '../EndFade';

/**
 * The crew hub's lead row: each crewmate's face, ringed in the colour of the
 * stage they stand at, with their walk time or when they were last seen.
 */
export default function CrewFacesRow() {
  const t = useTokens();
  const styles = useStyles();
  const days = useFestivalStore((s) => s.days);
  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const { getStageColor } = useFestival();
  const members = useCrewStore((s) => (s.crewMembers.length ? s.crewMembers : s.activeCrew?.members));
  const nowMs = useNow(60_000);
  const { more, scrollProps } = useScrollMore();
  const faces = useCrewFaces(nowMs, days, useLastKnownFix(), resolveFestivalTimeZone(currentFestival));
  if (faces.length === 0) return null;

  return (
    <View style={styles.wrap}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
        style={styles.scroll}
        testID="crew-faces"
        accessibilityLabel="Your crew right now"
        {...scrollProps}
      >
        {faces.map((f) => {
          const member = members?.find((m) => m.userId === f.userId);
          return (
            <View key={f.userId} style={styles.face} accessible accessibilityLabel={`${f.name}, ${f.caption}`}>
              <Avatar
                name={f.name}
                image={member ? memberAvatarUrl(member, FESTIE_ORIGIN) : undefined}
                size="md"
                borderColor={f.stageId ? safeStageColor(getStageColor(f.stageId), t.colors.border.default) : t.colors.border.default}
              />
              <Text style={styles.name} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {f.name}
              </Text>
              <Text
                style={[styles.caption, f.sos && styles.sos]}
                numberOfLines={3}
                maxFontSizeMultiplier={MAX_FONT_SCALE}
              >
                {f.caption}
              </Text>
            </View>
          );
        })}
      </ScrollView>
      <EndFade visible={more} />
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  wrap: { marginBottom: t.spacing[3] },
  scroll: { flexGrow: 0 },
  // Caption allows 3 lines so large text still reads whole. 4 faces (80 + 8 gap) fit a 361dp row; more scroll, with EndFade as the hint.
  row: { gap: t.spacing[2] },
  // The stage ring is 2 outside the disc, and the scroll view cuts what stands above its content.
  face: { width: 80, paddingTop: t.spacing[1], alignItems: 'center', gap: t.spacing[1] },
  name: { ...typeStyle('caption', 600), color: t.colors.text.primary, textAlign: 'center' },
  caption: { ...typeStyle('caption'), color: t.colors.text.secondary, textAlign: 'center' },
  sos: { ...typeStyle('caption', 700), color: t.colors.text.danger },
}));
