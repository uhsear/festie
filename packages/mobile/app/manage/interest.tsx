import { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchAdminFestival, mapErrorToUserMessage } from '@festie/shared/services';
import { describeEngagementCount, fetchManageEngagement } from '@festie/shared/services/organizer';
import { ORGANIZER_COPY } from '@festie/shared/constants/organizerCopy';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import { formatFestivalDate, formatTime } from '@festie/shared/utils';
import AppPressable from '../../components/AppPressable';
import EmptyState from '../../components/EmptyState';
import LoadErrorState from '../../components/LoadErrorState';
import LoadingState from '../../components/LoadingState';
import { makeStyles, typeStyle } from '../../hooks/useTokens';

/**
 * How many people picked each set, for a verified organization's own live festival (mirrors web ManageInterest).
 * The server sends nothing until enough people joined and hides every count below the floor, so no single person shows.
 */

const COPY = ORGANIZER_COPY.interestScreen;
const TOP_ROWS = 20;

type Engagement = Awaited<ReturnType<typeof fetchManageEngagement>>;
type Day = { label?: string; date?: string; sets?: { id?: string; artist?: string; stageName?: string | null; startTime?: string | null; stageId?: string | null }[] };
type Loaded = { engagement: Engagement; days: Day[]; stages: Map<string, string> };

const param = (v: string | string[] | undefined) => (typeof v === 'string' && v.length > 0 ? v : null);

export default function ManageInterestScreen() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const p = useLocalSearchParams<{ id?: string; name?: string }>();
  const festivalId = param(p.id);
  const festivalName = param(p.name);
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(async () => {
    if (!festivalId) return;
    setError(null);
    setData(null);
    try {
      const [engagement, full] = await Promise.all([fetchManageEngagement(festivalId), fetchAdminFestival(festivalId, 'manage')]);
      const detail = full as unknown as { days?: Day[]; stages?: { id?: string; name?: string }[] };
      const stages = new Map<string, string>();
      for (const s of detail.stages ?? []) if (s.id && s.name) stages.set(s.id, s.name);
      setData({ engagement, days: detail.days ?? [], stages });
    } catch (e) {
      setError(e);
    }
  }, [festivalId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load-once fetch of the festival's interest.
    void load();
  }, [load]);

  const screenOptions = { title: festivalName ? `${COPY.title}: ${festivalName}` : COPY.title, headerShown: true } as const;
  const shell = (children: React.ReactNode) => (
    <View style={styles.screen}>
      <Stack.Screen options={screenOptions} />
      {children}
    </View>
  );

  if (!festivalId) return shell(<EmptyState icon="alert-circle-outline" title={COPY.errorTitle} message={COPY.errorFallback} />);
  if (error) {
    return shell(
      <LoadErrorState
        title={COPY.errorTitle}
        message={mapErrorToUserMessage(error, COPY.errorFallback)}
        action={{ label: RETRY_LABEL, onPress: () => void load() }}
      />,
    );
  }
  if (!data) return shell(<LoadingState label={COPY.loading} />);

  const { available, minJoined, minCount, sets } = data.engagement;
  // The day, stage and start time tell apart the same artist on two days or stages.
  const names = new Map<string, { title: string; detail: string }>();
  for (const day of data.days) {
    for (const set of day.sets ?? []) {
      if (!set.id) continue;
      const stage = set.stageName ?? (set.stageId ? data.stages.get(set.stageId) : null);
      names.set(set.id, {
        title: set.artist || COPY.unnamedSet,
        detail: [day.label || formatFestivalDate(day.date), stage, formatTime(set.startTime ?? undefined)].filter(Boolean).join(' · '),
      });
    }
  }
  // Most-picked first; a hidden count (null) sorts last. A removed set sorts after every real one.
  const rows = Object.entries(sets).sort(([idA, a], [idB, b]) => {
    const known = (id: string) => (names.has(id) ? 0 : 1);
    return (
      known(idA) - known(idB) ||
      (b.picks ?? -1) - (a.picks ?? -1) ||
      (b.reminders ?? -1) - (a.reminders ?? -1) ||
      (names.get(idA)?.title ?? '').localeCompare(names.get(idB)?.title ?? '') ||
      idA.localeCompare(idB)
    );
  });

  let body: React.ReactNode;
  if (!available) {
    body = <Text style={styles.meta}>{COPY.unavailable(minJoined)}</Text>;
  } else if (rows.length === 0) {
    body = <EmptyState icon="musical-notes-outline" title={COPY.nobody.title} message={COPY.nobody.message} />;
  } else {
    body = (
      <>
        {(showAll ? rows : rows.slice(0, TOP_ROWS)).map(([setId, counts]) => {
          const name = names.get(setId);
          return (
            <View key={setId} style={styles.row}>
              <View style={styles.rowName}>
                <Text style={styles.cardTitle}>{name?.title ?? COPY.removedSet}</Text>
                {name?.detail ? <Text style={styles.meta}>{name.detail}</Text> : null}
              </View>
              <Text style={styles.count} accessibilityLabel={`${COPY.picks} ${describeEngagementCount(counts.picks, minCount)}. ${COPY.reminders} ${describeEngagementCount(counts.reminders, minCount)}`}>
                {COPY.picks} {describeEngagementCount(counts.picks, minCount)}
                {'\n'}
                {COPY.reminders} {describeEngagementCount(counts.reminders, minCount)}
              </Text>
            </View>
          );
        })}
        {rows.length > TOP_ROWS ? (
          <AppPressable style={styles.button} accessibilityRole="button" accessibilityState={{ expanded: showAll }} onPress={() => setShowAll((v) => !v)}>
            <Text style={styles.buttonText}>{showAll ? COPY.showTop(TOP_ROWS) : COPY.showAll(rows.length)}</Text>
          </AppPressable>
        ) : null}
      </>
    );
  }

  return shell(<ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 24 }]}>{body}</ScrollView>);
}

const useStyles = makeStyles((t) => ({
  screen: { flex: 1, backgroundColor: t.colors.bg.primary },
  scroll: { width: '100%', maxWidth: 600, alignSelf: 'center', padding: t.spacing[4], gap: t.spacing[3] },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: t.spacing[3], borderWidth: 1, borderColor: t.colors.border.default, borderRadius: 12, padding: t.spacing[3] },
  rowName: { flex: 1, gap: t.spacing[1] },
  cardTitle: { ...typeStyle('body', 600), color: t.colors.text.primary },
  meta: { ...typeStyle('caption'), color: t.colors.text.muted },
  count: { ...typeStyle('caption'), color: t.colors.text.primary, textAlign: 'right' },
  button: { minHeight: 44, minWidth: 44, paddingHorizontal: t.spacing[4], justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: t.colors.border.default },
  buttonText: { ...typeStyle('body', 600), color: t.colors.text.primary },
}));
