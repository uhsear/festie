// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Admin artist routes (/admin/artists): the Artists screen and the set editor's picker.
 * An edit changes every festival that lists the artist, past ones too. Shared by web and mobile.
 */

import { api, ApiClientError } from './api';
import { MANAGE_ARTISTS_COPY } from '../constants/manageArtistsCopy';
import { platformLabel } from '../utils/format';

export interface AdminArtist {
  id: string;
  name: string;
  /** The note that tells same-name artists apart. Empty when there is none. */
  label: string;
  links: Record<string, string>;
  photo: string | null;
  genres: string[];
  spotifyId: string | null;
  /** The edit token: send it back as `expectedUpdatedAt`. */
  updatedAt: string;
  /** An artist an organizer created stays unverified until an admin verifies it (POST /admin/artists/:id/verify). */
  verified?: boolean;
  /** The server chose the note ("unnamed 1") because the name and note clashed with an artist the creator could not see. */
  labelAuto?: boolean;
}

export interface AdminArtistRow extends AdminArtist {
  /** Other festivals that list the artist, archived ones left out. */
  alsoOn: number;
  /** Another live artist has the same name. */
  sameName: boolean;
  linkCount: number;
  /** Only in the "Possible duplicates" list: the ids of the artists this one may duplicate. */
  duplicateOf?: string[];
}

export interface ArtistCandidate {
  id: string;
  name: string;
  label: string;
  photo: string | null;
  platforms: string[];
  lastFestival: { id: string; name: string } | null;
}

type ArtistMatchOutcome = 'linked' | 'pick' | 'new';

export interface ArtistMatchResult {
  name: string;
  outcome: ArtistMatchOutcome;
  candidates: ArtistCandidate[];
}

export interface ArtistChanges {
  name?: string;
  label?: string;
  /** One raw link. The server detects the platform from the host and cleans it. */
  addLink?: string;
  /** Platform keys to remove. */
  removeLinks?: string[];
}

interface ArtistImpactFestival {
  id: string;
  name: string;
  published: boolean;
  archived: boolean;
  firstDate: string | null;
}

export interface SpotifyCandidate {
  spotifyId: string;
  spotifyUrl: string;
  name: string;
  imageUrl: string | null;
  followers: number | null;
  genres: string[];
  /** The name equals the artist's name. */
  exact: boolean;
  /** Another artist already holds this Spotify id, for example "Avello (NL)". The candidate cannot be picked. */
  linkedTo: string | null;
}

export interface SpotifyCandidateRow {
  artist: AdminArtistRow;
  candidates: SpotifyCandidate[];
  /** Exactly one candidate has the exact name, no other artist holds it, and no other artist has the name. */
  singleExact: boolean;
}

interface SpotifyCandidatesResult {
  artists: SpotifyCandidateRow[];
  /** Artists without a Spotify link that this run left out. Run it again after the editor links or skips these. */
  notSearched: number;
  /** Artists whose search Spotify refused. They show no candidates: try again. */
  searchFailed: number;
}

type SpotifyPickStatus = 'saved' | 'shared' | 'changed' | 'taken' | 'unavailable' | 'error';

export interface SpotifyPickResult {
  artistId: string;
  status: SpotifyPickStatus;
  message?: string;
  /** `shared`: the other festivals that list the artist, past and archived ones too. */
  alsoOn?: number;
  /** `saved`: the stored artist. `changed`: the current artist. */
  artist?: AdminArtist;
  festivalsUpdated?: number;
}

export interface SpotifyPick {
  artistId: string;
  expectedUpdatedAt: string;
  spotifyId: string;
  /** The number of other festivals the editor confirmed with "Change everywhere". The server counts again under its locks. */
  acceptedAlsoOn?: number;
}

export type MergeSide = 'survivor' | 'loser';

/** Per field, which artist's value the merged artist keeps. A field that is not listed keeps the survivor's. */
export interface ArtistMergePick {
  name?: MergeSide;
  label?: MergeSide;
  photo?: MergeSide;
  genres?: MergeSide;
  /** By platform key. A platform the picked side lacks takes the other side's link. */
  links?: Record<string, MergeSide>;
}

interface ArtistMergeCounts {
  festivals: number;
  sets: number;
  lineupEntries: number;
}

export interface ArtistUse {
  festivals: ArtistImpactFestival[];
  counts: { sets: number; lineupEntries: number };
}

