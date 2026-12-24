import {
  View,
  ScrollView,
  type ScrollViewInstance,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import type { Crew, CrewMember, User } from '@festie/shared/types';
import { useKeptScroll, type SectionPlaces } from '../../hooks/useKeptScroll';
import SectionLabel from '../SectionLabel';
import CrewExpenses from '../CrewExpenses';
import { useRef, type ReactElement, type ReactNode, type RefObject } from 'react';
import CrewSection from './CrewSection';
import { useStyles } from './styles';

interface CrewMoneyTabProps {
  crew: Crew;
  crewRefreshControl: ReactElement;
  staleNote?: ReactNode;
  hasUnsettledBalance: boolean;
  members: CrewMember[];
  sectionPlaces: RefObject<SectionPlaces>;
  tabBodyStyle: StyleProp<ViewStyle>;
  tabScrollStyle: StyleProp<ViewStyle>;
  user: User;
}

export default function CrewMoneyTab({
  crew,
  crewRefreshControl,
  staleNote,
  hasUnsettledBalance,
  members,
  sectionPlaces,
  tabBodyStyle,
  tabScrollStyle,
  user,
}: CrewMoneyTabProps) {
  const styles = useStyles();
  const moneyScrollRef = useRef<ScrollViewInstance>(null);
  const keptScroll = useKeptScroll(sectionPlaces, 'money', (y) => moneyScrollRef.current?.scrollTo({ y, animated: false }));
  return (
    <CrewSection>
      <ScrollView
        ref={moneyScrollRef}
        {...keptScroll.handlers}
        style={tabBodyStyle}
        contentContainerStyle={tabScrollStyle}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={crewRefreshControl}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        {staleNote}
        <CrewExpenses
          crewId={crew.id}
          members={members}
          currentUserId={user.id}
          heading={
            <View style={styles.sectionHeadTitle}>
              <SectionLabel style={styles.sectionLabelFlush}>Expenses</SectionLabel>
              {hasUnsettledBalance ? (
                <View style={styles.unsettledDot} accessible accessibilityLabel="You have an unsettled balance" />
              ) : null}
            </View>
          }
        />
      </ScrollView>
    </CrewSection>
  );
}
