import { useCallback, useEffect, useState } from 'react';
import { View, Text, FlatList, RefreshControl, TouchableOpacity, Linking } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MODERATION_COPY } from '@festie/shared/constants';
import {
  fetchAdminReports,
  mapErrorToUserMessage,
  resolveAdminReport,
} from '@festie/shared/services';
import { useAuthStore } from '@festie/shared/stores';
import { buildSetUrl } from '@festie/shared/utils';
import type { ReportReason, ReportStatus, SetReportReason, UserReport } from '@festie/shared/types';
import EmptyState from '../../components/EmptyState';
import LoadErrorState from '../../components/LoadErrorState';
import LoadingState from '../../components/LoadingState';
import Button from '../../components/Button';
import { ConfirmDialog, LabeledTextInput, useNoticeScroll } from '../../components/admin';
import { makeStyles, typeStyle, useTokens } from '../../hooks/useTokens';

/**
 * Admin — Reports. The native mirror of the web admin Reports tab
 * (packages/web/src/components/admin/AdminReports.tsx). Calls go through
 * @festie/shared/services; the server validates.
 *
 *   GET  /admin/reports?status=&cursor= → one page of member, crew and set reports
 *   POST /admin/reports/:id/resolve     → { status: 'actioned' | 'dismissed', note? }
 *
 * Open, Actioned and Dismissed filters. Tap a report to see its detail. Resolving an
 * open report goes through a ConfirmDialog first. Report text is user input and
 * renders as plain text only. Route: /admin/reports.
 */

type Filter = ReportStatus;
type Resolution = 'actioned' | 'dismissed';

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'open', label: 'Open' },
  { id: 'actioned', label: 'Actioned' },
  { id: 'dismissed', label: 'Dismissed' },
];
const NOTE_MAX = 500;
const GENERIC_ERROR = "Couldn't resolve the report. Try again.";

function reasonLabel(r: UserReport): string {
  const label = r.setId
    ? MODERATION_COPY.setReasonLabels[r.reason as SetReportReason]
    : MODERATION_COPY.reasonLabels[r.reason as ReportReason];
  return label ?? r.reason;
}

function subjectOf(r: UserReport): string {
  return r.setId ? r.setLabel : r.reportedUsername;
}

function subLine(r: UserReport): string {
  return r.setId
    ? `Set: ${r.setLabel} · By: ${r.reporterUsername}`
    : `Reported: ${r.reportedUsername} · By: ${r.reporterUsername} · Crew: ${r.crewName}`;
}

