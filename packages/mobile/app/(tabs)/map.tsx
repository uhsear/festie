import { useCallback, useEffect, useMemo } from 'react';
import { View } from 'react-native';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useAuthStore, useCrewStore, useLiveLocationStore, useFestivalDataStore, useUIStore } from '@festie/shared/stores';
import { COPY } from '@festie/shared/constants';
import { extractSiteplan, festivalLoadState, hasOfflineBasemap, mapCrewHintCopy, splitMeetingPoints, type Coord, type MapPlace } from '@festie/shared/utils';
import { useFestivalEnded, useFestivalReadOnly, useMapCrew } from '@festie/shared/hooks';
import type { CrewMeetingPoint } from '@festie/shared/types';
import { makeStyles } from '../../hooks/useTokens';
import { useNow } from '../../hooks/useNow';
import { useTabBarInset } from '../../hooks/useListBottomInset';
import { SCHEDULE_HREF, meetingPointPrefillHref } from '../../lib/dayOfRoutes';
import FestivalMap from '../../components/map/FestivalMap';
import SosControl from '../../components/SosControl';
import EmptyState from '../../components/EmptyState';
import LoadErrorState from '../../components/LoadErrorState';
import LoadingState from '../../components/LoadingState';
import ScreenHeader from '../../components/ScreenHeader';
import DeferUntilFocused from '../../components/DeferUntilFocused';
import { useMapWarmGate } from '../../hooks/useMapWarm';
import { checkArchiveSpace, ensureBasemapCached, isBasemapRemoved } from '../../lib/basemapCache';

/** Sweep stale peers off the map on this cadence while the screen is mounted. */
const SWEEP_INTERVAL_MS = 15_000;

/**
 * Map tab: the festival map with its one dock.
 *
 * Everyone sees stages and places. Meeting points, live friends and SOS show only for a signed-in user with a crew at
 * this festival. All data comes from the saved stores, so the map also works on a cold start without signal.
 */
