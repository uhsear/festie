import { api } from './api';
import { MANAGE_PROFILE_COPY } from '../constants/manageActivityCopy';
import { TEAM_EMAIL_PATTERN } from '../constants/manageTeamCopy';
import { FESTIVAL_STATE_WORDS, ORGANIZER_COPY } from '../constants/organizerCopy';
import { festivalStatus, type FestivalStatus } from '../utils/festivalTime';
import { buildFestivalPageUrl } from '../utils/links';
import { formatFestivalDate, formatFestivalDateRange, formatTime, localShortDate } from '../utils/format';
import { describeDeletedFestivals, type ChecklistItem } from '../utils/festivalAdmin';
import type { AdminArtist, AdminArtistRow, ArtistChanges, ArtistMatchResult } from './adminArtists';
import type { ArtistSuggestionChanges } from './adminArtistSuggestions';

// The organizer API behind /manage (routes/manage.ts). A member sees only the festivals of their own organizations.

export type OrgRole = 'owner' | 'editor' | 'viewer';
export type OrgStatus = 'pending' | 'active' | 'suspended';

export interface ManageOrganization {
  id: string;
  name: string;
  role: OrgRole;
  status: OrgStatus;
  verified: boolean;
}

interface ManageMe {
  emailConfirmed: boolean;
  organizations: ManageOrganization[];
}

export interface ManageFestival {
  id: string;
  name: string;
  location: string;
  organizationId: string;
  slug: string | null;
  published: boolean;
  deleted: boolean;
  publishRequestedAt: string | null;
  publishReviewNote: string | null;
  updatedAt: string;
  /** The first and last dated day, as YYYY-MM-DD, or null while no day has a date. Absent on an older server. */
  startDate?: string | null;
  endDate?: string | null;
}

const festivalPath = (id: string) => `/manage/festivals/${encodeURIComponent(id)}`;

export const fetchManageMe = () => api.get<ManageMe>('/manage/me');

export const fetchManageFestivals = () => api.get<ManageFestival[]>('/manage/festivals');

/** After the server refused a festival: the words for a deleted one, or null when it was not deleted or nobody may know. */
export async function fetchDeletedNotice(festivalId: string) {
  try {
    return describeDeletedFestivals((await fetchManageFestivals()).filter((f) => f.id === festivalId));
  } catch (error) {
    console.warn('Could not check if the festival was deleted', error);
    return null;
  }
}

export const createManageFestival = (body: unknown) =>
  api.post<{ id?: string; venueGuessed?: boolean }>('/manage/festivals', body);

export const submitForReview = (id: string) =>
  api.post<{ requestedAt: string; checklist: ChecklistItem[] }>(`${festivalPath(id)}/publish-request`);

export const withdrawReview = (id: string) => api.delete<{ withdrawn: true }>(`${festivalPath(id)}/publish-request`);

type OrganizerFestivalState = 'draft' | 'review' | 'changes' | 'live';

interface OrganizerFestivalStatus {
  /** `live` means published. The gates of Announcements, Interest and Share read it. */
  state: OrganizerFestivalState;
  /** Where a published festival stands against its dates. Absent for the other states. */
  when?: FestivalStatus;
  chip: string;
  /** The one-line status text of plan-v3 5.6. */
  text: string;
}

interface StatusInput {
  published?: boolean;
  publishedAt?: string | null;
  publishRequestedAt?: string | null;
  publishReviewNote?: string | null;
  slug?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  timeZone?: string | null;
}

/**
 * Draft, waiting for review, changes requested or published. A decline clears the request and keeps the note.
 * A festival without dates counts as upcoming. Without a time zone (the festival list has none) the day changes
 * with the clock of the device.
 */
export function organizerFestivalStatus(f: StatusInput, origin?: string, now?: Date): OrganizerFestivalStatus {
  const words = FESTIVAL_STATE_WORDS;
  if (f.published || f.publishedAt) {
    const when = festivalStatus(f, undefined, now) ?? 'upcoming';
    const link = f.slug ? buildFestivalPageUrl(f.slug, origin) : null;
    const lead = when === 'ongoing' ? 'Published, happening now.' : `${words[when]}.`;
    return { state: 'live', when, chip: words[when], text: link ? `${lead} Public page: ${link.replace(/^https?:\/\//, '')}` : lead };
  }
  if (f.publishRequestedAt) {
    const sent = localShortDate(f.publishRequestedAt);
    return { state: 'review', chip: words.review, text: `${words.review}.${sent ? ` Sent ${sent}.` : ''}` };
  }
  if (f.publishReviewNote) {
    return { state: 'changes', chip: words.changes, text: `Festie asked for changes: ${f.publishReviewNote}` };
  }
  return { state: 'draft', chip: words.draft, text: 'Only your team and Festie can see it.' };
}

