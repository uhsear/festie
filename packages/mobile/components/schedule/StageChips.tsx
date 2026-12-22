import { View, Text } from 'react-native';
import { COPY } from '@festie/shared/constants';
import { toggleStageFilter } from '@festie/shared/utils';
import type { Stage } from '@festie/shared/types';
import AppPressable from '../AppPressable';
import { MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useHaptics } from '../../hooks/useHaptics';
import { useStyles } from './styles';

interface StageChipsProps {
  stages: Stage[];
  activeStages: string[];
  setActiveStages: (stageIds: string[]) => void;
  resolveStageColor: (stageId: string) => string;
}

/** All stages plus one chip per stage. Returns the chips only: the caller owns the scrolling row. */
export default function StageChips({ stages, activeStages, setActiveStages, resolveStageColor }: StageChipsProps) {
  const styles = useStyles();
  const haptics = useHaptics();
  return (
    <>
      <AppPressable
        style={styles.stageChip}
        onPress={() => {
          haptics.select();
          setActiveStages([]);
        }}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ selected: activeStages.length === 0 }}
        accessibilityLabel={COPY.schedule.allStages}
      >
        <View style={[styles.stageChipBg, activeStages.length === 0 && styles.filterChipActiveTinted]} pointerEvents="none" />
        <Text
          style={[styles.filterChipText, activeStages.length === 0 && styles.filterChipTextTinted]}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        >
          {COPY.schedule.allStages}
        </Text>
      </AppPressable>
      {stages.map((st) => {
        const on = activeStages.includes(st.id);
        // Stage dots keep their data-driven identity color (matching the
        // timeline columns) — the accent rule governs UI accents, not the
        // stage palette.
        return (
          <AppPressable
            key={st.id}
            style={styles.stageChip}
            onPress={() => {
              haptics.select();
              setActiveStages(toggleStageFilter(activeStages, stages.map((x) => x.id), st.id));
            }}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={st.name}
          >
            <View style={[styles.stageChipBg, on && styles.filterChipActiveTinted]} pointerEvents="none" />
            <View style={[styles.stageDotSmall, { backgroundColor: resolveStageColor(st.id) }]} />
            <Text
              style={[styles.filterChipText, on && styles.filterChipTextTinted]}
              maxFontSizeMultiplier={MAX_FONT_SCALE}
            >
              {st.name}
            </Text>
          </AppPressable>
        );
      })}
    </>
  );
}
