import type { ReactNode } from 'react';
import { View, Text, ScrollView } from 'react-native';
import { Stack, router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuthStore, useCrewStore, useFestivalStore, useUIStore } from '@festie/shared/stores';
import { useFestivalCrew, useCrewHub, useFestival, useFestivalReadOnly, usePicks } from '@festie/shared/hooks';
import { artistDisplayName, crewPickAddedMessage, crewPickCountLabel, CREW_TOP_PICKS_TITLE, formatTimeOrRaw, memberCountLabel, formatSetTimeRange, memberSummary, meetingTimeDisplay, noFestivalCrewCopy, resolveFestivalTimeZone, slotHeading, whereaboutLine } from '@festie/shared/utils';
import { mapErrorToUserMessage } from '@festie/shared/services';
import { COPY, GUEST_PROMPT_COPY, PRIORITY_LABEL, signInTo } from '@festie/shared/constants';
import type { FestivalSet, Priority } from '@festie/shared/types';
import { useTokens, makeStyles, typeStyle, iconSize, MAX_FONT_SCALE } from '../hooks/useTokens';
import { setReturnTo } from '../lib/returnTo';
import { priorityIconName } from '../lib/prioritySymbol';
import { priorityColor } from '../lib/priorityColor';
import { useListBottomInset } from '../hooks/useListBottomInset';
import { useNow } from '../hooks/useNow';
import { useHaptics } from '../hooks/useHaptics';
import FreshnessChip from '../components/FreshnessChip';
import EmptyState from '../components/EmptyState';
import LoadErrorState from '../components/LoadErrorState';
import LoadingState from '../components/LoadingState';
import AppPressable from '../components/AppPressable';
import Button from '../components/Button';
import CrewFacesRow from '../components/crew/CrewFacesRow';
import { ArtistNameRuns, artistOpenActions } from '../components/ArtistName';

// The plan renders from the persisted stores first (useCrewHub), then refreshes
// statuses, meeting points and polls. Pure assembly lives in @festie/shared.

const openCrewTab = (tab: 'find' | 'members' | 'plan') =>
  router.push({ pathname: '/(tabs)/crew', params: { tab } });

// Keeps "3:35 PM" on one line. The " - " still breaks, because at large text the whole range is wider than the row.
const unbrokenTimes = (range: string) =>
  range.split(' - ').map((time) => time.replaceAll(' ', '\u00A0')).join(' - ');

// Card header icons and row chevrons repeat the text beside them, so screen readers skip them.
const DECORATIVE = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const;

