import { View, Text, Linking, Platform } from 'react-native';
import AppSwitch from './AppSwitch';
import { Ionicons } from '@expo/vector-icons';
import { useUIStore } from '@festie/shared/stores';
import { NOTIFICATION_TOPIC_COPY } from '@festie/shared/constants';
import { useAnnounceIos } from '../hooks/useAnnounce';
import { useMobilePush } from '../hooks/useMobilePush';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import { useStatusCardPref, setStatusCardEnabled } from '../hooks/useStatusCardPref';
import AppPressable from './AppPressable';
import Button from './Button';

/**
 * Push-notification toggle for the Account screen. Flips FCM registration on/off
 * via useMobilePush (POST/DELETE /notifications/token). Requires a real build —
 * in Expo Go getDevicePushTokenAsync fails, surfaced as an error toast.
 */
export default function AccountNotificationsSection({ push }: { push: ReturnType<typeof useMobilePush> }) {
  const t = useTokens();
  const styles = useStyles();
  const haptics = useHaptics();
  const { registered, busy, error, register, unregister, permission, canAskAgain } = push;
  const offlineMode = useUIStore((s) => s.offlineMode);
  useAnnounceIos(error);
  const statusCardOn = useStatusCardPref() !== false;
  const blocked = permission === 'denied' && !canAskAgain && !registered;
  // The first refusal resets the switch silently; say so and that it can be asked again.
  const declined = permission === 'denied' && canAskAgain && !registered;

  const onToggle = async (next: boolean) => {
    haptics.select();
    try {
      if (next) await register();
      else await unregister();
    } catch {
      // useMobilePush has already set `error`, which shows inline, so no toast repeats it.
      haptics.warning();
    }
  };

  const hint = blocked
    ? "Notifications are off in your phone's Settings."
    : offlineMode
    ? registered
      ? 'Active on this device. Connect to change this.'
      : 'Connect to change this.'
    : busy
    ? registered
      ? 'Turning off…'
      : 'Turning on…'
    : registered
      ? 'Active on this device'
      : declined
        ? 'Permission was declined. Turn this on to be asked again.'
        : NOTIFICATION_TOPIC_COPY.pushPitch;

  const switchDisabled = busy || offlineMode;

  return (
    <View style={styles.card}>
      <AppPressable
        style={styles.row}
        disabled={blocked || switchDisabled}
        onPress={() => void onToggle(!registered)}
        accessible={!blocked}
        accessibilityRole="switch"
        accessibilityLabel="Push notifications"
        accessibilityHint={hint}
        accessibilityState={{ disabled: switchDisabled, checked: registered }}
      >
        <View style={styles.rowIcon}>
          <Ionicons
            name={registered ? 'notifications' : 'notifications-outline'}
            size={t.iconSize.md}
            color={registered ? t.colors.accent.aqua : t.colors.text.secondary}
          />
        </View>
        <View style={styles.rowBody}>
          <Text style={styles.rowTitle}>Push notifications</Text>
          <View style={styles.hintRow}>
            {registered && !busy ? <View style={styles.dot} /> : null}
            <Text style={styles.rowHint}>
              {hint}
            </Text>
          </View>
        </View>
        {blocked ? (
          <Button label="Open Settings" size="sm" variant="secondary" onPress={() => void Linking.openSettings()} />
        ) : (
        <AppSwitch
          value={registered}
          onValueChange={(v) => void onToggle(v)}
          disabled={switchDisabled}
          accessibilityLabel="Push notifications"
          accessibilityHint={hint}
          accessibilityState={{ disabled: switchDisabled, checked: registered }}
        />
        )}
      </AppPressable>

      <View style={styles.row}>
        <View style={styles.rowIcon}>
          <Ionicons
            name={statusCardOn ? 'albums' : 'albums-outline'}
            size={t.iconSize.md}
            color={statusCardOn ? t.colors.accent.aqua : t.colors.text.secondary}
          />
        </View>
        <View style={styles.rowBody}>
          <Text style={styles.rowTitle}>Festival status card</Text>
          <Text style={styles.rowHint}>
            {Platform.OS === 'ios'
              ? 'Shows your current or next set on the lock screen. This device only.'
              : 'Keeps your current or next set in a pinned notification. This device only.'}
          </Text>
        </View>
        <AppSwitch
          value={statusCardOn}
          onValueChange={(v) => {
            haptics.select();
            setStatusCardEnabled(v);
          }}
          accessibilityLabel="Festival status card"
          accessibilityState={{ checked: statusCardOn }}
        />
      </View>

      {error ? (
        <View style={styles.errorRow} accessibilityLiveRegion="polite">
          <Ionicons name="alert-circle-outline" size={t.iconSize.compact} color={t.colors.text.danger} style={styles.errorIcon} />
          <Text style={styles.errorText}>{error}</Text>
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
    paddingBottom: 0,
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
  hintRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.accent.green,
    marginRight: t.spacing[2],
  },
  rowHint: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    flexShrink: 1,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: t.spacing[4],
    paddingBottom: t.spacing[3],
  },
  errorIcon: {
    marginRight: t.spacing[1],
  },
  errorText: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
    flexShrink: 1,
  },
}));
