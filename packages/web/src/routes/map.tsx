import { lazy, Suspense, useCallback, useEffect, useMemo } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '@festie/shared';
import type { CrewMeetingPoint } from '@festie/shared/types';
import { useAuthStore, useFestivalStore } from '@festie/shared/stores';
import { useFestivalCrew, useFestivalEnded } from '@festie/shared/hooks';
import { useLiveLocationStore } from '@festie/shared/stores/liveLocationStore';
import { Map as MapIcon } from 'lucide-react';
import { COPY } from '@festie/shared/constants';
import { festivalLoadState, mapCrewHintCopy, meetingPointPrefillSearch, MAP_COPY, splitMeetingPoints, type MapPlace } from '@festie/shared/utils';
import { useNow } from '../hooks/useSetStatus';
import EmptyState from '../components/ui/EmptyState';
import Skeleton, { SkeletonGroup } from '../components/ui/Skeleton';
import FestivalLoadError from '../components/features/FestivalLoadError';
import MapHeader from '../components/crew/crew-map/MapHeader';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';

// Lazy: the map engine and the words of the dock stay out of the main bundle, and the name of the festival shows first.
const FestivalMap = lazy(() => import('../components/crew/crew-map/FestivalMap'));
const MapDock = lazy(() => import('../components/crew/crew-map/MapDock'));
const loadGuide = () => import('../components/crew/crew-map/GuideDock');
const GuideDock = lazy(loadGuide);

// Same cadence as MeetingPointsTab: sweep stale peers while the map is mounted.
const SWEEP_INTERVAL_MS = 15_000;

const NO_POINTS: CrewMeetingPoint[] = [];

/**
 * The map takes the whole page area. Phones have no gutter here (pages.css). From sm up the page runs over the gutter
 * of the shell, up to the width of the widest pages. With very large text on a small phone the page scrolls: under this
 * height the dock and the buttons over it would cover the header. At the normal size it is 200px.
 */
const PAGE = 'map-page -my-4 flex min-h-[calc(24.5rem-192px)] flex-1 flex-col short:-mt-2 sm:w-[min(100%_+_3rem,77rem)] sm:self-center';

export default function MapView() {
  return (
    <RenderErrorBoundary name="map">
      <MapViewInner />
    </RenderErrorBoundary>
  );
}

