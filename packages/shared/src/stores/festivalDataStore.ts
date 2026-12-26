import { create, StateCreator } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { api } from '../services/api';
import { mapErrorToUserMessage } from '../services/errors';
import { festivalArchivedError, onFestivalArchivedConflict } from '../services/festivalArchive';
import { isFestivalArchived } from '../utils/festivalArchive';
import { extractRealId, failedSyncReason, isOffline, recordFailed, registerCreateReconciler } from '../services/offlineQueue';
import { NOTE_TOO_LONG_CODE, bulkPickClientId, changedPickDeltas, joinNoteBases, pickDeltaBody, registerLocalPicks } from '../services/pickDeltas';
import { getStorage } from '../platform/storage';
import { useAuthStore } from './authStore';
import { reuseUnchanged, skipSameState } from './persistUnchanged';

// Offline helper -- api.put now owns offline interception: when offline AND the
// path is replay-eligible (`/profiles/...` is), api routes the PUT into the
// platform queue (web's IndexedDB bridge or the RN queue) and returns a
// synthetic optimistic result, so the optimistic pick/note survives instead of
// failing. clientId stays deterministic so multiple offline toggles of the same
// field collapse to one replayed PUT (the queue upserts by clientId). When
// online it's a plain PUT. No double-queue: api is the single queue gateway.
async function offlinePut(url: string, body: unknown, clientId: string): Promise<unknown> {
  return api.put(url, body, { clientId, offlineLabel: 'Update picks' });
}

/**
 * Retry a read on transient failures (network errors / 5xx) with exponential
 * backoff. Skips retrying when we're known-offline so the UI falls back to the
 * persisted (cached) schedule quickly instead of stalling.
 */
async function withRetry<T>(fn: () => Promise<T>, retries = 2): Promise<T> {
  let attempt = 0;
  for (;;) {
    try {
      return await fn();
    } catch (err) {
      const e = err as { isNetworkError?: boolean; status?: number };
      const retryable = !isOffline() && (e.isNetworkError === true || (e.status ?? 0) >= 500);
      if (!retryable || attempt >= retries) throw err;
      await new Promise((r) => setTimeout(r, 600 * 2 ** attempt));
      attempt++;
    }
  }
}

/** GET /profiles/:festivalId with its anonymous meta.pickCounts ({} from a server without it). */
async function fetchProfiles(festivalId: string): Promise<{ profiles: Profile[]; pickCounts: Record<string, number> }> {
  let envelope;
  try {
    envelope = await api.getEnvelope<Profile[]>(`/profiles/${festivalId}`);
  } catch (err) {
    // 403 = signed in but not joined to this festival: no profiles, not an error.
    if ((err as { status?: number }).status === 403) return { profiles: [], pickCounts: {} };
    throw err;
  }
  const { data, meta } = envelope;
  const raw = meta.pickCounts;
  return { profiles: data, pickCounts: raw && typeof raw === 'object' ? (raw as Record<string, number>) : {} };
}
import {
  Festival,
  FestivalSet,
  FestivalDay,
  Stage,
  Profile,
  InterestMark,
  Priority,
  SavePickRequest,
  SaveNoteRequest,
  SaveReminderRequest,
} from '../types';

import { PRIORITY_WEIGHT } from '../utils/priorityOrder';
import { logicalDayIndexAt } from '../utils/nowNext';
import {
  guestInterestIdsToMerge,
  mergeGuestPickMaps,
  newlyConvertedCount,
  planInterestConversion,
} from '../utils/guestPicks';
import { lineupDays } from '../utils/lineup';
import { coverLineup } from '../utils/lineupCover';
import { writeOutcomeOf, type WriteOutcome } from '../utils/writeOutcome';
import { resolveFestivalTimeZone } from '../utils/festivalTime';
import { checkedDayLabel } from '../utils/scheduleFormat';
import { useFestivalUIStore } from './festivalUIStore';
import { useUIStore } from './uiStore';

/** Shape returned by GET /festivals/:id (after envelope unwrap). */
interface FestivalDetailResponse extends Festival {
  stages: Stage[];
  days: (FestivalDay & { label?: string; sets: FestivalSet[] })[];
}

export interface FestivalDataState {
  festivals: Festival[];
  /** Past festivals (archived: kept for good, read-only), newest first. Loaded on demand by the picker; never persisted. */
  archivedFestivals: Festival[];
  /** True once the archived list has loaded, so an empty list reads as empty and not as not-loaded. */
  archivedLoaded: boolean;
  archivedError: string | null;
  /** True while loadArchivedFestivals runs, so a refresh over a cached list can show progress. */
  archivedLoading: boolean;
  /** True once /festivals has answered, even with an empty list. */
  festivalsLoaded: boolean;
  currentFestivalId: string | null;
  currentFestival: Festival | null;
  currentProfile: Profile | null;
  allProfiles: Profile[];
  /**
   * Anonymous per-set pick counts of the other attendees (GET /profiles/:festivalId
   * meta.pickCounts). allProfiles carries picks only for crew mates, so a count
   * of everyone reads this. Empty from an older server: counts degrade to zero.
   */
  pickCounts: Record<string, number>;
  sets: FestivalSet[];
  stages: Stage[];
  days: FestivalDay[];
  isLoading: boolean;
  error: string | null;
  /** True when a festival or profiles refresh failed while schedule data was already loaded; cleared by the next success. Not persisted. */
  refreshFailed: boolean;
  // ── Offline read-cache bookkeeping (persisted) ──────────────────
  // `_festivalCachedAt` is the epoch-ms when the selected festival last loaded
  // successfully — a "synced N ago" freshness chip reads it. `_profilesCachedAt`
  // is when `allProfiles` was last persisted. `_cachedFestivalId` records which
  // festival the persisted `allProfiles` snapshot belongs to, mirroring
  // crewStore._cachedCrewId, so a different festival's crew picks never bleed
  // into the digest/overlap views on a cold offline start.
  _festivalCachedAt: number | null;
  _profilesCachedAt: number | null;
  _cachedFestivalId: string | null;
  // ── Save state (not persisted) ──────────────────────────────────
  // Per-set pick write state for the pending clock and the Retry chip. A sent
  // write deletes its entry; `queued` entries clear when the offline queue drains.
  pickSync: Record<string, PickSyncEntry>;
  /** Profile writes (picks/notes/reminders) currently awaiting their PUT. */
  savesInFlight: number;
  /**
   * Per set, the texts the last note save was typed over, then its own. While a write is unsent the server may hold
   * any of them, so the next save names them all. Not persisted: the offline queue keeps those of a queued save.
   */
  noteBases: Record<string, string[]>;
  /** Epoch-ms of the last profile write the server acknowledged. */
  lastSavedAt: number | null;
  /**
   * A signed-out guest's picks, per festival id then set id. Persisted, so they
   * survive a restart. Not a fake profile: notes, reminders and ratings stay
   * account-only. `mergeGuestPicks` moves them onto the account at sign-in.
   */
  guestPicks: Record<string, Record<string, Priority>>;
  /**
   * A guest's "Interested" marks, per festival id then lineup entry id: the same mark objects a
   * profile holds. Persisted like `guestPicks`. `mergeGuestInterests` sends the open ones at sign-in.
   */
  guestInterests: Record<string, Record<string, InterestMark>>;
  /** Another tab saved the guest maps above, so a signed-in tab carries them but does not show them. Not persisted. */
  guestMapsFromOtherTab: boolean;
}

export interface PickSyncEntry {
  state: 'saving' | 'queued' | 'failed';
  /** The priority this write tried to save (null = clearing the pick). */
  priority: Priority | null;
}

