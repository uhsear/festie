import { useRef, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  type ScrollViewInstance,
  type ViewInstance,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useCrewStore, useFestivalStore, useFestivalModeStore, useLiveLocationStore } from '@festie/shared/stores';
import { LOW_POWER_COPY } from '@festie/shared/constants';
import type { Crew, Festival, User } from '@festie/shared/types';
import { useTokens } from '../../hooks/useTokens';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { useKeptScroll, type SectionPlaces } from '../../hooks/useKeptScroll';
import { useKeyboardScrollInset } from '../../hooks/useKeyboardScrollInset';
import Button from '../Button';
import SectionLabel from '../SectionLabel';
import CrewHomeBase from '../CrewHomeBase';
import CrewPhotoLink from '../CrewPhotoLink';
import CrewMeetingPoints from '../CrewMeetingPoints';
import CrewStatus from '../CrewStatus';
import CrewActivity from '../CrewActivity';
import CrewLiveLocation from '../CrewLiveLocation';
import CrewSos from '../CrewSos';
import CrewCheckIn from '../CrewCheckIn';
import { BeaconRow } from '../BeaconModal';
import { LowPowerIndicator } from '../LowPowerControls';
import type { ReactElement, ReactNode, RefObject } from 'react';
import { usePaneWidth } from '../../lib/columns';
import CrewColumns from './CrewColumns';
import CrewFacesRow from './CrewFacesRow';
import CrewSection from './CrewSection';
import { useStyles } from './styles';

interface CrewFindTabProps {
  crew: Crew;
  crewFestival: Festival | null | undefined;
  crewRefreshControl: ReactElement;
  staleNote?: ReactNode;
  festivalDays: ReturnType<typeof useFestivalStore.getState>['days'];
  inviteCard: ReactNode;
  isOwner: boolean;
  readOnly: boolean;
  lowPowerMode: boolean;
  sectionPlaces: RefObject<SectionPlaces>;
  tabBodyStyle: StyleProp<ViewStyle>;
  tabScrollStyle: StyleProp<ViewStyle>;
  user: User;
}

export default function CrewFindTab({
  crew,
  crewFestival,
  crewRefreshControl,
  staleNote,
  festivalDays,
  inviteCard,
  isOwner,
  readOnly,
  lowPowerMode,
  sectionPlaces,
  tabBodyStyle,
  tabScrollStyle,
  user,
}: CrewFindTabProps) {
  const styles = useStyles();
  const t = useTokens();
  const reduceMotion = useReduceMotion();
  const sharingHere = useLiveLocationStore((s) => s.shareIntent?.crewId === crew.id);
  // Exactly one, not "at most one": a list that has not loaded must not hide the check-in card.
  const solo = useCrewStore((s) => (s.crewMembers.length ? s.crewMembers : crew.members)?.length === 1);
  const [pointsEmpty, setPointsEmpty] = useState(false);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const meetingPointsRef = useRef<ViewInstance>(null);
  const paneWidth = usePaneWidth();
  const keyboardInset = useKeyboardScrollInset(scrollRef);
  const keptScroll = useKeptScroll(sectionPlaces, 'find', (y) => scrollRef.current?.scrollTo({ y, animated: false }));
  const above = (
    <>
      {staleNote}
      {/* DC2: SOS must be reachable without any scroll — top of the pane,
          always visible the instant the Find tab opens. */}
      <CrewSos crewId={crew.id} currentUserId={user.id} />
      <CrewFacesRow />
      {inviteCard}
    </>
  );
  const homeBase = (
    <CrewHomeBase crewId={crew.id} location={crew.homeBaseLocation} time={crew.homeBaseTime} isOwner={isOwner && !readOnly} />
  );
  // Where people are comes first, then where to meet.
  const left = (
    <>
      {/* A running share keeps this block on an archived festival: it holds Pause and Stop. */}
      {!readOnly || sharingHere ? (
        <>
          <SectionLabel>Live location</SectionLabel>
          {/* In low-power mode the battery-hungry live-location share is paused
              (gated by the shared festival low-power flag); a chip explains why. */}
          <View style={styles.liveSafetyBlock}>
            {lowPowerMode ? (
              <View style={styles.lowPowerPaused}>
                <LowPowerIndicator />
                <Text style={styles.lowPowerPausedText}>{LOW_POWER_COPY.livePaused}</Text>
                <Button
                  variant="secondary"
                  label={LOW_POWER_COPY.turnOff}
                  onPress={() => useFestivalModeStore.getState().setLowPowerMode(false)}
                />
              </View>
            ) : (
              <CrewLiveLocation crewId={crew.id} />
            )}
          </View>
        </>
      ) : null}
      <BeaconRow />

      <CrewStatus crewId={crew.id} currentUserId={user.id} />

      {pointsEmpty && !crew.homeBaseLocation ? null : <SectionLabel>Meeting points</SectionLabel>}
      {crew.homeBaseLocation ? homeBase : null}
      {/* display none, not unmounted: the list inside loads the points, and an empty wrapper would still take a gap. */}
      <View
        ref={meetingPointsRef}
        style={pointsEmpty ? { display: 'none' } : undefined}
      >
        {/* The edit form opens above the list, so scroll it into view after a far-down Edit tap. */}
        <CrewMeetingPoints
          crewId={crew.id}
          currentUserId={user.id}
          isOwner={isOwner && !readOnly}
          festival={crewFestival}
          days={crewFestival ? festivalDays : undefined}
          onEmptyChange={setPointsEmpty}
          columnWidth={paneWidth}
          onFormShown={(y) => {
            // The section stands in a column, so its place in the scroll body is measured.
            const body = scrollRef.current?.getInnerViewRef();
            if (!body) return;
            keptScroll.release();
            meetingPointsRef.current?.measureLayout(body, (_x, top) =>
              scrollRef.current?.scrollTo({ y: Math.max(0, top + y - t.spacing[2]), animated: !reduceMotion }),
            );
          }}
        />
      </View>
      {crew.homeBaseLocation ? null : homeBase}
    </>
  );
  const right = (
    <>
      <CrewCheckIn crewId={crew.id} solo={solo} />

      <CrewPhotoLink crewId={crew.id} photoAlbumUrl={crew.photoAlbumUrl} readOnly={readOnly} />

      <SectionLabel>Activity</SectionLabel>
      <CrewActivity crewId={crew.id} />
    </>
  );
  return (
    <CrewSection>
      <ScrollView
        ref={scrollRef}
        {...keptScroll.handlers}
        style={tabBodyStyle}
        contentContainerStyle={tabScrollStyle}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={crewRefreshControl}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
      >
        {above}
        <CrewColumns left={left} right={right} />
        {keyboardInset > 0 ? <View style={{ height: keyboardInset }} /> : null}
      </ScrollView>
    </CrewSection>
  );
}
