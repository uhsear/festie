import { useEffect, useState } from 'react';
import { View, Text, ActivityIndicator, Alert } from 'react-native';
import AppPressable from './AppPressable';
import LiveText from './LiveText';
import { Ionicons } from '@expo/vector-icons';
import { ACCOUNT_COPY } from '@festie/shared/constants';
import { useSignedInDevices, deviceTitle, deviceSubtitle, type SignedInDevice } from '@festie/shared/hooks';
import { mapErrorToUserMessage } from '@festie/shared/services';
import { useUIStore } from '@festie/shared/stores';
import Button from './Button';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';

/** Other devices shown before "Show all". */
const OTHER_ROWS = 3;

/**
 * Signed-in devices for the Account screen. The list loads only when the card
 * opens (GET /auth/sessions); each other device can be signed out, or all of
 * them at once (DELETE /auth/sessions). Both ask first.
 */
export default function AccountDevicesSection({ refreshSignal = 0 }: { refreshSignal?: number }) {
  const t = useTokens();
  const offlineMode = useUIStore((s) => s.offlineMode);
  const styles = useStyles();
  const haptics = useHaptics();
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  // The device being signed out; its button stays disabled so a double tap sends one DELETE.
  const [signingOutId, setSigningOutId] = useState<string | null>(null);
  const { devices, loading, error, reload, signOut, signOutOthers } = useSignedInDevices(open);

  // Pull-to-refresh on the Account tab bumps refreshSignal; a closed card has nothing on screen to refresh.
  useEffect(() => {
    if (open && refreshSignal > 0) void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new signal reloads; opening already loads
  }, [refreshSignal]);

  const run = async (action: () => Promise<void>, message: string, id: string | null = null) => {
    if (signingOutId) return;
    setActionError(null);
    setSigningOutId(id ?? 'others');
    try {
      await action();
      haptics.success();
      useUIStore.getState().showToast(message, { kind: 'success' });
    } catch (err) {
      haptics.warning();
      setActionError(mapErrorToUserMessage(err, ACCOUNT_COPY.signOutFailed));
    } finally {
      setSigningOutId(null);
    }
  };

  const confirmSignOut = (d: SignedInDevice) => {
    Alert.alert(`${ACCOUNT_COPY.signOutDevice} ${deviceTitle(d)}?`, deviceSubtitle(d), [
      { text: 'Cancel', style: 'cancel' },
      { text: ACCOUNT_COPY.signOutDevice, style: 'destructive', onPress: () => void run(() => signOut(d.id), ACCOUNT_COPY.signedOutDevice(deviceTitle(d)), d.id) },
    ], { cancelable: true });
  };

  const confirmSignOutOthers = () => {
    Alert.alert(ACCOUNT_COPY.signOutOthersTitle, ACCOUNT_COPY.signOutOthersBody, [
      { text: 'Cancel', style: 'cancel' },
      { text: ACCOUNT_COPY.signOutOthersConfirm, style: 'destructive', onPress: () => void run(signOutOthers, ACCOUNT_COPY.signedOutOthers) },
    ], { cancelable: true });
  };

  const renderRow = (d: SignedInDevice) => (
    <View key={d.id} style={styles.deviceRow}>
      <View style={styles.rowBody}>
        <Text style={styles.deviceTitle} numberOfLines={1}>
          {deviceTitle(d)}
        </Text>
        <Text style={styles.rowHint}>{deviceSubtitle(d)}</Text>
      </View>
      {!d.current ? (
        <Button
          label={ACCOUNT_COPY.signOutDevice}
          variant="dangerOutline"
          size="sm"
          disabled={offlineMode || signingOutId !== null}
          loading={signingOutId === d.id}
          onPress={() => confirmSignOut(d)}
          accessibilityLabel={`${ACCOUNT_COPY.signOutDevice} ${deviceTitle(d)}, ${deviceSubtitle(d)}`}
          accessibilityHint={offlineMode ? ACCOUNT_COPY.offlineHint : undefined}
        />
      ) : null}
    </View>
  );

  const others = devices.filter((d) => !d.current);

  return (
    <View style={styles.card}>
      <AppPressable
        style={styles.row}
        onPress={() => {
          setActionError(null);
          setOpen((o) => !o);
        }}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={ACCOUNT_COPY.devicesTitle}
        accessibilityHint={ACCOUNT_COPY.devicesHint}
        accessibilityState={{ expanded: open }}
      >
        <View style={styles.rowIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Ionicons name="phone-portrait-outline" size={t.iconSize.md} color={t.colors.text.secondary} />
        </View>
        <View style={styles.rowBody}>
          <Text style={styles.rowTitle}>{ACCOUNT_COPY.devicesTitle}</Text>
          <Text style={styles.rowHint}>{ACCOUNT_COPY.devicesHint}</Text>
        </View>
        <Ionicons
          name={open ? 'chevron-up' : 'chevron-forward'}
          size={t.iconSize.action}
          color={t.colors.text.placeholder}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        />
      </AppPressable>

      {open ? (
        <View style={styles.body}>
          {loading && devices.length === 0 ? (
            <ActivityIndicator color={t.colors.accent.aqua} accessibilityLabel="Loading devices" />
          ) : (
            <>
              {error ? (
                <View style={styles.errorRow}>
                  <LiveText style={styles.error}>{error}</LiveText>
                  <AppPressable
                    onPress={() => void reload()}
                    accessibilityRole="button"
                    accessibilityLabel={ACCOUNT_COPY.devicesRetryA11y}
                    style={styles.textButton}
                  >
                    <Text style={styles.link}>{ACCOUNT_COPY.tryAgain}</Text>
                  </AppPressable>
                </View>
              ) : null}
              {/* A failed reload keeps the devices already on screen; only a first load with no list shows the error alone. */}
              {devices.filter((d) => d.current).map(renderRow)}
              {others.length > 0 ? (
                <Button
                  label={ACCOUNT_COPY.signOutOthers}
                  variant="dangerOutline"
                  size="sm"
                  onPress={confirmSignOutOthers}
                  disabled={offlineMode || signingOutId !== null}
                  accessibilityHint={offlineMode ? ACCOUNT_COPY.offlineHint : undefined}
                />
              ) : null}
              {(showAll ? others : others.slice(0, OTHER_ROWS)).map(renderRow)}
              {others.length > OTHER_ROWS ? (
                <AppPressable
                  style={styles.textButton}
                  onPress={() => setShowAll((v) => !v)}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showAll }}
                >
                  <Text style={styles.link}>{showAll ? 'Show fewer' : `Show all (${others.length})`}</Text>
                </AppPressable>
              ) : null}
              {devices.length > 0 && others.length === 0 ? <Text style={styles.rowHint}>{ACCOUNT_COPY.onlyThisDevice}</Text> : null}
            </>
          )}
          {actionError ? <LiveText style={styles.error}>{actionError}</LiveText> : null}
        </View>
      ) : null}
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
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    minHeight: 56,
  },
  rowIcon: {
    width: 24,
    alignItems: 'center',
  },
  rowBody: {
    flex: 1,
    gap: t.spacing[1],
  },
  rowTitle: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  rowHint: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  body: {
    paddingHorizontal: t.spacing[4],
    paddingBottom: t.spacing[4],
    gap: t.spacing[3],
    borderTopWidth: 1,
    borderTopColor: t.colors.border.default,
    paddingTop: t.spacing[3],
  },
  deviceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    minHeight: 44,
  },
  deviceTitle: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing[3],
  },
  error: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
    flexShrink: 1,
  },
  link: {
    ...typeStyle('label'),
    color: t.colors.accent.aqua,
  },
  textButton: {
    minHeight: 44,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
}));