export interface FestivalDataActions {
  loadFestivals: () => Promise<void>;
  /** GET /festivals/past. An old server answers 404: the list stays empty and the picker shows no archive. */
  loadArchivedFestivals: () => Promise<void>;
  selectFestival: (festivalId: string) => Promise<void>;
  loadProfiles: (festivalId: string) => Promise<void>;
  /**
   * Create the signed-in user's profile for a festival (POST /profiles, which
   * is idempotent server-side), then reload profiles so `currentProfile` is set.
   * Concurrent calls for one festival share a single in-flight request.
   * Resolves to the joined profile's id: `currentProfile` stays another
   * festival's if the user switched while the join ran.
   */
  joinFestival: (festivalId: string) => Promise<string>;
  setCurrentProfile: (profile: Profile) => void;
  /**
   * Patch a single profile's picks in place from a realtime socket payload,
   * avoiding a full /profiles refetch on every pick event. Returns false if the
   * profile isn't loaded yet or no picks were provided — the caller should then
   * fall back to a full reload (e.g. a brand-new joiner). It also returns false when the
   * payload says `interestsChanged`: marks never travel in the payload, so a reload reads them.
   * A `picksDelta` patch (crew sockets that opted in) applies to the loaded picks. It returns false, so the caller
   * reloads, when the profile is unloaded or is the own profile, when `prevUpdatedAt` names another version
   * than the loaded one (a cache-restored profile has none), or when the result does not have `picksCount` picks.
   * `notes` apply to the own profile only, and not while a write of this device is unsent: the server joins those.
   */
  applyProfilePatch: (patch: {
    profileId: string;
    picks?: Record<string, Priority>;
    picksDelta?: { set: Record<string, Priority>; remove: string[] };
    prevUpdatedAt?: string;
    picksCount?: number;
    notes?: Record<string, string>;
    updatedAt?: string;
    interestsChanged?: boolean;
  }) => boolean;
  /**
   * Mark or unmark an announced act. Signed in: one add or remove delta to PUT /profiles/:id with its
   * own `interest-<profileId>-<entryId>` clientId, so offline taps on one act collapse to the last
   * one. A guest's mark stays on the device. Clearing a mark never removes picks.
   */
  toggleInterest: (entryId: string) => Promise<void>;
  /**
   * Pick an act that has no set yet, like a set: the priority its picks get when a set covers it, or
   * null to clear the mark. Same clientId as toggleInterest, so offline changes collapse to the last one.
   */
  setInterestPriority: (entryId: string, priority: Priority | null) => Promise<void>;
  /**
   * Send a guest's open marks to the account at sign-in, per festival. Marks on acts that left the
   * lineup are dropped. Concurrent calls share one in-flight promise.
   */
  mergeGuestInterests: () => Promise<void>;
  /**
   * A guest's marks become guest picks when sets cover the act. Runs after a fresh festival load,
   * never on the persisted copy, and drops marks on acts that left the lineup. Signed-in users
   * convert on the server.
   */
  convertGuestInterests: () => void;
  savePick: (request: SavePickRequest) => Promise<void>;
  /**
   * Bulk-apply ONE priority to many sets in a single write (M2 bulk pick
   * helpers). Merges every `setId` into the current profile's picks map and
   * issues exactly ONE `offlinePut` to `/profiles/:id` — never N writes. The
   * body is a pick delta naming only the sets that changed, queued under its own
   * clientId so repeated bulk applies offline replay in order.
   * Offline-native + queued, mirroring savePick's optimistic-then-PUT path.
   * Never DOWNGRADES an existing stronger pick (must > want > maybe): a set
   * already at a higher priority is left untouched; only unpicked sets and
   * weaker picks are written. Resolves to the REAL number of sets changed (0
   * when nothing changed) so callers can report a truthful "Added N" instead of
   * `setIds.length`. A no-op (no write) when nothing actually changes.
   */
  bulkSavePicks: (setIds: string[], priority: Priority) => Promise<number>;
  removePick: (festivalId: string, setId: string) => Promise<void>;
  /** Resolves to 'joined' when the note also changed on another device: the server kept both texts, and so does the store. */
  saveNote: (request: SaveNoteRequest) => Promise<void | 'joined'>;
  saveReminder: (request: SaveReminderRequest) => Promise<void>;
  /** Re-send a failed pick write. No-op when the set has no failed entry. */
  retryPick: (setId: string) => Promise<void>;
  /**
   * Put picks back to `prev` in one write (plan-import undo). An `undefined`
   * value deletes the key. Sent as a delta of just those keys, queued like a
   * bulk write, so an offline import plus undo replay in order.
   */
  restorePicks: (prev: Record<string, Priority | undefined>) => Promise<void>;
  setError: (error: string | null) => void;
  /**
   * Move a guest's picks onto the signed-in account, per festival. No-op without
   * a user or guest picks. Concurrent calls share one in-flight promise.
   */
  mergeGuestPicks: () => Promise<void>;
}

type FestivalDataStore = FestivalDataState & FestivalDataActions;

/** True while a signed-in tab holds what a guest saved in another tab: it is not this account's until the merge. */
function hidesGuestMaps(state: FestivalDataState): boolean {
  return state.guestMapsFromOtherTab && !!useAuthStore.getState().user;
}

/** The picks the current viewer sees: the profile's, else a guest's for this festival. */
export function selectMyPicks(state: FestivalDataState): Record<string, Priority> | null {
  if (state.currentProfile?.picks) return state.currentProfile.picks;
  return hidesGuestMaps(state) ? null : (state.guestPicks[state.currentFestivalId ?? ''] ?? null);
}

/** The interest marks the current viewer sees: the profile's, else a guest's for this festival. */
export function selectMyInterests(state: FestivalDataState): Record<string, InterestMark> | null {
  if (state.currentProfile?.interests) return state.currentProfile.interests;
  return hidesGuestMaps(state) ? null : (state.guestInterests[state.currentFestivalId ?? ''] ?? null);
}

// ── Persisted allProfiles snapshot bounds (F1) ─────────────────────────────
// allProfiles powers crew-overlap / crew-digest / grid-overlap, which render
// EMPTY on a cold offline start unless persisted. We persist a BOUNDED,
// crew-scoped snapshot keyed by `_cachedFestivalId`: only the fields those
// views read ({ id, userId, name, picks }) — never notes/reminders/etag — and
// capped to MAX_CACHED_PROFILES so a large festival can't bloat the blob.
const MAX_CACHED_PROFILES = 60;
// Device-clock slack before a response Date counts as older than now.
const RESPONSE_DATE_SKEW_MS = 2 * 60_000;

/** Strip a profile down to the crew-overlap/digest essentials for persistence. */
function slimProfileForCache(p: Profile): Pick<Profile, 'id' | 'userId' | 'name' | 'picks'> {
  return { id: p.id, userId: p.userId, name: p.name, picks: p.picks };
}

/**
 * Roll back ONLY the map keys a failed mutation touched, re-reading the LATEST
 * currentProfile at catch time rather than restoring a whole-profile snapshot
 * taken before the call. Between an optimistic set() and the catch there is an
 * awaited PUT during which a sibling mutation (another pick/note/reminder write,
 * or an applyProfilePatch socket push) can commit its own change to the SAME
 * currentProfile; a whole-object restore silently erased it. `prev` maps each
 * touched key to its pre-call value — `undefined` means the key did not exist, so
 * it is deleted on rollback. `written` maps each key to the value the call wrote
 * (`undefined` for a removal): a key that no longer holds it has a newer write, so
 * it keeps that value. Restores nothing (only surfaces the error) if the
 * profile is gone at catch time (navigated away / logged out mid-flight).
 */
function rollbackKeys<T>(
  get: () => FestivalDataStore,
  set: (partial: Partial<FestivalDataStore>) => void,
  field: 'picks' | 'notes' | 'reminders' | 'interests',
  prev: Record<string, T | undefined>,
  written: Record<string, T | undefined>,
  message: string | null,
): void {
  const cur = get().currentProfile;
  if (!cur) {
    set({ error: message });
    return;
  }
  const next: Record<string, T> = { ...((cur[field] as Record<string, T> | undefined) ?? {}) };
  for (const key of Object.keys(prev)) {
    if (next[key] !== written[key]) continue;
    const value = prev[key];
    if (value === undefined) delete next[key];
    else next[key] = value;
  }
  set({ currentProfile: { ...cur, [field]: next } as Profile, error: message });
}

// The newest savePick per set that has not failed. Not read from pickSync, because selectFestival empties that
// while a write is in flight.
const newestPickWrite = new Map<string, PickSyncEntry>();

let _lastSelectFestivalId: string | null = null;

// The answer of the last loadProfiles, and the selectFestival call that was the newest when it began. Null when a live
// pick patch arrived while it was out, because the answer may predate that pick.
let _selectSeq = 0;
let _landedProfiles: { selectSeq: number; profiles: Profile[] } | null = null;

// Whose profiles the latest selectFestival fetched: a user id, or 'guest' when it fetched none. A select that
// started before the session was known may or may not have fetched them, so a caller that shares it asks here.
let _lastSelectViewer: { festivalId: string; viewer: string } | null = null;

/** The viewer whose profiles the latest select of `festivalId` loaded, or null if none has reached that point. */
export function selectedViewerFor(festivalId: string): string | null {
  return _lastSelectViewer?.festivalId === festivalId ? _lastSelectViewer.viewer : null;
}

/** True once another festival is selected, so a late answer for `festivalId` is not wanted. No selection is not a switch. */
export function hasLeftFestival(festivalId: string): boolean {
  const { currentFestivalId } = useFestivalDataStore.getState();
  return currentFestivalId !== null && currentFestivalId !== festivalId;
}

// The list requests on the wire. A read whose sign-in ended must not stop the loading state of the guest's list.
let _listLoads = 0;

/** True for a 401 once nobody is signed in: it is about the sign-in that ended, and a guest needs none to read festivals. */
function isEndedSession(err: unknown): boolean {
  return (err as { status?: number } | null)?.status === 401 && !useAuthStore.getState().user;
}

/** What the festival screens show for a failed request. */
function errorText(err: unknown, fallback: string): string | null {
  return isEndedSession(err) ? null : mapErrorToUserMessage(err, fallback);
}

// A guest has no profile and no account: their pick writes stay on the device.
function isGuestWrite(get: () => FestivalDataStore): boolean {
  return !get().currentProfile && !useAuthStore.getState().user;
}

// Guest unpicks per festival. The persisted snapshot hydrates after the first taps, and
// its merge drops these ids so a removed pick does not come back. The merge clears the map.
const guestUnpicked = new Map<string, Set<string>>();

export function clearGuestUnpicked(): void {
  guestUnpicked.clear();
}

