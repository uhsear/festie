import { useEffect, useRef, useState, type ReactNode } from 'react';
import { View, Text, AppState, Linking, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Ionicons } from '@expo/vector-icons';
import { useAuthStore, useNotificationPrefsStore, useUIStore } from '@festie/shared/stores';
import { notificationSaveErrorMessage } from '@festie/shared/stores/notificationSaveError';
import { useNotificationTopics } from '@festie/shared/hooks';
import { NOTIFICATION_TOPIC_COPY } from '@festie/shared/constants';
import {
  DEFAULT_QUIET_WINDOW,
  MUST_SEE_REMINDER_OPTIONS,
  QUIET_HOURS_PRESETS,
  QUIET_TIME_OPTIONS,
  quietPresetLabel,
  TOPIC_GLOBAL_KEY,
  formatTime,
  isValidQuietWindow,
  mustSeeOptionLabel,
  quietHoursHint,
  timeZoneCity,
  visibleNotificationRows,
  type NotificationBoolKey,
  type NotificationTypeRow,
  type ReminderLead,
} from '@festie/shared/utils';
import { RowIcon } from './AccountNotificationsSection';
import { Skeleton } from './Skeleton';
import { ModalSelect } from './admin/AdminFields';
import AppPressable from './AppPressable';
import ToggleRow from './ToggleRow';
import Button from './Button';
import { formatQuietHours } from '../lib/accountFormat';
import { mutedPrefKeys } from '../lib/notificationChannels';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { useAnnounceIos } from '../hooks/useAnnounce';
import { useHaptics } from '../hooks/useHaptics';
import { useStatusCardPref, setStatusCardEnabled } from '../hooks/useStatusCardPref';
import SectionLabel from './SectionLabel';

/**
 * Per-category notification preferences plus quiet hours, wired to
 * GET/PUT /notifications/prefs via the shared notificationPrefs store. Set
 * reminders are scheduled on the device, so they sit in their own group and
 * never depend on push. The other types gate what reaches the inbox and the
 * user's other devices too, so they stay usable while push is off here.
 */
const ROW_ICONS: Record<NotificationBoolKey, keyof typeof Ionicons.glyphMap> = {
  setReminders: 'alarm-outline',
  scheduleChanges: 'calendar-outline',
  crewUpdates: 'people-outline',
  crewMeetingPoints: 'location-outline',
  crewPolls: 'stats-chart-outline',
  crewMoney: 'wallet-outline',
  crewRides: 'car-outline',
  crewNudges: 'hand-left-outline',
  lineupDrops: 'megaphone-outline',
  crewReformed: 'refresh-outline',
  wrapReady: 'sparkles-outline',
};

// A saved window that is not on a 15-minute step stays selectable.
const timeOptions = (current: string) =>
  QUIET_TIME_OPTIONS.some((o) => o.value === current)
    ? [...QUIET_TIME_OPTIONS]
    : [{ value: current, label: formatTime(current) }, ...QUIET_TIME_OPTIONS];

const TOPIC_ROWS = [
  { key: 'crew', title: NOTIFICATION_TOPIC_COPY.topicLabels.crew, icon: 'people-outline' },
  { key: 'schedule', title: NOTIFICATION_TOPIC_COPY.topicLabels.schedule, icon: 'calendar-outline' },
] as const;

const STATUS_CARD =
  Platform.OS === 'ios'
    ? { label: 'Lock screen card', hint: 'Your current or next set on the lock screen.' }
    : { label: 'Pinned set card', hint: 'Your current or next set in a pinned notification.' };

