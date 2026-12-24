import { useState } from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useFestivalDataStore } from '@festie/shared/stores';
import { usePicks, useSetContext } from '@festie/shared/hooks';
import { COPY, PRIORITY_LABELS } from '@festie/shared/constants';
import { artistDisplayName, spokenSetTimeRange } from '@festie/shared/utils';
import type { SetContextEntry } from '@festie/shared/utils';
import type { FestivalSet } from '@festie/shared/types';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { priorityColor } from '../lib/priorityColor';
import PriorityIcon from './PriorityIcon';
import AppPressable from './AppPressable';
import { artistOpenActions } from './ArtistName';

/** Rows shown under "Playing at the same time" before "See all"; keeps a B2B set from pushing the sections below far down the sheet. */
const OVERLAP_PREVIEW_LIMIT = 3;

/** "Also on <stage>" neighbours and "Playing at the same time". Each part hides when empty. */
export default function SetContextSection({ set }: { set: FestivalSet }) {
  const styles = useStyles();
  const t = useTokens();
  const router = useRouter();
  const { before, after, overlaps } = useSetContext(set);
  const stages = useFestivalDataStore((s) => s.stages);
  const separator = useFestivalDataStore((s) => s.currentFestival?.b2bSeparator);
  const { getMyPick } = usePicks();
  const [showAllOverlaps, setShowAllOverlaps] = useState(false);

  const stageName = (s: FestivalSet) => stages.find((st) => st.id === s.stageId)?.name ?? s.stageName ?? '';

  const showAll = showAllOverlaps || overlaps.length <= OVERLAP_PREVIEW_LIMIT + 1;
  const row = (e: SetContextEntry, lead?: string) => {
    const artist = artistDisplayName(e.set, separator);
    const stage = stageName(e.set);
    const pick = getMyPick(e.set.id);
    return (
      <AppPressable
        key={e.set.id}
        style={styles.row}
        onPress={() => router.replace(`/set/${e.set.id}`)}
        accessibilityRole="button"
        accessibilityLabel={`${COPY.setContext.openA11y(artist, stage, spokenSetTimeRange(e.set), lead)}${pick ? ` ${PRIORITY_LABELS[pick]}.` : ''}`}
        {...artistOpenActions(e.set, separator)}
      >
        <View style={styles.rowText}>
          <Text style={styles.artist} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {lead ? <Text style={styles.lead}>{`${lead}: `}</Text> : null}
            {artist}
          </Text>
          <Text style={styles.meta} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {lead ? e.time : `${stage} · ${e.time}`}
          </Text>
        </View>
        {pick ? (
          <View style={styles.pickChip}>
            <PriorityIcon priority={pick} size={t.iconSize.xs} color={priorityColor(t, pick)} filled />
            <Text style={[styles.pick, { color: priorityColor(t, pick) }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {PRIORITY_LABELS[pick]}
            </Text>
          </View>
        ) : null}
        <Ionicons
          name="chevron-forward"
          size={t.iconSize.sm}
          color={t.colors.text.muted}
          accessibilityElementsHidden
          importantForAccessibility="no"
        />
      </AppPressable>
    );
  };

  return (
    <>
      {before || after ? (
        <View style={styles.section}>
          <Text style={styles.sectionLabel} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {COPY.setContext.stageHeading(stageName(set))}
          </Text>
          {before ? row(before, COPY.setContext.before) : null}
          {after ? row(after, COPY.setContext.after) : null}
        </View>
      ) : null}
      {overlaps.length > 0 ? (
        <View style={styles.section}>
          <Text style={styles.sectionLabel} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {COPY.setContext.overlapHeading}
          </Text>
          {(showAll ? overlaps : overlaps.slice(0, OVERLAP_PREVIEW_LIMIT)).map((e) => row(e))}
          {!showAll ? (
            <AppPressable
              style={styles.row}
              onPress={() => setShowAllOverlaps(true)}
              accessibilityRole="button"
              accessibilityLabel={COPY.setContext.overlapSeeAllA11y(overlaps.length)}
            >
              <Text style={styles.seeAll} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {COPY.setContext.overlapSeeAll(overlaps.length)}
              </Text>
              <Ionicons
                name="chevron-down"
                size={t.iconSize.sm}
                color={t.colors.text.muted}
                accessibilityElementsHidden
                importantForAccessibility="no"
              />
            </AppPressable>
          ) : null}
        </View>
      ) : null}
    </>
  );
}

const useStyles = makeStyles((t) => ({
  section: { gap: t.spacing[2] },
  sectionLabel: { ...typeStyle('label', 600), color: t.colors.text.primary },
  row: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: t.spacing[2] },
  rowText: { flex: 1 },
  artist: { ...typeStyle('body', 500), color: t.colors.text.primary },
  lead: { ...typeStyle('body'), color: t.colors.text.muted },
  meta: { ...typeStyle('caption', undefined, { tabular: true }), color: t.colors.text.muted },
  pickChip: { flexDirection: 'row', alignItems: 'center', gap: t.spacing[1] },
  pick: { ...typeStyle('caption') },
  seeAll: { ...typeStyle('label', 600), color: t.colors.text.primary },
}));
