import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useFestivalDataStore } from '@festie/shared/stores';
import { useAlsoPicked } from '@festie/shared/hooks';
import { DISCOVER_COPY } from '@festie/shared/constants';
import { artistDisplayName, dayRowLabel, formatTime } from '@festie/shared/utils';
import { dayOfStart } from '@festie/shared/utils/calendarDays';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import AppPressable from './AppPressable';
import { artistOpenActions } from './ArtistName';

/** "People who picked this also picked". Renders nothing until the API returns sets. */
export default function AlsoPickedSection({ setId }: { setId: string }) {
  const styles = useStyles();
  const t = useTokens();
  const router = useRouter();
  const festival = useFestivalDataStore((s) => s.currentFestival);
  const stages = useFestivalDataStore((s) => s.stages);
  const days = useFestivalDataStore((s) => s.days);
  const { sets, status } = useAlsoPicked(festival?.id, setId);

  if (status !== 'ready' || sets.length === 0) return null;
  return (
    <View style={styles.section}>
      <Text style={styles.label} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {DISCOVER_COPY.alsoPicked.heading}
      </Text>
      {sets.map((set) => {
        const day = typeof set.dayIndex === 'number' ? days[set.dayIndex] : undefined;
        const detail = [
          day ? dayRowLabel(dayOfStart(day, set.startTime)) : undefined,
          set.startTime ? formatTime(set.startTime) : undefined,
          stages.find((st) => st.id === set.stageId)?.name,
        ]
          .filter(Boolean)
          .join(' · ');
        const name = artistDisplayName(set, festival?.b2bSeparator);
        return (
          <AppPressable
            key={set.id}
            style={styles.row}
            onPress={() => router.replace(`/set/${set.id}`)}
            accessibilityRole="button"
            accessibilityLabel={detail ? `${name}, ${detail}` : name}
            {...artistOpenActions(set, festival?.b2bSeparator)}
          >
            <View style={styles.rowText}>
              <Text style={styles.name} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {name}
              </Text>
              {detail ? (
                <Text style={styles.detail} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {detail}
                </Text>
              ) : null}
            </View>
            <Ionicons
              name="chevron-forward"
              size={t.iconSize.sm}
              color={t.colors.text.muted}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
          </AppPressable>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  section: { gap: t.spacing[2] },
  label: { ...typeStyle('label', 600), color: t.colors.text.primary },
  row: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: t.spacing[2] },
  rowText: { flex: 1 },
  name: { ...typeStyle('body', 500), color: t.colors.text.primary },
  detail: { ...typeStyle('caption', undefined, { tabular: true }), color: t.colors.text.muted },
}));
