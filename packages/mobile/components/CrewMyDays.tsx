import { useCallback, useEffect, useMemo } from 'react';
import { View, Text, useWindowDimensions } from 'react-native';
import { retryCrewDays, useCrewStore, useUIStore } from '@festie/shared/stores';
import { useCrewDaysIndex, useFestivalEnded } from '@festie/shared/hooks';
import { myDaysPayload, formatDayChip, dayShortLabel } from '@festie/shared/utils';
import type { CrewDayAnswer, FestivalDay } from '@festie/shared/types';
import { makeStyles, typeStyle, useLargeText, MAX_FONT_SCALE } from '../hooks/useTokens';
import SegmentedControl, { type SegmentOption } from './SegmentedControl';

type Choice = CrewDayAnswer | 'none';

const OPTIONS: readonly SegmentOption<Choice>[] = [
  { value: 'going', label: 'Going' },
  { value: 'maybe', label: 'Maybe' },
  { value: 'no', label: 'Not going' },
];

const SAVE_ERROR = "Couldn't save your days. Try again.";

interface CrewMyDaysProps {
  crewId: string;
  myUserId: string;
  /** Festival days of the crew's festival; position is the day index. */
  days: readonly FestivalDay[];
  /** Width of the column that holds the card; without it, the card spans the window. */
  columnWidth?: number | null;
}

/** "Which days are you going?": one Going / Maybe / Not going control per festival day. Tap the selected answer to clear it. */
export default function CrewMyDays({ crewId, myUserId, days, columnWidth }: CrewMyDaysProps) {
  const styles = useStyles();
  const index = useCrewDaysIndex();
  const ended = useFestivalEnded();
  const setMyDays = useCrewStore((s) => s.setMyDays);
  const daysLoaded = useCrewStore((s) => s.crewDaysLoaded);
  const largeText = useLargeText();
  const windowWidth = useWindowDimensions().width;
  const width = columnWidth ?? windowWidth;
  // Beside the day, 'Not going' is cut on a narrow screen or at large text.
  const stacked = largeText || width < 375;

  useEffect(() => (daysLoaded ? undefined : retryCrewDays(crewId)), [daysLoaded, crewId]);

  const choose = useCallback(
    (dayIndex: number, current: CrewDayAnswer | undefined, picked: Choice) => {
      if (picked === 'none') return;
      const answer = picked === current ? null : picked;
      setMyDays(crewId, myUserId, myDaysPayload(index, myUserId, dayIndex, answer)).catch(() => {
        useUIStore.getState().showToast(SAVE_ERROR, { kind: 'error' });
      });
    },
    [crewId, myUserId, index, setMyDays],
  );

  // Every day shows the same three words, so the spoken label names the day.
  const dayOptions = useMemo(
    () =>
      days.map((day) =>
        OPTIONS.map((option) => ({ ...option, a11yLabel: `${option.label}, ${formatDayChip(day).a11y}`, disabled: !daysLoaded })),
      ),
    [days, daysLoaded],
  );

  if (ended || days.length === 0) return null;

  return (
    <View style={styles.card}>
      <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityRole="header">
        Which days are you going?
      </Text>
      {days.map((day, dayIndex) => {
        const chip = formatDayChip(day);
        const current = index.get(myUserId)?.get(dayIndex);
        const date = chip.date ?? (Number(day.date?.slice(8, 10)) || null);
        return (
          <View key={day.id} style={[styles.dayRow, stacked && styles.dayRowStacked]}>
            {/* Each answer already says its day and date. */}
            <View style={!stacked && styles.dayColumn} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Text style={styles.dayLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {[dayShortLabel(day, dayIndex), date].filter(Boolean).join(stacked ? ', ' : '\n')}
              </Text>
            </View>
            <View style={!stacked && styles.control}>
              <SegmentedControl<Choice>
                options={dayOptions[dayIndex] ?? OPTIONS}
                value={current ?? 'none'}
                onChange={(v) => choose(dayIndex, current, v)}
                accessibilityLabel={`${chip.label}: are you going?`}
                showHeading={false}
              />
            </View>
          </View>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  card: {
    gap: t.spacing[2],
    padding: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    // bg.primary so the segmented track (bg.secondary) reads as a control, not as part of the card.
    backgroundColor: t.colors.bg.primary,
  },
  title: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
  },
  dayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  dayRowStacked: {
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: t.spacing[1],
  },
  dayLabel: {
    ...typeStyle('caption'),
    color: t.colors.text.primary,
  },
  // One width for every day, so the controls line up. A long festival label wraps.
  dayColumn: {
    width: 64,
  },
  control: {
    flex: 1,
  },
}));
