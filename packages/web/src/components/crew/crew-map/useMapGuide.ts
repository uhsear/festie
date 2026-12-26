// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useMemo, useRef } from 'react';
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
import type { Festival, Stage } from '@festie/shared/types';
import { guideTargets, type GuidePlace } from '@festie/shared/utils/guideTargets';
import { unitsForRegion, type Units } from '@festie/shared/utils/guideWords';
import { stillThere, type MapDockInput } from '@festie/shared/utils/mapDock';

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

function targetsOf(i: MapDockInput, blockedUserIds: readonly string[], timeZone: string | undefined): GuidePlace[] {
  const { festival, stages, days, sets, members = [], selfUserId = null, meetingPoints, peers, sos, nowMs } = i;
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

/** The region of the same locale that formatDistance() reads, so the card and the guide use one unit. */
export const deviceUnits = (): Units => unitsForRegion(new Intl.Locale(Intl.DateTimeFormat().resolvedOptions().locale).region);

/** The place that `key` names, live, while somebody is guided there. Null when it was never found, or is a blocked friend. */
export function useMapGuide(key: string | null, input: MapDockInput): GuideFacts | null {
  const last = useRef<GuidePlace | null>(null);
  return useMemo(() => {
    const { days, nowMs, fix, location, blockedUserIds = [] } = input;
    if (!key || blockedUserIds.some((id) => key === `peer:${id}`)) return null;
    const timeZone = resolveFestivalTimeZone(input.festival);
    const now = targetsOf(input, blockedUserIds, timeZone).find((t) => t.key === key);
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
  }, [key, input]);
}
