import { useCallback, useRef, useState } from 'react';
import { SectionList, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { Ionicons } from '@expo/vector-icons';
import {
  useAnnouncementStore,
  useCrewStore,
  useFestivalDataStore,
  useInboxStore,
  isInboxItemUnread,
  INBOX_SAVED_NOTICE,
  type InboxItem,
} from '@festie/shared/stores';
import { INBOX_COPY, inboxRowLabel, inboxRowLine } from '@festie/shared/constants';
import { NOTIFICATION_SETTINGS_LABEL, crewMemberName, groupActivityByDay, memberAvatarUrl } from '@festie/shared/utils';
import { inboxAge, inboxAgo, inboxRowPerson, inboxRowSign, isUrgentInboxItem } from '@festie/shared/utils/inboxRow';
import { MAX_FONT_SCALE, makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { useAnnounce, useAnnounceIos } from '../hooks/useAnnounce';
import { useListBottomInset } from '../hooks/useListBottomInset';
import { hasNotificationTarget, routeNotification } from '../lib/routeNotification';
import AppPressable from '../components/AppPressable';
import Avatar from '../components/Avatar';
import Button from '../components/Button';
import EmptyState from '../components/EmptyState';
import FestieIcon from '../components/FestieIcon';
import LoadErrorState from '../components/LoadErrorState';
import ArtistName from '../components/ArtistName';
import SectionLabel from '../components/SectionLabel';
import Sign from '../components/Sign';
import { Skeleton } from '../components/Skeleton';

/** A face or a sign disc of 40, as the kit draws both in a row. */
const LEAD = 40;

/** The face of the member a row is about, or the sign of the thing, with the unread dot on it. */
function InboxLead({ item, urgent, unread }: { item: InboxItem; urgent: boolean; unread: boolean }) {
  const t = useTokens();
  const styles = useStyles();
  const person = useCrewStore((s) => inboxRowPerson(item, s.crewMembers, s.activeCrew?.id));
  const sign = inboxRowSign(item, urgent);
  const ink =
    sign?.tone === 'danger' ? t.colors.text.danger : sign?.tone === 'warning' ? t.colors.status.warning : t.colors.text.primary;
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {person ? (
        <Avatar name={crewMemberName(person)} image={memberAvatarUrl(person)} size="md" decorative />
      ) : (
        // News of a kind this version does not know: drawn unsure.
        <View style={[styles.disc, !sign && styles.discUnsure]}>
          {sign?.name === 'flag' ? (
            <FestieIcon name="meet" size={t.iconSize.md} color={ink} />
          ) : sign ? (
            <Sign name={sign.name} size={t.iconSize.md} color={ink} />
          ) : null}
        </View>
      )}
      {unread ? <View style={styles.dot} /> : null}
    </View>
  );
}

/** The artist a notification is about, as its own button under the row. Hidden when the set is not loaded. */
function InboxArtist({ setId }: { setId?: string }) {
  const styles = useStyles();
  const set = useFestivalDataStore((s) => (setId ? s.sets.find((x) => x.id === setId) : undefined));
  const separator = useFestivalDataStore((s) => s.currentFestival?.b2bSeparator);
  if (!set) return null;
  return (
    <View style={styles.artistLine}>
      <Text style={styles.artistPrefix}>Artist:</Text>
      <View style={styles.artistName}>
        <ArtistName set={set} separator={separator} textStyle={styles.artistLink} />
      </View>
    </View>
  );
}

export default function InboxScreen() {
  const t = useTokens();
  const styles = useStyles();
  const router = useRouter();
  const bottomPad = useListBottomInset({ base: t.spacing[10] });
  // Past this size the words need the whole width, so the age goes under them.
  const ageBelow = useWindowDimensions().fontScale > MAX_FONT_SCALE;
  const items = useInboxStore((s) => s.items);
  const loaded = useInboxStore((s) => s.loaded);
  const loading = useInboxStore((s) => s.loading);
  const error = useInboxStore((s) => s.error);
  const load = useInboxStore((s) => s.load);
  const announcements = useAnnouncementStore((s) => s.items);
  // Unread dots are judged against the marker from before this visit.
  const prevSeenAt = useRef<string | null>(useInboxStore.getState().seenAt);

  useFocusEffect(
    useCallback(() => {
      prevSeenAt.current = useInboxStore.getState().seenAt;
      void (async () => {
        await useInboxStore.getState().load();
        await useInboxStore.getState().markAllSeen();
        Notifications.setBadgeCountAsync(0).catch((e) => console.warn('inbox: badge reset failed', e));
      })();
    }, []),
  );

  // The header block has a live region (TalkBack reads it), so iOS alone speaks it. The empty-list error state has none.
  useAnnounceIos(error && items.length > 0 ? INBOX_SAVED_NOTICE : null);
  useAnnounce(error && items.length === 0 ? error : null);

  // Only a pull gesture shows the spinner; the focus reload stays silent.
  const [pulling, setPulling] = useState(false);
  const onPull = useCallback(async () => {
    setPulling(true);
    try {
      await load();
    } finally {
      setPulling(false);
    }
  }, [load]);

  const settingsAction = { label: NOTIFICATION_SETTINGS_LABEL, onPress: () => router.push({ pathname: '/settings/[section]', params: { section: 'notifications' } }) };

  const renderRow = (item: InboxItem, ms: number) => {
    const unread = isInboxItemUnread(item, prevSeenAt.current);
    const urgent = isUrgentInboxItem(item, announcements);
    const age = inboxAge(ms);
    const line = inboxRowLine(item, urgent);
    const label = inboxRowLabel({ title: item.title, body: line }, inboxAgo(age), unread);
    const data = { ...item.data, type: item.type };
    const tappable = hasNotificationTarget(data);
    const ageText = <Text style={styles.rowAge}>{age}</Text>;
    const rowContent = (
      <>
        <InboxLead item={item} urgent={urgent} unread={unread} />
        <View style={styles.rowText}>
          <Text style={[styles.rowTitle, !unread && styles.rowTitleRead]}>{item.title}</Text>
          <Text style={styles.rowBody}>{line}</Text>
          {ageBelow ? ageText : null}
        </View>
        <View style={styles.rowEnd}>
          {ageBelow ? null : ageText}
          {tappable ? (
            <Ionicons name="chevron-forward" size={t.iconSize.sm} color={t.colors.text.secondary} style={styles.chevron} />
          ) : null}
        </View>
      </>
    );
    return (
      <View>
        {tappable ? (
          <AppPressable
            style={styles.row}
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={() => routeNotification(router, data)}
          >
            {rowContent}
          </AppPressable>
        ) : (
          <View style={styles.row} accessible accessibilityLabel={label}>
            {rowContent}
          </View>
        )}
        <InboxArtist setId={item.data.setId} />
      </View>
    );
  };

  const body =
    !loaded && loading && items.length === 0 ? (
      <View style={[styles.column, styles.skeletonList]} accessible accessibilityRole="progressbar" accessibilityState={{ busy: true }} accessibilityLabel="Loading notifications">
        {Array.from({ length: 4 }, (_, i) => (
          <View key={i} style={styles.row}>
            <Skeleton width={LEAD} height={LEAD} radius={LEAD / 2} />
            <View style={styles.skeletonText}>
              <Skeleton width="66%" />
              <Skeleton width="83%" />
            </View>
          </View>
        ))}
      </View>
    ) : error && items.length === 0 ? (
      <LoadErrorState
        title={INBOX_COPY.error}
        message={error === INBOX_COPY.error ? undefined : error}
        action={{ label: INBOX_COPY.retry, onPress: () => void load() }}
      />
    ) : (
      <SectionList
        sections={groupActivityByDay(items).map((day) => ({ heading: day.heading, data: day.items }))}
        keyExtractor={(row) => row.entry.id}
        renderItem={({ item }) => renderRow(item.entry, item.ms)}
        renderSectionHeader={({ section }) => <SectionLabel style={styles.dayLabel}>{section.heading}</SectionLabel>}
        stickySectionHeadersEnabled={false}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        refreshing={pulling}
        onRefresh={() => void onPull()}
        contentContainerStyle={[styles.column, { paddingBottom: bottomPad }, items.length === 0 && styles.emptyGrow]}
        ListHeaderComponent={
          error ? (
            <View style={styles.message}>
              {/* One live region, on the text: a role=alert as well would make TalkBack speak it twice. */}
              <Text style={styles.errorText} accessibilityLiveRegion="polite">{INBOX_SAVED_NOTICE}</Text>
              <Button label={INBOX_COPY.retry} variant="quiet" onPress={() => void load()} />
            </View>
          ) : undefined
        }
        ListEmptyComponent={loaded && !error ? <EmptyState illustration="alerts" title={INBOX_COPY.emptyTitle} message={INBOX_COPY.emptyBody} action={settingsAction} /> : undefined}
      />
    );

  return (
    <View style={styles.screen}>
      <Stack.Screen
        options={{
          headerShown: true,
          title: INBOX_COPY.title,
          headerRight: () => (
            <AppPressable
              onPress={settingsAction.onPress}
              accessibilityRole="button"
              accessibilityLabel={settingsAction.label}
              style={styles.headerButton}
            >
              <Ionicons name="settings-outline" size={t.iconSize.md} color={t.colors.text.secondary} />
            </AppPressable>
          ),
        }}
      />
      {body}
    </View>
  );
}

const useStyles = makeStyles((t) => {
  const title = typeStyle('body', 600);
  const underText = t.spacing[4] + LEAD + t.spacing[4];
  return {
    screen: { flex: 1, backgroundColor: t.colors.bg.primary },
    column: { width: '100%', maxWidth: 640, alignSelf: 'center' },
    emptyGrow: { flexGrow: 1 },
    skeletonList: { paddingTop: t.spacing[4] },
    skeletonText: { flex: 1, gap: t.spacing[2] },
    dayLabel: { marginHorizontal: t.spacing[4] },
    row: {
      minHeight: 56,
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: t.spacing[4],
      paddingHorizontal: t.spacing[4],
      paddingVertical: t.spacing[3],
    },
    disc: {
      width: LEAD,
      height: LEAD,
      borderRadius: t.radii.pill,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: t.colors.overlay[5],
    },
    discUnsure: { backgroundColor: 'transparent', borderWidth: 2, borderStyle: 'dashed', borderColor: t.colors.text.secondary },
    dot: {
      position: 'absolute',
      top: -4,
      right: -4,
      width: 14,
      height: 14,
      borderRadius: t.radii.pill,
      borderWidth: 2,
      borderColor: t.colors.bg.primary,
      backgroundColor: t.colors.accent.aqua,
    },
    rowText: { flex: 1 },
    rowTitle: { ...title, color: t.colors.text.primary },
    rowTitleRead: { ...typeStyle('body', 500) },
    // 14px like web text-sm: the message is the row's main content.
    rowBody: { ...typeStyle('label', 400), color: t.colors.text.secondary },
    // As high as the first line of the title, so the age stands beside it.
    rowEnd: { flexDirection: 'row', alignItems: 'center', gap: t.spacing[1], minHeight: title.lineHeight },
    rowAge: { ...typeStyle('caption'), color: t.colors.text.secondary, fontVariant: ['tabular-nums'] },
    chevron: { alignSelf: 'center' },
    artistLine: { flexDirection: 'row', alignItems: 'flex-start', gap: t.spacing[1], paddingBottom: t.spacing[3], paddingLeft: underText, paddingRight: t.spacing[4] },
    artistPrefix: { ...typeStyle('label', 400), color: t.colors.text.secondary },
    artistName: { flexShrink: 1 },
    artistLink: { ...typeStyle('label', 600), color: t.colors.text.primary },
    separator: { height: StyleSheet.hairlineWidth, marginHorizontal: t.spacing[4], backgroundColor: t.colors.border.edge },
    message: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: t.spacing[3],
      paddingHorizontal: t.spacing[4],
      paddingTop: t.spacing[3],
    },
    errorText: { ...typeStyle('label', 400), color: t.colors.text.secondary, flexShrink: 1 },
    headerButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  };
});