/** Store one festival's guest picks; an empty map removes the festival entry. */
function setGuestFestivalPicks(
  get: () => FestivalDataStore,
  set: (partial: Partial<FestivalDataStore>) => void,
  festivalId: string,
  picks: Record<string, Priority>,
): void {
  const { [festivalId]: old = {}, ...others } = get().guestPicks;
  for (const setId of Object.keys(picks)) guestUnpicked.get(festivalId)?.delete(setId);
  const removed = Object.keys(old).filter((setId) => !(setId in picks));
  if (removed.length > 0) guestUnpicked.set(festivalId, new Set([...(guestUnpicked.get(festivalId) ?? []), ...removed]));
  set({ guestPicks: Object.keys(picks).length > 0 ? { ...others, [festivalId]: picks } : others });
}

/** Store one festival's guest marks; an empty map removes the festival entry. */
function setGuestFestivalInterests(
  get: () => FestivalDataStore,
  set: (partial: Partial<FestivalDataStore>) => void,
  festivalId: string,
  marks: Record<string, InterestMark>,
): void {
  const { [festivalId]: _old, ...others } = get().guestInterests;
  set({ guestInterests: Object.keys(marks).length > 0 ? { ...others, [festivalId]: marks } : others });
}

/**
 * The guest map without the entries of one festival that a merge sent. An entry that another tab added or
 * changed while the merge was in flight stays for the next one. Compared by value: that tab's maps are copies.
 */
function withoutSent<T>(maps: Record<string, Record<string, T>>, festivalId: string, sent: Record<string, T>) {
  const { [festivalId]: now = {}, ...others } = maps;
  const left = Object.entries(now).filter(([id, value]) => JSON.stringify(value) !== JSON.stringify(sent[id]));
  return left.length > 0 ? { ...others, [festivalId]: Object.fromEntries(left) } : others;
}

/** What one mark write does: the optimistic mark (undefined removes it) and the PUT body. */
type InterestWrite = { mark: InterestMark | undefined; body: Record<string, unknown> };

/**
 * One mark write: on the device for a guest, else optimistic plus a delta PUT. Each act has its own
 * clientId, so queued offline writes on one act collapse to the last one. A failure rolls the mark back.
 */
async function writeInterest(
  get: () => FestivalDataStore,
  set: (partial: Partial<FestivalDataStore>) => void,
  entryId: string,
  plan: (prev: InterestMark | undefined) => InterestWrite,
): Promise<void> {
  if (isGuestWrite(get)) {
    const festivalId = guestFestivalKey(get().currentFestivalId);
    const next = { ...(get().guestInterests[festivalId] ?? {}) };
    const { mark } = plan(next[entryId]);
    if (mark) next[entryId] = mark;
    else delete next[entryId];
    setGuestFestivalInterests(get, set, festivalId, next);
    return;
  }
  if (!get().currentProfile) {
    try {
      await joinBeforeWrite(get, get().currentFestivalId);
    } catch (err) {
      set({ error: errorText(err, 'Failed to save your mark') });
      throw err;
    }
  }
  // Snapshot only the one key this call owns (see rollbackKeys).
  const prevMark = get().currentProfile?.interests?.[entryId];
  let writtenMark: InterestMark | undefined;
  set({ error: null });
  try {
    const { currentProfile } = get();
    if (!currentProfile) {
      throw new Error('No active profile -- select a festival first');
    }
    const { mark, body } = plan(currentProfile.interests?.[entryId]);
    writtenMark = mark;
    const interests = { ...(currentProfile.interests ?? {}) };
    if (mark) interests[entryId] = mark;
    else delete interests[entryId];
    // Optimistic, so the control fills at once even offline (the PUT is then queued).
    set({ currentProfile: { ...currentProfile, interests } });
    await trackedPut(get, set, `/profiles/${currentProfile.id}`, body, `interest-${currentProfile.id}-${entryId}`);
  } catch (err) {
    const message = errorText(err, 'Failed to save your mark');
    rollbackKeys(get, set, 'interests', { [entryId]: prevMark }, { [entryId]: writtenMark }, message);
    throw err;
  }
}

/** The count for the "now have sets" toast, in the wording the plan fixes. */
function showConvertedToast(count: number): void {
  if (count <= 0) return;
  const acts = count === 1 ? '1 act you marked now has a set' : `${count} acts you marked now have sets`;
  useUIStore.getState().showToast(`${acts}. We added ${count === 1 ? 'it' : 'them'} to your picks.`, { kind: 'success' });
}

function guestFestivalKey(festivalId: string | null | undefined): string {
  if (!festivalId) throw new Error('Choose a festival first');
  return festivalId;
}

let guestMergeInFlight: Promise<void> | null = null;
let guestInterestMergeInFlight: Promise<void> | null = null;

/** interestAdd takes at most 50 ids per request. */
const INTEREST_BATCH = 50;

/** The server's MAX_PICKS, as a cap for converting a guest's marks (a guest has no account limit to read). */
const GUEST_MAX_PICKS = 500;

// One in-flight join per festival, so two quick taps send one POST (the
// profile-join rate limit is 10 a minute).
const _joinsInFlight = new Map<string, Promise<string>>();

const profileJoinClientId = (festivalId: string): string => `POST:/profiles:join-${festivalId}`;

/**
 * Create the missing profile before a profile write. A signed-in user on the
 * selected festival joins it; anyone else gets the usual error. Callers skip
 * it when a profile exists, so the optimistic update stays synchronous.
 * If the user switched festivals meanwhile, `currentProfile` is not the joined
 * one: the write goes to `writeAfterLeaving` with the joined profile's id, or
 * fails here. Resolves to true when `writeAfterLeaving` did the write.
 */
async function joinBeforeWrite(
  get: () => FestivalDataStore,
  festivalId: string | null,
  writeAfterLeaving?: (profileId: string) => Promise<unknown>,
): Promise<boolean> {
  if (!canJoin(get, festivalId)) {
    throw new Error('No active profile -- select a festival first');
  }
  const profileId = await get().joinFestival(festivalId);
  if (!hasLeftFestival(festivalId)) return false;
  if (!writeAfterLeaving) throw new Error('You switched festivals before this saved. Go back and try again.');
  await writeAfterLeaving(profileId);
  return true;
}

/** A signed-in user may join only the selected festival. */
function canJoin(get: () => FestivalDataStore, festivalId: string | null): festivalId is string {
  return !!useAuthStore.getState().user && !!festivalId && festivalId === get().currentFestivalId;
}

/** Every text the server may hold for this note without another device having written it, the oldest first. */
function noteBasesOf(state: FestivalDataStore, setId: string, typedOver: string[]): string[] {
  const unsent = useUIStore.getState().pendingSync > 0 || state.savesInFlight > 0;
  return joinNoteBases(unsent ? (state.noteBases[setId] ?? []) : [], typedOver);
}

/**
 * Send one profile write and track it for the save-state chip: counts it in
 * `savesInFlight` while the PUT runs and stamps `lastSavedAt` on a server ack.
 * `onSent` gets the server's answer, not the synthetic one of a queued write.
 */
async function trackedPut(
  get: () => FestivalDataStore,
  set: (partial: Partial<FestivalDataStore>) => void,
  url: string,
  body: unknown,
  clientId: string,
  onSent?: (answer: unknown) => void,
): Promise<WriteOutcome> {
  set({ savesInFlight: get().savesInFlight + 1 });
  try {
    const answer = await offlinePut(url, body, clientId);
    const outcome = writeOutcomeOf(answer);
    if (outcome === 'sent') {
      set({ lastSavedAt: Date.now() });
      onSent?.(answer);
    }
    return outcome;
  } finally {
    set({ savesInFlight: Math.max(0, get().savesInFlight - 1) });
  }
}

/**
 * The server's own profile, with the local picks/notes/reminders/marks (the full optimistic PUT
 * payload) kept while a write is unsynced. With offline writes still queued, the server profile is
 * pre-drain (stale), so a mid-drain reload (e.g. an AppState foreground return) must not clobber
 * them. The drain's socket event (profile:updated) re-syncs when it lands. A PUT still awaiting
 * its ack (savesInFlight) is the same case: this fetch may predate it. So is a write acknowledged
 * since the fetch started, when lastSavedAt is no longer `savedAtBefore`, its value just before the fetch.
 * `updatedAt` stays local too: it names the version of these maps, and the phone's reminder report relies on it.
 */
function keepUnsyncedEdits(
  server: Profile | null,
  prev: FestivalDataStore,
  savedAtBefore: number | null,
): Profile | null {
  const mayPredateWrite =
    useUIStore.getState().pendingSync > 0 || prev.savesInFlight > 0 || prev.lastSavedAt !== savedAtBefore;
  const local = prev.currentProfile;
  if (!mayPredateWrite || !server || local?.id !== server.id) return server;
  const { picks, notes, reminders, interests, updatedAt } = local;
  return { ...server, picks, notes, reminders, interests, updatedAt };
}

/**
 * Move a set's pick-sync entry from `from` to `to` (undefined deletes it). A
 * no-op when a newer write for the same set already replaced `from`, so an
 * older write that finishes late never hides the newer write's state.
 */
function swapPickSync(
  get: () => FestivalDataStore,
  set: (partial: Partial<FestivalDataStore>) => void,
  setId: string,
  from: PickSyncEntry,
  to: PickSyncEntry | undefined,
): void {
  const cur = get().pickSync;
  if (cur[setId] !== from) return;
  const next = { ...cur };
  if (to) next[setId] = to;
  else delete next[setId];
  set({ pickSync: next });
}

