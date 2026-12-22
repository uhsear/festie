import { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchAdminFestival, mapErrorToUserMessage } from '@festie/shared/services';
import { describeEngagementCount, fetchManageEngagement, rankEngagementSets } from '@festie/shared/services/organizer';
import { ORGANIZER_COPY } from '@festie/shared/constants/organizerCopy';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import Button from '../../components/Button';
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

type Loaded = { engagement: Awaited<ReturnType<typeof fetchManageEngagement>>; rows: ReturnType<typeof rankEngagementSets> };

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
      const [engagement, festival] = await Promise.all([fetchManageEngagement(festivalId), fetchAdminFestival(festivalId, 'manage')]);
      setData({ engagement, rows: rankEngagementSets(engagement.sets, festival.days, festival.stages) });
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

  const { rows, engagement } = data;
  const { available, minJoined, minCount } = engagement;

  let body: React.ReactNode;
  if (!available) {
    body = <Text style={styles.meta}>{COPY.unavailable(minJoined)}</Text>;
  } else if (rows.length === 0) {
    body = <EmptyState icon="musical-notes-outline" title={COPY.nobody.title} message={COPY.nobody.message} />;
  } else {
    body = (
      <>
        {(showAll ? rows : rows.slice(0, TOP_ROWS)).map((row) => (
          <View key={row.id} style={styles.row}>
            <View style={styles.rowName}>
              <Text style={styles.cardTitle}>{row.title}</Text>
              {row.detail ? <Text style={styles.meta}>{row.detail}</Text> : null}
            </View>
            <Text style={styles.count} accessibilityLabel={`${COPY.picks} ${describeEngagementCount(row.picks, minCount)}. ${COPY.reminders} ${describeEngagementCount(row.reminders, minCount)}`}>
              {COPY.picks} {describeEngagementCount(row.picks, minCount)}
              {'\n'}
              {COPY.reminders} {describeEngagementCount(row.reminders, minCount)}
            </Text>
          </View>
        ))}
        {rows.length > TOP_ROWS ? (
          <Button
            label={showAll ? COPY.showTop(TOP_ROWS) : COPY.showAll(rows.length)}
            variant="secondary"
            size="sm"
            style={styles.start}
            accessibilityState={{ expanded: showAll }}
            onPress={() => setShowAll((v) => !v)}
          />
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
  start: { alignSelf: 'flex-start' },
}));