export const ARTIST_CHANGED = 'ARTIST_CHANGED';

export async function listFestivalArtists(festivalId: string): Promise<AdminArtistRow[]> {
  const data = await api.get<{ artists: AdminArtistRow[] }>(`/admin/artists?festivalId=${encodeURIComponent(festivalId)}`);
  return data.artists;
}

export async function searchArtists(query: string): Promise<AdminArtistRow[]> {
  const data = await api.get<{ artists: AdminArtistRow[] }>(`/admin/artists?q=${encodeURIComponent(query)}`);
  return data.artists;
}

/** Matches names (and optional Spotify links) against live artists in one call. */
export async function matchArtists(items: Array<{ name: string; spotify?: string | null }>): Promise<ArtistMatchResult[]> {
  const data = await api.post<{ results: ArtistMatchResult[] }>('/admin/artists/match', { items });
  return data.results;
}

export async function createArtist(input: { name: string; label?: string; link?: string }): Promise<AdminArtist> {
  const data = await api.post<{ artist: AdminArtist }>('/admin/artists', input);
  return data.artist;
}

export async function updateArtist(
  id: string,
  expectedUpdatedAt: string,
  changes: ArtistChanges,
): Promise<{ artist: AdminArtist; festivalsUpdated: number }> {
  return api.patch(`/admin/artists/${encodeURIComponent(id)}`, { expectedUpdatedAt, changes });
}

/** Admin: marks an organizer's artist verified, so other organizers can link it by name. */
export async function verifyArtist(id: string): Promise<AdminArtist> {
  const data = await api.post<{ artist: AdminArtist }>(`/admin/artists/${encodeURIComponent(id)}/verify`, {});
  return data.artist;
}

/** Where the artist plays: the festivals (archived ones marked) and the number of sets and announced-lineup entries. */
export async function getArtistUse(id: string): Promise<ArtistUse> {
  return api.get<ArtistUse>(`/admin/artists/${encodeURIComponent(id)}/impact`);
}

/** Admin, web only: artists that share a name key (they differ by note) or have keys one character apart. */
export async function listDuplicateArtists(): Promise<AdminArtistRow[]> {
  const data = await api.get<{ artists: AdminArtistRow[] }>('/admin/artists?duplicates=true&limit=1000');
  return data.artists;
}

/**
 * Merges `loser` into `survivor`. Needs a recent re-auth: run it through `withReauth`. `acceptedFestivals`
 * is the festival count the editor saw (see `mergeFestivalCount`); the server counts again and refuses a higher one.
 */
export async function mergeArtists(
  survivor: Pick<AdminArtist, 'id' | 'updatedAt'>,
  loser: Pick<AdminArtist, 'id' | 'updatedAt'>,
  options: { pick: ArtistMergePick; acceptedFestivals: number },
): Promise<{ artist: AdminArtist; loserId: string; counts: ArtistMergeCounts }> {
  return api.post(`/admin/artists/${encodeURIComponent(survivor.id)}/merge`, {
    loserId: loser.id,
    survivorUpdatedAt: survivor.updatedAt,
    loserUpdatedAt: loser.updatedAt,
    acceptedFestivals: options.acceptedFestivals,
    pick: options.pick,
  });
}

/** Distinct festivals that list either artist: the count a merge asks the editor to accept. */
export function mergeFestivalCount(a: ArtistUse, b: ArtistUse): number {
  return new Set([...a.festivals, ...b.festivals].map((festival) => festival.id)).size;
}

/** "Moves 4 appearances on 3 festivals from 'A' to 'B'. This cannot be undone. ..." */
export function mergePreviewText(loser: { name: string; label?: string }, survivor: { name: string; label?: string }, use: ArtistUse): string {
  const appearances = use.counts.sets + use.counts.lineupEntries;
  const festivals = use.festivals.length;
  return (
    `Moves ${appearances} ${appearances === 1 ? 'appearance' : 'appearances'} on ${festivals} ${festivals === 1 ? 'festival' : 'festivals'} ` +
    `from '${artistTitle(loser)}' to '${artistTitle(survivor)}'. This cannot be undone. ` +
    'To split them later, re-pick the artist on each set.'
  );
}

