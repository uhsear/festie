import { View, Text } from 'react-native';
import AppPressable from '../AppPressable';
import { Ionicons } from '@expo/vector-icons';
import type { Priority } from '@festie/shared/types';
import { BULK_GENRE_PREVIEW, BULK_SCOPE_LABEL, type BulkPickGroup } from '@festie/shared/utils';
import { PRIORITY_SYMBOLS } from '@festie/shared/constants';
import { useFestivalReadOnly } from '@festie/shared/hooks';
import { useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useHaptics } from '../../hooks/useHaptics';
import { priorityColor } from '../../lib/priorityColor';
import { priorityIconName } from '../../lib/prioritySymbol';
import { useState, type Dispatch, type SetStateAction } from 'react';
import SpotifyAttribution from '../SpotifyAttribution';
import BulkPill from './BulkPill';
import { useStyles } from './styles';

const PRIORITY_CHOICES: readonly { value: Priority; label: string }[] = [
  { value: 'must', label: PRIORITY_SYMBOLS.must.short },
  { value: 'want-to-see', label: PRIORITY_SYMBOLS['want-to-see'].short },
  { value: 'maybe', label: PRIORITY_SYMBOLS.maybe.short },
];

interface PicksBulkPanelProps {
  bulkBusyKey: string | null;
  bulkOpen: boolean;
  bulkPriority: Priority;
  genreAttribution: { href: string } | null;
  genreGroups: BulkPickGroup[];
  handleBulkApply: (group: BulkPickGroup) => void;
  setBulkOpen: Dispatch<SetStateAction<boolean>>;
  setBulkPriority: Dispatch<SetStateAction<Priority>>;
  stageGroups: BulkPickGroup[];
}

export default function PicksBulkPanel({
  bulkBusyKey,
  bulkOpen,
  bulkPriority,
  genreAttribution,
  genreGroups,
  handleBulkApply,
  setBulkOpen,
  setBulkPriority,
  stageGroups,
}: PicksBulkPanelProps) {
  const styles = useStyles();
  const t = useTokens();
  const haptics = useHaptics();
  const [showAllGenres, setShowAllGenres] = useState(false);
  // Archived festivals are read-only: bulk add would only fail, so the panel hides.
  const readOnly = useFestivalReadOnly();
  if (readOnly) return null;
  return (
<View style={styles.bulkPanel}>
  <AppPressable
    style={styles.bulkHeader}
    onPress={() => {
      haptics.tap();
      setBulkOpen((v) => !v);
    }}
    accessibilityRole="button"
    accessibilityState={{ expanded: bulkOpen }}
    accessibilityLabel="Bulk add picks for all days"
  >
    <Ionicons name="add-circle-outline" size={t.iconSize.sm} color={t.colors.accent.aqua} />
    <Text style={styles.bulkHeaderText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{`Bulk add picks · ${BULK_SCOPE_LABEL}`}</Text>
    <Ionicons
      name={bulkOpen ? 'chevron-up' : 'chevron-down'}
      size={t.iconSize.sm}
      color={t.colors.text.muted}
      style={styles.bulkChevron}
    />
  </AppPressable>

  {bulkOpen && (
    <View style={styles.bulkBody}>
      <View style={styles.bulkPriorityRow}>
        <Text style={styles.bulkSubLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>Add as</Text>
        <View
          style={styles.bulkPriorityRow}
          accessibilityRole="radiogroup"
          accessibilityLabel="Priority for bulk add"
        >
        {PRIORITY_CHOICES.map((p) => {
          const active = bulkPriority === p.value;
          return (
            <AppPressable
              key={p.value}
              onPress={() => {
                haptics.select();
                setBulkPriority(p.value);
              }}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              accessibilityLabel={`${p.label} priority`}
              style={[styles.bulkChip, active && styles.bulkChipActive]}
            >
              <Ionicons name={priorityIconName(p.value)} size={t.iconSize.xs} color={priorityColor(t, p.value)} />
              <Text style={[styles.bulkChipText, active && styles.bulkChipTextActive]} maxFontSizeMultiplier={MAX_FONT_SCALE}>{p.label}</Text>
            </AppPressable>
          );
        })}
        </View>
      </View>

      {stageGroups.length > 0 && (
        <View style={styles.bulkGroup}>
          <Text style={styles.bulkSubLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>By stage</Text>
          <View style={styles.bulkPillRow}>
            {stageGroups.map((g) => (
              <BulkPill
                key={g.key}
                label={g.label}
                count={g.setIds.length}
                busy={bulkBusyKey === g.key}
                disabled={!!bulkBusyKey}
                onPress={() => handleBulkApply(g)}
              />
            ))}
          </View>
        </View>
      )}

      {genreGroups.length > 0 && (
        <View style={styles.bulkGroup}>
          <Text style={styles.bulkSubLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>By genre</Text>
          <View style={styles.bulkPillRow}>
            {(showAllGenres ? genreGroups : genreGroups.slice(0, BULK_GENRE_PREVIEW)).map((g) => (
              <BulkPill
                key={g.key}
                label={g.label}
                count={g.setIds.length}
                busy={bulkBusyKey === g.key}
                disabled={!!bulkBusyKey}
                onPress={() => handleBulkApply(g)}
              />
            ))}
          </View>
          {genreGroups.length > BULK_GENRE_PREVIEW && (
            <AppPressable
              onPress={() => {
                haptics.tap();
                setShowAllGenres((v) => !v);
              }}
              accessibilityRole="button"
              accessibilityState={{ expanded: showAllGenres }}
              style={styles.bulkChip}
            >
              <Text style={styles.bulkChipText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {showAllGenres ? 'Show fewer genres' : 'Show all genres'}
              </Text>
            </AppPressable>
          )}
          {genreAttribution ? <SpotifyAttribution href={genreAttribution.href} /> : null}
        </View>
      )}
    </View>
  )}
</View>
  );
}
