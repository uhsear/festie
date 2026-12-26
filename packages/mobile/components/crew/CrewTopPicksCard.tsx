import type { ReactNode } from 'react';
import { View, Text } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useCrewHub } from '@festie/shared/hooks';
import { artistDisplayName, crewPickCountLabel, CREW_TOP_PICKS_TITLE } from '@festie/shared/utils';
import { COPY } from '@festie/shared/constants';
import type { FestivalSet } from '@festie/shared/types';
import { useTokens, makeStyles, typeStyle, iconSize } from '../../hooks/useTokens';
import { useNow } from '../../hooks/useNow';
import { CONCEPT_IONICON } from '../../lib/conceptIcons';
import AppPressable from '../AppPressable';
import Button from '../Button';
import { ArtistNameRuns, artistOpenActions } from '../ArtistName';

// Card header icons and row chevrons repeat the text beside them, so screen readers skip them.
export const DECORATIVE = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const;

/** One set with its crew pick count. The row opens the set. */
export function CrewMixRow({ set, text }: { set: FestivalSet; text: string }) {
  const t = useTokens();
  const styles = useStyles();
  return (
    <AppPressable
      style={styles.mixRow}
      onPress={() => router.push(`/set/${set.id}`)}
      accessibilityRole="button"
      accessibilityLabel={`Open ${artistDisplayName(set)}. ${text}`}
      {...artistOpenActions(set)}
    >
      <View style={styles.mixText}>
        <Text style={styles.artist}>
          <ArtistNameRuns set={set} />
        </Text>
        <Text style={styles.count}>{text}</Text>
      </View>
      <Ionicons name="chevron-forward" size={iconSize.sm} color={t.colors.text.secondary} {...DECORATIVE} />
    </AppPressable>
  );
}

/**
 * The crew's top picks once the festival is over. Shows `fallback` before that, and for a crew of
 * one, which has nobody to compare with.
 */
export default function CrewTopPicksCard({ fallback = null }: { fallback?: ReactNode }) {
  const t = useTokens();
  const styles = useStyles();
  const hub = useCrewHub(useNow());
  if (!hub.isPast || hub.memberCount < 2) return fallback;
  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <Ionicons name={CONCEPT_IONICON.picks} size={iconSize.action} color={t.colors.accent.aqua} {...DECORATIVE} />
        <Text style={styles.cardTitle} accessibilityRole="header">{CREW_TOP_PICKS_TITLE}</Text>
      </View>
      {hub.howWeDid.length === 0 ? (
        <Text style={styles.emptyLine}>Your crew had no picks in common at this festival.</Text>
      ) : (
        hub.howWeDid.map((e) => <CrewMixRow key={e.set.id} set={e.set} text={crewPickCountLabel(e.count, 'picked')} />)
      )}
      <Button label={COPY.wrap.open} variant="secondary" size="sm" onPress={() => router.push('/wrap')} />
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  card: {
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.card,
    padding: t.spacing[4],
    gap: t.spacing[2],
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  cardTitle: {
    ...typeStyle('label'),
    // Text in a row keeps its full width unless it may shrink, and then runs over the card's edge.
    flexShrink: 1,
    color: t.colors.text.primary,
  },
  emptyLine: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  mixRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: t.spacing[1],
    gap: t.spacing[2],
  },
  mixText: {
    flex: 1,
    gap: t.spacing[1],
  },
  artist: {
    ...typeStyle('body', 600),
    color: t.colors.text.primary,
    flexShrink: 1,
  },
  count: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
}));
