import { Text, View } from 'react-native';
import { useAuthStore, useFestivalDataStore, useFollowStore } from '@festie/shared/stores';
import { DISCOVER_COPY } from '@festie/shared/constants';
import { setTimesBannerKind } from '@festie/shared/utils';
import { makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';
import FollowButton from './FollowButton';

/** Shown for a published festival whose sets have no start times yet, with or without sets or days. */
export default function SetTimesBanner({ hPad }: { hPad: number }) {
  const styles = useStyles();
  const festival = useFestivalDataStore((s) => s.currentFestival);
  const sets = useFestivalDataStore((s) => s.sets);
  const days = useFestivalDataStore((s) => s.days);
  const hasProfile = useFestivalDataStore((s) => !!s.currentProfile);
  const user = useAuthStore((s) => s.user);
  const following = useFollowStore((s) => (festival ? s.festivalIds.includes(festival.id) : false));

  const kind = setTimesBannerKind(festival, days, sets);
  if (!festival || !kind) return null;
  const covered = following || (!!user && hasProfile);
  return (
    <View style={[styles.wrap, { marginHorizontal: hPad }]}>
      <View style={styles.text}>
        <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {kind === 'days' ? DISCOVER_COPY.banner.daysTitle : DISCOVER_COPY.banner.title}
        </Text>
        <Text style={styles.body} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {covered ? DISCOVER_COPY.banner.joined : DISCOVER_COPY.banner.guest}
        </Text>
      </View>
      {covered ? null : <FollowButton festivalId={festival.id} festivalName={festival.name} />}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    // The status line above ends flush with its chips when the Festival ready card is hidden.
    marginTop: t.spacing[2],
    marginBottom: t.spacing[3],
  },
  // One line when both texts fit; otherwise the second goes under the first.
  text: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: t.spacing[2] },
  title: { ...typeStyle('label', 600), flexShrink: 1, color: t.colors.text.primary },
  body: { ...typeStyle('caption'), flexShrink: 1, color: t.colors.text.secondary },
}));