/** The top 3 Spotify candidates for each artist on the festival that has no Spotify link, except the `exclude` ids. Writes nothing. */
export function findSpotifyCandidates(festivalId: string, exclude: string[] = []): Promise<SpotifyCandidatesResult> {
  return api.post<SpotifyCandidatesResult>(
    '/admin/artists/spotify-candidates',
    { festivalId, ...(exclude.length > 0 ? { exclude } : {}) },
    { timeoutMs: 120_000 },
  );
}

/** Stores the picks the editor made. Each pick answers on its own row. */
export async function pickSpotifyCandidates(festivalId: string, picks: SpotifyPick[]): Promise<SpotifyPickResult[]> {
  const data = await api.post<{ results: SpotifyPickResult[] }>('/admin/artists/spotify-picks', { festivalId, picks }, { timeoutMs: 120_000 });
  return data.results;
}

export interface SpotifyRefreshResult {
  updated: number;
  skipped: number;
  unavailable: number;
  results: Array<{ artistId: string; status: 'updated' | 'skipped' | 'unavailable' | 'error' }>;
}

/** Fills the photo and genres that linked artists lack, from Spotify. Never replaces what an admin set. */
export function refreshSpotifyDetails(festivalId: string): Promise<SpotifyRefreshResult> {
  return api.post<SpotifyRefreshResult>('/admin/artists/spotify-refresh', { festivalId }, { timeoutMs: 120_000 });
}

interface SpotifyStaleRefreshResult {
  checked: number;
  updated: number;
  unchanged: number;
  unavailable: number;
  failed: number;
  rateLimited: boolean;
}

/** Re-reads the Spotify photo and genres of artists not read for 30 days, up to the server's cap for one call. Run again for the rest. */
export function refreshStaleSpotifyDetails(): Promise<SpotifyStaleRefreshResult> {
  return api.post<SpotifyStaleRefreshResult>('/admin/artists/spotify-refresh-stale', {}, { timeoutMs: 120_000 });
}

/** "1.2M followers". Null when Spotify gave no count. */
export function followersText(followers: number | null): string | null {
  if (followers === null) return null;
  // Pick the unit after rounding to a tenth, so 999,950 reads 1M, not 1000K.
  const short =
    Math.round(followers / 100) >= 10_000
      ? `${+(followers / 1_000_000).toFixed(1)}M`
      : followers >= 1_000
        ? `${+(followers / 1_000).toFixed(1)}K`
        : String(followers);
  return `${short} ${followers === 1 ? 'follower' : 'followers'}`;
}

/** The current artist that the server sent with a 409 ARTIST_CHANGED, or null for any other error. */
export function changedArtistFrom(error: unknown): AdminArtist | null {
  if (!(error instanceof ApiClientError) || error.code !== ARTIST_CHANGED) return null;
  return (error.details?.artist as AdminArtist | undefined) ?? null;
}

/** "Avello is also on 2 festivals, including past ones. Change it everywhere?" */
export function changeEverywhereText(name: string, others: number): string {
  return `${name} is also on ${others} ${others === 1 ? 'festival' : 'festivals'}, including past ones. Change it everywhere?`;
}

/** "Avello (NL)": the name with its note. */
export function artistTitle(artist: { name: string; label?: string }): string {
  return artist.label ? `${artist.name} (${artist.label})` : artist.name;
}

export interface ArtistDraft {
  name: string;
  addLink: string;
  label: string;
  removed: string[];
}

export const emptyArtistDraft = (artist: AdminArtist): ArtistDraft => ({ name: artist.name, addLink: '', label: artist.label, removed: [] });

/** The edit an artist row sends: only what the draft changed. Empty when the draft changes nothing. */
export function artistDraftChanges(artist: AdminArtist, draft: ArtistDraft): ArtistChanges {
  const changes: ArtistChanges = {};
  if (draft.name.trim() && draft.name.trim() !== artist.name) changes.name = draft.name.trim();
  if (draft.addLink.trim()) changes.addLink = draft.addLink.trim();
  if (draft.removed.length > 0) changes.removeLinks = draft.removed;
  if (draft.label.trim() !== artist.label) changes.label = draft.label.trim();
  return changes;
}

/**
 * The draft to keep after a 409 ARTIST_CHANGED: a field nobody typed in takes the fresh value. Otherwise it would
 * differ from the new row and the next save would send the old value back.
 */
