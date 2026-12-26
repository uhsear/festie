import { create, StateCreator } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { api, randomId } from '../services/api';
import { registerCreateReconciler, unsentPaymentWrites, unsentWrites } from '../services/offlineQueue';
import { mapErrorToUserMessage, parseRetryAfterMs } from '../services/errors';
import { getStorage } from '../platform/storage';
import { writeOutcomeOf, type WriteOutcome } from '../utils/writeOutcome';
import { expenseFromCreate, fetchCrewSettlementPlan } from '../services/crewExpenses';
import { fetchCrewPolls } from '../services/crewPolls';
import { fetchMeetingPoints } from '../services/meetingPoints';
import {
  beginInFlight,
  endInFlight,
  inFlightListKey,
  isSaved,
  keepUnsent,
  mergeInFlight,
  placeFirst,
  placeMeetingPoint,
  placePacking,
  removeRow,
  settleRow,
  withoutFlag,
  withoutInFlight,
  type Placer,
} from '../utils/inFlightRows';
import { crewCopy, utcDay } from '../utils/crewCopy';
import { defaultCrewId } from '../utils/crewFestival';
import { queuedMeetingPointEdit } from '../utils/meetingPointQueued';
import { useAuthStore } from './authStore';
import { useFestivalDataStore } from './festivalDataStore';
import { useLiveLocationStore } from './liveLocationStore';
import { useUIStore } from './uiStore';
import {
  Crew,
  CrewMember,
  CrewOverlap,
  CreateCrewRequest,
  UpdateCrewRequest,
  JoinCrewRequest,
  JoinCrewResponse,
  ReformCrewResponse,
  CrewPoll,
  CreateCrewPollRequest,
  PollSetRef,
  ClosePollOptions,
  CrewMeetingPoint,
  CrewMemberDay,
  CreateCrewMeetingPointRequest,
  UpdateCrewMeetingPointRequest,
  CrewPackingItem,
  CreateCrewPackingItemRequest,
  UpdateCrewPackingItemRequest,
  CrewRideOffer,
  CreateCrewRideOfferRequest,
  UpdateCrewRideOfferRequest,
  CrewMemberStatus,
  UpdateCrewMemberStatusRequest,
  CrewExpense,
  CrewExpenseBalance,
  CreateCrewExpenseRequest,
  UpdateCrewExpenseRequest,
  SettleCrewExpenseRequest,
  CrewSettlement,
  CrewActivityEntry,
} from '../types';

/** Reads the activity response: bare array, `{ items, nextCursor }` or `{ activity }`. */
export function parseActivityPage(res: unknown): CrewActivityEntry[] {
  if (Array.isArray(res)) return res as CrewActivityEntry[];
  const page = res as { items?: CrewActivityEntry[]; activity?: CrewActivityEntry[] } | null;
  return page?.items ?? page?.activity ?? [];
}

/** Reads `nextCursor` from an activity response; null when absent. */
function parseActivityCursor(res: unknown): string | null {
  const cursor = (res as { nextCursor?: unknown } | null)?.nextCursor;
  return typeof cursor === 'string' && cursor ? cursor : null;
}

/** Merge activity pages: de-duplicate by id (later wins), newest first by `created_at` then `id`. */
function mergeActivity(...lists: CrewActivityEntry[][]): CrewActivityEntry[] {
  const byId = new Map<string, CrewActivityEntry>();
  for (const list of lists) for (const item of list) byId.set(item.id, item);
  return [...byId.values()].sort(
    (a, b) => String(b.created_at).localeCompare(String(a.created_at)) || String(b.id).localeCompare(String(a.id)),
  );
}

/** Keep the previous array when the merged list holds the same entries, so a poll that finds nothing new does not re-render the feed. */
function keepIfSameActivity(prev: CrewActivityEntry[], next: CrewActivityEntry[]): CrewActivityEntry[] {
  if (prev.length !== next.length) return next;
  for (let i = 0; i < prev.length; i++) {
    if (prev[i] !== next[i] && JSON.stringify(prev[i]) !== JSON.stringify(next[i])) return next;
  }
  return prev;
}

/** Replace the user's votes on a poll with one entry per chosen index. */
export function withMyVotes(p: CrewPoll, userId: string, optionIndexes: number[]): CrewPoll {
  const others = (p.votes ?? []).filter((v) => v.user_id !== userId);
  return { ...p, votes: [...others, ...optionIndexes.map((option) => ({ option, user_id: userId }))] };
}

function markPollClosed(p: CrewPoll): CrewPoll {
  return p.closed ? p : { ...p, closed: true, closed_at: new Date().toISOString() };
}

/** Reads `{ overlap: { [setId]: member[] } }` into the sets picked by 2+ members. */
function overlapFromResponse(res: unknown): Record<string, CrewOverlap> {
  const raw = (res as { overlap?: Record<string, CrewMember[]> } | null)?.overlap ?? {};
  const out: Record<string, CrewOverlap> = {};
  for (const [setId, members] of Object.entries(raw)) {
    if (!Array.isArray(members) || members.length < 2) continue;
    out[setId] = {
      setId,
      memberCount: members.length,
      members: members.map(({ userId, username, name }) => ({ userId, username, name: name ?? undefined })),
    };
  }
  return out;
}

interface CrewState {
  crews: Crew[];
  activeCrew: Crew | null;
  crewMembers: CrewMember[];
  crewOverlap: Record<string, CrewOverlap>;
  // Crew sub-feature data, keyed implicitly by the active crew (the screen
  // reloads these on crew switch). Additive — existing consumers ignore them.
  polls: CrewPoll[];
  meetingPoints: CrewMeetingPoint[];
  packingItems: CrewPackingItem[];
  rideOffers: CrewRideOffer[];
  // M5: last-synced "on my way / ETA to [point]" per crew member. A degraded-
  // sync snapshot list (NOT live GPS) — render each row's `updated_at` with
  // formatStaleness ("as of N ago"), never as real-time.
  crewStatuses: CrewMemberStatus[];
  // T43: each member's per-day answers for the active crew (no row = no answer).
  crewDays: CrewMemberDay[];
  // True once a days read of the open crew landed. My Days sends my full answer set, so an answer
  // given before that would delete the saved days this device does not know about.
  crewDaysLoaded: boolean;
  expenses: CrewExpense[];
  // Settle-up payments of every crew that this device still has to send, or that the server refused.
  // A crew switch and a reload keep them: a dropped row lets the user pay twice. Filter by `crew_id`.
  unsentPayments: CrewExpense[];
  expenseBalances: CrewExpenseBalance[];
  // Netted who-pays-whom plan (greedy min-cash-flow) + payee handles. Loaded
  // alongside balances from the settlement-plan endpoint.
  settlements: CrewSettlement[];
  /** People who left with an open balance, loaded with `settlements`. */
  leftBalances: CrewExpenseBalance[];
  // ISO 4217 label from the settlement plan; the crew owner sets it. Persisted
  // with `settlements` so offline amounts keep the right symbol.
  expenseCurrency: string;
  activity: CrewActivityEntry[];
  // Cursor for the next older activity page; null when there is none. Not persisted.
  activityNextCursor: string | null;
  // `${crewId}:${userId}` -> UTC day (YYYY-MM-DD) of the last settle-up reminder sent or refused as
  // already sent. Not persisted; the server stays the authority. Read it with remindedUserIdsToday.
  remindedOn: Record<string, string>;
  // Per-section load status so a tab can tell "still loading" and "failed" from "empty".
  // Not persisted; reset when a different crew is selected.
  sectionStatus: Record<CrewSectionKey, CrewSectionStatus>;
  // Why the last load of a section of the open crew failed; null once it loads. It also tells that a section
  // which stays `loaded` is old. These failures never reach `error`, where they would hide a failed action.
  sectionErrors: Record<CrewSectionErrorKey, string | null>;
  crewLoading: boolean;
  error: string | null;
  // True when the last write of `error` came from anything but a crew load. The same words cannot tell.
  errorFromAction: boolean;
  // Message of the last failed crew load (loadCrews / selectCrew) only. `error` also carries mutation
  // failures; the load-error card and its retry read this one so they never show or redo a mutation.
  loadError: string | null;
  // ── Offline read-cache bookkeeping (persisted) ──────────────────
  // `_cachedAt` is the epoch-ms when the active crew's data was last loaded;
  // a later UI can render "showing offline data · synced N ago" from it.
  // `_cachedCrewId` records which crew the persisted sub-data (members /
  // meetingPoints / polls / expenses / activity) belongs to, so a cold start
  // never shows one crew's stale meeting points while another crew is open.
  _cachedAt: number | null;
  _cachedCrewId: string | null;
}

interface CrewActions {
  loadCrews: () => Promise<void>;
  selectCrew: (crewId: string) => Promise<void>;
  /** Re-reads the crew list and refreshes the open crew from its row there, which saves GET /crews/:id. */
  refreshCrews: () => Promise<void>;
  createCrew: (request: CreateCrewRequest) => Promise<Crew>;
  // PUT /crews/:crewId — general crew update (name + totem). Camel-in request
  // body; the snake_case totem_name/totem_emoji come back on the returned crew,
  // merged onto activeCrew + the crews list (mirrors updateHomeBase).
  updateCrew: (crewId: string, request: UpdateCrewRequest) => Promise<Crew>;
  // Owner-only lock switch (PUT /crews/:id { inviteLocked }). Not offline-eligible.
  setCrewLocked: (crewId: string, locked: boolean) => Promise<Crew>;
  joinByCode: (request: JoinCrewRequest) => Promise<JoinCrewResponse | null>;
  leaveCrew: (crewId: string) => Promise<void>;
  kickMember: (crewId: string, memberId: string) => Promise<void>;
  transferOwnership: (crewId: string, newOwnerId: string) => Promise<void>;
  // Owner leave: transfer, then leave. 'owner-changed' means the transfer
  // worked but leave failed; the user is now a regular member and can retry.
  handOverAndLeave: (crewId: string, newOwnerId: string) => Promise<'left' | 'owner-changed'>;
  regenerateInvite: (crewId: string) => Promise<string>;
  // Reform the given (source) crew for another festival: server creates a NEW
  // crew in `targetFestivalId`, auto-adds prior members who already have a
  // target-festival profile, and returns the rest as "to invite". Returns the
  // new crew + roster outcome; the caller surfaces its invite link via
  // CrewInviteBar. Online-only (a fresh crew can't be created offline).
  reformCrew: (sourceCrewId: string, targetFestivalId: string) => Promise<ReformCrewResponse>;
  deleteCrew: (crewId: string) => Promise<void>;
  // Drop a crew I can no longer reach (deleted, kicked, revoked) from local state.
  forgetCrew: (crewId: string) => void;
  loadOverlap: (crewId: string, festivalId: string) => Promise<void>;
  forceAddMember: (crewId: string, userId: string) => Promise<void>;
  // Admin add by exact username. Returns the matched username.
  forceAddByUsername: (crewId: string, username: string) => Promise<string>;
  // Polls (routes/crew-polls.ts).
  loadPolls: (crewId: string) => Promise<void>;
  // `setRefs` (optional) carries the schedule-aware composer's option→set
  // linkage (index-aligned with request.options). It is kept in LOCAL state
  // only and never sent to the server — closePoll consumes it to spawn the
  // winning set's meeting point + reminder. Plain polls omit it.
  createPoll: (crewId: string, request: CreateCrewPollRequest, setRefs?: (PollSetRef | null)[]) => Promise<CrewPoll>;
  votePoll: (crewId: string, pollId: string, optionIndexes: number[]) => Promise<void>;
  nudgePoll: (crewId: string, pollId: string) => Promise<number>;
  // `opts` (optional) lets a schedule-aware poll, on close, materialize the
  // winning option's linked set as a meeting point + seeded reminder. Omitted →
  // legacy close (just drop the poll).
  closePoll: (crewId: string, pollId: string, opts?: ClosePollOptions) => Promise<void>;
  // Meeting points (routes/crew-meeting-points.ts).
  loadMeetingPoints: (crewId: string) => Promise<void>;
  createMeetingPoint: (crewId: string, request: CreateCrewMeetingPointRequest) => Promise<CrewMeetingPoint>;
  updateMeetingPoint: (
    crewId: string,
    mpId: string,
    request: UpdateCrewMeetingPointRequest,
  ) => Promise<CrewMeetingPoint>;
  deleteMeetingPoint: (crewId: string, mpId: string) => Promise<WriteOutcome>;
  // T43: crew days and the "I'll be there" tap.
  loadCrewDays: (crewId: string) => Promise<void>;
  setMyDays: (
    crewId: string,
    myUserId: string,
    body: { days: Array<{ dayIndex: number; answer: CrewMemberDay['answer'] }> },
  ) => Promise<WriteOutcome>;
  setMeetingPointComing: (crewId: string, mpId: string, myUserId: string, coming: boolean) => Promise<WriteOutcome>;
  // Packing board (routes/crew-packing.ts). Offline-native like polls.
  loadPacking: (crewId: string) => Promise<void>;
  createPackingItem: (crewId: string, request: CreateCrewPackingItemRequest) => Promise<CrewPackingItem>;
  updatePackingItem: (
    crewId: string,
    itemId: string,
    request: UpdateCrewPackingItemRequest,
  ) => Promise<CrewPackingItem>;
  deletePackingItem: (crewId: string, itemId: string) => Promise<WriteOutcome>;
  // POST /crews/:crewId/packing/batch (template lists). Online prepends the
  // returned items; offline inserts one placeholder per label.
  addPackingItems: (crewId: string, labels: string[]) => Promise<WriteOutcome>;
  // Ride board (routes/crew-rides.ts). Offline-native like packing.
  loadRides: (crewId: string) => Promise<void>;
  createRideOffer: (crewId: string, request: CreateCrewRideOfferRequest) => Promise<CrewRideOffer>;
  updateRideOffer: (crewId: string, offerId: string, request: UpdateCrewRideOfferRequest) => Promise<CrewRideOffer>;
  deleteRideOffer: (crewId: string, offerId: string) => Promise<WriteOutcome>;
  // POST / DELETE /crews/:crewId/rides/:offerId/seat. Optimistic add or remove of
  // myUserId in passenger_ids; an online error rolls back and rethrows.
  takeRideSeat: (crewId: string, offerId: string, myUserId: string) => Promise<WriteOutcome>;
  leaveRideSeat: (crewId: string, offerId: string, myUserId: string) => Promise<WriteOutcome>;
  // Member status (routes/crew-status.ts). Offline-degraded like the crew
  // sub-resources: updateMyStatus queues offline (deterministic clientId
  // collapses toggles) and reconciles on a signal blip. NOT live GPS.
  loadStatuses: (crewId: string) => Promise<void>;
  updateMyStatus: (crewId: string, request: UpdateCrewMemberStatusRequest, myUserId: string) => Promise<WriteOutcome>;
  // Expenses (routes/crew-expenses.ts).
  loadExpenses: (crewId: string) => Promise<void>;
  // Both resolve 'queued' when the write was saved to the offline queue rather
  // than acknowledged by the server, so callers never show "sent" copy for it.
  addExpense: (crewId: string, request: CreateCrewExpenseRequest) => Promise<WriteOutcome>;
  removeExpense: (crewId: string, expenseId: string) => Promise<WriteOutcome>;
  // PUT is a full replacement (any member, not for payments). Offline merges the
  // request onto the local row and queues it.
  updateExpense: (crewId: string, expenseId: string, request: UpdateCrewExpenseRequest) => Promise<WriteOutcome>;
  // Owner-only. Relabels the crew currency without converting amounts.
  setExpenseCurrency: (crewId: string, currency: string) => Promise<WriteOutcome>;
  // The payee says a marked payment arrived (true) or did not (false).
  confirmPayment: (crewId: string, expenseId: string, received: boolean) => Promise<WriteOutcome>;
  // The creditor nudges a debtor; the server allows one per day and answers 409.
  remindPayment: (crewId: string, userId: string) => Promise<WriteOutcome>;
  settleExpense: (crewId: string, request: SettleCrewExpenseRequest) => Promise<WriteOutcome>;
  // Activity feed (routes/crew-activity.ts).
  loadActivity: (crewId: string) => Promise<void>;
  loadOlderActivity: (crewId: string) => Promise<void>;
  // Home base (owner-only PUT /crews/:id/home-base).
  updateHomeBase: (crewId: string, payload: { location: string | null; time: string | null; planB?: string | null }) => Promise<WriteOutcome>;
  // M6 Crew Photo Wall (Phase 1, link-out): set/clear the crew shared-album URL
  // (member-gated PUT /crews/:id/photo-album). Pass null to clear.
  updatePhotoAlbum: (crewId: string, payload: { photoAlbumUrl: string | null }) => Promise<void>;
  // ── Socket-driven setters (additive) ────────────────────────────
  // Applied by the realtime sync hook when crew:* events arrive for the
  // active crew. They mutate the in-memory polls / meetingPoints / activeCrew
  // home base so the open crew screen reflects remote changes live, without an
  // API round-trip. All are guarded by the caller against crew mismatch.
  applyHomeBaseUpdate: (crewId: string, payload: { location: string | null; time: string | null; planB?: string | null }) => void;
  // M6: merge a remote photo-album change onto the active crew + crews list.
  applyPhotoAlbumUpdate: (crewId: string, payload: { photoAlbumUrl: string | null }) => void;
  applyMeetingPointUpsert: (meetingPoint: CrewMeetingPoint) => void;
  applyMeetingPointRemoval: (mpId: string) => void;
  applyCrewDays: (payload: { crewId: string; userId: string; days: CrewMemberDay[] }) => void;
  applyPollVote: (pollId: string, userId: string, optionIndexes: number[]) => void;
  applyPollClosed: (pollId: string) => void;
  // M5: upsert a crew member's last-synced status from a remote
  // crew:status-updated event. Replaces any prior row for that user (one row
  // per member). Honest staleness is rendered from `updated_at` by consumers.
  applyStatusUpdate: (status: CrewMemberStatus) => void;
  setError: (error: string | null) => void;
}