/** Saved on this device only, so it works offline and before the server's settings load. */
function StatusCardRow() {
  const t = useTokens();
  const styles = useStyles();
  const haptics = useHaptics();
  const on = useStatusCardPref() !== false;
  return (
    <ToggleRow
      label={STATUS_CARD.label}
      hint={STATUS_CARD.hint}
      value={on}
      onValueChange={(v) => {
        haptics.select();
        setStatusCardEnabled(v);
      }}
    >
      <RowIcon name={on ? 'albums' : 'albums-outline'} color={on ? t.colors.accent.aqua : t.colors.text.secondary} />
      <View style={styles.rowBody}>
        <Text style={styles.rowTitle}>{STATUS_CARD.label}</Text>
        <Text style={styles.rowHint}>{STATUS_CARD.hint}</Text>
      </View>
    </ToggleRow>
  );
}

function SkeletonRows({ count, accessibilityLabel }: { count: number; accessibilityLabel: string }) {
  const t = useTokens();
  const styles = useStyles();
  return (
    <View
      style={styles.skeleton}
      accessible
      accessibilityRole="progressbar"
      accessibilityState={{ busy: true }}
      accessibilityLabel={accessibilityLabel}
    >
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={styles.skelRow}>
          <Skeleton width={140} height={14} radius={t.radii.xs} />
          <Skeleton width={40} height={22} radius={t.radii.pill} />
        </View>
      ))}
    </View>
  );
}

/** Both groups in every load state, so the headings do not jump and the status card switch stays in place. */
function SettingGroups({ reminders, children }: { reminders?: ReactNode; children: ReactNode }) {
  const styles = useStyles();
  return (
    <>
      <SectionLabel>Reminders</SectionLabel>
      <View style={styles.card}>
        {reminders}
        <StatusCardRow />
      </View>
      <SectionLabel>From your crew and Festie</SectionLabel>
      <View style={styles.card}>{children}</View>
    </>
  );
}

/**
 * Per-festival mute for the current festival (GET/PUT /notifications/topics/:festivalId).
 * Renders nothing unless the user joined the current festival and it is not archived.
 */
