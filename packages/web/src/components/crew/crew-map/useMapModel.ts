// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useMemo, useState } from 'react';
import { useAuthStore } from '@festie/shared/stores/authStore';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import { useFestivalStore } from '@festie/shared/stores/festivalStore';
import { useLiveLocationStore } from '@festie/shared/stores/liveLocationStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import type { CrewMeetingPoint, PeerLocation, Priority, SosEntry } from '@festie/shared/types';
import { buildMapDock, type MapDockInput, type MapFestival, type MapView } from '@festie/shared/utils/mapDock';
import { useVisibleInterval } from '../../../hooks/useVisibleInterval';
import type { MapFestivalWithStages } from './FestivalMap';
import type { GeolocationWatch } from './useGeolocationWatch';
import { useSavedMap } from './useSavedMap';
import { useScreen } from './useScreen';

/** Walk times, countdowns and "last seen" age with the clock. */
const TICK_MS = 15_000;
const NO_PICKS: Record<string, Priority> = {};
/** The crew's festival is not the one on screen, so nothing is known about its ground. */
const NO_FESTIVAL: MapFestival = { id: 'none', name: '', startDate: '', endDate: '', location: '' };

interface MapModelInput {
  festival: MapFestivalWithStages | null;
  /** Null without a crew. Undefined while the crew is not known yet: the crew tile then never says "Add". */
  crewId: string | null | undefined;
  meetingPoints: readonly CrewMeetingPoint[];
  peers: readonly PeerLocation[];
  sosList: readonly SosEntry[];
  view: MapView;
  geo: GeolocationWatch;
  /** The person asked for their position in this visit. */
  asked: boolean;
}

/** Store data to all that the festival map shows, again on each change and every 15 seconds. */
export function useMapModel({ festival, crewId, meetingPoints, peers, sosList, view, geo, asked }: MapModelInput) {
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const crew = useCrewStore((s) => (crewId && s.activeCrew?.id === crewId ? s.activeCrew : null));
  const intent = useLiveLocationStore((s) => s.shareIntent);
  const days = useFestivalStore((s) => s.days);
  const sets = useFestivalStore((s) => s.sets);
  const picks = useFestivalStore((s) => s.currentProfile?.picks) as Record<string, Priority> | undefined;
  const offline = useUIStore((s) => s.offlineMode);
  const screen = useScreen();
  const map = useSavedMap(festival?.mapConfig);
  const [tick, setTick] = useState(0);
  useVisibleInterval(() => setTick((t) => t + 1), TICK_MS);

  const { selfCoord, accuracyM, fixAtMs, geoState } = geo;
  const saveBytes = map.offer ? map.offer.bytes : undefined;
  const input = useMemo((): MapDockInput => {
    void tick;
    return {
      nowMs: Date.now(),
      festival: festival ?? NO_FESTIVAL,
      days: festival ? days : [],
      stages: festival?.stages ?? [],
      sets: festival ? sets : [],
      picks: picks ?? NO_PICKS,
      who: !userId ? 'guest' : crewId === null ? 'no-crew' : 'crew',
      selfUserId: userId,
      members: crew?.members,
      peers,
      sos: sosList,
      meetingPoints,
      share: intent && intent.crewId === crewId ? intent : null,
      fix: selfCoord && { ...selfCoord, accuracyM, atMs: fixAtMs ?? Date.now() },
      location: geoState,
      asked,
      offline,
      mapSaved: map.saved,
      save: saveBytes === undefined ? null : { bytes: saveBytes },
      view,
      screen: { ...screen, sosInDock: false },
    };
  }, [
    tick, festival, days, sets, picks, userId, crewId, crew, peers, sosList, meetingPoints, intent, selfCoord, accuracyM,
    fixAtMs, geoState, asked, offline, map.saved, saveBytes, view, screen,
  ]);
  const model = useMemo(() => buildMapDock(input), [input]);
  return { model, input, saveMap: map.save };
}

/** Where the map opens. Without a festival address it is where the crew is. */
export function homeOf({ home, marks }: ReturnType<typeof buildMapDock>) {
  if (home.bounds || home.center) return home;
  const { latitude, longitude } = marks.sos[0] ?? marks.friends[0] ?? {};
  return latitude === undefined || longitude === undefined ? null : { bounds: null, center: { latitude, longitude } };
}
