import { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, BackHandler, RefreshControl } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter, Stack } from 'expo-router';
import { selectMyPicks, useAuthStore, useCrewStore, useFestivalDataStore, useUIStore } from '@festie/shared/stores';
import { refreshDayOf, useCrewDayOf, useCrewPickLine, useFestival, useFestivalReadOnly, useWrapUpBalance } from '@festie/shared/hooks';
import { COPY } from '@festie/shared/constants';
import { GUIDE_BUTTON } from '@festie/shared/constants/guideCopy';
import type { FestivalSet } from '@festie/shared/types';
import {
  festivalLoadState,
  festivalTimeLabel,
  fmtZonedClock,
  isFixRecent,
  resolveFestivalTimeZone,
  selectNowNext,
  showsFestivalWeather,
  stageCoord,
  walkToStage,
} from '@festie/shared/utils';
import { makeStyles, typeScaleCap, typeStyle, useLargeText, useTokens } from '../hooks/useTokens';
import { useNow } from '../hooks/useNow';
import { useLastKnownFix } from '../hooks/useLastKnownFix';
import { setReturnTo } from '../lib/returnTo';
import { safeStageColor } from '../lib/stageColor';
import SosControl from '../components/SosControl';
import EmptyState from '../components/EmptyState';
import LoadErrorState from '../components/LoadErrorState';
import { Skeleton } from '../components/Skeleton';
import FreshnessChip from '../components/FreshnessChip';
import OfflineStatusChip from '../components/OfflineStatusChip';
import WeatherStrip from '../components/WeatherStrip';
import CaughtNowCard from '../components/CaughtNowCard';
import { DaylightToggle, LowPowerIndicator } from '../components/LowPowerControls';
import { CrewNow, CrewPrompt, CrewWrapUp, MeetNow, NowHero, UpNext } from '../components/NowSurface';
import Button from '../components/Button';
import GuideToSet from '../components/guide/GuideToSet';
import { GUIDE_PATH } from '../lib/guideRoute';
import { CREW_MEET_HREF, CREW_MEMBERS_HREF, SCHEDULE_HREF, meetHref } from '../lib/dayOfRoutes';

/** Placeholder for the hero, Up Next and crew cards while the festival loads; the label is the progressbar's name. */
function FestivalModeSkeleton() {
  const styles = useStyles();
  return (
    <View
      style={styles.content}
      accessible
      accessibilityRole="progressbar"
      accessibilityState={{ busy: true }}
      accessibilityLabel={`Loading ${COPY.nowNext.name}`}
      accessibilityLiveRegion="polite"
    >
      <Skeleton card height={120} />
      <Skeleton card height={168} />
      <Skeleton card height={96} />
    </View>
  );
}

/**
 * Now & Next: the day-of surface (a.k.a. festival mode), mirroring the web
 * /festival-mode route. Top to bottom: what is on now (or next, with where to
 * walk), where the crew is, where to meet, the rest of Up Next, then the
 * Daylight switch. Guests get NOW/NEXT from the whole lineup and a sign-in
 * prompt in the crew slot. After the festival only the wrap cards remain. Reads
 * only cached stores, so it works offline; the selectors live in @festie/shared
 * (utils/dayOf.ts).
 */