export default function CrewPlanScreen() {
  const t = useTokens();
  const styles = useStyles();
  const bottomPad = useListBottomInset({ base: t.spacing[4] });

  const user = useAuthStore((s) => s.user);
  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const { getStageName } = useFestival();
  const { savePick, removePick } = usePicks();
  const haptics = useHaptics();
  const sets = useFestivalStore((s) => s.sets);
  const stages = useFestivalStore((s) => s.stages);
  const days = useFestivalStore((s) => s.days);
  const nowMs = useNow();
  const { status, crew, festivalName, hasCrews, retry: retryCrew } = useFestivalCrew();
  const crewError = useCrewStore((s) => s.error);
  const hub = useCrewHub(nowMs);
  const readOnly = useFestivalReadOnly();

  const gate = (children: ReactNode) => (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: 'Crew plan', headerShown: true }} />
      {children}
    </View>
  );

  if (!user) {
    return gate(
      <EmptyState
        icon="lock-closed"
        title={COPY.auth.signInRequired}
        message={signInTo("see your crew's plan")}
        action={{
          label: GUEST_PROMPT_COPY.createAccount,
          onPress: () => {
            setReturnTo('/crew-plan');
            router.push('/(auth)/register');
          },
        }}
        secondaryAction={{
          label: GUEST_PROMPT_COPY.signIn,
          onPress: () => {
            setReturnTo('/crew-plan');
            router.push('/(auth)/login');
          },
        }}
      />,
    );
  }
  if (status === 'loading') return gate(<LoadingState label="Loading your crew…" />);
  if (status === 'error') {
    return gate(
      <LoadErrorState
        title="Couldn't load your crew"
        message={crewError ?? 'Check your connection, then try again.'}
        action={{ label: 'Try again', onPress: retryCrew }}
      />,
    );
  }
  if (status === 'joining') {
    return gate(
      <EmptyState
        icon="people-outline"
        title="Joining when you're back online"
        message="Your join is saved on this device. The crew opens once you reconnect."
      />,
    );
  }
  if (status === 'none') {
    return gate(
      <EmptyState
        icon="people-outline"
        title={hasCrews ? noFestivalCrewCopy(festivalName).title : 'No crew yet'}
        message={
          hasCrews ? noFestivalCrewCopy(festivalName).description : 'Make a crew or join one with a code to plan together.'
        }
        action={{ label: 'Create or join a crew', onPress: () => router.navigate('/(tabs)/crew') }}
      />,
    );
  }
  if (!crew) return gate(<LoadingState label="Loading your crew…" />);

  const openSet = (set: FestivalSet) => router.push(`/set/${set.id}`);
  const addPick = (set: FestivalSet, priority: Priority) => {
    if (!currentFestival) return;
    const festivalId = currentFestival.id;
    const message = crewPickAddedMessage({
      set,
      priority,
      sets: sets ?? [],
      myPicks: hub.myPicks,
      days: days ?? [],
      timeZone: resolveFestivalTimeZone(currentFestival),
      stages,
      b2bSeparator: currentFestival.b2bSeparator,
    });
    const toast = useUIStore.getState().showToast;
    haptics.success();
    toast(message, {
      kind: 'success',
      onUndo: () => {
        removePick(festivalId, set.id).catch((err) => {
          haptics.warning();
          toast(mapErrorToUserMessage(err, COPY.crewPickAdded.undoFailed), { kind: 'error' });
        });
      },
    });
    savePick(festivalId, set.id, priority).catch((err) => {
      haptics.warning();
      toast(mapErrorToUserMessage(err, COPY.crewPickAdded.failed), { kind: 'error' });
    });
  };
  const mixRow = (set: FestivalSet, text: string) => (
    <AppPressable
      key={set.id}
      style={styles.mixRow}
      onPress={() => openSet(set)}
      accessibilityRole="button"
      accessibilityLabel={`Open ${artistDisplayName(set)}. ${text}`}
      {...artistOpenActions(set)}
    >
      <View style={styles.mixText}>
        <Text style={styles.pickMember}>
          <ArtistNameRuns set={set} />
        </Text>
        <Text style={styles.secondaryLine}>{text}</Text>
      </View>
      <Ionicons name="chevron-forward" size={iconSize.sm} color={t.colors.text.secondary} {...DECORATIVE} />
    </AppPressable>
  );

  // After the festival an empty card has nothing to show and nothing left to add.
  const showMeetUp = !hub.isPast || !!hub.meetingPoint;
  const showHomeBase = !hub.isPast || !!(crew.homeBaseLocation || crew.homeBaseTime);

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: 'Crew plan', headerShown: true }} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottomPad }]}>
        <Text style={styles.secondaryLine} accessibilityRole="header">
          {[crew.name, hub.festivalName ?? festivalName, memberCountLabel(hub.memberCount)].filter(Boolean).join(' · ')}
        </Text>
        <FreshnessChip surface="crew" onlyWhenNotable frozen={readOnly} />
        <CrewFacesRow />

        {/* Active meeting point */}
        {showMeetUp ? (
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              {/* Aqua, not coral: "Meet up" is a neutral location/navigation
                  feature. Coral is reserved for danger/SOS only (one-accent rule);
                  the live map's equivalent meeting-point pin is neutral, so a coral
                  icon here was an inconsistent accent misuse. */}
              <Ionicons name="location" size={iconSize.action} color={t.colors.accent.aqua} {...DECORATIVE} />
              <Text style={styles.cardTitle} accessibilityRole="header">Meet up</Text>
            </View>
            {hub.meetingPoint ? (
              <View style={styles.cardBody}>
                <Text style={styles.primaryLine}>{hub.meetingPoint.label}</Text>
                <Text style={styles.secondaryLine}>{hub.meetingPoint.location}</Text>
                {hub.meetingPoint.meet_at ? (
                  <Text style={styles.accentLine}>
                    {
                      meetingTimeDisplay(
                        hub.meetingPoint.meet_at,
                        hub.meetingPoint.recurs_daily,
                        days,
                        new Date(nowMs),
                        resolveFestivalTimeZone(currentFestival),
                      ).label
                    }
                  </Text>
                ) : null}
              </View>
            ) : (
              <>
                <Text style={styles.emptyLine}>No meeting point yet.</Text>
                <Button label="Add meeting point" variant="secondary" size="sm" onPress={() => openCrewTab('find')} />
              </>
            )}
          </View>
        ) : null}

        {/* Crew home base */}
        {showHomeBase ? (
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Ionicons name="home" size={iconSize.action} color={t.colors.accent.aqua} {...DECORATIVE} />
              <Text style={styles.cardTitle} accessibilityRole="header">{COPY.homeBase.name}</Text>
            </View>
            {crew.homeBaseLocation || crew.homeBaseTime ? (
              <View style={styles.cardBody}>
                {crew.homeBaseLocation ? <Text style={styles.primaryLine}>{crew.homeBaseLocation}</Text> : null}
                {crew.homeBaseTime ? <Text style={styles.secondaryLine}>{formatTimeOrRaw(crew.homeBaseTime)}</Text> : null}
              </View>
            ) : hub.isOwner ? (
              <>
                <Text style={styles.emptyLine}>No Home Base yet.</Text>
                <Button label={COPY.homeBase.set} variant="secondary" size="sm" onPress={() => openCrewTab('find')} />
              </>
            ) : (
              <Text style={styles.emptyLine}>{`No Home Base yet. Ask ${hub.ownerName ?? 'the crew owner'} to set one.`}</Text>
            )}
          </View>
        ) : null}

        {/* A crew of one has nobody to compare with. */}
        {hub.isPast && hub.memberCount < 2 ? null : hub.isPast ? (
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Ionicons name="star-outline" size={iconSize.action} color={t.colors.accent.aqua} {...DECORATIVE} />
              <Text style={styles.cardTitle} accessibilityRole="header">{CREW_TOP_PICKS_TITLE}</Text>
            </View>
            {hub.howWeDid.length === 0 ? (
              <Text style={styles.emptyLine}>Your crew had no picks in common at this festival.</Text>
            ) : (
              hub.howWeDid.map((e) => mixRow(e.set, crewPickCountLabel(e.count, 'picked')))
            )}
            <Button label={COPY.wrap.open} variant="secondary" size="sm" onPress={() => router.push('/wrap')} />
          </View>
        ) : (
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Ionicons name="time" size={iconSize.action} color={t.colors.accent.aqua} {...DECORATIVE} />
              <Text style={styles.cardTitle} accessibilityRole="header">Up next</Text>
            </View>
            {hub.upNext.length === 0 ? (
              <>
                <Text style={styles.emptyLine}>No crew picks coming up.</Text>
                <Button label="Browse the lineup" variant="secondary" size="sm" onPress={() => router.navigate('/(tabs)')} />
                <Button label="Invite your crew" variant="secondary" size="sm" onPress={() => openCrewTab('members')} />
              </>
            ) : (
              <View style={styles.slotList}>
                {hub.upNext.map((slot) => (
                  <View key={slot.startMs} style={styles.slot}>
                    <Text style={styles.slotTime} accessibilityRole="header">{slotHeading(slot, days ?? [])}</Text>
                    {slot.groups.map((g) => {
                      const artist = artistDisplayName(g.set);
                      const names = memberSummary(g.names);
                      const stage = getStageName(g.set.stageId);
                      return (
                        <View key={g.set.id} style={styles.pickRow}>
                          <AppPressable
                            style={styles.pickLink}
                            onPress={() => openSet(g.set)}
                            accessibilityRole="button"
                            accessibilityLabel={`Open ${artist}, ${PRIORITY_LABEL[g.priority]}, ${formatSetTimeRange(g.set) || 'TBA'}${stage ? `, ${stage}` : ''}, ${names}`}
                            {...artistOpenActions(g.set)}
                          >
                            <View style={styles.priorityBadge}>
                              <Ionicons name={priorityIconName(g.priority)} size={iconSize.xs} color={priorityColor(t, g.priority)} />
                              <Text style={styles.priorityText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                                {PRIORITY_LABEL[g.priority]}
                              </Text>
                            </View>
                            <Text style={styles.pickSet}>
                              <Text style={styles.pickMember}>
                                <ArtistNameRuns set={g.set} />
                              </Text>
                              {` · ${unbrokenTimes(formatSetTimeRange(g.set)) || 'TBA'}`}
                              {stage ? ` · ${stage}` : ''}
                              {` · ${names}`}
                            </Text>
                          </AppPressable>
                          {hub.myPicks[g.set.id] ? (
                            <View style={styles.addedChip} accessible accessibilityLiveRegion="polite" accessibilityLabel={`${artist} added to my picks`}>
                              <Ionicons name="checkmark" size={iconSize.xs} color={t.colors.accent.aqua} />
                              <Text style={styles.addedText} maxFontSizeMultiplier={MAX_FONT_SCALE}>Added</Text>
                            </View>
                          ) : (
                            <Button
                              label="Add"
                              variant="utility"
                              size="sm"
                              accessibilityLabel={`Add ${artist} to my picks`}
                              onPress={() => addPick(g.set, g.priority)}
                            />
                          )}
                        </View>
                      );
                    })}
                  </View>
                ))}
              </View>
            )}
          </View>
        )}

        {!hub.isPast && hub.mix.length > 0 ? (
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Ionicons name="people" size={iconSize.action} color={t.colors.accent.aqua} {...DECORATIVE} />
              <Text style={styles.cardTitle} accessibilityRole="header">Crew mix</Text>
            </View>
            {hub.mix.map((e) => mixRow(e.set, crewPickCountLabel(e.count, 'want')))}
          </View>
        ) : null}

        {hub.whereabouts.length > 0 ? (
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Ionicons name="navigate" size={iconSize.action} color={t.colors.accent.aqua} {...DECORATIVE} />
              <Text style={styles.cardTitle} accessibilityRole="header">Where everyone is</Text>
            </View>
            {hub.whereabouts.map((w) => (
              <Text key={w.userId} style={w.sos ? styles.sosLine : styles.secondaryLine}>
                {w.sos ? '\u26A0 ' : ''}
                {whereaboutLine(w)}
              </Text>
            ))}
            {hub.whereaboutsMore > 0 ? (
              <Text style={styles.emptyLine}>{`+${hub.whereaboutsMore} more. Open ${COPY.find.name} to see everyone.`}</Text>
            ) : null}
            <Button label={`Open ${COPY.find.name}`} variant="secondary" size="sm" onPress={() => openCrewTab('find')} />
          </View>
        ) : null}

        {hub.openPolls.length > 0 ? (
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Ionicons name="bar-chart" size={iconSize.action} color={t.colors.accent.aqua} {...DECORATIVE} />
              <Text style={styles.cardTitle} accessibilityRole="header">Open polls</Text>
            </View>
            {hub.openPolls.slice(0, 2).map((p) => (
              <Text key={p.id} style={styles.secondaryLine}>{p.question}</Text>
            ))}
            {hub.openPolls.length > 2 ? <Text style={styles.emptyLine}>{`+${hub.openPolls.length - 2} more`}</Text> : null}
            <Button label="Vote" variant="secondary" size="sm" onPress={() => openCrewTab('plan')} />
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  screen: {
    flex: 1,
    backgroundColor: t.colors.bg.primary,
  },
  content: {
    padding: t.spacing[4],
    gap: t.spacing[3],
  },
  card: {
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
    padding: t.spacing[4],
    gap: t.spacing[2],
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  cardTitle: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
  },
  cardBody: {
    gap: t.spacing[1],
  },
  primaryLine: {
    ...typeStyle('body', 600),
    color: t.colors.text.primary,
  },
  secondaryLine: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  accentLine: {
    ...typeStyle('caption', 600),
    color: t.colors.accent.aqua,
  },
  sosLine: {
    ...typeStyle('caption', 700),
    color: t.colors.text.danger,
  },
  addedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
    paddingHorizontal: t.spacing[2],
    minHeight: 44,
  },
  addedText: {
    ...typeStyle('caption', 600),
    color: t.colors.text.secondary,
  },
  emptyLine: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  slotList: {
    gap: t.spacing[3],
  },
  slot: {
    gap: t.spacing[2],
  },
  slotTime: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
    textTransform: 'uppercase',
  },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  pickLink: {
    minHeight: 44,
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  mixRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: t.spacing[1],
    gap: t.spacing[2],
  },
  mixText: {
    flex: 1,
    gap: t.spacing[1],
  },
  priorityBadge: {
    paddingHorizontal: t.spacing[2],
    paddingVertical: t.spacing[1],
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.bg.elevated,
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
  },
  priorityText: {
    ...typeStyle('caption', 700),
    // Primary text on the elevated badge; the icon carries the priority color.
    color: t.colors.text.primary,
  },
  pickMember: {
    ...typeStyle('body', 600),
    color: t.colors.text.primary,
    flexShrink: 1,
  },
  pickSet: {
    ...typeStyle('body'),
    color: t.colors.text.secondary,
    flexShrink: 1,
  },
}));