/** The date line of a festival row: "May 1–2, 2026", or "Dates not set" while no day has a date. */
export const organizerFestivalDates = (f: { startDate?: string | null; endDate?: string | null }) =>
  formatFestivalDateRange(f.startDate, f.endDate) ?? 'Dates not set';

/** The public link of a published festival, or null for a festival without a slug. */
export const organizerPublicLink = (slug: string | null | undefined, origin?: string) =>
  slug ? buildFestivalPageUrl(slug, origin) : null;

/** The message of a 409 FESTIVAL_CHANGED for a member: who saved first, and when (plan-v3 5.9). */
export function describeStaleSave(details: { updatedBy?: unknown; updatedAt?: unknown } | undefined): string {
  const name = typeof details?.updatedBy === 'string' && details.updatedBy ? details.updatedBy : 'Someone';
  const ms = typeof details?.updatedAt === 'string' ? Date.parse(details.updatedAt) : NaN;
  const at = Number.isNaN(ms) ? '' : ` at ${new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
  return `${name} saved this festival${at}. Your changes are still in the form.`;
}

/** Whether a member of this role may use the owner-only actions. The platform admin ("admin") counts as an owner. */
export const isOrgOwner = (role: OrgRole | 'admin' | null | undefined) => role === 'owner' || role === 'admin';
/** Viewers read; editors, owners and the platform admin edit. */
export const canEditOrgFestival = (role: OrgRole | 'admin' | null | undefined) => role === 'editor' || isOrgOwner(role);

// ── The organization: profile, team and storage (plan-v3 5.7, 6.6) ──────────────────────────────

interface TeamMember {
  userId: string;
  /** The person's display name, or null when they set none. An owner also gets `email`. */
  name: string | null;
  email?: string;
  role: OrgRole;
  active: boolean;
  /** A teammate's display name, or "Festie support" for anyone outside the team. */
  addedBy: string;
  createdAt: string;
}

interface TeamInvitation {
  email: string;
  role: OrgRole;
  addedBy: string;
  createdAt: string;
  /** An invitation lapses 90 days after it was added. An expired one cannot be claimed. */
  expiresAt: string;
  expired: boolean;
}

export interface ManageOrganizationDetail {
  id: string;
  name: string;
  displayName: string | null;
  contactEmail: string | null;
  website: string | null;
  kind: 'venue' | 'promoter' | 'other';
  status: OrgStatus;
  verified: boolean;
  role: OrgRole | 'admin';
  members: TeamMember[];
  /** Only an owner receives invitations. */
  pending: TeamInvitation[];
  upload: { usedBytes: number; capBytes: number };
}

interface OrganizationProfilePatch {
  name?: string;
  displayName?: string | null;
  contactEmail?: string | null;
  website?: string | null;
}

const orgPath = (id: string) => `/manage/organizations/${encodeURIComponent(id)}`;

export const fetchManageOrganization = (id: string) => api.get<ManageOrganizationDetail>(orgPath(id));

export const updateManageOrganization = (id: string, patch: OrganizationProfilePatch) =>
  api.put<ManageOrganizationDetail>(orgPath(id), patch);

/** The text fields of the organization profile form. */
type OrganizationProfileForm = Record<keyof OrganizationProfilePatch, string>;

export const profileFormFrom = (org: Pick<ManageOrganizationDetail, keyof OrganizationProfilePatch>): OrganizationProfileForm => ({
  name: org.name,
  displayName: org.displayName ?? '',
  contactEmail: org.contactEmail ?? '',
  website: org.website ?? '',
});

/** The scheme of a full web address ("https:"), or null when the text is not one. */
const urlProtocol = (value: string) => {
  try {
    return new URL(value).protocol;
  } catch {
    return null;
  }
};

/** What is wrong with each profile field, or '' for a good one. The server takes an https website only. */
export function profileErrors(form: OrganizationProfileForm, nameLocked: boolean): OrganizationProfileForm {
  const { errors } = MANAGE_PROFILE_COPY;
  const displayName = form.displayName.trim();
  const contactEmail = form.contactEmail.trim();
  const website = form.website.trim();
  return {
    name: !nameLocked && form.name.trim().length < 2 ? errors.name : '',
    displayName: displayName !== '' && displayName.length < 2 ? errors.displayName : '',
    contactEmail: contactEmail !== '' && !TEAM_EMAIL_PATTERN.test(contactEmail) ? errors.contactEmail : '',
    website: website !== '' && !(website.startsWith('https://') && urlProtocol(website)) ? errors.website : '',
  };
}

/** The save of the profile form: trimmed, with null for a cleared field. */
export const profilePatch = (form: OrganizationProfileForm, nameLocked: boolean): OrganizationProfilePatch => ({
  // A locked name stays out of the save: support may have renamed it since this page loaded.
  ...(nameLocked ? {} : { name: form.name.trim() }),
  displayName: form.displayName.trim() || null,
  contactEmail: form.contactEmail.trim() || null,
  website: form.website.trim() || null,
});

// A member change needs a recent password: run it through withReauth.
export const addManageMember = (id: string, body: { email: string; role: OrgRole }) =>
  api.post<{ kind: 'member' | 'pending'; role: OrgRole; emailed: boolean }>(`${orgPath(id)}/members`, body);

export const changeManageMemberRole = (id: string, userId: string, role: OrgRole) =>
  api.put<{ userId: string; from: OrgRole; role: OrgRole }>(`${orgPath(id)}/members/${encodeURIComponent(userId)}`, { role });

export const removeManageMember = (id: string, userId: string) =>
  api.delete<{ userId: string; role: OrgRole }>(`${orgPath(id)}/members/${encodeURIComponent(userId)}`);

export const removeManageInvitation = (id: string, email: string) =>
  api.delete<{ email: string }>(`${orgPath(id)}/pending-members/${encodeURIComponent(email)}`);

// ── Trust tier: activity and interest counts (plan-v3 phase 3) ──────────────────────────────────

export interface ManageActivityEntry {
  id: string;
  action: string;
  targetType: string;
  targetId: string;
  createdAt: string;
  /** A teammate's display name with the organization, or "Festie support". */
  actor: string;
  /** Present for a teammate's action only. */
  details: Record<string, unknown> | null;
}

export const fetchManageActivity = (id: string, cursor?: string | null) =>
  api.get<ManageActivityEntry[]>(`${orgPath(id)}/audit${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`);

interface ManageEngagement {
  /** False while fewer than `minJoined` people joined the festival. */
  available: boolean;
  minJoined: number;
  minCount: number;
  /** Per set id; a count below `minCount` is null. */
  sets: Record<string, { picks: number | null; reminders: number | null }>;
}

export const fetchManageEngagement = (festivalId: string) => api.get<ManageEngagement>(`${festivalPath(festivalId)}/engagement`);

/** A count the server may hide: "fewer than 5" for null (owner decision 4). */
export const describeEngagementCount = (count: number | null, minCount = 5): string =>
  count === null ? `fewer than ${minCount}` : String(count);

interface EngagementDay {
  label?: string;
  date?: string;
  sets?: Array<{ id?: string; artist?: string; stageId?: string | null; startTime?: string | null }>;
}

/**
 * The rows of the Interest screen. Most-picked first; a hidden count (null) sorts last. Ties go by reminders, then
 * title, so the order holds between loads. A removed set sorts after every real one.
 */
export function rankEngagementSets(
  sets: ManageEngagement['sets'],
  days: EngagementDay[] = [],
  stages: Array<{ id: string; name: string }> = [],
) {
  const copy = ORGANIZER_COPY.interestScreen;
  const stageNames = new Map(stages.map((s) => [s.id, s.name]));
  // The day, stage and start time tell apart the same artist on two days or stages.
  const names = new Map<string, { title: string; detail: string }>();
  for (const day of days) {
    for (const set of day.sets ?? []) {
      if (!set.id) continue;
      names.set(set.id, {
        title: set.artist || copy.unnamedSet,
        detail: [day.label || formatFestivalDate(day.date), stageNames.get(set.stageId ?? ''), formatTime(set.startTime ?? undefined)].filter(Boolean).join(' · '),
      });
    }
  }
  return Object.entries(sets)
    .map(([id, { picks, reminders }]) => ({ id, picks, reminders, ...(names.get(id) ?? { title: copy.removedSet, detail: '' }) }))
    .sort(
      (a, b) =>
        Number(names.has(b.id)) - Number(names.has(a.id)) ||
        (b.picks ?? -1) - (a.picks ?? -1) ||
        (b.reminders ?? -1) - (a.reminders ?? -1) ||
        a.title.localeCompare(b.title) ||
        a.id.localeCompare(b.id),
    );
}

/** The line above a verified organization's save when it would alert people: the count it must confirm. */
export const describeAlertConfirm = (people: number | undefined, runsLeft?: number): string => {
  const who = people === undefined ? 'a small group of people' : people === 1 ? '1 person' : `${people} people`;
  const cap = runsLeft === 0 ? ' This festival has used its alerts for this hour, so Festie will send them after a check.' : '';
  return `This save tells ${who} that a set they picked moved or was removed.${cap}`;
};

/** "12 MB of 200 MB used" for the Members screen. */
export function describeUpload(upload: { usedBytes: number; capBytes: number }): string {
  const mb = (bytes: number) => (bytes < 1024 * 1024 ? '0' : String(Math.round((bytes / (1024 * 1024)) * 10) / 10));
  return `${mb(upload.usedBytes)} MB of ${Math.round(upload.capBytes / (1024 * 1024))} MB used for site-plan images.`;
}

// ── Two editors at once (plan-v3 5.9) ───────────────────────────────────────────────────────────

/**
 * The storage key of the edits a member had in the form when someone else saved first. The edits stay after a
 * sign-out, so the key names the account: the next member on a shared device is never offered them.
 */
export const editBackupKey = (userId: string, festivalId: string) => `festie:manage-edits:${userId}:${festivalId}`;

interface EditBackup {
  savedAt: string;
  form: unknown;
  /** The festival the form was loaded from, so a restore applies only the edits. A backup from an older app has none. */
  base?: unknown;
}

type BackupStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Keeps the form across a reload. Storage that is full or blocked loses the backup and nothing else. */
export function saveEditBackup(storage: BackupStorage, userId: string, festivalId: string, form: unknown, now: Date = new Date(), base?: unknown): boolean {
  try {
    storage.setItem(editBackupKey(userId, festivalId), JSON.stringify({ savedAt: now.toISOString(), form, base } satisfies EditBackup));
    return true;
  } catch {
    return false;
  }
}

export function loadEditBackup(storage: BackupStorage, userId: string, festivalId: string): EditBackup | null {
  try {
    const raw = storage.getItem(editBackupKey(userId, festivalId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<EditBackup>;
    return typeof parsed.savedAt === 'string' && parsed.form && typeof parsed.form === 'object' ? (parsed as EditBackup) : null;
  } catch {
    return null;
  }
}

export function clearEditBackup(storage: BackupStorage, userId: string, festivalId: string): void {
  try {
    storage.removeItem(editBackupKey(userId, festivalId));
  } catch {
    /* storage is blocked: there is nothing to clear */
  }
}

// ── Artists (routes/manage-artists.ts) ───────────────────────────────────────────────────────────
// Reads need any role. Writes need an owner or editor of an organization that is not suspended.

/** A full http(s) address, for an artist link. http passes here because the server turns a known host into https. */
export const isWebAddress = (value: string) => /^https?:$/.test(urlProtocol(value) ?? '');

export interface ManageArtistSuggestion {
  id: string;
  artistId: string;
  artistName: string;
  status: 'pending' | 'accepted' | 'rejected';
  changes: ArtistSuggestionChanges;
  /** The admin's note on the decision. */
  note: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export type ManageArtistUpdateResult =
  | { status: 'saved'; artist: AdminArtist; festivalsUpdated: number; flagged?: boolean }
  | { status: 'suggested'; suggestionId: string; message: string };

export async function searchManageArtists(q: string, limit?: number): Promise<AdminArtistRow[]> {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (limit) params.set('limit', String(limit));
  const qs = params.toString();
  const data = await api.get<{ artists: AdminArtistRow[] }>(`/manage/artists${qs ? `?${qs}` : ''}`);
  return data.artists;
}

export async function matchManageArtists(items: Array<{ name: string; spotify?: string | null }>): Promise<ArtistMatchResult[]> {
  const data = await api.post<{ results: ArtistMatchResult[] }>('/manage/artists/match', { items });
  return data.results;
}

export async function createManageArtist(
  input: { name: string; label?: string; link?: string },
  organizationId?: string,
): Promise<AdminArtist> {
  const data = await api.post<{ artist: AdminArtist }>('/manage/artists', { ...input, organizationId });
  return data.artist;
}

export const updateManageArtist = (id: string, expectedUpdatedAt: string, changes: ArtistChanges, organizationId?: string) =>
  api.patch<ManageArtistUpdateResult>(`/manage/artists/${encodeURIComponent(id)}`, { expectedUpdatedAt, changes, organizationId });

export async function fetchManageArtistSuggestions(): Promise<ManageArtistSuggestion[]> {
  const data = await api.get<{ suggestions: ManageArtistSuggestion[] }>('/manage/artists/suggestions');
  return data.suggestions;
}
