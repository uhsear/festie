import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { View, Text, ScrollView, FlatList, Platform, Share, useWindowDimensions, type HostInstance, type LayoutChangeEvent, type ScrollViewInstance } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import * as Linking from 'expo-linking';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useFestivalArchivedById } from '@festie/shared/hooks';
import { fetchCrewWrap, fetchWrap, isApiClientError, mapErrorToUserMessage } from '@festie/shared/services';
import { useFestivalDataStore, useCrewStore, useAuthStore, useUIStore } from '@festie/shared/stores';
import { useArtistSheetStore } from '@festie/shared/stores/artistSheetStore';
import { artistTargetFromName } from '@festie/shared/utils/artistSheet';
import { artistOf, buildWrapCards, CAUGHT_COPY, caughtStaysEmpty, crewAwardRows, crewWrapCaption, crewWrapView, CREW_SHARE_LOCKED, formatAmount, LOVED_SECTION_LABEL, lovedTogetherLabel, overlapText, isWrapUnlocked, festivalLoadState, lovedByLabel, selectSetsToRate, sortRatingsForWrap, WRAP_TAB_LABELS, wrapByline, wrapHandle, wrapCardShareText, crewWrapShareText, withLink, buildFestivalPageUrl, buildHomeUrl } from '@festie/shared/utils';
import type { WrapResponse } from '@festie/shared/types';
import { SCHEDULE_HREF } from '../lib/dayOfRoutes';
import { COPY, RATING_LABEL, signInTo } from '@festie/shared/constants';
import { makeStyles, typeStyle, typeScaleCap, useLargeText, useTokens, iconSize, MAX_FONT_SCALE } from '../hooks/useTokens';
import AppSwitch from '../components/AppSwitch';
import AppPressable from '../components/AppPressable';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { RATING_IONICON } from '../lib/ratingIcon';
import { CONCEPT_IONICON } from '../lib/conceptIcons';
import { decideOpenOnCrew } from '../lib/wrapTab';
import Animated, {
  useSharedValue,
  withTiming,
  Easing,
  runOnJS,
  Extrapolation,
  interpolate,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  type SharedValue,
} from 'react-native-reanimated';
import { useHaptics } from '../hooks/useHaptics';
import { atSnapPoint, cardSettle } from '../lib/wrapPager';
import EmptyState from '../components/EmptyState';
import Button from '../components/Button';
import LoadErrorState from '../components/LoadErrorState';
import SectionLabel from '../components/SectionLabel';
import SegmentedControl from '../components/SegmentedControl';
import { Skeleton, SkeletonGroup } from '../components/Skeleton';
import { ArtistNameRow } from '../components/ArtistName';
import CrewWrapPoster, { type CrewWrapData } from '../components/CrewWrapPoster';
import WrapCardPoster from '../components/wrap/WrapCardPoster';

/** The festival's public page when it has one, else the home page. Wraps have no page of their own. */
function useWrapUrl(festivalId: string | undefined): string {
  const slug = useFestivalDataStore((s) => (s.currentFestival?.id === festivalId ? s.currentFestival?.slug : null));
  return slug ? buildFestivalPageUrl(slug) : buildHomeUrl();
}

/** Why a wrap failed to load: an API failure says offline or server trouble, anything else gets the fallback. */
const loadErrorText = (e: unknown, fallback: string) => (isApiClientError(e) ? mapErrorToUserMessage(e, fallback) : fallback);

/** A failed capture or share sheet degrades to a text share, after saying so. A dismissed sheet shares nothing. */
async function fallBackToText(e: unknown, shareText: () => Promise<void>) {
  if (e instanceof Error && /cancel|dismiss/i.test(e.message)) return;
  useUIStore.getState().showToast("Couldn't create the image. Sharing text instead.", { kind: 'info' });
  await shareText();
}

/**
 * Festival Wrap: a row of swipeable cards built from the sets you picked and
 * rated (GET /ratings/wrap/:festivalId), each shareable as a 1080x1920 PNG.
 * Opens the festival named by the `festival` param, else the current one.
 */
