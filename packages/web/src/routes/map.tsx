import { lazy, Suspense, useEffect, useMemo } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '@festie/shared';
import type { CrewMeetingPoint } from '@festie/shared/types';
import { useAuthStore, useFestivalStore } from '@festie/shared/stores';
import { useMapCrew } from '@festie/shared/hooks';
import { useLiveLocationStore } from '@festie/shared/stores/liveLocationStore';
import { Map as MapIcon } from 'lucide-react';
import { COPY } from '@festie/shared/constants';
import { festivalLoadState, mapCrewHintCopy, meetingPointPrefillSearch, MAP_COPY, type MapPlace } from '@festie/shared/utils';
import EmptyState from '../components/ui/EmptyState';
import Skeleton, { SkeletonGroup } from '../components/ui/Skeleton';
import FestivalLoadError from '../components/features/FestivalLoadError';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';
import FreshnessChip from '../components/features/FreshnessChip';
import OfflineStatusChip from '../components/features/OfflineStatusChip';

// Lazy: CrewMap pulls in maplibre-gl, so it stays out of the main bundle.
const CrewMap = lazy(() => import('../components/crew/CrewMap'));

// Same cadence as MeetingPointsTab: sweep stale peers while the map is mounted.
const SWEEP_INTERVAL_MS = 15_000;

const NO_POINTS: CrewMeetingPoint[] = [];

export default function MapView() {
  return (
    <RenderErrorBoundary name="map">
      <MapViewInner />
    </RenderErrorBoundary>
  );
}