export default function FestivalModeScreen() {
  const t = useTokens();
  const styles = useStyles();
  const largeText = useLargeText();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const user = useAuthStore((s) => s.user);
  const theme = useUIStore((s) => s.theme);
  const currentFestival = useFestivalDataStore((s) => s.currentFestival);
  const festivals = useFestivalDataStore((s) => s.festivals);
  const festivalsLoading = useFestivalDataStore((s) => s.isLoading);
  const festivalsError = useFestivalDataStore((s) => s.error);
  const festivalsLoaded = useFestivalDataStore((s) => s.festivalsLoaded);
  const loadFestivals = useFestivalDataStore((s) => s.loadFestivals);
  // A cold start lands here before any screen has loaded the catalogue; without this the empty state never resolves.
  useEffect(() => {
    const { isLoading, error } = useFestivalDataStore.getState();
    if (!currentFestival && festivals.length === 0 && !isLoading && !error) {
      loadFestivals().catch(() => {});
    }
  }, [currentFestival, festivals.length, loadFestivals]);
  const loadState = festivalLoadState({ currentFestival, festivals, isLoading: festivalsLoading, error: festivalsError, festivalsLoaded });
  const sets = useFestivalDataStore((s) => s.sets) as FestivalSet[];
  const days = useFestivalDataStore((s) => s.days);
  const picks = useFestivalDataStore(selectMyPicks) ?? undefined;
  const meetingPoints = useCrewStore((s) => s.meetingPoints);
  const { getStageName, getStageColor } = useFestival();
  const getCrewLine = useCrewPickLine();
  const nowMs = useNow(60_000);

  const timeZone = resolveFestivalTimeZone(currentFestival);
  const timeLabel = festivalTimeLabel(timeZone, nowMs);
  const lineupMode = !user;
  const selection = useMemo(
    () => selectNowNext({ sets, days, picks: lineupMode ? undefined : (picks ?? {}), nowMs, timeZone }),
    [sets, days, picks, lineupMode, nowMs, timeZone],
  );
  const stages = useFestivalDataStore((s) => s.stages);
  const fix = useLastKnownFix();
  const next = selection.upcoming[0];
  const walk =
    next && isFixRecent(fix.at, nowMs)
      ? walkToStage(fix.coord, stageCoord(stages, next.set.stageId), next.start, nowMs)
      : null;
  const { crew, whereabouts, meet, crewStatus, retryCrews } = useCrewDayOf(nowMs, days, timeZone);
  const readOnly = useFestivalReadOnly();
  // On a past festival a meeting point is history, so nothing leads there.
  const meetTo = readOnly ? CREW_MEET_HREF : meetHref(meet, meetingPoints);
  const after = selection.phase === 'after';
  // A festival with no dates, or dates but no set times yet, has no schedule to download.
  const hasScheduleToSave = selection.phase !== 'none' && (selection.phase !== 'before' || selection.startsAtTimed);
  // While sets are live the hero cards are compact, so the next set follows them straight away instead of sitting below the crew.
  const liveNow = selection.current.length > 0;
  const crewId = crew?.id;
  const sosRow = !!currentFestival && !after && !!crewId;
  const { balance, balanceLoad } = useWrapUpBalance(crewId, after, user?.id);
  const moneyOwed = balance !== null && Math.abs(balance) > 0.01;

  const [refreshing, setRefreshing] = useState(false);
  const refresh = useCallback(async () => {
    if (!currentFestival) return;
    setRefreshing(true);
    await refreshDayOf(currentFestival.id, crewId, crewStatus, retryCrews);
    setRefreshing(false);
  }, [currentFestival, crewId, crewStatus, retryCrews]);

  // Native tabs can leave this pushed stack screen without an Android history
  // entry. Always return hardware Back to Schedule instead of exiting the app.
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        if (router.canGoBack()) router.back();
        else router.replace('/(tabs)');
        return true;
      });
      return () => subscription.remove();
    }, [router]),
  );

  const openSet = (set: FestivalSet) => router.push(`/set/${set.id}`);
  const heroShowsNext =
    selection.current.length === 0 && selection.phase === 'during' && (lineupMode || selection.todayCount > 0);
  const upNext = (
    <UpNext
      items={heroShowsNext ? selection.upcoming.slice(1) : selection.upcoming}
      nowMs={nowMs}
      timeZone={timeZone}
      b2bSeparator={currentFestival?.b2bSeparator}
      getStageName={getStageName}
      onOpenSet={openSet}
      getCrewLine={getCrewLine}
    />
  );

  return (
    <View style={[styles.screen, sosRow && { paddingBottom: insets.bottom }]}>
      <Stack.Screen options={{ title: COPY.nowNext.name, headerShown: true }} />
      {!currentFestival && loadState === 'error' ? (
        <LoadErrorState
          title={COPY.festivalLoad.errorTitle}
          message={festivalsError ?? COPY.festivalLoad.errorBody}
          action={{ label: COPY.festivalLoad.retry, onPress: () => void loadFestivals().catch(() => {}) }}
        />
      ) : !currentFestival && loadState === 'loading' ? (
        <FestivalModeSkeleton />
      ) : !currentFestival ? (
        <EmptyState
          icon="calendar-outline"
          title={COPY.festivalLoad.noneTitle}
          message={COPY.festivalLoad.noneBody}
          action={{ label: COPY.festivalLoad.noneCta, onPress: () => router.navigate(SCHEDULE_HREF) }}
        />
      ) : (
        <ScrollView
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void refresh()}
              tintColor={t.colors.accent.aqua}
              colors={[t.colors.accent.aqua]}
              progressBackgroundColor={t.colors.bg.secondary}
            />
          }
          contentContainerStyle={[
            styles.content,
            { paddingBottom: sosRow ? t.spacing[6] : Math.max(t.spacing[4], insets.bottom + t.spacing[2]) },
          ]}
        >
          <View style={styles.header}>
            <View style={[styles.headerRow, largeText && { flexDirection: 'column', alignItems: 'flex-start' }]}>
              <Text style={styles.festivalName} accessibilityRole="header" numberOfLines={2} maxFontSizeMultiplier={typeScaleCap('title')}>
                {currentFestival.name}
              </Text>
              {timeLabel && !after ? (
                <View style={[styles.clockWrap, largeText && { alignItems: 'flex-start' }]}>
                  <Text style={styles.clock} accessibilityLabel={`Festival time ${fmtZonedClock(nowMs, timeZone)}`}>
                    {fmtZonedClock(nowMs, timeZone)}
                  </Text>
                  <Text style={styles.clockCaption}>{timeLabel}</Text>
                </View>
              ) : null}
            </View>
            {after ? (
              <LowPowerIndicator />
            ) : (
              <View style={styles.metaRow}>
                <FreshnessChip surface="schedule" />
                {user && hasScheduleToSave ? <OfflineStatusChip /> : null}
                <LowPowerIndicator />
              </View>
            )}
          </View>

          <NowHero
            selection={selection}
            nowMs={nowMs}
            timeZone={timeZone}
            b2bSeparator={currentFestival.b2bSeparator}
            lineupMode={lineupMode}
            getStageName={getStageName}
            getStageColor={(stageId) => safeStageColor(getStageColor(stageId), t.colors.text.primary)}
            onOpenSet={openSet}
            onBrowse={() => router.navigate(SCHEDULE_HREF)}
            onWrap={user ? () => router.push('/wrap') : undefined}
            walk={walk}
            getCrewLine={getCrewLine}
            moneyOwed={moneyOwed}
          />

          {liveNow ? upNext : null}
          {next && selection.phase === 'during' && !readOnly ? <GuideToSet set={next.set} named /> : null}

          {showsFestivalWeather(selection, nowMs) ? <WeatherStrip festivalId={currentFestival.id} nowMs={nowMs} /> : null}

          {user ? (
            <CaughtNowCard
              key={currentFestival.id}
              festivalId={currentFestival.id}
              nowMs={nowMs}
              timeZone={timeZone}
              getStageName={getStageName}
              b2bSeparator={currentFestival.b2bSeparator}
            />
          ) : null}

          {!user && after ? null : !user ? (
            <CrewPrompt
              title="Find your crew here"
              body="Sign in to see where your friends are and where you're meeting."
              cta="Sign in"
              onPress={() => {
                setReturnTo('/festival-mode');
                router.push('/(auth)/login');
              }}
            />
          ) : after && crew ? (
            <CrewWrapUp
              crewName={crew.name}
              balance={balance}
              balanceFailed={balanceLoad === 'failed'}
              moneyOwed={moneyOwed}
              onSettle={() => router.push({ pathname: '/(tabs)/crew', params: { tab: 'money' } })}
              onCrewWrap={() => router.push({ pathname: '/wrap', params: { festival: currentFestival.id, tab: 'crew' } })}
            />
          ) : crew ? (
            <>
              <CrewNow crewName={crew.name} rows={whereabouts} onOpenCrew={() => router.navigate('/(tabs)/map')} onInviteCrew={() => router.push(CREW_MEMBERS_HREF)} />
              <MeetNow
                meet={meet}
                nowMs={nowMs}
                timeZone={timeZone}
                onOpen={() => router.push(meetTo)}
              />
              {meet && typeof meetTo !== 'string' && meetTo.pathname === GUIDE_PATH ? (
                <Button
                  variant="secondary"
                  icon="arrow-up"
                  label={GUIDE_BUTTON.guide}
                  accessibilityLabel={`${GUIDE_BUTTON.guide} to ${meet.label}`}
                  onPress={() => router.push(meetTo)}
                />
              ) : null}
            </>
          ) : after ? null : crewStatus === 'loading' ? (
            <CrewPrompt title="Finding your crew" body="Checking which crews you are in." live="polite" />
          ) : crewStatus === 'failed' ? (
            <CrewPrompt
              title="Couldn't load your crews"
              body="Check your connection and try again."
              cta="Try again"
              onPress={retryCrews}
              live="assertive"
            />
          ) : (
            <CrewPrompt
              title={`Start a crew for ${currentFestival.name}`}
              body="Start one or join with an invite code to see each other here. Crews of other festivals stay on the Crew tab."
              cta="Create or join a crew"
              onPress={() => router.push(CREW_MEET_HREF)}
            />
          )}

          {liveNow ? null : upNext}

          {/* Below the content: NOW comes first on this screen. After the festival a guest in Daylight keeps it, because
              guests have no other way to turn Daylight off. */}
          {after && (user || theme !== 'daylight') ? null : <DaylightToggle />}
        </ScrollView>
      )}
      {sosRow ? <SosControl docked crewId={crewId} /> : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  screen: {
    flex: 1,
    backgroundColor: t.colors.bg.primary,
  },
  content: {
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[4],
    gap: t.spacing[6],
  },
  header: { gap: t.spacing[2], marginBottom: -t.spacing[2] },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: t.spacing[3],
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
  festivalName: {
    ...typeStyle('title'),
    color: t.colors.text.primary,
    flex: 1,
  },
  clockWrap: { alignItems: 'flex-end' },
  clockCaption: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  clock: {
    ...typeStyle('numeral'),
    color: t.colors.text.secondary,
  },
}));
