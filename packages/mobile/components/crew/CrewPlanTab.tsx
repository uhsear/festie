import {
  View,
  Text,
  ScrollView,
  ActivityIndicator,
  type ScrollViewInstance,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useCrew } from '@festie/shared/hooks';
import { COPY } from '@festie/shared/constants';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import { setLabel } from '@festie/shared/utils';
import type { Crew, CrewOverlap, FestivalSet, User } from '@festie/shared/types';
import { useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { useKeyboardScrollInset } from '../../hooks/useKeyboardScrollInset';
import AppPressable from '../AppPressable';
import SectionLabel from '../SectionLabel';
import CrewPolls from '../CrewPolls';
import CrewPacking from '../CrewPacking';
import CrewRides from '../CrewRides';
import { useRef, type ReactElement, type ReactNode } from 'react';
import { useStyles } from './styles';

interface CrewPlanTabProps {
  crew: Crew;
  crewRefreshControl: ReactElement;
  staleNote?: ReactNode;
  handleToggleOverlap: (crewId: string) => Promise<void>;
  isOwner: boolean;
  readOnly: boolean;
  openPollCount: number;
  overlapBusy: boolean;
  overlapEntries: CrewOverlap[];
  overlapError: string | null;
  packingDone: boolean;
  packingLeft: number;
  rideCount: number;
  setsById: Map<string, FestivalSet>;
  showOverlap: boolean;
  tabBodyStyle: StyleProp<ViewStyle>;
  tabScrollStyle: StyleProp<ViewStyle>;
  user: User;
}

export default function CrewPlanTab({
  crew,
  crewRefreshControl,
  staleNote,
  handleToggleOverlap,
  isOwner,
  readOnly,
  openPollCount,
  overlapBusy,
  overlapEntries,
  overlapError,
  packingDone,
  packingLeft,
  rideCount,
  setsById,
  showOverlap,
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
  const planIndex = [
    { key: 'polls', testID: 'plan-index-polls', label: 'Polls', count: openPollCount, suffix: 'open' },
    { key: 'packing', testID: 'plan-index-packing', label: 'Packing', count: packingLeft, suffix: 'unclaimed' },
    { key: 'rides', testID: 'plan-index-rides', label: 'Rides', count: rideCount, suffix: 'on the board' },
  ] as const;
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
  // Per-set crew picks (shared hook) — used to enrich the overlap UI without
  // an extra endpoint round-trip.
  const { getCrewScopedOtherPicks } = useCrew();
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
      <View style={styles.planIndexRow}>
        {planIndex.map(({ key, testID, label, count, suffix }) => (
          <AppPressable
            key={key}
            testID={testID}
            style={styles.planIndexChip}
            onPress={() => jumpToPlanSection(key)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={count > 0 ? `Jump to ${label}, ${count} ${suffix}` : `Jump to ${label}`}
          >
            <Text style={styles.overlapToggleText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>{label}</Text>
            {count > 0 ? (
              <View style={styles.countBadge}>
                <Text style={styles.countBadgeText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{count}</Text>
              </View>
            ) : null}
          </AppPressable>
        ))}
      </View>

      {/* Everyday primary: the offline-native "what's my crew's plan"
          digest. Emphasized (aqua-tinted fill + border) so the most-used
          action carries more weight than the rest of the tab. Coral is
          reserved for danger/SOS, so these nav actions are aqua. */}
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

      {/* Schedule compare / overlap toggle. */}
      <AppPressable
        testID="crew-action-overlap"
        style={styles.overlapToggle}
        onPress={() => handleToggleOverlap(crew.id)}
        disabled={overlapBusy}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={overlapBusy ? 'Loading overlap…' : showOverlap ? 'Hide overlap' : 'Overlap at a glance'}
        accessibilityHint="Shows which sets your crew has in common"
      >
        <Ionicons name="git-compare-outline" size={t.iconSize.sm} color={t.colors.accent.aqua} />
        <Text style={styles.overlapToggleText}>
          {overlapBusy ? 'Loading overlap…' : showOverlap ? 'Hide overlap' : 'Overlap at a glance'}
        </Text>
        {overlapBusy ? (
          <ActivityIndicator size="small" color={t.colors.accent.aqua} />
        ) : (
          <Ionicons name={showOverlap ? 'chevron-up' : 'chevron-down'} size={t.iconSize.sm} color={t.colors.accent.aqua} />
        )}
      </AppPressable>

      {overlapError ? (
        <AppPressable
          style={styles.overlapErrorRow}
          onPress={() => handleToggleOverlap(crew.id)}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={`${RETRY_LABEL} loading schedule overlap`}
        >
          <Ionicons name="cloud-offline-outline" size={t.iconSize.sm} color={t.colors.text.danger} />
          <Text style={styles.overlapErrorText}>{overlapError}</Text>
          <Text style={styles.overlapRetryText}>{RETRY_LABEL}</Text>
        </AppPressable>
      ) : null}

      {showOverlap ? (
        overlapEntries.length === 0 ? (
          <Text style={styles.overlapEmpty}>No shared picks yet — overlap appears once members add sets.</Text>
        ) : (
          <View style={styles.overlapList}>
            {overlapEntries.map((o) => {
              const picks = getCrewScopedOtherPicks(o.setId);
              const mustCount = picks.filter((p) => p.priority === 'must').length;
              return (
                <View
                  key={o.setId}
                  style={styles.overlapRow}
                  accessible
                  accessibilityLabel={`${setLabel(setsById.get(o.setId), o.setId)}, ${o.memberCount} ${o.memberCount === 1 ? 'member' : 'members'}${mustCount > 0 ? `, ${mustCount} must-see` : ''}`}
                >
                  <View style={styles.overlapInfo}>
                    <Text style={styles.overlapSet} numberOfLines={2}>
                      {setLabel(setsById.get(o.setId), o.setId)}
                    </Text>
                    <Text style={styles.overlapMeta}>
                      {o.memberCount} {o.memberCount === 1 ? 'member' : 'members'}
                      {mustCount > 0 ? ` · ${mustCount} must-see` : ''}
                    </Text>
                  </View>
                  <View style={styles.overlapBadge}>
                    {/* DC25: 13 is off-grid; snap to iconSize.xs (12). */}
                    <Ionicons name="people" size={t.iconSize.xs} color={t.colors.accent.aqua} />
                    <Text style={styles.overlapBadgeText}>{o.memberCount}</Text>
                  </View>
                </View>
              );
            })}
          </View>
        )
      ) : null}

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

      {/* DC4: Packing + Rides are pre-festival planning, so they live in
          Plan (moved out of the mid-festival "Find" cluster). The count
          pills give an at-a-glance "what's outstanding" without expanding. */}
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
      {keyboardInset > 0 ? <View style={{ height: keyboardInset }} /> : null}
    </ScrollView>
  );
}
