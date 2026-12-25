// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useMemo, useRef } from 'react';
import { useModerationStore } from '@festie/shared/stores/moderationStore';
import {
  extractAmenityPins,
  extractStagePins,
  extractZones,
  isNoGo,
  logicalDayEndAt,
  resolveFestivalTimeZone,
  type Coord,
  type GeoState,
} from '@festie/shared/utils';
import type { Festival, PeerLocation, SosEntry, Stage } from '@festie/shared/types';
import { guideTargets, type GuidePlace } from '@festie/shared/utils/guideTargets';
import type { MapDockInput, MapMarks } from '@festie/shared/utils/mapDock';

/** All that "Guide me" needs about the place, the clock and the person. */
export interface GuideFacts {
  /** The last known one, when the target went away. */
  place: GuidePlace;
  atMs: number;
  /** `no-position`: the friend, the SOS or the meeting point is still there, without a position. */
  lost: 'ended' | 'no-position' | null;
  fix: { coord: Coord; accuracyM: number | null; t: number } | null;
  geoState: GeoState;
  dayEndMs: number | null;
  timeZone: string | undefined;
}

/** The key of guideTargets() for the target of a "Guide me" button: they name places in two ways. */
export function guideKey(targetId: string): string {
  return targetId.replace(/^place:meeting-point:/, 'mp:').replace(/^place:/, '');
}

/**
 * Each call with the position where its mark stands, so the way leads to the mark. The map puts a call at the caller's
 * live position when that is newer, or when the phone sent the call without one.
 */
export function callsAtMarks(calls: readonly SosEntry[], marks: MapMarks['sos'], peers: readonly PeerLocation[]): SosEntry[] {
  return calls.map((call) => {
    const mark = marks.find((m) => m.id === call.userId);
    const live = mark && peers.find((p) => p.userId === call.userId && p.lat === mark.latitude && p.lng === mark.longitude);
    return live ? { ...call, position: { lat: live.lat, lng: live.lng, accuracy: live.accuracy, capturedAt: live.capturedAt } } : call;
  });
}

function targetsOf(i: MapDockInput, sos: readonly SosEntry[], blockedUserIds: readonly string[], timeZone: string | undefined): GuidePlace[] {
  const { festival, stages, days, sets, members = [], selfUserId = null, meetingPoints, peers, nowMs } = i;
  return guideTargets({
    stagePins: extractStagePins({ ...(festival as Festival), stages: stages as Stage[] }),
    amenityPins: extractAmenityPins(festival.mapConfig),
    zones: extractZones(festival.mapConfig),
    isNoGo,
    peers: Object.fromEntries(peers.map((p) => [p.userId, p])),
    b2bSeparator: festival.b2bSeparator ?? undefined,
    meetingPoints, sos, members, selfUserId, blockedUserIds, sets, days, timeZone, nowMs,
  });
}

function stillThere({ peers, sos, meetingPoints }: MapDockInput, key: string): boolean {
  return [...peers.map((p) => `peer:${p.userId}`), ...sos.map((s) => `sos:${s.userId}`), ...meetingPoints.map((m) => `mp:${m.id}`)].includes(key);
}

/** The place that `key` names, live, while somebody is guided there. Null when it was never found. */
export function useMapGuide(key: string | null, input: MapDockInput, sosMarks: MapMarks['sos']): GuideFacts | null {
  const blocked = useModerationStore((s) => s.blockedUserIds);
  const last = useRef<GuidePlace | null>(null);
  return useMemo(() => {
    if (!key) return null;
    const { days, nowMs, fix, location } = input;
    const timeZone = resolveFestivalTimeZone(input.festival);
    const calls = callsAtMarks(input.sos, sosMarks, input.peers);
    const now = targetsOf(input, calls, blocked, timeZone).find((t) => t.key === key);
    if (now) last.current = now;
    if (last.current?.key !== key) return null;
    return {
      place: last.current,
      atMs: nowMs,
      lost: now ? null : stillThere(input, key) ? 'no-position' : 'ended',
      fix: fix && { coord: { latitude: fix.latitude, longitude: fix.longitude }, accuracyM: fix.accuracyM, t: fix.atMs },
      geoState: location,
      dayEndMs: logicalDayEndAt(days, nowMs, timeZone),
      timeZone,
    };
  }, [key, input, sosMarks, blocked]);
}