function FestivalTopicsRows({ onRetry }: { onRetry: () => void }) {
  const styles = useStyles();
  const t = useTokens();
  const haptics = useHaptics();
  const prefs = useNotificationPrefsStore((s) => s.prefs);
  const offlineMode = useUIStore((s) => s.offlineMode);
  const { festival, subs, error, setTopic } = useNotificationTopics();
  useAnnounceIos(festival && subs === null && error ? "Couldn't load festival settings." : null);

  if (!festival) return null;

  const onTopic = (topic: 'crew' | 'schedule', value: boolean) => {
    haptics.select();
    setTopic(topic, value).catch(() => {
      useUIStore.getState().showToast(notificationSaveErrorMessage(), { kind: 'error' });
    });
  };

  return (
    <>
      <SectionLabel>Only for {festival.name}</SectionLabel>
      <View style={styles.card}>
        <Text style={styles.cardCaption}>Turn off here to mute this festival only.</Text>
        {subs === null ? (
          error ? (
            <>
              <View style={styles.errorRow} accessibilityLiveRegion="polite">
                <Ionicons name="alert-circle-outline" size={t.iconSize.compact} color={t.colors.text.danger} style={styles.errorIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
                <Text style={styles.errorText}>Couldn't load festival settings.</Text>
              </View>
              <Button label="Try again" variant="ghost" onPress={onRetry} />
            </>
          ) : (
            <SkeletonRows count={2} accessibilityLabel="Loading festival settings" />
          )
        ) : (
          TOPIC_ROWS.map((r) => {
            const globalOff = !prefs[TOPIC_GLOBAL_KEY[r.key]];
            return (
              <ToggleRow
                key={r.key}
                label={`${r.title} for ${festival.name}`}
                hint={globalOff ? NOTIFICATION_TOPIC_COPY.topicOffEverywhere : undefined}
                value={!globalOff && subs[r.key]}
                disabled={globalOff || offlineMode}
                onValueChange={(v) => onTopic(r.key, v)}
              >
                <RowIcon name={r.icon} color={!globalOff && subs[r.key] ? t.colors.accent.aqua : t.colors.text.secondary} centred={!globalOff} />
                <View style={styles.rowBody}>
                  <Text style={styles.rowTitle}>{r.title}</Text>
                  {globalOff ? <Text style={styles.rowHint}>{NOTIFICATION_TOPIC_COPY.topicOffEverywhere}</Text> : null}
                </View>
              </ToggleRow>
            );
          })
        )}
      </View>
    </>
  );
}

export default function AccountNotificationPrefsSection({ pushOn = true }: { pushOn?: boolean }) {
  const t = useTokens();
  const styles = useStyles();
  const haptics = useHaptics();
  const user = useAuthStore((s) => s.user);
  const prefs = useNotificationPrefsStore((s) => s.prefs);
  const loaded = useNotificationPrefsStore((s) => s.loaded);
  const storeError = useNotificationPrefsStore((s) => s.error);
  const loadPrefs = useNotificationPrefsStore((s) => s.loadPrefs);
  const offlineMode = useUIStore((s) => s.offlineMode);
  const updatePrefs = useNotificationPrefsStore((s) => s.updatePrefs);
  const [topicsAttempt, setTopicsAttempt] = useState(0);
  const [muted, setMuted] = useState<Set<NotificationBoolKey>>(new Set());
  const [startText, setStartText] = useState(prefs.dndStart ?? DEFAULT_QUIET_WINDOW.start);
  const [endText, setEndText] = useState(prefs.dndEnd ?? DEFAULT_QUIET_WINDOW.end);

  useEffect(() => {
    // Auth gate: /notifications/prefs 401s for guests (section can be mounted
    // eagerly by NativeTabs even when the user never opens Account).
    if (!user) return;
    loadPrefs().catch(() => {});
  }, [user, loadPrefs]);

  // Android only: a channel the user muted in system settings silences its rows.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const read = () =>
      Notifications.getNotificationChannelsAsync()
        .then((channels) => setMuted(mutedPrefKeys(channels, AndroidImportance.NONE)))
        // Best-effort: without a reading no row is flagged.
        .catch(() => {});
    void read();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void read();
    });
    return () => sub.remove();
  }, []);

  // Remember the last real DND window so toggling quiet hours OFF (which nulls
  // the bounds) then back ON restores the user's own window.
  const lastWindow = useRef<{ start: string; end: string }>(DEFAULT_QUIET_WINDOW);
  useEffect(() => {
    if (prefs.dndStart && prefs.dndEnd) {
      lastWindow.current = { start: prefs.dndStart, end: prefs.dndEnd };
      // eslint-disable-next-line react-hooks/set-state-in-effect -- mirror the saved window into the editable text fields.
      setStartText(prefs.dndStart);
      setEndText(prefs.dndEnd);
    }
  }, [prefs.dndStart, prefs.dndEnd]);

  useAnnounceIos(!loaded ? storeError : null);
  useAnnounceIos(prefs.dndStart && startText !== '' && startText === endText ? NOTIFICATION_TOPIC_COPY.quietSameTime : null);

  if (!user) return null;

  const quietOn = !!prefs.dndStart;
  const quietCaption = formatQuietHours(prefs.dndStart, prefs.dndEnd);
  const quietHint = quietHoursHint(quietOn ? quietCaption : null, quietOn && prefs.dndTimeZone ? timeZoneCity(prefs.dndTimeZone) : null);
  const set = (patch: Parameters<typeof updatePrefs>[0]) => {
    haptics.select();
    updatePrefs(patch).catch(() => {
      useUIStore.getState().showToast(notificationSaveErrorMessage(), { kind: 'error' });
    });
  };

  // Save only a valid window; an invalid draft stays in the text fields.
  const editWindow = (start: string, end: string) => {
    setStartText(start);
    setEndText(end);
    if (isValidQuietWindow(start, end)) set({ dndStart: start, dndEnd: end });
  };

  // Until the first load resolves, the switches would show defaults (all on)
  // which is a quiet lie — render a skeleton instead so toggles reflect truth.
  // A failure leaves loaded false too, so the skeleton waits on the error, not on isLoading's first flip.
  const showSkeleton = !loaded && !storeError;
  // The server's values never arrived, so default switches would show settings the user never chose.
  const loadFailed = !loaded && !!storeError;

  const renderRow = (r: NotificationTypeRow) => {
    const value = prefs[r.key];
    const isMuted = muted.has(r.key);
    return (
      <ToggleRow
        key={r.key}
        label={r.label}
        hint={[r.hint, isMuted && 'Muted in Android settings.'].filter(Boolean).join(' ') || undefined}
        value={value}
        disabled={offlineMode}
        onValueChange={(v) => set({ [r.key]: v })}
      >
        <RowIcon
          name={ROW_ICONS[r.key]}
          color={value && (r.onDevice || pushOn) ? t.colors.accent.aqua : t.colors.text.secondary}
          centred={!r.hint && !isMuted}
        />
        <View style={styles.rowBody}>
          <Text style={styles.rowTitle}>{r.label}</Text>
          {r.hint ? <Text style={styles.rowHint}>{r.hint}</Text> : null}
          {isMuted ? <Text style={styles.mutedHint}>Muted in Android settings</Text> : null}
        </View>
      </ToggleRow>
    );
  };

  if (showSkeleton) {
    return (
      <SettingGroups reminders={<SkeletonRows count={2} accessibilityLabel="Loading reminder settings" />}>
        <SkeletonRows count={4} accessibilityLabel="Loading notification settings" />
      </SettingGroups>
    );
  }

  if (loadFailed) {
    return (
      <SettingGroups>
        <View style={styles.errorRow} accessibilityLiveRegion="polite">
          <Ionicons name="alert-circle-outline" size={t.iconSize.compact} color={t.colors.text.danger} style={styles.errorIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
          <Text style={styles.errorText}>{storeError}</Text>
        </View>
        <Button label="Try again" variant="ghost" onPress={() => loadPrefs().catch(() => {})} />
      </SettingGroups>
    );
  }

  const rows = visibleNotificationRows();

  return (
    <>
      {offlineMode ? <Text style={styles.groupCaption}>{NOTIFICATION_TOPIC_COPY.updateFailedOffline}</Text> : null}
      <SettingGroups
        reminders={
          <>
            {rows.filter((r) => r.onDevice).map(renderRow)}
            {/* The Set reminders switch also stops these, so the row is off with it. */}
            <ModalSelect
              variant="row"
              label={NOTIFICATION_TOPIC_COPY.mustSeeTitle}
              value={String(prefs.mustSeeReminderMinutes ?? 'off')}
              options={MUST_SEE_REMINDER_OPTIONS.map((v) => ({ label: mustSeeOptionLabel(v), value: String(v ?? 'off') }))}
              onSelect={(v) =>
                set({ mustSeeReminderMinutes: v === 'off' ? null : (Number(v) as ReminderLead) })
              }
              editable={!offlineMode && prefs.setReminders}
            />
          </>
        }
      >
        {pushOn ? null : <Text style={styles.cardCaption}>Push is off on this phone. These still show in your inbox (the bell).</Text>}
        {rows.filter((r) => !r.onDevice).map(renderRow)}

        <ToggleRow
          label="Quiet hours"
          hint={quietHint}
          value={quietOn}
          disabled={offlineMode}
          onValueChange={(v) =>
            set(
              v
                ? { dndStart: lastWindow.current.start, dndEnd: lastWindow.current.end }
                : { dndStart: null, dndEnd: null },
            )
          }
        >
          <RowIcon name="moon-outline" color={quietOn && pushOn ? t.colors.accent.aqua : t.colors.text.secondary} />
          <View style={styles.rowBody}>
            <Text style={styles.rowTitle}>Quiet hours</Text>
            <Text style={styles.rowHint}>{quietHint}</Text>
          </View>
        </ToggleRow>

        {quietOn ? (
          <View style={styles.quietEditor}>
            <View style={styles.chips}>
              {QUIET_HOURS_PRESETS.map((p) => {
                const selected = prefs.dndStart === p.start && prefs.dndEnd === p.end;
                const label = quietPresetLabel(p);
                return (
                  <AppPressable
                    key={p.id}
                    onPress={() => editWindow(p.start, p.end)}
                    disabled={offlineMode}
                    style={[styles.chip, selected && styles.chipSelected]}
                    accessibilityRole="button"
                    accessibilityState={{ selected, disabled: offlineMode }}
                    accessibilityLabel={label}
                  >
                    {selected ? <Ionicons name="checkmark" size={t.iconSize.compact} color={t.colors.accent.aqua} /> : null}
                    <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
                  </AppPressable>
                );
              })}
            </View>
            <View style={styles.timeFields}>
              <View style={styles.timeField}>
                <ModalSelect
                  label="From"
                  value={startText}
                  options={timeOptions(startText)}
                  editable={!offlineMode}
                  onSelect={(v) => editWindow(v, endText)}
                />
              </View>
              <View style={styles.timeField}>
                <ModalSelect
                  label="To"
                  value={endText}
                  options={timeOptions(endText)}
                  editable={!offlineMode}
                  onSelect={(v) => editWindow(startText, v)}
                />
              </View>
            </View>
            {startText !== '' && startText === endText ? (
              <Text style={styles.errorText} accessibilityLiveRegion="polite">
                {NOTIFICATION_TOPIC_COPY.quietSameTime}
              </Text>
            ) : null}
          </View>
        ) : null}

        {Platform.OS === 'android' ? (
          <AppPressable
            onPress={() => void Linking.openSettings()}
            style={styles.row}
            accessibilityRole="button"
            accessibilityLabel="Manage in Android settings"
          >
            <RowIcon name="settings-outline" color={t.colors.text.secondary} centred />
            <Text style={styles.rowTitle}>Manage in Android settings</Text>
            <Ionicons name="chevron-forward" size={t.iconSize.sm} color={t.colors.text.secondary} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
          </AppPressable>
        ) : null}
      </SettingGroups>
      <FestivalTopicsRows key={topicsAttempt} onRetry={() => setTopicsAttempt((n) => n + 1)} />
    </>
  );
}

