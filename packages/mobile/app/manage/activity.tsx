import { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { mapErrorToUserMessage } from '@festie/shared/services';
import { fetchManageActivity, type ManageActivityEntry } from '@festie/shared/services/organizer';
import { auditActionLabel } from '@festie/shared/utils';
import { MANAGE_ACTIVITY_COPY as COPY } from '@festie/shared/constants/manageActivityCopy';
import Button from '../../components/Button';
import EmptyState from '../../components/EmptyState';
import LoadErrorState from '../../components/LoadErrorState';
import LoadingState from '../../components/LoadingState';
import { makeStyles, typeStyle } from '../../hooks/useTokens';

/**
 * Organizer Activity on mobile (?orgId=&role=): ports web ManageActivity. Owners only, like the web tab; the
 * server authorizes the read either way. The server pages by cursor `<createdAt ISO>|<id>` of the last row
 * (lib/pagination.ts), and a full page means there may be more.
 */

// The server's default page size (lib/schemas/organization.ts organizerAuditQuery).
const PAGE_SIZE = 50;
const SCREEN_OPTIONS = { title: COPY.title, headerShown: true } as const;

const targetName = (entry: ManageActivityEntry): string => {
  const name = entry.details?.name;
  return typeof name === 'string' ? name : '';
};

const dayKey = (ms: number) => new Date(ms).toDateString();
const dayHeading = (ms: number, now = Date.now()) => {
  if (dayKey(ms) === dayKey(now)) return COPY.today;
  if (dayKey(ms) === dayKey(now - 86_400_000)) return COPY.yesterday;
  return new Date(ms).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
};
const timeOf = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });

const cursorAfter = (entry: ManageActivityEntry) => `${new Date(entry.createdAt).toISOString()}|${entry.id}`;

export default function ManageActivityScreen() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { orgId, role } = useLocalSearchParams<{ orgId?: string; role?: string }>();
  const [entries, setEntries] = useState<ManageActivityEntry[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [more, setMore] = useState(false);
  const [moreBusy, setMoreBusy] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);

  const isOwner = role === 'owner';
  const load = useCallback(async () => {
    if (!orgId) return;
    setError(null);
    setEntries(null);
    try {
      const page = await fetchManageActivity(orgId);
      setEntries(page);
      setMore(page.length >= PAGE_SIZE);
    } catch (err) {
      setError(err);
    }
  }, [orgId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load-once fetch of the organization's activity.
    if (isOwner) void load();
  }, [isOwner, load]);

  const loadMore = async () => {
    const last = entries?.[entries.length - 1];
    if (!orgId || !last) return;
    setMoreBusy(true);
    setMoreError(null);
    try {
      const page = await fetchManageActivity(orgId, cursorAfter(last));
      setEntries((prev) => [...(prev ?? []), ...page]);
      setMore(page.length >= PAGE_SIZE);
    } catch (err) {
      setMoreError(mapErrorToUserMessage(err, COPY.loadMoreFailed));
    } finally {
      setMoreBusy(false);
    }
  };

  const shell = (children: React.ReactNode) => (
    <View style={styles.screen}>
      <Stack.Screen options={SCREEN_OPTIONS} />
      {children}
    </View>
  );

  if (!isOwner || !orgId) return shell(<EmptyState icon="lock-closed-outline" title={COPY.noAccess.title} message={COPY.noAccess.message} />);
  if (error) {
    return shell(
      <LoadErrorState
        title={COPY.loadError.title}
        message={mapErrorToUserMessage(error, COPY.loadError.fallback)}
        action={{ label: COPY.retry, onPress: () => void load() }}
      />,
    );
  }
  if (!entries) return shell(<LoadingState label={COPY.loading} />);
  if (entries.length === 0) return shell(<EmptyState icon="time-outline" title={COPY.empty.title} message={COPY.empty.message} />);

  const groups: { heading: string; items: { entry: ManageActivityEntry; ms: number }[] }[] = [];
  for (const entry of entries) {
    const ms = Date.parse(entry.createdAt);
    const heading = Number.isNaN(ms) ? COPY.earlier : dayHeading(ms);
    const last = groups[groups.length - 1];
    if (last?.heading === heading) last.items.push({ entry, ms });
    else groups.push({ heading, items: [{ entry, ms }] });
  }

  return shell(
    <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 24 }]}>
      <Text style={styles.meta}>{COPY.intro(entries.length, more)}</Text>
      {groups.map((group) => (
        <View key={group.heading} style={styles.group}>
          <Text style={styles.heading} accessibilityRole="header">
            {group.heading}
          </Text>
          {group.items.map(({ entry, ms }) => (
            <View key={entry.id} style={styles.card}>
              <Text style={styles.body}>{targetName(entry) ? `${auditActionLabel(entry.action)}: ${targetName(entry)}` : auditActionLabel(entry.action)}</Text>
              <Text style={styles.meta}>{Number.isNaN(ms) ? entry.actor : `${entry.actor} · ${timeOf(ms)}`}</Text>
            </View>
          ))}
        </View>
      ))}
      {moreError ? (
        <Text style={styles.error} accessibilityRole="alert">
          {moreError}
        </Text>
      ) : null}
      {more ? <Button label={COPY.loadMore} variant="secondary" size="sm" loading={moreBusy} loadingLabel={COPY.loadingMore} onPress={() => void loadMore()} /> : null}
    </ScrollView>,
  );
}

const useStyles = makeStyles((t) => ({
  screen: { flex: 1, backgroundColor: t.colors.bg.primary },
  scroll: { width: '100%', maxWidth: 600, alignSelf: 'center', padding: t.spacing[4], gap: t.spacing[3] },
  group: { gap: t.spacing[2] },
  heading: { ...typeStyle('label', 600), color: t.colors.text.primary },
  card: { borderWidth: 1, borderColor: t.colors.border.default, borderRadius: 12, padding: t.spacing[3], gap: t.spacing[1] },
  body: { ...typeStyle('body'), color: t.colors.text.primary },
  meta: { ...typeStyle('caption'), color: t.colors.text.muted },
  error: { ...typeStyle('label'), color: t.colors.text.danger },
}));
