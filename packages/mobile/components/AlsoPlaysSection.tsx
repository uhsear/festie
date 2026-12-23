import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useFestivalDataStore, useUIStore } from '@festie/shared/stores';
import { useAlsoPlays, useCanPick, useFestivalReadOnly, usePicks } from '@festie/shared/hooks';
import { mapErrorToUserMessage } from '@festie/shared/services';
import { COPY } from '@festie/shared/constants';
import { artistDisplayName } from '@festie/shared/utils';
import type { FestivalSet } from '@festie/shared/types';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import AppPressable from './AppPressable';
import { MIN_TARGET } from './set-detail/styles';

/** Other upcoming slots of the same act. Renders nothing when there are none. */
export default function AlsoPlaysSection({ set, nowMs }: { set: FestivalSet; nowMs: number }) {
  const styles = useStyles();
  const t = useTokens();
  const router = useRouter();
  const haptics = useHaptics();
  const slots = useAlsoPlays(set, nowMs);
  const festival = useFestivalDataStore((s) => s.currentFestival);
  const stages = useFestivalDataStore((s) => s.stages);
  const { getMyPick, savePick } = usePicks();
  const canPick = useCanPick();
  // An archived festival is read-only: the chip stays visible but disabled.
  const readOnly = useFestivalReadOnly();
  const [savingId, setSavingId] = useState<string | null>(null);
  const myPick = getMyPick(set.id);

  const pickToo = useCallback(
    (slotSetId: string) => {
      if (!festival || !myPick) return;
      haptics.select();
      setSavingId(slotSetId);
      savePick(festival.id, slotSetId, myPick)
        .catch((err) => {
          haptics.warning();
          useUIStore
            .getState()
            .showToast(mapErrorToUserMessage(err, "Couldn't save your pick. Try again."), { kind: 'error' });
        })
        .finally(() => setSavingId(null));
    },
    [festival, myPick, savePick, haptics],
  );

  if (slots.length === 0) return null;
  const artist = artistDisplayName(set, festival?.b2bSeparator);
  return (
    <View style={styles.section}>
      <Text style={styles.sectionLabel} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {COPY.alsoPlays.heading}
      </Text>
      {slots.map((slot) => {
        const stage = stages.find((st) => st.id === slot.set.stageId)?.name;
        const slotPicked = !!getMyPick(slot.set.id);
        const canPickToo = canPick && !!myPick && !slotPicked;
        return (
          <View key={slot.set.id} style={styles.row}>
            <AppPressable
              style={styles.rowButton}
              onPress={() => router.replace(`/set/${slot.set.id}`)}
              accessibilityRole="button"
              accessibilityLabel={`${COPY.alsoPlays.row(slot.when)}${stage ? `, ${stage}` : ''}${slotPicked ? `, ${COPY.alsoPlays.picked}` : ''}. Open this set.`}
            >
              <View style={styles.rowText}>
                <Text style={styles.when} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {slot.when}
                </Text>
                {stage ? (
                  <Text style={styles.stage} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {stage}
                  </Text>
                ) : null}
              </View>
              {slotPicked ? (
                <Text style={styles.picked} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {COPY.alsoPlays.picked}
                </Text>
              ) : null}
              <Ionicons
                name="chevron-forward"
                size={t.iconSize.sm}
                color={t.colors.text.muted}
                accessibilityElementsHidden
                importantForAccessibility="no"
              />
            </AppPressable>
            {canPickToo ? (
              <AppPressable
                style={[styles.chip, (savingId === slot.set.id || readOnly) && styles.chipDisabled]}
                disabled={savingId !== null || readOnly}
                onPress={() => pickToo(slot.set.id)}
                accessibilityRole="button"
                accessibilityLabel={COPY.alsoPlays.pickTooA11y(artist, slot.when)}
                accessibilityState={{ disabled: savingId !== null || readOnly }}
              >
                <Text
                  style={[styles.chipText, (savingId === slot.set.id || readOnly) && styles.chipTextDisabled]}
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                >
                  {COPY.alsoPlays.pickToo}
                </Text>
              </AppPressable>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  section: { gap: t.spacing[2] },
  sectionLabel: { ...typeStyle('label', 600), color: t.colors.text.primary },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  rowButton: {
    minHeight: MIN_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    flexGrow: 1,
    flexShrink: 1,
  },
  rowText: { flexGrow: 1, flexShrink: 1 },
  when: { ...typeStyle('body', 500, { tabular: true }), color: t.colors.text.primary },
  stage: { ...typeStyle('caption'), color: t.colors.text.muted },
  chip: {
    minHeight: MIN_TARGET,
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[2],
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.overlay[3],
    borderWidth: 1,
    borderColor: t.colors.border.light,
  },
  // Disabled is a token pair, never an opacity.
  chipDisabled: { backgroundColor: t.colors.bg.disabled },
  chipTextDisabled: { color: t.colors.text.disabled },
  chipText: { ...typeStyle('label'), color: t.colors.accent.aqua },
  picked: { ...typeStyle('caption'), color: t.colors.text.muted },
}));