const useStyles = makeStyles((t) => ({
  card: {
    backgroundColor: t.colors.bg.card,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    overflow: 'hidden',
    paddingBottom: t.spacing[2],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    minHeight: 52,
  },
  rowBody: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
    flex: 1,
  },
  rowHint: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  mutedHint: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
  },
  groupCaption: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    marginBottom: t.spacing[2],
  },
  cardCaption: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[3],
  },
  quietEditor: {
    paddingHorizontal: t.spacing[4],
    paddingBottom: t.spacing[3],
    gap: t.spacing[3],
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
  chip: {
    borderWidth: 1,
    // border.input (3:1) so an unselected chip reads as a control; border.default is near invisible.
    borderColor: t.colors.border.input,
    borderRadius: t.radii.pill,
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[2],
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing[1],
  },
  chipSelected: {
    borderColor: t.colors.accent.aqua,
    backgroundColor: t.colors.aquaAlpha[10],
  },
  chipText: {
    ...typeStyle('label'),
    color: t.colors.text.secondary,
  },
  chipTextSelected: {
    color: t.colors.accent.aqua,
  },
  timeFields: {
    flexDirection: 'row',
    gap: t.spacing[3],
  },
  timeField: {
    flex: 1,
  },
  skeleton: {
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[2],
    gap: t.spacing[3],
  },
  skelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: t.spacing[2],
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[2],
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
