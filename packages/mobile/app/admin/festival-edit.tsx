import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, findNodeHandle, View, Text, ScrollView, type HostInstance, type ScrollViewInstance } from 'react-native';
import AppPressable from '../../components/AppPressable';
import { Stack, useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  api,
  checklistFromError,
  describeRemovals,
  fetchAdminFestival,
  fetchDeleteImpact,
  getSetEngagement,
  issuesFromError,
  mapErrorToUserMessage,
  publishFestival,
  removalFromError,
  withReauth,
  type RemovalSummary,
  type SetEngagementMap,
} from '@festie/shared/services';
import { MAX_ARTISTS_PER_SET } from '@festie/shared/constants';
import { useAuthStore } from '@festie/shared/stores';
import EmptyState from '../../components/EmptyState';
import LoadErrorState from '../../components/LoadErrorState';
import AppSwitch from '../../components/AppSwitch';
import LoadingState from '../../components/LoadingState';
import {
  ConfirmDialog,
  LabeledTextInput,
  useNoticeScroll,
  useReauthPrompt,
  isValidDate,
  isValidTime,
  ShiftTimesDialog,
  type SelectOption,
} from '../../components/admin';
import { colors } from '@festie/shared/tokens';
import { useTokens } from '../../hooks/useTokens';
import {
  addStage as addStageReducer,
  removeStage as removeStageReducer,
  setStageField as setStageFieldReducer,
  addDay as addDayReducer,
  removeDay as removeDayReducer,
  setDayField as setDayFieldReducer,
  toggleDay as toggleDayReducer,
  addSet as addSetReducer,
  sortFormSets,
  shiftDaySets,
  removeSet as removeSetReducer,
  setSetField as setSetFieldReducer,
  setSetArtistNames as setSetArtistNamesReducer,
  artistsPayload,
  withoutIndex,
  type StageRow,
  type SetRow,
  type DayRow,
  type FormState,
} from './festivalEditState';
import {
  announcedActsLine,
  artistNamesOf,
  countFestivalChanges,
  describeScheduleNotice,
  describeDeleteImpact,
  describeShiftResult,
  festivalStatusLine,
  groupIssues,
  isPublishBlocked,
  issueKey,
  joinArtistNames,
  listTimeZones,
  pickShiftTargets,
  type ChecklistItem,
  type DeleteImpact,
  type FestivalIssue,
  type ScheduleNotice,
} from '@festie/shared/utils';
import type { Artist, FestivalMapConfig, LineupEntry } from '@festie/shared/types';
import FestivalStatusCard from '../../components/admin/festival-edit/FestivalStatusCard';
import FestivalFieldsSection from '../../components/admin/festival-edit/FestivalFieldsSection';
import FestivalStagesSection from '../../components/admin/festival-edit/FestivalStagesSection';
import FestivalDaysSection from '../../components/admin/festival-edit/FestivalDaysSection';
import { useStyles } from '../../components/admin/festival-edit/styles';

/**
 * Admin — Festival editor (native UI parity for the web FestivalEditForm →
 * DayEditor → SetEditor chain, packages/web/src/components/admin). Lives under
 * app/admin/ so AuthGate (seg[0]==='admin') guards it; non-admins bounce to an
 * "Admins only" empty state.
 *
 * Pure native UI over the SAME shared api.* calls and the SAME payload shape the
 * web form posts — NO native modules, NO new backend logic. Every form control
 * is a token-styled primitive from components/admin (ModalSelect / DateField /
 * TimeField / HexColorField), so the whole surface stays OTA-able.
 *
 *   ?id=<festivalId> → edit (loads via GET /admin/festivals/:id, drafts included)
 *   no id            → create; on success it opens the new draft's editor (?created=1)
 *
 * Save: POST /admin/festivals (create) or PUT /admin/festivals/:id (edit) with
 *       { name, location, timeZone, stages[], days[].sets[] }. The festival's
 *       date range is NOT a top-level field — the server derives start/end from
 *       the day dates (days[].date), matching festivalCreateSchema/festivalUpdateSchema.
 *       Sends expectedUpdatedAt so a stale form gets FESTIVAL_CHANGED instead of
 *       overwriting. A save that removes sets people picked gets CONFIRM_REMOVALS;
 *       the admin confirms, re-enters their password if asked, and it re-sends with
 *       confirmRemovals: true.
 * Delete: DELETE /admin/festivals/:id — gated behind ConfirmDialog and a password re-check.
 *
 * Edit saves stay on the screen and reload. Back-navigates to '/admin' on cancel / delete.
 * Publish: POST /admin/festivals/:id/publish once the server checklist has no open item.
 */

const DEFAULT_STAGE_COLOR: string = colors.stage.fallback;

// Local editable shapes (StageRow / SetRow / DayRow / FormState) live in
// ./festivalEditState alongside the pure tree reducers they operate on.