/**
 * A dropped pick takes its reminder with it, so an unpicked set never fires a
 * reminder. A separate write (not one combined PUT) keeps each map on its own
 * offline clientId, so a later edit of one replaces only that one in the queue.
 */
async function clearReminderAfterPick(get: () => FestivalDataStore, festivalId: string, setId: string): Promise<void> {
  if (get().currentProfile?.reminders?.[setId] == null) return;
  try {
    await get().saveReminder({ festivalId, setId, minutes: null });
  } catch (_) {
    // The pick did save. saveReminder already rolled back its key and set `error`.
  }
}

/**
 * Load the festival's remembered filters into the UI store. Called with cached
 * data too (rehydrate, the start of selectFestival), so an offline or slow cold
 * start shows and saves the remembered filters before any fetch returns.
 */
function restoreUIForFestival(
  festivalId: string,
  festival: Festival | null,
  stages: Stage[],
  days: FestivalDay[],
): void {
  const liveIdx = logicalDayIndexAt(days, Date.now(), resolveFestivalTimeZone(festival));
  useFestivalUIStore.getState().restoreForFestival(festivalId, {
    stageIds: stages.map((s) => s.id),
    dayCount: days.length,
    todayIdx: liveIdx ?? 0,
    isLive: liveIdx != null,
  });
}

/** App resume / tab focus: move the day tab to today if the user has not picked a day lately. No fetch. */
export function followTodayOnResume(): void {
  const { currentFestival: f, stages, days } = useFestivalDataStore.getState();
  if (f && days.length > 0) restoreUIForFestival(f.id, f, stages, days);
}

/** A write to the archived festival on screen fails here, before an optimistic update, with the message the server would send. */
function refuseIfArchived(get: () => FestivalDataStore): void {
  if (isFestivalArchived(get().currentFestival)) throw festivalArchivedError();
}