export function rebaseArtistDraft<D extends Pick<ArtistDraft, 'name' | 'label'>>(draft: D, before: AdminArtist, fresh: AdminArtist): D {
  // A value that is the same in both versions keeps the space that was just typed after it.
  const follow = (typed: string, old: string, now: string) => (old !== now && typed.trim() === old ? now : typed);
  return { ...draft, name: follow(draft.name, before.name, fresh.name), label: follow(draft.label, before.label, fresh.label) };
}

export const artistDraftHasChanges = (artist: AdminArtist, draft: ArtistDraft) => Object.keys(artistDraftChanges(artist, draft)).length > 0;

/** The draft of one row in an artist list. `base` is the version it was typed on, because the list can bring a newer one. */
export interface HeldArtistDraft extends ArtistDraft {
  base: AdminArtist;
  /** Fields that somebody else changed too, and that no question has named yet. */
  unasked?: ArtistTextField[];
}

/** The held draft on the version of the row that the list shows now. Without a draft, the values of the row. */
export function artistDraftOn(artist: AdminArtist, held: HeldArtistDraft | undefined): ArtistDraft {
  if (!held) return emptyArtistDraft(artist);
  return { ...rebaseArtistDraft(held, held.base, artist), removed: held.removed.filter((platform) => platform in artist.links) };
}

/** The held draft with `patch` typed on the version of the row that the list shows now. */
export function typeInArtistDraft(artist: AdminArtist, held: HeldArtistDraft | undefined, patch: Partial<ArtistDraft>): HeldArtistDraft {
  return { ...artistDraftOn(artist, held), ...patch, base: artist, unasked: held ? unaskedFields(artist, held) : [] };
}

export type ArtistTextField = 'name' | 'label';

/** The fields where a save would replace a value that somebody else set after the text was typed on `before`. */
export function artistDraftClash(draft: Pick<ArtistDraft, ArtistTextField>, before: AdminArtist, fresh: AdminArtist): ArtistTextField[] {
  const sends = artistDraftChanges(fresh, { addLink: '', removed: [], ...draft });
  return (['name', 'label'] as const).filter(
    (field) => before[field] !== fresh[field] && draft[field].trim() !== before[field] && sends[field] !== undefined,
  );
}

const unaskedFields = (artist: AdminArtist, held: HeldArtistDraft): ArtistTextField[] => [
  ...new Set([...(held.unasked ?? []), ...artistDraftClash(held, held.base, artist)]),
];

/** The fields to ask about before a held draft is saved. A field that no longer differs from the row needs no question. */
export function fieldsToAsk(artist: AdminArtist, held: HeldArtistDraft | undefined): ArtistTextField[] {
  if (!held) return [];
  const sends = artistDraftChanges(artist, artistDraftOn(artist, held));
  return unaskedFields(artist, held).filter((field) => sends[field] !== undefined);
}

/** The held drafts after a question named the fields `asked` of `artist`, so the next save replaces them. */
export function askedArtistDraft(drafts: Record<string, HeldArtistDraft>, artist: AdminArtist, asked: ArtistTextField[]) {
  const held = drafts[artist.id];
  if (!held) return drafts;
  const unasked = unaskedFields(artist, held).filter((field) => !asked.includes(field));
  return { ...drafts, [artist.id]: { ...typeInArtistDraft(artist, held, {}), unasked } };
}

/** What to tell a person whose save met a newer version. It names the value that the next save replaces. */
export function artistChangedText(fresh: AdminArtist, clash: ArtistTextField[]): string {
  const copy = MANAGE_ARTISTS_COPY;
  if (clash.length === 0) return copy.changedByOther;
  return copy.changedSameField(clash.map((field) => (field === 'name' ? copy.changedName(fresh.name) : copy.changedNote(fresh.label))).join(' and '));
}

/** The held draft after a save sent `sent` for `artist` and got `fresh` back: only what was typed while the save ran. */
export function settleArtistDraft(artist: AdminArtist, held: HeldArtistDraft, sent: ArtistDraft, fresh: AdminArtist): HeldArtistDraft {
  // A refresh can show this save before its reply. Text typed then is on a newer version than `artist`, so it stays as it is.
  const now = held.base.updatedAt > artist.updatedAt ? held : rebaseArtistDraft(held, held.base, artist);
  return {
    name: now.name === sent.name ? fresh.name : now.name,
    label: now.label === sent.label ? fresh.label : now.label,
    addLink: now.addLink === sent.addLink ? '' : now.addLink,
    removed: now.removed.filter((platform) => !sent.removed.includes(platform)),
    base: fresh,
  };
}

