import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import Button from '../ui/Button';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@festie/shared';
import { ApiClientError, mapErrorToUserMessage } from '@festie/shared/services/api';
import {
  bulkArchiveFestivals,
  describeRemovals,
  removalFromError,
  withReauth,
} from '@festie/shared/services/admin';
import {
  fetchAdminFestival,
  fetchArchivedFestivals,
  fetchDeleteImpact,
  issuesFromError,
  restoreFestival,
  type FestivalScope,
} from '@festie/shared/services/festivalAdmin';
import {
  clearEditBackup,
  createManageFestival,
  describeAlertConfirm,
  describeStaleSave,
  loadEditBackup,
  saveEditBackup,
  type ManageOrganization,
} from '@festie/shared/services/organizer';
import { MANAGE_EDIT_COPY } from '@festie/shared/constants/manageEditCopy';
import { describeDeletedFestivals, describeVersionDifferences, matchDayIds, mergeFestivalEdits, versionDifferenceKey, withLineupIds } from '@festie/shared/utils/festivalAdmin';
import { getLineupInterest, getSetEngagement, type LineupInterestCounts, type SetEngagementMap } from '@festie/shared/services';
import {
  updateAdminFestival,
  createAdminFestival,
  deleteAdminFestival,
  type AdminFestivalDetail,
  type ArchivedFestival,
} from '@festie/shared/services/festivalAdmin';
import type { EditableFestival, FestivalIssue } from '@festie/shared/utils';
import {
  bulkConfirmCopy,
  countFestivalChanges,
  describeDeleteImpact,
  describeScheduleNotice,
  festivalRequiredErrors,
  SELECTION_LIMIT_MESSAGE,
  sortFestivalsForPicker,
  summarizeBulkResults,
  toggleSelection,
  type ScheduleNotice,
} from '@festie/shared/utils';
import { useReauthPrompt } from '../../hooks/useReauthPrompt';
import { useToast } from '../../lib/toastContext';
import { useUnsavedChangesGuard } from '../../hooks/useUnsavedChangesGuard';
import type { Festival as FormFestival } from './FestivalEditForm';
import { toFormFestival } from './festivalFormMapper';
import FestivalStatusPanel, { FestivalMeta } from './FestivalStatusPanel';
import ManageFestivalList from '../manage/ManageFestivalList';
import { FestivalModeContext } from './festivalModeContext';
import SelectionBar from './SelectionBar';
import AdminFestivalSubTabs, { FESTIVAL_PANEL_ID, festivalTabId, type OpenView } from './AdminFestivalSubTabs';
import ArchivedFestivalRow from './ArchivedFestivalRow';
import FestivalListRow from './FestivalListRow';
import FestivalArtists from './FestivalArtists';
import FestivalAnnouncements from './FestivalAnnouncements';
import ManageInterest from '../manage/ManageInterest';
import { cn } from '../../lib/utils';
import EmptyState from '../ui/EmptyState';
import LoadingState from '../ui/LoadingState';
import Select from '../ui/Select';
import ConfirmDialog from '../ui/ConfirmDialog';
import { ArrowLeft, Plus, SearchX } from 'lucide-react';
import { useAdminSearch, type AdminSearch } from './useAdminSearch';
import { ADMIN_QUERY_OPTIONS, adminKeys, useAdminFestivals, useManageFestivals, useReviewQueue } from './adminQueries';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import { pluralize } from '@festie/shared/utils/format';
import { SEARCH_INPUT_CLASS } from './adminStyles';

// The editor, import, map and preview are the bulk of this file and open only from a festival, so they load on demand.
// The loaders are named so the URL can start a load before the festival data arrives.
const loadEditForm = () => import('./FestivalEditForm');
const loadMapEditor = () => import('./FestivalMapEditor');
const loadLineupImport = () => import('./LineupImport');
const loadPreview = () => import('./AdminFestivalPreview');
const FestivalEditForm = lazy(loadEditForm);
const FestivalMapEditor = lazy(loadMapEditor);
const LineupImport = lazy(loadLineupImport);
const AdminFestivalPreview = lazy(loadPreview);
const VIEW_LOADERS = { preview: loadPreview, edit: loadEditForm, map: loadMapEditor, import: loadLineupImport };

type ListView = 'live' | 'archived';

const SEARCH_URL_DELAY_MS = 300;
/**
 * Festival management: CRUD, CSV import/export, lineup management.
 *
 * Hosts the list view, the new-festival form and the open-festival editor. Which one shows,
 * and the search text, live in the URL (`festival`, `view`, `q`), so refresh, Back and shared
 * links reopen the same view. The edit form itself (stages, days, per-set artist rows) is
 * split into FestivalEditForm → DayEditor → SetEditor.
 */
interface AdminFestivalsProps {
  /**
   * `organizer` is the /manage page of an organization member (plan-v3 5.5): the same editor over the organizer
   * API, with the admin-only controls left out. Admins never pass it.
   */
  mode?: 'admin' | 'organizer';
  /** Organizer mode: the member's organizations from GET /manage/me. */
  organizations?: ManageOrganization[];
  /** Organizer mode: the organization a new festival starts in, when the member picked one in the switcher. */
  defaultOrgId?: string;
}

const NO_ORGANIZATIONS: ManageOrganization[] = [];
const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || '';
const focusNotice = (notice: HTMLElement | null) => {
  notice?.focus({ preventScroll: true });
  notice?.scrollIntoView?.({ block: 'center' });
};