const festivalDataStore: StateCreator<FestivalDataStore> = (set, get) => ({
  festivals: [],
  archivedFestivals: [],
  archivedLoaded: false,
  archivedError: null,
  archivedLoading: false,
  festivalsLoaded: false,
  currentFestivalId: null,
  currentFestival: null,
  currentProfile: null,
  allProfiles: [],
  pickCounts: {},
  sets: [],
  stages: [],
  days: [],
  isLoading: false,
  error: null,
  refreshFailed: false,
  _festivalCachedAt: null,
  _profilesCachedAt: null,
  _cachedFestivalId: null,
  pickSync: {},
  savesInFlight: 0,
  noteBases: {},
  lastSavedAt: null,
  guestPicks: {},
  guestInterests: {},
  guestMapsFromOtherTab: false,

  loadFestivals: async () => {
    set({ isLoading: true, error: null });
    _listLoads += 1;
    try {
      const festivals = await withRetry(() => api.get<Festival[]>('/festivals'));
      // A 200 with a null/non-array body (misbehaving proxy) must fail here, not crash consumers.
      if (!Array.isArray(festivals)) throw new Error("Couldn't load festivals");
      set({ festivals, isLoading: false, festivalsLoaded: true });
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to load festivals');
      set({ error: message, isLoading: false });
      throw err;
    } finally {
      _listLoads -= 1;
    }
  },

  loadArchivedFestivals: async () => {
    set({ archivedError: null, archivedLoading: true });
    try {
      const archived = await withRetry(() => api.get<Festival[]>('/festivals/past'));
      if (!Array.isArray(archived)) throw new Error("Couldn't load past festivals");
      set({ archivedFestivals: archived, archivedLoaded: true, archivedLoading: false });
    } catch (err) {
      // A server from before archiving has no /festivals/past (404): there is nothing archived to show.
      if ((err as { status?: number }).status === 404) {
        set({ archivedFestivals: [], archivedLoaded: true, archivedLoading: false });
        return;
      }
      set({ archivedError: mapErrorToUserMessage(err, "Couldn't load past festivals. Try again."), archivedLoading: false });
      throw err;
    }
  },

  // FIX: Single GET /festivals/:id returns stages + days (with nested sets).
  //      Profiles come from GET /profiles/:festivalId (separate endpoint).
  //      Removed 3 phantom sub-resource fetches (/sets, /stages, /days).
  selectFestival: async (festivalId: string) => {
    _lastSelectFestivalId = festivalId;
    const selectSeq = ++_selectSeq;
    const cached = get();
    if (cached.currentFestival?.id === festivalId && cached.days.length > 0) {
      restoreUIForFestival(festivalId, cached.currentFestival, cached.stages, cached.days);
    }
    set({ isLoading: true, error: null, currentFestivalId: festivalId });
    try {
      // Festival detail is public; profiles require auth (401 for guests).
      let responseDate = null as string | null;
      const before = get();
      const viewerAtStart = useAuthStore.getState().user?.id;
      let detailTries = 0;
      const detailRead = withRetry(() => {
        detailTries += 1;
        return api.get<FestivalDetailResponse>(`/festivals/${festivalId}`, {
          onResponse: (res) => {
            responseDate = res.headers.get('Date');
          },
        });
      });
      // Neither request needs the other's answer, so a signed-in load sends both at once.
      const earlyProfiles = viewerAtStart ? fetchProfiles(festivalId) : null;
      // Its failure counts where it is awaited below; a failed festival read never gets there.
      earlyProfiles?.catch(() => {});
      const detail = await detailRead;
      const viewerId = useAuthStore.getState().user?.id;
      // Logged out or another user by now: the answer is not wanted (see the same check after the profiles).
      if (viewerAtStart && viewerId !== viewerAtStart) {
        if (_lastSelectFestivalId === festivalId) set({ isLoading: _listLoads > 0 });
        return;
      }
      let profiles: Profile[] = [];
      let pickCounts: Record<string, number> | null = null;
      let profilesFetchFailed = false;
      let savedAtBefore = before.lastSavedAt;
      let usedLanded = false;
      _lastSelectViewer = { festivalId, viewer: viewerId ?? 'guest' };
      if (viewerId) {
        try {
          // After a retried festival read the early answer is seconds old, or failed in the same outage.
          let read = detailTries === 1 ? await earlyProfiles : null;
          const latest = get();
          // A loadProfiles that began after this load and is still in the store untouched is at least as new.
          usedLanded =
            detailTries === 1 &&
            latest._cachedFestivalId === festivalId &&
            _landedProfiles?.selectSeq === selectSeq &&
            _landedProfiles.profiles === latest.allProfiles;
          if (usedLanded) read = { profiles: latest.allProfiles, pickCounts: latest.pickCounts };
          // A join, another profile read or a live pick patch landed since: the early answer may predate it.
          else if (latest.currentProfile?.id !== before.currentProfile?.id || latest.allProfiles !== before.allProfiles) read = null;
          const stillWanted = _lastSelectFestivalId === festivalId && useAuthStore.getState().user?.id === viewerId;
          if (!read && stillWanted) {
            savedAtBefore = get().lastSavedAt;
            read = await fetchProfiles(festivalId);
          }
          if (read) ({ profiles, pickCounts } = read);
        } catch (err) {
          // Offline (the /profiles endpoint is not service-worker-cached) or a
          // session blip. Don't trust the empty list — see currentProfile below.
          console.warn('festival load: profiles fetch failed; keeping cached profiles', festivalId, err);
          profilesFetchFailed = true;
        }
      }

      const { stages, days: rawDays, ...festival } = detail;

      // Flatten sets out of days[].sets, adding dayIndex + date from parent day
      const sets: FestivalSet[] = rawDays.flatMap((day, dayIdx) =>
        (day.sets ?? []).map((s) => ({ ...s, dayIndex: dayIdx, date: day.date })),
      );

      // Strip nested sets from day objects for the days[] store field. Every screen names a day by this
      // label, so a weekday that contradicts the date is corrected here, once.
      const days: FestivalDay[] = rawDays.map(({ sets: _sets, ...day }, idx) => ({
        ...day,
        label: day.label && checkedDayLabel(day),
        dayIndex: idx,
      }));

      // Find the current user's profile from the loaded profiles. When the
      // profiles fetch failed (offline — /festivals is SW-cached but /profiles is
      // not), DON'T clobber the persisted profile: keep it if it belongs to this
      // festival so the user can still see and make picks with no signal. Same
      // for allProfiles (crew-scoped pick views) — preserve the persisted list.
      const userId = useAuthStore.getState().user?.id;
      const fetchedProfile = userId ? profiles.find((p) => p.userId === userId) || null : null;
      const prevState = get();
      // loadProfiles already merged its answer with the local edits. An offline join since then is only in the store.
      const currentProfile = usedLanded
        ? prevState.currentProfile
        : (keepUnsyncedEdits(fetchedProfile, prevState, savedAtBefore) ??
          (profilesFetchFailed && prevState.currentProfile?.festivalId === festivalId ? prevState.currentProfile : null));
      // Offline-preserve: when the /profiles fetch failed (offline / session blip)
      // keep the in-memory or rehydrated crew profiles INSTEAD of an empty list —
      // but only when they belong to THIS festival (staleness guard, mirroring
      // crewStore._cachedCrewId). A persisted snapshot from another festival must
      // never bleed into overlap/digest views.
      const preservedAllProfiles =
        profilesFetchFailed && profiles.length === 0 && prevState._cachedFestivalId === festivalId
          ? prevState.allProfiles
          : profiles;
      // Stamp the profiles cache time only when we actually hold a fresh list;
      // a preserved (stale) list keeps its prior timestamp so freshness UI stays honest.
      const profilesAreFresh = !(profilesFetchFailed && profiles.length === 0);

      // Superseded by another festival: the answer is not wanted, and the load state belongs to the newer call.
      if (_lastSelectFestivalId !== festivalId) return;
      // The session ended while the requests were out: the answer is not wanted either.
      if (viewerId && useAuthStore.getState().user?.id !== viewerId) {
        set({ isLoading: _listLoads > 0 });
        return;
      }

      // The festival GET is answered by the web service worker (StaleWhileRevalidate), so a 200
      // is not proof of a fresh fetch, online or off. A cached response keeps the Date header of the
      // server reply it stored: stamp that, so the label shows the real age. Without a usable Date,
      // fall back to the offline signal: offline never stamps fresh, and the previous stamp only
      // carries over when it belongs to this same festival.
      const servedOffline = isOffline() || (typeof navigator !== 'undefined' && navigator.onLine === false);
      const now = Date.now();
      const serverMs = responseDate ? Date.parse(responseDate) : NaN;
      let festivalCachedAt: number | null;
      if (Number.isFinite(serverMs)) {
        // Inside the skew window a fresh reply from a slightly-off device clock still reads "just now".
        festivalCachedAt = now - serverMs > RESPONSE_DATE_SKEW_MS ? serverMs : now;
      } else if (servedOffline) {
        festivalCachedAt = prevState.currentFestival?.id === festivalId ? prevState._festivalCachedAt : null;
      } else {
        festivalCachedAt = now;
      }

      set({
        // Re-assert the id alongside the data: an async persist rehydration
        // finishing mid-fetch can overwrite the id set at the top of this
        // action with a stale persisted value (null for a first-time guest),
        // which previously left the store in an inconsistent state and
        // bounced the user back to the festival picker.
        currentFestivalId: festivalId,
        currentFestival: festival,
        sets,
        stages,
        days,
        allProfiles: preservedAllProfiles,
        pickCounts: pickCounts ?? (prevState._cachedFestivalId === festivalId ? prevState.pickCounts : {}),
        currentProfile,
        isLoading: false,
        refreshFailed: profilesFetchFailed && prevState._cachedFestivalId === festivalId,
        _festivalCachedAt: festivalCachedAt,
        _cachedFestivalId: festivalId,
        _profilesCachedAt: profilesAreFresh ? Date.now() : prevState._profilesCachedAt,
        pickSync: {},
      });

      // Restore this festival's remembered filters (a refresh keeps the live ones).
      // The day selector opens on the logical festival day containing now, in the
      // festival zone (01:00 still counts as the night before), else day 0.
      restoreUIForFestival(festivalId, festival, stages, days);

      // A fresh response can show that sets now cover marked acts. A signed-in user's marks converted
      // on the server, a guest's convert here, and neither runs on the persisted copy.
      if (prevState.currentProfile?.id === currentProfile?.id) {
        showConvertedToast(newlyConvertedCount(prevState.currentProfile?.interests, currentProfile?.interests));
      }
      if (!useAuthStore.getState().user) get().convertGuestInterests();
    } catch (err) {
      // A superseded call leaves the newer selection's id, error and load state alone.
      if (_lastSelectFestivalId !== festivalId) throw err;
      const message = mapErrorToUserMessage(err, 'Failed to load festival');
      // Point the id back at the festival whose data is still loaded, so the id
      // and the data agree. With no data loaded (cold offline start), keep the
      // requested id so the next attempt retries it.
      const currentFestivalId = get().currentFestival?.id ?? festivalId;
      set({ error: message, isLoading: false, currentFestivalId, refreshFailed: get().sets.length > 0 });
      throw err;
    }
  },

  // FIX: profiles endpoint is GET /profiles/:festivalId, not /festivals/:id/profiles
  loadProfiles: async (festivalId: string) => {
    set({ isLoading: true, error: null });
    try {
      const { lastSavedAt: savedAtBefore, allProfiles: profilesBefore } = get();
      const selectSeq = _selectSeq;
      const { profiles, pickCounts } = await fetchProfiles(festivalId);
      if (hasLeftFestival(festivalId)) {
        set({ isLoading: false });
        return;
      }
      const userId = useAuthStore.getState().user?.id;
      const serverProfile = userId ? profiles.find((p) => p.userId === userId) || null : null;
      const prevState = get();
      const currentProfile = keepUnsyncedEdits(serverProfile, prevState, savedAtBefore);
      // One toast per reload: marks that turned from open to converted since the last read.
      if (prevState.currentProfile?.id === currentProfile?.id) {
        showConvertedToast(newlyConvertedCount(prevState.currentProfile?.interests, currentProfile?.interests));
      }
      set({
        allProfiles: profiles,
        pickCounts,
        currentProfile,
        isLoading: false,
        refreshFailed: false,
        _profilesCachedAt: Date.now(),
        _cachedFestivalId: festivalId,
      });
      _landedProfiles = prevState.allProfiles === profilesBefore ? { selectSeq, profiles } : null;
    } catch (err) {
      if (hasLeftFestival(festivalId) || isEndedSession(err)) {
        set({ isLoading: _listLoads > 0 });
        throw err;
      }
      const message = mapErrorToUserMessage(err, 'Failed to load profiles');
      set({ error: message, isLoading: false, refreshFailed: get().sets.length > 0 });
      throw err;
    }
  },

  joinFestival: (festivalId: string) => {
    const pending = _joinsInFlight.get(festivalId);
    if (pending) return pending;
    const join = (async () => {
      let joined: { id: string };
      if (isOffline()) {
        let queued = false;
        // Queue the join and stand in a placeholder (id = clientId) so the first pick works offline.
        // Picks PUT to the placeholder; drainQueue rewrites their URLs to the real id on replay.
        joined = await new Promise((resolve, reject) => {
          api.post<{ id: string }>('/profiles', { festivalId }, {
            clientId: profileJoinClientId(festivalId),
            offlineLabel: 'Join festival',
            onOptimisticCreate: (result) => {
              queued = true;
              const userId = useAuthStore.getState().user?.id ?? '';
              const { id } = result as { id: string };
              set({
                currentProfile: {
                  id,
                  userId,
                  festivalId,
                  picks: {},
                  notes: {},
                  updatedAt: new Date().toISOString(),
                },
              });
              // Not after the join is stored: a reload in that time would lose the pick that waits for it.
              resolve({ id });
            },
          }).then(resolve, reject);
        });
        if (queued) return joined.id;
      } else {
        joined = await api.post<{ id: string }>('/profiles', { festivalId });
      }
      await get().loadProfiles(festivalId);
      return joined.id;
    })().finally(() => {
      _joinsInFlight.delete(festivalId);
    });
    _joinsInFlight.set(festivalId, join);
    return join;
  },

  setCurrentProfile: (profile: Profile) => {
    set({ currentProfile: profile });
  },

  applyProfilePatch: ({ profileId, picks: fullPicks, picksDelta, prevUpdatedAt, picksCount, notes, updatedAt, interestsChanged }) => {
    // Marks never travel in the payload (it also reaches crew rooms), so the caller reloads to read them.
    if (interestsChanged || (!fullPicks && !picksDelta)) return false;
    const { allProfiles, currentProfile } = get();
    const idx = allProfiles.findIndex((p) => p.id === profileId);
    if (idx === -1) return false; // not loaded — caller falls back to full reload
    let picks = fullPicks;
    if (picksDelta) {
      // The author is never sent a delta, and the own profile may hold queued writes the delta knows nothing of.
      if (currentProfile?.id === profileId) return false;
      const loaded = allProfiles[idx]!;
      // A cold-start cache blanks updatedAt: picks of unknown age cannot take a delta, so one reload fixes them.
      if (prevUpdatedAt && loaded.updatedAt !== prevUpdatedAt) return false;
      picks = { ...loaded.picks, ...picksDelta.set };
      for (const setId of picksDelta.remove) delete picks[setId];
      if (picksCount !== undefined && Object.keys(picks).length !== picksCount) return false;
    }
    const updated = { ...allProfiles[idx]!, picks: picks!, ...(updatedAt ? { updatedAt } : {}) };
    const next = allProfiles.slice();
    next[idx] = updated;
    const ownNotes = (own: Profile): Record<string, string> => {
      if (!notes || get().savesInFlight > 0 || useUIStore.getState().pendingSync > 0) return own.notes;
      // The server trims a note. Its echo of this device's own save must not eat the space the person types after.
      return Object.fromEntries(
        Object.entries(notes).map(([setId, note]) => [setId, own.notes[setId]?.trim() === note ? own.notes[setId]! : note]),
      );
    };
    set({
      allProfiles: next,
      // Patch the live profile in place: the allProfiles copy lacks (or has stale) notes and
      // reminders, so swapping it in reverted an optimistic reminder when the echo arrived.
      currentProfile: currentProfile && currentProfile.id === profileId ? { ...currentProfile, picks: picks!, notes: ownNotes(currentProfile) } : currentProfile,
    });
    return true;
  },

  // PUT /profiles/:profileId with a pick delta for this one set (see services/pickDeltas.ts).
  savePick: async (request: SavePickRequest) => {
    refuseIfArchived(get);
    if (isGuestWrite(get)) {
      const festivalId = guestFestivalKey(request.festivalId);
      const next = { ...(get().guestPicks[festivalId] ?? {}) };
      if (request.priority) next[request.setId] = request.priority;
      else delete next[request.setId];
      setGuestFestivalPicks(get, set, festivalId, next);
      return;
    }
    const failureText = request.priority ? 'Failed to save pick' : 'Failed to remove pick';
    const putPick = (profileId: string) =>
      trackedPut(
        get,
        set,
        `/profiles/${profileId}`,
        // A null delta removes the pick outright, so the server's guard on converted picks (which
        // reads whole-map writes) does not apply.
        pickDeltaBody({ [request.setId]: request.priority ?? null }),
        `pick-${profileId}-${request.setId}`,
      );
    // Join first: a server profile can already hold picks, so snapshot after it.
    if (!get().currentProfile) {
      try {
        // A delta needs none of the profile's loaded state, so the pick still saves after a festival switch.
        if (await joinBeforeWrite(get, request.festivalId, putPick)) return;
      } catch (err) {
        set({ error: errorText(err, failureText) });
        // A failed join shows the failed-pick chip; its Retry joins again. A guest gets no chip.
        if (canJoin(get, request.festivalId)) {
          set({ pickSync: { ...get().pickSync, [request.setId]: { state: 'failed', priority: request.priority } } });
        }
        throw err;
      }
    }
    // Snapshot only the ONE key this call owns, not the whole profile (see rollbackKeys).
    const prevPriority = get().currentProfile?.picks[request.setId];
    const syncEntry: PickSyncEntry = { state: 'saving', priority: request.priority };
    let started = false;
    set({ error: null });
    try {
      const { currentProfile } = get();
      if (!currentProfile) {
        throw new Error('No active profile -- select a festival first');
      }

      const mergedPicks: Record<string, Priority> = {
        ...currentProfile.picks,
      };
      if (request.priority) {
        mergedPicks[request.setId] = request.priority;
      } else {
        delete mergedPicks[request.setId];
      }

      // Optimistic: update local state BEFORE the network call so the star
      // fills immediately even if we're offline and the real PUT is queued.
      set({
        currentProfile: {
          ...currentProfile,
          picks: mergedPicks,
        },
        pickSync: { ...get().pickSync, [request.setId]: syncEntry },
      });
      started = true;
      newestPickWrite.set(request.setId, syncEntry);

      const outcome = await putPick(currentProfile.id);
      swapPickSync(get, set, request.setId, syncEntry, outcome === 'queued' ? { ...syncEntry, state: 'queued' } : undefined);
    } catch (err) {
      const message = errorText(err, failureText);
      // Roll back ONLY this set's pick against the LATEST state so the UI never
      // shows a pick as saved when the write failed, WITHOUT discarding a
      // concurrent sibling mutation that committed while this PUT was in flight.
      // A newer write owns the pick even when it set the same value again (must, clear, must).
      const newest = newestPickWrite.get(request.setId);
      const superseded = newest !== undefined && newest !== syncEntry;
      if (!superseded) newestPickWrite.delete(request.setId);
      const prev = superseded ? {} : { [request.setId]: prevPriority };
      rollbackKeys(get, set, 'picks', prev, { [request.setId]: request.priority ?? undefined }, message);
      if (started) swapPickSync(get, set, request.setId, syncEntry, { ...syncEntry, state: 'failed' });
      throw err;
    }
    if (!request.priority) await clearReminderAfterPick(get, request.festivalId, request.setId);
  },

  // Bulk pick helper (M2): merge MANY setIds at one priority into the picks map
  // and issue exactly ONE coalesced PUT. Idempotent — if nothing actually
  // changes (all sets already at this priority-or-higher, or no setIds), we skip
  // the write entirely rather than queue a redundant replay. Returns the real
  // count of sets changed so the caller never reports "Added N" on 0 changes.
  bulkSavePicks: async (setIds: string[], priority: Priority): Promise<number> => {
    refuseIfArchived(get);
    if (isGuestWrite(get)) {
      const festivalId = guestFestivalKey(get().currentFestivalId);
      const next = { ...(get().guestPicks[festivalId] ?? {}) };
      let changed = 0;
      for (const setId of setIds) {
        const existing = next[setId];
        if (existing && PRIORITY_WEIGHT[existing] >= PRIORITY_WEIGHT[priority]) continue;
        next[setId] = priority;
        changed += 1;
      }
      if (changed > 0) setGuestFestivalPicks(get, set, festivalId, next);
      return changed;
    }
    if (!get().currentProfile) await joinBeforeWrite(get, get().currentFestivalId);
    // Snapshot only the picks this call actually changes (filled in the loop
    // below), not the whole profile (see rollbackKeys).
    const prevValues: Record<string, Priority | undefined> = {};
    set({ error: null });
    try {
      const { currentProfile } = get();
      if (!currentProfile) {
        throw new Error('No active profile -- select a festival first');
      }

      const basePicks = currentProfile.picks || {};
      const mergedPicks: Record<string, Priority> = { ...basePicks };
      let changed = 0;
      for (const setId of setIds) {
        const existing = mergedPicks[setId];
        // Never DOWNGRADE a stronger existing pick — only set unpicked sets or
        // upgrade a weaker one. Count only the sets we actually change.
        if (existing && PRIORITY_WEIGHT[existing] >= PRIORITY_WEIGHT[priority]) continue;
        prevValues[setId] = existing; // remember only the keys we touch, for rollback
        mergedPicks[setId] = priority;
        changed += 1;
      }

      // Idempotent: nothing to write (empty list, or every set already at this
      // priority-or-higher). Avoids a redundant queued PUT on repeated applies.
      if (changed === 0) return 0;

      // Optimistic: reflect all merged picks locally BEFORE the network call so
      // every star fills immediately even offline (the PUT is then queued).
      set({
        currentProfile: {
          ...currentProfile,
          picks: mergedPicks,
        },
      });

      // ONE write carrying a delta for just the sets this call changed. Each call queues
      // under its own clientId: a shared one would coalesce, and the later delta would
      // replace the earlier one's sets.
      await trackedPut(
        get,
        set,
        `/profiles/${currentProfile.id}`,
        pickDeltaBody(changedPickDeltas(basePicks, mergedPicks)),
        bulkPickClientId(currentProfile.id),
      );
      return changed;
    } catch (err) {
      const message = errorText(err, 'Failed to save picks');
      // Roll back only the picks this call changed, against the latest state.
      const written = Object.fromEntries(Object.keys(prevValues).map((setId) => [setId, priority]));
      rollbackKeys(get, set, 'picks', prevValues, written, message);
      throw err;
    }
  },

  removePick: (festivalId: string, setId: string) => get().savePick({ festivalId, setId, priority: null }),

  // PUT /profiles/:profileId with a note delta for this one set, so another device's notes stay. `noteBases` tells
  // the server which stored texts this one replaces; it keeps any other text beside it.
  saveNote: async (request: SaveNoteRequest) => {
    refuseIfArchived(get);
    let joined = false;
    // Snapshot only this set's note, not the whole profile (see rollbackKeys).
    const prevNote = get().currentProfile?.notes[request.setId];
    set({ error: null });
    try {
      const { currentProfile } = get();
      if (!currentProfile) {
        throw new Error('No active profile -- select a festival first');
      }
      // The server cannot store a crew note and drops its key from a delta, so sending it would report a save.
      if (request.setId.startsWith('crew:')) {
        throw new Error('Crew notes cannot be saved. Write it in your own note instead.');
      }

      const mergedNotes: Record<string, string> = {
        ...currentProfile.notes,
        [request.setId]: request.note,
      };
      const bases = noteBasesOf(get(), request.setId, request.bases ?? [prevNote ?? '']);

      set({
        currentProfile: {
          ...currentProfile,
          notes: mergedNotes,
        },
        noteBases: { ...get().noteBases, [request.setId]: [...bases, request.note] },
      });

      const write = {
        clientId: `set-note-${currentProfile.id}-${request.setId}`,
        url: `/profiles/${currentProfile.id}`,
        body: { noteDeltas: { [request.setId]: request.note }, noteBases: { [request.setId]: bases } },
      };
      try {
        await trackedPut(get, set, write.url, write.body, write.clientId, (answer) => {
          // This was the only unsent write, so the server holds what the store shows.
          if (get().savesInFlight === 1 && useUIStore.getState().pendingSync === 0) set({ noteBases: {} });
          const saved = (answer as Profile | undefined)?.notes?.[request.setId] ?? '';
          const sent = request.note.trim();
          joined = saved.length > sent.length && saved.endsWith(sent);
          const own = get().currentProfile;
          // A newer edit of this note is on its way. Its own answer brings both texts.
          if (!joined || own?.id !== currentProfile.id || own.notes[request.setId] !== request.note) return;
          set({ currentProfile: { ...own, notes: { ...own.notes, [request.setId]: saved } } });
        });
      } catch (err) {
        // The other text is stored and this one is not, so keep it where the person can send it again.
        if ((err as { code?: string } | null)?.code === NOTE_TOO_LONG_CODE) {
          recordFailed({ ...write, method: 'PUT', createdAt: Date.now(), label: `Note: ${request.note}` }, failedSyncReason(err));
        }
        throw err;
      }
      return joined ? 'joined' : undefined;
    } catch (err) {
      const message = errorText(err, 'Failed to save note');
      // Roll back only this set's note against the latest state.
      rollbackKeys(get, set, 'notes', { [request.setId]: prevNote }, { [request.setId]: request.note }, message);
      throw err;
    }
  },

  // PUT /profiles/:profileId with a reminder delta for this one set (mirrors savePick).
  // The reminder backend (scheduler/FCM/DND) is live; this is the write path
  // no client previously exercised. minutes=null clears the set's reminder.
  saveReminder: async (request: SaveReminderRequest) => {
    refuseIfArchived(get);
    if (!get().currentProfile) await joinBeforeWrite(get, request.festivalId);
    // Snapshot only this set's reminder, not the whole profile (see rollbackKeys).
    const prevReminder = get().currentProfile?.reminders?.[request.setId];
    set({ error: null });
    try {
      const { currentProfile } = get();
      if (!currentProfile) {
        throw new Error('No active profile -- select a festival first');
      }

      const mergedReminders: Record<string, number> = {
        ...(currentProfile.reminders || {}),
      };
      if (request.minutes != null) {
        mergedReminders[request.setId] = request.minutes;
      } else {
        delete mergedReminders[request.setId];
      }

      set({
        currentProfile: {
          ...currentProfile,
          reminders: mergedReminders,
        },
      });

      await trackedPut(
        get,
        set,
        `/profiles/${currentProfile.id}`,
        { reminderDeltas: { [request.setId]: request.minutes ?? null } },
        `set-reminder-${currentProfile.id}-${request.setId}`,
      );
    } catch (err) {
      const message = errorText(err, 'Failed to save reminder');
      // Roll back only this set's reminder against the latest state.
      const written = { [request.setId]: request.minutes ?? undefined };
      rollbackKeys(get, set, 'reminders', { [request.setId]: prevReminder }, written, message);
      throw err;
    }
  },

  retryPick: async (setId: string) => {
    const entry = get().pickSync[setId];
    const festivalId = get().currentFestivalId;
    if (entry?.state !== 'failed' || !festivalId) return;
    try {
      await get().savePick({ festivalId, setId, priority: entry.priority });
    } catch (_) {
      // Not silent: savePick marked the entry failed again and set `error`, so the Retry chip stays.
    }
  },

  restorePicks: async (prev: Record<string, Priority | undefined>) => {
    if (isGuestWrite(get)) {
      const festivalId = guestFestivalKey(get().currentFestivalId);
      const next = { ...(get().guestPicks[festivalId] ?? {}) };
      for (const [setId, value] of Object.entries(prev)) {
        if (value === undefined) delete next[setId];
        else next[setId] = value;
      }
      setGuestFestivalPicks(get, set, festivalId, next);
      return;
    }
    // The pre-call value of each key this call changes, for rollback.
    const rollback: Record<string, Priority | undefined> = {};
    set({ error: null });
    try {
      const { currentProfile } = get();
      if (!currentProfile) {
        throw new Error('No active profile -- select a festival first');
      }
      const setIds = Object.keys(prev);
      if (setIds.length === 0) return;

      const mergedPicks: Record<string, Priority> = { ...(currentProfile.picks || {}) };
      for (const setId of setIds) {
        rollback[setId] = mergedPicks[setId];
        const value = prev[setId];
        if (value === undefined) delete mergedPicks[setId];
        else mergedPicks[setId] = value;
      }

      set({ currentProfile: { ...currentProfile, picks: mergedPicks } });

      const deltas = Object.fromEntries(setIds.map((setId) => [setId, prev[setId] ?? null]));
      await trackedPut(
        get,
        set,
        `/profiles/${currentProfile.id}`,
        pickDeltaBody(deltas),
        bulkPickClientId(currentProfile.id),
      );
    } catch (err) {
      const message = errorText(err, 'Failed to restore picks');
      rollbackKeys(get, set, 'picks', rollback, prev, message);
      throw err;
    }
  },

  toggleInterest: (entryId: string) =>
    writeInterest(get, set, entryId, (prev) =>
      prev
        ? { mark: undefined, body: { interestRemove: [entryId] } }
        : { mark: { state: 'open' }, body: { interestAdd: [entryId] } },
    ),

  setInterestPriority: (entryId: string, priority: Priority | null) =>
    writeInterest(get, set, entryId, (prev) =>
      priority === null
        ? { mark: undefined, body: { interestRemove: [entryId] } }
        : { mark: { ...(prev ?? { state: 'open' }), priority }, body: { interestPriority: { [entryId]: priority } } },
    ),

  // Guest-mark merge, run at the end of mergeGuestPicks (so after login, register and each checkSession).
  // Per festival: POST /profiles gets or creates the profile, then the guest's open marks that are still
  // in the lineup and not already on the account go up as interestAdd deltas. A 404 means the festival is
  // gone, so its marks clear. Any other error keeps them for the next sign-in or app start.
  // mergeGuestPicks has already waited for store hydration, so this does not wait again.
  mergeGuestInterests: () => {
    if (guestInterestMergeInFlight) return guestInterestMergeInFlight;
    guestInterestMergeInFlight = (async () => {
      if (!useAuthStore.getState().user) return;
      let mergedCurrent = false;
      for (const festivalId of Object.keys(get().guestInterests)) {
        const guest = get().guestInterests[festivalId];
        if (!guest) continue;
        const dropSent = () => set({ guestInterests: withoutSent(get().guestInterests, festivalId, guest) });
        try {
          const profile = await api.post<Profile>('/profiles', { festivalId }, { _bypassOfflineQueue: true });
          const state = get();
          const lineup =
            festivalId === state.currentFestival?.id && state.currentFestival.lineup
              ? state.currentFestival.lineup
              : ((await api.get<FestivalDetailResponse>(`/festivals/${festivalId}`)).lineup ?? []);
          const ids = guestInterestIdsToMerge(guest, profile.interests, new Set(lineup.map((entry) => entry.id)));
          for (let i = 0; i < ids.length; i += INTEREST_BATCH) {
            const batch = ids.slice(i, i + INTEREST_BATCH);
            const priorities = Object.fromEntries(
              batch.flatMap((id) => (guest[id]?.priority ? [[id, guest[id]!.priority]] : [])),
            );
            await api.put(
              `/profiles/${profile.id}`,
              { interestAdd: batch, ...(Object.keys(priorities).length > 0 ? { interestPriority: priorities } : {}) },
              { clientId: `interest-merge-${profile.id}-${i}`, offlineLabel: 'Update marks' },
            );
          }
          if (ids.length > 0 && festivalId === get().currentFestivalId) mergedCurrent = true;
          dropSent();
        } catch (err) {
          if ((err as { status?: number } | null)?.status === 404) dropSent();
          else console.warn('guest interest merge failed', festivalId, err);
        }
      }
      const currentId = get().currentFestivalId;
      if (mergedCurrent && currentId) await get().loadProfiles(currentId).catch(() => {});
    })().finally(() => {
      guestInterestMergeInFlight = null;
    });
    return guestInterestMergeInFlight;
  },

  convertGuestInterests: () => {
    if (useAuthStore.getState().user) return;
    const { currentFestivalId: festivalId, currentFestival, days, sets, guestInterests, guestPicks } = get();
    const stored = festivalId ? guestInterests[festivalId] : undefined;
    if (!festivalId || !stored || !currentFestival || !Array.isArray(currentFestival.lineup)) return;
    const lineup = currentFestival.lineup;
    // An act that left the lineup takes its mark with it.
    const lineupIds = new Set(lineup.map((entry) => entry.id));
    const marks = Object.fromEntries(Object.entries(stored).filter(([entryId]) => lineupIds.has(entryId)));
    const picks = guestPicks[festivalId] ?? {};
    const plan = planInterestConversion({
      marks,
      picks,
      cover: coverLineup(lineup, lineupDays(days, sets), currentFestival.b2bSeparator || 'b2b'),
      existingSetIds: new Set(sets.map((s) => s.id)),
      maxPicks: GUEST_MAX_PICKS,
      now: new Date().toISOString(),
    });
    const pruned = Object.keys(marks).length !== Object.keys(stored).length;
    if (!plan.changed && !pruned) return;
    if (Object.keys(plan.added).length > 0) setGuestFestivalPicks(get, set, festivalId, { ...picks, ...plan.added });
    setGuestFestivalInterests(get, set, festivalId, plan.marks);
    showConvertedToast(newlyConvertedCount(marks, plan.marks));
  },

  setError: (error: string | null) => {
    set({ error });
  },

  // Guest-pick merge, run after login, register and each successful checkSession.
  // Rules, per festival:
  //  - POST /profiles gets or creates the profile (idempotent) and returns its picks.
  //  - Guest picks on set ids no longer in the festival are dropped: PUT /profiles/:id
  //    rejects the whole map when one id is unknown.
  //  - On a set both picked, the account's pick wins; guest picks only fill gaps.
  //  - One PUT writes the added picks as a delta. It is offline-eligible, so a dropped connection
  //    queues it. Guest picks clear only after the write succeeds or is queued.
  //  - A 404 means the festival is gone, so its guest picks clear. Any other error
  //    keeps them; the next sign-in or app start retries. Nothing drops silently.
  mergeGuestPicks: () => {
    if (guestMergeInFlight) return guestMergeInFlight;
    guestMergeInFlight = (async () => {
      if (!useFestivalDataStore.persist.hasHydrated()) {
        await new Promise<void>((resolve) => {
          const unsub = useFestivalDataStore.persist.onFinishHydration(() => {
            unsub();
            resolve();
          });
        });
      }
      if (!useAuthStore.getState().user) return;
      let mergedCurrent = false;
      for (const festivalId of Object.keys(get().guestPicks)) {
        const guest = get().guestPicks[festivalId];
        if (!guest) continue;
        const dropSent = () => set({ guestPicks: withoutSent(get().guestPicks, festivalId, guest) });
        try {
          const profile = await api.post<Profile>('/profiles', { festivalId }, { _bypassOfflineQueue: true });
          const state = get();
          // currentFestivalId moves before the data does, so only currentFestival says whose sets are loaded.
          const setIds =
            festivalId === state.currentFestival?.id && state.sets.length > 0
              ? state.sets.map((s) => s.id)
              : (await api.get<FestivalDetailResponse>(`/festivals/${festivalId}`)).days.flatMap((d) =>
                  (d.sets ?? []).map((s) => s.id),
                );
          const { merged, added } = mergeGuestPickMaps(profile.picks ?? {}, guest, new Set(setIds));
          if (added > 0) {
            await api.put(
              `/profiles/${profile.id}`,
              // This profile may not be the current one, so the old-server fallback cannot read its
              // picks from the store: carry the whole map in the body (a one-off write at sign-in).
              { ...pickDeltaBody(changedPickDeltas(profile.picks ?? {}, merged)), legacyPicks: merged },
              { clientId: `guest-merge-${profile.id}`, offlineLabel: 'Update picks' },
            );
          }
          if (festivalId === get().currentFestivalId) {
            set({ currentProfile: { ...profile, picks: merged } });
            mergedCurrent = true;
          }
          dropSent();
        } catch (err) {
          if ((err as { status?: number } | null)?.status === 404) dropSent();
          else console.warn('guest pick merge failed', festivalId, err);
        }
      }
      const currentId = get().currentFestivalId;
      if (mergedCurrent && currentId) await get().loadProfiles(currentId).catch(() => {});
      // Marks ride with picks: every sign-in path that merges picks merges marks too.
      await get().mergeGuestInterests().catch(() => {});
    })().finally(() => {
      guestMergeInFlight = null;
    });
    return guestMergeInFlight;
  },
});