type CrewStore = CrewState & CrewActions;

type CrewSet = Parameters<StateCreator<CrewStore>>[0];

export type CrewSectionKey = 'polls' | 'meetingPoints' | 'packing' | 'rides' | 'expenses';
export type CrewSectionStatus = 'idle' | 'loading' | 'loaded' | 'error';
/** The member statuses have no tab and no load status, only a failure to tell. */
export type CrewSectionErrorKey = CrewSectionKey | 'statuses';

const idleSections = (): Record<CrewSectionKey, CrewSectionStatus> => ({
  polls: 'idle',
  meetingPoints: 'idle',
  packing: 'idle',
  rides: 'idle',
  expenses: 'idle',
});

const noSectionErrors = (): Record<CrewSectionErrorKey, string | null> => ({
  polls: null,
  meetingPoints: null,
  packing: null,
  rides: null,
  expenses: null,
  statuses: null,
});

/**
 * Every field that belongs to one crew, emptied. Add a new per-crew field here, so that a crew
 * switch, a lost crew and sign-out all clear it. The cache stamps (`_cached*`), `remindedOn` and
 * `unsentPayments` stay out: a crew switch must keep them.
 */
export const emptyCrewData = () =>
  ({
    crewMembers: [],
    crewOverlap: {},
    polls: [],
    meetingPoints: [],
    packingItems: [],
    rideOffers: [],
    crewStatuses: [],
    crewDays: [],
    crewDaysLoaded: false,
    expenses: [],
    expenseBalances: [],
    settlements: [],
    leftBalances: [],
    expenseCurrency: 'USD',
    activity: [],
    activityNextCursor: null,
    sectionStatus: idleSections(),
    sectionErrors: noSectionErrors(),
  }) satisfies Partial<CrewState>;

/** Merges a patch onto a crew wherever the store holds it: the open crew and its row in the list. */
function patchCrew(state: CrewState, crewId: string, patch: Partial<Crew>): Pick<CrewState, 'activeCrew' | 'crews'> {
  return {
    activeCrew: state.activeCrew?.id === crewId ? { ...state.activeCrew, ...patch } : state.activeCrew,
    crews: state.crews.map((c) => (c.id === crewId ? { ...c, ...patch } : c)),
  };
}

let _lastSelectCrewId: string | null = null;
/** The crew a select is fetching now; `activeCrew` can be null until it lands. */
let _pendingSelectId: string | null = null;
/** The crew the user chose over the one the app opens by itself, and the festival that was selected then. */
let _pick: { crewId: string; festivalId: string | null } | null = null;

function notePick(crewId: string): void {
  const festivalId = useFestivalDataStore.getState().currentFestivalId;
  _pick = crewId === defaultCrewId(useCrewStore.getState().crews, festivalId) ? null : { crewId, festivalId };
}

/** My Days writes still open and finished, so that a days read can tell that one crossed it. */
const _dayWrites = { open: 0, done: 0 };

/** False when another crew is open or opening: a load or a late answer for this one must not touch that crew's data. */
function isOpenCrew(crewId: string): boolean {
  const open = useCrewStore.getState().activeCrew?.id ?? _lastSelectCrewId;
  return open === null || open === crewId;
}

/** `set` for a load or a write of one crew: skipped once another crew is open. */
function setForCrew(crewId: string, patch: Partial<CrewState> | ((state: CrewState) => Partial<CrewState>)): void {
  if (isOpenCrew(crewId)) useCrewStore.setState(patch);
}

// A refresh never drops a section back to loading or error once it has loaded:
// the data on screen is still the last good copy.
function markSection(set: CrewSet, key: CrewSectionKey, status: CrewSectionStatus): void {
  set((state) => {
    const current = state.sectionStatus[key];
    if (current === 'loaded' && status !== 'loaded') return state;
    return { sectionStatus: { ...state.sectionStatus, [key]: status } };
  });
}

/** Keeps why a section load failed (null: it loaded). A new load leaves it alone, so the message does not flicker. */
function noteSectionError(set: CrewSet, key: CrewSectionErrorKey, message: string | null): void {
  set((state) => (state.sectionErrors[key] === message ? state : { sectionErrors: { ...state.sectionErrors, [key]: message } }));
}

/** The store's `set`, which also notes who wrote `error`: only a crew load writes `loadError` in the same step. */
const noteErrorSource = (set: CrewSet): CrewSet =>
  ((patch: Parameters<CrewSet>[0]) =>
    set(typeof patch === 'object' && 'error' in patch ? { ...patch, errorFromAction: !('loadError' in patch) } : patch)) as CrewSet;

// GET /crews/:crewId/expenses/settlement-plan -> { balances, settlements }.
// The settlement-plan endpoint returns BOTH the raw balances and the netted
// who-pays-whom plan (with payee handles), so one call populates both. Shared
// by the expense mutations so each refetches an authoritative plan after
// writing.
async function loadBalances(crewId: string): Promise<void> {
  const { balances, settlements, currency, left } = await fetchCrewSettlementPlan(crewId);
  setForCrew(crewId, {expenseBalances: balances, settlements, leftBalances: left ?? [], expenseCurrency: currency ?? 'USD' });
}

// ── Persisted read-cache size bounds ──────────────────────────────────────
// Cap the persisted blob so a busy crew can't bloat AsyncStorage/localStorage.
// Lists are stored newest-first by their loaders (server order / prepend), so
// slicing the head keeps the most-recent items.
const MAX_CACHED_ACTIVITY = 50;
const MAX_CACHED_POLLS = 100;
const MAX_CACHED_PACKING = 200;
const MAX_CACHED_RIDES = 200;
const MAX_CACHED_STATUSES = 100;
const MAX_CACHED_EXPENSES = 100;
const MAX_CACHED_CREW_DAYS = 600;

// ── Offline optimistic-create helpers (Phase 2) ────────────────────────────
// Drop any lingering client-only optimistic placeholders from a list. Called
// whenever an authoritative server list replaces local state (load*/selectCrew)
// so a refetch can never leave a temp entity duplicated alongside the real one
// — the reload-dedup safety net behind the queue reconciler.
function dropOptimistic<T extends { _optimistic?: boolean }>(list: T[]): T[] {
  return list.filter((item) => item._optimistic !== true);
}

/** What a read puts on screen: the server's rows, plus the creates it does not have (see keepUnsent). */
function serverList<T extends { id: string; _optimistic?: boolean }>(fresh: T[], shown: readonly T[], place?: Placer<T>): T[] {
  return keepUnsent(dropOptimistic(fresh), shown, unsentWrites(), useAuthStore.getState().user?.id, place);
}

/**
 * Drops the reloaded crew's payments that nothing holds any more. While the queue has entries they stay:
 * the reconnect reload can land before the drain sends the payment. One whose answer was lost goes once it is in `read`.
 */
function keepUnsentPayments(list: CrewExpense[], crewId: string, read: CrewExpense[]): CrewExpense[] {
  const { pendingSync, failedSync } = useUIStore.getState();
  const me = useAuthStore.getState().user?.id;
  return list.filter(
    (p) =>
      p.crew_id !== crewId ||
      ((pendingSync > 0 || failedSync.some((f) => f.clientId === p.id)) && !isSaved(p, read, unsentPaymentWrites(), me)),
  );
}

/**
 * After sign-in nothing else picks the festival the crew is at, so Map would stay on
 * "No festival selected". Fills an empty selection only: a chosen festival, a deep link
 * or a push landing has already set currentFestivalId, and selectFestival sets it
 * synchronously, so a repeat call is a no-op.
 */
function selectCrewFestivalIfNone(crews: Crew[], activeCrew: Crew | null): void {
  if (!useAuthStore.getState().user) return;
  // Mobile restores the saved festival asynchronously; a live selection would beat it in the persist merge.
  if (!useFestivalDataStore.persist.hasHydrated()) {
    const unsub = useFestivalDataStore.persist.onFinishHydration(() => {
      unsub();
      selectCrewFestivalIfNone(crews, activeCrew);
    });
    return;
  }
  const data = useFestivalDataStore.getState();
  if (data.currentFestivalId) return;
  const festivalId = (activeCrew ?? crews.find((c) => !c._optimistic))?.festivalId;
  if (!festivalId) return;
  data.selectFestival(festivalId).catch((err) => console.warn('crew festival select failed', err));
}