/**
 * For a form that closes after its save: the text typed while the save ran, on the version `saved`, or null when there is
 * none. It does not trim, because a space can be the start of the next word.
 */
export function typedDuringArtistSave<D extends Omit<ArtistDraft, 'removed'>>(row: AdminArtist, typed: D, sent: D, saved: AdminArtist) {
  const { name, label, addLink } = settleArtistDraft(row, { ...typed, removed: [], base: row }, { ...sent, removed: [] }, saved);
  return name !== saved.name || label !== saved.label || addLink !== '' ? { name, label, addLink } : null;
}

/** Whether a held draft has unsaved text, also when a search took its row off the list. */
export const hasArtistEdits = (drafts: Record<string, HeldArtistDraft>, artists: AdminArtist[]) =>
  Object.entries(drafts).some(([id, held]) => {
    const artist = artists.find((a) => a.id === id) ?? held.base;
    return artistDraftHasChanges(artist, artistDraftOn(artist, held));
  });

/** The held drafts without the one of an artist that a merge took away: nobody can find or save it any more. */
export const dropArtistDraft = (drafts: Record<string, HeldArtistDraft>, goneId: string): Record<string, HeldArtistDraft> =>
  Object.fromEntries(Object.entries(drafts).filter(([id]) => id !== goneId));

/** `list` from the server. A row saved here after that list was asked for keeps its newer version. */
export function keepNewerArtists(shown: AdminArtistRow[], list: AdminArtistRow[]): AdminArtistRow[] {
  const known = new Map(shown.map((a) => [a.id, a]));
  return list.map((row) => {
    const now = known.get(row.id);
    return now && now.updatedAt > row.updatedAt ? now : row;
  });
}

/** `list` with `fresh`, the artist a save or a verify returned, unless the list already has a newer version of it. */
export const replaceArtistRow = (list: AdminArtistRow[], fresh: AdminArtist): AdminArtistRow[] =>
  list.map((a) => (a.id !== fresh.id || a.updatedAt > fresh.updatedAt ? a : { ...a, ...fresh }));

/** The two artists in a merge: `this` is the open row, `other` the one picked. */
export type MergeSelection = 'this' | 'other';
export type MergeField = 'name' | 'label' | 'photo' | 'genres' | `link:${string}`;

export interface MergeFieldOption {
  field: MergeField;
  label: string;
  /** What each artist has for the field, as text. */
  this: string;
  other: string;
}

/** The fields where both artists have a value and the values differ. An empty field fills from the other artist on the server. */
export function differingMergeFields(a: AdminArtist, b: AdminArtist): MergeFieldOption[] {
  const out: MergeFieldOption[] = [];
  const add = (field: MergeField, label: string, x: string, y: string) => {
    if (x !== y) out.push({ field, label, this: x, other: y });
  };
  add('name', 'Name', a.name, b.name);
  // A note is never filled from the other artist, so an empty note on one side is also a choice.
  add('label', 'Note', a.label || 'No note', b.label || 'No note');
  if (a.photo && b.photo && a.photo !== b.photo) add('photo', 'Photo', 'This photo', 'That photo');
  const genres = (row: AdminArtist) => row.genres.join(', ');
  if (a.genres.length > 0 && b.genres.length > 0) add('genres', 'Genres', genres(a), genres(b));
  for (const platform of new Set([...Object.keys(a.links), ...Object.keys(b.links)])) {
    const x = a.links[platform];
    const y = b.links[platform];
    if (x && y) add(`link:${platform}`, `${platformLabel(platform)} link`, x, y);
  }
  return out;
}

/** Turns the editor's per-field choices into the server's pick. A field with no choice keeps the survivor's value. */
export function buildMergePick(choice: Partial<Record<MergeField, MergeSelection>>, survivor: MergeSelection): ArtistMergePick {
  const pick: ArtistMergePick = {};
  for (const [field, side] of Object.entries(choice) as Array<[MergeField, MergeSelection]>) {
    const value: MergeSide = side === survivor ? 'survivor' : 'loser';
    if (field.startsWith('link:')) pick.links = { ...pick.links, [field.slice(5)]: value };
    else pick[field as 'name' | 'label' | 'photo' | 'genres'] = value;
  }
  return pick;
}
