/**
 * crewPeople.ts: the one list of people on Find: who stands where in it, and the words of each row. Pure: the clock
 * comes in. Import it by its own path (`@festie/shared/utils/crewPeople`); it is not in the barrel, so the start of the
 * web app never loads it.
 *
 * PRIVACY: a person you blocked has no row, unless they need help; that row then holds the SOS and nothing else. The
 * server sends no status and no position of a person who blocked you, so they read "No signal yet", like anyone who
 * never shared. Hiding their row would tell you about the block.
 */
import { ACTIVE_SOS_COPY, LIVE_LOCATION } from '../constants/config';
import type { CrewMeetingPoint, CrewMember, CrewMemberStatus, PeerLocation, SosEntry, Stage } from '../types/domain';
import { nearestStageId, newestFact } from './crewFaces';
import { sosOrder, walkMinutesTo, walkWords, type Viewer } from './crewLead';
import { isStatusFresh, statusNoteLine } from './crewStatus';
import { selectCrewWhereabouts, type CrewWhereabout } from './dayOf';
import { isRoughSpot } from './guide';
import { guideTargets, type GuidePlace } from './guideTargets';
import { agoWords } from './guideWords';
import { sosSeenLabel } from './liveLocation';

/** Rows shown before "Show all 30". People who need help (an SOS, or a fresh "Lost" status) come on top of these. */
export const PEOPLE_ROWS = 5;

export interface CrewPeopleInput {
  members: ReadonlyArray<CrewMember>;
  statuses: ReadonlyArray<CrewMemberStatus>;
  /** liveLocationStore: peers and lostContact. */
  peers: Readonly<Record<string, PeerLocation>>;
  lostContact: Readonly<Record<string, string>>;
  /** From useActiveSos(). */
  sos: ReadonlyArray<SosEntry>;
  meetingPoints: ReadonlyArray<Pick<CrewMeetingPoint, 'id' | 'label'>>;
  stages: ReadonlyArray<Pick<Stage, 'id' | 'name' | 'latitude' | 'longitude'>>;
  viewer: Viewer;
  selfUserId: string;
  blockedUserIds: ReadonlyArray<string>;
  /** This device has no signal: nothing on the list is live, and nobody has a walk time. */
  offline: boolean;
  /** From useFestivalEnded(crew). The list then stands only while someone shares or needs help. */
  ended: boolean;
  /** True after "Show all": every row. */
  all?: boolean;
  nowMs: number;
}

export interface CrewPerson {
  userId: string;
  /** "You" for your own row. */
  name: string;
  /** The second line. Null when there is nothing to say. For an SOS it holds the walk time too. */
  line: string | null;
  /** The stage they stand at, or stood at when they were last seen. */
  stageId: string | null;
  /** Minutes on foot to a live person or to an SOS. Null when unknown. */
  walkMin: number | null;
  /** Draw the dashed face: this is not where they are now. */
  old: boolean;
  /** Shares a fresh position now. Always false for you and for an SOS. */
  live: boolean;
  /** Their SOS, or null. */
  sos: SosEntry | null;
}

type RowFacts = Omit<CrewPerson, 'userId' | 'name' | 'stageId'>;

/** `9 min ago`. Under a minute reads `1 min ago`, as on the face row. */
const ago = (atMs: number, nowMs: number): string => agoWords(Math.max(60_000, nowMs - atMs || 0));

/**
 * Positions that may be shown: the share runs, and the age is known. isPeerStale() reads an unknown age as fresh, so
 * without this a position of any age could stand here as live. guideTargets() has the same rule.
 */
function shownPeers({ peers, nowMs }: CrewPeopleInput): Record<string, PeerLocation> {
  return Object.fromEntries(
    Object.entries(peers).filter(
      ([, p]) => Number.isFinite(Date.parse(p.serverAt)) && !(p.expiresAt && Date.parse(p.expiresAt) <= nowMs),
    ),
  );
}

/** They asked to be found: the status "Lost — come find me", while it still counts. */
const isLost = (userId: string, { statuses, nowMs }: CrewPeopleInput): boolean =>
  statuses.some((s) => s.user_id === userId && s.status === 'lost' && isStatusFresh(s, nowMs));