export default function WrapScreen() {
  const t = useTokens();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const largeText = useLargeText();
  const { festival, tab: tabParam } = useLocalSearchParams<{ festival?: string; tab?: string }>();

  const currentFestival = useFestivalDataStore((s) => s.currentFestival);
  const festivals = useFestivalDataStore((s) => s.festivals);
  const festivalsLoading = useFestivalDataStore((s) => s.isLoading);
  const festivalsError = useFestivalDataStore((s) => s.error);
  const festivalsLoaded = useFestivalDataStore((s) => s.festivalsLoaded);
  const loadFestivals = useFestivalDataStore((s) => s.loadFestivals);
  const activeCrew = useCrewStore((s) => s.activeCrew);
  const user = useAuthStore((s) => s.user);
  const username = user?.username ?? null;
  const showHandle = useUIStore((s) => s.wrapShowHandle);
  const setShowHandle = useUIStore((s) => s.setWrapShowHandle);

  const festivalId = festival ?? currentFestival?.id;
  const crewParam = activeCrew && activeCrew.festivalId === festivalId ? activeCrew.id : undefined;

  const archived = useFestivalArchivedById(festivalId);

  const [tab, setTab] = useState<'me' | 'crew'>(tabParam === 'crew' ? 'crew' : 'me');
  // A link or a tap names the tab; until then the wrap's first load decides.
  const [tabChosen, setTabChosen] = useState(tabParam === 'crew');
  const selectTab = (next: 'me' | 'crew') => {
    setTab(next);
    setTabChosen(true);
  };
  // Keyed by festival and crew, so another festival's wrap never shows while its own loads or fails.
  const wrapKey = `${festivalId}|${crewParam}`;
  const [loaded, setLoaded] = useState<{ key: string; res: WrapResponse; openOnCrew: boolean | null } | null>(null);
  const data = loaded?.key === wrapKey ? loaded.res : null;
  const [error, setError] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [cardIndex, setCardIndex] = useState(0);
  const [reachedEnd, setReachedEnd] = useState(false);
  const [showAllRated, setShowAllRated] = useState(false);
  // Bumped by the error-state "Try again" action.
  const [reloadKey, setReloadKey] = useState(0);
  const posterRef = useRef<HostInstance>(null);
  const cardListRef = useRef<FlatList>(null);
  // State, not a ref object: body() runs during render, where react-hooks/refs forbids passing a ref.
  const [bodyScroll, setBodyScroll] = useState<ScrollViewInstance | null>(null);
  const [ratedListY, setRatedListY] = useState(0);
  // The scroll view's own size: what is left of the window under the header and tabs.
  const [view, setView] = useState({ width: 0, height: 0 });
  const onViewLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setView((v) => (v.width === width && v.height === height ? v : { width, height }));
  }, []);
  const onRatedLayout = useCallback((e: LayoutChangeEvent) => setRatedListY(e.nativeEvent.layout.y), []);
  const reduceMotion = useReduceMotion();
  const haptics = useHaptics();
  // The pager's scroll position: cards and dots follow it on the UI thread, with no React render per frame.
  const pagerX = useSharedValue(0);
  const onPagerScroll = useAnimatedScrollHandler((e) => {
    pagerX.value = e.contentOffset.x;
  });
  // The card last at rest. cardIndex cannot serve: a dot tap moves it before the card arrives.
  const [settledCard, setSettledCard] = useState(0);

  // Refetch on every focus: Rate and Caught change what the wrap shows, and Back returns to this mounted screen.
  useFocusEffect(
    useCallback(() => {
      if (!festivalId || !user) return;
      let cancelled = false;
      setError(null);
      fetchWrap(festivalId, crewParam)
        .then((res) => {
          if (cancelled) return;
          setLoaded((p) => ({ key: wrapKey, res, openOnCrew: decideOpenOnCrew(p?.key === wrapKey ? p.openOnCrew : null, res) }));
        })
        .catch((e: unknown) => {
          if (!cancelled) setError(loadErrorText(e, `Something went wrong loading your ${COPY.wrap.name}.`));
        });
      return () => {
        cancelled = true;
      };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reloadKey is the retry trigger: bumping it refetches
    }, [festivalId, user, crewParam, reloadKey, wrapKey]),
  );

  // Stage colours come from the loaded festival; another festival's wrap gets neutral rails.
  const stages = useFestivalDataStore((s) => (s.currentFestival?.id === festivalId ? s.stages : undefined));
  const cards = useMemo(() => (data ? buildWrapCards(data, stages) : []), [data, stages]);
  const toRate = useMemo(() => (data ? selectSetsToRate([...data.planned, ...(data.caughtExtra ?? [])], data.festival).length : 0), [data]);
  const allSorted = useMemo(() => sortRatingsForWrap(data?.allRatings ?? []), [data?.allRatings]);
  const unlocked = !!data && isWrapUnlocked(data.festival);
  const festivalName = data?.festival.name ?? '';
  const wrapUrl = useWrapUrl(festivalId);
  const byline = data ? wrapByline(data.festival, username, showHandle) : null;
  const handle = wrapHandle(username, showHandle);
  const current = cards[Math.min(cardIndex, Math.max(cards.length - 1, 0))];
  const shownTab = !tabChosen && loaded?.key === wrapKey && loaded.openOnCrew ? 'crew' : tab;

  const settleCard = useCallback(
    (i: number) => {
      const feel = cardSettle(i, settledCard, cards.length - 1, reachedEnd);
      setSettledCard(i);
      setCardIndex(i);
      if (feel) haptics[feel]();
      if (feel === 'success') setReachedEnd(true);
    },
    [cards.length, haptics, reachedEnd, settledCard],
  );

  // The dots are the non-swipe way to move between cards (screen readers, switch control).
  const goToCard = useCallback(
    (i: number) => {
      cardListRef.current?.scrollToIndex({ index: i, animated: !reduceMotion });
      setCardIndex(i);
      // No scroll-end event follows a jump, or a list of one card that cannot move.
      if (reduceMotion || cards.length === 1) settleCard(i);
    },
    [cards.length, reduceMotion, settleCard],
  );

  const shareText = async () => {
    if (!current) return;
    try {
      await Share.share({ message: withLink(wrapCardShareText(current, festivalName), wrapUrl) });
    } catch {
      // Share.share resolves on dismissal, so a throw is a real failure.
      useUIStore.getState().showToast("Couldn't share that card. Try again.", { kind: 'error' });
    }
  };

  // Capture the off-screen 1080x1920 card to a PNG and share it; fall back to
  // the plain-text share if capture or the share sheet is unavailable.
  const handleShare = async () => {
    if (!current || sharing) return;
    setSharing(true);
    try {
      const uri = await captureRef(posterRef, {
        format: 'png',
        quality: 1,
        width: 1080,
        height: 1920,
        result: 'tmpfile',
      });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: 'image/png',
          UTI: 'public.png',
          dialogTitle: `Share your ${COPY.wrap.name}`,
        });
      } else {
        await shareText();
      }
    } catch (e) {
      await fallBackToText(e, shareText);
    } finally {
      setSharing(false);
    }
  };

  // One fixed position above both views, so a switch keeps the tab (and screen-reader focus) where it is.
  const tabBarEl = (
    <View style={styles.tabBar}>
      <SegmentedControl
        options={[
          { value: 'me', label: WRAP_TAB_LABELS.me },
          { value: 'crew', label: WRAP_TAB_LABELS.crew },
        ]}
        value={shownTab}
        onChange={selectTab}
        accessibilityLabel="Festival Wrap"
        showHeading={false}
      />
    </View>
  );

  const body = () => {
    if (!festivalId) {
      const loadState = festivalLoadState({ currentFestival, festivals, isLoading: festivalsLoading, error: festivalsError, festivalsLoaded });
      if (loadState === 'loading') return <WrapSkeleton />;
      if (loadState === 'error') {
        return (
          <LoadErrorState
            title={COPY.festivalLoad.errorTitle}
            message={festivalsError ?? COPY.festivalLoad.errorBody}
            action={{ label: COPY.festivalLoad.retry, onPress: () => void loadFestivals().catch(() => {}) }}
          />
        );
      }
      return (
        <EmptyState
          icon={CONCEPT_IONICON.wrap}
          title="Select a festival first"
          message={`Your ${COPY.wrap.name} appears here once a festival ends.`}
          action={{ label: COPY.festivalLoad.noneCta, onPress: () => router.navigate(SCHEDULE_HREF) }}
        />
      );
    }
    if (!user) {
      return (
        <EmptyState
          icon={CONCEPT_IONICON.wrap}
          title={COPY.auth.signInRequired}
          message={signInTo(`see your ${COPY.wrap.name}`)}
          action={{ label: COPY.auth.signIn, onPress: () => router.push('/(auth)/login') }}
        />
      );
    }
    if (error && !data) {
      return (
        <LoadErrorState
          title={`Couldn't load your ${COPY.wrap.name}`}
          message={error}
          action={{ label: 'Try again', onPress: () => setReloadKey((k) => k + 1) }}
        />
      );
    }
    if (!data) return <WrapSkeleton />;
    if (!unlocked) {
      return (
        <WrapPending title={COPY.wrap.pending.title} message={COPY.wrap.pending.description} />
      );
    }
    if (cards.length === 0) {
      return archived ? (
        <WrapPending title={COPY.wrap.emptyEnded.title} message={COPY.wrap.emptyEnded.description} />
      ) : (
        <WrapPending
          title={COPY.wrap.empty.title}
          message={COPY.wrap.empty.description}
          action={
            archived === false
              ? { label: COPY.wrap.empty.cta, onPress: () => router.push({ pathname: '/caught', params: { festival: festivalId } }) }
              : undefined
          }
        />
      );
    }

    const bottomPad = Math.max(t.spacing[4], insets.bottom + t.spacing[2]);
    // Room for the dots and Share under the card: top padding, two gaps, a 44 pt dot row and a 48 pt button.
    const cardH = view.height - t.spacing[4] - 2 * t.spacing[3] - 44 - 48 - bottomPad;
    // 64 keeps the next card's edge in view; 200 keeps a short phone's card readable, and the page scrolls.
    const cardW = Math.max(200, Math.min((cardH * POSTER_W) / POSTER_H, view.width - 64, MAX_PREVIEW_W));
    const cardStep = cardW + t.spacing[3];
    const handleText = `Show @${username} on cards`;
    const rateNext = archived === false && toRate > 0;

    return (
      <ScrollView
        ref={setBodyScroll}
        onLayout={onViewLayout}
        contentContainerStyle={[styles.content, { paddingBottom: bottomPad }]}
      >
        <View style={styles.posterBlock}>
          <View>
            <Animated.FlatList
              // Remount on a size change (rotation, split view) so the list opens on the current card, not a stale pixel offset.
              key={`${view.width}x${cardW}`}
              ref={cardListRef}
              initialScrollIndex={Math.min(cardIndex, cards.length - 1)}
              data={view.height > 0 ? cards : []}
              horizontal
              snapToInterval={cardStep}
              decelerationRate="fast"
              disableIntervalMomentum
              contentContainerStyle={{ paddingHorizontal: (view.width - cardStep) / 2 }}
              showsHorizontalScrollIndicator={false}
              keyExtractor={(c) => c.kind}
              onScroll={onPagerScroll}
              // A fresh list opens on the current card without a scroll event.
              onLayout={() => {
                pagerX.value = Math.min(cardIndex, cards.length - 1) * cardStep;
              }}
              onMomentumScrollEnd={(e) => {
                if (!atSnapPoint(e.nativeEvent.contentOffset.x / cardStep)) return;
                settleCard(Math.max(0, Math.min(Math.round(e.nativeEvent.contentOffset.x / cardStep), cards.length - 1)));
              }}
              getItemLayout={(_, i) => ({ length: cardStep, offset: cardStep * i, index: i })}
              renderItem={({ item, index }) => (
                <View
                  style={{ width: cardStep }}
                  accessible
                  accessibilityLabel={`Card ${index + 1} of ${cards.length}. ${wrapCardShareText(item, festivalName).replace(/\n/g, '. ')}`}
                >
                  <PagerCard index={index} x={pagerX} step={cardStep} width={cardW} still={reduceMotion}>
                    <PosterPreview width={cardW}>
                      <WrapCardPoster card={item} festivalName={festivalName} byline={byline} handle={handle} pointScale={cardW / POSTER_W} />
                    </PosterPreview>
                  </PagerCard>
                </View>
              )}
            />
            {/* iOS holds the back swipe until the pager under the finger lets go, which it never does.
                A touch that starts on this strip does not reach the pager. */}
            {Platform.OS === 'ios' ? (
              <View
                style={styles.backSwipeEdge}
                collapsable={false}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              />
            ) : null}
          </View>
          <View style={[styles.dots, styles.posterInset]}>
            {cards.map((c, i) => (
              <AppPressable
                key={c.kind}
                onPress={() => goToCard(i)}
                style={styles.dotTarget}
                accessibilityRole="button"
                accessibilityLabel={`${c.kicker.charAt(0)}${c.kicker.slice(1).toLowerCase()}, card ${i + 1} of ${cards.length}`}
                accessibilityState={{ selected: i === cardIndex }}
              >
                <PagerDot index={i} x={pagerX} step={cardStep} selected={i === cardIndex} still={reduceMotion} />
              </AppPressable>
            ))}
          </View>
          <Button
            label="Share this card"
            icon="share-outline"
            loading={sharing}
            loadingLabel="Preparing…"
            onPress={() => void handleShare()}
            style={styles.posterInset}
          />
        </View>

        {username ? (
          <AppPressable
            style={styles.handleRow}
            onPress={() => setShowHandle(!showHandle)}
            activeOpacity={0.7}
            accessibilityRole="switch"
            accessibilityLabel={handleText}
            accessibilityState={{ checked: showHandle }}
          >
            <Text style={styles.handleLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {handleText}
            </Text>
            <AppSwitch style={{ alignSelf: 'center' }} value={showHandle} onValueChange={setShowHandle} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden />
          </AppPressable>
        ) : null}

        {caughtStaysEmpty(data, archived) ? null : (
          <AppPressable
            style={styles.nextRow}
            onPress={() =>
              router.push(
                rateNext
                  ? { pathname: '/rate', params: { festival: festivalId } }
                  : { pathname: '/caught', params: { festival: festivalId } },
              )
            }
            accessibilityRole="link"
            accessibilityLabel={rateNext ? `Rate your night, ${toRate} left` : CAUGHT_COPY.title}
          >
            <Text style={styles.nextTitle}>{rateNext ? 'Rate your night' : CAUGHT_COPY.title}</Text>
            {rateNext ? <Text style={styles.superSub}>{`${toRate} left`}</Text> : null}
            <Ionicons name="chevron-forward" size={iconSize.xs} color={t.colors.text.muted} />
          </AppPressable>
        )}

        {allSorted.length > 0 ? (
          <View onLayout={onRatedLayout}>
            <SectionLabel>Everything you rated</SectionLabel>
            {(showAllRated ? allSorted : allSorted.slice(0, RATED_PREVIEW_ROWS)).map((s, i, shown) => {
              // Beside the name the stage gives way; at large text it goes below, so the name keeps the row.
              const stage = s.stageName ? (
                <Text
                  style={[styles.allStage, !largeText && styles.allStageBeside]}
                  numberOfLines={largeText ? undefined : 1}
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                >
                  {s.stageName}
                </Text>
              ) : null;
              return (
                <ArtistNameRow
                  key={s.setId}
                  name={artistOf(s)}
                  detail={[RATING_LABEL[s.rating] ?? `${s.rating}/5`, s.stageName].filter(Boolean).join(', ')}
                  style={[styles.allRow, i === shown.length - 1 && styles.allRowLast]}
                >
                  <RatingTag rating={s.rating} compact />
                  <View style={styles.allCell}>
                    <Text style={styles.allArtistText} numberOfLines={largeText ? undefined : 2} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                      {artistOf(s)}
                    </Text>
                    {largeText ? stage : null}
                  </View>
                  {largeText ? null : stage}
                  <Ionicons name="chevron-forward" size={iconSize.xs} color={t.colors.text.muted} />
                </ArtistNameRow>
              );
            })}
            {allSorted.length > RATED_PREVIEW_ROWS ? (
              <Button
                label={showAllRated ? 'Show fewer' : `Show all ${allSorted.length}`}
                variant="ghost"
                accessibilityState={{ expanded: showAllRated }}
                onPress={() => {
                  // Collapsing from the bottom of a long list would strand the user below it: return to the section heading.
                  if (showAllRated) bodyScroll?.scrollTo({ y: ratedListY, animated: false });
                  setShowAllRated((v) => !v);
                }}
              />
            ) : null}
          </View>
        ) : null}
      </ScrollView>
    );
  };

  // Tab bar: Personal vs Crew wrap. Shown once the wrap is unlocked, and while it loads so it does not pop in.
  const showTabs = unlocked || (!!festivalId && !!user && !data && !error);

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: COPY.wrap.name, headerShown: true }} />
      {showTabs ? tabBarEl : null}

      {unlocked && shownTab === 'crew' ? (
        <CrewWrapTab
          key={`${data?.crew?.id ?? 'none'}|${festivalId}`}
          crewId={data?.crew?.id ?? null}
          crewName={data?.crew?.name ?? 'Your crew'}
          festivalId={festivalId!}
          festivalName={festivalName}
          photoAlbumUrl={
            data?.crew && activeCrew?.id === data.crew.id ? activeCrew.photoAlbumUrl : data?.crew?.photoAlbumUrl
          }
          byline={data ? wrapByline(data.festival, null, false) : null}
        />
      ) : (
        body()
      )}
      {/* Off-screen 1080x1920 card, captured to PNG on share. collapsable=false
          keeps the View in the native tree so react-native-view-shot can grab it
          on Android. */}
      {shownTab === 'me' && unlocked && current ? (
        <View
          ref={posterRef}
          collapsable={false}
          style={{ position: 'absolute', left: -99999, top: 0, width: 1080, height: 1920 }}
          pointerEvents="none"
        >
          <WrapCardPoster card={current} festivalName={festivalName} byline={byline} handle={handle} />
        </View>
      ) : null}
    </View>
  );
}

