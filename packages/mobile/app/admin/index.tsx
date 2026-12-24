import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  BackHandler,
  View,
  Text,
  ScrollView,
  RefreshControl,
  Linking,
  useWindowDimensions,
  type ScrollViewInstance,
} from 'react-native';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  bulkArchiveFestivals,
  fetchAdminCrews,
  fetchAdminDashboard,
  fetchAdminFestivals,
  fetchAdminEnv,
  fetchAdminReports,
  fetchArchivedFestivals,
  fetchArtistReview,
  fetchOrganizations,
  fetchReviewQueue,
  mapErrorToUserMessage,
  restoreFestival,
  searchArtists,
  withReauth,
} from '@festie/shared/services';
import type {
  AdminArtistRow,
  AdminCrewRow,
  AdminOrganization,
  AdminDashboardData,
  AdminFestivalSummary,
  ArchivedFestival,
} from '@festie/shared/services';
import type { UserReport } from '@festie/shared/types';
import { useAuthStore } from '@festie/shared/stores';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import {
  sortFestivalsForPicker,
  timeAgoFromIso,
  auditActionLabel,
  dashboardStatRows,
  describeHealth,
  healthDetailRows,
  searchAdminTargets,
  type AdminTarget,
  toggleSelection,
  bulkConfirmCopy,
  summarizeBulkResults,
  SELECTION_LIMIT_MESSAGE,
} from '@festie/shared/utils';
import AppPressable from '../../components/AppPressable';
import SectionLabel from '../../components/SectionLabel';
import EmptyState from '../../components/EmptyState';
import LoadErrorState from '../../components/LoadErrorState';
import LoadingState from '../../components/LoadingState';
import { ConfirmDialog, LabeledTextInput, SelectionBar, useNoticeScroll, useReauthPrompt } from '../../components/admin';
import NoticeBanner from '../../components/admin/NoticeBanner';
import { makeStyles, typeStyle, useTokens } from '../../hooks/useTokens';

/**
 * Admin home — the hub of the mobile admin console
 * (packages/web/src/components/admin). Top to bottom: a Find box (festivals,
 * users, crews, invite codes), the festival list (GET /admin/festivals, drafts
 * included, with a Deleted view), the Admin actions links, five rows of
 * recent admin activity with a "See all" link to the audit screen, a one-line
 * stats summary that expands to the four counts, and a one-sentence health
 * line with a Details toggle. The full audit list lives on /admin/audit only.
 * This screen itself stays read-only; every destructive write
 * lives behind a dedicated, ConfirmDialog-gated sub-screen reached from the
 * "Admin actions" section or the per-festival row actions.
 *
 * Navigation (router.push, exact route strings — the screens exist so
 * expo-router typed routes resolve):
 *   /admin/users          — manage users
 *   /admin/crews          — manage crews
 *   /admin/analytics      — analytics
 *   /admin/reports        — member, crew and set reports
 *   /admin/audit          — full audit log
 *   /admin/festival-edit  — create (no id) or edit (?id=) a festival
 *   /admin/lineup-import?id=  — CSV lineup import for a festival
 *   /admin/festival-preview?id=  — read-only attendee schedule preview
 *   /admin/festival-map?id=   — festival map editor
 *   /admin/festival-links?id= — the Artists screen: links and notes for a festival's artists
 *
 * Gated on useAuthStore isAdmin; a non-admin sees an "Admins only" EmptyState.
 * The Festivals card has a Select mode: tick festivals, then Delete them through
 * a ConfirmDialog and a re-auth-wrapped POST /admin/bulk/archive-festivals.
 * Pull-to-refresh re-runs the GETs. Endpoints resolve under /api/v1:
 *   GET /admin/dashboard → { stats, health, recentActivity (enriched) }
 *   GET /admin/festivals → AdminFestivalSummary[] (drafts included)
 *   GET /admin/crews     → crew rows for the Find box (loaded once, on first text)
 *   GET /admin/env       → { label } (staging band; a failure hides the band)
 *   GET /admin/festivals/archived → deleted festivals, each with Restore
 */

const RECENT_ACTIVITY_ROWS = 5;
// A long festival list pushes Recent activity, Stats and Health far down, so the list stops here until asked.
const FESTIVAL_ROWS = 10;
const WEB_ADMIN_URL = 'https://festie.us/admin';
const LARGE_FONT_SCALE = 1.3;
const REFRESH_FAILED = "Couldn't refresh admin data. Pull to refresh to try again.";
const REFRESH_NOTICE = { text: REFRESH_FAILED, error: true };
const HEALTH_DETAILS_HEADING = 'This server process. A restart resets these numbers.';
const HEALTH_ICONS = {
  ok: 'checkmark-circle-outline',
  warn: 'warning-outline',
  unknown: 'help-circle-outline',
} as const;