/** `Taking a break, 9 min ago`, `On my way, Ferris wheel, by the gate, 2 min ago`. Null without a fresh status. */
function statusLine(w: CrewWhereabout, i: CrewPeopleInput): string | null {
  if (!w.statusLabel) return null;
  const status = i.statuses.find((s) => s.user_id === w.userId);
  // The label joins its two parts with a dot; this list joins with commas. An at-stage label is the stage's own name.
  const label = status?.status === 'at-stage' ? w.statusLabel : w.statusLabel.replace(' · ', ', ');
  return [label, status && statusNoteLine(status), w.statusAt === null ? null : ago(w.statusAt, i.nowMs)].filter(Boolean).join(', ');
}

/** The words of an SOS. An old or rough position says so, because the person may not be there. */
function sosLine(entry: SosEntry, place: GuidePlace | undefined, walkMin: number | null, nowMs: number): string {
  const sent = ago(Date.parse(entry.raisedAt), nowMs);
  if (!place) return `${sent}. ${ACTIVE_SOS_COPY.noLocation}`;
  const old = isOldSpot(place);
  const when = old ? `Location from ${agoWords((place.ageMs ?? 0) + (place.driftMs ?? 0))}` : sent;
  if (walkMin === null) return when;
  return `${when}, ${old || isRoughSpot(place.accuracyM) ? 'about ' : ''}${walkWords(walkMin)}`;
}

/** The position is from before the call, as in guideWords(). */
const isOldSpot = (place: GuidePlace | undefined): boolean => (place?.driftMs ?? 0) > LIVE_LOCATION.FRESH_MS;

function sosRow(entry: SosEntry, place: GuidePlace | undefined, i: CrewPeopleInput): RowFacts {
  if (entry.userId === i.selfUserId) {
    return { line: `${sosSeenLabel(entry)}. ${ago(Date.parse(entry.raisedAt), i.nowMs)}`, walkMin: null, old: false, live: false, sos: entry };
  }
  const walkMin = i.offline ? null : walkMinutesTo(i.viewer, place?.coord ?? null, i.nowMs);
  return { line: sosLine(entry, place, walkMin, i.nowMs), walkMin, old: i.offline || isOldSpot(place), live: false, sos: entry };
}

function friendRow(w: CrewWhereabout, stageName: string | undefined, i: CrewPeopleInput): RowFacts {
  const row = { walkMin: null, old: i.offline, live: false, sos: null };
  const status = statusLine(w, i);
  // A call to be found is never hidden behind a position. The place stands after it.
  const lost = isLost(w.userId, i) ? status : null;
  if (w.live === 'live' && !i.offline) {
    const p = i.peers[w.userId]!;
    const walkMin = walkMinutesTo(i.viewer, { latitude: p.lat, longitude: p.lng }, i.nowMs);
    return { ...row, line: [lost, stageName].filter(Boolean).join(', ') || 'Live now', walkMin, live: true };
  }
  const seenAt = w.liveAt ?? w.lostAt;
  if (seenAt !== null && (!lost || stageName)) {
    const when = ago(seenAt, i.nowMs);
    const seen = i.offline && stageName ? `${stageName}, ${when}` : `Seen ${when}${stageName ? `, by ${stageName}` : ''}`;
    return { ...row, line: lost ? `${lost}. ${seen}` : seen, old: true };
  }
  return { ...row, line: status ?? 'No signal yet', old: i.offline || status === null };
}

/** The last rank that asks for help. Rows up to here are always in view. */
const HELP_RANK = 2;

/** SOS of friends, your SOS, lost, you, live, old position, status, no signal. */
function rank(p: CrewPerson, w: CrewWhereabout, i: CrewPeopleInput): number {
  if (p.userId === i.selfUserId) return p.sos ? 1 : 3;
  if (p.sos) return 0;
  if (isLost(p.userId, i)) return HELP_RANK;
  if (p.live) return 4;
  if (w.liveAt !== null || w.lostAt !== null) return 5;
  return w.statusLabel ? 6 : 7;
}