function MapViewInner() {
  // ?sos= comes from the SOS banner while this map is open.
  const { focusStage, sos: focusSosUserId } = useSearch({ from: '/map' });
  const navigate = useNavigate();
  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const festivalStages = useFestivalStore((s) => s.stages);
  const mapFestival = useMemo(
    () => (currentFestival ? { ...currentFestival, stages: festivalStages } : null),
    [currentFestival, festivalStages],
  );
  const user = useAuthStore((s) => s.user);
  // The crew for the selected festival; also joins the crew room on a hard load of /map.
  const { crew: mapCrew, otherFestivalName, status: crewStatus } = useFestivalCrew();
  const crewId = user && mapCrew ? mapCrew.id : '';
  const hasCrew = crewId !== '';
  // A new meeting point is a plan, and the Crew page takes none once the festival is over.
  const ended = useFestivalEnded(mapCrew);
  const canAddPoint = hasCrew && !ended;
  // Until the crew answers, the dock must not say that there is none.
  const crewPending = !!user && crewStatus === 'loading';

  const peersMap = useLiveLocationStore((s) => s.peers);
  const activeSosList = useLiveLocationStore((s) => s.activeSosList);
  const peers = useMemo(() => (hasCrew ? Object.values(peersMap) : []), [hasCrew, peersMap]);
  const sosList = useMemo(() => activeSosList.filter((e) => e.crewId === crewId), [activeSosList, crewId]);

  // So the first tap on "Guide me" does not wait. A failed load is tried again at the tap.
  useEffect(() => void loadGuide().catch(() => {}), []);

  // The call is from a crew at another festival, so it is not on this map. The Crew page has it.
  const sosElsewhere = !!focusSosUserId && !crewPending && !sosList.some((e) => e.userId === focusSosUserId);
  useEffect(() => {
    if (sosElsewhere) void navigate({ to: '/crew', search: { sos: focusSosUserId }, replace: true });
  }, [sosElsewhere, focusSosUserId, navigate]);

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
  // A saved or long-open list can hold a point that is over; Crew > Find lists it under Past, so the map drops it.
  const now = useNow();
  const currentPoints = useMemo(() => splitMeetingPoints(points, [], now).current, [points, now]);

  // Setting a point reuses the Meet tab form: hand it the place and let it open prefilled. The place can be where the
  // person stands, so it goes in the history state: an address reaches logs, Sentry and other people.
  const setMeetingPointAt = (place: MapPlace) =>
    navigate({ to: '/crew', search: { tab: 'find' }, state: meetingPointPrefillSearch(place) as never });
  const onFocusHandled = useCallback(() => void navigate({ to: '/map', search: {}, replace: true }), [navigate]);

  const loadState = useFestivalStore((s) => festivalLoadState(s));
  if (!currentFestival) {
    // Every state shows a page heading; the name of the festival takes its place on the map.
    const pageHeading = <h1 className="type-heading text-text-primary">Map</h1>;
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

  const crewFacts = (
    <>
      {hasCrew && pointsFailed && points.length > 0 && (
        <p className="text-xs text-text-secondary">{COPY.meetingPoint.showingSaved}</p>
      )}
      {hasCrew && pointsFailed && points.length === 0 && (
        <div className="flex flex-wrap items-center gap-x-3 text-xs text-text-secondary">
          <p role="alert">{COPY.meetingPoint.loadFailed}</p>
          <button type="button" className="min-h-11 underline" onClick={() => void refetchPoints()}>
            {COPY.festivalLoad.retry}
          </button>
        </div>
      )}
      {!hasCrew && !crewPending && user && otherFestivalName && (
        <p className="text-xs text-text-secondary">
          {mapCrewHintCopy(true, otherFestivalName)}{' '}
          {/* -my-3 keeps the 44px target from opening a 44px line box. */}
          <Link to="/cards" className="-my-3 inline-flex min-h-11 items-center underline">
            Open Lineup
          </Link>
        </p>
      )}
    </>
  );

  return (
    <div className={PAGE}>
      <Suspense
        fallback={
          <>
            <MapHeader name={currentFestival.name}>{crewFacts}</MapHeader>
            <div role="status" className="flex flex-1 items-center justify-center bg-bg-secondary text-sm text-text-secondary">
              {MAP_COPY.loading}
            </div>
          </>
        }
      >
        <FestivalMap
          // Another festival is another map: nothing of the old one stays open.
          key={currentFestival.id}
          festival={mapFestival}
          crewId={crewPending ? undefined : hasCrew ? crewId : null}
          meetingPoints={hasCrew ? currentPoints : NO_POINTS}
          peers={peers}
          activeSosList={sosList}
          focusSosUserId={focusSosUserId}
          focusPinId={focusStage ?? null}
          onFocusHandled={onFocusHandled}
          onSetMeetingPoint={canAddPoint ? setMeetingPointAt : undefined}
          header={(model, onAct) => (
            <MapHeader
              name={currentFestival.name}
              model={model}
              onList={() => onAct({ do: 'view', view: { kind: model.view.kind === 'list' ? 'rest' : 'list' } })}
            >
              {crewFacts}
            </MapHeader>
          )}
          // The guide takes the place of the dock, so the page never shows two bars. The dock stays while the guide loads:
          // without its own Suspense the whole map would go away, and come back with a wrong size and camera.
          renderDock={(dock, guide) =>
            guide ? (
              <Suspense fallback={<MapDock {...dock} />}>
                <GuideDock dock={dock} guide={guide} />
              </Suspense>
            ) : (
              <MapDock {...dock} />
            )
          }
        />
      </Suspense>
    </div>
  );
}
