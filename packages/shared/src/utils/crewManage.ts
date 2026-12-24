import { MAX_CREWS_PER_FESTIVAL, MAX_OPEN_POLLS_PER_CREW } from '../constants/config';
import type { Crew, CrewMember, Festival } from '../types/domain';
import { isFestivalArchived } from './festivalArchive';
import { festivalStatus, sortFestivalsForPicker, type FestivalStatus } from './festivalTime';

// Shared crew-management logic and copy. Web and mobile both render these
// strings and decisions, so they stay in one place.

const KEEPS_PICKS = 'Your picks and notes stay with you.';

/** Strings both apps show for crew management. */
export const crewCopy = {
  joined: (crew: string) => `You joined ${crew}`,
  removed: (name: string) => `Removed ${name}`,
  left: (crew: string) => `You left ${crew}`,
  deleted: (crew: string) => `Deleted ${crew}`,
  transferred: (name: string) => `${name} now owns the crew`,
  inviteRegenerated: 'New invite code ready',
  inviteCrewFull: (isOwner: boolean) =>
    isOwner ? 'Crew is full. Remove a member to invite.' : 'Crew is full. Ask the owner to make room.',
  renamed: 'Crew renamed',
  added: (username: string) => `Added ${username}`,
  noUserCalled: (q: string) => `No user called "${q}". Check the spelling.`,
  handOverTitle: (crew: string) => `Who should own ${crew}?`,
  keepsPicks: KEEPS_PICKS,
  handOverBody: `Pick a new owner. Then you leave the crew. ${KEEPS_PICKS}`,
  handOverConfirm: 'Hand over and leave',
  handedOverAndLeft: (crew: string, name: string) => `You left ${crew}. ${name} owns it now.`,
  handOverPartial: (crew: string, name: string) =>
    `${name} now owns ${crew}, but leaving failed. Tap Leave crew to try again.`,
  createFor: (label: string) => `For ${label}`,
  pickFestivalFirst: 'Pick a festival first. A crew belongs to one festival.',
  createHelper: 'You can invite friends next.',
  inviteCardTitle: 'Invite your crew',
  inviteCardBody: (crew: string) => `${crew} is just you so far. Share the link and friends join in one tap.`,
  addTotem: 'Add a crew totem',
  totemExplainer: 'A crew totem is the flag or sign you hold up so friends can spot you in the crowd.',
  endPoll: (isSchedule: boolean) =>
    isSchedule
      ? 'Voting stops and everyone sees the result. The winning set becomes a meeting point for the whole crew, and you get a reminder 15 min before.'
      : 'Voting stops and everyone sees the result.',
  pollCap: `Close a poll to start another. A crew can have ${MAX_OPEN_POLLS_PER_CREW} open polls.`,
  deleteOwnedTitle: 'Crews you own',
  deleteOwnedBody: 'Choose who takes over each crew. If you skip this, the member who joined first takes over.',
  newOwnerFor: (crew: string) => `New owner for ${crew}`,
  tabBadgeOpen: (n: number) => `, ${n} open`,
  tabBadgeAttention: ', needs attention',
  badInviteCode: "That code doesn't look right. Codes have 6 letters and numbers.",
  selectFailed: "Couldn't select crew. Try again.",
  activityEmptyTitle: 'No activity yet',
  activityEmptyBody: 'Crew events will appear here as they happen.',
  activityActor: 'Someone',
  deleteSolo: (n: number) =>
    n === 1
      ? "You're the only member of 1 crew. It is deleted with your account after 30 days."
      : `You're the only member of ${n} crews. They are deleted with your account after 30 days.`,
};

/** One display name for a member on every crew surface. */
export const crewMemberLabel = (
  m: { name?: string | null; username?: string | null } | null | undefined,
  fallback = 'Member',
): string => m?.name || m?.username || fallback;

/** The `@username` line under a member's name. Two members can share a display name, so the list shows both; null when they are equal. */
export const crewMemberHandle = (m: { name?: string | null; username?: string | null }): string | null =>
  m.username && m.name && m.name !== m.username ? `@${m.username}` : null;

type LabelledFestival = Pick<Festival, 'name' | 'startDate'> & { id?: string };

