import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useAuthStore, useCrewStore, useFestivalStore } from '@festie/shared/stores';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { COPY } from '@festie/shared/constants';
import { useCrewDayOf, useCrewPickLine, useFestival } from '@festie/shared/hooks';
import {
  festivalLoadState,
  isFixRecent,
  resolveFestivalTimeZone,
  resolveStageColor,
  selectNowNext,
  showsFestivalWeather,
  stageCoord,
  walkToStage,
} from '@festie/shared/utils';
import FestivalLoadError from '../components/features/FestivalLoadError';
import EmptyState from '../components/ui/EmptyState';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';
import RefreshableView from '../components/layout/RefreshableView';
import { useLastKnownFix } from '../hooks/useLastKnownFix';
import { useNow } from '../hooks/useSetStatus';
import NowHero from '../components/festival-mode/NowHero';
import UpNextList from '../components/festival-mode/UpNextList';
import WeatherStrip from '../components/festival-mode/WeatherStrip';
import CaughtNowCard from '../components/festival-mode/CaughtNowCard';
import OfflineStatusChip from '../components/features/OfflineStatusChip';
import FreshnessChip from '../components/features/FreshnessChip';
import FestivalModeSkeleton from '../components/ui/skeletons/FestivalModeSkeleton';
import { CrewNowSection, CrewPrompt, CrewWrapUpCard, MeetNowCard } from '../components/festival-mode/CrewNow';
import { CalendarX } from 'lucide-react';

export default function FestivalModeView() {
  return (
    <RenderErrorBoundary name="festival-mode">
      <FestivalModeViewInner />
    </RenderErrorBoundary>
  );
}

// `w-full` matters: an auto-margined item in the shell's flex column otherwise
// shrinks to its content width and clips at 320 px.
// `flex-1` makes the page fill the shell, so the guest footer after it stays at the bottom whether the page is the skeleton or the content.
const PAGE = 'flex-1 w-full min-w-0 max-w-[560px] lg:max-w-5xl mx-auto pb-[calc(20px+env(safe-area-inset-bottom,0px))]';

/**
 * The day-of Now surface. Phone order, top to bottom: what is on now (or
 * next), where the crew is, where to meet, the rest of Up Next, then
 * settings. Desktop puts the crew column beside the schedule column.
 */