interface Ranked {
  person: CrewPerson;
  rank: number;
  /** Smaller stands first inside a rank. */
  by: number;
}

function ranked(w: CrewWhereabout, person: CrewPerson, i: CrewPeopleInput): Ranked {
  const at = rank(person, w, i);
  // The walk time, not the metres: rows must not change places with every new GPS position.
  const by = person.sos
    ? -Date.parse(person.sos.raisedAt)
    : at === HELP_RANK
      ? -(w.statusAt ?? 0)
      : person.live
        ? (person.walkMin ?? Number.MAX_VALUE)
        : -(w.liveAt ?? w.lostAt ?? w.statusAt ?? 0);
  return { person, rank: at, by };
}

/** One entry for each person of the list, in no order yet. */
function people(i: CrewPeopleInput): Ranked[] {
  const peers = shownPeers(i);
  const calls = new Map(sosOrder(i.sos, i.selfUserId).map((e) => [e.userId, e]));
  const known = new Set(i.members.map((m) => m.userId));
  // A call from someone the member list does not have yet still needs its row.
  const callers = [...calls.values()].filter((e) => !known.has(e.userId)).map(({ userId, username }) => ({ userId, username }));
  const members = [...i.members, ...callers].filter((m) => calls.has(m.userId) || !i.blockedUserIds.includes(m.userId));

  const reported = selectCrewWhereabouts({ ...i, members, peers, selfUserId: null });
  const others = reported.filter((w) => w.userId !== i.selfUserId);
  if (i.ended && calls.size === 0 && !others.some((w) => w.live || isLost(w.userId, i))) return [];
  // A lost person keeps both facts: the last place is where to start looking.
  const whereabouts = reported.map((w) => (isLost(w.userId, i) ? w : newestFact(w, i.offline)));

  // An SOS stands where it was sent from, never at a live position beside it.
  const spots: Record<string, { lat: number; lng: number }> = { ...peers };
  for (const e of calls.values()) spots[e.userId] = e.position ?? { lat: NaN, lng: NaN };
  const places = new Map(sosPlaces(i).map((p) => [p.key, p]));

  return whereabouts.map((w) => {
    const { userId } = w;
    const call = calls.get(userId);
    const self = userId === i.selfUserId;
    const spot = spots[userId];
    // Without a position in the row there is no stage either: the rail must not show where an older fix was.
    const stageId = self || !spot || (!call && w.liveAt === null) ? null : nearestStageId({ latitude: spot.lat, longitude: spot.lng }, i.stages);
    const stageName = i.stages.find((s) => s.id === stageId)?.name;
    const rest = call
      ? sosRow(call, places.get(`sos:${userId}`), i)
      : self
        ? { line: statusLine(w, i) ?? (i.ended ? null : 'Say where you are'), walkMin: null, old: false, live: false, sos: null }
        : friendRow(w, stageName, i);
    return ranked(w, { userId, name: self ? 'You' : w.name, stageId, ...rest }, i);
  });
}

/** The calls where they were sent from. Without peers here: this row is about the call, and Guide me follows who shares live. */
function sosPlaces({ sos, members, selfUserId, blockedUserIds, nowMs }: CrewPeopleInput): GuidePlace[] {
  return guideTargets({
    sos, members, selfUserId, blockedUserIds, nowMs, stagePins: [], amenityPins: [], zones: [], meetingPoints: [], peers: {}, sets: [], days: [],
  });
}

/**
 * The list of people. `more` is the total for "Show all 30", and 0 when nobody is hidden. It stays the same with `all`,
 * so the button can become "Show fewer".
 */
export function crewPeople(i: CrewPeopleInput): { rows: CrewPerson[]; more: number } {
  const everyone = people(i).sort((a, b) => a.rank - b.rank || a.by - b.by || a.person.name.localeCompare(b.person.name));
  let left = PEOPLE_ROWS;
  const first = everyone.filter((r) => r.rank <= HELP_RANK || left-- > 0);
  return { rows: (i.all ? everyone : first).map((r) => r.person), more: first.length < everyone.length ? everyone.length : 0 };
}