/**
 * Cold-load placeholder for the wrap — a header line, the hero number, and a
 * couple of list rows, matching the real layout so it doesn't jump on arrival.
 */
/** Pending Wrap states: the Wrap concept icon at the 64px hero size, same copy as web. */
function WrapPending({ title, message, action }: { title: string; message: string; action?: { label: string; onPress: () => void } }) {
  const t = useTokens();
  const styles = useStyles();
  return (
    <View style={styles.pending}>
      <Ionicons
        name={CONCEPT_IONICON.wrap}
        size={t.iconSize.hero}
        color={t.colors.accent.aqua}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
      <Text style={styles.pendingTitle} accessibilityRole="header">{title}</Text>
      <Text style={styles.pendingMessage}>{message}</Text>
      {action ? <Button label={action.label} onPress={action.onPress} style={styles.pendingAction} /> : null}
    </View>
  );
}

function WrapSkeleton({ label = `Loading your ${COPY.wrap.name}` }: { label?: string }) {
  const t = useTokens();
  const styles = useStyles();
  return (
    <SkeletonGroup style={styles.skeletonWrap} accessible accessibilityRole="progressbar" accessibilityState={{ busy: true }} accessibilityLabel={label}>
      <View style={styles.skeletonHeader}>
        <Skeleton width={140} height={12} radius={t.radii.xs} />
        <Skeleton width={200} height={24} radius={t.radii.xs} />
      </View>
      <View style={styles.skeletonHeader}>
        <Skeleton width={120} height={64} radius={t.radii.xs} />
        <Skeleton width={160} height={16} radius={t.radii.xs} />
      </View>
      <Skeleton width="45%" height={12} radius={t.radii.xs} />
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} height={64} radius={t.radii.default} />
      ))}
    </SkeletonGroup>
  );
}

