import { useCallback, useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { Ionicons } from '@expo/vector-icons';
import { useFestivalDataStore, useInboxStore, isInboxItemUnread, INBOX_SAVED_NOTICE, type InboxItem } from '@festie/shared/stores';
import { INBOX_COPY, inboxFestivalName, inboxRowLabel } from '@festie/shared/constants';
import { NOTIFICATION_SETTINGS_LABEL, timeAgo } from '@festie/shared/utils';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { useAnnounce, useAnnounceIos } from '../hooks/useAnnounce';
import { useListBottomInset } from '../hooks/useListBottomInset';
import { hasNotificationTarget, routeNotification } from '../lib/routeNotification';
import AppPressable from '../components/AppPressable';
import Button from '../components/Button';
import EmptyState from '../components/EmptyState';
import LoadErrorState from '../components/LoadErrorState';
import ArtistName from '../components/ArtistName';
import { Skeleton } from '../components/Skeleton';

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
  const items = useInboxStore((s) => s.items);
  const loaded = useInboxStore((s) => s.loaded);
  const loading = useInboxStore((s) => s.loading);
  const error = useInboxStore((s) => s.error);
  const load = useInboxStore((s) => s.load);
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

  const retry = <Button label={INBOX_COPY.retry} variant="ghost" onPress={() => void load()} />;

  const settingsAction = { label: NOTIFICATION_SETTINGS_LABEL, onPress: () => router.push({ pathname: '/settings/[section]', params: { section: 'notifications' } }) };

  const renderItem = ({ item }: { item: InboxItem }) => {
    const unread = isInboxItemUnread(item, prevSeenAt.current);
    const ago = timeAgo(Date.parse(item.createdAt));
    const data = { ...item.data, type: item.type };
    const tappable = hasNotificationTarget(data);
    const rowContent = (
      <>
          <View
            style={[styles.dot, !unread && styles.dotHidden]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          />
          <View style={styles.rowText}>
            <Text style={[styles.rowTitle, !unread && styles.rowTitleRead]}>{item.title}</Text>
            <Text style={styles.rowBody}>{item.body}</Text>
            <Text style={styles.rowTime}>{[ago, inboxFestivalName(item)].filter(Boolean).join(' · ')}</Text>
          </View>
          {tappable ? (
            <Ionicons name="chevron-forward" size={t.iconSize.sm} color={t.colors.text.muted} style={styles.chevron} />
          ) : null}
      </>
    );
    return (
      <View>
        {tappable ? (
          <AppPressable
            style={styles.row}
            accessibilityRole="button"
            accessibilityLabel={inboxRowLabel(item, ago, unread)}
            onPress={() => routeNotification(router, data)}
          >
            {rowContent}
          </AppPressable>
        ) : (
          <View style={styles.row} accessible accessibilityLabel={inboxRowLabel(item, ago, unread)}>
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
          <View key={i} style={styles.skeletonRow}>
            <Skeleton width="66%" />
            <Skeleton />
            <Skeleton width="33%" />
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
      <FlatList
        data={items}
        keyExtractor={(i) => i.id}
        renderItem={renderItem}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        refreshing={pulling}
        onRefresh={() => void onPull()}
        contentContainerStyle={[styles.column, { paddingBottom: bottomPad }, items.length === 0 && styles.emptyGrow]}
        ListHeaderComponent={
          error ? (
            <View style={styles.message}>
              {/* One live region, on the text: a role=alert as well would make TalkBack speak it twice. */}
              <Text style={styles.errorText} accessibilityLiveRegion="polite">{items.length > 0 ? INBOX_SAVED_NOTICE : error}</Text>
              {retry}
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
              <Ionicons name="options-outline" size={t.iconSize.md} color={t.colors.accent.aqua} />
            </AppPressable>
          ),
        }}
      />
      {body}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  screen: { flex: 1, backgroundColor: t.colors.bg.primary },
  column: { width: '100%', maxWidth: 600, alignSelf: 'center' },
  emptyGrow: { flexGrow: 1 },
  skeletonList: { paddingTop: t.spacing[2] },
  skeletonRow: { gap: t.spacing[2], paddingHorizontal: t.spacing[4], paddingVertical: t.spacing[3], paddingLeft: t.spacing[4] + 8 + t.spacing[3] },
  row: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
  },
  rowText: { flex: 1, gap: t.spacing[1] },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginTop: t.spacing[2],
    backgroundColor: t.colors.accent.aqua,
  },
  dotHidden: { opacity: 0 },
  rowTitle: { ...typeStyle('body', 600), color: t.colors.text.primary },
  rowTitleRead: { ...typeStyle('body', 500) },
  chevron: { marginTop: t.spacing[1] },
  // 14px like web text-sm: the message is the row's main content.
  rowBody: { ...typeStyle('label', 400), color: t.colors.text.secondary },
  rowTime: { ...typeStyle('caption'), color: t.colors.text.secondary },
  artistLine: { flexDirection: 'row', alignItems: 'flex-start', gap: t.spacing[1], paddingHorizontal: t.spacing[4], paddingBottom: t.spacing[3], paddingLeft: t.spacing[4] + 8 + t.spacing[3] },
  artistPrefix: { ...typeStyle('label', 400),color: t.colors.text.secondary },
  artistName: { flexShrink: 1 },
  artistLink: { ...typeStyle('label', 600),color: t.colors.accent.aqua },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: t.colors.border.light },
  message: { padding: t.spacing[4], gap: t.spacing[2], alignItems: 'flex-start' },
  errorText: { ...typeStyle('body'), color: t.colors.text.secondary },
  headerButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
}));
