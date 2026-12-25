import { LIVE_LOCATION } from '../constants/config';
import type { PeerLocation, SosEntry, Stage } from '../types/domain';
import { etaMinutes, haversineMeters, RECENT_FIX_MS, type Coord } from './geo';
import type { CrewWhereabout } from './dayOf';

/** A member counts as "at" a stage when their fix is this close (metres). */
const FACE_STAGE_RADIUS_M = 200;

export interface CrewFace {
  userId: string;
  name: string;
  /** The stage the member's last fix is at, or null (no fix, or between stages). */
  stageId: string | null;
  /** `4 min walk`, `Seen 12 min ago`, a status line, or `No signal yet`. */
  caption: string;
  sos: boolean;
}

export interface SelectCrewFacesInput {
  whereabouts: ReadonlyArray<CrewWhereabout>;
  peers: Readonly<Record<string, Pick<PeerLocation, 'lat' | 'lng'>>>;
  stages: ReadonlyArray<Pick<Stage, 'id' | 'latitude' | 'longitude'>>;
  /** The viewer's own last fix, used for walk time to a live member. */
  viewer: { coord: Coord | null; at: number | null };
  nowMs: number;
}

/**
 * The newer fact about a person who is not live: a status set after their last position takes its place. The store keeps
 * `lostContact` without a time limit, so an old position would else hide every later status. Offline, nobody is live.
 */
export function newestFact(w: CrewWhereabout, offline = false): CrewWhereabout {
  const seenAt = w.liveAt ?? w.lostAt;
  if ((w.live === 'live' && !offline) || seenAt === null || w.statusAt === null || seenAt >= w.statusAt) return w;
  return { ...w, live: null, liveAt: null, battery: null, lostAt: null };
}

/** The stage this position is at, or null between stages. */
export function nearestStageId(at: Coord, stages: SelectCrewFacesInput['stages']): string | null {
  let best: string | null = null;
  let bestM = FACE_STAGE_RADIUS_M;
  for (const s of stages) {
    if (!Number.isFinite(s.latitude) || !Number.isFinite(s.longitude)) continue;
    const m = haversineMeters(at, { latitude: s.latitude as number, longitude: s.longitude as number });
    if (m <= bestM) {
      best = s.id;
      bestM = m;
    }
  }
  return best;
}

/**
 * The stage a friend's SOS was sent from, for the SOS card. Null for your own, for several at once and for a position
 * from before the call: they may have walked on.
 */
export function sosStageName(
  entries: ReadonlyArray<SosEntry>,
  stages: ReadonlyArray<Pick<Stage, 'id' | 'name' | 'latitude' | 'longitude'>>,
  selfUserId?: string | null,
): string | null {
  const only = entries.length === 1 ? entries[0]! : null;
  const at = only?.position;
  if (!at || only.userId === selfUserId) return null;
  if (!(Date.parse(only.raisedAt) - Date.parse(at.capturedAt) <= LIVE_LOCATION.FRESH_MS)) return null;
  const id = nearestStageId({ latitude: at.lat, longitude: at.lng }, stages);
  return stages.find((s) => s.id === id)?.name ?? null;
}

const minutesAgo = (thenMs: number, nowMs: number) => Math.max(1, Math.floor((nowMs - thenMs) / 60_000));

function captionFor(row: CrewWhereabout, walk: number | null, nowMs: number): string {
  if (row.sos) return 'SOS';
  if (row.live === 'live') return walk !== null ? `${walk} min walk` : 'Live now';
  if (row.live === 'stale' && row.liveAt) return `Seen ${minutesAgo(row.liveAt, nowMs)} min ago`;
  if (row.lostAt) return `Seen ${minutesAgo(row.lostAt, nowMs)} min ago`;
  return row.statusLabel ?? 'No signal yet';
}

/** One face per crewmate, in the order `whereabouts` already ranks them (SOS, live, stale, status). */
export function selectCrewFaces({ whereabouts, peers, stages, viewer, nowMs }: SelectCrewFacesInput): CrewFace[] {
  const viewerRecent = viewer.coord !== null && viewer.at !== null && nowMs - viewer.at <= RECENT_FIX_MS;
  return whereabouts.map((w) => {
    const row = newestFact(w);
    // A position that a newer status replaced gives no stage either. An SOS keeps it.
    const peer = row === w || w.sos ? peers[row.userId] : undefined;
    const coord = peer ? { latitude: peer.lat, longitude: peer.lng } : null;
    const walk = row.live === 'live' && coord && viewerRecent ? etaMinutes(viewer.coord, coord) : null;
    return {
      userId: row.userId,
      name: row.name,
      stageId: coord ? nearestStageId(coord, stages) : null,
      caption: captionFor(row, walk, nowMs),
      sos: row.sos,
    };
  });
}