// Detail response from GET /admin/festivals/:id (depth=2). Loosely typed — we only
// read the fields the editor hydrates.
interface FestivalDetail {
  id: string;
  publishedAt?: string | null;
  updatedByUsername?: string | null;
  checklist?: ChecklistItem[];
  name?: string;
  location?: string;
  timeZone?: string | null;
  b2bSeparator?: string;
  updatedAt?: string;
  mapConfig?: FestivalMapConfig | null;
  /** The announced lineup. Web edits it; this editor only reads it and never sends it back. */
  lineup?: LineupEntry[];
  stages?: { id?: string; name?: string; color?: string; latitude?: number | null; longitude?: number | null }[];
  days?: {
    id?: string;
    label?: string;
    date?: string;
    sets?: {
      id?: string;
      artist?: string;
      stageId?: string | null;
      startTime?: string | null;
      endTime?: string | null;
      linkUrl?: string | null;
      artists?: { id?: string; name?: string; links?: Record<string, string> }[];
    }[];
  }[];
}

type DetailSet = NonNullable<NonNullable<FestivalDetail['days']>[number]['sets']>[number];

const EMPTY_FORM: FormState = {
  name: '',
  location: '',
  timeZone: '',
  b2bSeparator: 'b2b',
  stages: [],
  days: [],
  mapConfig: null,
};

const NO_ISSUES: FestivalIssue[] = [];

