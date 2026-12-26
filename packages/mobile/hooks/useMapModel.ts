import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useWindowDimensions } from 'react-native';
import { OFFLINE_MAP_COPY } from '@festie/shared/constants';
import { useAuthStore, useCrewStore, useFestivalDataStore, useLiveLocationStore, useUIStore } from '@festie/shared/stores';
import { useModerationStore } from '@festie/shared/stores/moderationStore';
import type { CrewMeetingPoint, Festival, PeerLocation, Priority, SosEntry, Stage } from '@festie/shared/types';
import { buildMapDock, type MapDockInput, type MapView } from '@festie/shared/utils/mapDock';
import type { MapLocation } from './useMapLocation';
import { useNow } from './useNow';
import { useOfflineDownload } from './useOfflineDownload';

/** Walk times, countdowns and "last seen" age with the clock. */
const TICK_MS = 15_000;
const NO_PICKS: Record<string, Priority> = {};

interface MapModelInput {
  festival: Festival & { stages: Stage[] };
  /** Null for a guest and for a person without a crew at this festival. */
  crewId: string | null;
  /** An archived festival: there is nothing to save for later. */
  readOnly: boolean;
  meetingPoints: readonly CrewMeetingPoint[];
  peers: readonly PeerLocation[];
  sosList: readonly SosEntry[];
  view: MapView;
  location: Pick<MapLocation, 'fix' | 'geoState'>;
  /** The person asked for their position in this visit. */
  asked: boolean;
}

/** Store data to all that the festival map shows, again on each change and every 15 seconds. */
export function useMapModel({ festival, crewId, readOnly, meetingPoints, peers, sosList, view, location, asked }: MapModelInput) {
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const crew = useCrewStore((s) => (crewId && s.activeCrew?.id === crewId ? s.activeCrew : null));
  const crewMembers = useCrewStore((s) => s.crewMembers);
  const intent = useLiveLocationStore((s) => s.shareIntent);
  const lostContact = useLiveLocationStore((s) => s.lostContact);
  const blockedUserIds = useModerationStore((s) => s.blockedUserIds);
  const days = useFestivalDataStore((s) => s.days);
  const sets = useFestivalDataStore((s) => s.sets);
  const picks = useFestivalDataStore((s) => s.currentProfile?.picks) as Record<string, Priority> | undefined;
  const offline = useUIStore((s) => s.offlineMode);
  const { width, height, fontScale: textScale } = useWindowDimensions();
  const nowMs = useNow(TICK_MS);
  const map = useSaveMap(festival.id, readOnly);

  const { fix, geoState } = location;
  // Your own SOS takes the round button away, and the dock gets its room.
  const sosInDock = !!userId && !!crewId && !sosList.some((s) => s.userId === userId);
  const input = useMemo(
    (): MapDockInput => ({
      // A position can be newer than the last tick, and a time ahead of the clock reads as no time.
      nowMs: Math.max(nowMs, fix?.atMs ?? 0),
      festival,
      days,
      stages: festival.stages,
      sets,
      picks: picks ?? NO_PICKS,
      who: !userId ? 'guest' : crewId ? 'crew' : 'no-crew',
      selfUserId: userId,
      members: crew ? crewMembers : undefined,
      peers,
      sos: sosList,
      lostContact,
      blockedUserIds,
      meetingPoints,
      share: intent && intent.crewId === crewId ? intent : null,
      fix,
      location: geoState,
      asked,
      offline,
      mapSaved: map.saved,
      save: map.canSave ? { bytes: map.bytes } : null,
      view,
      screen: { width, height, textScale, sosInDock },
    }),
    [
      nowMs, festival, days, sets, picks, userId, crewId, crew, crewMembers, peers, sosList, meetingPoints, intent, fix, geoState,
      asked, offline, map.saved, map.canSave, map.bytes, view, width, height, textScale, sosInDock, lostContact, blockedUserIds,
    ],
  );
  const model = useMemo(() => buildMapDock(input), [input]);
  return { model, input, sosInDock, saveMap: map.save };
}

/** Whether the festival's map is saved on this phone, and the way to save it with a word about how it went. */
function useSaveMap(festivalId: string, readOnly: boolean) {
  const signedIn = useAuthStore((s) => !!s.user);
  const { download, isDownloading, hasMap, mapBytes, mapReady, mapMessage } = useOfflineDownload(festivalId);
  /** The person asked here, so the end is told here. */
  const waiting = useRef(false);
  const save = useCallback(() => {
    waiting.current = true;
    useUIStore.getState().showToast(OFFLINE_MAP_COPY.saving);
    download();
  }, [download]);
  useEffect(() => {
    if (!waiting.current || isDownloading || !(mapReady || mapMessage)) return;
    waiting.current = false;
    const { showToast } = useUIStore.getState();
    if (mapReady) showToast(OFFLINE_MAP_COPY.saved, { kind: 'success' });
    else if (mapMessage) showToast(mapMessage, { kind: 'error' });
  }, [isDownloading, mapReady, mapMessage]);
  return { save, saved: mapReady, canSave: signedIn && !readOnly && hasMap && !mapReady && !isDownloading, bytes: mapBytes };
}