export default function AdminFestivals({ mode = 'admin', organizations = NO_ORGANIZATIONS, defaultOrgId }: AdminFestivalsProps = {}) {
  const organizer = mode === 'organizer';
  const scope: FestivalScope = organizer ? 'manage' : 'admin';
  const [{ festival: festivalId, view: urlView, q, preview: previewId }, setAdminSearch] = useAdminSearch(
    organizer ? '/manage' : '/admin',
  );
  const queryClient = useQueryClient();
  const organizerPlatformOn = useAuthStore((state) => state.user?.organizerPlatform !== false);
  const userId = useAuthStore((state) => state.user?.id ?? '');
  const festivalsQuery = useAdminFestivals(!organizer);
  const manageQuery = useManageFestivals(organizer);
  const waitingIds = new Set((useReviewQueue(!organizer && organizerPlatformOn).data?.requests ?? []).map((r) => r.festivalId));
  const festivals = festivalsQuery.data ?? [];
  const [archived, setArchived] = useState<ArchivedFestival[]>([]);
  const [archivedState, setArchivedState] = useState<'loading' | 'error' | 'loaded'>('loading');
  const [listView, setListView] = useState<ListView>('live');
  const [notifyPickers, setNotifyPickers] = useState(true);
  const [formData, setFormData] = useState<Partial<FormFestival>>({});
  const [original, setOriginal] = useState<Partial<FormFestival> | null>(null);
  const [meta, setMeta] = useState<FestivalMeta>({});
  const [issues, setIssues] = useState<FestivalIssue[]>([]);
  // Set by a save that misses a required field; the messages then follow the form.
  const [showRequired, setShowRequired] = useState(false);
  const [saving, setSaving] = useState(false);
  // The save response is the only place the server reports a weak venue match; it is not stored.
  const [venueGuessedFor, setVenueGuessedFor] = useState<string | null>(null);
  // Bumped when Discard or Restore replaces the form data, to remount the form: SetEditor keeps artist-name drafts in local state.
  const [formMount, setFormMount] = useState(0);
  const [initialExpandedDays, setInitialExpandedDays] = useState<Set<string>>(new Set());
  // The box keeps what was typed (the URL value is trimmed); the URL follows after a pause.
  const [searchQuery, setSearchQuery] = useState(q ?? '');
  const [confirmDelete, setConfirmDelete] = useState<{ id: string; title: string; description: string } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<ArchivedFestival | null>(null);
  const [restoreBusy, setRestoreBusy] = useState(false);
  // When set, the Artists panel takes over the panel for this festival.
  const [artistsTarget, setArtistsTarget] = useState<{ id: string; name: string } | null>(null);
  // Per-set picks and reminders for the festival being edited.
  const [engagement, setEngagement] = useState<SetEngagementMap | undefined>(undefined);
  const [engagementError, setEngagementError] = useState(false);
  const [interestCounts, setInterestCounts] = useState<LineupInterestCounts | undefined>(undefined);
  const [pendingRemoval, setPendingRemoval] = useState<string | null>(null);
  // A verified organization confirms the head count before a save tells people their picks changed (plan-v3 6.2).
  const [pendingAlert, setPendingAlert] = useState<{ text: string } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [selectionNote, setSelectionNote] = useState<string | undefined>();
  // The festival id whose saved data is in the form. Null means the form is not seeded yet.
  const [seededId, setSeededId] = useState<string | null>(null);
  // Set after a save: the next load goes into the open form in place, so scroll and focus stay. `sent` is the form that was saved,
  // `savedAt` the version that save wrote.
  const [reseed, setReseed] = useState<{ id: string; sent: Partial<FormFestival>; savedAt?: string } | null>(null);
  // A navigation that waits one render so the unsaved-changes guard sees a clean form.
  const [pendingNav, setPendingNav] = useState<AdminSearch | null>(null);
  // Organizer mode: the organization a new festival goes to, and a banner that keeps the form on screen (409s).
  const [newOrgId, setNewOrgId] = useState('');
  // 'stale' (409) keeps the form and offers Show their version; 'restore' offers the edits kept on this device.
  const [banner, setBanner] = useState<{ kind: 'stale' | 'owner' | 'restore'; text: string } | null>(null);
  // For 'restore', what a restore would overwrite: it shows after the first press. The next press goes ahead while
  // `askedClashes`, the values that the list stands for, are still the same.
  const [theirVersion, setTheirVersion] = useState<string[] | null>(null);
  const askedClashes = useRef('');
  const bannerRef = useRef<HTMLDivElement>(null);
  // A refused save can come from far down the form, where a banner at the top is off screen.
  useEffect(() => {
    if (banner && banner.kind !== 'restore') focusNotice(bannerRef.current);
  }, [banner]);
  const { toast, toastError } = useToast();
  const { askPassword, reauthDialog } = useReauthPrompt();

  // What is on screen: the list, the new-festival form (`edit`, no id) or an open festival.
  const requestedView: OpenView | null = festivalId ? (urlView ?? 'edit') : urlView === 'edit' ? 'edit' : null;

  const detail = useQuery({
    queryKey: adminKeys.festival(festivalId ?? ''),
    queryFn: () => fetchAdminFestival(festivalId!, scope),
    enabled: !!festivalId,
    refetchOnMount: 'always',
    ...ADMIN_QUERY_OPTIONS,
  });
  const notFound = detail.error instanceof ApiClientError && detail.error.status === 404;
  const deletedNotice = organizer ? describeDeletedFestivals((manageQuery.data ?? []).filter((f) => f.id === festivalId)) : null;
  // The list can be older than the deletion, and only the list says that the festival was deleted.
  useEffect(() => {
    if (organizer && notFound) void queryClient.invalidateQueries({ queryKey: adminKeys.manageFestivals });
  }, [organizer, notFound, queryClient]);

  // Organizer mode: the organization of the open festival (or of a new one) decides what the form allows.
  const eligibleOrgs = organizations.filter((o) => o.role === 'owner' && o.status !== 'suspended');
  const targetOrgId = newOrgId || eligibleOrgs.find((o) => o.id === defaultOrgId)?.id || eligibleOrgs[0]?.id || '';
  // The festival GET does not carry its organization, so an open festival takes it from the member's festival
  // list. With one organization there is no doubt.
  const openOrgId = manageQuery.data?.find((f) => f.id === festivalId)?.organizationId;
  const formOrg = organizer
    ? organizations.find((o) => o.id === (festivalId ? (openOrgId ?? (organizations.length === 1 ? organizations[0]?.id : undefined)) : targetOrgId))
    : undefined;
  // An open festival whose organization is not known yet shows no editor: the admin controls must never flash up.
  const orgUnknown = organizer && !!festivalId && !formOrg;
  const orgMissing = orgUnknown && !manageQuery.isPending;
  const orgRole = formOrg?.role;
  const verifiedOwner = organizer && orgRole === 'owner' && formOrg?.verified === true;
  // A verified organization's save alerts at once, so its members get the checkbox an admin has.
  const verifiedMember = organizer && formOrg?.verified === true;
  // The organizer panels below the editor open only for an owner of a live festival (Interest also needs a verified organization).
  const announcementsOpen = !!festivalId && organizer && orgRole === 'owner' && !!meta.publishedAt && formOrg?.status === 'active';
  const interestOpen = !!festivalId && verifiedOwner && !!meta.publishedAt;
  // A viewer, or a member of a suspended organization, reads only (plan-v3 5.5 and 5.6).
  const canWrite = !organizer || (orgRole !== 'viewer' && formOrg?.status !== 'suspended');
  const openView: OpenView | null = !canWrite && requestedView ? 'edit' : requestedView;
  const editing = openView === 'edit';

  // Start the chunk of the view the URL names now, in parallel with the festival request.
  const wantedChunk = previewId ? 'preview' : openView;
  useEffect(() => {
    if (wantedChunk) void VIEW_LOADERS[wantedChunk]();
  }, [wantedChunk]);

  const changes = useMemo(
    () => countFestivalChanges(original as EditableFestival | null, formData as EditableFestival),
    [original, formData],
  );
  const seeded = !festivalId || seededId === festivalId;
  const { confirmLeave, guardDialog } = useUnsavedChangesGuard(
    editing && seeded && changes.total > 0 && !pendingNav,
  );

  const go = (next: AdminSearch) => setPendingNav(next);
  const leave = (next: AdminSearch) => confirmLeave(() => go(next));

  useEffect(() => {
    if (!pendingNav) return;
    setAdminSearch(pendingNav);
    setPendingNav(null);
  }, [pendingNav, setAdminSearch]);

  // An outside change to q (link, finder) moves the box.
  useEffect(() => {
    setSearchQuery((t) => (t.trim() === (q ?? '') ? t : (q ?? '')));
  }, [q]);

  useEffect(() => {
    if (searchQuery.trim() === (q ?? '')) return;
    const timer = setTimeout(
      () => setAdminSearch({ tab: 'festivals', ...(searchQuery.trim() && { q: searchQuery.trim() }) }, { replace: true }),
      SEARCH_URL_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, [searchQuery, q, setAdminSearch]);

  const clearEditor = () => {
    setNotifyPickers(true);
    // A new organizer festival starts in the browser's time zone (plan-v3 5.1 step 6).
    setFormData(organizer ? { timeZone: browserTimeZone() } : {});
    setOriginal(null);
    setMeta({});
    setIssues([]);
    setShowRequired(false);
    setBanner(null);
    setInitialExpandedDays(new Set());
    setEngagement(undefined);
    setEngagementError(false);
    setInterestCounts(undefined);
  };

  // Leaving the Details view drops the seeded form; coming back loads the saved festival again.
  useEffect(() => {
    if (festivalId && editing) return;
    setSeededId(null);
    if (!festivalId) clearEditor();
  }, [festivalId, editing]);

  // Seeds the form from the saved festival once. A background refetch never overwrites edits.
  // Every day gets an id (the list endpoint omits them) and each day's sets sort by stage, then start time.
  useEffect(() => {
    const inPlace = seededId === festivalId && reseed?.id === festivalId ? reseed : null;
    if (!festivalId || !editing || (seededId === festivalId && !inPlace) || !detail.data || detail.isFetching || detail.isError) return;
    // Without signal the refresh after a save waits, and `detail.data` is still the festival from before that save.
    if (detail.isPaused && queryClient.getQueryState(adminKeys.festival(festivalId))?.isInvalidated) return;
    const {
      checklist,
      publishedAt,
      updatedByUsername,
      publishRequestedAt,
      publishReviewNote,
      ...full
    }: AdminFestivalDetail = detail.data;
    const loaded = toFormFestival(full);
    // The rows are keyed by day id, and a load numbers the days again: keep the ids the open form has.
    const form = inPlace ? { ...loaded, days: matchDayIds(loaded.days ?? [], inPlace.sent.days ?? []) } : loaded;
    const days = form.days ?? [];
    setReseed(null);
    setNotifyPickers(true);
    // Anything typed while the save ran stays, as an unsaved change.
    const merged = inPlace && formData !== inPlace.sent ? mergeFestivalEdits(inPlace.sent, formData, form) : null;
    // The server also changes what it saves (an artist id, a trimmed name). With the version of this save still in
    // place nobody else wrote, so such a difference is no conflict. Otherwise a teammate or a venue lookup wrote after
    // this save: the form still names the version of this save, so the server refuses the next one as stale only when a
    // teammate saved.
    const savedAt = inPlace?.savedAt;
    if (!merged?.conflicts.length || (savedAt && savedAt === full.updatedAt)) {
      setOriginal(form);
      setFormData(merged?.form ?? form);
    }
    setMeta({
      publishedAt,
      updatedAt: full.updatedAt,
      updatedByUsername,
      checklist,
      publishRequestedAt,
      publishReviewNote,
      slug: full.slug,
    });
    setBanner(null);
    setIssues([]);
    setShowRequired(false);
    setInitialExpandedDays(new Set(days.length === 1 && days[0] ? [days[0].id] : []));
    if (!inPlace) setEngagement(undefined);
    setEngagementError(false);
    // Pick counts load beside the festival; a failure only hides the counts. An organizer gets no counts until
    // the aggregate rules of plan-v3 section 4 exist, so nothing is requested.
    if (!organizer) getSetEngagement(festivalId).then(setEngagement, () => setEngagementError(true));
    // Marks are a published-festival feature. A failure only hides the column, so it needs no message.
    if (!inPlace) setInterestCounts(undefined);
    if (!organizer && publishedAt && Array.isArray(full.lineup) && full.lineup.length > 0) {
      getLineupInterest(festivalId).then((res) => setInterestCounts(res.counts), () => setInterestCounts(undefined));
    }
    setTheirVersion(null);
    const kept = loadEditBackup(window.localStorage, userId, festivalId);
    if (kept) {
      const at = new Date(kept.savedAt);
      const when = Number.isNaN(at.getTime()) ? undefined : at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
      setBanner({ kind: 'restore', text: `${MANAGE_EDIT_COPY.keptEdits(when)} ${MANAGE_EDIT_COPY.restoreHint}` });
    }
    setSeededId(festivalId);
  }, [festivalId, editing, seededId, reseed, detail.data, detail.isFetching, detail.isError, detail.isPaused, queryClient, organizer, userId, formData]);

  // Refreshes every admin read, then seeds the form again from the saved festival.
  const reloadEditor = async () => {
    await queryClient.invalidateQueries({ queryKey: ['admin'] });
    setSeededId(null);
  };

  const refreshAdmin = () => queryClient.invalidateQueries({ queryKey: ['admin'] });

  const loadArchived = async () => {
    setArchivedState('loading');
    try {
      const result = await fetchArchivedFestivals();
      setArchived(Array.isArray(result) ? result : []);
      setArchivedState('loaded');
    } catch (err: unknown) {
      setArchivedState('error');
      toastError(err, "Couldn't load deleted festivals. Try again.");
    }
  };

  const showView = (next: ListView) => {
    setListView(next);
    if (next === 'archived') loadArchived();
  };

  const afterEditSave = async (id: string, sent: Partial<FormFestival>, notice?: ScheduleNotice, savedAt?: string) => {
    const n = changes.total;
    // What was sent is saved, also when the refresh below fails: it must not count as unsaved, and the next save must
    // name the version of this one.
    const saved = savedAt ? { ...sent, updatedAt: savedAt } : sent;
    setOriginal(saved);
    setFormData((f) => (f === sent ? saved : { ...f, updatedAt: saved.updatedAt }));
    await refreshAdmin();
    setReseed({ id, sent: saved, savedAt });
    toast(notice ? describeScheduleNotice(notice) : `Saved ${pluralize(n, 'change')}.`, 'success');
  };

  // The form stays editable while a publish, a submit or a withdraw runs. None of them sends the form, so the festival
  // loads again under what was typed since the last save.
  const afterStatusChange = async (id: string) => {
    await refreshAdmin();
    if (original) setReseed({ id, sent: original });
  };

  // The whole lineup can be large (JSON_LIMIT is 256 kb), so a save resends it only when it changed.
  // A PUT without `lineup` keeps the stored list.
  // The form cannot edit the venue point, and sending the loaded one back would overwrite a newer server geocode.
  const festivalBody = (form: Partial<FormFestival>) => {
    const { lineup, latitude: _latitude, longitude: _longitude, ...rest } = form;
    const changed =
      countFestivalChanges({ lineup: original?.lineup } as EditableFestival, { lineup } as EditableFestival).total > 0;
    return changed ? { ...rest, lineup } : rest;
  };

  const handleSave = () => save();

  // `alertConfirmed` is a verified organization's yes to the head count of the people the save would alert.
  // `confirmRemovals` is the yes to removing sets with picks; it never asks for the head count as well.
  const save = async ({ alertConfirmed = false, confirmRemovals = false } = {}) => {
    // A save would delete or replace the kept edits, so the person first chooses what happens to them.
    if (banner?.kind === 'restore') {
      focusNotice(bannerRef.current);
      return;
    }
    const missing = festivalRequiredErrors(formData);
    const firstMissing = (['name', 'location', 'timeZone'] as const).find((field) => missing[field]);
    if (firstMissing) {
      setShowRequired(true);
      // After the render, so the field already carries its message when a screen reader lands on it.
      setTimeout(() => {
        const input = document.getElementById(`festival-${firstMissing}`);
        input?.focus();
        // focus() alone can leave the field and its message under the sticky headers or the save bar.
        input?.scrollIntoView?.({ block: 'center' });
      }, 0);
      return;
    }

    if (organizer && !festivalId && !targetOrgId) {
      toast('Choose the organization this festival belongs to.', 'error');
      return;
    }

    // An edit made while the save runs is matched to the saved names by id, so new names get theirs before they go out.
    const form = festivalId ? withLineupIds(formData, original?.lineup) : formData;
    if (form !== formData) setFormData(form);
    setSaving(true);
    setBanner(null);
    try {
      if (festivalId) {
        if (verifiedMember && notifyPickers && !alertConfirmed && !confirmRemovals) {
          const dry = await updateAdminFestival(
            festivalId,
            { ...festivalBody(form), expectedUpdatedAt: form.updatedAt, notify: true, dryRun: true },
            scope,
          );
          const notice = dry?.scheduleNotice;
          if (notice?.notified) {
            setPendingAlert({ text: describeAlertConfirm(notice.people, dry?.runsLeft) });
            return;
          }
        }
        // Wrapped, because withReauth answers null for a cancelled password prompt and a save may answer nothing.
        const put = async () => ({
          res: await updateAdminFestival(
            festivalId,
            {
              ...festivalBody(form),
              expectedUpdatedAt: form.updatedAt,
              ...(confirmRemovals && { confirmRemovals }),
              // An unverified organization's alert is held for an admin, so the server needs the request to hold it.
              notify: organizer && !verifiedMember ? true : notifyPickers,
            },
            scope,
          ),
        });
        const done = confirmRemovals ? await withReauth(put, askPassword, { retryWrongPassword: true }) : await put();
        if (done === null) return;
        setPendingRemoval(null);
        setVenueGuessedFor(done.res?.venueGuessed ? festivalId : null);
        clearEditBackup(window.localStorage, userId, festivalId);
        await afterEditSave(festivalId, form, done.res?.scheduleNotice, done.res?.updatedAt);
      } else {
        const created = organizer
          ? await createManageFestival({ ...formData, organizationId: targetOrgId })
          : await createAdminFestival(formData);
        setVenueGuessedFor(created?.venueGuessed && created.id ? created.id : null);
        toast(
          organizer
            ? 'Festival created as a draft. Only your team and Festie can see it.'
            : 'Festival created as a draft. Only admins can see it.',
          'success',
        );
        await refreshAdmin();
        go(created?.id ? { tab: 'festivals', festival: created.id, view: 'edit' } : { tab: 'festivals' });
      }
    } catch (err: unknown) {
      // The removal dialog would cover the banner, the highlights and the toast below.
      setPendingRemoval(null);
      // The form keeps its values: only a banner appears, and Reload is the person's choice (plan-v3 5.6, 5.9).
      if (festivalId && err instanceof ApiClientError && err.code === 'FESTIVAL_CHANGED') {
        // The edits go to local storage first, so a reload that reseeds the form cannot lose them (plan-v3 5.9).
        saveEditBackup(window.localStorage, userId, festivalId, form, new Date(), original);
        setTheirVersion(null);
        setBanner({ kind: 'stale', text: `${describeStaleSave(err.details)} ${MANAGE_EDIT_COPY.staleHint}` });
        return;
      }
      const removal = removalFromError(err);
      if (removal && organizer && orgRole !== 'owner') {
        setBanner({
          kind: 'owner',
          text: `Attendees already picked these sets. An owner of ${formOrg?.name ?? 'your organization'} must confirm the removal.`,
        });
        return;
      }
      if (removal) {
        setPendingRemoval(describeRemovals(removal, notifyPickers));
        return;
      }
      const found = issuesFromError(err);
      setIssues(found);
      if (found.length > 0) toast('Fix the highlighted problems, then save again.', 'error');
      else toastError(err, "Couldn't save festival. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const nameOf = (id: string) =>
    (organizer ? manageQuery.data : festivals)?.find((f) => f.id === id)?.name || 'this festival';

  const handleDelete = async (id: string) => {
    const name = nameOf(id);
    let description = describeDeleteImpact(null, scope);
    try {
      description = describeDeleteImpact(await fetchDeleteImpact(id, scope), scope);
    } catch (err: unknown) {
      console.warn('Could not load delete impact', err);
    }
    setConfirmDelete({ id, title: `Delete ${name}?`, description });
  };

  const doDelete = async () => {
    if (!confirmDelete) return;
    const { id } = confirmDelete;
    const name = nameOf(id);
    setDeleteBusy(true);
    try {
      const done = await withReauth(async () => {
        await deleteAdminFestival(id, scope);
        return true;
      }, askPassword, { retryWrongPassword: true });
      if (done === null) return;
      toast(`Deleted ${name}`, 'success');
      setConfirmDelete(null);
      await refreshAdmin();
    } catch (err: unknown) {
      toastError(err, "Couldn't delete festival. Try again.");
    } finally {
      setDeleteBusy(false);
    }
  };

  const toggleSelected = (id: string) => {
    const { next, limited } = toggleSelection(selected, id);
    setSelected(next);
    setSelectionNote(limited ? SELECTION_LIMIT_MESSAGE : undefined);
  };

  const doArchive = async () => {
    const ids = [...selected];
    setArchiveBusy(true);
    try {
      const done = await withReauth(() => bulkArchiveFestivals(ids), askPassword, { retryWrongPassword: true });
      if (done === null) return;
      const archivedIds = new Set(done.results.filter((r) => r.status === 'archived').map((r) => r.festivalId));
      toast(summarizeBulkResults('archive', done.results), archivedIds.size === ids.length ? 'success' : 'error');
      setSelected(new Set());
      setSelectionNote(undefined);
      setConfirmArchive(false);
      await refreshAdmin();
    } catch (err: unknown) {
      setConfirmArchive(false);
      toastError(err, "Couldn't delete festivals. Try again.");
    } finally {
      setArchiveBusy(false);
    }
  };

  const doRestore = async () => {
    if (!pendingRestore) return;
    const item = pendingRestore;
    setRestoreBusy(true);
    try {
      const { published } = await restoreFestival(item.id);
      toast(published ? `${item.name} is restored.` : `${item.name} is restored as a draft.`, 'success');
      setPendingRestore(null);
      await Promise.all([refreshAdmin(), loadArchived()]);
    } catch (err: unknown) {
      setPendingRestore(null);
      toastError(err, "Couldn't restore festival. Try again.");
    } finally {
      setRestoreBusy(false);
    }
  };

  // The map and import views save on their own; refresh the festival so the form picks up the new save time.
  // They call this at each save, because browser Back leaves them without any handler here.
  const refreshFestival = () => queryClient.invalidateQueries({ queryKey: adminKeys.festival(festivalId ?? '') });

  const closeMap = async () => {
    if (!festivalId) return;
    await refreshFestival();
    setAdminSearch({ tab: 'festivals', festival: festivalId, view: 'edit' });
  };

  const needle = searchQuery.trim().toLowerCase();
  // Upcoming first and past last, the order every festival picker uses.
  const filteredArchived = archived.filter(
    (f) => f.name.toLowerCase().includes(needle) || (f.location ?? '').toLowerCase().includes(needle),
  );
  const filteredFestivals = sortFestivalsForPicker(
    festivals.filter((f) => f.name.toLowerCase().includes(needle) || (f.location ?? '').toLowerCase().includes(needle)),
  );

  if (previewId) {
    return (
      <Suspense fallback={<LoadingState label="Loading preview…" />}>
        <AdminFestivalPreview festivalId={previewId} scope={scope} />
      </Suspense>
    );
  }

  if (artistsTarget) {
    return (
      <FestivalArtists festivalId={artistsTarget.id} festivalName={artistsTarget.name} onClose={() => setArtistsTarget(null)} />
    );
  }

  const toggleClass = (active: boolean) =>
    cn(
      'px-3 py-1.5 min-h-11 rounded-md text-sm font-medium transition-colors',
      active ? 'bg-accent-aqua/20 text-accent-aqua' : 'text-text-secondary hover:text-text-primary',
    );

  const backButton = (
    <button
      type="button"
      onClick={() => leave({ tab: 'festivals', ...(q && { q }) })}
      className="inline-flex items-center gap-2 min-h-11 text-sm text-text-secondary hover:text-text-primary transition-colors"
    >
      <ArrowLeft className="w-4 h-4" aria-hidden="true" />
      {organizer ? 'Back to my festivals' : 'Back to festivals'}
    </button>
  );

  const savedName = detail.data?.name || formData.name || 'this festival';

  const reloadAfterNotice = () => {
    const reload = () => {
      setBanner(null);
      void reloadEditor();
    };
    // The form stays editable after a refused save, so the kept copy takes what was typed since.
    const kept =
      !festivalId || changes.total === 0 || saveEditBackup(window.localStorage, userId, festivalId, formData, new Date(), original);
    // Storage that is full or blocked keeps nothing, so the reload would drop the edits: ask first.
    if (kept) reload();
    else confirmLeave(reload);
  };

  // What differs between the festival as saved now and the member's copy. It changes nothing.
  const showTheirVersion = async () => {
    if (!festivalId) return;
    try {
      const latest = await fetchAdminFestival(festivalId, scope);
      const lines = describeVersionDifferences(latest, formData as EditableFestival);
      setTheirVersion(lines.length > 0 ? lines : ['Their version matches your copy.']);
    } catch (err: unknown) {
      toastError(err, "Couldn't load their version. Try again.");
    }
  };

  // Puts the kept edits back into the form, on top of the version that is saved now. Asks first when that would
  // overwrite something a teammate saved or this person typed since.
  const restoreEdits = () => {
    if (!festivalId) return;
    const kept = loadEditBackup(window.localStorage, userId, festivalId);
    if (kept) {
      const mine = kept.form as EditableFestival;
      const now = formData as EditableFestival;
      const { form, conflicts, clashKey } = kept.base
        ? mergeFestivalEdits(kept.base as EditableFestival, mine, now)
        : {
            form: { ...mine, updatedAt: formData.updatedAt },
            conflicts: describeVersionDifferences(now, mine),
            clashKey: versionDifferenceKey(now, mine),
          };
      // The form stays editable under the list, so a press can replace other text than the list shows: ask again.
      if (conflicts.length > 0 && !(theirVersion && askedClashes.current === clashKey)) {
        askedClashes.current = clashKey;
        setTheirVersion(conflicts);
        return;
      }
      setFormData(form as Partial<FormFestival>);
      setFormMount((n) => n + 1);
    }
    clearEditBackup(window.localStorage, userId, festivalId);
    setBanner(null);
  };

  const dropKeptEdits = () => {
    if (festivalId) clearEditBackup(window.localStorage, userId, festivalId);
    setBanner(null);
  };

  const renderEditor = () => (
    <div className="space-y-4">
      {organizer && formOrg && (
        <p className="text-sm text-text-secondary">
          {formOrg.name}. You are {formOrg.role === 'owner' ? 'an owner' : `${formOrg.role === 'editor' ? 'an' : 'a'} ${formOrg.role}`}.
          {orgRole === 'viewer' && ' You can look at this festival but not change it.'}
        </p>
      )}
      {organizer && formOrg?.status === 'suspended' && (
        <p role="alert" className="rounded-xl border border-accent-amber p-3 text-sm text-accent-amber">
          Your organization&apos;s access is paused. Your live festivals stay visible to attendees.{' '}
          <a href="mailto:support@festie.us" className="underline">
            Contact Festie
          </a>
        </p>
      )}
      {organizer && !festivalId && eligibleOrgs.length > 1 && (
        <div>
          <label htmlFor="new-festival-org" className="block text-sm font-medium text-text-primary mb-2">
            Organization
          </label>
          <Select
            id="new-festival-org"
            value={targetOrgId}
            onChange={(e) => setNewOrgId(e.target.value)}
            >
            {eligibleOrgs.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </Select>
        </div>
      )}
      {banner && (
        <div
          ref={bannerRef}
          role="alert"
          tabIndex={-1}
          className="rounded-xl border border-accent-coral p-3 text-sm text-text-primary space-y-2"
        >
          <p>{banner.text}</p>
          {banner.kind === 'stale' && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={reloadAfterNotice}>
                Reload
              </Button>
              <Button size="sm" variant="secondary" onClick={() => void showTheirVersion()}>
                Show their version
              </Button>
            </div>
          )}
          {banner.kind === 'restore' && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={restoreEdits}>
                {theirVersion ? MANAGE_EDIT_COPY.restoreAnyway : MANAGE_EDIT_COPY.restoreEdits}
              </Button>
              <Button size="sm" variant="secondary" onClick={dropKeptEdits}>
                Discard them
              </Button>
            </div>
          )}
          {banner.kind === 'owner' && (
            <p className="text-xs text-text-muted">Your edits are still in the form. Ask an owner of your organization to make this change.</p>
          )}
          {banner.kind !== 'owner' && theirVersion && (
            <div className="space-y-1 text-sm text-text-secondary">
              <p className="font-medium text-text-primary">
                {banner.kind === 'stale' ? MANAGE_EDIT_COPY.theirVersionTitle : MANAGE_EDIT_COPY.restoreConflictTitle}
              </p>
              <ul className="list-disc list-inside">
                {theirVersion.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {festivalId && (
        <FestivalStatusPanel
          // A new save drops the checklist that a refused publish left in the panel.
          key={meta.updatedAt}
          festivalId={festivalId}
          name={savedName}
          meta={meta}
          dirty={saving || changes.total > 0}
          saved={original as EditableFestival | null}
          onPublished={() => void afterStatusChange(festivalId)}
          onImport={() => leave({ tab: 'festivals', festival: festivalId, view: 'import' })}
          onEditMap={() => leave({ tab: 'festivals', festival: festivalId, view: 'map' })}
          organizer={
            organizer && formOrg
              ? { role: formOrg.role, orgName: formOrg.name, orgStatus: formOrg.status, verified: formOrg.verified }
              : undefined
          }
        />
      )}
      {(announcementsOpen || interestOpen) && (
        <nav aria-label="Jump to" className="flex flex-wrap gap-2">
          {[
            ...(announcementsOpen ? [['Announcements', 'festival-announcements']] : []),
            ...(interestOpen ? [['Interest', 'festival-interest']] : []),
          ].map(([label, target]) => (
            <Button
              key={target}
              size="sm"
              variant="secondary"
              onClick={() => {
                const section = document.getElementById(target!);
                section?.scrollIntoView?.({ block: 'start' });
                // Scrolling alone leaves focus above the editor; move it to the panel heading so Tab continues from there.
                const heading = section?.querySelector<HTMLElement>('h3');
                heading?.setAttribute('tabindex', '-1');
                heading?.focus();
              }}
            >
              {label}
            </Button>
          ))}
        </nav>
      )}
      <Suspense fallback={<LoadingState label="Loading festival…" />}>
        <FestivalEditForm
          key={`${festivalId ?? 'new'}-${formMount}`}
          formData={formData}
          setFormData={setFormData}
          editingId={festivalId ?? null}
          notifyPickers={notifyPickers}
          onNotifyPickersChange={setNotifyPickers}
          initialExpandedDays={initialExpandedDays}
          changes={changes}
          issues={issues}
          requiredErrors={showRequired ? festivalRequiredErrors(formData) : undefined}
          saving={saving}
          venueGuessed={!!festivalId && venueGuessedFor === festivalId}
          mode={organizer ? 'organizer' : 'admin'}
          readOnly={!canWrite}
          identityLocked={organizer && !!meta.publishedAt && formOrg?.verified !== true}
          alertsOn={verifiedMember}
          savedDays={original?.days}
          savedLineup={original?.lineup}
          engagement={engagement}
          engagementError={engagementError}
          festivals={festivals}
          interestCounts={interestCounts}
          onSave={handleSave}
          onDiscard={() => {
            // Kept edits still on offer are not in the form, so this discard is not about them.
            if (festivalId && banner?.kind !== 'restore') clearEditBackup(window.localStorage, userId, festivalId);
            setFormData(original ?? {});
            setIssues([]);
            setShowRequired(false);
            setFormMount((n) => n + 1);
          }}
          onCancel={() => leave({ tab: 'festivals', ...(q && { q }) })}
        />
      </Suspense>
      {festivalId && !organizer && <FestivalAnnouncements festivalId={festivalId} festivalName={savedName} />}
      {announcementsOpen && formOrg && (
        <div id="festival-announcements">
          <FestivalAnnouncements festivalId={festivalId!} festivalName={savedName} scope="manage" pushAllowed={formOrg.verified} />
        </div>
      )}
      {interestOpen && (
        <div id="festival-interest">
          <ManageInterest festivalId={festivalId!} days={original?.days} stages={original?.stages} />
        </div>
      )}
      {festivalId && organizer && formOrg && (!announcementsOpen || !interestOpen) && (
        <div className="space-y-1 text-sm text-text-muted">
          {!announcementsOpen && (
            <p>
              {orgRole === 'owner'
                ? 'Announcements unlock once the festival is live and your organization is active.'
                : 'Only an owner of your organization can send announcements.'}
            </p>
          )}
          {!interestOpen && (
            <p>
              {orgRole === 'owner'
                ? 'Interest counts unlock once the festival is live and your organization is verified.'
                : 'Only an owner of your organization can see interest counts.'}
            </p>
          )}
        </div>
      )}
    </div>
  );

  // The new-festival form, or one festival with its Details, Map and Import lineup views.
  if (openView) {
    const missing = orgMissing || notFound;
    // A failed refresh after a map save or an import must not close that view: it can hold newer unsaved work.
    const loadFailed = detail.isError && (editing || !detail.data);
    return (
      <div className="space-y-4">
        {backButton}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="type-heading text-text-primary">{festivalId ? (missing ? 'Festival' : savedName) : 'New festival'}</h2>
          {organizer && festivalId && !loadFailed && (
            <Button size="sm" variant="secondary" onClick={() => leave({ preview: festivalId })}>
              Preview
            </Button>
          )}
        </div>
        {festivalId && !loadFailed && (
          <AdminFestivalSubTabs
            current={openView}
            views={canWrite ? undefined : ['edit']}
            onSelect={(v) => {
              // An import or a map save changes what the checklist reads, so Details loads the festival again.
              if (v === 'edit') void refreshFestival();
              leave({ tab: 'festivals', festival: festivalId, view: v });
            }}
          />
        )}
        <div
          {...(festivalId && !loadFailed ? { role: 'tabpanel', id: FESTIVAL_PANEL_ID, 'aria-labelledby': festivalTabId(openView) } : {})}
        >
          {festivalId && (loadFailed || orgMissing) ? (
            missing ? (
              <EmptyState
                headingLevel={3}
                {...(organizer
                  ? {
                      illustration: 'notFound' as const,
                      title: deletedNotice?.title ?? "You can't open this festival",
                      description: deletedNotice?.message ?? 'You may have been removed from its team.',
                    }
                  : { icon: <SearchX className="w-9 h-9" aria-hidden="true" />, title: "This festival doesn't exist or was deleted." })}
                cta={{ label: organizer ? 'Back to my festivals' : 'Back to festivals', onClick: () => go({ tab: 'festivals' }) }}
              />
            ) : (
              <EmptyState
                illustration="loadError"
                title="Couldn't load this festival"
                description={mapErrorToUserMessage(detail.error, 'Check your connection, then try again.')}
                cta={{ label: RETRY_LABEL, onClick: () => void detail.refetch() }}
              />
            )
          ) : openView === 'map' && festivalId ? (
            <Suspense fallback={<LoadingState label="Loading map…" />}>
              <FestivalMapEditor
                festivalId={festivalId}
                onSaved={() => void refreshFestival()}
                onClose={closeMap}
                onEditFestival={closeMap}
                scope={scope}
              />
            </Suspense>
          ) : openView === 'import' && festivalId ? (
            <Suspense fallback={<LoadingState label="Loading import…" />}>
              <LineupImport
                key={festivalId}
                festivalId={festivalId}
                festivalName={savedName}
                onSaved={() => void refreshFestival()}
                onDone={() => void refreshAdmin()}
                scope={scope}
                canAnnounce={verifiedOwner && formOrg?.status === 'active'}
              />
            </Suspense>
          ) : !seeded || orgUnknown ? (
            <LoadingState
              label={detail.isPaused ? "You're offline. This festival loads once you're back online." : 'Loading festival…'}
            />
          ) : (
            <FestivalModeContext.Provider value={organizer ? 'organizer' : 'admin'}>{renderEditor()}</FestivalModeContext.Provider>
          )}
        </div>
        {guardDialog}
        <ConfirmDialog
          open={pendingRemoval !== null}
          onOpenChange={(o) => !o && setPendingRemoval(null)}
          title="Remove sets with picks?"
          description={pendingRemoval ?? ''}
          confirmLabel="Remove and save"
          destructive
          busy={saving}
          onConfirm={() => save({ confirmRemovals: true })}
        />
        <ConfirmDialog
          open={pendingAlert !== null}
          onOpenChange={(o) => !o && setPendingAlert(null)}
          title="Tell people about this change?"
          description={pendingAlert?.text ?? ''}
          confirmLabel="Save and tell them"
          busy={saving}
          onConfirm={() => {
            setPendingAlert(null);
            void save({ alertConfirmed: true });
          }}
        />
        {reauthDialog}
      </div>
    );
  }

  if (organizer) {
    return (
      <div className="space-y-6">
        <ManageFestivalList
          query={manageQuery}
          organizations={organizations}
          onOpen={(id) => setAdminSearch({ festival: id })}
          onNew={() => setAdminSearch({ view: 'edit' })}
          onDelete={(id) => void handleDelete(id)}
        />
        <ConfirmDialog
          open={!!confirmDelete}
          onOpenChange={(o) => !o && setConfirmDelete(null)}
          title={confirmDelete?.title || ''}
          description={confirmDelete?.description}
          confirmLabel="Delete"
          destructive
          busy={deleteBusy}
          onConfirm={doDelete}
        />
        {reauthDialog}
      </div>
    );
  }

  if (festivalsQuery.isPending) {
    return <LoadingState label="Loading festivals…" />;
  }

  return (
    <div className="space-y-6">
      <div>
        <div className="mb-3 flex gap-2">
          <button type="button" aria-pressed={listView === 'live'} onClick={() => showView('live')} className={toggleClass(listView === 'live')}>
            Live
          </button>
          <button
            type="button"
            aria-pressed={listView === 'archived'}
            onClick={() => showView('archived')}
            className={toggleClass(listView === 'archived')}
          >
            Deleted
          </button>
        </div>
        <div className="mb-4 flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            aria-label="Search festivals by name or location"
            placeholder="Search festivals…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className={`flex-1 ${SEARCH_INPUT_CLASS}`}
          />
          <Button
            size="sm"
            className="whitespace-nowrap"
            icon={<Plus className="w-4 h-4" aria-hidden="true" />}
            onClick={() => setAdminSearch({ tab: 'festivals', view: 'edit' })}
          >
            New festival
          </Button>
        </div>

        {listView === 'archived' &&
          (archivedState === 'loading' ? (
            <LoadingState label="Loading deleted festivals…" />
          ) : archivedState === 'error' ? (
            <EmptyState
              illustration="loadError"
              title="Couldn't load deleted festivals"
              description="Check your connection, then try again."
              cta={{ label: RETRY_LABEL, onClick: () => void loadArchived() }}
            />
          ) : filteredArchived.length === 0 ? (
            <EmptyState
              icon={<SearchX className="w-9 h-9" aria-hidden="true" />}
              title={archived.length === 0 ? 'No deleted festivals.' : 'No deleted festivals match your search.'}
              description="Deleted festivals stay here for 90 days so you can restore them."
            />
          ) : (
            <div className="space-y-3">
              {filteredArchived.map((item) => (
                <ArchivedFestivalRow key={item.id} item={item} onRestore={() => setPendingRestore(item)} />
              ))}
            </div>
          ))}

        {listView === 'live' &&
          (festivalsQuery.isError ? (
            <EmptyState
              illustration="loadError"
              title="Couldn't load festivals"
              description={mapErrorToUserMessage(festivalsQuery.error, 'Check your connection, then try again.')}
              cta={{ label: RETRY_LABEL, onClick: () => void festivalsQuery.refetch() }}
            />
          ) : filteredFestivals.length === 0 ? (
            <EmptyState
              icon={<SearchX className="w-9 h-9" aria-hidden="true" />}
              title="No festivals found"
              description="Try adjusting your search or create a new festival."
            />
          ) : (
            <div className="space-y-3">
              {filteredFestivals.map((festival) => (
                <FestivalListRow
                  key={festival.id}
                  festival={festival}
                  waitingForReview={waitingIds.has(festival.id)}
                  selected={selected.has(festival.id)}
                  onToggleSelected={() => toggleSelected(festival.id)}
                  onOpen={(view) => setAdminSearch({ tab: 'festivals', festival: festival.id, view })}
                  onArtists={() => setArtistsTarget({ id: festival.id, name: festival.name })}
                  onDelete={() => handleDelete(festival.id)}
                />
              ))}
            </div>
          ))}
        {listView === 'live' && (
          <SelectionBar
            count={selected.size}
            actionLabel="Delete"
            onAction={() => setConfirmArchive(true)}
            onClear={() => {
              setSelected(new Set());
              setSelectionNote(undefined);
            }}
            busy={archiveBusy}
            note={selectionNote}
          />
        )}
      </div>

      <ConfirmDialog
        open={!!confirmDelete}
        onOpenChange={(o) => !o && setConfirmDelete(null)}
        title={confirmDelete?.title || ''}
        description={confirmDelete?.description}
        confirmLabel="Delete"
        destructive
        busy={deleteBusy}
        onConfirm={doDelete}
      />
      <ConfirmDialog
        open={pendingRestore !== null}
        onOpenChange={(o) => !o && setPendingRestore(null)}
        title="Are you sure?"
        description={`${pendingRestore?.name ?? ''} comes back as a draft or published, as it was before it was deleted.`}
        confirmLabel="Restore"
        busy={restoreBusy}
        onConfirm={doRestore}
      />
      {guardDialog}
      <ConfirmDialog
        open={confirmArchive}
        onOpenChange={(o) => !o && setConfirmArchive(false)}
        title={bulkConfirmCopy('archive', selected.size).title}
        description={bulkConfirmCopy('archive', selected.size).message}
        confirmLabel={bulkConfirmCopy('archive', selected.size).confirmLabel}
        destructive
        busy={archiveBusy}
        onConfirm={doArchive}
      />
      {reauthDialog}
    </div>
  );
}
