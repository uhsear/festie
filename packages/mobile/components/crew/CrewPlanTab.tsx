import {
  View,
  Text,
  ScrollView,
  type ScrollViewInstance,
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
import { useKeyboardScrollInset } from '../../hooks/useKeyboardScrollInset';
import AppPressable from '../AppPressable';
import SectionLabel from '../SectionLabel';
import CrewPolls from '../CrewPolls';
import CrewPacking from '../CrewPacking';
import CrewRides from '../CrewRides';
import CrewTopPicksCard from './CrewTopPicksCard';
import { useRef, type ReactElement, type ReactNode } from 'react';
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
  const planSectionY = useRef<{ polls?: number; packing?: number; rides?: number }>({});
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
  const jumpToPlanSection = (key: 'polls' | 'packing' | 'rides') =>
    planScrollRef.current?.scrollTo({
      y: Math.max(0, (planSectionY.current[key] ?? 0) - t.spacing[2]),
      animated: !reduceMotion,
    });
  // A create/edit form mounts at the top of its section, which can sit off screen
  // when the Edit button was far down the list. y is relative to the section body,
  // which starts at its label row.
  const scrollToForm = (key: 'polls' | 'packing' | 'rides', y: number) =>
    planScrollRef.current?.scrollTo({
      y: Math.max(0, (planSectionY.current[key] ?? 0) + y - t.spacing[2]),
      animated: !reduceMotion,
    });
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
  return (
    <ScrollView
      ref={planScrollRef}
      style={tabBodyStyle}
      contentContainerStyle={tabScrollStyle}
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={crewRefreshControl}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      automaticallyAdjustKeyboardInsets
    >
      {staleNote}
      {planIndex.length >= 2 ? (
        <View style={styles.planIndexRow}>
          {planIndex.map(({ key, testID, label, count, suffix }) => (
            <AppPressable
              key={key}
              testID={testID}
              style={styles.planIndexChip}
              onPress={() => jumpToPlanSection(key)}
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
        <>
          <View style={styles.sectionLabelRow} onLayout={(e) => { planSectionY.current.polls = e.nativeEvent.layout.y; }}>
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
          <CrewPolls crewId={crew.id} currentUserId={user.id} isOwner={isOwner && !readOnly} onFormShown={(y) => scrollToForm('polls', y)} />
        </>
      )}

      {/* DC4: Packing + Rides are pre-festival planning, so they live in
          Plan (moved out of the mid-festival "Find" cluster). The count
          pills give an at-a-glance "what's outstanding" without expanding. */}
      {hideSection('packing', packingRows) ? null : (
        <>
          <View style={styles.sectionLabelRow} onLayout={(e) => { planSectionY.current.packing = e.nativeEvent.layout.y; }}>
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
        </>
      )}

      {hideSection('rides', rideRows) ? null : (
        <>
          <View style={styles.sectionLabelRow} onLayout={(e) => { planSectionY.current.rides = e.nativeEvent.layout.y; }}>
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
          <CrewRides crewId={crew.id} currentUserId={user.id} isOwner={isOwner && !readOnly} onFormShown={(y) => scrollToForm('rides', y)} />
        </>
      )}
      {keyboardInset > 0 ? <View style={{ height: keyboardInset }} /> : null}
    </ScrollView>
  );
}
