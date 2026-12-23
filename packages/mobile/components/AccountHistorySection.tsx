import { useEffect, useState } from 'react';
import { View, Text } from 'react-native';
import { useRouter } from 'expo-router';
import Animated, { FadeIn } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { duration as motionDuration } from '@festie/shared/tokens';
import { useFestivalReadOnly } from '@festie/shared/hooks';
import { fetchLifetime, mapErrorToUserMessage } from '@festie/shared/services';
import { useAuthStore, useFestivalDataStore } from '@festie/shared/stores';
import type { LifetimeResponse } from '@festie/shared/types';
import { festivalPhase, formatDateSpan } from '@festie/shared/utils';
import { RATING_LABEL } from '@festie/shared/constants';
import { RATING_IONICON } from '../lib/ratingIcon';
import { Skeleton } from './Skeleton';
import AppPressable from './AppPressable';
import Button from './Button';
import LoadErrorState from './LoadErrorState';
import { makeStyles, typeStyle, useLargeText, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { ArtistNameRow } from './ArtistName';

interface AccountHistorySectionProps {
  /** Bumping this (from the screen's pull-to-refresh) re-fetches the history. */
  refreshSignal?: number;
}

/**
 * History surface for the mobile Account screen (M3). Fetches GET
 * /ratings/lifetime and renders lifetime totals, a per-festival timeline, and
 * all-time top artists. Mirrors the web HistorySection; reuses the wrap
 * stat-card styling. Empty (zero ratings) renders a clean empty state.
 */
export default function AccountHistorySection({ refreshSignal = 0 }: AccountHistorySectionProps) {
  const t = useTokens();
  const styles = useStyles();
  // Theme tokens keep the top-three ring visible on Daylight (fixed pastels were 1.5:1).
  const medal = [t.colors.accent.amber, t.colors.text.secondary, t.colors.text.muted] as const;
  const reduceMotion = useReduceMotion();
  const largeText = useLargeText();
  const router = useRouter();
  const currentFestival = useFestivalDataStore((s) => s.currentFestival);
  const festivalDays = useFestivalDataStore((s) => s.days);
  const readOnly = useFestivalReadOnly();
  // Auth gate: /ratings/lifetime 401s for guests (section can be mounted
  // eagerly by NativeTabs even when the user never opens Account).
  const user = useAuthStore((s) => s.user);

  const [data, setData] = useState<LifetimeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- genuine data-fetch side effect: flip loading on before the async GET /ratings/lifetime; loading tracks the in-flight request, not render inputs.
    setLoading(true);
    setError(null);
    fetchLifetime()
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(mapErrorToUserMessage(err, 'Could not load history.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user, reload, refreshSignal]);

  if (!user) return null;

  // First-load only: show the skeleton while there is nothing to show yet. A
  // background refresh (pull-to-refresh bumps refreshSignal) keeps loading=true
  // but data is already populated, so we must NOT flash the loaded card back to
  // a skeleton — render the stale data until the fresh fetch resolves.
  if (loading && !data) {
    // Only the timeline card: one festival has no stat tiles, so drawing them here would make it jump.
    return (
      <View style={styles.card}>
        <Skeleton width={140} height={12} radius={t.radii.xs} />
        <View style={{ height: t.spacing[2] }} />
        <Skeleton width="100%" height={14} radius={t.radii.xs} />
        <View style={{ height: t.spacing[2] }} />
        <Skeleton width="80%" height={12} radius={t.radii.xs} />
      </View>
    );
  }

  // Same rule as the skeleton: only let an error replace the card when there is
  // no prior data. A failed background refresh keeps the stale (still-useful)
  // history visible rather than swapping it for an error panel.
  if (error && !data) {
    return (
      <LoadErrorState
        title="Couldn’t load your history"
        message={error}
        action={{ label: 'Try again', onPress: () => setReload((n) => n + 1) }}
      />
    );
  }

  const totals = data?.totals;
  const byFestival = data?.byFestival ?? [];
  const topArtists = data?.topArtists ?? [];
  const seenMost = (data?.seenMost ?? []).slice(0, 5);

  const chevron = (
    <Ionicons
      name="chevron-forward"
      size={t.iconSize.sm}
      color={t.colors.text.muted}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );

  const seenMostCard =
    seenMost.length > 0 ? (
      <View style={styles.card}>
        <View style={styles.cardHead}>
          <Ionicons
            name="repeat-outline"
            size={t.iconSize.compact}
            color={t.colors.text.secondary}
            style={styles.cardHeadIcon}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          />
          <Text style={styles.cardLabel} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Artists you&apos;ve seen most
          </Text>
        </View>
        {seenMost.map((r, i) => (
          <ArtistNameRow
            key={r.artist}
            name={r.artist}
            detail={`${r.festivals} festivals`}
            style={[styles.artistRow, i === seenMost.length - 1 && styles.lastRow]}
          >
            <View style={styles.artistCell}>
              <Text style={styles.artistName} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {r.artist}
              </Text>
            </View>
            <Text style={styles.artistMeta} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {r.festivals} festivals
            </Text>
            {chevron}
          </ArtistNameRow>
        ))}
      </View>
    ) : null;

  if (!totals || totals.totalRated === 0) {
    const empty = (
      <View style={[styles.card, styles.centered]}>
        <View style={styles.emptyIcon}>
          <Ionicons
            name="time-outline"
            size={t.iconSize.lg}
            color={t.colors.accent.aqua}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          />
        </View>
        <Text style={styles.emptyTitle}>No history yet</Text>
        <Text style={styles.emptyText}>Rate sets at a festival and your year-over-year timeline builds here.</Text>
        {currentFestival && !readOnly && ['live', 'post'].includes(festivalPhase(currentFestival, festivalDays) ?? '') ? (
          <Button
            label={`Rate sets from ${currentFestival.name}`}
            variant="secondary"
            size="sm"
            onPress={() => router.push({ pathname: '/rate', params: { festival: currentFestival.id } })}
          />
        ) : null}
      </View>
    );
    if (!seenMostCard) return empty;
    return (
      <View style={styles.wrap}>
        {empty}
        {seenMostCard}
      </View>
    );
  }

  const Wrapper = reduceMotion ? View : Animated.View;
  const avg = totals.avgRating != null ? `${totals.avgRating.toFixed(1)} of 5` : '—';

  return (
    <Wrapper entering={reduceMotion ? undefined : FadeIn.duration(motionDuration.med)} style={styles.wrap}>
      {/* Lifetime totals. With one festival they only repeat its timeline row. */}
      {byFestival.length > 1 ? (
        <View style={styles.statGrid}>
          <Stat icon="musical-notes-outline" label="Festivals" value={String(totals.festivalsAttended)} />
          <Stat icon="checkmark-circle-outline" label="Sets rated" value={String(totals.totalRated)} />
          <Stat label="Avg rating" value={avg} accent />
          <Stat icon="time-outline" label="Hours" value={(totals.totalHours ?? 0).toFixed(1)} />
        </View>
      ) : null}

      {/* Per-festival timeline */}
      {byFestival.length > 0 ? (
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <Ionicons
              name="calendar-outline"
              size={t.iconSize.compact}
              color={t.colors.text.secondary}
              style={styles.cardHeadIcon}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            />
            <Text style={styles.cardLabel}>Your festival timeline</Text>
          </View>
          {byFestival.map((f, i) => {
            const span = formatDateSpan(f.startDate, f.endDate);
            const hours = (f.totalHours ?? 0).toFixed(1);
            const facts = [
              `${f.totalRated} rated`,
              f.avgRating != null ? `avg ${f.avgRating.toFixed(1)} of 5` : null,
              `${f.stagesVisited} ${f.stagesVisited === 1 ? 'stage' : 'stages'}`,
              `${f.daysAttended} ${f.daysAttended === 1 ? 'day' : 'days'}`,
              hours === '1.0' ? '1 hour' : `${hours} hours`,
            ];
            return (
              <AppPressable
                key={f.festivalId}
                style={[styles.festRow, i === byFestival.length - 1 && styles.lastRow]}
                onPress={() => router.push({ pathname: '/wrap', params: { festival: f.festivalId } })}
                activeOpacity={0.8}
                accessibilityRole="link"
                accessibilityLabel={`Open your ${f.festivalName || f.festivalId} wrap. ${facts.filter(Boolean).join(', ')}`}
              >
                <View style={styles.festBody}>
                  <View style={styles.festHead}>
                    <Text style={styles.festName} numberOfLines={1}>
                      {f.festivalName || f.festivalId}
                    </Text>
                    {span ? <Text style={styles.festDate}>{span}</Text> : null}
                  </View>
                  <Text style={styles.festFacts}>{facts.filter(Boolean).join(' · ')}</Text>
                </View>
                <Ionicons
                  name="chevron-forward"
                  size={t.iconSize.sm}
                  color={t.colors.text.muted}
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                />
              </AppPressable>
            );
          })}
        </View>
      ) : null}

      {/* All-time top artists */}
      {topArtists.length > 0 ? (
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <Ionicons
              name="trophy-outline"
              size={t.iconSize.compact}
              color={t.colors.text.secondary}
              style={styles.cardHeadIcon}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            />
            <Text style={styles.cardLabel}>Your all-time top artists</Text>
          </View>
          {topArtists.map((a, i) => {
            const facts = [
              RATING_LABEL[a.bestRating] ?? `${a.bestRating}/5`,
              ...(a.timesRated > 1 ? [`rated ${a.timesRated} times`] : []),
            ];
            const rating = (
              <View style={styles.artistMetaWrap}>
                <Ionicons
                  name={RATING_IONICON[a.bestRating] ?? 'trophy'}
                  size={t.iconSize.xs}
                  color={t.colors.text.secondary}
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                />
                <Text style={styles.artistMeta}>{facts.join(' · ')}</Text>
              </View>
            );
            return (
              <ArtistNameRow
                key={a.artist}
                name={a.artist}
                detail={[`number ${i + 1}`, ...facts].join(', ')}
                style={[styles.artistRow, i === topArtists.length - 1 && styles.lastRow]}
              >
                <View style={[styles.rank, i < 3 && { borderColor: medal[i] }]}>
                  <Text style={styles.rankText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{i + 1}</Text>
                </View>
                <View style={styles.artistCell}>
                  <Text style={styles.artistName} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {a.artist}
                  </Text>
                  {largeText ? rating : null}
                </View>
                {largeText ? null : rating}
                {chevron}
              </ArtistNameRow>
            );
          })}
        </View>
      ) : null}

      {seenMostCard}
    </Wrapper>
  );
}

function Stat({
  icon,
  label,
  value,
  accent,
}: {
  icon?: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
  accent?: boolean;
}) {
  const t = useTokens();
  const styles = useStyles();
  return (
    <View style={styles.stat}>
      <View style={styles.statHead}>
        {icon ? (
          <Ionicons
            name={icon}
            size={t.iconSize.xs}
            color={accent ? t.colors.accent.aqua : t.colors.text.secondary}
            style={styles.statIcon}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          />
        ) : null}
        <Text style={styles.statLabel} numberOfLines={1}>
          {label}
        </Text>
      </View>
      <Text style={[styles.statValue, accent && styles.statValueAccent]}>{value}</Text>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  wrap: {
    gap: t.spacing[3],
  },
  card: {
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    padding: t.spacing[4],
    gap: t.spacing[2],
  },
  centered: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing[2],
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: t.spacing[1],
  },
  cardHeadIcon: {
    marginRight: t.spacing[2],
  },
  cardLabel: {
    ...typeStyle('label'),
    color: t.colors.text.secondary,
  },
  statGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
  stat: {
    flexGrow: 1,
    flexBasis: '47%',
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    padding: t.spacing[3],
    gap: t.spacing[1],
  },
  statHead: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statIcon: {
    marginRight: t.spacing[1],
  },
  statLabel: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    textTransform: 'uppercase',
    flexShrink: 1,
  },
  statValue: {
    ...typeStyle('title'),
    color: t.colors.text.primary,
  },
  statValueAccent: {
    color: t.colors.accent.aqua,
  },
  festRow: {
    borderBottomWidth: 1,
    borderBottomColor: t.colors.border.default,
    paddingBottom: t.spacing[3],
    paddingTop: t.spacing[1],
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
  },
  festBody: {
    flex: 1,
    gap: t.spacing[2],
  },
  lastRow: {
    borderBottomWidth: 0,
    paddingBottom: 0,
  },
  festHead: {
    flexDirection: 'column',
    gap: 2,
  },
  festName: {
    ...typeStyle('body', 600),
    color: t.colors.text.primary,
  },
  festDate: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  festFacts: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  artistRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    borderBottomWidth: 1,
    borderBottomColor: t.colors.border.default,
    paddingVertical: t.spacing[2],
    minHeight: t.minTarget,
  },
  rank: {
    width: 24,
    height: 24,
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.light,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankText: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  artistCell: {
    flex: 1,
  },
  artistName: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  artistMetaWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  artistMeta: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  emptyIcon: {
    width: 48,
    height: 48,
    borderRadius: t.radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.colors.aquaAlpha[10],
    marginBottom: t.spacing[1],
  },
  emptyTitle: {
    ...typeStyle('body', 600),
    color: t.colors.text.primary,
    textAlign: 'center',
  },
  emptyText: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    textAlign: 'center',
  },
}));
