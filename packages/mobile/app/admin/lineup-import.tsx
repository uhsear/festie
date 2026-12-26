import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, FlatList, Alert, AccessibilityInfo, BackHandler } from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { LEAVE_COPY } from '@festie/shared/constants/leaveCopy';
import { MANAGE_EDIT_COPY } from '@festie/shared/constants/manageEditCopy';
import { nameAfterBy } from '@festie/shared/constants/manageTeamCopy';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import {
  ApiClientError,
  fetchDeletedNotice,
  fetchManageFestivals,
  fetchManageMe,
  lineupImportApi,
  mapErrorToUserMessage,
  type FestivalScope,
  type ManageOrganization,
} from '@festie/shared/services';
import {
  LINEUP_IMPORT_FIELDS,
  lineupRowLimitProblem,
  lineupSizeProblem,
  LINEUP_SAMPLE_CSV,
  buildResultCsv,
  columnLetter,
  defaultMapping,
  defaultUpdateExisting,
  groupPlanRows,
  importBlocked,
  lineupAudienceSummary,
  announcementEmailNote,
  looksLikeHeader,
  mappingProblems,
  missingFromFileNote,
  parseLineupTable,
  parseNameList,
  planSummary,
  pluralize,
  toImportRows,
  withArtistChoice,
  updateOffBanner,
  LINEUP_STATUS_LABEL,
  type LineupAnnouncementCount,
  type LineupColumnMapping,
  type LineupGroupKey,
  type LineupImportCommitResult,
  type LineupImportField,
  type LineupImportHistoryItem,
  type LineupImportPlan,
  type LineupImportPlanRow,
  type LineupImportRow,
  type LineupImportUndoResult,
  type TimeReleasePanelData,
  undoReleaseWarning,
} from '@festie/shared/utils';
import { useAuthStore } from '@festie/shared/stores';
import AppSwitch from '../../components/AppSwitch';
import SectionLabel from '../../components/SectionLabel';
import EmptyState from '../../components/EmptyState';
import Button from '../../components/Button';
import { ConfirmDialog, LabeledTextInput, ModalSelect, useNoticeScroll, type SelectOption } from '../../components/admin';
import AnnounceDaysPanel from '../../components/admin/AnnounceDaysPanel';
import SetTimeAlertsPanel from '../../components/admin/SetTimeAlertsPanel';
import { makeStyles, typeStyle, useTokens } from '../../hooks/useTokens';

/**
 * Admin — Lineup import. The native mirror of the web admin LineupImport
 * (packages/web/src/components/admin/LineupImport.tsx), in four steps:
 *   source -> match columns -> preview -> result
 * The pasted table is parsed and mapped on the device (@festie/shared), then the
 * server plans every row before anything is written:
 *   POST /admin/festivals/:id/import-lineup/preview  { rows, updateExisting, createMissing }
 *   POST /admin/festivals/:id/import-lineup          (commit, same body)
 *
 * An import adds new sets and creates missing stages and days. With "Update sets
 * that match" on, it also updates sets with the same artist and day. It never
 * replaces the lineup and never deletes. The newest import can be undone from
 * Import history, and Announce lineup sends the push and email on demand.
 *
 * No business logic lives here: parsing, mapping and copy are in
 * @festie/shared/utils, planning and writes are server-side.
 *
 * Route: /admin/lineup-import?id=<festivalId>[&scope=manage&orgId=<organizationId>]. With scope=manage an
 * organizer runs the same import over /manage/festivals (web LineupImport scope 'manage'): no days announcement
 * and no set-time alerts (both are admin-only), and the lineup announcement only for a verified, active owner
 * organization. Lives under app/admin/ so the
 * root AuthGate (seg[0] === 'admin') guards it. The commit is gated behind
 * ConfirmDialog before the api call fires. Back-navigates to '/admin'.
 */

type Step = 'source' | 'map' | 'preview' | 'result';
type Filter = 'all' | LineupGroupKey;

/** One FlatList entry of the review screen: a group heading or a row of that group. */
type ReviewItem =
  | { kind: 'header'; key: string; label: string; count: number }
  | { kind: 'row'; key: string; row: LineupImportPlanRow; group: LineupGroupKey };

const RULES = [
  "A column you don't map is left alone. An empty cell in a mapped column clears that value, so an empty time becomes TBA.",
  'Imports never delete sets.',
  'Sets that start after midnight and before 6 AM belong to the night before. Put a 1 AM Saturday set on Friday.',
  "Write a B2B set as 'Kai b2b Mira'. Each artist gets their own link.",
  'No day, stage or time? Those rows join the announced lineup. Paste one name per line and choose "Check as a list of names".',
];

const NOT_MAPPED = '-1';
const FIELD_LABEL: Record<string, string> = {
  artist: 'Artist',
  displayName: 'Display name',
  day: 'Day',
  date: 'Date (YYYY-MM-DD)',
  stage: 'Stage',
  startTime: 'Start',
  endTime: 'End',
  link: 'Link',
};
/** Import history rows shown before "Show all". */
const HISTORY_PAGE = 10;
const dateTime = (iso: string) => new Date(iso).toLocaleString();
const errMessage = (err: unknown, fallback: string) => mapErrorToUserMessage(err, fallback);
// The server limit counts bytes, so multi-byte text is measured as the server sees it.
const byteLength = (text: string) => new TextEncoder().encode(text).length;
const STEP_NUMBER: Record<Step, number> = { source: 1, map: 2, preview: 3, result: 4 };
const STEP_NAME: Record<Step, string> = { source: 'paste your data', map: 'match columns', preview: 'preview', result: 'result' };
const MISSING_INLINE = 5;

interface LeaveGuardNavigation {
  addListener: (
    type: 'beforeRemove',
    listener: (e: { preventDefault: () => void; data: { action: unknown } }) => void,
  ) => () => void;
  dispatch: (action: never) => void;
}