// Per-set union so a pick made before hydration keeps the persisted picks of that festival.
function mergeByFestival<T>(persisted: Record<string, Record<string, T>> = {}, current: Record<string, Record<string, T>> = {}) {
  const out = { ...persisted };
  for (const [festivalId, entries] of Object.entries(current)) out[festivalId] = { ...persisted[festivalId], ...entries };
  return out;
}

function withoutGuestUnpicked(picks: Record<string, Record<string, Priority>>) {
  const out = { ...picks };
  for (const [festivalId, setIds] of guestUnpicked) {
    if (!out[festivalId]) continue;
    const kept = Object.fromEntries(Object.entries(out[festivalId]).filter(([id]) => !setIds.has(id)));
    if (Object.keys(kept).length > 0) out[festivalId] = kept;
    else delete out[festivalId];
  }
  guestUnpicked.clear();
  return out;
}

export const useFestivalDataStore = create<FestivalDataStore>()(
  persist(festivalDataStore, {
    name: 'festie-festival',
    storage: skipSameState(createJSONStorage(() => getStorage())),
    // Persist the selected festival's schedule + the user's own profile so a
    // cold start with no signal (the festival condition) renders the cached
    // schedule and picks/reminders instantly; selectFestival revalidates when
    // online.
    //
    // allProfiles IS persisted now (F1) — but as a BOUNDED, crew-scoped, slimmed
    // snapshot ({ id, userId, name, picks }, capped to MAX_CACHED_PROFILES),
    // tagged with `_cachedFestivalId`. Without it crew-overlap / crew-digest /
    // grid-overlap render empty on a cold offline start. The selectFestival
    // staleness guard drops it when it belongs to a different festival, so one
    // festival's picks never bleed into another's views. Required Profile fields
    // not used by those views (notes/reminders/festivalId/updatedAt) are dropped
    // here and backfilled with empties on rehydrate to keep the type valid.
    partialize: reuseUnchanged((state: FestivalDataStore) => ({
      currentFestivalId: state.currentFestivalId,
      currentFestival: state.currentFestival,
      sets: state.sets,
      stages: state.stages,
      days: state.days,
      currentProfile: state.currentProfile,
      allProfiles: state.allProfiles.slice(0, MAX_CACHED_PROFILES).map((p) => ({
        ...slimProfileForCache(p),
        // Backfill the Profile fields the overlap/digest views don't read so the
        // rehydrated array still satisfies Profile[]; revalidated on reconnect.
        festivalId: state._cachedFestivalId ?? '',
        notes: {},
        updatedAt: '',
      })),
      _festivalCachedAt: state._festivalCachedAt,
      _profilesCachedAt: state._profilesCachedAt,
      _cachedFestivalId: state._cachedFestivalId,
      guestPicks: state.guestPicks,
      guestInterests: state.guestInterests,
    })),
    // Hydration-vs-live-state guard: persist rehydrates ASYNCHRONOUSLY (the
    // AsyncStorage read), so a user can start selecting a festival BEFORE
    // hydration lands. The default merge ({...current, ...persisted}) would
    // then clobber the in-flight/just-loaded selection with the stale
    // persisted snapshot (null for a first-time guest) — bouncing the user
    // back to the picker. When the live state already has a selection that
    // the persisted blob doesn't match, keep the live selection.
    merge: (persisted, current) => {
      const p = (persisted ?? {}) as Partial<FestivalDataState>;
      if (current.currentFestivalId && p.currentFestivalId !== current.currentFestivalId) {
        const {
          currentFestivalId: _id,
          currentFestival: _f,
          sets: _s,
          stages: _st,
          days: _d,
          currentProfile: _cp,
          allProfiles: _ap,
          _festivalCachedAt: _fca,
          _profilesCachedAt: _pca,
          _cachedFestivalId: _cfi,
          ...rest
        } = p;
        return {
          ...current,
          ...rest,
          guestPicks: withoutGuestUnpicked(mergeByFestival(p.guestPicks, current.guestPicks)),
          guestInterests: mergeByFestival(p.guestInterests, current.guestInterests),
        };
      }
      return {
        ...current,
        ...p,
        guestPicks: withoutGuestUnpicked(mergeByFestival(p.guestPicks, current.guestPicks)),
        guestInterests: mergeByFestival(p.guestInterests, current.guestInterests),
      };
    },
    // A cached festival renders before any fetch (offline, slow start): restore
    // its remembered filters now so they show and later changes are saved.
    onRehydrateStorage: () => (state) => {
      const f = state?.currentFestival;
      if (f && state.days.length > 0) restoreUIForFestival(f.id, f, state.stages, state.days);
    },
  }),
);