const crewStore: StateCreator<CrewStore> = (set, get) => ({
  ...emptyCrewData(),
  crews: [],
  activeCrew: null,
  unsentPayments: [],
  remindedOn: {},
  crewLoading: false,
  error: null,
  errorFromAction: false,
  loadError: null,
  _cachedAt: null,
  _cachedCrewId: null,

  loadCrews: async () => {
    set({ crewLoading: true, error: null, loadError: null });
    try {
      const crews = await api.get<Crew[]>('/crews');
      // A select in flight still owns crewLoading: clearing it would let an auto-select replace that crew.
      set({ crews, crewLoading: _pendingSelectId !== null });
      selectCrewFestivalIfNone(crews, get().activeCrew);
      followFestivalCrew();
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to load crews');
      set({ error: message, loadError: message, crewLoading: _pendingSelectId !== null });
      throw err;
    }
  },

  selectCrew: async (crewId: string) => {
    const previousId = _lastSelectCrewId;
    _lastSelectCrewId = crewId;
    _pendingSelectId = crewId;
    // A refetch of the open crew is not a pick: the crew may only be restored from storage.
    if (get().activeCrew?.id !== crewId) notePick(crewId);
    set((state) => {
      const sameActiveCrew = state.activeCrew?.id === crewId;
      // `_cachedCrewId` names the last crew that finished opening. A crew picked since then may
      // have put rows in the lists, so the cache counts only when no other crew was picked.
      const sameCrew =
        sameActiveCrew || (state._cachedCrewId === crewId && (previousId === null || previousId === crewId));
      return {
        crewLoading: true,
        error: null,
        loadError: null,
        // Same-crew foreground revalidation must not blank every crew-backed
        // screen while the request is in flight (or forever when offline / 429).
        // A different target still clears immediately to prevent cross-crew data.
        activeCrew: sameActiveCrew ? state.activeCrew : null,
        // The overlap stays: useCrewOverlapStatus remembers which crew it loaded, so a blank
        // one would show as "ready" and empty after an A to B to A switch.
        ...(sameCrew ? {} : { ...emptyCrewData(), crewOverlap: state.crewOverlap }),
      };
    });
    try {
      const crew = await api.get<Crew & { members: CrewMember[] }>(`/crews/${crewId}`);
      // The newer select owns crewLoading: clearing it here would let useActiveCrew's auto-select replace that pick.
      if (_lastSelectCrewId !== crewId) return;
      set({
        activeCrew: crew,
        crewMembers: crew.members ?? [],
        crewLoading: false,
        _cachedAt: Date.now(),
        _cachedCrewId: crewId,
      });
      selectCrewFestivalIfNone(get().crews, crew);
      // Fire and forget: a failed days read must not fail the crew load.
      void Promise.resolve(get().loadCrewDays(crewId)).catch(() => {});
    } catch (err) {
      const replaced = _lastSelectCrewId !== crewId;
      // 404/403: the crew was deleted or I lost access while this device missed
      // the socket event. Forget the saved copy instead of retrying it forever.
      const status = (err as { status?: number } | null)?.status;
      if (status === 404 || status === 403) {
        get().forgetCrew(crewId);
        if (!replaced) set({ crewLoading: false });
        return;
      }
      if (replaced) return;
      const message = mapErrorToUserMessage(err, 'Failed to load crew');
      set({ error: message, loadError: message, crewLoading: false });
      throw err;
    } finally {
      if (_pendingSelectId === crewId) _pendingSelectId = null;
    }
  },

  refreshCrews: async () => {
    const crewId = get().activeCrew?.id;
    let crew: Crew | undefined;
    try {
      await get().loadCrews();
      crew = get().crews.find((c) => c.id === crewId);
    } catch (err) {
      if (!crewId) throw err;
      console.warn('crew list refresh failed; reading the open crew alone', err);
    }
    // The user switched crews while the list was out, or a select in flight brings its own answer.
    if (!crewId || get().activeCrew?.id !== crewId || _pendingSelectId !== null) return;
    // Not in the list: selectCrew asks for it by id, and forgets it on a 404 or 403.
    if (!crew) return get().selectCrew(crewId);
    set({ activeCrew: crew, crewMembers: crew.members ?? [], _cachedAt: Date.now(), _cachedCrewId: crewId });
    // Fire and forget: a failed days read must not fail the refresh.
    void Promise.resolve(get().loadCrewDays(crewId)).catch(() => {});
  },

  forgetCrew: (crewId: string) => {
    if (!crewId) return;
    set((state) => {
      const base = { crews: state.crews.filter((c) => c.id !== crewId) };
      if (state.activeCrew?.id !== crewId && state._cachedCrewId !== crewId) return base;
      // _cachedAt / _cachedCrewId are persisted: clearing them stops a cold start
      // rehydrating the lost crew's meeting points, polls and expenses.
      return {
        ...base,
        ...emptyCrewData(),
        activeCrew: null,
        error: null,
        _cachedAt: null,
        _cachedCrewId: null,
      };
    });
    if (useLiveLocationStore.getState().crewId === crewId) {
      useLiveLocationStore.getState().setActiveCrew(null);
    }
  },

  createCrew: async (request: CreateCrewRequest) => {
    set({ crewLoading: true, error: null });
    try {
      const crew = await api.post<Crew>('/crews', request);
      _lastSelectCrewId = crew.id;
      _pendingSelectId = null;
      notePick(crew.id);
      set((state) => ({
        ...emptyCrewData(),
        crewOverlap: state.crewOverlap,
        crews: [...state.crews, crew],
        activeCrew: crew,
        crewMembers: crew.members ?? [],
        crewLoading: false,
        // No fetch time: useActiveCrew then refetches the new crew, which loads its days and full roster.
        _cachedAt: null,
        _cachedCrewId: crew.id,
      }));
      return crew;
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to create crew');
      set({ error: message, crewLoading: false });
      throw err;
    }
  },

  // PUT /crews/:crewId -> the updated crew (bare or { crew } envelope). General
  // crew update: name + totem (totemName/totemEmoji camelCase in; snake_case
  // totem_name/totem_emoji back). Merge the returned crew onto activeCrew + the
  // crews list so the rename/totem shows immediately (mirrors updateHomeBase).
  updateCrew: async (crewId: string, request: UpdateCrewRequest) => {
    set({ error: null });
    try {
      const res = await api.put<Crew | { crew: Crew }>(`/crews/${crewId}`, request);
      const crew = (res && typeof res === 'object' && 'crew' in res ? res.crew : res) as Crew;
      set((state) => patchCrew(state, crewId, crew));
      return crew;
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to update crew');
      set({ error: message });
      throw err;
    }
  },

  setCrewLocked: (crewId: string, locked: boolean) => get().updateCrew(crewId, { inviteLocked: locked }),

  // POST /crews/join -> the joined crew. Offline: queue the join and insert an
  // optimistic placeholder crew so the user sees "joined" immediately; the
  // reconciler (registered below) swaps it for the real crew once the queued
  // POST replays. The clientId is DETERMINISTIC on the invite code
  // (`join-<inviteCode>`) so repeated offline taps of the same invite collapse
  // into a single replayed join (replay-safe; the server treats re-joining an
  // already-joined crew as a no-op/idempotent rather than a duplicate).
  joinByCode: async (request: JoinCrewRequest) => {
    set({ crewLoading: true, error: null });
    try {
      let optimisticCrew: Crew | null = null;
      const res = await api.post<Crew | (JoinCrewRequest & { id: string; _optimistic: true })>('/crews/join', request, {
        // Deterministic clientId collapses repeated offline join taps of the
        // same invite into one pending write keyed on the invite code.
        clientId: `POST:/crews/join:join-${request.inviteCode}`,
        offlineLabel: 'Join crew',
        onOptimisticCreate: (result) => {
          const r = result as { id: string };
          optimisticCrew = {
            id: r.id,
            name: 'Joining crew…',
            owner: '',
            members: [],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            _optimistic: true,
          };
          set((state) => ({ crews: [...state.crews, optimisticCrew as Crew], crewLoading: false }));
        },
      });
      // Offline: the placeholder is already inserted; the crew is not known yet.
      if (optimisticCrew) return null;
      const crew = res as JoinCrewResponse;
      set((state) => ({
        crews: state.crews.some((c) => c.id === crew.id) ? state.crews : [...state.crews, crew],
        crewLoading: false,
      }));
      return crew;
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to join crew');
      set({ error: message, crewLoading: false });
      throw err;
    }
  },

  leaveCrew: async (crewId: string) => {
    set({ error: null });
    try {
      await api.delete(`/crews/${crewId}/leave`);
      get().forgetCrew(crewId);
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to leave crew');
      set({ error: message });
      throw err;
    }
  },

  handOverAndLeave: async (crewId: string, newOwnerId: string) => {
    await get().transferOwnership(crewId, newOwnerId);
    try {
      await get().leaveCrew(crewId);
      return 'left';
    } catch {
      return 'owner-changed';
    }
  },

  kickMember: async (crewId: string, memberId: string) => {
    set({ error: null });
    try {
      await api.delete(`/crews/${crewId}/members/${memberId}`);
      set((state) => ({
        crewMembers: state.crewMembers.filter((m) => m.userId !== memberId),
      }));
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to kick member');
      set({ error: message });
      throw err;
    }
  },

  transferOwnership: async (crewId: string, newOwnerId: string) => {
    set({ error: null });
    try {
      await api.put(`/crews/${crewId}/transfer`, { userId: newOwnerId });
      set((state) => ({
        crewMembers: state.crewMembers.map((m) =>
          m.userId === newOwnerId ? { ...m, role: 'owner' } : { ...m, role: 'member' },
        ),
        activeCrew:
          state.activeCrew?.id === crewId
            ? {
                ...state.activeCrew,
                owner: newOwnerId,
                members: state.activeCrew.members.map((m) =>
                  m.userId === newOwnerId ? { ...m, role: 'owner' } : { ...m, role: 'member' },
                ),
              }
            : state.activeCrew,
        crews: state.crews.map((c) => (c.id === crewId ? { ...c, owner: newOwnerId } : c)),
      }));
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to transfer ownership');
      set({ error: message });
      throw err;
    }
  },

  regenerateInvite: async (crewId: string) => {
    set({ error: null });
    try {
      const { inviteCode, inviteExpiresAt } = await api.post<{ inviteCode: string; inviteExpiresAt?: string | null }>(
        `/crews/${crewId}/invite`,
        {},
      );
      set((state) => patchCrew(state, crewId, { inviteCode, inviteExpiresAt }));
      return inviteCode;
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to regenerate invite');
      set({ error: message });
      throw err;
    }
  },

  // POST /crews/:sourceCrewId/reform { targetFestivalId } -> the new crew +
  // { reform: { autoAdded, invited } }. Insert the new crew into the list and
  // select it so the screen shows its invite link immediately. Idempotent on
  // the server: re-running returns the same reformed crew rather than a dupe.
  reformCrew: async (sourceCrewId: string, targetFestivalId: string) => {
    set({ crewLoading: true, error: null });
    try {
      const crew = await api.post<ReformCrewResponse>(`/crews/${sourceCrewId}/reform`, { targetFestivalId });
      _lastSelectCrewId = crew.id;
      _pendingSelectId = null;
      notePick(crew.id);
      set((state) => ({
        // The server can return the crew that is already open; its data stays.
        ...(state.activeCrew?.id === crew.id ? {} : { ...emptyCrewData(), crewOverlap: state.crewOverlap }),
        // Replace if the reformed crew is already in the list (idempotent
        // re-run), otherwise append. Then make it the active crew.
        crews: state.crews.some((c) => c.id === crew.id)
          ? state.crews.map((c) => (c.id === crew.id ? crew : c))
          : [...state.crews, crew],
        activeCrew: crew,
        crewMembers: crew.members ?? [],
        crewLoading: false,
        _cachedAt: Date.now(),
        _cachedCrewId: crew.id,
      }));
      return crew;
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to reform crew');
      set({ error: message, crewLoading: false });
      throw err;
    }
  },

  deleteCrew: async (crewId: string) => {
    set({ error: null });
    try {
      await api.delete(`/crews/${crewId}`);
      get().forgetCrew(crewId);
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to delete crew');
      set({ error: message });
      throw err;
    }
  },

  loadOverlap: async (crewId: string, festivalId: string) => {
    set({ error: null });
    try {
      const res = await api.get<unknown>(`/crews/${crewId}/overlap?festivalId=${festivalId}`);
      set({ crewOverlap: overlapFromResponse(res) });
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to load overlap');
      set({ error: message });
      throw err;
    }
  },

  // POST /crews/:crewId/members — admin-only (server gates on global 'admin' role).
  // Surfaces member conflict + "not found" errors unchanged so the caller can
  // distinguish "already a member" from a real failure.
  forceAddMember: async (crewId: string, userId: string) => {
    set({ error: null });
    try {
      const updated = await api.post<Crew>(`/crews/${crewId}/members`, { userId });
      set((state) => ({
        activeCrew: state.activeCrew?.id === crewId ? updated : state.activeCrew,
        crews: state.crews.map((c) => (c.id === crewId ? updated : c)),
        crewMembers: (state.activeCrew?.id === crewId && updated.members) || state.crewMembers,
      }));
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to add member');
      set({ error: message });
      throw err;
    }
  },

  forceAddByUsername: async (crewId: string, username: string) => {
    const q = username.trim().replace(/^@/, '');
    const matches = await api.get<Array<{ id: string; username: string }>>(
      `/crews/search-users?q=${encodeURIComponent(q)}`,
    );
    const match = (matches ?? []).find((u) => u.username.toLowerCase() === q.toLowerCase());
    if (!match) {
      const message = crewCopy.noUserCalled(q);
      set({ error: message });
      throw new Error(message);
    }
    await get().forceAddMember(crewId, match.id);
    return match.username;
  },

  // ── Polls ──────────────────────────────────────────────────────
  // GET /crews/:crewId/polls -> { polls } (api unwraps the data envelope).
  loadPolls: async (crewId: string) => {
    if (isOpenCrew(crewId)) markSection(set, 'polls', 'loading');
    try {
      const polls = await fetchCrewPolls(crewId);
      if (!isOpenCrew(crewId)) return;
      // Authoritative server list — drop any lingering optimistic placeholders
      // so a refetch can't duplicate an offline-created poll (reload-dedup).
      set((state) => ({ polls: mergeInFlight(inFlightListKey('polls', crewId), serverList(polls, state.polls), placeFirst) }));
      markSection(set, 'polls', 'loaded');
      noteSectionError(set, 'polls', null);
    } catch (err) {
      if (!isOpenCrew(crewId)) return;
      markSection(set, 'polls', 'error');
      noteSectionError(set, 'polls', mapErrorToUserMessage(err, 'Failed to load polls'));
      throw err;
    }
  },

  // POST /crews/:crewId/polls -> { poll }. When offline the post is queued and
  // returns a synthetic optimistic poll (id = clientId, _optimistic: true);
  // onOptimisticCreate turns the in-flight placeholder into it, so it renders
  // immediately. The reconciler (registered below) swaps it for the real poll
  // once the queued POST replays.
  createPoll: async (crewId: string, request: CreateCrewPollRequest, setRefs?: (PollSetRef | null)[]) => {
    set({ error: null });
    // Only send the linkage when it links at least one option to a set.
    const localSetRefs = setRefs && setRefs.some((r) => r != null) ? setRefs : undefined;
    // The poll shows before the POST answers (see inFlightRows); the answer takes its place.
    const listKey = inFlightListKey('polls', crewId);
    const placeholder = beginInFlight<CrewPoll>(listKey, (id) => ({
      id,
      crew_id: crewId,
      created_by: useAuthStore.getState().user?.id ?? '',
      question: request.question,
      options: request.options,
      votes: [],
      closes_at: request.closesAt ?? null,
      closed: false,
      multi_answer: request.multiAnswer ?? false,
      created_at: new Date().toISOString(),
      ...(localSetRefs ? { set_refs: localSetRefs } : {}),
    }));
    set((state) => ({ polls: placeFirst(state.polls, placeholder) }));
    try {
      let optimisticPoll: CrewPoll | null = null;
      // The offline synthetic result is the BODY shape ({ ...request, id, _optimistic }),
      // NOT the server's { poll } envelope — so build + return the placeholder here
      // and skip the envelope unwrap below for that case.
      const res = await api.post<{ poll: CrewPoll } | (CreateCrewPollRequest & { id: string; _optimistic: true })>(
        `/crews/${crewId}/polls`,
        localSetRefs ? { ...request, setRefs: localSetRefs } : request,
        {
          onOptimisticCreate: (result) => {
            const r = result as { id: string };
            // No creator: mobile offers "End poll" to the creator, and a queued poll cannot be ended yet.
            optimisticPoll = { ...withoutFlag(placeholder), id: r.id, created_by: '', _optimistic: true };
            setForCrew(crewId, (state) => ({
              polls: settleRow(state.polls, placeholder.id, optimisticPoll as CrewPoll, placeFirst),
            }));
          },
        },
      );
      // Offline: the placeholder became the queued row; return it (don't re-insert).
      if (optimisticPoll) return optimisticPoll;
      const { poll } = res as { poll: CrewPoll };
      const normalized: CrewPoll = { ...poll, votes: poll.votes ?? [] };
      setForCrew(crewId, (state) => ({ polls: settleRow(state.polls, placeholder.id, normalized, placeFirst) }));
      return normalized;
    } catch (err) {
      set((state) => ({ polls: removeRow(state.polls, placeholder.id) }));
      const message = mapErrorToUserMessage(err, 'Failed to create poll');
      set({ error: message });
      throw err;
    } finally {
      endInFlight(listKey, placeholder.id);
    }
  },

  // POST /crews/:crewId/polls/:pollId/vote -> { voted: true }. Refetch so the
  // server-resolved vote counts (one-vote-per-user semantics) are authoritative.
  //
  // Optimistic: write the user's vote into the local poll BEFORE the POST so the
  // option fills instantly (mirrors savePick) — critical on festival-grade signal
  // where the refetch may never complete. Snapshot + roll back on error; the
  // best-effort refetch then reconciles to the server-authoritative counts.
  votePoll: async (crewId: string, pollId: string, optionIndexes: number[]) => {
    set({ error: null });

    const userId = useAuthStore.getState().user?.id ?? null;
    // Capture ONLY my prior votes on this poll (the delta this action touches),
    // not a whole-array snapshot — so a failure rolls my votes back against the
    // LATEST state and never clobbers a concurrent socket-applied vote (another
    // member voting on the same poll via applyPollVote) that landed during the
    // round-trip.
    const prevVotes = userId
      ? (useCrewStore.getState().polls.find((p) => p.id === pollId)?.votes ?? []).filter((v) => v.user_id === userId)
      : [];

    if (userId) {
      set((state) => ({
        polls: state.polls.map((p) => (p.id === pollId ? withMyVotes(p, userId, optionIndexes) : p)),
      }));
    }

    try {
      await api.post(`/crews/${crewId}/polls/${pollId}/vote`, { optionIndexes });
      try {
        await useCrewStore.getState().loadPolls(crewId);
      } catch {
        /* refetch is best-effort; the write succeeded */
      }
    } catch (err) {
      // Roll back ONLY my votes against the LATEST polls: drop my optimistic
      // votes and restore my prior ones, leaving other members' votes and any
      // other poll that changed mid-flight intact. A poll concurrently removed
      // is simply absent here and not resurrected.
      if (userId) {
        set((state) => ({
          polls: state.polls.map((p) => {
            if (p.id !== pollId) return p;
            const others = (p.votes ?? []).filter((v) => v.user_id !== userId);
            return { ...p, votes: [...others, ...prevVotes] };
          }),
        }));
      }
      const message = mapErrorToUserMessage(err, 'Failed to vote');
      set({ error: message });
      throw err;
    }
  },

  // POST /crews/:crewId/polls/:pollId/nudge -> { nudged }. One reminder per poll.
  nudgePoll: async (crewId: string, pollId: string) => {
    set({ error: null });
    try {
      // Online-only: a queued nudge would report "sent to 0" now and fire later, maybe after the poll ends.
      const res = await api.post<{ nudged: number }>(
        `/crews/${crewId}/polls/${pollId}/nudge`,
        {},
        { _bypassOfflineQueue: true },
      );
      const nudgedAt = new Date().toISOString();
      set((state) => ({ polls: state.polls.map((p) => (p.id === pollId ? { ...p, nudged_at: nudgedAt } : p)) }));
      return res?.nudged ?? 0;
    } catch (err) {
      const message = mapErrorToUserMessage(err, "Couldn't send the reminder. Try again.");
      set({ error: message });
      throw err;
    }
  },

  // DELETE /crews/:crewId/polls/:pollId (end). Mark it closed in local state so
  // it moves to the Decided group.
  //
  // The server tallies the votes and, for a schedule-aware poll, creates the
  // winning set's meeting point and broadcasts it. We upsert the returned point
  // (the socket event carries the same row, so this is idempotent). When the
  // server reports a winning set and `opts.seedReminder` + `opts.festivalId` are
  // set, a reminder is seeded for the closer only — best-effort, so a reminder
  // failure never undoes a successful close. An offline-queued close returns no
  // winningSetId, so no reminder is seeded; the server still creates the point
  // on replay.
  closePoll: async (crewId: string, pollId: string, opts?: ClosePollOptions) => {
    set({ error: null });
    let res: { meetingPoint?: CrewMeetingPoint | null; winningSetId?: string | null } | undefined;
    try {
      res = await api.delete<{ closed: unknown; meetingPoint: CrewMeetingPoint | null; winningSetId: string | null }>(
        `/crews/${crewId}/polls/${pollId}`,
      );
      set((state) => ({ polls: state.polls.map((p) => (p.id === pollId ? markPollClosed(p) : p)) }));
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to close poll');
      set({ error: message });
      throw err;
    }
    if (res?.meetingPoint && isOpenCrew(crewId)) useCrewStore.getState().applyMeetingPointUpsert(res.meetingPoint);
    if (res?.winningSetId && opts?.seedReminder && opts.festivalId) {
      try {
        await opts.seedReminder(res.winningSetId, opts.festivalId);
      } catch {
        // Reminder seeding is best-effort; saveReminder surfaces its own error.
      }
    }
  },

  // ── Meeting points ─────────────────────────────────────────────
  // GET /crews/:crewId/meeting-points -> { meetingPoints }.
  loadMeetingPoints: async (crewId: string) => {
    if (isOpenCrew(crewId)) markSection(set, 'meetingPoints', 'loading');
    try {
      const meetingPoints = await fetchMeetingPoints(crewId);
      if (!isOpenCrew(crewId)) return;
      // Reload-dedup: discard lingering optimistic placeholders.
      // Rows and status land in one update: that is how web's manageSavedCrewData tells a load from an edit.
      set((state) => ({
        meetingPoints: mergeInFlight(
          inFlightListKey('meeting-points', crewId),
          serverList(meetingPoints, state.meetingPoints, placeMeetingPoint),
          placeMeetingPoint,
        ),
        sectionStatus: { ...state.sectionStatus, meetingPoints: 'loaded' },
      }));
      noteSectionError(set, 'meetingPoints', null);
    } catch (err) {
      if (!isOpenCrew(crewId)) return;
      markSection(set, 'meetingPoints', 'error');
      noteSectionError(set, 'meetingPoints', mapErrorToUserMessage(err, 'Failed to load meeting points'));
      throw err;
    }
  },

  // POST /crews/:crewId/meeting-points -> { meetingPoint } (201). Offline: queue
  // + insert an optimistic placeholder so it renders immediately; the reconciler
  // swaps it for the real meeting point once the queued POST replays.
  createMeetingPoint: async (crewId: string, request: CreateCrewMeetingPointRequest) => {
    set({ error: null });
    // The point shows, at the server's sort position, before the POST answers (see inFlightRows).
    const listKey = inFlightListKey('meeting-points', crewId);
    const placeholder = beginInFlight<CrewMeetingPoint>(listKey, (id) => ({
      id,
      crew_id: crewId,
      created_by: useAuthStore.getState().user?.id ?? '',
      label: request.label,
      location: request.location,
      type: request.type ?? 'during',
      meet_at: request.meetAt ?? null,
      stage_reference: request.stageReference ?? null,
      latitude: request.latitude ?? null,
      longitude: request.longitude ?? null,
      recurs_daily: request.recursDaily ?? false,
      active: true,
      created_at: new Date().toISOString(),
    }));
    set((state) => ({ meetingPoints: placeMeetingPoint(state.meetingPoints, placeholder) }));
    try {
      let optimisticMp: CrewMeetingPoint | null = null;
      const res = await api.post<
        { meetingPoint: CrewMeetingPoint } | (CreateCrewMeetingPointRequest & { id: string; _optimistic: true })
      >(`/crews/${crewId}/meeting-points`, request, {
        onOptimisticCreate: (result) => {
          const r = result as { id: string };
          optimisticMp = { ...withoutFlag(placeholder), id: r.id, created_by: '', _optimistic: true };
          setForCrew(crewId, (state) => ({
            meetingPoints: settleRow(state.meetingPoints, placeholder.id, optimisticMp as CrewMeetingPoint, placeMeetingPoint),
          }));
        },
      });
      // Offline: the placeholder became the queued row; return it (don't re-insert).
      if (optimisticMp) return optimisticMp;
      const { meetingPoint } = res as { meetingPoint: CrewMeetingPoint };
      setForCrew(crewId, (state) => ({
        meetingPoints: settleRow(state.meetingPoints, placeholder.id, meetingPoint, placeMeetingPoint),
      }));
      return meetingPoint;
    } catch (err) {
      set((state) => ({ meetingPoints: removeRow(state.meetingPoints, placeholder.id) }));
      const message = mapErrorToUserMessage(err, 'Failed to add meeting point');
      set({ error: message });
      throw err;
    } finally {
      endInFlight(listKey, placeholder.id);
    }
  },

  // PUT /crews/:crewId/meeting-points/:mpId -> { meetingPoint }.
  // Offline, api.put queues the write and returns the SYNTHETIC optimistic shape
  // `{ ...request, _optimistic: true }` — NOT the server's { meetingPoint }
  // envelope. Destructuring `{ meetingPoint }` from that wrote `undefined` into
  // the list (latent bug). Detect the optimistic result and instead MERGE the
  // request body onto the existing meeting point (camelCase request → snake_case
  // stored fields), mirroring savePick / createMeetingPoint's optimistic pattern,
  // so the edit shows immediately and reconciles cleanly when the PUT replays.
  updateMeetingPoint: async (crewId: string, mpId: string, request: UpdateCrewMeetingPointRequest) => {
    set({ error: null });
    try {
      const res = await api.put<
        { meetingPoint: CrewMeetingPoint } | (UpdateCrewMeetingPointRequest & { _optimistic: true })
      >(`/crews/${crewId}/meeting-points/${mpId}`, request, {
        // The body is a partial patch: under a shared per-point id a second offline edit would replace the first.
        clientId: `PUT:/crews/${crewId}/meeting-points/${mpId}:${randomId()}`,
      });

      // Offline: synthetic optimistic result — merge the request fields onto the
      // current entity (only the keys actually present in the request).
      //
      // PARTIAL-MERGE CONTRACT: the merge is intentionally explicit (per-key)
      // rather than `{ ...m, ...request }` — that would (a) write camelCase
      // request keys (meetAt/stageReference) alongside the snake_case stored
      // ones, and (b) blow away fields the request didn't touch. Of the
      // SERVER-computed fields only `expires_at` follows the edit, because the
      // lists hide an expired point; the others (e.g. `updated_at`) keep their OLD
      // values until the next loadMeetingPoints brings the server row. Only the
      // RETURNED copy is `_optimistic`, so the caller can say "queued": the stored
      // row stays unflagged, because mobile hides Edit and Remove on a pending row.
      if (res && (res as { _optimistic?: boolean })._optimistic) {
        let merged: CrewMeetingPoint | null = null;
        set((state) => ({
          meetingPoints: state.meetingPoints.map((m) => {
            if (m.id !== mpId) return m;
            merged = queuedMeetingPointEdit(m, request);
            return merged;
          }),
        }));
        // Return the merged entity (or a best-effort synthetic if it wasn't in
        // the list) so callers always get a CrewMeetingPoint, never undefined.
        return {
          ...(merged ?? {
            id: mpId,
            crew_id: crewId,
            created_by: '',
            label: request.label ?? '',
            location: request.location ?? '',
            type: request.type ?? 'during',
            meet_at: request.meetAt ?? null,
            stage_reference: request.stageReference ?? null,
            latitude: request.latitude ?? null,
            longitude: request.longitude ?? null,
            recurs_daily: request.recursDaily ?? false,
            active: true,
            created_at: new Date().toISOString(),
          }),
          _optimistic: true,
        };
      }

      // Online: authoritative { meetingPoint } envelope.
      const { meetingPoint } = res as { meetingPoint: CrewMeetingPoint };
      set((state) => ({
        meetingPoints: state.meetingPoints.map((m) => (m.id === mpId ? meetingPoint : m)),
      }));
      return meetingPoint;
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to update meeting point');
      set({ error: message });
      throw err;
    }
  },

  // DELETE /crews/:crewId/meeting-points/:mpId.
  // Offline, api.delete queues the write and resolves with a synthetic success
  // ({ ok: true, _optimistic: true }) rather than throwing, so the optimistic
  // removal below runs in both the online and offline paths — the deleted point
  // disappears immediately and the queued DELETE replays on reconnect.
  deleteMeetingPoint: async (crewId: string, mpId: string) => {
    set({ error: null });
    try {
      const res = await api.delete(`/crews/${crewId}/meeting-points/${mpId}`);
      set((state) => ({
        meetingPoints: state.meetingPoints.filter((m) => m.id !== mpId),
      }));
      return writeOutcomeOf(res);
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to remove meeting point');
      set({ error: message });
      throw err;
    }
  },

  // ── Packing board (M2 logistics) ───────────────────────────────
  // GET /crews/:crewId/packing -> { items }. Drop any lingering optimistic
  // placeholders so a refetch can't duplicate an offline-created item.
  loadPacking: async (crewId: string) => {
    if (isOpenCrew(crewId)) markSection(set, 'packing', 'loading');
    try {
      const res = await api.get<{ items: CrewPackingItem[] } | CrewPackingItem[]>(`/crews/${crewId}/packing`);
      if (!isOpenCrew(crewId)) return;
      const items = Array.isArray(res) ? res : (res?.items ?? []);
      set((state) => ({
        packingItems: mergeInFlight(
          inFlightListKey('packing', crewId),
          serverList(items, state.packingItems, placePacking),
          placePacking,
        ),
      }));
      markSection(set, 'packing', 'loaded');
      noteSectionError(set, 'packing', null);
    } catch (err) {
      if (!isOpenCrew(crewId)) return;
      markSection(set, 'packing', 'error');
      noteSectionError(set, 'packing', mapErrorToUserMessage(err, 'Failed to load packing list'));
      throw err;
    }
  },

  // POST /crews/:crewId/packing -> { item }. Offline: queue + insert an optimistic
  // placeholder so it renders immediately; the reconciler swaps it for the real
  // item once the queued POST replays. Mirrors createPoll / createMeetingPoint.
  createPackingItem: async (crewId: string, request: CreateCrewPackingItemRequest) => {
    set({ error: null });
    // The item shows, at the server's sort position, before the POST answers (see inFlightRows).
    const listKey = inFlightListKey('packing', crewId);
    const me = useAuthStore.getState().user?.id ?? '';
    const placeholder = beginInFlight<CrewPackingItem>(listKey, (id) => ({
      id,
      crew_id: crewId,
      created_by: me,
      label: request.label,
      // The server makes a claim the caller's own, whatever broughtBy says.
      brought_by: request.claimed === true ? me : null,
      claimed: request.claimed === true,
      created_at: new Date().toISOString(),
    }));
    set((state) => ({ packingItems: placePacking(state.packingItems, placeholder) }));
    try {
      let optimisticItem: CrewPackingItem | null = null;
      const res = await api.post<
        { item: CrewPackingItem } | (CreateCrewPackingItemRequest & { id: string; _optimistic: true })
      >(`/crews/${crewId}/packing`, request, {
        onOptimisticCreate: (result) => {
          const r = result as { id: string };
          optimisticItem = {
            id: r.id,
            crew_id: crewId,
            created_by: '',
            label: request.label,
            brought_by: request.broughtBy ?? null,
            claimed: request.claimed === true,
            created_at: new Date().toISOString(),
            _optimistic: true,
          };
          setForCrew(crewId, (state) => ({
            packingItems: settleRow(state.packingItems, placeholder.id, optimisticItem as CrewPackingItem, placePacking),
          }));
        },
      });
      // Offline: the placeholder became the queued row; return it (don't re-insert).
      if (optimisticItem) return optimisticItem;
      const { item } = res as { item: CrewPackingItem };
      setForCrew(crewId, (state) => ({ packingItems: settleRow(state.packingItems, placeholder.id, item, placePacking) }));
      return item;
    } catch (err) {
      set((state) => ({ packingItems: removeRow(state.packingItems, placeholder.id) }));
      const message = mapErrorToUserMessage(err, 'Failed to add packing item');
      set({ error: message });
      throw err;
    } finally {
      endInFlight(listKey, placeholder.id);
    }
  },

  // PUT /crews/:crewId/packing/:itemId -> { item }. Offline, api.put queues the
  // write and returns the SYNTHETIC optimistic shape `{ ...request, _optimistic }`
  // — NOT the server's { item } envelope — so detect it and MERGE the request
  // fields onto the existing item (camelCase request → snake_case stored fields),
  // mirroring updateMeetingPoint, so the claim/edit shows immediately and
  // reconciles cleanly when the PUT replays.
  updatePackingItem: async (crewId: string, itemId: string, request: UpdateCrewPackingItemRequest) => {
    set({ error: null });
    // A claim shows before the server answers. Releasing it also unpacks, as on the server.
    const before = get().packingItems.find((it) => it.id === itemId);
    const { claimed } = request;
    const holder = claimed ? (useAuthStore.getState().user?.id ?? null) : null;
    if (claimed !== undefined) {
      set((state) => ({
        packingItems: state.packingItems.map((it) =>
          it.id === itemId ? { ...it, claimed, brought_by: holder, packed: claimed ? it.packed : false } : it,
        ),
      }));
    }
    try {
      const res = await api.put<{ item: CrewPackingItem } | (UpdateCrewPackingItemRequest & { _optimistic: true })>(
        `/crews/${crewId}/packing/${itemId}`,
        request,
        // The body is a partial patch: a shared per-item id would let "packed" replace the queued claim it needs.
        { clientId: `PUT:/crews/${crewId}/packing/${itemId}:${randomId()}` },
      );

      // Offline: synthetic optimistic result — merge the request fields onto the
      // current entity (only the keys actually present in the request).
      if (res && (res as { _optimistic?: boolean })._optimistic) {
        let merged: CrewPackingItem | null = null;
        set((state) => ({
          packingItems: state.packingItems.map((it) => {
            if (it.id !== itemId) return it;
            merged = {
              ...it,
              ...(request.label !== undefined ? { label: request.label } : {}),
              ...(request.broughtBy !== undefined ? { brought_by: request.broughtBy } : {}),
              ...(request.claimed !== undefined ? { claimed: request.claimed } : {}),
              ...(request.packed !== undefined ? { packed: request.packed } : {}),
            };
            return merged;
          }),
        }));
        return (
          merged ?? {
            id: itemId,
            crew_id: crewId,
            created_by: '',
            label: request.label ?? '',
            brought_by: request.broughtBy ?? null,
            claimed: request.claimed === true,
            created_at: new Date().toISOString(),
            _optimistic: true,
          }
        );
      }

      // Online: authoritative { item } envelope.
      const { item } = res as { item: CrewPackingItem };
      set((state) => ({
        packingItems: state.packingItems.map((it) => (it.id === itemId ? item : it)),
      }));
      return item;
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to update packing item');
      // Undo only my claim, so a socket update that landed mid-flight survives.
      if (claimed !== undefined && before) {
        set((state) => ({
          packingItems: state.packingItems.map((it) =>
            it.id === itemId && it.brought_by === holder
              ? { ...it, claimed: before.claimed, brought_by: before.brought_by, packed: before.packed }
              : it,
          ),
        }));
      }
      set({ error: message });
      throw err;
    }
  },

  // DELETE /crews/:crewId/packing/:itemId. Offline, api.delete queues the write
  // and resolves with a synthetic success rather than throwing, so the optimistic
  // removal runs in both paths and the queued DELETE replays on reconnect.
  deletePackingItem: async (crewId: string, itemId: string) => {
    set({ error: null });
    try {
      const res = await api.delete(`/crews/${crewId}/packing/${itemId}`);
      set((state) => ({
        packingItems: state.packingItems.filter((it) => it.id !== itemId),
      }));
      return writeOutcomeOf(res);
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to remove packing item');
      set({ error: message });
      throw err;
    }
  },

  // POST /crews/:crewId/packing/batch -> { items }. Offline queues the write and
  // inserts one placeholder per label (`${clientId}-${i}`); the next loadPacking
  // drops them through dropOptimistic and brings the real rows.
  addPackingItems: async (crewId: string, labels: string[]) => {
    set({ error: null });
    try {
      const res = await api.post<{ items: CrewPackingItem[] } | { id: string; _optimistic: true }>(
        `/crews/${crewId}/packing/batch`,
        { labels },
        {
          onOptimisticCreate: (result) => {
            const { id } = result as { id: string };
            const now = new Date().toISOString();
            const placeholders: CrewPackingItem[] = labels.map((label, i) => ({
              id: `${id}-${i}`,
              crew_id: crewId,
              created_by: '',
              label,
              brought_by: null,
              claimed: false,
              created_at: now,
              _optimistic: true,
            }));
            setForCrew(crewId, (state) => ({ packingItems: [...placeholders, ...state.packingItems] }));
          },
        },
      );
      if (writeOutcomeOf(res) === 'queued') return 'queued';
      const { items } = res as { items: CrewPackingItem[] };
      setForCrew(crewId, (state) => ({ packingItems: [...(items ?? []), ...state.packingItems] }));
      return 'sent';
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to add packing items');
      set({ error: message });
      throw err;
    }
  },

  // ── Ride board (M2 logistics) ──────────────────────────────────
  // GET /crews/:crewId/rides -> { offers }. Drop any lingering optimistic
  // placeholders so a refetch can't duplicate an offline-created offer.
  loadRides: async (crewId: string) => {
    if (isOpenCrew(crewId)) markSection(set, 'rides', 'loading');
    try {
      const res = await api.get<{ offers: CrewRideOffer[] } | CrewRideOffer[]>(`/crews/${crewId}/rides`);
      if (!isOpenCrew(crewId)) return;
      const offers = Array.isArray(res) ? res : (res?.offers ?? []);
      set((state) => ({ rideOffers: serverList(offers, state.rideOffers) }));
      markSection(set, 'rides', 'loaded');
      noteSectionError(set, 'rides', null);
    } catch (err) {
      if (!isOpenCrew(crewId)) return;
      markSection(set, 'rides', 'error');
      noteSectionError(set, 'rides', mapErrorToUserMessage(err, 'Failed to load ride board'));
      throw err;
    }
  },

  // POST /crews/:crewId/rides -> { offer }. Offline: queue + insert an optimistic
  // placeholder so it renders immediately; the reconciler swaps it for the real
  // offer once the queued POST replays. Mirrors createPackingItem.
  createRideOffer: async (crewId: string, request: CreateCrewRideOfferRequest) => {
    set({ error: null });
    try {
      let optimisticOffer: CrewRideOffer | null = null;
      const res = await api.post<
        { offer: CrewRideOffer } | (CreateCrewRideOfferRequest & { id: string; _optimistic: true })
      >(`/crews/${crewId}/rides`, request, {
        onOptimisticCreate: (result) => {
          const r = result as { id: string };
          optimisticOffer = {
            id: r.id,
            crew_id: crewId,
            created_by: '',
            driver: request.driver ?? null,
            seats: request.seats ?? null,
            depart_from: request.departFrom ?? null,
            depart_at: request.departAt ?? null,
            note: request.note ?? null,
            direction: request.direction ?? null,
            depart_time: request.departTime ?? null,
            passenger_ids: [],
            created_at: new Date().toISOString(),
            _optimistic: true,
          };
          setForCrew(crewId, (state) => ({ rideOffers: [optimisticOffer as CrewRideOffer, ...state.rideOffers] }));
        },
      });
      // Offline: placeholder already inserted; return it (don't re-insert).
      if (optimisticOffer) return optimisticOffer;
      const { offer } = res as { offer: CrewRideOffer };
      setForCrew(crewId, (state) => ({ rideOffers: [offer, ...state.rideOffers] }));
      return offer;
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to add ride offer');
      set({ error: message });
      throw err;
    }
  },

  // PUT /crews/:crewId/rides/:offerId -> { offer }. Offline, api.put queues the
  // write and returns the SYNTHETIC optimistic shape `{ ...request, _optimistic }`
  // — NOT the server's { offer } envelope — so detect it and MERGE the request
  // fields onto the existing offer (camelCase request → snake_case stored fields),
  // mirroring updatePackingItem, so the edit shows immediately and reconciles
  // cleanly when the PUT replays.
  updateRideOffer: async (crewId: string, offerId: string, request: UpdateCrewRideOfferRequest) => {
    set({ error: null });
    try {
      const res = await api.put<{ offer: CrewRideOffer } | (UpdateCrewRideOfferRequest & { _optimistic: true })>(
        `/crews/${crewId}/rides/${offerId}`,
        request,
        // A partial patch, like updateMeetingPoint: each offline edit must reach the server.
        { clientId: `PUT:/crews/${crewId}/rides/${offerId}:${randomId()}` },
      );

      // Offline: synthetic optimistic result — merge the request fields onto the
      // current entity (only the keys actually present in the request).
      if (res && (res as { _optimistic?: boolean })._optimistic) {
        let merged: CrewRideOffer | null = null;
        set((state) => ({
          rideOffers: state.rideOffers.map((o) => {
            if (o.id !== offerId) return o;
            merged = {
              ...o,
              ...(request.driver !== undefined ? { driver: request.driver } : {}),
              ...(request.seats !== undefined ? { seats: request.seats } : {}),
              ...(request.departFrom !== undefined ? { depart_from: request.departFrom } : {}),
              ...(request.departAt !== undefined ? { depart_at: request.departAt } : {}),
              ...(request.note !== undefined ? { note: request.note } : {}),
              ...(request.direction !== undefined ? { direction: request.direction } : {}),
              ...(request.departTime !== undefined ? { depart_time: request.departTime } : {}),
            };
            return merged;
          }),
        }));
        // Only the returned copy is flagged, as in updateMeetingPoint.
        return {
          ...(merged ?? {
            id: offerId,
            crew_id: crewId,
            created_by: '',
            driver: request.driver ?? null,
            seats: request.seats ?? null,
            depart_from: request.departFrom ?? null,
            depart_at: request.departAt ?? null,
            note: request.note ?? null,
            direction: request.direction ?? null,
            depart_time: request.departTime ?? null,
            created_at: new Date().toISOString(),
          }),
          _optimistic: true,
        };
      }

      // Online: authoritative { offer } envelope.
      const { offer } = res as { offer: CrewRideOffer };
      set((state) => ({
        rideOffers: state.rideOffers.map((o) => (o.id === offerId ? offer : o)),
      }));
      return offer;
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to update ride offer');
      set({ error: message });
      throw err;
    }
  },

  // DELETE /crews/:crewId/rides/:offerId. Offline, api.delete queues the write
  // and resolves with a synthetic success rather than throwing, so the optimistic
  // removal runs in both paths and the queued DELETE replays on reconnect.
  deleteRideOffer: async (crewId: string, offerId: string) => {
    set({ error: null });
    try {
      const res = await api.delete(`/crews/${crewId}/rides/${offerId}`);
      set((state) => ({
        rideOffers: state.rideOffers.filter((o) => o.id !== offerId),
      }));
      return writeOutcomeOf(res);
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to remove ride offer');
      set({ error: message });
      throw err;
    }
  },

  takeRideSeat: async (crewId: string, offerId: string, myUserId: string) => {
    set({ error: null });
    const setRiders = (change: (ids: string[]) => string[]) =>
      set((state) => ({
        rideOffers: state.rideOffers.map((o) =>
          o.id === offerId ? { ...o, passenger_ids: change(o.passenger_ids ?? []) } : o,
        ),
      }));
    setRiders((ids) => (ids.includes(myUserId) ? ids : [...ids, myUserId]));
    try {
      const res = await api.post<{ offer: CrewRideOffer } | { _optimistic: true }>(
        `/crews/${crewId}/rides/${offerId}/seat`,
      );
      if (writeOutcomeOf(res) === 'queued') return 'queued';
      const { offer } = res as { offer: CrewRideOffer };
      set((state) => ({ rideOffers: state.rideOffers.map((o) => (o.id === offerId ? offer : o)) }));
      return 'sent';
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to take a seat');
      // Undo only my change so a socket update that landed mid-flight survives.
      setRiders((ids) => ids.filter((id) => id !== myUserId));
      set({ error: message });
      throw err;
    }
  },

  leaveRideSeat: async (crewId: string, offerId: string, myUserId: string) => {
    set({ error: null });
    const setRiders = (change: (ids: string[]) => string[]) =>
      set((state) => ({
        rideOffers: state.rideOffers.map((o) =>
          o.id === offerId ? { ...o, passenger_ids: change(o.passenger_ids ?? []) } : o,
        ),
      }));
    setRiders((ids) => ids.filter((id) => id !== myUserId));
    try {
      const res = await api.delete<{ offer: CrewRideOffer } | { _optimistic: true }>(
        `/crews/${crewId}/rides/${offerId}/seat`,
      );
      if (writeOutcomeOf(res) === 'queued') return 'queued';
      const { offer } = res as { offer: CrewRideOffer };
      set((state) => ({ rideOffers: state.rideOffers.map((o) => (o.id === offerId ? offer : o)) }));
      return 'sent';
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to leave the ride');
      // Undo only my change so a socket update that landed mid-flight survives.
      setRiders((ids) => (ids.includes(myUserId) ? ids : [...ids, myUserId]));
      set({ error: message });
      throw err;
    }
  },

  // ── Member status (M5: last-synced on-my-way / ETA) ────────────
  // GET /crews/:crewId/status -> { statuses }. This is a DEGRADED-SYNC snapshot
  // list, NOT live GPS — consumers render each row's `updated_at` as honest
  // staleness ("as of N ago" via formatStaleness), never as real-time.
  loadStatuses: async (crewId: string) => {
    try {
      const res = await api.get<{ statuses: CrewMemberStatus[] } | CrewMemberStatus[]>(`/crews/${crewId}/status`);
      if (!isOpenCrew(crewId)) return;
      const statuses = Array.isArray(res) ? res : (res?.statuses ?? []);
      // Reload-dedup: drop any lingering optimistic placeholder so an offline
      // self-update isn't duplicated once the authoritative list arrives.
      set({ crewStatuses: dropOptimistic(statuses) });
      noteSectionError(set, 'statuses', null);
    } catch (err) {
      if (!isOpenCrew(crewId)) return;
      noteSectionError(set, 'statuses', mapErrorToUserMessage(err, 'Failed to load crew status'));
      throw err;
    }
  },

  // PUT /crews/:crewId/status -> { status }. Upserts MY OWN status (one row per
  // member). Offline-degraded: api.put queues the write with a DETERMINISTIC
  // clientId (`status-<crewId>-<userId>`) so repeated offline toggles collapse
  // into the latest, replay-safe value — captured offline, delivered on a
  // signal blip. Optimistically upserts my row locally (replacing any prior one)
  // so the change shows immediately; `updated_at` is set to now so my own
  // staleness reads honestly until the server confirms. Never implies live.
  updateMyStatus: async (crewId: string, request: UpdateCrewMemberStatusRequest, myUserId: string) => {
    set({ error: null });
    // Capture ONLY my prior status row (the delta this action touches), not a
    // whole-array snapshot — so an online rejection rolls just my row back
    // against the LATEST state and never clobbers a concurrent socket-applied
    // status (another member via applyStatusUpdate) that landed during the
    // round-trip. The offline path returns successfully below and never reaches
    // the catch, so this only ever rolls back a real reject. Captured inside the
    // updater since this store creator only exposes `set`.
    let prevMine: CrewMemberStatus | undefined;
    // Optimistically upsert my own row up front (covers both online + offline).
    const nowIso = new Date().toISOString();
    set((state) => {
      const mine = state.crewStatuses.find((s) => s.user_id === myUserId);
      prevMine = mine;
      // 055: optimistically reflect the breadcrumb only when a position is
      // supplied. Omitting `position` must leave the prior coords untouched
      // (mirrors the server COALESCE) — so fall back to my existing row's values.
      const pos = request.position;
      const merged: CrewMemberStatus = {
        crew_id: crewId,
        user_id: myUserId,
        status: request.status ?? null,
        target_meeting_point_id: request.targetMeetingPointId ?? null,
        eta_minutes: request.etaMinutes ?? null,
        note: request.note ?? null,
        latitude: pos ? pos.lat : (mine?.latitude ?? null),
        longitude: pos ? pos.lng : (mine?.longitude ?? null),
        location_captured_at: pos ? (pos.capturedAt ?? nowIso) : (mine?.location_captured_at ?? null),
        updated_at: nowIso,
        // Preserve my joined display fields if I already had a row.
        username: mine?.username,
        name: mine?.name,
        avatar_key: mine?.avatar_key,
        avatar_version: mine?.avatar_version,
        _optimistic: true,
      };
      const others = state.crewStatuses.filter((s) => s.user_id !== myUserId);
      return { crewStatuses: [merged, ...others] };
    });
    try {
      const res = await api.put<{ status: CrewMemberStatus } | (UpdateCrewMemberStatusRequest & { _optimistic: true })>(
        `/crews/${crewId}/status`,
        { ...request, capturedAt: nowIso },
        {
          // Deterministic clientId collapses repeated offline toggles into one
          // pending write keyed on (crew, user).
          clientId: `PUT:/crews/${crewId}/status:status-${crewId}-${myUserId}`,
          offlineLabel: 'Update my crew status',
        },
      );
      // Offline: the synthetic `{ ...request, _optimistic: true }` is already
      // reflected by the optimistic upsert above — nothing more to do.
      if (writeOutcomeOf(res) === 'queued') return 'queued';
      // Online: replace my optimistic row with the authoritative server row.
      const { status } = res as { status: CrewMemberStatus };
      if (status && typeof status.user_id === 'string') {
        setForCrew(crewId, (state) => {
          const others = state.crewStatuses.filter((s) => s.user_id !== status.user_id);
          return { crewStatuses: [{ ...status, _optimistic: false }, ...others] };
        });
      }
      return 'sent';
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to update status');
      // Roll back ONLY my row against the LATEST list: drop my optimistic row and
      // restore my prior one (if any), leaving other members' rows that a socket
      // update applied mid-flight intact. Only reached on an ONLINE reject (the
      // offline path returns above without throwing).
      setForCrew(crewId, (state) => {
        const others = state.crewStatuses.filter((s) => s.user_id !== myUserId);
        return { crewStatuses: prevMine ? [prevMine, ...others] : others };
      });
      set({ error: message });
      throw err;
    }
  },

  // ── Crew days (T43) ────────────────────────────────────────────
  // GET /crews/:crewId/days -> { days }. An old server answers 404: treat it as
  // "no answers" so a new client never breaks against it.
  loadCrewDays: async (crewId: string) => {
    const writesDone = _dayWrites.done;
    try {
      const res = await api.get<{ days: CrewMemberDay[] } | CrewMemberDay[]>(`/crews/${crewId}/days`);
      const days = Array.isArray(res) ? res : (res?.days ?? []);
      setForCrew(crewId, (state) => {
        const crossedWrite = _dayWrites.open > 0 || _dayWrites.done !== writesDone;
        if (!crossedWrite || !state.crewDaysLoaded) return { crewDays: days, crewDaysLoaded: true };
        // This answer can be older than my write, so my own rows stay.
        const me = useAuthStore.getState().user?.id;
        return { crewDays: [...days.filter((d) => d.userId !== me), ...state.crewDays.filter((d) => d.userId === me)] };
      });
    } catch (err) {
      if (!isOpenCrew(crewId)) return;
      if ((err as { status?: number } | null)?.status === 404) {
        set({ crewDays: [], crewDaysLoaded: true });
        return;
      }
      throw err;
    }
  },

  // PUT /crews/:crewId/days replaces MY full answer set. Optimistic; a deterministic
  // clientId collapses repeated offline changes into the latest body. An online
  // reject restores only my previous rows.
  setMyDays: async (crewId, myUserId, body) => {
    set({ error: null });
    let prevMine: CrewMemberDay[] = [];
    const nextMine: CrewMemberDay[] = body.days.map((d) => ({ userId: myUserId, dayIndex: d.dayIndex, answer: d.answer }));
    set((state) => {
      prevMine = state.crewDays.filter((d) => d.userId === myUserId);
      return { crewDays: [...state.crewDays.filter((d) => d.userId !== myUserId), ...nextMine] };
    });
    _dayWrites.open++;
    try {
      const res = await api.put<{ days: CrewMemberDay[] } | (typeof body & { _optimistic: true })>(
        `/crews/${crewId}/days`,
        body,
        {
          clientId: `PUT:/crews/${crewId}/days:days-${crewId}-${myUserId}`,
          offlineLabel: 'Update my days',
        },
      );
      if (writeOutcomeOf(res) === 'queued') return 'queued';
      const mine = (res as { days?: CrewMemberDay[] } | undefined)?.days;
      if (Array.isArray(mine)) {
        setForCrew(crewId, (state) => ({ crewDays: [...state.crewDays.filter((d) => d.userId !== myUserId), ...mine] }));
      }
      return 'sent';
    } catch (err) {
      const message = mapErrorToUserMessage(err, "Couldn't save your days. Try again.");
      setForCrew(crewId, (state) => ({
        crewDays: [...state.crewDays.filter((d) => d.userId !== myUserId), ...prevMine],
      }));
      set({ error: message });
      throw err;
    } finally {
      _dayWrites.open--;
      _dayWrites.done++;
    }
  },

  // PUT /crews/:crewId/meeting-points/:mpId/coming -> { meetingPoint }. Optimistically
  // adds or removes my id in that point's `coming`; same deterministic-clientId
  // collapse as setMyDays. An online reject puts my id back as it was.
  setMeetingPointComing: async (crewId, mpId, myUserId, coming) => {
    set({ error: null });
    const withMine = (ids: string[], on: boolean) =>
      on ? (ids.includes(myUserId) ? ids : [...ids, myUserId]) : ids.filter((id) => id !== myUserId);
    const patch = (on: boolean) =>
      set((state) => ({
        meetingPoints: state.meetingPoints.map((m) =>
          m.id === mpId ? { ...m, coming: withMine(m.coming ?? [], on) } : m,
        ),
      }));
    const wasComing = (get().meetingPoints.find((m) => m.id === mpId)?.coming ?? []).includes(myUserId);
    patch(coming);
    try {
      const res = await api.put<{ meetingPoint: CrewMeetingPoint } | { coming: boolean; _optimistic: true }>(
        `/crews/${crewId}/meeting-points/${mpId}/coming`,
        { coming },
        {
          clientId: `PUT:/crews/${crewId}/meeting-points/${mpId}/coming:coming-${mpId}-${myUserId}`,
          offlineLabel: "Update I'll be there",
        },
      );
      if (writeOutcomeOf(res) === 'queued') return 'queued';
      const { meetingPoint } = res as { meetingPoint?: CrewMeetingPoint };
      if (meetingPoint && typeof meetingPoint.id === 'string') {
        set((state) => ({ meetingPoints: state.meetingPoints.map((m) => (m.id === mpId ? meetingPoint : m)) }));
      }
      return 'sent';
    } catch (err) {
      const message = mapErrorToUserMessage(err, "Couldn't update I'll be there");
      patch(wasComing);
      set({ error: message });
      throw err;
    }
  },

  // ── Expenses ───────────────────────────────────────────────────
  // GET /crews/:crewId/expenses -> array (api unwraps the data envelope).
  // Fetches the expense list AND the balance ledger together so one call
  // populates the whole tab; the mutations below re-call this to refresh.
  loadExpenses: async (crewId: string) => {
    if (isOpenCrew(crewId)) markSection(set, 'expenses', 'loading');
    const loadList = async () => {
      const res = await api.get<CrewExpense[] | { expenses: CrewExpense[] }>(`/crews/${crewId}/expenses`);
      if (!isOpenCrew(crewId)) return;
      const expenses = Array.isArray(res) ? res : (res?.expenses ?? []);
      // Reload-dedup: discard lingering optimistic placeholders so an
      // offline-created expense isn't duplicated once the server list arrives.
      set((state) => ({
        expenses: mergeInFlight(inFlightListKey('expenses', crewId), serverList(expenses, state.expenses), placeFirst),
        unsentPayments: keepUnsentPayments(state.unsentPayments, crewId, expenses),
      }));
    };
    try {
      await Promise.all([loadList(), loadBalances(crewId)]);
      if (!isOpenCrew(crewId)) return;
      markSection(set, 'expenses', 'loaded');
      noteSectionError(set, 'expenses', null);
    } catch (err) {
      if (!isOpenCrew(crewId)) return;
      markSection(set, 'expenses', 'error');
      noteSectionError(set, 'expenses', mapErrorToUserMessage(err, 'Failed to load expenses'));
      throw err;
    }
  },

  // POST /crews/:crewId/expenses. The expense shows before the POST answers (see
  // inFlightRows) and the answer takes its place; only the balances reload, and
  // they do not hold the call open. Offline: queue + turn the placeholder into an
  // optimistic expense and SKIP the balance reload (a GET would fail offline). We
  // deliberately do NOT fake the balance ledger — balances reconcile on the next
  // online loadExpenses, which also drops the optimistic placeholder
  // (dropOptimistic). The reconciler removes the placeholder when the queued POST
  // replays.
  addExpense: async (crewId: string, request: CreateCrewExpenseRequest) => {
    set({ error: null });
    const listKey = inFlightListKey('expenses', crewId);
    // The server defaults the payer to the caller; mirror that so the row
    // doesn't read as "payer left the crew" while it is in flight or queued.
    const me = useAuthStore.getState().user;
    const paidBy = request.paidBy ?? me?.id ?? '';
    const payer = get().crewMembers.find((m) => m.userId === paidBy);
    const expenseRow = (id: string): CrewExpense => ({
      id,
      crew_id: crewId,
      paid_by: paidBy,
      paid_by_name: payer?.name ?? payer?.username ?? (paidBy === me?.id ? (me.name ?? me.username) : ''),
      description: request.description,
      amount: request.amount,
      split_with: request.splitWith,
      split_amounts: request.shares ? Object.fromEntries(request.shares.map((s) => [s.userId, s.cents])) : null,
      category: request.category,
      planned: request.planned === true,
      created_at: new Date().toISOString(),
    });
    const placeholder = beginInFlight<CrewExpense>(listKey, expenseRow);
    set((state) => ({ expenses: placeFirst(state.expenses, placeholder) }));
    try {
      let wasOptimistic = false;
      const res = await api.post<CrewExpense>(`/crews/${crewId}/expenses`, request, {
        onOptimisticCreate: (result) => {
          wasOptimistic = true;
          const queued: CrewExpense = { ...expenseRow((result as { id: string }).id), _optimistic: true };
          setForCrew(crewId, (state) => ({ expenses: settleRow(state.expenses, placeholder.id, queued, placeFirst) }));
        },
      });
      // Offline: placeholder became the queued row; balances reconcile on the next online sync.
      if (wasOptimistic) return 'queued';
      setForCrew(crewId, (state) => ({
        expenses: settleRow(state.expenses, placeholder.id, expenseFromCreate(res, placeholder), placeFirst),
      }));
      // The list already holds the new row; the balances are the server's math, so fetch them off the call.
      // Best-effort: the write succeeded and the next expense load refreshes the balances.
      void loadBalances(crewId).catch((err) => console.warn('Crew balances reload failed', err));
      return 'sent';
    } catch (err) {
      set((state) => ({ expenses: removeRow(state.expenses, placeholder.id) }));
      const message = mapErrorToUserMessage(err, 'Failed to add expense');
      set({ error: message });
      throw err;
    } finally {
      endInFlight(listKey, placeholder.id);
    }
  },

  // DELETE /crews/:crewId/expenses/:id, then refetch.
  removeExpense: async (crewId: string, expenseId: string) => {
    set({ error: null });
    try {
      const res = await api.delete(`/crews/${crewId}/expenses/${expenseId}`);
      set((state) => ({
        expenses: state.expenses.filter((e) => e.id !== expenseId),
      }));
      try {
        await useCrewStore.getState().loadExpenses(crewId);
      } catch {
        /* refetch is best-effort; the write succeeded */
      }
      return writeOutcomeOf(res);
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to remove expense');
      set({ error: message });
      throw err;
    }
  },

  // PUT /crews/:crewId/expenses/:id (full replacement), then refetch. Offline,
  // api.put queues it and returns the synthetic shape, so merge the request onto
  // the local row (camelCase to snake_case) and flag it `_optimistic` ("Not sent
  // yet"). The next online loadExpenses replaces it with the server row.
  updateExpense: async (crewId: string, expenseId: string, request: UpdateCrewExpenseRequest) => {
    set({ error: null });
    try {
      const res = await api.put(`/crews/${crewId}/expenses/${expenseId}`, request);
      if (writeOutcomeOf(res) === 'queued') {
        set((state) => ({
          expenses: state.expenses.map((e) =>
            e.id === expenseId
              ? {
                  ...e,
                  description: request.description,
                  amount: request.amount,
                  split_with: request.splitWith,
                  category: request.category,
                  planned: request.planned === true,
                  ...(request.paidBy !== undefined ? { paid_by: request.paidBy } : {}),
                  split_amounts: request.shares
                    ? Object.fromEntries(request.shares.map((sh) => [sh.userId, sh.cents]))
                    : null,
                  _optimistic: true,
                }
              : e,
          ),
        }));
        return 'queued';
      }
      try {
        await useCrewStore.getState().loadExpenses(crewId);
      } catch {
        /* refetch is best-effort; the write succeeded */
      }
      return 'sent';
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to update expense');
      set({ error: message });
      throw err;
    }
  },

  // PUT /crews/:crewId/expenses/currency (owner only). Set at once, roll back to
  // the prior label when the server refuses online.
  setExpenseCurrency: async (crewId: string, currency: string) => {
    set({ error: null });
    const prev = useCrewStore.getState().expenseCurrency;
    set({ expenseCurrency: currency });
    try {
      const res = await api.put(`/crews/${crewId}/expenses/currency`, { currency });
      return writeOutcomeOf(res);
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to change currency');
      setForCrew(crewId, { expenseCurrency: prev });
      set({ error: message });
      throw err;
    }
  },

  // POST /crews/:crewId/expenses/:id/confirm. Flag the row locally, then refetch
  // when the server acknowledged it. The ledger is unchanged either way.
  confirmPayment: async (crewId: string, expenseId: string, received: boolean) => {
    set({ error: null });
    try {
      const res = await api.post(`/crews/${crewId}/expenses/${expenseId}/confirm`, { received });
      const at = new Date().toISOString();
      set((state) => ({
        expenses: state.expenses.map((e) =>
          e.id === expenseId ? { ...e, ...(received ? { confirmed_at: at } : { disputed_at: at }) } : e,
        ),
      }));
      const outcome = writeOutcomeOf(res);
      if (outcome === 'sent') {
        try {
          await useCrewStore.getState().loadExpenses(crewId);
        } catch {
          /* refetch is best-effort; the write succeeded */
        }
      }
      return outcome;
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to confirm payment');
      set({ error: message });
      throw err;
    }
  },

  // POST /crews/:crewId/expenses/remind. No local change. A second reminder the
  // same day is a 409 whose message the caller shows, so rethrow. Online-only: a
  // reminder queued offline would fire hours later, so it fails fast instead.
  remindPayment: async (crewId: string, userId: string) => {
    set({ error: null });
    const markReminded = () => set((s) => ({ remindedOn: { ...s.remindedOn, [`${crewId}:${userId}`]: utcDay() } }));
    try {
      const res = await api.post(`/crews/${crewId}/expenses/remind`, { userId }, { _bypassOfflineQueue: true });
      markReminded();
      return writeOutcomeOf(res);
    } catch (err) {
      if ((err as { status?: number })?.status === 409) markReminded();
      const message = mapErrorToUserMessage(err, 'Failed to send reminder');
      set({ error: message });
      throw err;
    }
  },

  settleExpense: async (crewId: string, request: SettleCrewExpenseRequest) => {
    set({ error: null });
    try {
      // Random per-call key (api.ts): a repeat settle of the same amount is a real second payment.
      // The timeout re-queue reuses the call's key; the UI must block double taps while in flight.
      const res = await api.post<{ id: string }>(`/crews/${crewId}/expenses/settle`, request, {
        // The unsent row blocks a second payment to the same person.
        onOptimisticCreate: (result) => {
          const me = useAuthStore.getState().user;
          const queued: CrewExpense = {
            id: (result as { id: string }).id,
            crew_id: crewId,
            paid_by: me?.id ?? '',
            paid_by_name: me?.name ?? me?.username ?? '',
            description: 'Settlement payment',
            amount: request.amount,
            split_with: [request.toUserId],
            category: 'settlement',
            created_at: new Date().toISOString(),
            _optimistic: true,
          };
          set((state) => ({ unsentPayments: placeFirst(state.unsentPayments, queued) }));
        },
      });
      // Queued offline: nothing was recorded server-side yet, and a refetch would fail offline anyway.
      if (writeOutcomeOf(res) === 'queued') return 'queued';
      try {
        await useCrewStore.getState().loadExpenses(crewId);
      } catch {
        /* refetch is best-effort; the write succeeded */
      }
      return 'sent';
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to settle up');
      set({ error: message });
      throw err;
    }
  },

  // ── Activity feed ──────────────────────────────────────────────
  // GET /crews/:crewId/activity -> { items, nextCursor }. Merge the first page
  // into the list so a periodic refresh keeps older pages already loaded. The feed tells a failure itself, so neither
  // activity load touches `error`.
  loadActivity: async (crewId: string) => {
    try {
      const res = await api.get<unknown>(`/crews/${crewId}/activity`);
      if (!isOpenCrew(crewId)) return;
      const page = parseActivityPage(res);
      const nextCursor = parseActivityCursor(res);
      set((state) => ({
        activity: keepIfSameActivity(state.activity, mergeActivity(state.activity, page)),
        // Older pages are loaded when the list is longer than this page: keep their cursor.
        activityNextCursor: state.activity.length > page.length ? state.activityNextCursor : nextCursor,
      }));
    } catch (err) {
      if (!isOpenCrew(crewId)) return;
      throw err;
    }
  },

  // GET /crews/:crewId/activity?cursor=... -> the next older page.
  loadOlderActivity: async (crewId: string) => {
    const cursor = useCrewStore.getState().activityNextCursor;
    if (!cursor) return;
    try {
      const res = await api.get<unknown>(`/crews/${crewId}/activity?cursor=${encodeURIComponent(cursor)}`);
      if (!isOpenCrew(crewId)) return;
      const page = parseActivityPage(res);
      set((state) => ({
        activity: mergeActivity(state.activity, page),
        activityNextCursor: parseActivityCursor(res),
      }));
    } catch (err) {
      if (!isOpenCrew(crewId)) return;
      throw err;
    }
  },

  // ── Home base ──────────────────────────────────────────────────
  // PUT /crews/:crewId/home-base -> { crew }. Owner-only server-side. Merge the
  // returned crew so activeCrew/crews reflect the new home base immediately.
  updateHomeBase: async (crewId: string, payload: { location: string | null; time: string | null; planB?: string | null }) => {
    set({ error: null });
    try {
      const res = await api.put<{ crew: Crew }>(`/crews/${crewId}/home-base`, payload);
      // Queued offline: there is no returned crew to merge yet.
      if (writeOutcomeOf(res) === 'queued') return 'queued';
      const { crew } = res;
      set((state) => patchCrew(state, crewId, crew));
      return 'sent';
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to update home base');
      set({ error: message });
      throw err;
    }
  },

  // ── Photo album (M6 Crew Photo Wall, Phase 1 link-out) ─────────
  // PUT /crews/:crewId/photo-album -> { crew }. Member-gated server-side. Merge
  // the returned crew so activeCrew/crews reflect the new album URL immediately.
  updatePhotoAlbum: async (crewId: string, payload: { photoAlbumUrl: string | null }) => {
    set({ error: null });
    try {
      const { crew } = await api.put<{ crew: Crew }>(`/crews/${crewId}/photo-album`, payload);
      set((state) => patchCrew(state, crewId, crew));
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to update photo album');
      set({ error: message });
      throw err;
    }
  },

  // M6: merge a remote photo-album change onto the active crew + crews list.
  applyPhotoAlbumUpdate: (crewId: string, payload: { photoAlbumUrl: string | null }) => {
    set((state) => patchCrew(state, crewId, { photoAlbumUrl: payload.photoAlbumUrl }));
  },

  // ── Socket-driven setters (additive) ──────────────────────────
  // Merge a remote home-base change onto the active crew + crews list. The
  // socket payload carries `location` / `time`; map them onto the serialized
  // crew's homeBaseLocation / homeBaseTime fields.
  applyHomeBaseUpdate: (crewId: string, payload: { location: string | null; time: string | null; planB?: string | null }) => {
    set((state) =>
      patchCrew(state, crewId, {
        homeBaseLocation: payload.location,
        homeBaseTime: payload.time,
        ...('planB' in payload ? { homeBasePlanB: payload.planB ?? null } : {}),
      }),
    );
  },

  // Insert or replace a meeting point from a remote create/update event.
  applyMeetingPointUpsert: (meetingPoint: CrewMeetingPoint) => {
    set((state) => {
      const exists = state.meetingPoints.some((m) => m.id === meetingPoint.id);
      return {
        meetingPoints: exists
          ? state.meetingPoints.map((m) => (m.id === meetingPoint.id ? meetingPoint : m))
          : [meetingPoint, ...state.meetingPoints],
      };
    });
  },

  applyMeetingPointRemoval: (mpId: string) => {
    set((state) => ({
      meetingPoints: state.meetingPoints.filter((m) => m.id !== mpId),
    }));
  },

  // Apply a single remote vote: replace this user's prior votes on the poll with
  // one entry per chosen index (none when they took the vote back).
  applyPollVote: (pollId: string, userId: string, optionIndexes: number[]) => {
    set((state) => ({
      polls: state.polls.map((p) => (p.id === pollId ? withMyVotes(p, userId, optionIndexes) : p)),
    }));
  },

  // Mark a poll ended (mirrors closePoll's local effect); it stays for the Decided group.
  applyPollClosed: (pollId: string) => {
    set((state) => ({ polls: state.polls.map((p) => (p.id === pollId ? markPollClosed(p) : p)) }));
  },

  // M5: upsert a member's last-synced status from a remote crew:status-updated
  // event. One row per user — replace any prior row for that user, newest first.
  // We do NOT overwrite MY OWN locally-newer optimistic row with an older remote
  // echo: if the incoming row is for me and is not newer than what I have, skip.
  applyStatusUpdate: (status: CrewMemberStatus) => {
    if (!status || typeof status.user_id !== 'string') return;
    set((state) => {
      const existing = state.crewStatuses.find((s) => s.user_id === status.user_id);
      // Last-write-wins by timestamp so a delayed echo can't clobber a newer
      // local update (e.g. my own optimistic row that hasn't synced yet).
      if (existing) {
        const incomingMs = new Date(status.updated_at).getTime();
        const existingMs = new Date(existing.updated_at).getTime();
        if (Number.isFinite(existingMs) && Number.isFinite(incomingMs) && incomingMs < existingMs) {
          return {};
        }
      }
      const others = state.crewStatuses.filter((s) => s.user_id !== status.user_id);
      // The event carries only the status columns, so the name and avatar come from the old row or the member list.
      const member = state.crewMembers.find((m) => m.userId === status.user_id);
      const named: CrewMemberStatus = {
        ...status,
        username: status.username ?? existing?.username ?? member?.username,
        name: status.name ?? existing?.name ?? member?.name,
        avatar_key: status.avatar_key ?? existing?.avatar_key ?? member?.avatarKey,
        avatar_version: status.avatar_version ?? existing?.avatar_version ?? member?.avatarVersion,
        _optimistic: false,
      };
      return { crewStatuses: [named, ...others] };
    });
  },

  // T43: replace one member's day answers from a crew:days-updated event.
  applyCrewDays: ({ crewId, userId, days }) => {
    setForCrew(crewId, (state) => ({ crewDays: [...state.crewDays.filter((d) => d.userId !== userId), ...days] }));
  },

  setError: (error: string | null) => {
    set({ error });
  },
});