export default function AdminScreen() {
  const t = useTokens();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const isAdmin = useAuthStore((s) => s.isAdmin);
  const organizerPlatform = useAuthStore((s) => s.user?.organizerPlatform !== false);
  const stacked = useWindowDimensions().fontScale > LARGE_FONT_SCALE;

  const [stats, setStats] = useState<AdminDashboardData['stats'] | null>(null);
  const [health, setHealth] = useState<AdminDashboardData['health'] | null>(null);
  const [activity, setActivity] = useState<AdminDashboardData['recentActivity']>([]);
  const [findText, setFindText] = useState('');
  const [crews, setCrews] = useState<AdminCrewRow[] | null>(null);
  const [crewsFailed, setCrewsFailed] = useState(false);
  // Organizations load with the crews on the first Find text; the open reports come from the dashboard load.
  const [orgs, setOrgs] = useState<AdminOrganization[]>([]);
  const [openReportRows, setOpenReportRows] = useState<UserReport[]>([]);
  const [statsOpen, setStatsOpen] = useState(false);
  const [healthOpen, setHealthOpen] = useState(false);
  const [festivals, setFestivals] = useState<AdminFestivalSummary[]>([]);
  const [openReports, setOpenReports] = useState<{ count: number; more: boolean } | null>(null);
  // Waiting counts for the Organizations, Publish requests and Artist review rows; a failed fetch hides its badge.
  const [waitingFestivals, setWaitingFestivals] = useState<number | null>(null);
  const [waitingArtists, setWaitingArtists] = useState<number | null>(null);
  const [envLabel, setEnvLabel] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [archived, setArchived] = useState<ArchivedFestival[]>([]);
  const [archivedState, setArchivedState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [showAllFestivals, setShowAllFestivals] = useState(false);
  // A fresh object per notice, so the same text twice is spoken twice.
  const [restoreStatus, setRestoreStatus] = useState<{ text: string; error?: boolean } | null>(null);
  const dismissNotice = useCallback(() => setRestoreStatus(null), []);
  // The ref stays unattached: the notice is a fixed banner above the list, so there is nothing to scroll to.
  useNoticeScroll<ScrollViewInstance>(restoreStatus);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  // Restoring asks first; the festival waiting on that answer.
  const [pendingRestore, setPendingRestore] = useState<ArchivedFestival | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectNote, setSelectNote] = useState<string | null>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const { askPassword: askReauthPassword, reauthDialog } = useReauthPrompt();
  // The password prompt is a second Modal, so the confirm dialog stays hidden for the rest of that action.
  const [reauthed, setReauthed] = useState(false);
  const askPassword = useCallback(() => {
    setReauthed(true);
    return askReauthPassword();
  }, [askReauthPassword]);

  const load = useCallback(async () => {
    setError(false);
    try {
      const [dashboard, festivalList, env, reports, queue, artistReview] = await Promise.all([
        fetchAdminDashboard(),
        fetchAdminFestivals(),
        fetchAdminEnv().catch(() => null),
        fetchAdminReports('open').catch(() => null),
        organizerPlatform ? fetchReviewQueue().catch(() => null) : null,
        fetchArtistReview('pending', 1, 0).catch(() => null),
      ]);
      setWaitingFestivals(queue ? queue.requests.length : null);
      setWaitingArtists(artistReview ? artistReview.total : null);
      setCrews(null);
      setCrewsFailed(false);
      setEnvLabel(env?.label ?? null);
      // A failed count only hides the badge. `more` means a next page exists, so the count is a floor.
      setOpenReportRows(reports ? reports.items : []);
      setOpenReports(reports ? { count: reports.items.length, more: reports.nextCursor !== null } : null);
      setStats(dashboard?.stats ?? null);
      setHealth(dashboard?.health ?? null);
      setActivity(Array.isArray(dashboard?.recentActivity) ? dashboard.recentActivity : []);
      // Upcoming first and past last, the order every festival picker uses.
      setFestivals(Array.isArray(festivalList) ? sortFestivalsForPicker(festivalList) : []);
    } catch {
      setError(true);
    }
  }, [organizerPlatform]);

  const loadArchived = useCallback(async () => {
    setArchivedState('loading');
    try {
      const rows = await fetchArchivedFestivals();
      setArchived(Array.isArray(rows) ? rows : []);
      setArchivedState('ready');
    } catch {
      setArchivedState('error');
    }
  }, []);

  const toggleArchived = useCallback(() => {
    const next = !showArchived;
    setShowArchived(next);
    if (next) void loadArchived();
  }, [showArchived, loadArchived]);

  const onRestore = useCallback(
    async (f: ArchivedFestival) => {
      setRestoringId(f.id);
      try {
        await restoreFestival(f.id);
        setRestoreStatus({ text: `Restored ${f.name}. It is back in the festival list.` });
        await Promise.all([load(), loadArchived()]);
      } catch {
        setRestoreStatus({ text: `Couldn't restore ${f.name}. Try again.`, error: true });
      } finally {
        setRestoringId(null);
        setPendingRestore(null);
      }
    },
    [load, loadArchived],
  );

  useEffect(() => {
    if (!isAdmin) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- load-once guard: non-admins have nothing to fetch, so clear the initial loading flag. Tied to the fetch lifecycle, not derivable from render inputs.
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    load().finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [isAdmin, load]);

  // Returning from a festival screen (publish, create) or Users / Crews must show the change; the first focus is the load above.
  const focusedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!focusedOnce.current) {
        focusedOnce.current = true;
        return;
      }
      if (isAdmin) void load();
    }, [isAdmin, load]),
  );

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void Promise.all([load(), showArchived ? loadArchived() : null]).finally(() => setRefreshing(false));
  }, [load, loadArchived, showArchived]);

  // Retry shows the spinner; the pull-to-refresh handler would show empty cards under the error.
  const onRetry = useCallback(() => {
    setLoading(true);
    void load().finally(() => setLoading(false));
  }, [load]);

  // Crews load once, on the first non-empty Find text; a failure is retried on the next keystroke.
  const onFindChange = useCallback(
    (text: string) => {
      setFindText(text);
      if (!text.trim() || crews) return;
      Promise.all([fetchAdminCrews(), organizerPlatform ? fetchOrganizations().catch(() => []) : []])
        .then(([rows, orgRows]) => {
          setCrews(Array.isArray(rows) ? rows : []);
          setOrgs(Array.isArray(orgRows) ? orgRows : []);
          setCrewsFailed(false);
        })
        .catch(() => setCrewsFailed(true));
    },
    [crews, organizerPlatform],
  );

  // Artists are matched by the server, so the lookup waits for a pause in typing. A prefix other than "a " skips it.
  const [artistHits, setArtistHits] = useState<AdminArtistRow[]>([]);
  const artistNeedle = useMemo(() => {
    const text = findText.trim();
    const prefix = /^([fucaor])\s+/i.exec(text);
    const needle = prefix ? (prefix[1]!.toLowerCase() === 'a' ? text.slice(prefix[0].length).trim() : '') : text;
    return needle.length >= 2 ? needle : '';
  }, [findText]);
  useEffect(() => {
    if (!artistNeedle) return;
    let live = true;
    const timer = setTimeout(() => {
      searchArtists(artistNeedle)
        .then((rows) => live && setArtistHits(Array.isArray(rows) ? rows : []))
        .catch(() => live && setArtistHits([]));
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [artistNeedle]);

  const findResults = useMemo(
    () => searchAdminTargets(findText, { festivals, crews: crews ?? [], artists: artistNeedle ? artistHits : [], organizations: orgs, reports: openReportRows }),
    [findText, festivals, crews, artistNeedle, artistHits, orgs, openReportRows],
  );

  const openTarget = useCallback(
    (target: AdminTarget) => {
      if (target.kind === 'festival') {
        router.push(`/admin/festival-edit?id=${encodeURIComponent(target.id)}`);
      } else if (target.kind === 'crew') {
        const crew = crews?.find((c) => c.id === target.id);
        router.push(`/admin/crews?q=${encodeURIComponent(crew?.inviteCode || target.label)}`);
      } else if (target.kind === 'artist') {
        router.push(`/admin/artists?q=${encodeURIComponent(target.label)}`);
      } else if (target.kind === 'organization') {
        router.push(`/admin/organization-detail?id=${encodeURIComponent(target.id)}`);
      } else if (target.kind === 'report') {
        router.push('/admin/reports');
      } else if (target.kind === 'user') {
        router.push(`/admin/users?q=${encodeURIComponent(target.id)}`);
      }
    },
    [router, crews],
  );

  const exitSelectMode = useCallback(() => {
    setSelectMode(false);
    setSelected(new Set());
    setSelectNote(null);
  }, []);

  // Android back leaves Select mode first, so ticked festivals are not dropped with the screen.
  useFocusEffect(
    useCallback(() => {
      if (!selectMode) return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        exitSelectMode();
        return true;
      });
      return () => sub.remove();
    }, [selectMode, exitSelectMode]),
  );

  const onToggleFestival = useCallback(
    (id: string) => {
      const { next, limited } = toggleSelection(selected, id);
      setSelected(next);
      setSelectNote(limited ? SELECTION_LIMIT_MESSAGE : null);
    },
    [selected],
  );

  const runArchive = useCallback(async () => {
    setArchiving(true);
    try {
      const ids = [...selected];
      const res = await withReauth(() => bulkArchiveFestivals(ids), askPassword);
      if (!res) return;
      const archived = new Set(res.results.filter((r) => r.status === 'archived').map((r) => r.festivalId));
      setFestivals((prev) => prev.filter((f) => !archived.has(f.id)));
      setRestoreStatus({ text: summarizeBulkResults('archive', res.results) });
      exitSelectMode();
    } catch (err: unknown) {
      setRestoreStatus({ text: mapErrorToUserMessage(err, 'Action failed. Try again.'), error: true });
    } finally {
      setConfirmArchive(false);
      setReauthed(false);
      setArchiving(false);
    }
  }, [selected, askPassword, exitSelectMode]);

  // A failed refresh keeps the loaded screen and shows a notice; only a screen with nothing loaded gets the error state.
  const hasData = stats !== null || festivals.length > 0;
  const refreshFailed = error && hasData;
  useEffect(() => {
    if (refreshFailed) AccessibilityInfo.announceForAccessibility(REFRESH_FAILED);
  }, [refreshFailed]);

  // Non-admins never see the data — bounce them with a clear empty state.
  if (!isAdmin) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ headerShown: true, title: 'Admin' }} />
        <EmptyState
          icon="lock-closed-outline"
          title="Admins only"
          message="This area is restricted to festival administrators."
        />
      </View>
    );
  }

  const shownFestivals = showAllFestivals ? festivals : festivals.slice(0, FESTIVAL_ROWS);
  const statRows = stats ? dashboardStatRows(stats) : [];
  const statsSummary = stats
    ? `${stats.users} users · ${stats.festivals} festivals · ${stats.profiles} festival plans · ${stats.picks} picks`
    : '';
  const healthSummary = describeHealth(health);
  const healthRows = health ? healthDetailRows(health) : [];

  // Admin actions — read-only home links into the destructive sub-screens.
  // Each sub-screen exists under app/admin/, so AuthGate (seg[0]==='admin')
  // already guards them and expo-router typed routes resolve.
  const adminActions: { label: string; icon: keyof typeof Ionicons.glyphMap; route: string }[] = [
    { label: 'Manage users', icon: 'people-outline', route: '/admin/users' },
    { label: 'Manage crews', icon: 'people-circle-outline', route: '/admin/crews' },
    { label: 'Reports', icon: 'flag-outline', route: '/admin/reports' },
    { label: 'Audit log', icon: 'document-text-outline', route: '/admin/audit' },
    { label: 'Analytics', icon: 'bar-chart-outline', route: '/admin/analytics' },
    // Organizer screens hide when ORGANIZER_PLATFORM_ENABLED is off, as on the web.
    ...(organizerPlatform === false
      ? []
      : [
          { label: 'Organizations', icon: 'business-outline' as const, route: '/admin/organizations' },
          { label: 'Publish requests', icon: 'send-outline' as const, route: '/admin/publish-requests' },
        ]),
    { label: 'Artists', icon: 'musical-notes-outline', route: '/admin/artists' },
    { label: 'Artist review', icon: 'git-compare-outline', route: '/admin/artist-review' },
    // Organizer suggestions exist only while the organizer platform is on, as on the web.
    ...(organizerPlatform ? [{ label: 'Artist suggestions', icon: 'bulb-outline' as const, route: '/admin/artist-suggestions' }] : []),
  ];

  const waiting = (n: number | null) => (n ? `${n} waiting` : null);
  const actionCount = (route: string): string | null => {
    if (route === '/admin/reports') return openReports?.count ? `${openReports.count}${openReports.more ? '+' : ''} open` : null;
    if (route === '/admin/organizations' || route === '/admin/publish-requests') return waiting(waitingFestivals);
    if (route === '/admin/artist-review') return waiting(waitingArtists);
    return null;
  };
  // The count is in the title, so a screen reader hears it with the row name.
  const actionTitle = (act: { label: string; route: string }) => {
    const count = actionCount(act.route);
    return count ? `${act.label} (${count})` : act.label;
  };

  return (
    <View style={styles.screen}>
      {loading ? (
        <LoadingState label="Loading admin data" />
      ) : error && !hasData ? (
        <LoadErrorState
          title="Couldn't load admin data"
          message="Something went wrong reaching the server."
          action={{ label: 'Try again', onPress: onRetry }}
        />
      ) : (
        <>
        {restoreStatus ? (
          <NoticeBanner notice={restoreStatus} onDismiss={dismissNotice} />
        ) : refreshFailed ? (
          <NoticeBanner notice={REFRESH_NOTICE} />
        ) : null}
        <ScrollView
          contentContainerStyle={[
            styles.scroll,
            { paddingBottom: Math.max(t.spacing[6], insets.bottom + t.spacing[2]) },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={t.colors.accent.aqua}
              colors={[t.colors.accent.aqua]}
              progressBackgroundColor={t.colors.bg.secondary}
            />
          }
        >
          {envLabel ? (
            <View style={styles.envBand} accessible accessibilityRole="text">
              <Text style={styles.envBandText}>
                {envLabel} environment. Changes here do not reach festie.us.
              </Text>
            </View>
          ) : null}

          <LabeledTextInput
            label="Find"
            value={findText}
            onChangeText={onFindChange}
            hint="Festivals, artists, users, crews, organizations, open reports and invite codes"
            placeholder="Search everything"
            leading={
              <Ionicons
                name="search"
                size={t.iconSize.sm}
                color={t.colors.text.placeholder}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              />
            }
            autoCapitalize="none"
          />
          {findResults.length > 0 ? (
            <View style={styles.card}>
              {findResults.map((r, i) => (
                <AppPressable
                  key={`${r.kind}:${r.id}`}
                  style={[styles.row, i < findResults.length - 1 && styles.rowDivider]}
                  activeOpacity={0.7}
                  onPress={() => openTarget(r)}
                  accessibilityRole="button"
                  accessibilityLabel={`${r.label}, ${r.hint}`}
                >
                  <View style={styles.rowBody}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {r.label}
                    </Text>
                    {r.hint ? (
                      <Text style={styles.rowHint} numberOfLines={1}>
                        {r.hint}
                      </Text>
                    ) : null}
                  </View>
                  <Ionicons name="chevron-forward" size={t.iconSize.sm} color={t.colors.text.secondary} />
                </AppPressable>
              ))}
            </View>
          ) : null}
          {findText.trim() && findResults.length === 0 && (crews !== null || crewsFailed) ? (
            <Text style={styles.rowHint} accessibilityLiveRegion="polite">
              {`Nothing matches "${findText.trim()}"`}
            </Text>
          ) : null}
          {findText.trim() && crews === null && !crewsFailed ? (
            <Text style={styles.rowHint} accessibilityLiveRegion="polite">
              Loading crews…
            </Text>
          ) : null}
          {crewsFailed && findText.trim() ? (
            <Text style={styles.rowHint} accessibilityLiveRegion="polite">
              Couldn't load crews. Pull to refresh.
            </Text>
          ) : null}

          {/* Admin actions — navigation into the destructive sub-screens. */}
          <SectionLabel>Admin actions</SectionLabel>
          <View style={styles.card}>
            {adminActions.map((act, i) => (
              <AppPressable
                key={act.route}
                style={[styles.row, i < adminActions.length - 1 && styles.rowDivider]}
                activeOpacity={0.7}
                onPress={() => router.push(act.route)}
                accessibilityRole="button"
                accessibilityLabel={actionTitle(act)}
              >
                <Ionicons name={act.icon} size={t.iconSize.md} color={t.colors.accent.aqua} />
                <View style={styles.rowBody}>
                  <Text style={styles.rowTitle}>
                    {actionTitle(act)}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={t.iconSize.sm} color={t.colors.text.secondary} />
              </AppPressable>
            ))}
          </View>
          <Text style={styles.webNote}>
            The Spotify picker and artist batch import are on the web admin.
          </Text>
          <AppPressable
            style={styles.webNoteLink}
            activeOpacity={0.7}
            onPress={() => void Linking.openURL(WEB_ADMIN_URL)}
            accessibilityRole="link"
            accessibilityLabel="Open the web admin at festie.us/admin"
          >
            <Text style={styles.webNoteLinkText}>festie.us/admin</Text>
            <Ionicons name="open-outline" size={t.iconSize.sm} color={t.colors.accent.aqua} />
          </AppPressable>

          {/* Festivals — each row links to edit, lineup import, map, links and preview; Select mode deletes in bulk. */}
          <View style={styles.sectionHeader}>
            <View style={styles.rowBody}>
              <SectionLabel>Festivals</SectionLabel>
            </View>
            {festivals.length > 0 ? (
              <AppPressable
                style={styles.textBtn}
                activeOpacity={0.7}
                onPress={selectMode ? exitSelectMode : () => setSelectMode(true)}
                accessibilityRole="button"
                accessibilityLabel={selectMode ? 'Done selecting festivals' : 'Select festivals'}
              >
                <Text style={styles.textBtnLabel}>{selectMode ? 'Done' : 'Select'}</Text>
              </AppPressable>
            ) : null}
          </View>
          {selectMode ? <Text style={styles.rowHint}>Tap festivals to choose them, then delete them.</Text> : null}
          <View style={styles.card}>
            <AppPressable
              style={[styles.row, styles.rowDivider]}
              activeOpacity={0.7}
              onPress={() => router.push('/admin/festival-edit')}
              accessibilityRole="button"
              accessibilityLabel="New festival"
            >
              <Ionicons name="add-circle-outline" size={t.iconSize.md} color={t.colors.accent.aqua} />
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle}>New festival</Text>
              </View>
              <Ionicons name="chevron-forward" size={t.iconSize.sm} color={t.colors.text.secondary} />
            </AppPressable>
            {festivals.length > 0 ? (
              shownFestivals.map((f, i) => {
                // Outside Select mode the row is a plain View: a tappable parent would hide the five action buttons from VoiceOver.
                const rowStyle = [selectMode ? styles.row : styles.festivalRow, i < shownFestivals.length - 1 && styles.rowDivider];
                const body = (
                  <>
                    {selectMode ? (
                      <Ionicons
                        name={selected.has(f.id) ? 'checkbox' : 'square-outline'}
                        size={t.iconSize.md}
                        color={selected.has(f.id) ? t.colors.accent.aqua : t.colors.text.secondary}
                      />
                    ) : null}
                    <View style={styles.rowBody}>
                      <Text style={styles.rowTitle}>{f.name}</Text>
                      {!f.published ? <Text style={styles.draftCaption}>Draft</Text> : null}
                      {f.location ? (
                        <Text style={styles.rowHint} numberOfLines={1}>
                          {f.location}
                        </Text>
                      ) : null}
                    </View>
                    {selectMode ? null : (
                      <View style={styles.rowActions}>
                        {(
                          [
                            { label: 'Edit', icon: 'pencil-outline', path: 'festival-edit', a11y: `Edit ${f.name}` },
                            {
                              label: 'Import',
                              icon: 'cloud-upload-outline',
                              path: 'lineup-import',
                              a11y: `Import lineup for ${f.name}`,
                            },
                            { label: 'Map', icon: 'map-outline', path: 'festival-map', a11y: `Edit map for ${f.name}` },
                            {
                              label: 'Artists',
                              icon: 'musical-notes-outline',
                              path: 'festival-links',
                              a11y: `Artists for ${f.name}`,
                            },
                            { label: 'Preview', icon: 'eye-outline', path: 'festival-preview', a11y: `Preview ${f.name}` },
                          ] as const
                        ).map((b) => (
                          <AppPressable
                            key={b.label}
                            style={styles.actionBtn}
                            activeOpacity={0.7}
                            onPress={() => router.push(`/admin/${b.path}?id=${f.id}`)}
                            accessibilityRole="button"
                            accessibilityLabel={b.a11y}
                          >
                            <Ionicons name={b.icon} size={t.iconSize.md} color={t.colors.accent.aqua} />
                            <Text style={styles.actionText}>{b.label}</Text>
                          </AppPressable>
                        ))}
                      </View>
                    )}
                  </>
                );
                return selectMode ? (
                  <AppPressable
                    key={f.id}
                    style={rowStyle}
                    activeOpacity={0.7}
                    onPress={() => onToggleFestival(f.id)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected.has(f.id) }}
                    accessibilityLabel={`Select ${f.name}`}
                  >
                    {body}
                  </AppPressable>
                ) : (
                  <View key={f.id} style={rowStyle}>
                    {body}
                  </View>
                );
              })
            ) : (
              <View style={styles.row}>
                <Text style={styles.rowHint}>No festivals</Text>
              </View>
            )}
            {festivals.length > FESTIVAL_ROWS ? (
              <AppPressable
                style={[styles.row, styles.rowTopDivider]}
                activeOpacity={0.7}
                onPress={() => setShowAllFestivals((v) => !v)}
                accessibilityRole="button"
                accessibilityState={{ expanded: showAllFestivals }}
                accessibilityLabel={showAllFestivals ? 'Show fewer festivals' : `Show all ${festivals.length} festivals`}
              >
                <View style={styles.rowBody}>
                  <Text style={styles.rowTitle}>
                    {showAllFestivals ? 'Show fewer' : `Show all (${festivals.length})`}
                  </Text>
                </View>
              </AppPressable>
            ) : null}
            <AppPressable
              style={[styles.row, styles.rowTopDivider]}
              activeOpacity={0.7}
              onPress={toggleArchived}
              accessibilityRole="button"
              accessibilityLabel={showArchived ? 'Hide deleted' : 'Show deleted'}
              accessibilityState={{ expanded: showArchived }}
            >
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle}>{showArchived ? 'Hide deleted' : 'Show deleted'}</Text>
              </View>
            </AppPressable>
          </View>

          {showArchived ? (
            <View style={styles.card}>
              {archivedState === 'loading' ? (
                <View style={styles.row}>
                  <Text style={styles.rowHint} accessibilityLiveRegion="polite">
                    Loading deleted festivals…
                  </Text>
                </View>
              ) : archivedState === 'error' ? (
                <View style={styles.row}>
                  <View style={styles.rowBody}>
                    <Text style={[styles.rowHint, styles.failedText]} accessibilityRole="alert" accessibilityLiveRegion="polite">
                      Couldn't load deleted festivals.
                    </Text>
                  </View>
                  <AppPressable
                    style={styles.restoreBtn}
                    activeOpacity={0.7}
                    onPress={() => void loadArchived()}
                    accessibilityRole="button"
                    accessibilityLabel={`${RETRY_LABEL} loading deleted festivals`}
                  >
                    <Text style={styles.restoreText}>{RETRY_LABEL}</Text>
                  </AppPressable>
                </View>
              ) : archived.length > 0 ? (
                archived.map((f, i) => (
                  <View
                    key={f.id}
                    style={[styles.row, i < archived.length - 1 && styles.rowDivider]}
                  >
                    <View style={styles.rowBody}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {f.name}
                      </Text>
                      <Text style={styles.rowHint}>Deleted {timeAgoFromIso(f.deletedAt)}</Text>
                    </View>
                    <AppPressable
                      style={styles.restoreBtn}
                      activeOpacity={0.7}
                      disabled={restoringId === f.id}
                      onPress={() => setPendingRestore(f)}
                      accessibilityRole="button"
                      accessibilityLabel={`Restore ${f.name}`}
                    >
                      <Text style={styles.restoreText}>{restoringId === f.id ? 'Restoring…' : 'Restore'}</Text>
                    </AppPressable>
                  </View>
                ))
              ) : (
                <View style={styles.row}>
                  <Text style={styles.rowHint}>No deleted festivals.</Text>
                </View>
              )}
            </View>
          ) : null}

          {/* Recent admin activity — five rows, the rest on the audit screen */}
          <SectionLabel>Recent admin activity</SectionLabel>
          <View style={styles.card}>
            {activity.length > 0 ? (
              activity.slice(0, RECENT_ACTIVITY_ROWS).map((a, i) => (
                <View
                  key={a.id ?? i}
                  style={[styles.row, styles.rowDivider]}
                  accessible
                  accessibilityRole="text"
                  accessibilityLabel={`${auditActionLabel(a.action)}${a.status !== 'success' ? ' (failed)' : ''} by ${a.actorUsername ?? 'System'}, ${timeAgoFromIso(a.createdAt)}`}
                >
                  <View style={styles.rowBody}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {auditActionLabel(a.action)}
                    </Text>
                    {a.status !== 'success' ? <Text style={[styles.rowHint, styles.failedText]}>Failed</Text> : null}
                    <Text style={styles.rowHint} numberOfLines={2}>
                      {a.actorUsername ?? 'System'} · {timeAgoFromIso(a.createdAt)}
                    </Text>
                  </View>
                </View>
              ))
            ) : (
              <View style={[styles.row, styles.rowDivider]}>
                <Text style={styles.rowHint}>No recent activity</Text>
              </View>
            )}
            <AppPressable
              style={styles.row}
              activeOpacity={0.7}
              onPress={() => router.push('/admin/audit')}
              accessibilityRole="button"
              accessibilityLabel="See all audit log entries"
            >
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle}>See all</Text>
              </View>
              <Ionicons name="chevron-forward" size={t.iconSize.sm} color={t.colors.text.secondary} />
            </AppPressable>
          </View>

          {/* Stats — one summary row that expands to the four counts */}
          <SectionLabel>Stats</SectionLabel>
          <View style={styles.card}>
            {stats ? (
              <AppPressable
                style={[styles.row, statsOpen && styles.rowDivider]}
                activeOpacity={0.7}
                onPress={() => setStatsOpen((v) => !v)}
                accessibilityRole="button"
                accessibilityState={{ expanded: statsOpen }}
                accessibilityLabel={statsSummary}
              >
                <View style={styles.rowBody}>
                  <Text style={styles.rowTitle}>{statsSummary}</Text>
                </View>
                <Ionicons
                  name={statsOpen ? 'chevron-up' : 'chevron-down'}
                  size={t.iconSize.sm}
                  color={t.colors.text.secondary}
                />
              </AppPressable>
            ) : (
              <View style={styles.row}>
                <Text style={styles.rowHint}>No stats available</Text>
              </View>
            )}
            {statsOpen
              ? statRows.map((row, i) => {
                  const route =
                    row.target === 'users' ? '/admin/users' : row.target === 'analytics' ? '/admin/analytics' : null;
                  return (
                    <AppPressable
                      key={row.key}
                      style={[
                        styles.row,
                        stacked && styles.rowStacked,
                        i < statRows.length - 1 && styles.rowDivider,
                      ]}
                      activeOpacity={0.7}
                      disabled={!route}
                      onPress={() => route && router.push(route)}
                      accessibilityRole={route ? 'button' : 'text'}
                      accessibilityLabel={`${row.label}: ${row.value}. ${row.hint}`}
                    >
                      <View style={styles.rowBody}>
                        <Text style={styles.rowTitle}>{row.label}</Text>
                        <Text style={styles.rowHint}>{row.hint}</Text>
                      </View>
                      <View style={styles.statusPill}>
                        <Text style={styles.statusText}>{row.value}</Text>
                      </View>
                    </AppPressable>
                  );
                })
              : null}
          </View>

          {/* Health — one sentence; the raw numbers sit behind Details */}
          <SectionLabel>Health</SectionLabel>
          <View style={styles.card}>
            <View
              style={[styles.row, healthRows.length > 0 && styles.rowDivider]}
              accessible
              accessibilityRole="text"
              accessibilityLabel={healthSummary.text}
            >
              <Ionicons
                name={HEALTH_ICONS[healthSummary.tone]}
                size={t.iconSize.md}
                color={healthSummary.tone === 'warn' ? t.colors.accent.amber : t.colors.accent.aqua}
              />
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle}>{healthSummary.text}</Text>
              </View>
            </View>
            {healthRows.length > 0 ? (
              <AppPressable
                style={[styles.row, healthOpen && styles.rowDivider]}
                activeOpacity={0.7}
                onPress={() => setHealthOpen((v) => !v)}
                accessibilityRole="button"
                accessibilityState={{ expanded: healthOpen }}
                accessibilityLabel="Health details"
              >
                <View style={styles.rowBody}>
                  <Text style={styles.rowTitle}>Details</Text>
                </View>
                <Ionicons
                  name={healthOpen ? 'chevron-up' : 'chevron-down'}
                  size={t.iconSize.sm}
                  color={t.colors.text.secondary}
                />
              </AppPressable>
            ) : null}
            {healthOpen ? (
              <>
                <View style={[styles.row, styles.rowDivider]}>
                  <Text style={styles.rowHint}>{HEALTH_DETAILS_HEADING}</Text>
                </View>
                {healthRows.map((row, i) => (
                  <View
                    key={row.label}
                    style={[styles.row, stacked && styles.rowStacked, i < healthRows.length - 1 && styles.rowDivider]}
                    accessible
                    accessibilityRole="text"
                    accessibilityLabel={`${row.label}: ${row.value}`}
                  >
                    <View style={styles.rowBody}>
                      <Text style={styles.rowTitle}>{row.label}</Text>
                    </View>
                    <View style={styles.statusPill}>
                      <Text style={styles.statusText}>{row.value}</Text>
                    </View>
                  </View>
                ))}
              </>
            ) : null}
          </View>
        </ScrollView>
        </>
      )}

      <SelectionBar
        count={selected.size}
        actionLabel="Delete"
        onAction={() => setConfirmArchive(true)}
        onClear={() => {
          setSelected(new Set());
          setSelectNote(null);
        }}
        busy={archiving}
        note={selectNote}
      />
      <ConfirmDialog
        visible={confirmArchive && !(archiving && reauthed)}
        busy={archiving}
        {...bulkConfirmCopy('archive', selected.size)}
        destructive
        onConfirm={() => void runArchive()}
        onCancel={() => setConfirmArchive(false)}
      />
      <ConfirmDialog
        visible={pendingRestore !== null}
        busy={restoringId !== null}
        title="Are you sure?"
        message={`${pendingRestore?.name ?? ''} comes back as a draft or published, as it was before it was deleted.`}
        confirmLabel="Restore"
        onConfirm={() => pendingRestore && void onRestore(pendingRestore)}
        onCancel={() => setPendingRestore(null)}
      />
      {reauthDialog}

      <Stack.Screen options={{ headerShown: true, title: 'Admin' }} />
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  webNote: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    paddingHorizontal: t.spacing[1],
  },
  webNoteLink: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: t.spacing[1],
    minHeight: 44,
    paddingHorizontal: t.spacing[1],
  },
  webNoteLinkText: {
    ...typeStyle('label', 600),
    color: t.colors.accent.aqua,
  },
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
  card: {
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    minHeight: 56,
  },
  rowStacked: {
    flexDirection: 'column',
    alignItems: 'flex-start',
  },
  rowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: t.colors.border.default,
  },
  rowBody: {
    flex: 1,
    gap: t.spacing[1],
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  textBtn: {
    minHeight: 44,
    paddingHorizontal: t.spacing[3],
    alignItems: 'center',
    justifyContent: 'center',
  },
  textBtnLabel: {
    ...typeStyle('label', 600),
    color: t.colors.accent.aqua,
  },
  festivalRow: {
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    gap: t.spacing[2],
  },
  rowActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
  actionBtn: {
    flexDirection: 'row',
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: t.spacing[3],
    gap: t.spacing[1],
    borderRadius: t.radii.default,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.colors.bg.primary,
    borderWidth: 1,
    borderColor: t.colors.border.default,
  },
  actionText: {
    ...typeStyle('caption'),
    color: t.colors.text.primary,
  },
  rowTitle: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  failedText: {
    color: t.colors.text.danger,
  },
  rowHint: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  statusPill: {
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[1],
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.bg.primary,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    minWidth: 48,
    alignItems: 'center',
  },
  rowTopDivider: {
    borderTopWidth: 1,
    borderTopColor: t.colors.border.default,
  },
  draftCaption: {
    ...typeStyle('caption'),
    color: t.colors.accent.amber,
  },
  envBand: {
    backgroundColor: t.colors.amberAlpha[12],
    borderWidth: 1,
    borderColor: t.colors.amberAlpha[30],
    borderRadius: t.radii.default,
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
  },
  envBandText: {
    ...typeStyle('caption'),
    color: t.colors.accent.amber,
  },
  restoreBtn: {
    minHeight: 44,
    paddingHorizontal: t.spacing[3],
    borderRadius: t.radii.default,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.colors.bg.primary,
    borderWidth: 1,
    borderColor: t.colors.border.default,
  },
  restoreText: {
    ...typeStyle('caption'),
    color: t.colors.accent.aqua,
  },
  statusText: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
}));
