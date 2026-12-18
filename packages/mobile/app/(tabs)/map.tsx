import { useCallback, useEffect, useMemo } from 'react';
import { View, Text, Platform } from 'react-native';
import AppPressable from '../../components/AppPressable';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuthStore, useCrewStore, useLiveLocationStore, useFestivalDataStore } from '@festie/shared/stores';
import { COPY, FIND_FRIEND_COPY, LIVE_LOCATION, LIVE_SHARE_COPY } from '@festie/shared/constants';
import { extractSiteplan, festivalLoadState, fmtZonedClock, hasOfflineBasemap, formatCountdown, isPeerStale, mapCrewHintCopy, resolveFestivalTimeZone } from '@festie/shared/utils';
import { useMapCrew } from '@festie/shared/hooks';
import type { CrewMeetingPoint } from '@festie/shared/types';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useNow } from '../../hooks/useNow';
import { SCHEDULE_HREF, meetingPointPrefillHref } from '../../lib/dayOfRoutes';
import OfflineMap from '../../components/OfflineMap';
import SosControl from '../../components/SosControl';
import FreshnessChip from '../../components/FreshnessChip';
import OfflineStatusChip from '../../components/OfflineStatusChip';
import Button from '../../components/Button';
import EmptyState from '../../components/EmptyState';
import LoadErrorState from '../../components/LoadErrorState';
import LoadingState from '../../components/LoadingState';
import ScreenHeader from '../../components/ScreenHeader';
import { LowPowerIndicator } from '../../components/LowPowerControls';
import DeferUntilFocused from '../../components/DeferUntilFocused';
import { useMapWarmGate } from '../../hooks/useMapWarm';
import { checkArchiveSpace, ensureBasemapCached, isBasemapRemoved } from '../../lib/basemapCache';

/** Sweep stale peers off the map on this cadence while the screen is mounted. */
const SWEEP_INTERVAL_MS = 15_000;
/** Mirrors IOS_NATIVE_TAB_BAR_HEIGHT in (tabs)/index.tsx: the native iOS tab bar overlays content. */
const IOS_NATIVE_TAB_BAR_HEIGHT = 49;

/** A meeting point is navigable by the compass only if it carries finite coords. */
function hasCoords(mp: CrewMeetingPoint): boolean {
  return (
    typeof mp.latitude === 'number' &&
    typeof mp.longitude === 'number' &&
    Number.isFinite(mp.latitude) &&
    Number.isFinite(mp.longitude)
  );
}

/**
 * Map tab — M6 offline map for the current festival.
 *
 * Everyone sees stages and amenities. Crew layers (meeting points, live
 * friends, SOS and tap-to-create) show only for a signed-in user with a crew.
 *
 * Renders meeting-point pins (F4 coords) over a WebView-hosted MapLibre map, with
 * a graceful offline fallback list when the map can't load (see OfflineMap). All
 * data comes from the persisted crewStore — no fetch — so it works on a cold
 * offline launch. Honest copy throughout: the map is an online enhancement; the
 * pinned-points list is the offline path until the festival is downloaded (F5).
 */