export const useCrewStore = create<CrewStore>()(
  persist((set, get, store) => crewStore(noteErrorSource(set), get, store), {
    name: 'festie-crew',
    // v2 (M5): added the persisted `crewStatuses` read-cache. Old v1 blobs lack
    // the key; the migrate below backfills it to an empty list so a rehydrate
    // from v1 never yields `crewStatuses: undefined`.
    version: 4,
    storage: createJSONStorage(() => getStorage()),
    // Persist ONLY the read-cache for the active crew so a cold start with no
    // signal (the festival condition) renders the crew's members / meeting
    // points / polls / expenses / activity instantly; selectCrew revalidates
    // when online. `crews` is the user's crew list (small, lets the picker
    // render offline). `crewOverlap` and all loading/error flags are NOT
    // persisted (transient / re-fetched on reconnect). Lists are bounded so the
    // blob stays small (see MAX_CACHED_* above).
    partialize: (state) => ({
      crews: state.crews,
      activeCrew: state.activeCrew,
      crewMembers: state.crewMembers,
      meetingPoints: withoutInFlight(state.meetingPoints),
      polls: withoutInFlight(state.polls).slice(0, MAX_CACHED_POLLS),
      packingItems: withoutInFlight(state.packingItems).slice(0, MAX_CACHED_PACKING),
      rideOffers: state.rideOffers.slice(0, MAX_CACHED_RIDES),
      crewStatuses: state.crewStatuses.slice(0, MAX_CACHED_STATUSES),
      crewDays: state.crewDays.slice(0, MAX_CACHED_CREW_DAYS),
      crewDaysLoaded: state.crewDaysLoaded,
      expenses: withoutInFlight(state.expenses).slice(0, MAX_CACHED_EXPENSES),
      unsentPayments: state.unsentPayments,
      expenseBalances: state.expenseBalances,
      settlements: state.settlements,
      leftBalances: state.leftBalances,
      expenseCurrency: state.expenseCurrency,
      activity: state.activity.slice(0, MAX_CACHED_ACTIVITY),
      _cachedAt: state._cachedAt,
      _cachedCrewId: state._cachedCrewId,
    }),
    // v1 → v2: backfill the new `crewStatuses` read-cache so a rehydrate from a
    // v1 blob (which lacks the key) never yields `undefined`. Other fields are
    // carried through unchanged.
    migrate: (persistedState, version) => {
      const s = (persistedState ?? {}) as Partial<CrewStore>;
      let next = s;
      if (version < 2 && !Array.isArray(s.crewStatuses)) next = { ...next, crewStatuses: [] };
      // v2 -> v3 (T43): backfill the crew days read-cache.
      if (version < 3 && !Array.isArray(s.crewDays)) next = { ...next, crewDays: [] };
      // v3 -> v4: days saved before the flag existed stay editable offline when they are the open crew's.
      if (version === 3) next = { ...next, crewDaysLoaded: !!s.activeCrew && s.activeCrew.id === s._cachedCrewId };
      return next as CrewStore;
    },
  }),
);