export default function LineupImportScreen() {
  const t = useTokens();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const isAdmin = useAuthStore((s) => s.isAdmin);
  const { id: festivalId, scope: scopeParam, orgId } = useLocalSearchParams<{ id?: string; scope?: string; orgId?: string }>();
  const scope: FestivalScope = scopeParam === 'manage' ? 'manage' : 'admin';
  const manage = scope === 'manage';
  // The organizer's organization, from GET /manage/me. The server enforces access whatever the screen shows.
  const [org, setOrg] = useState<ManageOrganization | null>(null);
  const [orgLoaded, setOrgLoaded] = useState(!manage);
  // The server refused the festival (403 or 404): shown as "No access", not as a load failure.
  const [forbidden, setForbidden] = useState(false);
  const [deletedNotice, setDeletedNotice] = useState<Awaited<ReturnType<typeof fetchDeletedNotice>>>(null);
  const allowed = isAdmin || manage;
  // Web AdminFestivals canAnnounce: only a verified, active owner organization sends the lineup announcement.
  const canAnnounce = !manage || (!!org && org.verified && org.role === 'owner' && org.status === 'active');
  const [releases, setReleases] = useState<TimeReleasePanelData | null>(null);

  const [step, setStep] = useState<Step>('source');
  const [importText, setImportText] = useState('');
  const [table, setTable] = useState<string[][]>([]);
  const [lines, setLines] = useState<number[]>([]);
  const [hasHeader, setHasHeader] = useState(true);
  const [mapping, setMapping] = useState<LineupColumnMapping>({});
  const [importRows, setImportRows] = useState<LineupImportRow[]>([]);
  const [plan, setPlan] = useState<LineupImportPlan | null>(null);
  const [updateExisting, setUpdateExisting] = useState(false);
  // Whether the last checked mapping had a set_id column. Update turns on by default only when that changes.
  const checkedWithSetId = useRef<boolean | null>(null);
  const [createMissing, setCreateMissing] = useState(true);
  const [moveDays, setMoveDays] = useState(false);
  const [listMode, setListMode] = useState(false);
  // Rows where the admin chose "Create new" over a "Did you mean" suggestion.
  const [keepNew, setKeepNew] = useState<Set<number>>(new Set());
  const [filter, setFilter] = useState<Filter>('all');
  const stepRef = useRef<Step>('source');
  useEffect(() => {
    stepRef.current = step;
  }, [step]);
  const [result, setResult] = useState<LineupImportCommitResult | null>(null);
  const [working, setWorking] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const message = notice?.text ?? null;
  const messageError = !!notice?.error;
  const listRef = useNoticeScroll<FlatList<ReviewItem>>(notice);

  const [festivalName, setFestivalName] = useState('');
  const [history, setHistory] = useState<LineupImportHistoryItem[]>([]);
  const [announceCount, setAnnounceCount] = useState<LineupAnnouncementCount | null>(null);
  const recipients = announceCount?.recipients ?? null;
  const [historyState, setHistoryState] = useState<'loading' | 'error' | 'ready'>('loading');
  const [showAllMissing, setShowAllMissing] = useState(false);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [discardVisible, setDiscardVisible] = useState(false);
  const [undoTarget, setUndoTarget] = useState<LineupImportHistoryItem | null>(null);
  const [announceVisible, setAnnounceVisible] = useState(false);
  // Bumped after an import or an undo so the two panels reload their counts.
  const [panelsKey, setPanelsKey] = useState(0);
  const [undoKept, setUndoKept] = useState<LineupImportUndoResult['kept']>([]);

  const say = useCallback((text: string | null, isError = false) => {
    setNotice(text ? { text, error: isError } : null);
  }, []);

  // Safe dismiss: a cold deep link has no back stack, so router.back() would
  // strand the user on a blank screen. Fall back to the admin root.
  const goBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/admin');
    }
  }, [router]);

  const noteForbidden = useCallback(
    (err: unknown) => {
      if (manage && err instanceof ApiClientError && (err.status === 403 || err.status === 404)) {
        void fetchDeletedNotice(festivalId ?? '').then((notice) => {
          setDeletedNotice(notice);
          setForbidden(true);
        });
      }
    },
    [manage, festivalId],
  );

  const loadOrg = useCallback(async () => {
    try {
      const me = await fetchManageMe();
      const wanted =
        (typeof orgId === 'string' && orgId ? orgId : undefined) ??
        (festivalId ? (await fetchManageFestivals()).find((f) => f.id === festivalId)?.organizationId : undefined) ??
        (me.organizations.length === 1 ? me.organizations[0]!.id : undefined);
      setOrg(me.organizations.find((o) => o.id === wanted) ?? null);
    } catch (err: unknown) {
      noteForbidden(err);
    }
    setOrgLoaded(true);
  }, [orgId, festivalId, noteForbidden]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch lifecycle: the organizer's role loads once per festival before the announce action shows.
    if (manage) void loadOrg();
  }, [manage, loadOrg]);

  const loadSide = useCallback(async () => {
    if (!festivalId) return;
    setHistoryState('loading');
    try {
      const [h, a] = await Promise.all([
        lineupImportApi.history(festivalId, scope),
        manage && !canAnnounce ? Promise.resolve(null) : lineupImportApi.announcement(festivalId, scope),
      ]);
      setHistory(h.imports);
      setFestivalName(h.festivalName || a?.festivalName || '');
      setAnnounceCount(a);
      setHistoryState('ready');
    } catch (err: unknown) {
      noteForbidden(err);
      setHistoryState('error');
    }
  }, [festivalId, scope, manage, canAnnounce, noteForbidden]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads history once the access check passes and the organizer's role is known
    if (allowed && orgLoaded) void loadSide();
  }, [allowed, orgLoaded, loadSide]);

  // Leaving mid-import drops the pasted text, the mapping and the preview, so ask first. Android Back steps
  // back through the screen's own steps before it leaves; the header back reaches beforeRemove. The iOS swipe
  // is off meanwhile (gestureEnabled below), because the system takes the screen away before the question.
  // beforeRemove is a documented React Navigation event that expo-router's useNavigation types leave out.
  const navigation = useNavigation() as unknown as LeaveGuardNavigation;
  const allowLeave = useRef(false);
  const blockedAction = useRef<unknown>(null);
  const hasWork = step !== 'result' && importText.trim().length > 0;
  const hasWorkRef = useRef(false);
  useEffect(() => {
    hasWorkRef.current = hasWork;
  }, [hasWork]);
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (e) => {
        if (allowLeave.current || !hasWorkRef.current) return;
        e.preventDefault();
        blockedAction.current = e.data.action;
        setDiscardVisible(true);
      }),
    [navigation],
  );
  const discardAndLeave = useCallback(() => {
    setDiscardVisible(false);
    allowLeave.current = true;
    const action = blockedAction.current;
    blockedAction.current = null;
    if (action) navigation.dispatch(action as never);
    else goBack();
  }, [navigation, goBack]);
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        if (step === 'map') setStep('source');
        else if (step === 'preview') setStep(listMode ? 'source' : 'map');
        else return false;
        return true;
      });
      return () => subscription.remove();
    }, [step, listMode]),
  );

  // A new step starts at the top and is spoken, so the admin does not land halfway down it.
  const announcedStep = useRef<Step>('source');
  useEffect(() => {
    if (announcedStep.current === step) return;
    announcedStep.current = step;
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
    AccessibilityInfo.announceForAccessibility(`Step ${STEP_NUMBER[step]} of 4, ${STEP_NAME[step]}`);
  }, [step, listRef]);

  const request = useCallback(
    (rows: LineupImportRow[], update: boolean, create: boolean, move: boolean) => ({
      rows,
      updateExisting: update,
      createMissing: create,
      ...(move ? { moveDays: true } : {}),
    }),
    [],
  );

  const runPreview = useCallback(
    async (rows: LineupImportRow[], update: boolean, create: boolean, move: boolean) => {
      if (!festivalId) return;
      setWorking(true);
      say(null);
      try {
        const checked = await lineupImportApi.preview(festivalId, request(rows, update, create, move), scope);
        // First arrival at the preview opens on the rows that need work, so Import is not buried under unchanged rows.
        if (stepRef.current !== 'preview') {
          const open = groupPlanRows(checked).find((g) => (g.key === 'errors' || g.key === 'needsChoice') && g.rows.length > 0);
          setFilter(open ? open.key : 'all');
        }
        setPlan(checked);
        setStep('preview');
      } catch (err: unknown) {
        noteForbidden(err);
        say(errMessage(err, 'Preview failed. Try again.'), true);
      } finally {
        setWorking(false);
      }
    },
    [festivalId, scope, request, noteForbidden, say],
  );

  const handleNext = useCallback(() => {
    const tooBig = lineupSizeProblem(byteLength(importText));
    if (tooBig) {
      say(tooBig, true);
      return;
    }
    const parsed = parseLineupTable(importText);
    if (parsed.rows.length === 0) {
      say('No rows found in that data.', true);
      return;
    }
    const header = looksLikeHeader(parsed.rows[0] ?? []);
    setTable(parsed.rows);
    checkedWithSetId.current = null;
    setLines(parsed.lines);
    setHasHeader(header);
    setMapping(defaultMapping(parsed.rows, header));
    say(parsed.errors.length ? parsed.errors.join(' ') : null, parsed.errors.length > 0);
    setStep('map');
  }, [importText, say]);

  const handleHeaderToggle = useCallback(
    (value: boolean) => {
      setHasHeader(value);
      setMapping(defaultMapping(table, value));
    },
    [table],
  );

  const problems = useMemo(() => mappingProblems(mapping), [mapping]);

  const handleCheckRows = useCallback(() => {
    const rows = toImportRows(table, mapping, hasHeader, lines);
    const tooMany = lineupRowLimitProblem(rows.length, 'rows');
    if (tooMany) {
      say(tooMany, true);
      return;
    }
    const hasSetId = mapping.setId !== undefined;
    const update = checkedWithSetId.current === hasSetId ? updateExisting : defaultUpdateExisting(mapping);
    checkedWithSetId.current = hasSetId;
    setListMode(false);
    setUpdateExisting(update);
    setImportRows(rows);
    void runPreview(rows, update, createMissing, moveDays);
  }, [table, lines, mapping, hasHeader, createMissing, moveDays, updateExisting, runPreview, say]);

  // A pasted list of names has no columns to match: each line becomes an announced name.
  const handleCheckList = useCallback(() => {
    const tooBig = lineupSizeProblem(byteLength(importText));
    if (tooBig) {
      say(tooBig, true);
      return;
    }
    const rows = parseNameList(importText);
    if (rows.length === 0) {
      say('No names found in that data.', true);
      return;
    }
    const tooMany = lineupRowLimitProblem(rows.length, 'names');
    if (tooMany) {
      say(tooMany, true);
      return;
    }
    checkedWithSetId.current = null;
    setListMode(true);
    setUpdateExisting(false);
    setImportRows(rows);
    void runPreview(rows, false, createMissing, moveDays);
  }, [importText, createMissing, moveDays, runPreview, say]);

  const handleToggle = useCallback(
    (which: 'update' | 'create' | 'move', value: boolean) => {
      const update = which === 'update' ? value : updateExisting;
      const create = which === 'create' ? value : createMissing;
      const move = which === 'move' ? value : moveDays;
      setUpdateExisting(update);
      setCreateMissing(create);
      setMoveDays(move);
      void runPreview(importRows, update, create, move);
    },
    [updateExisting, createMissing, moveDays, importRows, runPreview],
  );

  const chooseArtist = useCallback(
    (row: number, position: number, artistId: string) => {
      if (!artistId) return;
      const next = withArtistChoice(importRows, row, position, artistId);
      setImportRows(next);
      void runPreview(next, updateExisting, createMissing, moveDays);
    },
    [importRows, updateExisting, createMissing, moveDays, runPreview],
  );

  const applySuggestion = useCallback(
    (row: number, suggestion: string) => {
      const next = importRows.map((r) => (r.row === row ? { ...r, artist: suggestion } : r));
      setImportRows(next);
      void runPreview(next, updateExisting, createMissing, moveDays);
    },
    [importRows, updateExisting, createMissing, moveDays, runPreview],
  );

  const editRow = useCallback((row: number, field: LineupImportField, value: string) => {
    setImportRows((prev) => prev.map((r) => (r.row === row ? { ...r, [field]: value } : r)));
  }, []);

  const removeRow = useCallback(
    (row: number) => {
      const next = importRows.filter((r) => r.row !== row);
      setImportRows(next);
      if (next.length === 0) {
        setPlan(null);
        setStep('source');
        return;
      }
      void runPreview(next, updateExisting, createMissing, moveDays);
    },
    [importRows, updateExisting, createMissing, moveDays, runPreview],
  );

  const handleImport = useCallback(async () => {
    setConfirmVisible(false);
    if (!festivalId) return;
    setWorking(true);
    say(null);
    try {
      const res = await lineupImportApi.commit(festivalId, request(importRows, updateExisting, createMissing, moveDays), scope);
      setPlan(res.plan);
      if (res.committed) {
        setResult(res.result);
        setStep('result');
        setPanelsKey((k) => k + 1);
        void loadSide();
      } else {
        say('The lineup changed since your preview. Check the rows again.', true);
      }
    } catch (err: unknown) {
      noteForbidden(err);
      say(errMessage(err, "Couldn't import the lineup. Try again."), true);
    } finally {
      setWorking(false);
    }
  }, [festivalId, scope, importRows, updateExisting, createMissing, moveDays, request, loadSide, noteForbidden, say]);

  const shareCsv = useCallback(
    async (suffix: string, makeCsv: () => string | Promise<string>, failure: string) => {
      try {
        const safeName = (festivalName || 'festival').replace(/[^a-z0-9_-]/gi, '_').slice(0, 60);
        const file = new File(Paths.cache, `${safeName}-${suffix}-${new Date().toISOString().slice(0, 10)}.csv`);
        const csv = await makeCsv();
        file.create({ overwrite: true });
        // U+FEFF marks UTF-8. Without it Excel reads another encoding and "Björk" comes back damaged.
        file.write(`\uFEFF${csv}`);
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text' });
        } else {
          Alert.alert('Sharing unavailable', 'Sharing is not available on this device.');
        }
      } catch (err: unknown) {
        say(errMessage(err, failure), true);
      }
    },
    [festivalName, say],
  );

  const handleShare = useCallback(async () => {
    if (!result) return;
    await shareCsv('import', () => buildResultCsv(result), "Couldn't share the result file. Try again.");
  }, [result, shareCsv]);

  const handleExport = useCallback(async () => {
    if (!festivalId) return;
    await shareCsv('lineup', () => lineupImportApi.exportCsv(festivalId, scope), "Couldn't export the lineup. Try again.");
  }, [festivalId, scope, shareCsv]);

  const handleAgain = useCallback(() => {
    setImportText('');
    setTable([]);
    setLines([]);
    setImportRows([]);
    setPlan(null);
    setResult(null);
    setListMode(false);
    setKeepNew(new Set());
    say(null);
    setStep('source');
  }, [say]);

  const handleUndo = useCallback(async () => {
    const target = undoTarget;
    setUndoTarget(null);
    if (!festivalId || !target) return;
    setWorking(true);
    try {
      const res = await lineupImportApi.undo(festivalId, target.id, scope);
      setUndoKept(res.kept);
      // The result panel must not report an import that is gone. A new file in progress stays.
      if (result?.importId === target.id) handleAgain();
      say(
        `Import undone. Removed ${res.removed} sets and restored ${res.restored}.` +
          (res.removedEntries || res.restoredEntries
            ? ` Announced lineup: removed ${res.removedEntries ?? 0}, restored ${res.restoredEntries ?? 0}.`
            : '') +
          (res.kept.length ? ` ${res.kept.length} sets stayed.` : ''),
      );
      setPanelsKey((k) => k + 1);
      void loadSide();
    } catch (err: unknown) {
      noteForbidden(err);
      say(errMessage(err, "Couldn't undo the import. Try again."), true);
    } finally {
      setWorking(false);
    }
  }, [festivalId, scope, undoTarget, result, handleAgain, loadSide, noteForbidden, say]);

  const handleAnnounce = useCallback(async () => {
    setAnnounceVisible(false);
    if (!festivalId) return;
    setWorking(true);
    try {
      const res = await lineupImportApi.announce(festivalId, scope);
      say(`Announcement queued for ${res.recipients} people.`);
      void loadSide();
    } catch (err: unknown) {
      noteForbidden(err);
      say(errMessage(err, "Couldn't send the announcement. Try again."), true);
    } finally {
      setWorking(false);
    }
  }, [festivalId, scope, loadSide, noteForbidden, say]);

  const groups = useMemo(() => (plan ? groupPlanRows(plan) : []), [plan]);
  const items = useMemo<ReviewItem[]>(
    () =>
      groups
        .filter((g) => g.rows.length > 0 && (filter === 'all' || filter === g.key))
        .flatMap((g) => [
          { kind: 'header' as const, key: `h-${g.key}`, label: g.label, count: g.rows.length },
          ...g.rows.map((row) => ({ kind: 'row' as const, key: `${g.key}-${row.row}`, row, group: g.key })),
        ]),
    [groups, filter],
  );

  const blocked = !!plan && importBlocked(plan);
  const columnOptions = useMemo<SelectOption[]>(() => {
    const headerRow = hasHeader ? (table[0] ?? []) : [];
    const sample = table[hasHeader ? 1 : 0] ?? [];
    const width = Math.max(0, ...table.map((r) => r.length));
    return [
      { label: "Don't import", value: NOT_MAPPED },
      ...Array.from({ length: width }, (_, i) => ({
        label: `${headerRow[i] || `Column ${columnLetter(i)}`}${sample[i] ? ` (e.g. ${sample[i]})` : ''}`,
        value: String(i),
      })),
    ];
  }, [table, hasHeader]);

  // The server refused the festival, or the member has no organization: plain "No access", as festival-edit shows it.
  if (manage && (forbidden || (orgLoaded && !org && !isAdmin))) {
    return (
      <View style={styles.screen}>
        <EmptyState
          icon="lock-closed-outline"
          title={deletedNotice?.title ?? MANAGE_EDIT_COPY.noAccessTitle}
          message={deletedNotice?.message ?? MANAGE_EDIT_COPY.noAccessMessage}
        />
        <Stack.Screen options={{ headerShown: true, title: 'Import lineup' }} />
      </View>
    );
  }

  // Non-admins never reach the data; AuthGate already guards the segment, but
  // mirror the index screen's defensive empty state in case of a direct render.
  if (!allowed) {
    return (
      <View style={styles.screen}>
        <EmptyState
          icon="lock-closed-outline"
          title="Admins only"
          message="This area is restricted to festival administrators."
        />
        <Stack.Screen options={{ headerShown: true, title: 'Import lineup' }} />
      </View>
    );
  }

  // No festival id in the route — there is nothing to import into.
  if (!festivalId) {
    return (
      <View style={styles.screen}>
        <EmptyState
          icon="alert-circle-outline"
          title="No festival selected"
          message="Open this screen from a festival to import its lineup."
          action={{ label: 'Back to admin', onPress: goBack }}
        />
        <Stack.Screen options={{ headerShown: true, title: 'Import lineup' }} />
      </View>
    );
  }

  const header = (
    <View style={styles.headerBlock}>
      {message ? (
        <View style={[styles.banner, messageError ? styles.bannerError : styles.bannerOk]} accessibilityRole="alert" accessibilityLiveRegion="polite">
          <Text style={[styles.bannerText, messageError && styles.bannerTextError]}>{message}</Text>
        </View>
      ) : null}

      {step === 'source' ? (
        <>
          <SectionLabel>{festivalName ? `Import lineup into ${festivalName}` : 'Import lineup'}</SectionLabel>
          <LabeledTextInput
            label={manage ? 'Paste your spreadsheet, or a list of names, one per line' : 'Paste cells from a spreadsheet or CSV'}
            value={importText}
            onChangeText={setImportText}
            placeholder="Paste cells or CSV here…"
            autoCapitalize="none"
            multiline
            hint="Up to 500 rows and 200 KB."
          />
          <View style={styles.card}>
            <Text style={styles.helpTitle}>Before you import</Text>
            {RULES.map((rule) => (
              <Text key={rule} style={styles.helpNote}>
                • {rule}
              </Text>
            ))}
          </View>
          <View style={styles.actionsRow}>
            <Button
              label="Paste sample"
              variant="ghost"
              icon="document-text-outline"
              onPress={() => setImportText(LINEUP_SAMPLE_CSV)}
              style={styles.helperBtn}
            />
            <Button
              label="Export lineup CSV"
              variant="ghost"
              icon="share-outline"
              onPress={() => void handleExport()}
              style={styles.helperBtn}
            />
          </View>
          <Button
            label="Next: match columns"
            onPress={handleNext}
            disabled={importText.trim().length === 0}
          />
          <Button
            label="Check as a list of names"
            variant="secondary"
            onPress={handleCheckList}
            disabled={importText.trim().length === 0 || working}
          />
        </>
      ) : null}

      {step === 'map' ? (
        <>
          <SectionLabel>Match columns</SectionLabel>
          <View style={styles.toggleRow}>
            <Text style={styles.toggleLabel}>First row is a header</Text>
            <AppSwitch style={{ alignSelf: 'center' }} value={hasHeader} onValueChange={handleHeaderToggle} accessibilityLabel="First row is a header" />
          </View>
          {LINEUP_IMPORT_FIELDS.map((f) => (
            <ModalSelect
              key={f.field}
              label={f.required ? `${f.label} (required)` : f.label}
              value={String(mapping[f.field] ?? NOT_MAPPED)}
              options={columnOptions}
              onSelect={(v) =>
                setMapping((prev) => {
                  const next = { ...prev };
                  if (v === NOT_MAPPED) delete next[f.field];
                  else next[f.field] = Number(v);
                  return next;
                })
              }
            />
          ))}
          {problems.length > 0 ? (
            <View style={[styles.card, styles.errorCard]}>
              {problems.map((p) => (
                <Text key={p} style={styles.errorLine}>
                  • {p}
                </Text>
              ))}
            </View>
          ) : null}
          <View style={styles.actionsRow}>
            <Button label="Back" variant="ghost" onPress={() => setStep('source')} style={styles.flexBtn} />
            <Button
              label="Check rows"
              onPress={handleCheckRows}
              loading={working}
              loadingLabel="Checking"
              disabled={problems.length > 0 || working}
              style={styles.flexBtn}
            />
          </View>
        </>
      ) : null}

      {step === 'preview' && plan ? (
        <>
          <SectionLabel>Preview</SectionLabel>
          <View style={styles.chipRow}>
            {groups.map((g) => (
              <View
                key={g.key}
                style={[styles.stagePill, (g.key === 'errors' || g.key === 'needsChoice') && g.rows.length > 0 && styles.statusPillError]}
              >
                <Text style={styles.stagePillText}>{`${g.label} ${g.rows.length}`}</Text>
              </View>
            ))}
            {plan.counts.skipped > 0 ? (
              <View style={styles.stagePill}>
                <Text style={styles.stagePillText}>{`Skipped ${plan.counts.skipped}`}</Text>
              </View>
            ) : null}
          </View>
          {plan.newStages.length > 0 ? (
            <Text style={styles.helpNote}>New stages: {plan.newStages.map((s) => s.name).join(', ')}</Text>
          ) : null}
          {plan.newDays.length > 0 ? (
            <Text style={styles.helpNote}>
              New days: {plan.newDays.map((d) => `${d.label} (${d.date})`).join(', ')}
            </Text>
          ) : null}
          {updateOffBanner(plan.counts, updateExisting) ? (
            <View style={styles.card}>
              <Text style={styles.helpNote}>{updateOffBanner(plan.counts, updateExisting)}</Text>
              <Button
                label="Turn on Update"
                variant="secondary"
                onPress={() => handleToggle('update', true)}
                disabled={working}
              />
            </View>
          ) : null}
          <View style={styles.toggleRow}>
            <Text style={styles.toggleLabel}>
              Update sets that match. Sets match by artist and day. When this is off, matching sets stay as they are.
            </Text>
            <AppSwitch
              style={{ alignSelf: 'center' }}
              value={updateExisting}
              onValueChange={(v) => handleToggle('update', v)}
              disabled={working}
              accessibilityLabel="Update sets that match"
            />
          </View>
          <View style={styles.toggleRow}>
            <Text style={styles.toggleLabel}>Create new stages and days</Text>
            <AppSwitch
              style={{ alignSelf: 'center' }}
              value={createMissing}
              onValueChange={(v) => handleToggle('create', v)}
              disabled={working}
              accessibilityLabel="Create new stages and days"
            />
          </View>
          <View style={styles.toggleRow}>
            <Text style={styles.toggleLabel}>
              Move sets to the day in the file. For rows with a set id. When this is off, a row with another day is
              skipped and the other rows still import.
            </Text>
            <AppSwitch
              style={{ alignSelf: 'center' }}
              value={moveDays}
              onValueChange={(v) => handleToggle('move', v)}
              disabled={working}
              accessibilityLabel="Move sets to the day in the file"
            />
          </View>
          {plan.problems.length > 0 ? (
            <View style={[styles.card, styles.errorCard]}>
              {plan.problems.map((p, i) => (
                <Text key={i} style={styles.errorLine}>
                  • {p}
                </Text>
              ))}
            </View>
          ) : null}
          {plan.missingFromFile.length > 0 ? (
            <View>
              <Text style={styles.helpNote}>
                {missingFromFileNote(plan.missingFromFile.length)}
              </Text>
              {(showAllMissing ? plan.missingFromFile : plan.missingFromFile.slice(0, MISSING_INLINE)).map((m) => (
                <Text key={m.setId} style={styles.helpNote}>
                  • {m.artist} ({m.dayLabel})
                </Text>
              ))}
              {plan.missingFromFile.length > MISSING_INLINE ? (
                <Button
                  label={showAllMissing ? 'Show fewer' : `Show all ${plan.missingFromFile.length}`}
                  size="sm"
                  variant="ghost"
                  accessibilityState={{ expanded: showAllMissing }}
                  onPress={() => setShowAllMissing((v) => !v)}
                />
              ) : null}
            </View>
          ) : null}
          <View style={styles.chipRow}>
            <Button label="All" size="sm" variant={filter === 'all' ? 'secondary' : 'ghost'} accessibilityState={{ selected: filter === 'all' }} onPress={() => setFilter('all')} />
            {groups
              .filter((g) => g.rows.length > 0)
              .map((g) => (
                <Button
                  key={g.key}
                  label={g.label}
                  size="sm"
                  variant={filter === g.key ? 'secondary' : 'ghost'}
                  accessibilityState={{ selected: filter === g.key }}
                  onPress={() => setFilter(g.key)}
                />
              ))}
          </View>
        </>
      ) : null}

      {step === 'result' && result ? (
        <>
          <SectionLabel>Result</SectionLabel>
          <View style={[styles.banner, styles.bannerOk]}>
            <Text style={styles.bannerText}>
              Import done. Added {pluralize(result.created, 'set')}, updated {result.updated}, created{' '}
              {pluralize(result.newStages, 'stage')} and {pluralize(result.newDays, 'day')}.
              {result.announced || result.announcedUpdated
                ? ` Announced lineup: ${result.announced ?? 0} added, ${result.announcedUpdated ?? 0} updated.`
                : ''}
              {result.skipped > 0 ? ` Skipped ${result.skipped} ${result.skipped === 1 ? 'row' : 'rows'} that name another day.` : ''}
            </Text>
          </View>
          {result.rows.some((x) => x.status === 'skipped') ? (
            <View style={styles.card}>
              <Text style={styles.helpTitle}>Skipped rows</Text>
              {result.rows
                .filter((x) => x.status === 'skipped')
                .map((x) => (
                  <Text key={x.row} style={styles.helpNote}>
                    {`Row ${x.row}, ${x.artist}: ${x.message}`}
                  </Text>
                ))}
            </View>
          ) : null}
          {result.warnings.length > 0 ? (
            <View style={styles.card}>
              {result.warnings.map((w, i) => (
                <Text key={i} style={styles.helpNote}>
                  • {w}
                </Text>
              ))}
            </View>
          ) : null}
          <Button
            label="Share result CSV"
            icon="share-outline"
            variant="secondary"
            onPress={() => void handleShare()}
          />
          <View style={styles.actionsRow}>
            <Button label="Import another file" variant="ghost" onPress={handleAgain} style={styles.flexBtn} />
            <Button label="Done" onPress={goBack} style={styles.flexBtn} />
          </View>
        </>
      ) : null}
    </View>
  );

  // Pinned below the list so Import stays reachable however many rows the preview holds.
  const previewBar =
    step === 'preview' && plan ? (
      <View style={[styles.previewBar, { paddingBottom: Math.max(t.spacing[3], insets.bottom) }]}>
          {blocked ? (
            <Text style={styles.errorLine}>
              {plan.counts.error > 0
                ? `Fix or remove the ${plan.counts.error} ${plan.counts.error === 1 ? 'row' : 'rows'} with errors to continue.`
                : 'Fix the problems above to continue.'}
            </Text>
          ) : null}
          <View style={styles.actionsRow}>
            <Button
              label="Check again"
              variant="secondary"
              onPress={() => void runPreview(importRows, updateExisting, createMissing, moveDays)}
              disabled={working}
              style={styles.flexBtn}
            />
            <Button
              label="Import"
              icon="cloud-upload-outline"
              loading={working}
              loadingLabel="Working"
              disabled={blocked || working}
              onPress={() => setConfirmVisible(true)}
              style={styles.flexBtn}
            />
          </View>
          <Button label="Back" variant="ghost" onPress={() => setStep(listMode ? 'source' : 'map')} />
      </View>
    ) : null;

  const footer = (
    <View style={styles.footer}>
      <SectionLabel>Import history</SectionLabel>
      {historyState === 'loading' ? <Text style={styles.helpNote}>Loading import history…</Text> : null}
      {historyState === 'error' ? (
        <View style={styles.card}>
          <Text style={styles.errorLine}>Couldn't load the import history. Try again.</Text>
          <Button
            label={RETRY_LABEL}
            accessibilityLabel={`${RETRY_LABEL} loading the import history`}
            size="sm"
            variant="secondary"
            onPress={() => void loadSide()}
          />
        </View>
      ) : null}
      {historyState === 'ready' && history.length === 0 ? <Text style={styles.helpNote}>No imports yet.</Text> : null}
      {(showAllHistory ? history : history.slice(0, HISTORY_PAGE)).map((h) => (
        <View key={h.id} style={styles.card}>
          <Text style={styles.previewArtist}>
            {dateTime(h.createdAt)}
            {h.createdBy ? ` by ${nameAfterBy(h.createdBy)}` : ''}
          </Text>
          <Text style={styles.previewMeta}>
            Added {h.counts.created} · Updated {h.counts.updated} · {pluralize(h.counts.newStages, 'stage')} · {pluralize(h.counts.newDays, 'day')}
            {h.counts.announced || h.counts.announcedUpdated
              ? ` · Announced ${h.counts.announced ?? 0} added, ${h.counts.announcedUpdated ?? 0} updated`
              : ''}
          </Text>
          {h.undoneAt ? <Text style={styles.helpNote}>Undone {dateTime(h.undoneAt)}</Text> : null}
          {h.canUndo ? (
            <Button
              label="Undo import"
              accessibilityLabel={`Undo import from ${dateTime(h.createdAt)}`}
              size="sm"
              variant="secondary"
              onPress={() => setUndoTarget(h)}
              disabled={working}
            />
          ) : null}
        </View>
      ))}
      {!showAllHistory && history.length > HISTORY_PAGE ? (
        <Button label={`Show all ${history.length}`} size="sm" variant="secondary" onPress={() => setShowAllHistory(true)} />
      ) : null}
      {undoKept.length > 0 ? (
        <View style={styles.card}>
          {undoKept.map((k) => (
            <Text key={k.setId} style={styles.helpNote}>
              • {k.artist}: {k.reason === 'picked' ? 'picked by someone' : 'edited since the import'}
            </Text>
          ))}
        </View>
      ) : null}

      {canAnnounce ? (
        <>
      <SectionLabel>Announce lineup</SectionLabel>
      <Text style={styles.helpNote}>
        Send a push and an inbox alert to people who follow {festivalName || 'this festival'} or went to an earlier
        edition. Followers also get an email. Editions match when the name is the same apart from the year.
      </Text>
      {announceCount ? <Text style={styles.helpNote}>{lineupAudienceSummary(announceCount)}</Text> : null}
      {announceCount && announcementEmailNote(announceCount) ? (
        <Text style={styles.helpNote}>{announcementEmailNote(announceCount)}</Text>
      ) : null}
      <Button
        label={`Announce to ${recipients ?? 0} people`}
        icon="megaphone-outline"
        variant="secondary"
        disabled={historyState !== 'ready' || !recipients || working}
        onPress={() => setAnnounceVisible(true)}
      />
      {historyState === 'ready' && recipients === 0 ? <Text style={styles.helpNote}>No one to notify right now.</Text> : null}
        </>
      ) : null}

      {/* Days announcement and set-time alerts are admin-only routes (not in MANAGE_WHITELIST). */}
      {manage ? null : (
        <>
          <AnnounceDaysPanel festivalId={festivalId} festivalName={festivalName} refreshKey={panelsKey} />
          <SetTimeAlertsPanel festivalId={festivalId} refreshKey={panelsKey} onLoaded={setReleases} />
        </>
      )}
    </View>
  );

  return (
    <View style={styles.screen}>

      <FlatList
        ref={listRef}
        data={step === 'preview' ? items : []}
        keyExtractor={(item) => item.key}
        contentContainerStyle={[
          styles.scroll,
          { paddingBottom: Math.max(t.spacing[6], insets.bottom + t.spacing[2]) },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        renderItem={({ item: entry }) => {
          if (entry.kind === 'header') {
            return <SectionLabel>{`${entry.label} (${entry.count})`}</SectionLabel>;
          }
          const item = entry.row;
          // The Warnings group repeats rows from the outcome groups, so it shows the warnings only.
          if (entry.group === 'warnings') {
            return (
              <View style={[styles.card, styles.previewSpacer]}>
                <Text style={styles.previewArtist}>
                  {item.artists.join(' b2b ') || `Row ${item.row}`}
                </Text>
                {item.warnings.map((w) => (
                  <Text key={w} style={styles.helpNote}>
                    {w}
                  </Text>
                ))}
              </View>
            );
          }
          const isError = item.status === 'error';
          const hasChoice = (item.resolutions ?? []).some((x) => x.outcome === 'needs_choice' || x.outcome === 'did_you_mean');
          // A card with inputs or buttons keeps them separate for the screen reader; a read-only card reads as one.
          const summary = [
            item.artists.join(' b2b ') || `Row ${item.row}`,
            LINEUP_STATUS_LABEL[item.status],
            `Row ${item.row}`,
            item.stageName ?? 'No stage',
            item.dayLabel ?? (item.target === 'announced' ? 'Announced' : 'No day'),
            item.startTime ? `${item.startTime}${item.endTime ? ` to ${item.endTime}` : ''}` : '',
            ...item.changes,
            ...item.warnings,
            ...item.errors.map((e) => e.message),
          ]
            .filter(Boolean)
            .join('. ');
          const source = importRows.find((r) => r.row === item.row);
          const errorFields = [
            ...new Set(item.errors.filter((e) => e.code !== 'needs_choice').map((e) => e.field)),
          ].filter((f): f is Exclude<typeof f, 'row'> => f !== 'row');
          return (
            <View
              style={[styles.card, isError && styles.errorCard, styles.previewSpacer]}
              accessible={!isError && !hasChoice}
              accessibilityLabel={!isError && !hasChoice ? summary : undefined}
            >
              <View style={styles.previewRow}>
                <Text style={styles.previewArtist}>
                  {item.artists.join(' b2b ') || `Row ${item.row}`}
                </Text>
                <View style={[styles.stagePill, isError && styles.statusPillError]}>
                  <Text style={[styles.stagePillText, isError && styles.errorLine]}>
                    {LINEUP_STATUS_LABEL[item.status]}
                  </Text>
                </View>
              </View>
              <Text style={styles.previewMeta}>
                Row {item.row} · {item.stageName ?? 'No stage'} · {item.dayLabel ?? (item.target === 'announced' ? 'Announced' : 'No day')}
                {item.startTime ? ` · ${item.startTime}` : ''}
                {item.endTime ? `–${item.endTime}` : ''}
              </Text>
              {item.changes.map((c) => (
                <Text key={c} style={styles.helpNote}>
                  {c}
                </Text>
              ))}
              {item.warnings.map((w) => (
                <Text key={w} style={styles.helpNote}>
                  {w}
                </Text>
              ))}
              {item.errors.map((e, i) => (
                <Text key={i} style={styles.errorLine}>
                  {e.message}
                </Text>
              ))}
              {(item.resolutions ?? []).map((x, i) =>
                x.outcome === 'needs_choice' ? (
                  <ModalSelect
                    key={`${x.name}-${i}`}
                    label={`Which ${x.name}?`}
                    value=""
                    options={[
                      { label: 'Choose an artist', value: '' },
                      ...(x.candidates ?? []).map((c) => ({
                        label: `${x.name} (${c.label || 'no note'})${c.hint ? ` ${c.hint}` : ''}`,
                        value: c.id,
                      })),
                    ]}
                    onSelect={(v) => chooseArtist(item.row, i, v)}
                  />
                ) : x.outcome === 'did_you_mean' && x.suggestion && !keepNew.has(item.row) ? (
                  <View key={`${x.name}-${i}`} style={styles.actionsRow}>
                    <Button
                      label={`Use ${x.suggestion}`}
                      size="sm"
                      variant="secondary"
                      onPress={() => applySuggestion(item.row, x.suggestion!)}
                      style={styles.flexBtn}
                    />
                    <Button
                      label="Create new"
                      size="sm"
                      variant="ghost"
                      onPress={() => setKeepNew((prev) => new Set(prev).add(item.row))}
                      style={styles.flexBtn}
                    />
                  </View>
                ) : null,
              )}
              {isError && source ? (
                <>
                  {errorFields.map((field) => (
                    <LabeledTextInput
                      key={field}
                      label={FIELD_LABEL[field] ?? field}
                      accessibilityLabel={`${FIELD_LABEL[field] ?? field} for row ${item.row}`}
                      value={source[field] ?? ''}
                      onChangeText={(v) => editRow(item.row, field, v)}
                      autoCapitalize="none"
                    />
                  ))}
                  <Button label="Remove row" size="sm" variant="ghost" onPress={() => removeRow(item.row)} />
                </>
              ) : null}
            </View>
          );
        }}
        ListEmptyComponent={
          step === 'preview' && !working ? (
            <EmptyState icon="document-text-outline" title="No rows here" message="No rows match this filter." />
          ) : undefined
        }
      />

      {previewBar}

      {/* Confirm before the write. The import adds and updates; it never deletes. */}
      <ConfirmDialog
        visible={confirmVisible}
        title="Import lineup?"
        message={`${plan ? planSummary(plan.counts, updateExisting) : ''} You can undo this import from Import history.`}
        confirmLabel="Import"
        onConfirm={() => void handleImport()}
        onCancel={() => setConfirmVisible(false)}
      />
      <ConfirmDialog
        visible={!!undoTarget}
        title="Undo this import?"
        message={[
          'This removes the sets it added and puts back the sets it changed. Sets that people picked, or that someone edited after the import, stay.',
          releases && undoReleaseWarning(undoTarget?.touchedDates, releases.dates, releases.orphanDates),
        ]
          .filter(Boolean)
          .join(' ')}
        confirmLabel="Undo import"
        destructive
        onConfirm={() => void handleUndo()}
        onCancel={() => setUndoTarget(null)}
      />
      <ConfirmDialog
        visible={announceVisible}
        title="Announce the lineup?"
        message={`This sends a push and an inbox alert to ${recipients ?? 0} people. Followers also get an email. Each person gets it once for this festival.`}
        confirmLabel="Announce"
        onConfirm={() => void handleAnnounce()}
        onCancel={() => setAnnounceVisible(false)}
      />

      <ConfirmDialog
        visible={discardVisible}
        title={LEAVE_COPY.title}
        message={LEAVE_COPY.body({ name: festivalName })}
        cancelLabel={LEAVE_COPY.stay}
        confirmLabel={LEAVE_COPY.discard}
        destructive
        onConfirm={discardAndLeave}
        onCancel={() => {
          blockedAction.current = null;
          setDiscardVisible(false);
        }}
      />

      <Stack.Screen options={{ headerShown: true, title: festivalName ? `Import: ${festivalName}` : 'Import lineup', gestureEnabled: !hasWork }} />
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
    paddingBottom: t.spacing[6],
    gap: t.spacing[2],
  },
  headerBlock: {
    gap: t.spacing[3],
  },
  card: {
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    padding: t.spacing[4],
    gap: t.spacing[1],
  },
  helpTitle: {
    ...typeStyle('label', 600),
    color: t.colors.text.secondary,
  },
  helpNote: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing[3],
  },
  toggleLabel: {
    ...typeStyle('label'),
    color: t.colors.text.secondary,
    flex: 1,
  },
  statusPillError: {
    borderColor: t.colors.accent.coral,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[3],
  },
  flexBtn: {
    flexGrow: 1,
    flexBasis: 110,
  },
  // No basis: each helper takes its label's width, so the two stack instead of wrapping a label.
  helperBtn: { flexGrow: 1 },
  banner: {
    borderRadius: t.radii.default,
    borderWidth: 1,
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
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
  errorCard: {
    borderColor: t.colors.accent.coral,
    gap: t.spacing[1],
  },
  errorLine: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
  },
  previewSpacer: {
    marginBottom: t.spacing[2],
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
  },
  previewArtist: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
    flex: 1,
  },
  previewMeta: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  stagePill: {
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[1],
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.bg.primary,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    maxWidth: 160,
    flexShrink: 0,
  },
  stagePillText: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  previewBar: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[3],
    gap: t.spacing[2],
    borderTopWidth: 1,
    borderTopColor: t.colors.border.default,
    backgroundColor: t.colors.bg.primary,
  },
  footer: {
    marginTop: t.spacing[3],
    gap: t.spacing[2],
  },
}));