function plural(n: number): string {
  return `${n} ${n === 1 ? 'change' : 'changes'}`;
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

/** First spotify/soundcloud link found on a set. Sent back on save so a set with no artists[] keeps it. */
function setLink(s: DetailSet): string {
  const links = s.artists?.[0]?.links;
  return links?.spotify || links?.soundcloud || s.linkUrl || '';
}

interface LeaveGuardNavigation {
  addListener: (
    type: 'beforeRemove',
    listener: (e: { preventDefault: () => void; data: { action: unknown } }) => void,
  ) => () => void;
  dispatch: (action: never) => void;
}

export default function FestivalEditScreen() {
  const t = useTokens();
  const styles = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const isAdmin = useAuthStore((s) => s.isAdmin);
  const { id, created } = useLocalSearchParams<{ id?: string; created?: string }>();
  const editingId = typeof id === 'string' && id.length > 0 ? id : null;

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [loading, setLoading] = useState(!!editingId);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [expandedDays, setExpandedDays] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<'delete' | null>(null);
  const [busy, setBusy] = useState(false);
  // Artist inputs per set, keyed `${dayId}:${setId}`. Drafts keep blank inputs the
  // saved artists[] drops; origins keep the artists loaded with the set so each
  // input index keeps its own links and photo.
  const [artistDrafts, setArtistDrafts] = useState<Record<string, string[]>>({});
  // Names a loaded set holds with no artist id. After the backfill that means the name fits two artists:
  // only the web editor has a picker, so mobile says so and the set still saves.
  const [unresolvedNames, setUnresolvedNames] = useState(() => new Set<string>());

  const artistOrigins = useRef<Record<string, Artist[]>>({});
  const [notifyPickers, setNotifyPickers] = useState(true);
  // Per-set picks and reminders (edit only). null until loaded.
  const [engagement, setEngagement] = useState<SetEngagementMap | null>(null);
  const [engagementError, setEngagementError] = useState(false);
  // Dirty flag: flipped by user edit handlers only (never by the initial load
  // hydration below), so Cancel can tell an untouched form from one with
  // unsaved edits. Simplest honest signal — no deep compare.
  const [touched, setTouched] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  // A day or stage the admin asked to remove while it still holds sets; removed only after they confirm.
  const [pendingRemove, setPendingRemove] = useState<{ title: string; message: string; run: () => void } | null>(null);
  // Festival version the form was loaded from; sent back as expectedUpdatedAt.
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  // Set when the server says the save would remove picked sets; holds what to re-send.
  const [pendingRemoval, setPendingRemoval] = useState<{
    summary: RemovalSummary;
    payload: Record<string, unknown>;
  } | null>(null);
  // What the server last returned: the loaded form (for change counts), the status line and the checklist.
  const [original, setOriginal] = useState<FormState | null>(null);
  const [meta, setMeta] = useState<{ publishedAt: string | null; updatedAt?: string; updatedByUsername: string | null } | null>(
    null,
  );
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);
  const [announcedLine, setAnnouncedLine] = useState<string | null>(null);
  const [issues, setIssues] = useState<FestivalIssue[]>(NO_ISSUES);
  const [showRequired, setShowRequired] = useState(false);
  // A fresh object per notice, so saving twice in a row still scrolls and announces.
  // Errors share the banner slot so a failed Publish or save is scrolled into view too.
  const [banner, setBanner] = useState<{ text: string; error?: boolean } | null>(null);
  const setFormError = useCallback((text: string | null) => setBanner(text ? { text, error: true } : null), []);
  const scrollRef = useNoticeScroll<ScrollViewInstance>(banner);
  const [filter, setFilter] = useState('');
  const [shiftDayId, setShiftDayId] = useState<string | null>(null);
  const [impact, setImpact] = useState<DeleteImpact | null>(null);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const { askPassword: askReauthPassword, reauthDialog } = useReauthPrompt();
  const updateForm = useCallback((updater: (f: FormState) => FormState) => {
    setTouched(true);
    setForm(updater);
  }, []);

  const changes = useMemo(() => countFestivalChanges(original, form), [original, form]);
  const issuesByKey = useMemo(() => groupIssues(issues), [issues]);

  // Messages the server attached to one field of the stage, set or festival at `key`.
  const fieldIssues = (key: string, fields: string[]): string | null => {
    const messages = issues
      .filter((i) => issueKey(i.target) === key && i.target.field && fields.includes(i.target.field))
      .map((i) => i.message);
    return messages.length ? messages.join(' ') : null;
  };
  const stageKeys = (stage: StageRow, index: number) => [`stage:${stage.id}`, `stage#${index}`];
  const setKeys = (s: SetRow, dayIndex: number, setIndex: number) => [`set:${s.id}`, `set#${dayIndex}#${setIndex}`];
  const fieldIssuesOf = (keys: string[], fields: string[]): string | null => {
    for (const k of keys) {
      const found = fieldIssues(k, fields);
      if (found) return found;
    }
    return null;
  };

  // ── Load (edit only) ──────────────────────────────────────────────────────
  // True once a load has filled the form: a later failed reload keeps the form instead of replacing it.
  const hasLoaded = useRef(false);
  const resetExpandedDays = useRef(true);
  const load = useCallback(async (): Promise<boolean> => {
    if (!editingId) return true;
    setLoadError(false);
    try {
      const full = (await fetchAdminFestival(editingId)) as unknown as FestivalDetail;
      const stages: StageRow[] = (full.stages || []).map((s) => ({
        id: s.id || uid('stage'),
        name: s.name || '',
        color: s.color || DEFAULT_STAGE_COLOR,
        latitude: typeof s.latitude === 'number' ? s.latitude : null,
        longitude: typeof s.longitude === 'number' ? s.longitude : null,
      }));
      const days: DayRow[] = (full.days || []).map((d) => ({
        id: d.id || uid('day'),
        label: d.label || '',
        date: d.date || '',
        sets: (d.sets || []).map((s) => ({
          id: s.id || uid('set'),
          artist: s.artist || s.artists?.[0]?.name || '',
          stageId: s.stageId || '',
          startTime: s.startTime || '',
          endTime: s.endTime || '',
          linkUrl: setLink(s),
          artists: (s.artists ?? []).flatMap((a) => (a.name ? [{ ...a, name: a.name }] : [])),
        })),
      }));
      const everyArtist = (full.days || []).flatMap((d) => (d.sets || []).flatMap((s) => s.artists ?? []));
      setUnresolvedNames(new Set(
        everyArtist.some((a) => a.id)
          ? (full.days || []).flatMap((d) =>
              (d.sets || []).flatMap((s) => (s.artists ?? []).filter((a) => a.name && !a.id).map((a) => `${s.id}:${a.name}`)),
            )
          : [],
      ));
      const loaded = sortFormSets({
        name: full.name || '',
        location: full.location || '',
        timeZone: full.timeZone || '',
        b2bSeparator: full.b2bSeparator || 'b2b',
        stages,
        days,
        mapConfig: full.mapConfig ?? null,
      });
      setForm(loaded);
      setOriginal(loaded);
      setMeta({
        publishedAt: full.publishedAt ?? null,
        updatedAt: full.updatedAt,
        updatedByUsername: full.updatedByUsername ?? null,
      });
      setChecklist(full.checklist ?? []);
      setAnnouncedLine(announcedActsLine(full.lineup));
      setIssues(NO_ISSUES);
      setUpdatedAt(full.updatedAt ?? null);
      setArtistDrafts({});
      artistOrigins.current = {};
      // Long lineups scroll forever: open only a single day, the admin opens the rest.
      // Later reloads (a return from Preview, Import or Artists) keep the days the admin opened.
      if (resetExpandedDays.current) {
        setExpandedDays(new Set(days.length === 1 ? [days[0]!.id] : []));
        resetExpandedDays.current = false;
      }
      hasLoaded.current = true;
    } catch {
      if (!hasLoaded.current) setLoadError(true);
      return false;
    }
    try {
      setEngagement(await getSetEngagement(editingId));
      setEngagementError(false);
    } catch {
      setEngagementError(true);
    }
    return true;
  }, [editingId]);

  useEffect(() => {
    if (!isAdmin || !editingId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- load-once guard: non-admins and the create path have nothing to fetch, so clear the initial loading flag. Tied to the fetch lifecycle, not derivable from render inputs.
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
  }, [isAdmin, editingId, load]);

  // Coming back from the map editor, pick up the pins it saved. Skipped while the
  // form has unsaved edits (reloading would discard them) and on first mount.
  const touchedRef = useRef(touched);
  useEffect(() => {
    touchedRef.current = touched;
  }, [touched]);
  // Header back, the iOS swipe and Android hardware back all reach beforeRemove: hold them while the form
  // has unsaved edits and ask first. `allowLeave` lets the confirmed or finished exit through.
  // beforeRemove is a documented React Navigation event that expo-router's useNavigation types leave out.
  const navigation = useNavigation() as unknown as LeaveGuardNavigation;
  const allowLeave = useRef(false);
  const blockedAction = useRef<unknown>(null);
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (e) => {
        if (allowLeave.current || !touchedRef.current) return;
        e.preventDefault();
        blockedAction.current = e.data.action;
        setShowCancelConfirm(true);
      }),
    [navigation],
  );
  const seenFirstFocus = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!seenFirstFocus.current) {
        seenFirstFocus.current = true;
        return;
      }
      if (isAdmin && editingId && !touchedRef.current) {
        void load().then((ok) => {
          if (!ok) setBanner({ text: "Couldn't refresh. What you see may be out of date.", error: true });
        });
      }
    }, [isAdmin, editingId, load]),
  );

  // ── Navigation ────────────────────────────────────────────────────────────
  const goBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/admin');
  }, [router]);

  const discardAndLeave = useCallback(() => {
    allowLeave.current = true;
    const action = blockedAction.current;
    blockedAction.current = null;
    if (action) navigation.dispatch(action as never);
    else goBack();
  }, [navigation, goBack]);

  // Open the dedicated map editor for this festival. The map screen loads the
  // festival by id and persists stage pins + amenities itself, so geo authoring
  // is fully owned there (this text-form screen never needs the map). Edit-only.
  const goToMapEditor = useCallback(
    (stageId?: string) => {
      if (!editingId) return;
      if (touched) {
        setFormError('Save your changes before you edit the map.');
        return;
      }
      router.push({ pathname: '/admin/festival-map', params: { id: editingId, ...(stageId ? { stageId } : {}) } });
    },
    [router, editingId, touched, setFormError],
  );

  // ── Stage editing ─────────────────────────────────────────────────────────
  const addStage = () =>
    updateForm((f) =>
      addStageReducer(f, { id: uid('stage'), name: '', color: DEFAULT_STAGE_COLOR, latitude: null, longitude: null }),
    );
  const removeStage = (stageId: string) => {
    const stage = form.stages.find((x) => x.id === stageId);
    const used = form.days.reduce((n, d) => n + d.sets.filter((x) => x.stageId === stageId).length, 0);
    const run = () => updateForm((f) => removeStageReducer(f, stageId));
    if (used === 0) return run();
    setPendingRemove({
      title: `Remove ${stage?.name.trim() || 'this stage'}?`,
      message: `${used === 1 ? '1 set is' : `${used} sets are`} on this stage. Pick a new stage for ${used === 1 ? 'it' : 'them'} before you save.`,
      run,
    });
  };
  const setStageField = (stageId: string, field: 'name' | 'color', value: string) =>
    updateForm((f) => setStageFieldReducer(f, stageId, field, value));

  // ── Day editing ───────────────────────────────────────────────────────────
  const addDay = () => {
    const day: DayRow = { id: uid('day'), label: '', date: '', sets: [] };
    updateForm((f) => addDayReducer(f, day));
    setExpandedDays((prev) => new Set(prev).add(day.id));
  };
  const removeDay = (dayId: string) => {
    const day = form.days.find((x) => x.id === dayId);
    const run = () => updateForm((f) => removeDayReducer(f, dayId));
    if (!day || day.sets.length === 0) return run();
    setPendingRemove({
      title: `Remove ${day.label.trim() || 'this day'}?`,
      message: `This also removes its ${day.sets.length === 1 ? '1 set' : `${day.sets.length} sets`}. Save to make it final.`,
      run,
    });
  };
  const setDayField = (dayId: string, field: 'label' | 'date', value: string) =>
    updateForm((f) => setDayFieldReducer(f, dayId, field, value));
  const toggleDay = (dayId: string) => setExpandedDays((prev) => toggleDayReducer(prev, dayId));

  // ── Set editing (nested under each day) ───────────────────────────────────
  const addSet = (dayId: string) =>
    updateForm((f) =>
      addSetReducer(f, dayId, {
        id: uid('set'),
        artist: '',
        stageId: f.stages[0]?.id || '',
        startTime: '',
        endTime: '',
        linkUrl: '',
        artists: [],
      }),
    );
  const removeSet = (dayId: string, setId: string) => updateForm((f) => removeSetReducer(f, dayId, setId));
  const setSetField = (dayId: string, setId: string, field: keyof SetRow, value: string) =>
    updateForm((f) => setSetFieldReducer(f, dayId, setId, field, value));

  // removedAt splices the origin too, so later artists keep their own links and photo.
  const editArtistNames = (dayId: string, s: SetRow, names: string[], removedAt?: number) => {
    const key = `${dayId}:${s.id}`;
    artistOrigins.current[key] ??= s.artists;
    if (removedAt !== undefined) artistOrigins.current[key] = withoutIndex(artistOrigins.current[key], removedAt);
    setArtistDrafts((prev) => ({ ...prev, [key]: names }));
    updateForm((f) => setSetArtistNamesReducer(f, dayId, s.id, artistOrigins.current[key], names));
  };

  const artistInputs = (dayId: string, s: SetRow, artistError: string | null) => {
    const names = artistDrafts[`${dayId}:${s.id}`] ?? artistNamesOf(s);
    const day = form.days.find((d) => d.id === dayId);
    const setName = s.artist.trim() || `set ${(day?.sets.findIndex((x) => x.id === s.id) ?? 0) + 1} of ${day?.label.trim() || 'this day'}`;
    return (
      <>
        {names.map((name, i) => (
          <View key={i}>
            <LabeledTextInput
              fieldRef={i === 0 ? blockRef(`set:${s.id}:artist`) : undefined}
              label={i === 0 ? 'Artist' : `B2B artist ${i + 1}`}
              accessibilityLabel={i === 0 ? `Artist for ${setName}` : `B2B artist ${i + 1} for ${setName}`}
              value={name}
              onChangeText={(v) => editArtistNames(dayId, s, names.map((n, j) => (j === i ? v : n)))}
              placeholder="Artist name"
              autoCapitalize="words"
              error={i === 0 ? artistError : null}
            />
            {unresolvedNames.has(`${s.id}:${name.trim()}`) && !s.artists.some((a) => a.id && a.name === name.trim()) ? (
              <Text style={styles.pickOnWeb}>Pick the artist on the web.</Text>
            ) : null}
            {i > 0 ? (
              <AppPressable
                onPress={() =>
                  editArtistNames(
                    dayId,
                    s,
                    names.filter((_, j) => j !== i),
                    i,
                  )
                }
                style={styles.removeBtn}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${name || 'artist'}`}
              >
                <Ionicons name="close" size={t.iconSize.sm} color={t.colors.accent.coral} />
                <Text style={styles.removeBtnText}>Remove</Text>
              </AppPressable>
            ) : null}
          </View>
        ))}
        {names.length < MAX_ARTISTS_PER_SET ? (
          <AppPressable
            onPress={() => editArtistNames(dayId, s, [...names, ''])}
            style={styles.addBtn}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`Add B2B artist to ${setName}`}
          >
            <Ionicons name="add" size={t.iconSize.md} color={t.colors.accent.aqua} />
            <Text style={styles.addBtnText}>Add B2B artist</Text>
          </AppPressable>
        ) : null}
      </>
    );
  };

  // Stage options for the per-set ModalSelect.
  const stageOptions: SelectOption[] = form.stages.map((s) => ({
    label: s.name || 'Untitled stage',
    value: s.id,
  }));

  // Timezone options — merge the festival's current custom zone in if off-list.
  const timeZoneOptions: SelectOption[] = listTimeZones(form.timeZone).map((tz) => ({
    label: tz,
    value: tz,
  }));

  // Inline messages follow the form, so each clears once its field is filled.
  const requiredErrors = {
    name: showRequired && !form.name.trim() ? 'Festival name is required.' : null,
    location: showRequired && !form.location.trim() ? 'Location is required.' : null,
    timeZone: showRequired && !form.timeZone ? "Choose the festival's time zone." : null,
  };

  // ── Save ──────────────────────────────────────────────────────────────────
  const handleSave = async () => {
    setFormError(null);
    setShowRequired(true);
    if (!form.name.trim()) {
      setFormError('Festival name is required.');
      scrollToField('festival:name');
      return;
    }
    if (!form.location.trim()) {
      setFormError('Location is required.');
      scrollToField('festival:location');
      return;
    }
    if (!form.timeZone) {
      setFormError("Choose the festival's time zone. Set times, countdowns and reminders use it.");
      scrollToField('festival:timeZone');
      return;
    }
    // Block obviously-malformed dates/times before hitting the server (the
    // fields show inline errors too; this is the gate before the write fires).
    const badDate = form.days.map((d) => d.date).some((d) => d.trim() !== '' && !isValidDate(d));
    if (badDate) {
      setFormError('One or more dates are invalid. Use YYYY-MM-DD.');
      return;
    }
    const badTime = form.days
      .flatMap((d) => d.sets)
      .flatMap((s) => [s.startTime, s.endTime])
      .some((tm) => tm.trim() !== '' && tm.trim().toLowerCase() !== 'tba' && !isValidTime(tm));
    if (badTime) {
      setFormError('One or more set times are invalid. Use HH:MM (24h) or leave blank.');
      return;
    }

    // Build the SAME payload shape the web form posts: stages[] + days[].sets[].
    // Empty/"TBA" times normalize to '' (the schema accepts an empty literal).
    const normTime = (v: string) => {
      const x = v.trim();
      return x === '' || x.toLowerCase() === 'tba' ? '' : x;
    };
    const payload: Record<string, unknown> = {
      name: form.name.trim(),
      location: form.location.trim(),
      timeZone: form.timeZone ? form.timeZone : null,
      b2bSeparator: form.b2bSeparator.trim() || 'b2b',
      // Preserve stage pin coords (authored in the map editor) so saving the
      // text fields here never silently drops a stage's location. null when
      // unpinned (Phase A contract: per-stage latitude/longitude).
      stages: form.stages.map((s) => ({
        id: s.id,
        name: s.name.trim(),
        color: s.color,
        latitude: s.latitude,
        longitude: s.longitude,
      })),
      // Round-trip the festival map-config (amenities/center/etc, authored in the
      // map editor). Sending the loaded value back keeps it on save; explicit
      // null clears it (Phase A: omit=keep, null=clear, object=replace).
      mapConfig: form.mapConfig,
      days: form.days.map((d) => ({
        id: d.id,
        label: d.label.trim(),
        date: d.date.trim(),
        sets: d.sets.map((s) => ({
          id: s.id,
          artist: s.artists.length
            ? joinArtistNames(
                s.artists.map((a) => a.name),
                form.b2bSeparator,
              )
            : s.artist.trim(),
          ...(s.artists.length ? { artists: artistsPayload(s) } : {}),
          stageId: s.stageId || null,
          startTime: normTime(s.startTime),
          endTime: normTime(s.endTime),
          linkUrl: s.linkUrl.trim() || null,
        })),
      })),
    };

    if (editingId && updatedAt) payload.expectedUpdatedAt = updatedAt;
    await send(payload, false);
  };

  // Posts the built payload. `confirmRemovals` is set only after the admin accepted
  // the removal summary, and that path needs a recent password check.
  const send = async (payload: Record<string, unknown>, confirmRemovals: boolean) => {
    const savedChanges = changes.total;
    let scheduleText = '';
    setSaving(true);
    setIssues(NO_ISSUES);
    try {
      if (editingId) {
        const body = { ...payload, notify: notifyPickers, ...(confirmRemovals ? { confirmRemovals: true } : {}) };
        const run = () =>
          api.put<{ scheduleNotice?: ScheduleNotice } | undefined>(`/admin/festivals/${editingId}`, body);
        const res = confirmRemovals ? await withReauth(run, askReauthPassword) : await run();
        if (confirmRemovals && res === null) return; // password prompt cancelled
        // Saved changes confirm in the banner (scrolled into view and announced); a schedule notice joins that text.
        if (res?.scheduleNotice) scheduleText = describeScheduleNotice(res.scheduleNotice);
      } else {
        const createdFestival = await api.post<{ id: string }>('/admin/festivals', payload);
        setTouched(false);
        allowLeave.current = true;
        router.replace({ pathname: '/admin/festival-edit', params: { id: createdFestival.id, created: '1' } });
        return;
      }
      setTouched(false);
      resetExpandedDays.current = true;
      const refreshed = await load();
      const savedText = `Saved ${plural(savedChanges)}.${scheduleText ? ` ${scheduleText}` : ''}`;
      setBanner(
        refreshed
          ? { text: savedText }
          : { text: `${savedText} Couldn't refresh the form. Close and reopen it before you edit again.`, error: true },
      );
    } catch (err: unknown) {
      const summary = removalFromError(err);
      if (summary) {
        setPendingRemoval({ summary, payload });
      } else {
        const found = issuesFromError(err);
        setIssues(found);
        if (found.length) {
          setExpandedDays((prev) => {
            const next = new Set(prev);
            for (const issue of found) {
              const day = issue.target.dayIndex === undefined ? undefined : form.days[issue.target.dayIndex];
              if (day) next.add(day.id);
            }
            return next;
          });
          setFormError('Fix the highlighted problems, then save again.');
          openIssue(found[0]!);
        } else {
          setFormError(mapErrorToUserMessage(err, "Couldn't save festival. Try again."));
        }
      }
    } finally {
      setSaving(false);
    }
  };

  // ── Publish ───────────────────────────────────────────────────────────────
  const doPublish = async () => {
    if (!editingId) return;
    setConfirmPublish(false);
    setBusy(true);
    setFormError(null);
    try {
      await publishFestival(editingId);
      const refreshed = await load();
      setBanner(
        refreshed
          ? { text: `${form.name} is live.` }
          : { text: `${form.name} is live. Couldn't refresh the form. Close and reopen it to see the new status.`, error: true },
      );
    } catch (err: unknown) {
      const blocked = checklistFromError(err);
      if (blocked) setChecklist(blocked);
      setFormError(mapErrorToUserMessage(err, "Couldn't publish festival. Try again."));
    } finally {
      setBusy(false);
    }
  };

  // ── Shift times ───────────────────────────────────────────────────────────
  const doShift = (dayId: string, opts: { stageId: string; fromTime: string; minutes: number }) => {
    setShiftDayId(null);
    const day = form.days.find((d) => d.id === dayId);
    if (!day) return;
    const ids = pickShiftTargets(day.sets, { stageId: opts.stageId || undefined, fromTime: opts.fromTime || undefined });
    if (ids.length === 0) {
      setBanner({ text: 'No sets with a time match that stage and start.' });
      return;
    }
    const shifted = shiftDaySets(form, dayId, ids, opts.minutes);
    updateForm(() => shifted.form);
    setBanner({ text: describeShiftResult(shifted.result, opts.minutes) });
  };

  // ── Delete ────────────────────────────────────────────────────────────────
  const openDelete = () => {
    if (!editingId) return;
    setImpact(null);
    setConfirm('delete');
    // No counts is fine: the dialog falls back to copy that does not need them.
    fetchDeleteImpact(editingId).then(setImpact, () => setImpact(null));
  };

  const doDelete = async () => {
    if (!editingId) return;
    setBusy(true);
    try {
      setConfirm(null);
      const done = await withReauth(async () => {
        await api.delete<void>(`/admin/festivals/${editingId}`);
        return true;
      }, askReauthPassword);
      if (done) {
        allowLeave.current = true;
        goBack();
      }
    } catch (err: unknown) {
      setFormError(mapErrorToUserMessage(err, "Couldn't delete festival. Try again."));
      setConfirm(null);
    } finally {
      setBusy(false);
    }
  };

  const headerTitle = editingId ? 'Edit festival' : 'Create festival';
  const status = festivalStatusLine(meta ?? {});
  const bannerText = banner?.text ?? (created === '1' ? 'Festival created as a draft. Only admins can see it.' : null);
  const dirty = touched || changes.total > 0;
  const canPublish = !busy && !dirty && !isPublishBlocked(checklist);
  const publishHint = dirty ? 'Save your changes first.' : isPublishBlocked(checklist) ? 'Finish the open items first.' : null;
  const warnings = checklist.filter((c) => c.status === 'warn').map((c) => c.label);
  const publishMessage =
    "Everyone can find this festival and join it. You can't turn it back into a draft." +
    (warnings.length ? ` Warnings: ${warnings.join(' ')}` : '');
  const saveLabel = !editingId
    ? 'Create festival'
    : changes.total === 0
      ? 'No changes'
      : `Save ${plural(changes.total)}`;

  // Blocks (stage, day, set) register here so an issue row can scroll to the one it names.
  const blockViews = useRef(new Map<string, HostInstance>());
  const blockRef = (key: string) => (el: HostInstance | null) => {
    if (el) blockViews.current.set(key, el);
    else blockViews.current.delete(key);
  };
  const scrollToBlock = (key: string | null) => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    const view = key ? blockViews.current.get(key) : undefined;
    const inner = scroll.getInnerViewRef();
    if (!view || !inner) {
      scroll.scrollTo({ y: 0, animated: false });
      return;
    }
    view.measureLayout(
      inner,
      (_x, y) => {
        scroll.scrollTo({ y: Math.max(0, y - t.spacing[3]), animated: false });
        // Inputs take keyboard focus; a select or block takes screen-reader focus.
        (view as { focus?: () => void }).focus?.();
        const handle = findNodeHandle(view);
        if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
      },
      () => scroll.scrollTo({ y: 0, animated: false }),
    );
  };

  // Tapping a line in the "Fix these" card opens the day it points at, scrolls to the block and moves screen-reader focus there.
  const openIssue = (issue: FestivalIssue) => {
    const { kind, dayIndex, setIndex, setId, stageId, stageIndex, field } = issue.target;
    const day = dayIndex === undefined ? undefined : form.days[dayIndex];
    if (day) setExpandedDays((prev) => new Set(prev).add(day.id));
    let key: string | null = null;
    if (kind === 'festival') {
      key = field ? `festival:${field}` : null;
    } else if (kind === 'set') {
      const id = setId ?? (day && setIndex !== undefined ? day.sets[setIndex]?.id : undefined);
      key = id ? `set:${id}` : day ? `day:${day.id}` : null;
    } else if (kind === 'day') {
      key = day ? `day:${day.id}` : null;
    } else if (kind === 'stage') {
      const id = stageId ?? (stageIndex !== undefined ? form.stages[stageIndex]?.id : undefined);
      key = id ? `stage:${id}` : null;
    }
    scrollToField(key, field);
  };

  // Two frames: a day that was collapsed has to mount its blocks before they can be measured.
  // Goes to the named input when one is registered, else to the block that holds it.
  const scrollToField = (key: string | null, field?: string) =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const fieldKey = key && field ? `${key}:${field}` : null;
        scrollToBlock(fieldKey && blockViews.current.has(fieldKey) ? fieldKey : key);
      }),
    );

  // Non-admins never reach the editor (AuthGate also blocks the route).
  if (!isAdmin) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title: headerTitle, headerShown: true }} />
        <EmptyState
          icon="lock-closed-outline"
          title="Admins only"
          message="This area is restricted to festival administrators."
        />
      </View>
    );
  }

  if (loading) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title: headerTitle, headerShown: true }} />
        <LoadingState label="Loading festival" />
      </View>
    );
  }

  if (loadError) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title: headerTitle, headerShown: true }} />
        <LoadErrorState
          title="Couldn't load festival"
          message="Something went wrong reaching the server."
          action={{ label: 'Try again', onPress: () => void load() }}
        />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: headerTitle, headerShown: true, gestureEnabled: !touched }} />
      <View style={styles.flex}>
        <ScrollView
          ref={scrollRef}
          automaticallyAdjustKeyboardInsets
          contentContainerStyle={[
            styles.scroll,
            { paddingBottom: t.spacing[6] },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {bannerText ? (
            <Text style={banner?.error ? styles.formError : styles.banner} accessibilityRole="alert" accessibilityLiveRegion="polite">
              {bannerText}
            </Text>
          ) : null}

          {/* Status + publish checklist (edit only) */}
          {editingId && meta ? (
            <FestivalStatusCard
              canPublish={canPublish}
              checklist={checklist}
              editingId={editingId}
              goToMapEditor={goToMapEditor}
              publishHint={publishHint}
              setConfirmPublish={setConfirmPublish}
              status={status}
            />
          ) : null}

          {/* Festival fields */}
          <FestivalFieldsSection
            blockRef={blockRef}
            fieldIssues={fieldIssues}
            form={form}
            requiredErrors={requiredErrors}
            timeZoneOptions={timeZoneOptions}
            updateForm={updateForm}
          />

          {/* Stages */}
          <FestivalStagesSection
            addStage={addStage}
            blockRef={blockRef}
            editingId={editingId}
            fieldIssuesOf={fieldIssuesOf}
            form={form}
            goToMapEditor={goToMapEditor}
            issuesByKey={issuesByKey}
            removeStage={removeStage}
            setStageField={setStageField}
            stageKeys={stageKeys}
          />

          {announcedLine ? <Text style={styles.emptyHint}>{announcedLine}</Text> : null}

          {/* Days & Artists */}
          <FestivalDaysSection
            addDay={addDay}
            addSet={addSet}
            artistInputs={artistInputs}
            blockRef={blockRef}
            changes={changes}
            engagement={engagement}
            engagementError={engagementError}
            expandedDays={expandedDays}
            fieldIssuesOf={fieldIssuesOf}
            filter={filter}
            form={form}
            issuesByKey={issuesByKey}
            removeDay={removeDay}
            removeSet={removeSet}
            setDayField={setDayField}
            setFilter={setFilter}
            setKeys={setKeys}
            setSetField={setSetField}
            setShiftDayId={setShiftDayId}
            stageOptions={stageOptions}
            toggleDay={toggleDay}
          />

          {issues.length > 0 ? (
            <View style={[styles.card, styles.blockError]}>
              <Text style={styles.checklistTitle} accessibilityRole="header">
                Fix these before saving
              </Text>
              {issues.map((issue, i) => (
                <AppPressable
                  key={`${issue.code}-${i}`}
                  onPress={() => openIssue(issue)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={issue.message}
                  style={styles.issueRow}
                >
                  <Text style={styles.fieldError}>{issue.message}</Text>
                </AppPressable>
              ))}
            </View>
          ) : null}

          {editingId ? (
            <View style={styles.notifyRow}>
              <View style={styles.notifyBody}>
                <Text style={styles.notifyTitle}>Tell people whose picks changed</Text>
                <Text style={styles.notifyHint}>
                  Sends one alert to each person who picked a set you moved or removed.
                </Text>
              </View>
              <AppSwitch
                value={notifyPickers}
                onValueChange={setNotifyPickers}
                accessibilityLabel="Tell people whose picks changed"
                accessibilityState={{ checked: notifyPickers }}
              />
            </View>
          ) : null}


          {/* Destructive: delete (edit only) */}
          {editingId ? (
            <AppPressable
              onPress={openDelete}
              style={styles.deleteBtn}
              activeOpacity={0.7}
              disabled={saving}
              accessibilityRole="button"
              accessibilityLabel="Delete festival"
            >
              <Ionicons name="trash-outline" size={t.iconSize.sm} color={t.colors.accent.coral} />
              <Text style={styles.deleteBtnText}>Delete festival</Text>
            </AppPressable>
          ) : null}
        </ScrollView>
      </View>
      {/* Save stays on screen however long the form gets. */}
      <View
        style={[
          styles.actions,
          {
            marginTop: 0,
            paddingHorizontal: t.spacing[4],
            paddingTop: t.spacing[3],
            paddingBottom: Math.max(t.spacing[3], insets.bottom),
            borderTopWidth: 1,
            borderTopColor: t.colors.border.default,
            backgroundColor: t.colors.bg.primary,
          },
        ]}
      >
        <AppPressable
          onPress={() => (touched ? setShowCancelConfirm(true) : goBack())}
          style={[styles.actionBtn, styles.cancelBtn]}
          activeOpacity={0.7}
          disabled={saving}
          accessibilityRole="button"
          accessibilityLabel="Cancel"
        >
          <Text style={styles.cancelBtnText}>Cancel</Text>
        </AppPressable>
        <AppPressable
          onPress={() => void handleSave()}
          style={[styles.actionBtn, styles.saveBtn, (saving || (!!editingId && changes.total === 0)) && styles.btnDisabled]}
          activeOpacity={0.7}
          disabled={saving || (!!editingId && changes.total === 0)}
          accessibilityRole="button"
          accessibilityLabel={saving ? 'Saving…' : saveLabel}
        >
          <Text style={styles.saveBtnText} maxFontSizeMultiplier={1.4}>
            {saving ? 'Saving…' : saveLabel}
          </Text>
        </AppPressable>
      </View>

      <ConfirmDialog
        visible={confirm === 'delete' && !busy}
        title={`Delete ${form.name.trim() || 'this festival'}?`}
        message={describeDeleteImpact(impact)}
        confirmLabel={busy ? 'Deleting…' : 'Delete'}
        destructive
        onConfirm={() => void doDelete()}
        onCancel={() => !busy && setConfirm(null)}
      />
      <ConfirmDialog
        visible={pendingRemoval !== null}
        title="Remove sets with picks?"
        message={pendingRemoval ? describeRemovals(pendingRemoval.summary) : ''}
        confirmLabel="Remove and save"
        destructive
        onConfirm={() => {
          const pending = pendingRemoval;
          setPendingRemoval(null);
          if (pending) void send(pending.payload, true);
        }}
        onCancel={() => setPendingRemoval(null)}
      />
      <ConfirmDialog
        visible={pendingRemove !== null}
        title={pendingRemove?.title ?? ''}
        message={pendingRemove?.message ?? ''}
        confirmLabel="Remove"
        destructive
        onConfirm={() => {
          pendingRemove?.run();
          setPendingRemove(null);
        }}
        onCancel={() => setPendingRemove(null)}
      />
      <ConfirmDialog
        visible={confirmPublish}
        title={`Publish ${form.name.trim() || 'this festival'}?`}
        message={publishMessage}
        confirmLabel="Publish"
        onConfirm={() => void doPublish()}
        onCancel={() => setConfirmPublish(false)}
      />
      <ShiftTimesDialog
        visible={shiftDayId !== null}
        stages={stageOptions}
        onCancel={() => setShiftDayId(null)}
        onConfirm={(opts) => shiftDayId && doShift(shiftDayId, opts)}
      />
      {reauthDialog}
      <ConfirmDialog
        visible={showCancelConfirm}
        title="Discard changes?"
        message="You have unsaved edits. Leaving now discards them."
        confirmLabel="Discard"
        destructive
        onConfirm={() => {
          setShowCancelConfirm(false);
          discardAndLeave();
        }}
        onCancel={() => {
          blockedAction.current = null;
          setShowCancelConfirm(false);
        }}
      />
    </View>
  );
}