/**
 * The open crew follows the selected festival. Every crew screen reads `activeCrew`, and
 * a crew of another festival shows that festival's members, picks and plan under the
 * wrong festival. Opens the user's crew of the selected festival when the open one
 * belongs to another. With no crew for that festival it leaves the open crew alone: the
 * crew screens then show it, and festival-scoped views read `crewForFestival` instead.
 * A pick of another festival's crew survives until the festival changes or the user is no
 * longer in that crew; a crew restored from storage is not a pick. `useLiveLocationCrewSync`
 * calls this whenever the festival changes, and `loadCrews` after each load.
 */
export function followFestivalCrew(): void {
  if (!useAuthStore.getState().user) return;
  const festivalId = useFestivalDataStore.getState().currentFestivalId;
  if (!festivalId) return;
  if (_pick?.festivalId !== festivalId) _pick = null;
  const { crews, activeCrew, crewLoading, selectCrew } = useCrewStore.getState();
  if (activeCrew?.festivalId === festivalId) return;
  const openId = activeCrew?.id ?? _pendingSelectId;
  if (_pick && _pick.crewId === openId && crews.some((c) => c.id === openId)) return;
  const match = crews.find((c) => !c._optimistic && c.festivalId === festivalId);
  if (!match || match.id === activeCrew?.id) return;
  // A select of this crew is already fetching it; activeCrew is null until it lands.
  if (crewLoading && _lastSelectCrewId === match.id) return;
  selectCrew(match.id).catch((err) => console.warn('crew follow festival failed', err));
}

