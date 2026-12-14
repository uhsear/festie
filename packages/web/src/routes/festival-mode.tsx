import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useAuthStore, useCrewStore, useFestivalStore } from '@festie/shared/stores';
import { useUIStore } from '@festie/shared/stores/uiStore';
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
import { useLastKnownFix } from '../hooks/useLastKnownFix';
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
const PAGE = 'w-full min-w-0 max-w-[560px] lg:max-w-5xl mx-auto pb-[calc(20px+env(safe-area-inset-bottom,0px))]';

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

  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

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
  const { crew, whereabouts, meet } = useCrewDayOf(nowMs, days, timeZone);
  const after = selection.phase === 'after';
  const crewId = crew?.id;
  const expenseBalances = useCrewStore((s) => s.expenseBalances);
  const balance = expenseBalances.find((b) => b.userId === user?.id)?.balance ?? 0;

  useEffect(() => {
    if (after && crewId) useCrewStore.getState().loadExpenses(crewId).catch(() => {});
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

  if (!currentFestival) {
    if (loadState === 'loading') return <FestivalModeSkeleton />;
    if (loadState === 'error') {
      return (
        <div className={PAGE}>
          <FestivalLoadError />
        </div>
      );
    }
    return (
      <div className={PAGE}>
        <EmptyState
          icon={<CalendarX className="w-12 h-12" aria-hidden="true" />}
          title="No festival selected"
          description="Pick a festival to see what's on now, where your crew is, and where you meet."
          cta={{ label: 'Choose a festival', onClick: () => navigate({ to: '/cards' }) }}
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
  const goCrew = () => navigate({ to: '/crew' });
  // "Find your crew" is a locate action, so it opens the map as the mobile app does.
  const goMap = () => navigate({ to: '/map' });

  return (
    <div className={PAGE} data-testid="festival-mode-view">
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 empty:hidden" data-testid="fm-meta-row">
        <FreshnessChip surface="schedule" />
        {user && hasScheduleToSave ? <OfflineStatusChip /> : null}
      </div>
      {/* Phone: one column in priority order (order-*). Desktop: two columns;
          `contents` lets the children join the phone column directly. */}
      {/* A section that renders nothing leaves an empty wrapper, which `empty:hidden` takes out of the flex gap
          (three of them stacked a 70px dead band under the hero). */}
      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-2 lg:gap-8 lg:items-start">
        <div className="contents lg:flex lg:flex-col lg:gap-6">
          <div className="order-1">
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
          <div className={liveNow ? 'order-1 empty:hidden' : 'order-4 empty:hidden'}>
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
          {showsFestivalWeather(selection, nowMs) ? (
            <div className="order-1 empty:hidden">
              <WeatherStrip festivalId={currentFestival.id} nowMs={nowMs} />
            </div>
          ) : null}
          {user ? (
            <div className="order-1 empty:hidden">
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
        </div>
        <div className="contents lg:flex lg:flex-col lg:gap-6">
          <div className="order-2">
            {!user ? (
              <CrewPrompt
                title="Find your crew here"
                body="Sign in to see where your friends are and where you're meeting."
                cta="Sign in"
                onAction={() => navigate({ to: '/login', search: { next: '/festival-mode' } })}
              />
            ) : crew && after ? (
              <CrewWrapUpCard
                crewName={crew.name}
                balance={balance}
                crewId={crew.id}
                festivalId={currentFestival.id}
                onSettle={() => navigate({ to: '/crew', search: { tab: 'money' } })}
              />
            ) : crew ? (
              <CrewNowSection crewName={crew.name} rows={whereabouts} onOpenCrew={goMap} />
            ) : (
              <CrewPrompt
                title={`Start a crew for ${currentFestival.name}`}
                body="Start one or join with an invite code to see each other here. Crews of other festivals stay on the Crew tab."
                cta="Start or join a crew"
                onAction={goCrew}
              />
            )}
          </div>
          {crew && !after && (
            <div className="order-3">
              <MeetNowCard meet={meet} nowMs={nowMs} timeZone={timeZone} onOpenMeet={goCrew} />
            </div>
          )}
        </div>
      </div>

    </div>
  );
}