function MapScreen() {
  const styles = useStyles();
  const tabBarInset = useTabBarInset();
  const { focusStage } = useLocalSearchParams<{ focusStage?: string }>();

  const user = useAuthStore((s) => s.user);
  const activeCrew = useCrewStore((s) => s.activeCrew);
  const meetingPoints = useCrewStore((s) => s.meetingPoints) as CrewMeetingPoint[];

  // festivalDataStore is the store that selecting a festival writes. The stages are a list of their own there.
  const currentFestival = useFestivalDataStore((s) => s.currentFestival);
  const festivalStages = useFestivalDataStore((s) => s.stages);
  const festivals = useFestivalDataStore((s) => s.festivals);
  const festivalsLoading = useFestivalDataStore((s) => s.isLoading);
  const festivalsError = useFestivalDataStore((s) => s.error);
  const festivalsLoaded = useFestivalDataStore((s) => s.festivalsLoaded);
  const loadFestivals = useFestivalDataStore((s) => s.loadFestivals);
  const mapFestival = useMemo(
    () => (currentFestival ? { ...currentFestival, stages: festivalStages } : null),
    [currentFestival, festivalStages],
  );

  // Live positions and SOS are never saved.
  const peersRecord = useLiveLocationStore((s) => s.peers);
  const activeSosList = useLiveLocationStore((s) => s.activeSosList);
  const setActiveCrew = useLiveLocationStore((s) => s.setActiveCrew);
  const peers = useMemo(() => Object.values(peersRecord), [peersRecord]);
  const crewSosList = useMemo(
    () => activeSosList.filter((e) => e.crewId === activeCrew?.id),
    [activeSosList, activeCrew?.id],
  );

  // Scope the live store to this crew on mount/crew change.
  useEffect(() => {
    setActiveCrew(activeCrew?.id ?? null);
  }, [activeCrew?.id, setActiveCrew]);

  // A tap while placing opens the meeting-point sheet over the map. Nothing is saved before the user confirms there.
  const handleMapPress = useCallback((coord: Coord) => {
    router.push({
      pathname: '/meeting-point-new',
      params: { lat: String(coord.latitude), lng: String(coord.longitude) },
    });
  }, []);

  // A crew belongs to one festival, but the selected festival follows the Lineup tab.
  const { crew: mapCrew, otherFestivalName } = useMapCrew(useIsFocused());
  const crewLayers = Boolean(user && mapCrew);
  const ended = useFestivalEnded(mapCrew);
  const canAddPoint = crewLayers && !ended;
  const readOnly = useFestivalReadOnly();
  const now = useNow();
  // The saved list can hold a point that is over; Crew > Find lists it under Past, so the map drops it.
  const currentPoints = useMemo(() => splitMeetingPoints(meetingPoints ?? [], [], now).current, [meetingPoints, now]);
  // A crew at another festival is one switch away on Lineup. Without a crew the way goes through the Crew tab.
  const onAddCrew = useCallback(() => {
    if (otherFestivalName) useUIStore.getState().showToast(mapCrewHintCopy(true, otherFestivalName));
    router.navigate(otherFestivalName ? SCHEDULE_HREF : '/(tabs)/crew');
  }, [otherFestivalName]);
  const onFocusHandled = useCallback(() => router.setParams({ focusStage: undefined }), []);

  if (!mapFestival) {
    const loadState = festivalLoadState({ currentFestival, festivals, isLoading: festivalsLoading, error: festivalsError, festivalsLoaded });
    if (loadState === 'loading') {
      return (
        <View testID="map-screen" style={styles.screen}>
          <ScreenHeader title="Map" />
          <LoadingState />
        </View>
      );
    }
    return (
      <View testID="map-screen" style={styles.screen}>
        <ScreenHeader title="Map" />
        {loadState === 'error' ? (
          <LoadErrorState
            title={COPY.festivalLoad.errorTitle}
            message={festivalsError ?? COPY.festivalLoad.errorBody}
            action={{ label: COPY.festivalLoad.retry, onPress: () => void loadFestivals().catch(() => {}) }}
          />
        ) : (
          <EmptyState
            icon="map-outline"
            title={COPY.festivalLoad.noneTitle}
            message="Pick a festival to see its map."
            action={{ label: COPY.festivalLoad.noneCta, onPress: () => router.navigate(SCHEDULE_HREF) }}
          />
        )}
      </View>
    );
  }

  return (
    <View testID="map-screen" style={styles.screen}>
      <FestivalMap
        // Another festival is another map: a new page, and nothing open.
        key={mapFestival.id}
        festival={mapFestival}
        crewId={crewLayers ? (mapCrew?.id ?? null) : null}
        readOnly={readOnly}
        meetingPoints={crewLayers ? currentPoints : []}
        peers={crewLayers ? peers : []}
        sosList={crewLayers ? crewSosList : []}
        onAddCrew={onAddCrew}
        onMapPress={canAddPoint ? handleMapPress : undefined}
        onSetMeetingPoint={canAddPoint ? (place: MapPlace) => router.push(meetingPointPrefillHref(place)) : undefined}
        focusStage={focusStage || null}
        onFocusHandled={onFocusHandled}
        tabBarInset={tabBarInset}
        // The one SOS control: hold to send, or double-tap with a screen reader.
        sos={<SosControl crewId={crewLayers ? activeCrew?.id : null} bottomInset={tabBarInset} />}
      />
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  screen: {
    flex: 1,
    backgroundColor: t.colors.bg.primary,
  },
}));

/**
 * Save the festival's offline map and site plan from launch. Other surfaces (the Lineup readiness step, the offline
 * cards) read that disk state without a Map visit. Neither call creates a WebView.
 */
function useLaunchOfflineCache() {
  const mapConfig = useFestivalDataStore((s) => s.currentFestival?.mapConfig);
  const pmtilesUrl = hasOfflineBasemap(mapConfig) ? mapConfig!.offlineBasemap!.pmtilesUrl : null;
  const siteplanUrl = extractSiteplan(mapConfig)?.imageUrl ?? null;
  useEffect(() => {
    // A deleted download stays deleted, and a refused archive stays remote.
    if (!pmtilesUrl || isBasemapRemoved(pmtilesUrl)) return;
    void checkArchiveSpace(pmtilesUrl).then((space) => (space.ok ? ensureBasemapCached(pmtilesUrl) : null));
  }, [pmtilesUrl]);
  useEffect(() => {
    if (!siteplanUrl || isBasemapRemoved(siteplanUrl)) return;
    void ensureBasemapCached(siteplanUrl);
  }, [siteplanUrl]);
}

export default function MapTab() {
  useLaunchOfflineCache();
  const warmUp = useMapWarmGate();
  // Self-heal: drop peers older than the TTL even if a peer-stopped never arrives. This runs from launch,
  // not from the first visit, because the Now surface reads the lost-contact times only the sweep records.
  const sweepStale = useLiveLocationStore((s) => s.sweepStale);
  useEffect(() => {
    const id = setInterval(() => sweepStale(Date.now()), SWEEP_INTERVAL_MS);
    return () => clearInterval(id);
  }, [sweepStale]);
  return (
    <DeferUntilFocused warmUp={warmUp}>
      <MapScreen />
    </DeferUntilFocused>
  );
}
