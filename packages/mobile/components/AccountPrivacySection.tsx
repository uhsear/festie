import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { ACCOUNT_COPY, MODERATION_COPY, PRIVACY_COPY } from '@festie/shared/constants';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { fetchSharingStatus, stopAllSharing } from '@festie/shared/services';
import type { SharingStatus } from '@festie/shared/services';
import { useAuthStore, useCrewStore, useLiveLocationStore, useModerationStore, useUIStore } from '@festie/shared/stores';
import { buildPrivacySummary } from '@festie/shared/utils';
import Button from './Button';
import AppPressable from './AppPressable';
import LiveText from './LiveText';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import { notifyDiscordSharingChanged, useDiscordSharingVersion } from '../lib/discordConsent';

const formatClock = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/**
 * "Who can see what" card: one row per thing Festie shares, plus "Stop all sharing".
 * The status-location row comes from GET /account/sharing so it covers every crew,
 * not only the open one; it falls back to local data when that call fails.
 */
export default function AccountPrivacySection({ refreshSignal = 0 }: { refreshSignal?: number }) {
  const t = useTokens();
  const styles = useStyles();
  const haptics = useHaptics();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const userId = user?.id;
  const sharingVersion = useDiscordSharingVersion();
  const shareIntent = useLiveLocationStore((s) => s.shareIntent);
  const crews = useCrewStore((s) => s.crews);
  const activeCrew = useCrewStore((s) => s.activeCrew);
  const crewStatuses = useCrewStore((s) => s.crewStatuses);
  const offlineMode = useUIStore((s) => s.offlineMode);
  const [statusLocations, setStatusLocations] = useState<SharingStatus['statusLocations'] | null>(null);
  const [discordSharing, setDiscordSharing] = useState<boolean | undefined>(undefined);
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusFailed, setStatusFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const blockedUsers = useModerationStore((s) => s.blockedUsers);
  const blockedLoaded = useModerationStore((s) => s.loaded);
  const [blockedFailed, setBlockedFailed] = useState(false);
  const [unblockingId, setUnblockingId] = useState<string | null>(null);

  // Only the newest read may set state: one that started before a change would put the old answer back.
  const latestLoad = useRef(0);
  const load = useCallback(() => {
    const id = ++latestLoad.current;
    fetchSharingStatus()
      .then((s) => {
        if (id !== latestLoad.current) return;
        setStatusLocations(s.statusLocations ?? null);
        setDiscordSharing(s.sharePicksDiscord);
        setStatusFailed(false);
        setStatusLoading(false);
      })
      .catch((err) => {
        console.error('Could not load sharing status', err);
        if (id !== latestLoad.current) return;
        setStatusLocations(null);
        setDiscordSharing(undefined);
        setStatusFailed(true);
        setStatusLoading(false);
      });
  }, []);

  const retry = () => {
    setStatusLoading(true);
    setStatusFailed(false);
    load();
  };

  useEffect(() => {
    if (userId) load();
  }, [userId, sharingVersion, load]);

  const loadBlocked = useCallback(() => {
    if (!userId) return;
    useModerationStore.getState().load().catch((err) => {
      console.error('Could not load blocked people', err);
      setBlockedFailed(true);
    });
  }, [userId]);

  useEffect(() => {
    loadBlocked();
  }, [loadBlocked]);

  // Pull-to-refresh on the Account tab bumps refreshSignal; the mount load already covers signal 0.
  useEffect(() => {
    if (refreshSignal > 0 && userId) {
      load();
      loadBlocked();
    }
  }, [refreshSignal, userId, load, loadBlocked]);

  const summary = useMemo(
    () =>
      buildPrivacySummary({
        user,
        shareIntent,
        statusLocations: statusLocations ?? null,
        myStatus: crewStatuses.find((s) => s.user_id === user?.id) ?? null,
        crewNameById: (id) => crews.find((c) => c.id === id)?.name ?? null,
        activeCrewName: activeCrew?.name ?? null,
        formatClock,
        statusLoading,
        statusFailed,
        discordSharing,
      }),
    [user, shareIntent, statusLocations, crewStatuses, crews, activeCrew, statusLoading, statusFailed, discordSharing],
  );

  if (!user) return null;

  const stop = async () => {
    setBusy(true);
    try {
      await stopAllSharing();
      // The server also switched off Share my picks in Discord, so the row in Sign-in methods must refetch.
      notifyDiscordSharingChanged();
      setStatusLocations([]);
      setDiscordSharing(false);
      setStatusFailed(false);
      haptics.success();
      useUIStore.getState().showToast(PRIVACY_COPY.done);
    } catch {
      haptics.warning();
      useUIStore.getState().showToast(PRIVACY_COPY.error, { kind: 'error' });
      load();
    } finally {
      setBusy(false);
    }
  };

  const confirmStop = () => {
    haptics.warning();
    Alert.alert(PRIVACY_COPY.confirmTitle, PRIVACY_COPY.confirmBody, [
      { text: PRIVACY_COPY.cancel, style: 'cancel' },
      { text: PRIVACY_COPY.confirmButton, style: 'destructive', onPress: () => void stop() },
    ], { cancelable: true });
  };

  const unblock = async (userId: string) => {
    setUnblockingId(userId);
    try {
      await useModerationStore.getState().unblock(userId);
      haptics.success();
      useUIStore.getState().showToast(MODERATION_COPY.unblockDone);
    } catch (err) {
      haptics.warning();
      useUIStore.getState().showToast(mapErrorToUserMessage(err, MODERATION_COPY.unblockFailed), { kind: 'error' });
    } finally {
      setUnblockingId(null);
    }
  };

  const stopDisabled = !summary.canStop || busy || offlineMode;

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Ionicons name="shield-checkmark-outline" size={t.iconSize.md} color={t.colors.text.secondary} />
        <Text style={styles.title} accessibilityRole="header">
          {PRIVACY_COPY.title}
        </Text>
      </View>
      {summary.rows.map((row) => (
        <View key={row.key} style={styles.item} accessible accessibilityLabel={`${row.label}: ${row.value}`}>
          <View style={styles.dotSlot}>{row.active ? <View style={styles.dot} /> : null}</View>
          <View style={styles.itemBody}>
            <Text style={styles.label}>{row.label}</Text>
            <Text style={styles.value}>{row.value}</Text>
          </View>
        </View>
      ))}
      <Text style={styles.guarantee}>{PRIVACY_COPY.noFriendGraph}</Text>
      <Text style={styles.guarantee}>{PRIVACY_COPY.freeOffline}</Text>
      {statusFailed ? (
        <View style={styles.checkFailed}>
          <LiveText style={styles.checkFailedText}>{PRIVACY_COPY.checkFailed}</LiveText>
          <Button label={PRIVACY_COPY.checkRetry} variant="secondary" size="sm" onPress={retry} />
        </View>
      ) : null}
      <Button
        variant="dangerOutline"
        label={PRIVACY_COPY.stopButton}
        style={styles.stop}
        onPress={confirmStop}
        disabled={stopDisabled}
        loading={busy}
        accessibilityHint={
          !summary.canStop && summary.statusKnown
            ? PRIVACY_COPY.stopHintNone
            : offlineMode
              ? ACCOUNT_COPY.offlineHint
              : undefined
        }
      />
      {!summary.canStop && summary.statusKnown ? <Text style={styles.guarantee}>{PRIVACY_COPY.stopHintNone}</Text> : null}
      <Text style={styles.blockedTitle} accessibilityRole="header">{MODERATION_COPY.blockedListTitle}</Text>
      {blockedUsers.length === 0 && !blockedLoaded ? (
        blockedFailed ? (
          <>
            <LiveText style={styles.guarantee}>{MODERATION_COPY.blockedListLoadFailed}</LiveText>
            <Button label={ACCOUNT_COPY.tryAgain} variant="secondary" onPress={() => { setBlockedFailed(false); loadBlocked(); }} />
          </>
        ) : (
          <Text style={styles.guarantee}>{MODERATION_COPY.blockedListChecking}</Text>
        )
      ) : blockedUsers.length === 0 ? (
        <Text style={styles.guarantee}>{MODERATION_COPY.blockedListEmpty}</Text>
      ) : null}
      {blockedUsers.map((b) => {
        const disabled = offlineMode || unblockingId === b.userId;
        return (
          <View key={b.userId} style={styles.blockedRow}>
            <Text style={styles.blockedName}>{b.name || b.username}</Text>
            <Button
              label={MODERATION_COPY.unblockAction}
              variant="secondary"
              size="sm"
              onPress={() => void unblock(b.userId)}
              disabled={disabled}
              loading={unblockingId === b.userId}
              accessibilityLabel={`${MODERATION_COPY.unblockAction} ${b.name || b.username}`}
              accessibilityHint={offlineMode ? ACCOUNT_COPY.offlineHint : undefined}
            />
          </View>
        );
      })}
      <AppPressable
        style={styles.policy}
        onPress={() => router.push('/privacy')}
        activeOpacity={0.7}
        accessibilityRole="link"
        accessibilityLabel={PRIVACY_COPY.policyLink}
      >
        <Ionicons name="document-text-outline" size={t.iconSize.action} color={t.colors.text.secondary} />
        <Text style={styles.policyText}>{PRIVACY_COPY.policyLink}</Text>
      </AppPressable>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  card: {
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    overflow: 'hidden',
    paddingBottom: t.spacing[2],
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
  },
  title: { ...typeStyle('body', 700), color: t.colors.text.primary, flex: 1 },
  item: {
    flexDirection: 'row',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[2],
  },
  dotSlot: { width: 20, alignItems: 'center', paddingTop: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: t.colors.accent.aqua },
  itemBody: { flex: 1, gap: 2 },
  label: { ...typeStyle('body'), color: t.colors.text.primary },
  value: { ...typeStyle('caption'), color: t.colors.text.secondary },
  checkFailed: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[2],
  },
  checkFailedText: { ...typeStyle('caption'), color: t.colors.text.danger, flex: 1 },
  guarantee: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[1],
  },
  stop: {
    marginHorizontal: t.spacing[4],
    marginTop: t.spacing[2],
  },
  blockedTitle: { ...typeStyle('body'), color: t.colors.text.primary, paddingHorizontal: t.spacing[4], paddingTop: t.spacing[3] },
  blockedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[4],
  },
  blockedName: { ...typeStyle('caption'), color: t.colors.text.secondary, flex: 1 },
  policy: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    minHeight: 44,
    paddingHorizontal: t.spacing[4],
  },
  policyText: { ...typeStyle('body'), color: t.colors.text.secondary },
}));