/** A neighbour card rests this much smaller than the current one. */
const PAGER_REST_SCALE = 0.94;
const ACTIVE_DOT_SCALE = 1.25;

/** One pager card: it grows to full size as the finger brings it to the middle. */
function PagerCard({
  index,
  x,
  step,
  width,
  still,
  children,
}: {
  index: number;
  x: SharedValue<number>;
  step: number;
  width: number;
  still: boolean;
  children: React.ReactNode;
}) {
  const style = useAnimatedStyle(() => {
    if (still) return { transform: [{ translateX: 0 }, { scale: 1 }] };
    const at = [(index - 1) * step, index * step, (index + 1) * step];
    // Scaling about the centre pulls the near edge away; move the card back so the peek stays as wide.
    const shift = (width * (1 - PAGER_REST_SCALE)) / 2;
    return {
      transform: [
        { translateX: interpolate(x.value, at, [-shift, 0, shift], Extrapolation.CLAMP) },
        { scale: interpolate(x.value, at, [PAGER_REST_SCALE, 1, PAGER_REST_SCALE], Extrapolation.CLAMP) },
      ],
    };
  });
  return <Animated.View style={style}>{children}</Animated.View>;
}

/** A muted dot with an aqua one over it that follows the scroll; under reduced motion it changes at rest. */
function PagerDot({
  index,
  x,
  step,
  selected,
  still,
}: {
  index: number;
  x: SharedValue<number>;
  step: number;
  selected: boolean;
  still: boolean;
}) {
  const styles = useStyles();
  const style = useAnimatedStyle(() => {
    const at = [(index - 1) * step, index * step, (index + 1) * step];
    return {
      opacity: interpolate(x.value, at, [0, 1, 0], Extrapolation.CLAMP),
      transform: [{ scale: interpolate(x.value, at, [1, ACTIVE_DOT_SCALE, 1], Extrapolation.CLAMP) }],
    };
  });
  return (
    <View style={[styles.dot, still && selected && styles.dotActive]}>
      {still ? null : <Animated.View style={[styles.dot, styles.dotActive, styles.dotOver, style]} />}
    </View>
  );
}

