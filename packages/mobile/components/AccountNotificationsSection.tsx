import { View, Text, Linking, useWindowDimensions } from 'react-native';
import AppSwitch from './AppSwitch';
import { Ionicons } from '@expo/vector-icons';
import { useUIStore } from '@festie/shared/stores';
import { NOTIFICATION_TOPIC_COPY } from '@festie/shared/constants';
import { useAnnounceIos } from '../hooks/useAnnounce';
import { useMobilePush } from '../hooks/useMobilePush';
import { makeStyles, typeStyle, useLargeText, useTokens } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import AppPressable from './AppPressable';
import Button from './Button';

/**
 * The icon of a settings row, hidden from screen readers. It sits level with the title line at any text size.
 * A row with no hint passes `centred`, because its title is centred against the switch.
 * Large text drops it, so the words get the full width.
 */
export function RowIcon({
  name,
  color,
  centred,
}: {
  name: keyof typeof Ionicons.glyphMap;
  color: string;
  centred?: boolean;
}) {
  const t = useTokens();
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  const large = useLargeText();
  if (large) return null;
  return (
    <View
      style={[styles.rowIcon, centred ? styles.rowIconCentred : { height: (styles.rowTitle.lineHeight ?? 0) * fontScale }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Ionicons name={name} size={t.iconSize.md} color={color} />
    </View>
  );
}

/**
 * Push-notification toggle for the Notifications page, with the SOS row under it. Flips FCM registration on/off
 * via useMobilePush (POST/DELETE /notifications/token). Requires a real build —
 * in Expo Go getDevicePushTokenAsync fails, surfaced as an error toast.
 */
export default function AccountNotificationsSection({ push }: { push: ReturnType<typeof useMobilePush> }) {
  const t = useTokens();
  const styles = useStyles();
  const large = useLargeText();
  const haptics = useHaptics();
  const { registered, busy, error, register, unregister, permission, canAskAgain } = push;
  const offlineMode = useUIStore((s) => s.offlineMode);
  useAnnounceIos(error);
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
  // An SOS reaches a closed app only as a push.
  const sosStatus = registered ? 'Always on' : 'Only while Festie is open. Turn on push to get it any time.';

  return (
    <View style={styles.card}>
      <AppPressable
        style={[styles.row, large && styles.rowStacked]}
        disabled={blocked || switchDisabled}
        onPress={() => void onToggle(!registered)}
        accessible={!blocked}
        accessibilityRole="switch"
        accessibilityLabel="Push notifications"
        accessibilityHint={hint}
        accessibilityState={{ disabled: switchDisabled, checked: registered }}
      >
        <RowIcon
          name={registered ? 'notifications' : 'notifications-outline'}
          color={registered ? t.colors.accent.aqua : t.colors.text.secondary}
        />
        <View style={[styles.rowBody, large && styles.rowBodyStacked]}>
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

      <View style={[styles.row, large && styles.rowStacked]} accessible accessibilityLabel={`SOS from your crew: ${sosStatus}`}>
        <RowIcon name="alert-circle" color={t.colors.accent.coral} centred={registered} />
        <View style={[styles.rowBody, large && styles.rowBodyStacked]}>
          <Text style={styles.rowTitle}>SOS from your crew</Text>
          {registered ? null : <Text style={styles.rowHint}>{sosStatus}</Text>}
        </View>
        {registered ? <Text style={styles.alwaysOn}>{sosStatus}</Text> : null}
      </View>

      {error ? (
        <View style={styles.errorRow} accessibilityLiveRegion="polite">
          <Ionicons name="alert-circle-outline" size={t.iconSize.compact} color={t.colors.text.danger} style={styles.errorIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  card: {
    backgroundColor: t.colors.bg.card,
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
  rowStacked: {
    flexDirection: 'column',
    alignItems: 'flex-end',
  },
  rowBodyStacked: {
    flex: 0,
    alignSelf: 'stretch',
  },
  rowIcon: {
    width: 24,
    alignSelf: 'flex-start',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowIconCentred: {
    alignSelf: 'center',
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
  alwaysOn: {
    ...typeStyle('label'),
    color: t.colors.text.secondary,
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