function FestivalModeViewInner() {
  const user = useAuthStore((s) => s.user);
  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const sets = useFestivalStore((s) => s.sets);
  const days = useFestivalStore((s) => s.days);
  const stages = useFestivalStore((s) => s.stages);
  const picks = useFestivalStore((s) => s.currentProfile?.picks);
  const setDetailSet = useUIStore((s) => s.setDetailSet);
  const { getStageName, getStageColor: getStageColorRaw } = useFestival();
  const getCrewLine = useCrewPickLine();
  const getStageColor = (stageId: string) => resolveStageColor(getStageColorRaw(stageId), 'var(--color-text-primary)');
  const navigate = useNavigate();

  // The header clock reads the same shared tick, which also catches up when the tab returns.
  const nowMs = useNow();

  const timeZone = resolveFestivalTimeZone(currentFestival);
  const lineupMode = !user;
  const selection = useMemo(
    () => selectNowNext({ sets, days, picks: lineupMode ? undefined : (picks ?? {}), nowMs, timeZone }),
    [sets, days, picks, lineupMode, nowMs, timeZone],
  );
  const fix = useLastKnownFix();
  const next = selection.upcoming[0];
  const walk =
    next && isFixRecent(fix.at, nowMs)
      ? walkToStage(fix.coord, stageCoord(stages, next.set.stageId), next.start, nowMs)
      : null;
  const { crew, whereabouts, meet, crewStatus, retryCrews } = useCrewDayOf(nowMs, days, timeZone);
  const after = selection.phase === 'after';
  const crewId = crew?.id;
  const expenseBalances = useCrewStore((s) => s.expenseBalances);
  // "All settled up" is only true once this crew's balances loaded, so the card waits for the fetch.
  const [loaded, setLoaded] = useState<{ crewId: string; status: 'ready' | 'failed' } | null>(null);
  const balanceLoad = loaded && loaded.crewId === crewId ? loaded.status : 'loading';
  const balance = balanceLoad === 'ready' ? (expenseBalances.find((b) => b.userId === user?.id)?.balance ?? 0) : null;

  useEffect(() => {
    if (!after || !crewId) return;
    let cancelled = false;
    useCrewStore
      .getState()
      .loadExpenses(crewId)
      .then(() => !cancelled && setLoaded({ crewId, status: 'ready' }))
      .catch(() => !cancelled && setLoaded({ crewId, status: 'failed' }));
    return () => {
      cancelled = true;
    };
  }, [after, crewId]);

  const loadState = useFestivalStore((s) => festivalLoadState(s));
  const festivalCount = useFestivalStore((s) => s.festivals.length);
  const catalogueBusy = useFestivalStore((s) => s.isLoading || !!s.error);
  const loadFestivals = useFestivalStore((s) => s.loadFestivals);
  // A cold deep link lands here before any screen has loaded the catalogue; without this the load state never resolves.
  const requestedLoad = useRef(false);
  useEffect(() => {
    if (requestedLoad.current || currentFestival || festivalCount > 0 || catalogueBusy) return;
    requestedLoad.current = true;
    loadFestivals().catch(() => {});
  }, [currentFestival, festivalCount, catalogueBusy, loadFestivals]);

  // Set times and crew positions change during the day. This page reads zustand stores, not react-query,
  // so a pull reloads the festival, then the crew's day-of data (the same as the phone app).
  const refresh = useCallback(async () => {
    if (!currentFestival) return;
    try {
      await useFestivalStore.getState().selectFestival(currentFestival.id);
    } catch {
      // The persisted copy keeps rendering; FreshnessChip shows how old it is.
    }
    if (crewId) {
      const store = useCrewStore.getState();
      await Promise.allSettled([store.loadStatuses(crewId), store.loadMeetingPoints(crewId)]);
    } else if (crewStatus === 'failed') retryCrews();
  }, [currentFestival, crewId, crewStatus, retryCrews]);

  if (!currentFestival) {
    if (loadState === 'loading') {
      return (
        <div className="flex flex-1 flex-col">
          <FestivalModeSkeleton />
        </div>
      );
    }
    if (loadState === 'error') {
      return (
        <div className={PAGE}>
          <h1 className="sr-only">{COPY.nowNext.name}</h1>
          <FestivalLoadError />
        </div>
      );
    }
    return (
      <div className={PAGE}>
        <EmptyState
          icon={<CalendarX className="w-12 h-12" aria-hidden="true" />}
          headingLevel={1}
          title={COPY.festivalLoad.noneTitle}
          description={COPY.festivalLoad.noneBody}
          cta={{ label: COPY.festivalLoad.noneCta, onClick: () => navigate({ to: '/cards' }) }}
        />
      </div>
    );
  }

  // The hero shows the next set when nothing is live, so the list skips it.
  const heroShowsNext = selection.current.length === 0 && selection.phase === 'during' && (lineupMode || selection.todayCount > 0);
  const upNext = heroShowsNext ? selection.upcoming.slice(1) : selection.upcoming;
  // While sets are live the hero cards are compact, so the next set follows them straight away instead of sitting below the crew.
  const liveNow = selection.current.length > 0;
  // A festival with no dates, or dates but no set times yet, has no schedule to download.
  const hasScheduleToSave = selection.phase !== 'none' && (selection.phase !== 'before' || selection.startsAtTimed);
  const goCrew = () => navigate({ to: '/crew', search: { tab: 'find' } });
  // "Find your crew" is a locate action, so it opens the map as the mobile app does.
  const goMap = () => navigate({ to: '/map' });
  // With nobody else in the crew the fix is an invite, which lives on the Members tab.
  const goMembers = () => navigate({ to: '/crew', search: { tab: 'members' } });

  const upNextEl = (
    <div className="empty:hidden lg:col-start-1">
      <UpNextList
        items={upNext}
        nowMs={nowMs}
        timeZone={timeZone}
        b2bSeparator={currentFestival.b2bSeparator}
        getStageName={getStageName}
        onOpenSet={setDetailSet}
        getCrewLine={getCrewLine}
      />
    </div>
  );
  // After the festival a crew-less user or guest has nothing to start, so the slot stays empty.
  let crewSlot: ReactNode = null;
  if (user && crew && after) {
    crewSlot = (
      <CrewWrapUpCard
        crewName={crew.name}
        balance={balance}
        balanceFailed={balanceLoad === 'failed'}
        crewId={crew.id}
        festivalId={currentFestival.id}
        onSettle={() => navigate({ to: '/crew', search: { tab: 'money' } })}
      />
    );
  } else if (user && crew) {
    crewSlot = <CrewNowSection crewName={crew.name} rows={whereabouts} onOpenCrew={goMap} onInviteCrew={goMembers} />;
  } else if (!after && !user) {
    crewSlot = (
      <CrewPrompt
        title="Find your crew here"
        body="Sign in to see where your friends are and where you're meeting."
        cta="Sign in"
        onAction={() => navigate({ to: '/login', search: { next: '/festival-mode' } })}
      />
    );
  } else if (!after && crewStatus === 'loading') {
    crewSlot = <CrewPrompt title="Finding your crew" body="Checking which crews you are in." live="status" />;
  } else if (!after && crewStatus === 'failed') {
    crewSlot = (
      <CrewPrompt
        title="Couldn't load your crews"
        body="Check your connection and try again."
        cta="Try again"
        onAction={retryCrews}
        live="alert"
      />
    );
  } else if (!after) {
    crewSlot = (
      <CrewPrompt
        title={`Start a crew for ${currentFestival.name}`}
        body="Start one or join with an invite code to see each other here. Crews of other festivals stay on the Crew tab."
        cta="Start or join a crew"
        onAction={goCrew}
      />
    );
  }

  return (
    <RefreshableView onRefresh={refresh} className="flex grow shrink-0 flex-col">
    <div className={PAGE} data-testid="festival-mode-view">
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 empty:hidden" data-testid="fm-meta-row">
        <FreshnessChip surface="schedule" />
        {user && hasScheduleToSave ? <OfflineStatusChip /> : null}
      </div>
      {/* The DOM follows the phone order (hero, live Up Next, weather, caught, crew, meet, Up Next) so keyboard and
          screen-reader order match what sighted users see. Desktop pins the left column items to column 1 and the
          crew group to column 2, spanning the rows beside them. A section that renders nothing leaves an empty
          wrapper, which `empty:hidden` takes out of the gap. */}
      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-2 lg:gap-x-8 lg:gap-y-6 lg:items-start">
        <div className="lg:col-start-1">
          <NowHero
            selection={selection}
            nowMs={nowMs}
            timeZone={timeZone}
            b2bSeparator={currentFestival.b2bSeparator}
            lineupMode={lineupMode}
            getStageName={getStageName}
            getStageColor={getStageColor}
            festivalName={currentFestival.name}
            onOpenSet={setDetailSet}
            onBrowse={() => navigate({ to: '/cards' })}
            onWrap={user ? () => navigate({ to: '/wrap' }) : undefined}
            walk={walk}
            getCrewLine={getCrewLine}
          />
        </div>
        {liveNow ? upNextEl : null}
        {showsFestivalWeather(selection, nowMs) ? (
          <div className="empty:hidden lg:col-start-1">
            <WeatherStrip festivalId={currentFestival.id} nowMs={nowMs} />
          </div>
        ) : null}
        {user ? (
          <div className="empty:hidden lg:col-start-1">
            <CaughtNowCard
              key={currentFestival.id}
              festivalId={currentFestival.id}
              nowMs={nowMs}
              timeZone={timeZone}
              getStageName={getStageName}
              b2bSeparator={currentFestival.b2bSeparator}
            />
          </div>
        ) : null}
        {crewSlot || (crew && !after) ? (
          <div className="flex flex-col gap-6 lg:col-start-2 lg:row-start-1 lg:row-span-4">
            {crewSlot}
            {crew && !after && <MeetNowCard meet={meet} nowMs={nowMs} timeZone={timeZone} onOpenMeet={() => navigate({ to: '/crew', search: { tab: 'find', ...(meet?.id ? { mp: meet.id } : {}) } })} />}
          </div>
        ) : null}
        {liveNow ? null : upNextEl}
      </div>
    </div>
    </RefreshableView>
  );
}