// R10: count-up hook for mobile using Reanimated withTiming.
// Drives a SharedValue from 0 → numericTarget over `duration` ms with an
// ease-out cubic. React state follows it only when the shown number changes,
// so a plain <Text> can render it without a render per frame.
// Respects OS reduce-motion: when true, jumps straight to the final value.
function useCountUpMobile(target: string, duration = 800): string {
  const numericTarget = parseFloat(target);
  const hasDecimal = target.includes('.');
  const reduceMotion = useReduceMotion();
  const sv = useSharedValue(0);
  const [displayed, setDisplayed] = useState(() =>
    reduceMotion || isNaN(numericTarget) ? target : hasDecimal ? '0.0' : '0',
  );

  const factor = hasDecimal ? 10 : 1;
  const fmt = useCallback(
    (v: number) => {
      // The last step shows the target's own text, whatever its precision.
      if (v === Math.round(numericTarget * factor) / factor) setDisplayed(target);
      else setDisplayed(hasDecimal ? v.toFixed(1) : String(v));
    },
    [target, numericTarget, hasDecimal, factor],
  );

  useAnimatedReaction(
    () => Math.round(sv.value * factor) / factor,
    (v, previous) => {
      if (v !== previous) runOnJS(fmt)(v);
    },
  );

  useEffect(() => {
    if (isNaN(numericTarget)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- non-numeric target shows verbatim once; not derivable as render state because the animated frames also drive `displayed` via runOnJS
      setDisplayed(target);
      return;
    }
    if (reduceMotion) {
      sv.value = numericTarget;
      setDisplayed(target);
      return;
    }
    sv.value = 0;
    sv.value = withTiming(numericTarget, {
      duration,
      easing: Easing.out(Easing.cubic),
    });
    // sv is a useSharedValue (stable ref); numericTarget is derived from target.
  }, [target, numericTarget, reduceMotion, duration, sv]);

  return displayed;
}

// Hero stat: one big count-up number and its label.
function Hero({ value, label }: { value: number; label: string }) {
  const styles = useStyles();
  const animated = useCountUpMobile(String(value), 800);
  return (
    <View style={styles.hero} accessible accessibilityLabel={`${value} ${label}`}>
      <Text style={styles.heroValue} maxFontSizeMultiplier={typeScaleCap('display-xl')} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {animated}
      </Text>
      <Text style={styles.heroLabel}>{label}</Text>
    </View>
  );
}

/** Rating as icon + word, so a rating is never glyph or colour alone. */
function RatingTag({ rating, compact = false }: { rating: number; compact?: boolean }) {
  const t = useTokens();
  const styles = useStyles();
  return (
    <View style={styles.ratingTag}>
      <Ionicons name={RATING_IONICON[rating] ?? 'trophy'} size={compact ? iconSize.xs : iconSize.compact} color={t.colors.text.secondary} />
      <Text style={compact ? styles.ratingTagCompact : styles.ratingTagText} maxFontSizeMultiplier={compact ? MAX_FONT_SCALE : undefined}>{RATING_LABEL[rating] ?? `${rating}/5`}</Text>
    </View>
  );
}