function MapScreen() {
  const t = useTokens();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { focusStage } = useLocalSearchParams<{ focusStage?: string }>();

  const user = useAuthStore((s) => s.user);
  const activeCrew = useCrewStore((s) => s.activeCrew);
  const meetingPoints = useCrewStore((s) => s.meetingPoints) as CrewMeetingPoint[];

  // Festival map data: currentFestival carries `mapConfig` (amenities + camera);
  // stages live as a separate top-level array in the store. Fold them together so
  // OfflineMap can plot stage + amenity pins. Null when no festival is selected —
  // OfflineMap keeps its meeting-points-only behaviour + "not mapped yet" note.
  // Read from festivalDataStore — the SAME store selectFestival writes (and the
  // schedule reads). map.tsx previously read useFestivalStore.currentFestival,
  // a different store that selection never updates, so the map showed a stale/
  // wrong festival (e.g. it kept FK 2K26 after switching to another festival).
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

  // Ephemeral live location + SOS (never persisted). The record is a stable ref
  // unless it changes, so derive the array via memo to avoid render churn.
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

  // Tap-to-create: a map tap opens the meeting-point sheet over the map with the
  // pressed coords prefilled. No write happens here — the user still confirms "Add".
  const handleMapPress = useCallback((coord: { latitude: number; longitude: number }) => {
    router.push({
      pathname: '/meeting-point-new',
      params: { lat: String(coord.latitude), lng: String(coord.longitude) },
    });
  }, []);

  // A crew belongs to one festival, but the selected festival follows the Lineup tab.
  const { crew: mapCrew, otherFestivalName } = useMapCrew();
  const crewLayers = Boolean(user && mapCrew);
  const hasCompassPoint = crewLayers && (meetingPoints ?? []).some((p) => p && p.active !== false && hasCoords(p));
  const now = useNow();
  // Name the way out of the no-crew state: sign in, switch festival on Lineup, or open Crew.
  const hintAction: { label: string; href: Href } = !user
    ? { label: 'Sign in', href: '/(auth)/login' }
    : otherFestivalName
      ? { label: 'Open Lineup', href: SCHEDULE_HREF }
      : { label: 'Open Crew', href: '/(tabs)/crew' };
  const shareIntent = useLiveLocationStore((s) => s.shareIntent);
  const sharingHere = !!shareIntent && shareIntent.crewId === activeCrew?.id;
  const sharePaused = sharingHere && shareIntent.paused;
  const shareExpiresMs = sharingHere ? Date.parse(shareIntent.expiresAt) : NaN;
  const hasLivePeer = peers.some((p) => p.userId !== user?.id && !isPeerStale(p.serverAt, now, LIVE_LOCATION.STALE_MS));
  const compassButton = crewLayers && (hasCompassPoint || hasLivePeer) ? (
    <AppPressable
      borderless
      testID="map-compass"
      style={styles.compassButton}
      onPress={() => router.push('/compass')}
      accessibilityRole="button"
      accessibilityLabel={FIND_FRIEND_COPY.openCompassButton}
    >
      <Ionicons name="navigate-outline" size={t.iconSize.md} color={t.colors.accent.aqua} />
    </AppPressable>
  ) : undefined;

  if (!mapFestival) {
    const loadState = festivalLoadState({ currentFestival, festivals, isLoading: festivalsLoading, error: festivalsError, festivalsLoaded });
    return (
      <View testID="map-screen" style={styles.screen}>
        <ScreenHeader title="Map" subtitle={activeCrew?.name} icon="map-outline" right={compassButton} />
        {loadState === 'error' ? (
          <LoadErrorState
            title={COPY.festivalLoad.errorTitle}
            message={festivalsError ?? COPY.festivalLoad.errorBody}
            action={{ label: COPY.festivalLoad.retry, onPress: () => void loadFestivals().catch(() => {}) }}
          />
        ) : loadState === 'loading' ? (
          <LoadingState />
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
      <ScreenHeader title="Map" subtitle={crewLayers ? activeCrew?.name : undefined} icon="map-outline" right={compassButton} />
      <View style={styles.chipBar}>
        <FreshnessChip surface="crew" />
        <OfflineStatusChip />
        {/* Surfaces the shared low-power flag on the map so battery-saving GPS
            degradation (see OfflineMap's watchPositionAsync) is visible, not silent. */}
        <LowPowerIndicator />
      </View>
      {/* Sharing is app-wide, so say so here too and let the user pause or stop without leaving the map. */}
      {sharingHere ? (
        <View style={styles.shareBar} testID="map-sharing-bar">
          <View style={styles.shareText}>
            <Text
              style={styles.shareTitle}
              accessibilityRole="header"
              maxFontSizeMultiplier={MAX_FONT_SCALE}
            >
              {sharePaused ? LIVE_SHARE_COPY.pausedTitle : LIVE_SHARE_COPY.sharingTitle}
            </Text>
            {Number.isFinite(shareExpiresMs) ? (
              <Text style={styles.crewHint} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {(sharePaused ? LIVE_SHARE_COPY.pausedSub : LIVE_SHARE_COPY.sharingSub)(
                  formatCountdown(shareExpiresMs - now),
                  fmtZonedClock(shareExpiresMs, resolveFestivalTimeZone(currentFestival)),
                )}
              </Text>
            ) : null}
          </View>
          <Button
            label={sharePaused ? LIVE_SHARE_COPY.resume : LIVE_SHARE_COPY.pause}
            accessibilityLabel={sharePaused ? LIVE_SHARE_COPY.resumeA11y : LIVE_SHARE_COPY.pauseA11y}
            size="sm"
            variant="secondary"
            onPress={() => useLiveLocationStore.getState().setSharePaused(!sharePaused)}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
          />
          <Button
            label={LIVE_SHARE_COPY.stop}
            accessibilityLabel={LIVE_SHARE_COPY.stopA11y}
            size="sm"
            variant="secondary"
            onPress={() => useLiveLocationStore.getState().endShare('user')}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
          />
        </View>
      ) : null}
      {!crewLayers ? (
        <View style={styles.crewHintBlock}>
          <Text style={styles.crewHint} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {mapCrewHintCopy(!!user, otherFestivalName)}
          </Text>
          <Button
            label={hintAction.label}
            size="sm"
            variant="secondary"
            onPress={() => router.navigate(hintAction.href)}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
          />
        </View>
      ) : null}
      <OfflineMap
        meetingPoints={crewLayers ? meetingPoints : []}
        peers={crewLayers ? peers : []}
        activeSosList={crewLayers ? crewSosList : []}
        onMapPress={crewLayers ? handleMapPress : undefined}
        onSetMeetingPoint={crewLayers ? (place) => router.push(meetingPointPrefillHref(place)) : undefined}
        focusPinId={focusStage || null}
        onFocusHandled={() => router.setParams({ focusStage: undefined })}
        festival={mapFestival}
        bottomInset={Platform.OS === 'ios' ? IOS_NATIVE_TAB_BAR_HEIGHT : 0}
      />

      {/* The one SOS control: hold to send, or double-tap with a screen reader. */}
      <SosControl
        crewId={crewLayers ? activeCrew?.id : null}
        bottomInset={Platform.OS === 'ios' ? IOS_NATIVE_TAB_BAR_HEIGHT + insets.bottom : 0}
      />
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  screen: {
    flex: 1,
    backgroundColor: t.colors.bg.primary,
  },
  chipBar: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[2],
  },
  shareBar: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[4],
    paddingBottom: t.spacing[2],
  },
  shareText: {
    flex: 1,
    minWidth: 140,
  },
  shareTitle: {
    ...typeStyle('caption'),
    color: t.colors.text.primary,
    fontWeight: '600',
  },
  crewHintBlock: {
    alignItems: 'flex-start',
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[4],
    paddingBottom: t.spacing[2],
  },
  crewHint: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  compassButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));

/**
 * Save the festival's offline basemap and site plan from launch, as OfflineMap did when this tab mounted
 * at launch. Other surfaces (the Lineup readiness step, the offline cards) read that disk state without a
 * Map visit. Neither call creates a WebView. Mirrors OfflineMap's own cache effects, which stay idempotent.
 */
function useLaunchOfflineCache() {
  const mapConfig = useFestivalDataStore((s) => s.currentFestival?.mapConfig);
  const pmtilesUrl = hasOfflineBasemap(mapConfig) ? mapConfig!.offlineBasemap!.pmtilesUrl : null;
  const siteplanUrl = extractSiteplan(mapConfig)?.imageUrl ?? null;
  useEffect(() => {
    // A deleted download stays deleted, and a refused archive stays remote (same guards as OfflineMap).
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