export default function AdminReportsScreen() {
  const t = useTokens();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const isAdmin = useAuthStore((s) => s.isAdmin);

  const [filter, setFilter] = useState<Filter>('open');
  const [items, setItems] = useState<UserReport[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [pending, setPending] = useState<{ report: UserReport; status: Resolution } | null>(null);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ text: string; error: boolean } | null>(null);

  // Speaks each new banner on iOS too; the ref stays unattached so the list keeps its scroll position.
  useNoticeScroll<FlatList<UserReport>>(banner);

  const load = useCallback(async (status: Filter) => {
    setError(false);
    try {
      const page = await fetchAdminReports(status);
      setItems(Array.isArray(page?.items) ? page.items : []);
      setNextCursor(page?.nextCursor ?? null);
    } catch {
      setError(true);
      setBanner({ text: "Couldn't refresh reports. Pull to refresh to try again.", error: true });
    }
  }, []);

  const reload = useCallback(
    (status: Filter) => {
      setBanner(null);
      setLoading(true);
      void load(status).finally(() => setLoading(false));
    },
    [load],
  );

  useEffect(() => {
    if (!isAdmin) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- load-once guard: non-admins have nothing to fetch, so clear the initial loading flag.
      setLoading(false);
      return;
    }
    reload(filter);
  }, [isAdmin, filter, reload]);

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await fetchAdminReports(filter, nextCursor);
      setItems((prev) => [...prev, ...(Array.isArray(page?.items) ? page.items : [])]);
      setNextCursor(page?.nextCursor ?? null);
    } catch (err) {
      setBanner({ text: mapErrorToUserMessage(err, "Couldn't load more reports. Try again."), error: true });
    } finally {
      setLoadingMore(false);
    }
  }, [filter, nextCursor, loadingMore]);

  const onRefresh = useCallback(() => {
    setBanner(null);
    setRefreshing(true);
    void load(filter).finally(() => setRefreshing(false));
  }, [filter, load]);

  const pickFilter = useCallback((next: Filter) => {
    setFilter(next);
    // Another filter's rows must never sit under this filter's error state.
    setItems([]);
    setNextCursor(null);
    setExpandedId(null);
    setBanner(null);
  }, []);

  const toggleExpand = useCallback(
    (id: string) => {
      setNote('');
      setExpandedId(expandedId === id ? null : id);
    },
    [expandedId],
  );

  const runResolve = useCallback(async () => {
    if (!pending) return;
    const { report, status } = pending;
    setBusy(true);
    setBanner(null);
    try {
      await resolveAdminReport(report.id, status, note.trim() || undefined);
      setBanner({ text: status === 'actioned' ? 'Report marked actioned.' : 'Report dismissed.', error: false });
      setExpandedId(null);
    } catch (err) {
      setBanner({ text: mapErrorToUserMessage(err, GENERIC_ERROR), error: true });
    } finally {
      // Refetch on failure too: a 409 means another admin closed the report, so the row is stale.
      setPending(null);
      setBusy(false);
      await load(filter);
    }
  }, [pending, note, filter, load]);

  if (!isAdmin) {
    return (
      <View style={styles.screen}>
        <EmptyState
          icon="lock-closed-outline"
          title="Admins only"
          message="This area is restricted to festival administrators."
        />
        <Stack.Screen options={{ headerShown: true, title: 'Reports' }} />
      </View>
    );
  }

  const filterBar = (
    <View style={styles.filters}>
      {FILTERS.map((f) => (
        <Button
          key={f.id}
          label={f.label}
          variant={filter === f.id ? 'primary' : 'secondary'}
          size="sm"
          onPress={() => pickFilter(f.id)}
          accessibilityLabel={`Show ${f.label.toLowerCase()} reports`}
          accessibilityState={{ selected: filter === f.id }}
          style={styles.flexBtn}
        />
      ))}
    </View>
  );

  // A failed refresh keeps the loaded list and shows the banner instead.
  if (error && items.length === 0) {
    return (
      <View style={styles.screen}>
        <View style={styles.scroll}>{filterBar}</View>
        <LoadErrorState
          title="Couldn't load reports"
          message="Something went wrong reaching the server."
          action={{ label: 'Try again', onPress: () => reload(filter) }}
        />
        <Stack.Screen options={{ headerShown: true, title: 'Reports' }} />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      {banner ? (
        <View style={[styles.banner, styles.bannerFixed, banner.error ? styles.bannerError : styles.bannerOk]}>
          <Text
            style={[styles.bannerText, banner.error && styles.bannerTextError]}
            accessibilityLiveRegion="polite"
            accessibilityRole={banner.error ? 'alert' : undefined}
          >
            {banner.text}
          </Text>
        </View>
      ) : null}
      <View style={[styles.scroll, styles.headerBlock]}>{filterBar}</View>
      {loading ? <LoadingState label="Loading reports" /> : null}
      {loading ? null : (
        <FlatList
          data={items}
          keyExtractor={(r) => r.id}
          contentContainerStyle={[
            styles.scroll,
            { paddingBottom: Math.max(t.spacing[6], insets.bottom + t.spacing[2]) },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={t.colors.accent.aqua}
              colors={[t.colors.accent.aqua]}
              progressBackgroundColor={t.colors.bg.secondary}
            />
          }
          renderItem={({ item: report }) => {
            const isExpanded = expandedId === report.id;
            return (
              <View style={[styles.card, styles.reportCard]}>
                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={() => toggleExpand(report.id)}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: isExpanded }}
                  accessibilityLabel={`${isExpanded ? 'Hide' : 'View'} report about ${subjectOf(report)}, ${reasonLabel(report)}, ${new Date(report.createdAt).toLocaleDateString()}`}
                  style={styles.reportMeta}
                >
                  <Text style={styles.reportTitle}>{reasonLabel(report)}</Text>
                  <Text style={styles.reportSub} numberOfLines={isExpanded ? undefined : 2}>
                    {subLine(report)}
                  </Text>
                  <Text style={styles.reportHint}>{new Date(report.createdAt).toLocaleString()}</Text>
                </TouchableOpacity>
                {isExpanded ? (
                  <View style={styles.detailBlock}>
                    {report.details ? <Text style={styles.reportBody}>{report.details}</Text> : null}
                    {report.status !== 'open' ? (
                      <Text style={styles.reportHint}>
                        {report.status === 'actioned' ? 'Actioned' : 'Dismissed'}
                        {report.resolvedAt ? ` · ${new Date(report.resolvedAt).toLocaleString()}` : ''}
                        {report.resolutionNote ? ` · ${report.resolutionNote}` : ''}
                      </Text>
                    ) : (
                      <LabeledTextInput
                        label="Resolution note (optional)"
                        value={note}
                        onChangeText={setNote}
                        maxLength={NOTE_MAX}
                      />
                    )}
                    <View style={styles.actions}>
                      {report.status === 'open' ? (
                        <>
                          <Button
                            label="Take action"
                            variant="secondary"
                            size="sm"
                            disabled={busy}
                            onPress={() => setPending({ report, status: 'actioned' })}
                            accessibilityLabel={`Take action on report about ${subjectOf(report)}`}
                            style={styles.flexBtn}
                          />
                          <Button
                            label="Dismiss"
                            variant="secondary"
                            size="sm"
                            disabled={busy}
                            onPress={() => setPending({ report, status: 'dismissed' })}
                            accessibilityLabel={`Dismiss report about ${subjectOf(report)}`}
                            style={styles.flexBtn}
                          />
                        </>
                      ) : null}
                      {report.setId ? (
                        <Button
                          label={MODERATION_COPY.openSet}
                          variant="ghost"
                          size="sm"
                          icon="open-outline"
                          onPress={() => void Linking.openURL(buildSetUrl(report.setId!))}
                          accessibilityLabel={`Open the set for ${report.setLabel}`}
                          style={styles.flexBtn}
                        />
                      ) : (
                        <Button
                          label="Open Crews"
                          variant="ghost"
                          size="sm"
                          icon="people-circle-outline"
                          onPress={() => router.push(`/admin/crews?q=${encodeURIComponent(report.crewName)}`)}
                          accessibilityLabel="Open Crews to remove a member"
                          style={styles.flexBtn}
                        />
                      )}
                    </View>
                  </View>
                ) : null}
              </View>
            );
          }}
          ListEmptyComponent={
            <EmptyState
              icon="flag-outline"
              title={filter === 'open' ? 'No open reports.' : `No ${filter} reports.`}
            />
          }
          ListFooterComponent={
            <View>
              {nextCursor ? (
                <Button
                  label="Load more"
                  variant="secondary"
                  loading={loadingMore}
                  onPress={() => void loadMore()}
                  accessibilityLabel="Load more reports"
                />
              ) : null}
            </View>
          }
        />
      )}

      {/* Resolving closes the report for every admin, so it is confirmed first. */}
      <ConfirmDialog
        visible={!!pending && !busy}
        title={pending?.status === 'actioned' ? 'Mark as actioned?' : 'Dismiss this report?'}
        message={
          pending
            ? `This closes the report about ${subjectOf(pending.report)} as ${pending.status}. It can't be reopened.`
            : ''
        }
        confirmLabel={pending?.status === 'actioned' ? 'Mark actioned' : 'Dismiss'}
        destructive
        onConfirm={() => void runResolve()}
        onCancel={() => setPending(null)}
      />
      <Stack.Screen options={{ headerShown: true, title: 'Reports' }} />
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  screen: {
    flex: 1,
    backgroundColor: t.colors.bg.primary,
  },
  scroll: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[4],
    paddingBottom: t.spacing[6],
    gap: t.spacing[2],
  },
  headerBlock: {
    gap: t.spacing[2],
  },
  filters: {
    flexDirection: 'row',
    gap: t.spacing[2],
  },
  flexBtn: {
    flex: 1,
    minWidth: 120,
  },
  card: {
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    overflow: 'hidden',
  },
  reportCard: {
    padding: t.spacing[4],
    gap: t.spacing[3],
  },
  reportMeta: {
    gap: t.spacing[1],
    minHeight: 44,
  },
  reportTitle: {
    ...typeStyle('title', 600),
    color: t.colors.text.primary,
  },
  reportSub: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  reportHint: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  reportBody: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  detailBlock: {
    borderTopWidth: 1,
    borderTopColor: t.colors.border.default,
    paddingTop: t.spacing[3],
    gap: t.spacing[3],
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
  banner: {
    borderRadius: t.radii.default,
    borderWidth: 1,
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
  },
  bannerFixed: {
    maxWidth: 600,
    alignSelf: 'stretch',
    marginHorizontal: t.spacing[4],
    marginTop: t.spacing[2],
    marginBottom: t.spacing[2],
  },
  bannerOk: {
    backgroundColor: t.colors.bg.secondary,
    borderColor: t.colors.accent.aqua,
  },
  bannerError: {
    backgroundColor: t.colors.bg.secondary,
    borderColor: t.colors.accent.coral,
  },
  bannerText: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  bannerTextError: {
    color: t.colors.text.danger,
  },
}));