// A write the server refused because the festival is archived (this client loaded it before it was archived):
// show the festival on screen as read-only without a reload. A 409 for another festival (an old invite, a replayed
// offline write) says nothing about the one on screen.
onFestivalArchivedConflict((festivalId) => {
  const festival = useFestivalDataStore.getState().currentFestival;
  if (festival && festival.id === festivalId && !festival.archivedAt) {
    useFestivalDataStore.setState({ currentFestival: { ...festival, archivedAt: new Date().toISOString() } });
  }
});

// A drained offline queue means every queued write was replayed. One that failed
// for good lands in uiStore.failedSync, which the offline banner already shows
// (and which the save-state chip ranks above "Saved").
useUIStore.subscribe((state, prev) => {
  if (!(prev.pendingSync > 0 && state.pendingSync === 0)) return;
  const { pickSync } = useFestivalDataStore.getState();
  const next = Object.fromEntries(Object.entries(pickSync).filter(([, entry]) => entry.state !== 'queued'));
  useFestivalDataStore.setState({ pickSync: next, lastSavedAt: Date.now() });
});

// The old-server fallback in api.ts uses these maps as its base when the queued body has no legacyPicks, then applies the write's own deltas.
registerLocalPicks((profileId, field) => {
  const profile = useFestivalDataStore.getState().currentProfile;
  return profile?.id === profileId ? (profile[field] ?? {}) : null;
});

// Swap the offline join's placeholder for the real profile when the queued POST /profiles replays.
// Picks made meanwhile stay on top: their PUTs were rewritten to the real id and replay next.
registerCreateReconciler((clientId, serverResponse) => {
  if (!clientId.startsWith('POST:/profiles:')) return;
  const realId = extractRealId(serverResponse);
  const placeholder = useFestivalDataStore.getState().currentProfile;
  if (!realId || placeholder?.id !== clientId) return;
  const real = serverResponse as Profile;
  useFestivalDataStore.setState({
    currentProfile: {
      ...real,
      picks: { ...real.picks, ...placeholder.picks },
      notes: { ...real.notes, ...placeholder.notes },
      reminders: { ...real.reminders, ...placeholder.reminders },
    },
  });
});