/**
 * Reads a crew's days again until a read lands, for a card that takes no answer before that. It waits
 * first, because opening the crew already sends one read. Returns the cancel.
 */
export function retryCrewDays(crewId: string): () => void {
  let timer: ReturnType<typeof setTimeout>;
  let cancelled = false;
  const readAfter = (wait: number, backoff: number) => {
    timer = setTimeout(() => {
      useCrewStore
        .getState()
        .loadCrewDays(crewId)
        .catch((err: { status?: number; retryAfter?: number | string | null } | null) => {
          const status = err?.status ?? 0;
          // Waiting does not change a refusal such as 403. A 401 can clear once the session is renewed.
          const refused = status >= 400 && status < 500 && status !== 401 && status !== 429;
          if (cancelled || refused) return;
          const next = Math.min(backoff * 2, 30_000);
          readAfter(Math.max(next, parseRetryAfterMs(err?.retryAfter) ?? 0), next);
        });
    }, wait);
  };
  readAfter(2_000, 2_000);
  return () => {
    cancelled = true;
    clearTimeout(timer);
  };
}

type PlaceholderKey = 'polls' | 'meetingPoints' | 'packingItems' | 'rideOffers';

/** Puts the server's row at the head of its list in place of the queued create's placeholder. */
function swapPlaceholder<K extends PlaceholderKey>(
  key: K,
  clientId: string,
  entity: CrewState[K][number] | null | undefined,
): void {
  useCrewStore.setState((state) => {
    const rows: CrewState[PlaceholderKey][number][] = state[key];
    if (!rows.some((row) => row.id === clientId)) return {};
    const rest = rows.filter((row) => row.id !== clientId);
    // The real row may already be here (e.g. from a socket event), so never add a second copy.
    const add = entity && typeof entity.id === 'string' && !rest.some((row) => row.id === entity.id);
    return { [key]: add ? [{ ...entity, _optimistic: false }, ...rest] : rest } as Partial<CrewState>;
  });
}