function MapViewInner() {
  const { focusStage } = useSearch({ from: '/map' });
  const navigate = useNavigate();
  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const festivalStages = useFestivalStore((s) => s.stages);
  const mapFestival = useMemo(
    () => (currentFestival ? { ...currentFestival, stages: festivalStages } : null),
    [currentFestival, festivalStages],
  );
  const user = useAuthStore((s) => s.user);
  // The crew for the selected festival; also joins the crew room on a hard load of /map.
  const { crew: mapCrew, otherFestivalName } = useMapCrew();
  const crewId = user && mapCrew ? mapCrew.id : '';
  const hasCrew = crewId !== '';

  const peersMap = useLiveLocationStore((s) => s.peers);
  const activeSosList = useLiveLocationStore((s) => s.activeSosList);
  const peers = useMemo(() => (hasCrew ? Object.values(peersMap) : []), [hasCrew, peersMap]);
  const sosList = useMemo(() => activeSosList.filter((e) => e.crewId === crewId), [activeSosList, crewId]);

  // Scope live peers and SOS to this crew. No cleanup: sharing is owned app-wide
  // by LiveLocationSharing, so leaving the map must not stop it.
  useEffect(() => {
    if (!hasCrew) return;
    useLiveLocationStore.getState().setActiveCrew(crewId);
  }, [hasCrew, crewId]);

  useEffect(() => {
    if (!hasCrew) return;
    const id = setInterval(() => useLiveLocationStore.getState().sweepStale(Date.now()), SWEEP_INTERVAL_MS);
    return () => clearInterval(id);
  }, [hasCrew]);

  // Same key and fetcher as MeetingPointsTab, so both share one cache entry.
  const { data: points = NO_POINTS, isError: pointsFailed, refetch: refetchPoints } = useQuery<CrewMeetingPoint[]>({
    queryKey: ['meeting-points', crewId],
    queryFn: async () => {
      const res = await api.get<CrewMeetingPoint[] | { meetingPoints: CrewMeetingPoint[] }>(
        `/crews/${crewId}/meeting-points`,
      );
      return Array.isArray(res) ? res : res?.meetingPoints || [];
    },
    enabled: hasCrew,
  });

  // Setting a point reuses the Meet tab form: hand it the place and let it open prefilled.
  const setMeetingPointAt = (place: MapPlace) =>
    navigate({ to: '/crew', search: { tab: 'find', ...meetingPointPrefillSearch(place) } });

  const loadState = useFestivalStore((s) => festivalLoadState(s));
  // Every state shows the page heading, as the mobile Map tab does.
  const pageHeading = <h1 className="text-xl font-display font-bold text-text-primary">Map</h1>;
  if (!currentFestival) {
    if (loadState === 'error') {
      return (
        <div className="px-4 space-y-2 pt-2">
          {pageHeading}
          <FestivalLoadError />
        </div>
      );
    }
    if (loadState === 'loading') {
      return (
        <SkeletonGroup className="px-4 pt-2">
          {pageHeading}
          <Skeleton variant="card" className="h-72" />
        </SkeletonGroup>
      );
    }
    return (
      <div className="px-4 space-y-2 pt-2">
        {pageHeading}
        <EmptyState
          icon={<MapIcon className="w-12 h-12" aria-hidden="true" />}
          title={COPY.festivalLoad.noneTitle}
          description="Pick a festival on the Lineup tab to see its map."
        />
      </div>
    );
  }

  return (
    // The empty state (an unmapped festival) is centred, so its action centres with it; under a real map the action stays at the left edge.
    <div className="map-page flex h-full min-h-0 flex-col gap-2 px-4 pt-2 pb-4 [&:has(.empty-state)>a]:self-center">
      <div className="min-w-0">
        {pageHeading}
        {(hasCrew ? mapCrew?.name : currentFestival.name) && (
          <p className="truncate text-sm text-text-secondary">{hasCrew ? mapCrew?.name : currentFestival.name}</p>
        )}
      </div>
      {/* So a user offline can see how stale the shown pins are, as on mobile. Guests get the offline chip too. */}
      <div className="flex flex-wrap items-center gap-2">
        {hasCrew && <FreshnessChip surface="crew" />}
        <OfflineStatusChip />
      </div>
      <Suspense
        fallback={
          <div
            role="status"
            className="min-h-[320px] flex-1 rounded-xl border border-border bg-bg-secondary flex items-center justify-center text-sm text-text-secondary"
          >
            {MAP_COPY.loading}
          </div>
        }
      >
        <CrewMap
          meetingPoints={hasCrew ? points : NO_POINTS}
          peers={peers}
          activeSosList={hasCrew ? sosList : []}
          festival={mapFestival}
          focusPinId={focusStage ?? null}
          onFocusHandled={() => navigate({ to: '/map', search: {}, replace: true })}
          onSetMeetingPoint={hasCrew ? setMeetingPointAt : undefined}
          fill
        />
      </Suspense>
      {/* Points are saved on the Meet tab; the full-page map hands over the place and stays read-only. */}
      {hasCrew && (
        <Link
          to="/crew"
          search={{ tab: 'find' }}
          className="inline-flex min-h-11 items-center self-start rounded-full border border-accent-aqua px-4 text-sm font-semibold text-accent-aqua focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
        >
          Add a meeting point
        </Link>
      )}
      {hasCrew && pointsFailed && points.length > 0 && (
        <p className="text-sm text-text-muted">{COPY.meetingPoint.showingSaved}</p>
      )}
      {hasCrew && pointsFailed && points.length === 0 && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-text-secondary">
          <p role="alert">{COPY.meetingPoint.loadFailed}</p>
          <button type="button" className="min-h-11 underline" onClick={() => void refetchPoints()}>
            {COPY.festivalLoad.retry}
          </button>
        </div>
      )}
      {!hasCrew && (
        <p className="text-center text-sm text-text-muted">
          {mapCrewHintCopy(!!user, otherFestivalName)}{' '}
          {!user ? (
            <Link to="/login" search={{ next: '/map' }} className="inline-flex min-h-11 items-center underline">
              Sign in
            </Link>
          ) : otherFestivalName ? (
            <Link to="/cards" className="inline-flex min-h-11 items-center underline">
              Open Lineup
            </Link>
          ) : (
            <Link to="/crew" className="inline-flex min-h-11 items-center underline">
              Open Crew
            </Link>
          )}
        </p>
      )}
    </div>
  );
}