/** Rows of "Everything you rated" shown before the Show all control. */
const RATED_PREVIEW_ROWS = 10;

const POSTER_W = 1080;
const POSTER_H = 1920;
// A 9:16 preview at full tablet or landscape width would be screens tall and push Share out of reach.
const MAX_PREVIEW_W = 480;
// The crew poster only confirms what Share sends; My wrap's cards are read on screen, so they take no share cap.
const CREW_PREVIEW_SHARE = 0.55;

/**
 * On-screen preview of the share poster, drawn small with `pointScale`. A second copy of the poster:
 * the capture source stays the off-screen full-size view. Keeps its dark artwork in both themes.
 */
function PosterPreview({ children, width: previewW, caption }: { children: React.ReactNode; width: number; caption?: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.previewWrap}>
      <View
        style={[styles.preview, { width: previewW, height: (POSTER_H * previewW) / POSTER_W }]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
      >
        {children}
      </View>
      {caption ? <Text style={styles.previewCaption}>This is the image you will share</Text> : null}
    </View>
  );
}


/**
 * Crew wrap tab — fetches GET /ratings/crew-wrap/:crewId/:festivalId and renders
 * the shared recap, mirroring the web crew tab. Shares the off-screen poster +
 * react-native-view-shot capture pipeline used by the personal wrap.
 */
