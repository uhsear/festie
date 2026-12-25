import { View, Text } from 'react-native';
import { COPY } from '@festie/shared/constants';
import { toggleStageFilter } from '@festie/shared/utils';
import type { Stage } from '@festie/shared/types';
import AppPressable from '../AppPressable';
import { makeStyles, typeStyle, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useHaptics } from '../../hooks/useHaptics';
import { useStyles } from './styles';

// The look of a ChoiceChip on the stage chip of the schedule styles.
const useChipLook = makeStyles((t) => ({
  rest: { borderColor: t.colors.border.edge, backgroundColor: 'transparent' },
  chosen: { borderColor: t.colors.accent.aqua, backgroundColor: t.colors.bg.chosen },
  text: { ...typeStyle('label', 600), color: t.colors.text.primary },
  textChosen: { color: t.colors.text.chosen },
  rail: { width: 4, height: 16, marginRight: t.spacing[1], borderRadius: t.radii.pill },
}));

interface StageChipsProps {
  stages: Stage[];
  activeStages: string[];
  setActiveStages: (stageIds: string[]) => void;
  resolveStageColor: (stageId: string) => string;
}

/** All stages plus one chip per stage. Returns the chips only: the caller owns the scrolling row. */
export default function StageChips({ stages, activeStages, setActiveStages, resolveStageColor }: StageChipsProps) {
  const styles = useStyles();
  const look = useChipLook();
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
        <View style={[styles.stageChipBg, activeStages.length === 0 ? look.chosen : look.rest]} pointerEvents="none" />
        <Text
          style={[look.text, activeStages.length === 0 && look.textChosen]}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        >
          {COPY.schedule.allStages}
        </Text>
      </AppPressable>
      {stages.map((st) => {
        const on = activeStages.includes(st.id);
        // The bar keeps the stage's own color (matching the timeline columns):
        // the accent rule governs UI accents, not the stage palette.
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
            <View style={[styles.stageChipBg, on ? look.chosen : look.rest]} pointerEvents="none" />
            <View style={[look.rail, { backgroundColor: resolveStageColor(st.id) }]} />
            <Text
              style={[look.text, on && look.textChosen]}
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