// ── Offline create reconciliation (Phase 2) ────────────────────────────────
// When a queued offline POST replays successfully on reconnect, the offline
// queue calls this with the temp clientId (which is the optimistic entity's id)
// and the authoritative server response. We REPLACE the optimistic placeholder
// (matched by id === clientId) with the real entity so exactly one entity
// remains — no duplicate, no lingering _optimistic. The route is inferred from
// the clientId (format: `POST:/crews/:id/<resource>...:uuid`).
//
// Idempotent + safe by construction: the match is keyed on the temp clientId,
// which the server never reuses, so this can only ever touch OUR placeholder.
// If the response shape is unexpected (or the placeholder is already gone, e.g.
// a prior reload-dedup ran), we simply drop the placeholder by id; the next
// authoritative load* then carries the real entity. This never double-inserts.
registerCreateReconciler((clientId, serverResponse) => {
  const res = serverResponse as Record<string, unknown> | null | undefined;

  // Offline crew join: clientId is `POST:/crews/join:join-<inviteCode>`. The
  // POST /crews/join response is the joined crew itself (no envelope). Swap the
  // optimistic placeholder crew (matched by id === clientId) for the real crew.
  // Checked BEFORE the resource branches below since none of them match a bare
  // `/crews/join` clientId.
  if (clientId.includes('/crews/join')) {
    const crew = (res?.crew ?? res) as Crew | undefined;
    useCrewStore.setState((state) => {
      const hasTemp = state.crews.some((c) => c.id === clientId);
      if (!hasTemp) return {};
      const real: Crew | null = crew && typeof crew.id === 'string' ? { ...crew, _optimistic: false } : null;
      const withoutTemp = state.crews.filter((c) => c.id !== clientId);
      // Guard against the real crew already being present (e.g. a concurrent
      // loadCrews landed it) so we never end up with two copies.
      const realAlreadyPresent = real ? withoutTemp.some((c) => c.id === real.id) : false;
      return { crews: real && !realAlreadyPresent ? [...withoutTemp, real] : withoutTemp };
    });
    return;
  }

  if (clientId.includes('/polls')) {
    const poll = (res?.poll ?? res) as CrewPoll | undefined;
    swapPlaceholder('polls', clientId, poll && { ...poll, votes: poll.votes ?? [] });
    return;
  }

  if (clientId.includes('/meeting-points')) {
    swapPlaceholder('meetingPoints', clientId, (res?.meetingPoint ?? res) as CrewMeetingPoint | undefined);
    return;
  }

  if (clientId.includes('/packing')) {
    swapPlaceholder('packingItems', clientId, (res?.item ?? res) as CrewPackingItem | undefined);
    return;
  }

  if (clientId.includes('/rides')) {
    swapPlaceholder('rideOffers', clientId, (res?.offer ?? res) as CrewRideOffer | undefined);
    return;
  }

  const settledCrewId = /\/crews\/([^/]+)\/expenses\/settle/.exec(clientId)?.[1];
  if (settledCrewId) {
    useCrewStore.setState((state) => {
      const sent = state.unsentPayments.find((p) => p.id === clientId);
      if (!sent) return {};
      const unsentPayments = removeRow(state.unsentPayments, clientId);
      if (!isOpenCrew(settledCrewId)) return { unsentPayments };
      // The real row may already be here (e.g. from a socket event), so never add a second copy.
      const add = typeof res?.id === 'string' && !state.expenses.some((e) => e.id === res.id);
      return {
        unsentPayments,
        expenses: add
          ? placeFirst(state.expenses, { ...expenseFromCreate(res as unknown as CrewExpense, sent), _optimistic: false })
          : state.expenses,
        // The plan on screen still asks for this payment. Drop that line now: the reload below can fail on a weak signal.
        settlements: state.settlements.filter((s) => s.fromUserId !== sent.paid_by || s.toUserId !== sent.split_with[0]),
      };
    });
    // Also without the row: the plan that was read before the payment is old.
    void loadBalances(settledCrewId).catch((err) => console.warn('Crew balances reload failed', err));
    return;
  }

  if (clientId.includes('/expenses')) {
    // Expenses: the POST response shape isn't relied upon (server resolves the
    // split + balance ledger). Just remove the placeholder; the next online
    // loadExpenses brings the real expense AND the authoritative balances.
    useCrewStore.setState((state) => {
      const hasTemp = state.expenses.some((e) => e.id === clientId);
      return hasTemp ? { expenses: state.expenses.filter((e) => e.id !== clientId) } : {};
    });
    return;
  }
});