function CrewWrapTab({
  crewId,
  crewName,
  festivalId,
  festivalName,
  photoAlbumUrl,
  byline,
}: {
  crewId: string | null;
  crewName: string;
  festivalId: string;
  festivalName: string;
  photoAlbumUrl: string | null | undefined;
  byline: string | null;
}) {
  const t = useTokens();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  // Also capped at 60% of the window height, so Share stays on screen with the poster.
  const posterW = Math.min(Math.min(width, MAX_PREVIEW_W), (height * 0.6 * POSTER_W) / POSTER_H, width * CREW_PREVIEW_SHARE);
  const archived = useFestivalArchivedById(festivalId);
  const wrapUrl = useWrapUrl(festivalId);
  const [wrap, setWrap] = useState<CrewWrapData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  // Bumped by the error-state "Try again" action to re-run the fetch (F40).
  const [reloadKey, setReloadKey] = useState(0);
  const [showMoney, setShowMoney] = useState(false);
  const [showAllSets, setShowAllSets] = useState(false);
  const posterRef = useRef<HostInstance>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const seenListY = useRef(0);

  // Refetch on every focus: rating sets or adding an expense changes the Crew Wrap, and Back returns to this mounted screen.
  // Stale data stays on screen meanwhile; only the first load shows the skeleton.
  useFocusEffect(
    useCallback(() => {
      if (!crewId) return;
      let cancelled = false;
      setError(null);
      fetchCrewWrap(crewId, festivalId)
        .then((res) => {
          if (!cancelled) setWrap(res.wrap);
        })
        .catch((e: unknown) => {
          if (!cancelled) setError(loadErrorText(e, `Something went wrong loading the ${COPY.wrap.crewName}.`));
        });
      return () => {
        cancelled = true;
      };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reloadKey is the retry trigger: bumping it refetches
    }, [crewId, festivalId, reloadKey]),
  );

  const myUserId = useAuthStore((s) => s.user?.id);
  const openArtist = useArtistSheetStore((s) => s.open);
  const openAlbum = () => {
    if (!photoAlbumUrl) return;
    Linking.openURL(photoAlbumUrl).catch(() => useUIStore.getState().showToast("Couldn't open the photo album. Try again.", { kind: 'error' }));
  };

  const shareText = async () => {
    if (!wrap) return;
    try {
      await Share.share({ message: withLink(crewWrapShareText(festivalName, crewName, wrap.memberCount), wrapUrl) });
    } catch {
      // Share.share resolves on dismissal, so a throw is a real failure.
      useUIStore.getState().showToast("Couldn't share the Crew Wrap. Try again.", { kind: 'error' });
    }
  };

  const handleShare = async () => {
    if (!wrap || sharing) return;
    setSharing(true);
    try {
      const uri = await captureRef(posterRef, {
        format: 'png',
        quality: 1,
        width: 1080,
        height: 1920,
        result: 'tmpfile',
      });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: 'image/png',
          UTI: 'public.png',
          dialogTitle: 'Share your Crew Wrap',
        });
      } else {
        await shareText();
      }
    } catch (e) {
      await fallBackToText(e, shareText);
    } finally {
      setSharing(false);
    }
  };

  if (!crewId) {
    return (
      <EmptyState
        icon="people-outline"
        title="No active crew"
        message="Join or select a crew to see your Crew Wrap."
        action={{ label: 'Go to Crew', onPress: () => router.push('/(tabs)/crew') }}
      />
    );
  }
  // Until the first fetch answers there is neither data nor an error: show the skeleton, not the error state.
  if (!wrap && error === null) {
    return <WrapSkeleton label={`Loading your ${COPY.wrap.crewName}`} />;
  }
  if (!wrap) {
    return (
      <LoadErrorState
        title="Couldn't load your Crew Wrap"
        message={error ?? `Something went wrong loading the ${COPY.wrap.crewName}.`}
        action={{ label: 'Try again', onPress: () => setReloadKey((k) => k + 1) }}
      />
    );
  }
  const awardRows = crewAwardRows(wrap.awards, myUserId);
  const { hasData, canShare, hasMoney, ranked, others } = crewWrapView(wrap, awardRows);
  const posterMoney = showMoney && hasMoney;
  const overlap = wrap.topOverlap && overlapText(wrap.topOverlap);

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(t.spacing[4], insets.bottom + t.spacing[2]) },
        ]}
      >
        <View style={styles.headerBlock}>
          <Text style={styles.festivalName} accessibilityRole="header">{crewName}</Text>
          <Text style={styles.crewFestival}>{crewWrapCaption(festivalName, wrap)}</Text>
        </View>

        {hasData ? (
          <>
            {wrap.setsSeenTogether.length > 0 ? (
              <Hero value={wrap.setsSeenTogether.length} label={lovedTogetherLabel(wrap.setsSeenTogether.length)} />
            ) : null}

            {wrap.setsSeenTogether.length > 0 ? (
              <View onLayout={(e) => { seenListY.current = e.nativeEvent.layout.y; }}>
                <SectionLabel>{LOVED_SECTION_LABEL}</SectionLabel>
                {(showAllSets ? wrap.setsSeenTogether : wrap.setsSeenTogether.slice(0, RATED_PREVIEW_ROWS)).map((set, i, shown) => (
                  <ArtistNameRow
                    key={set.setId}
                    name={artistOf(set)}
                    detail={lovedByLabel(set.count)}
                    style={[styles.allRow, i === shown.length - 1 && styles.allRowLast]}
                  >
                    <Text style={[styles.allArtistText, styles.allCell]} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                      {artistOf(set)}
                    </Text>
                    <Text style={styles.seenCount}>{lovedByLabel(set.count)}</Text>
                    <Ionicons name="chevron-forward" size={iconSize.xs} color={t.colors.text.muted} />
                  </ArtistNameRow>
                ))}
                {wrap.setsSeenTogether.length > RATED_PREVIEW_ROWS ? (
                  <Button
                    label={showAllSets ? 'Show fewer' : `Show all ${wrap.setsSeenTogether.length}`}
                    variant="ghost"
                    accessibilityState={{ expanded: showAllSets }}
                    onPress={() => {
                      if (showAllSets) scrollRef.current?.scrollTo({ y: seenListY.current, animated: false });
                      setShowAllSets((v) => !v);
                    }}
                  />
                ) : null}
              </View>
            ) : null}

            {/* Only a result gets a card; a missing one is left out, not shown as a call to action. */}
            {overlap ? (
              <View style={styles.superlative}>
                <Text style={styles.superLabel}>Most-overlapping taste</Text>
                <Text style={styles.superValue}>{overlap.value}</Text>
                <Text style={styles.superSub}>{overlap.sub}</Text>
              </View>
            ) : null}

            {wrap.biggestSpender ? (
              <View style={styles.superlative}>
                <Text style={styles.superLabel}>Biggest spender</Text>
                <Text style={styles.superValue}>{wrap.biggestSpender.name}</Text>
                <Text style={styles.superSub}>paid {formatAmount(wrap.biggestSpender.amount, wrap.currency)}</Text>
              </View>
            ) : null}
          </>
        ) : wrap.memberCount < 2 ? (
          <EmptyState
            illustration="crew"
            title="Invite a crewmate to see your Crew Wrap"
            message="The Crew Wrap compares your crew: sets you loved together, shared taste and what you spent."
            action={{ label: 'Invite a crewmate', onPress: () => router.push({ pathname: '/(tabs)/crew', params: { tab: 'members' } }) }}
          />
        ) : (
          <EmptyState
            icon="trophy-outline"
            title={archived ? `Your ${COPY.wrap.crewName} is empty` : `Your ${COPY.wrap.crewName} is still empty`}
            message={
              archived
                ? 'Nobody in this crew rated a set or added an expense.'
                : 'It fills with the sets you rated together and the money your crew split.'
            }
            action={
              archived === false
                ? { label: 'Rate your sets', onPress: () => router.push({ pathname: '/rate', params: { festival: festivalId } }) }
                : undefined
            }
            secondaryAction={
              archived === false
                ? { label: 'Add an expense', onPress: () => router.push({ pathname: '/(tabs)/crew', params: { tab: 'money' } }) }
                : undefined
            }
          />
        )}

        {awardRows.length > 0 ? (
          <View>
            <SectionLabel>Crew highlights</SectionLabel>
            <View style={[styles.superlative, styles.awardList]}>
              {awardRows.map((row) => (
                <View key={row.userId} style={styles.award} accessible accessibilityLabel={`${row.label}, ${row.name}`}>
                  <Text style={styles.superValue}>{row.label}</Text>
                  <Text style={styles.superSub}>{row.name}</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {ranked.length > 0 ? (
          <View>
            <SectionLabel>Top sets</SectionLabel>
            {ranked.map((m) => (
              <View key={m.userId} style={styles.memberCard}>
                <Text style={styles.memberName}>{m.name}</Text>
                <View style={styles.memberPicks}>
                  {m.topSets.map((set) => (
                    <AppPressable
                      key={set.setId}
                      style={styles.memberPick}
                      onPress={() => openArtist(artistTargetFromName(artistOf(set)))}
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${artistOf(set)}, rated ${RATING_LABEL[set.rating] ?? `${set.rating}/5`}`}
                    >
                      <Text style={styles.memberPickText}>{artistOf(set)}</Text>
                      <RatingTag rating={set.rating} compact />
                      <Ionicons name="chevron-forward" size={iconSize.xs} color={t.colors.text.muted} />
                    </AppPressable>
                  ))}
                </View>
              </View>
            ))}
            {others ? <Text style={styles.memberEmpty}>{others}</Text> : null}
          </View>
        ) : null}

        {photoAlbumUrl ? (
          <Button label="Open the photo album" variant="secondary" icon="images-outline" onPress={openAlbum} />
        ) : null}

        {canShare ? (
          <View style={styles.shareBlock}>
            {hasMoney ? (
              <AppPressable
                style={styles.moneySwitchRow}
                onPress={() => setShowMoney((v) => !v)}
                activeOpacity={0.7}
                accessibilityRole="switch"
                accessibilityLabel="Show money on poster"
                accessibilityHint={COPY.wrap.moneyHint}
                accessibilityState={{ checked: showMoney }}
              >
                <View style={styles.moneySwitchBody}>
                  <Text style={styles.moneySwitchTitle}>Show money on poster</Text>
                  <Text style={styles.moneySwitchHint}>{COPY.wrap.moneyHint}</Text>
                </View>
                <AppSwitch value={showMoney} onValueChange={setShowMoney} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden />
              </AppPressable>
            ) : null}
            <PosterPreview width={posterW} caption>
              <CrewWrapPoster crewName={crewName} festivalName={festivalName} wrap={wrap} showMoney={posterMoney} byline={byline} pointScale={posterW / POSTER_W} />
            </PosterPreview>
            <Button
              label="Share Crew Wrap"
              icon="share-outline"
              loading={sharing}
              loadingLabel="Preparing…"
              onPress={() => void handleShare()}
            />
          </View>
        ) : hasData && archived === false ? (
          <Text style={styles.crewFestival}>{CREW_SHARE_LOCKED}</Text>
        ) : null}

      </ScrollView>

      {/* Off-screen poster for capture. */}
      {canShare ? (
        <View
          ref={posterRef}
          collapsable={false}
          style={{ position: 'absolute', left: -99999, top: 0, width: 1080, height: 1920 }}
          pointerEvents="none"
        >
          <CrewWrapPoster crewName={crewName} festivalName={festivalName} wrap={wrap} showMoney={posterMoney} byline={byline} />
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  pending: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing[4],
    paddingHorizontal: t.spacing[6],
  },
  pendingTitle: {
    ...typeStyle('title', 600),
    color: t.colors.text.primary,
    textAlign: 'center',
  },
  pendingMessage: {
    ...typeStyle('body'),
    color: t.colors.text.secondary,
    textAlign: 'center',
    alignSelf: 'stretch',
  },
  pendingAction: {
    paddingHorizontal: t.spacing[6],
    marginTop: t.spacing[2],
    alignSelf: 'center',
  },
  screen: {
    flex: 1,
    backgroundColor: t.colors.bg.primary,
  },
  skeletonWrap: {
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[4],
    gap: t.spacing[4],
  },
  skeletonHeader: {
    alignItems: 'center',
    gap: t.spacing[2],
  },
  content: {
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[4],
    gap: t.spacing[4],
  },
  headerBlock: {
    alignItems: 'center',
    gap: t.spacing[1],
  },
  festivalName: {
    ...typeStyle('title'),
    color: t.colors.text.primary,
    textAlign: 'center',
  },
  hero: {
    alignItems: 'center',
    gap: t.spacing[1],
    paddingVertical: t.spacing[2],
  },
  heroValue: {
    ...typeStyle('display-xl'),
    color: t.colors.accent.aqua,
    // No negative tracking on iOS: UIKit clips the trailing glyph.
    letterSpacing: 0,
  },
  heroLabel: {
    ...typeStyle('title'),
    color: t.colors.text.primary,
  },
  ratingTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
  },
  ratingTagText: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  ratingTagCompact: {
    ...typeStyle('micro'),
    color: t.colors.text.secondary,
  },
  nextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    minHeight: 44,
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.card,
  },
  nextTitle: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
    flex: 1,
  },
  shareBlock: {
    gap: t.spacing[3],
  },
  moneySwitchRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
  },
  moneySwitchBody: { flex: 1, gap: t.spacing[1] },
  moneySwitchTitle: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  moneySwitchHint: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  previewWrap: {
    alignItems: 'center',
    gap: t.spacing[2],
  },
  preview: {
    overflow: 'hidden',
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
  },
  previewCaption: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  allRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    minHeight: 44,
    paddingVertical: t.spacing[2],
    borderBottomWidth: 1,
    borderBottomColor: t.colors.border.default,
  },
  allRowLast: { borderBottomWidth: 0 },
  allCell: { flex: 1 },
  allArtistText: {
    ...typeStyle('caption'),
    color: t.colors.text.primary,
  },
  allStageBeside: { flexShrink: 1, maxWidth: '40%' },
  allStage: {
    ...typeStyle('caption'),
    // Load-bearing (stage name), not decorative — bumped from muted for contrast.
    color: t.colors.text.secondary,
  },
  handleRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing[3],
  },
  handleLabel: {
    ...typeStyle('caption'),
    color: t.colors.text.primary,
    flex: 1,
  },
  dots: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
  dotTarget: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: t.colors.text.muted,
  },
  dotActive: {
    backgroundColor: t.colors.accent.aqua,
  },
  dotOver: { position: 'absolute' },
  posterBlock: {
    gap: t.spacing[3],
    marginHorizontal: -t.spacing[4],
  },
  backSwipeEdge: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 20 },
  posterInset: { marginHorizontal: t.spacing[4] },
  tabBar: {
    margin: t.spacing[4],
    marginBottom: 0,
  },
  crewFestival: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    textAlign: 'center',
  },
  superlative: {
    padding: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
    gap: t.spacing[1],
  },
  awardList: { gap: t.spacing[3] },
  award: { gap: t.spacing[1] },
  superLabel: {
    ...typeStyle('micro'),
    textTransform: 'uppercase',
    color: t.colors.text.muted,
  },
  superValue: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
  },
  superSub: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  seenCount: {
    ...typeStyle('caption'),
    color: t.colors.accent.aqua,
  },
  memberCard: {
    padding: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
    marginBottom: t.spacing[2],
    gap: t.spacing[1],
  },
  memberName: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
  },
  // No gap: the 44 pt rows are the touch targets and must not overlap.
  memberPicks: {
    gap: 0,
  },
  memberPick: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    minHeight: 44,
  },
  memberPickText: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
    flex: 1,
  },
  memberEmpty: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
}));
