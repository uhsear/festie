import {
  View,
  Text,
  ScrollView,
  type ScrollViewInstance,
  type ViewInstance,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useCrewStore } from '@festie/shared/stores';
import { useCurrentFestivalCrew } from '@festie/shared/hooks';
import { COPY } from '@festie/shared/constants';
import type { Crew, User } from '@festie/shared/types';
import { useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { useKeptScroll, type SectionPlaces } from '../../hooks/useKeptScroll';
import { useKeyboardScrollInset } from '../../hooks/useKeyboardScrollInset';
import AppPressable from '../AppPressable';
import SectionLabel from '../SectionLabel';
import CrewPolls from '../CrewPolls';
import CrewPacking from '../CrewPacking';
import CrewRides from '../CrewRides';
import CrewColumns from './CrewColumns';
import CrewSection from './CrewSection';
import CrewTopPicksCard from './CrewTopPicksCard';
import { useRef, type ReactElement, type ReactNode, type RefObject } from 'react';
import { useStyles } from './styles';

interface CrewPlanTabProps {
  crew: Crew;
  crewRefreshControl: ReactElement;
  staleNote?: ReactNode;
  isOwner: boolean;
  readOnly: boolean;
  openPollCount: number;
  packingDone: boolean;
  packingLeft: number;
  rideCount: number;
  sectionPlaces: RefObject<SectionPlaces>;
  tabBodyStyle: StyleProp<ViewStyle>;
  tabScrollStyle: StyleProp<ViewStyle>;
  user: User;
}

export default function CrewPlanTab({
  crew,
  crewRefreshControl,
  staleNote,
  isOwner,
  readOnly,
  openPollCount,
  packingDone,
  packingLeft,
  rideCount,
  sectionPlaces,
  tabBodyStyle,
  tabScrollStyle,
  user,
}: CrewPlanTabProps) {
  const styles = useStyles();
  const t = useTokens();
  // Plan index: each chip scrolls its section label to the top of the Plan pane.
  const reduceMotion = useReduceMotion();
  const planScrollRef = useRef<ScrollViewInstance>(null);
  const keyboardInset = useKeyboardScrollInset(planScrollRef);
  const keptScroll = useKeptScroll(sectionPlaces, 'plan', (y) => planScrollRef.current?.scrollTo({ y, animated: false }));
  const pollsRef = useRef<ViewInstance>(null);
  const packingRef = useRef<ViewInstance>(null);
  const ridesRef = useRef<ViewInstance>(null);
  const planIndex = ([
    { key: 'polls', testID: 'plan-index-polls', label: 'Polls', count: openPollCount, suffix: 'open' },
    { key: 'packing', testID: 'plan-index-packing', label: 'Packing', count: packingLeft, suffix: 'unclaimed' },
    { key: 'rides', testID: 'plan-index-rides', label: 'Rides', count: rideCount, suffix: 'on the board' },
  ] as const).filter(({ count }) => count > 0);
  const sectionStatus = useCrewStore((s) => s.sectionStatus);
  const pollRows = useCrewStore((s) => s.polls.length);
  const packingRows = useCrewStore((s) => s.packingItems.length);
  const rideRows = useCrewStore((s) => s.rideOffers.length);
  // The props above count open work, so 0 does not mean an empty list. An unfinished or failed load is not empty either.
  const hideSection = (key: 'polls' | 'packing' | 'rides', rows: number) =>
    readOnly && sectionStatus[key] === 'loaded' && rows === 0;
  // A section stands in a column, so its place in the scroll body is measured when it is needed.
  // y is relative to the section: a form can open far above the Edit button that was tapped.
  const scrollToForm = (key: 'polls' | 'packing' | 'rides', y: number) => {
    const body = planScrollRef.current?.getInnerViewRef();
    const section = { polls: pollsRef, packing: packingRef, rides: ridesRef }[key].current;
    if (!body || !section) return;
    keptScroll.release();
    section.measureLayout(body, (_x, top) =>
      planScrollRef.current?.scrollTo({ y: Math.max(0, top + y - t.spacing[2]), animated: !reduceMotion }),
    );
  };
  const router = useRouter();
  // The top picks card reads the crew of the selected festival and would open that crew over this one.
  const crewFits = useCurrentFestivalCrew() !== null;
  // Everyday primary: the offline-native "what's my crew's plan"
  // digest. Emphasized (aqua-tinted fill + border) so the most-used
  // action carries more weight than the rest of the tab. Coral is
  // reserved for danger/SOS, so these nav actions are aqua.
  const planRow = (
    <AppPressable
      testID="crew-action-plan"
      style={[styles.overlapToggle, styles.overlapTogglePrimary]}
      onPress={() => router.push('/crew-plan')}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel="Crew plan"
      accessibilityHint="Opens your crew's plan"
    >
      <Ionicons name="calendar-outline" size={t.iconSize.sm} color={t.colors.accent.aqua} />
      <Text style={styles.overlapTogglePrimaryText}>Crew plan</Text>
      <Ionicons name="chevron-forward" size={t.iconSize.sm} color={t.colors.accent.aqua} />
    </AppPressable>
  );
  const left = (
    <>
      {planIndex.length >= 2 ? (
        <View style={styles.planIndexRow}>
          {planIndex.map(({ key, testID, label, count, suffix }) => (
            <AppPressable
              key={key}
              testID={testID}
              style={styles.planIndexChip}
              onPress={() => scrollToForm(key, 0)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={`Jump to ${label}, ${count} ${suffix}`}
            >
              <Text style={styles.overlapToggleText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>{label}</Text>
              <View style={styles.countBadge}>
                <Text style={styles.countBadgeText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{count}</Text>
              </View>
            </AppPressable>
          ))}
        </View>
      ) : null}

      {readOnly && crewFits ? <CrewTopPicksCard fallback={planRow} /> : planRow}

      {/* Full side-by-side compare matrix (members × sets). */}
      <AppPressable
        testID="crew-action-compare-grid"
        style={styles.overlapToggle}
        onPress={() => router.push('/crew-compare')}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel="Compare schedules"
        accessibilityHint="Opens every member side by side"
      >
        <Ionicons name="grid-outline" size={t.iconSize.sm} color={t.colors.accent.aqua} />
        <Text style={styles.overlapToggleText}>Compare schedules</Text>
        <Ionicons name="chevron-forward" size={t.iconSize.sm} color={t.colors.accent.aqua} />
      </AppPressable>

      {/* P2P plan handoff — discoverable from the Plan cluster so users
          find it before they need it. QR / SMS works with no signal. */}
      {readOnly ? null : (
        <AppPressable
          testID="crew-action-share-plan-planning"
          style={styles.overlapToggle}
          onPress={() => router.push('/plan-share')}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={COPY.picks.shareOffline}
          accessibilityHint="QR or text, works without signal"
        >
          <Ionicons name="qr-code-outline" size={t.iconSize.sm} color={t.colors.accent.aqua} />
          <View style={styles.overlapToggleLabelStack}>
            <Text style={styles.overlapToggleText}>{COPY.picks.shareOffline}</Text>
            <Text style={styles.overlapToggleHint}>QR or text, works without signal</Text>
          </View>
          <Ionicons name="chevron-forward" size={t.iconSize.sm} color={t.colors.accent.aqua} />
        </AppPressable>
      )}

      {hideSection('polls', pollRows) ? null : (
        <View ref={pollsRef}>
          <CrewPolls
            crewId={crew.id}
            currentUserId={user.id}
            isOwner={isOwner && !readOnly}
            heading={
              <View style={styles.sectionHeadTitle}>
                <SectionLabel style={styles.sectionLabelFlush}>Polls</SectionLabel>
                {openPollCount > 0 ? (
                  <View
                    style={styles.countBadge}
                    accessible
                    accessibilityLabel={`${openPollCount} open ${openPollCount === 1 ? 'poll' : 'polls'}`}
                  >
                    <Text style={styles.countBadgeText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{openPollCount}</Text>
                  </View>
                ) : null}
              </View>
            }
            onFormShown={(y) => scrollToForm('polls', y)}
          />
        </View>
      )}
    </>
  );
  const right = hideSection('packing', packingRows) && hideSection('rides', rideRows) ? null : (
    <>
      {/* DC4: Packing + Rides are pre-festival planning, so they live in
          Plan (moved out of the mid-festival "Find" cluster). The count
          pills give an at-a-glance "what's outstanding" without expanding. */}
      {hideSection('packing', packingRows) ? null : (
        <View ref={packingRef} style={styles.column}>
          <View style={styles.sectionLabelRow}>
            <SectionLabel style={styles.sectionLabelFlush}>Packing</SectionLabel>
            {packingDone ? (
              <View style={styles.donePill} accessible accessibilityLabel="All packing items claimed">
                <Ionicons name="checkmark" size={t.iconSize.xs} color={t.colors.accent.aqua} />
                <Text style={styles.donePillText} maxFontSizeMultiplier={MAX_FONT_SCALE}>All claimed</Text>
              </View>
            ) : packingLeft > 0 ? (
              <View
                style={styles.countBadge}
                accessible
                accessibilityLabel={`${packingLeft} packing ${packingLeft === 1 ? 'item' : 'items'} unclaimed`}
              >
                <Text style={styles.countBadgeText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{packingLeft}</Text>
              </View>
            ) : null}
          </View>
          <CrewPacking crewId={crew.id} currentUserId={user.id} isOwner={isOwner && !readOnly} onFormShown={(y) => scrollToForm('packing', y)} />
        </View>
      )}

      {hideSection('rides', rideRows) ? null : (
        <View ref={ridesRef}>
          <CrewRides
            crewId={crew.id}
            currentUserId={user.id}
            isOwner={isOwner && !readOnly}
            heading={
              <View style={styles.sectionHeadTitle}>
                <SectionLabel style={styles.sectionLabelFlush}>Rides</SectionLabel>
                {rideCount > 0 ? (
                  <View
                    style={styles.countBadge}
                    accessible
                    accessibilityLabel={`${rideCount} ${rideCount === 1 ? 'ride' : 'rides'} on the board`}
                  >
                    <Text style={styles.countBadgeText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{rideCount}</Text>
                  </View>
                ) : null}
              </View>
            }
            onFormShown={(y) => scrollToForm('rides', y)}
          />
        </View>
      )}
    </>
  );
  return (
    <CrewSection>
      <ScrollView
        ref={planScrollRef}
        {...keptScroll.handlers}
        style={tabBodyStyle}
        contentContainerStyle={tabScrollStyle}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={crewRefreshControl}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
      >
        {staleNote}
        <CrewColumns left={left} right={right} />
        {keyboardInset > 0 ? <View style={{ height: keyboardInset }} /> : null}
      </ScrollView>
    </CrewSection>
  );
}