const YEAR_IN_NAME = /\b(19|20)\d{2}\b/;
const nameWithoutYear = (name: string): string =>
  name.replace(/\b(19|20)\d{2}\b/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * The one festival label for every crew surface: the plain name, as the header and the picker show it.
 * The start year is added only when another festival in `all` has the same name once years are ignored,
 * so two editions of one festival stay apart.
 */
export function festivalLabel(f: LabelledFestival, all: readonly LabelledFestival[] = []): string {
  if (YEAR_IN_NAME.test(f.name) || !/^\d{4}/.test(f.startDate ?? '')) return f.name;
  const key = nameWithoutYear(f.name);
  const clashes = all.some((other) => other !== f && other.id !== f.id && nameWithoutYear(other.name) === key);
  return clashes ? `${f.name} ${f.startDate.slice(0, 4)}` : f.name;
}

interface CrewFestivalGroup {
  festivalId: string | null;
  /** Null for crews whose festival is not loaded. */
  label: string | null;
  /** 'past' groups render dimmed. */
  status: FestivalStatus | null;
  isCurrent: boolean;
  crews: Crew[];
}

/** The server's reminder day: one settle-up reminder per person per UTC day. */
export const utcDay = (now: Date = new Date()): string => now.toISOString().slice(0, 10);

/** Members this crew's owner-to-be-paid already reminded today, from the crew store's `remindedOn`. */
export function remindedUserIdsToday(
  remindedOn: Record<string, string>,
  crewId: string,
  now: Date = new Date(),
): ReadonlySet<string> {
  const prefix = `${crewId}:`;
  const today = utcDay(now);
  return new Set(
    Object.entries(remindedOn)
      .filter(([key, day]) => key.startsWith(prefix) && day === today)
      .map(([key]) => key.slice(prefix.length)),
  );
}

/** One list to look a crew's festival up in: the active list alone lacks archived festivals. The first of an id wins. */
export function mergeFestivals(
  festivals: Festival[],
  archivedFestivals: Festival[],
  currentFestival: Festival | null | undefined,
): Festival[] {
  const byId = new Map<string, Festival>();
  for (const f of [...festivals, ...archivedFestivals, ...(currentFestival ? [currentFestival] : [])]) {
    if (!byId.has(f.id)) byId.set(f.id, f);
  }
  return [...byId.values()];
}

export function groupCrewsByFestival(
  crews: Crew[],
  festivals: Festival[],
  currentFestivalId: string | null | undefined,
  now: Date = new Date(),
): CrewFestivalGroup[] {
  const known = new Map(festivals.map((f) => [f.id, f]));
  const buckets = new Map<string, Crew[]>();
  const unknown: Crew[] = [];
  for (const crew of crews) {
    if (crew.festivalId && known.has(crew.festivalId)) {
      const list = buckets.get(crew.festivalId) ?? [];
      list.push(crew);
      buckets.set(crew.festivalId, list);
    } else {
      unknown.push(crew);
    }
  }
  const groups = [...buckets].map(([id, list]): CrewFestivalGroup => {
    const festival = known.get(id)!;
    return {
      festivalId: id,
      label: festivalLabel(festival, festivals),
      status: festivalStatus(festival, null, now),
      isCurrent: id === currentFestivalId,
      crews: list,
    };
  });
  // The picker order: upcoming, then undated, then past (most recently ended first).
  const rank = new Map(sortFestivalsForPicker([...buckets.keys()].map((id) => known.get(id)!), now).map((f, i) => [f.id, i]));
  const byRank = (a: CrewFestivalGroup, b: CrewFestivalGroup) => rank.get(a.festivalId!)! - rank.get(b.festivalId!)!;
  // A past current festival is not pinned: it sorts with the other past ones.
  const current = groups.filter((g) => g.isCurrent && g.status !== 'past');
  const rest = groups.filter((g) => !current.includes(g)).sort(byRank);
  const ordered = [...current, ...rest];
  if (unknown.length) {
    ordered.push({ festivalId: null, label: null, status: null, isCurrent: false, crews: unknown });
  }
  return ordered;
}

/**
 * Festivals a new crew can belong to: not past, plus the current one, in picker order.
 * The current festival comes first unless it is past; a past current festival goes last.
 */
export function crewFestivalChoices(
  festivals: Festival[],
  currentFestivalId: string | null | undefined,
  now: Date = new Date(),
): Festival[] {
  const choices = sortFestivalsForPicker(
    festivals.filter((f) => f.id === currentFestivalId || festivalStatus(f, null, now) !== 'past'),
    now,
  );
  const i = choices.findIndex((f) => f.id === currentFestivalId && festivalStatus(f, null, now) !== 'past');
  if (i > 0) choices.unshift(...choices.splice(i, 1));
  return choices;
}

export function crewCapState(
  crews: Crew[],
  festivalId: string | null | undefined,
): { count: number; max: number; atCap: boolean; text: string | null } {
  const max = MAX_CREWS_PER_FESTIVAL;
  const count = festivalId ? crews.filter((c) => !c._optimistic && c.festivalId === festivalId).length : 0;
  const atCap = count >= max;
  if (!festivalId || count === 0) return { count, max, atCap, text: null };
  const text = atCap
    ? `You're in ${max} of ${max} crews for this festival. Leave one to start another.`
    : `${count} of ${max} crews for this festival`;
  return { count, max, atCap, text };
}

/** Whether the create form may submit: a festival is chosen, it is not archived, the cap allows it and the name is filled. */
export function canCreateCrew(
  chosen: Festival | null | undefined,
  cap: { atCap: boolean },
  trimmedName: string,
): boolean {
  return !!chosen && !isFestivalArchived(chosen) && !cap.atCap && trimmedName.length > 0;
}

export function memberCountLabel(count: number, maxMembers?: number | null): string {
  const base = count === 1 ? '1 member' : `${count} members`;
  if (!maxMembers || count < maxMembers - 5) return base;
  if (count >= maxMembers) return `${count} of ${maxMembers} members · full`;
  return `${count} of ${maxMembers} members`;
}

/** Mirrors `countActiveByCrew` in lib/db/stores/polls.ts: closed or past-deadline polls do not count. */
export function openPollState(
  polls: Array<{ closed?: boolean; closes_at?: string | null; closesAt?: string | null }>,
  now: number = Date.now(),
): { open: number; atCap: boolean; text: string | null } {
  const open = polls.filter((p) => {
    if (p.closed) return false;
    const closes = p.closes_at ?? p.closesAt;
    return !closes || new Date(closes).getTime() > now;
  }).length;
  const atCap = open >= MAX_OPEN_POLLS_PER_CREW;
  return { open, atCap, text: atCap ? crewCopy.pollCap : null };
}

/** Same path as the server's `buildAvatarUrl`. Web passes no origin; mobile passes FESTIE_ORIGIN. */
export function memberAvatarUrl(
  m: Pick<CrewMember, 'avatarKey' | 'avatarVersion'>,
  origin = '',
): string | undefined {
  if (!m.avatarKey || !m.avatarVersion) return undefined;
  return `${origin.replace(/\/$/, '')}/uploads/avatars/${encodeURIComponent(m.avatarKey)}.webp?v=${encodeURIComponent(m.avatarVersion)}`;
}

/** The server sends `avatarUrl` as a site-relative path; native Image needs it absolute. */
export function absoluteAvatarUrl(url: string | null | undefined, origin = ''): string | undefined {
  if (!url) return undefined;
  return url.startsWith('/') ? `${origin.replace(/\/$/, '')}${url}` : url;
}

/** Everyone but `selfId`, earliest joiner first. Members without `joinedAt` go last. */
export function handOverCandidates(members: CrewMember[], selfId: string): CrewMember[] {
  return members
    .filter((m) => m.userId !== selfId)
    .map((m, i) => ({ m, i, t: m.joinedAt ? new Date(m.joinedAt).getTime() : Infinity }))
    .sort((a, b) => (a.t === b.t ? a.i - b.i : a.t < b.t ? -1 : 1))
    .map(({ m }) => m);
}

export interface OwnedCrewHandover {
  crew: Crew;
  candidates: CrewMember[];
  defaultOwnerId: string;
}

export function ownedCrewsForDeletion(
  crews: Crew[],
  userId: string,
): { handover: OwnedCrewHandover[]; soloCount: number } {
  const handover: OwnedCrewHandover[] = [];
  let soloCount = 0;
  for (const crew of crews) {
    if (crew.role !== 'owner' && crew.owner !== userId) continue;
    const candidates = handOverCandidates(crew.members ?? [], userId);
    const first = candidates[0];
    if (!first) soloCount += 1;
    else handover.push({ crew, candidates, defaultOwnerId: first.userId });
  }
  return { handover, soloCount };
}
