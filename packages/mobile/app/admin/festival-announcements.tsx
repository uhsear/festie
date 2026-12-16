import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { announcementsApi, isApiClientError, mapErrorToUserMessage } from '@festie/shared/services';
import type { FestivalScope } from '@festie/shared/services';
import { useAuthStore } from '@festie/shared/stores';
import { ANNOUNCEMENT_COPY as COPY } from '@festie/shared/constants';
import {
  ANNOUNCEMENT_BODY_MAX,
  ANNOUNCEMENT_SCREENS,
  ANNOUNCEMENT_TITLE_MAX,
  announcementBlockReason,
  announcementCanTakeDown,
  announcementNeedsConfirm,
  announcementSendAt,
  announcementStatus,
} from '@festie/shared/utils';
import type { AdminAnnouncement, AnnouncementScreen, AnnouncementSeverity } from '@festie/shared/types/announcement';
import AppPressable from '../../components/AppPressable';
import EmptyState from '../../components/EmptyState';
import LoadErrorState from '../../components/LoadErrorState';
import LoadingState from '../../components/LoadingState';
import NoticeBanner from '../../components/admin/NoticeBanner';
import { ConfirmDialog, DateField, LabeledTextInput, ModalSelect, TimeField } from '../../components/admin';
import { makeStyles, typeStyle, useTokens } from '../../hooks/useTokens';

/**
 * Admin and organizer: send and cancel announcements for one festival. The mobile twin of the web
 * FestivalAnnouncements panel, on the same shared copy and rules. The server enforces access, so a
 * 403 shows a plain "No access" state.
 *
 *   ?id=<festivalId>  (required)  ?scope=admin|manage (default admin)
 *   ?name=<festival name>  ?pushAllowed=1  (organizer: the organization is verified)
 */

type Notice = { text: string; error?: boolean };
const HEADER_TITLE = 'Announcements';
const SEVERITIES: AnnouncementSeverity[] = ['info', 'urgent'];
const WHEN_OPTIONS = [
  { key: 'now', label: COPY.whenNow },
  { key: 'later', label: COPY.whenLater },
] as const;
const SCREEN_OPTIONS = ANNOUNCEMENT_SCREENS.map((s) => ({ value: s, label: COPY.screenLabels[s] }));

const param = (v: string | string[] | undefined) => (typeof v === 'string' && v.length > 0 ? v : null);

export default function FestivalAnnouncementsScreen() {
  const t = useTokens();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const isAdmin = useAuthStore((s) => s.isAdmin);
  const p = useLocalSearchParams<{ id?: string; scope?: string; name?: string; pushAllowed?: string }>();
  const festivalId = param(p.id);
  const scope: FestivalScope = p.scope === 'manage' ? 'manage' : 'admin';
  const organizer = scope === 'manage';
  const pushAllowed = p.pushAllowed === '1' || p.pushAllowed === 'true';
  const festivalName = param(p.name) ?? 'this festival';

  const [items, setItems] = useState<AdminAnnouncement[]>([]);
  // An organizer gets null while fewer than 20 people joined, so a small festival never shows a head count.
  const [recipients, setRecipients] = useState<number | null>(0);
  // Taken at each load, so the 24-hour take-down window is not read during render.
  const [loadedAt, setLoadedAt] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);
  const itemsRef = useRef<AdminAnnouncement[]>([]);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [severity, setSeverity] = useState<AnnouncementSeverity>('info');
  const [screen, setScreen] = useState<AnnouncementScreen>('home');
  const [when, setWhen] = useState<'now' | 'later'>('now');
  const [sendDate, setSendDate] = useState('');
  const [sendTime, setSendTime] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
  const [takeDown, setTakeDown] = useState<AdminAnnouncement | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const dismissNotice = useCallback(() => setNotice(null), []);

  const allowed = isAdmin || organizer;

  const reload = useCallback(async () => {
    if (!festivalId) return;
    try {
      setLoadError(null);
      const res = await announcementsApi.adminList(festivalId, scope);
      itemsRef.current = res.announcements ?? [];
      setItems(itemsRef.current);
      setLoadedAt(Date.now());
      setRecipients(res.recipients === undefined ? 0 : res.recipients);
    } catch (err: unknown) {
      setLoadError(err);
      if (itemsRef.current.length > 0) setNotice({ text: mapErrorToUserMessage(err, "Couldn't load announcements. Try again."), error: true });
    } finally {
      setLoaded(true);
    }
  }, [festivalId, scope]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load-once on mount and when the festival or scope changes.
    if (allowed && festivalId) void reload();
  }, [allowed, festivalId, reload]);

  const sendAtIso = when === 'later' ? announcementSendAt(sendDate, sendTime) : null;
  const blockReason = announcementBlockReason({ loadFailed: !!loadError, title, message, when, sendAtIso });
  const canSubmit = !busy && blockReason === null;

  const create = async () => {
    if (!festivalId) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await announcementsApi.create(
        festivalId,
        {
          severity: organizer ? 'info' : severity,
          title: title.trim(),
          body: message.trim(),
          screen,
          ...(sendAtIso ? { sendAt: sendAtIso } : {}),
        },
        scope,
      );
      setNotice({
        text: sendAtIso
          ? COPY.scheduled(new Date(sendAtIso).toLocaleString(undefined, { timeZoneName: 'short' }))
          : COPY.queued(res.recipients ?? null),
      });
      setTitle('');
      setMessage('');
      setSendDate('');
      setSendTime('');
      setConfirmSend(false);
      await reload();
    } catch (err: unknown) {
      setConfirmSend(false);
      setNotice({ text: mapErrorToUserMessage(err, "Couldn't create the announcement. Try again."), error: true });
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (a: AdminAnnouncement, wasSent: boolean) => {
    if (!festivalId) return;
    setBusy(true);
    setNotice(null);
    try {
      await announcementsApi.cancel(festivalId, a.id, scope);
      setNotice({ text: wasSent ? COPY.takenDownToast : COPY.cancelledToast });
      setTakeDown(null);
      await reload();
    } catch (err: unknown) {
      setTakeDown(null);
      setNotice({ text: mapErrorToUserMessage(err, "Couldn't cancel the announcement. Try again."), error: true });
    } finally {
      setBusy(false);
    }
  };

  const onSubmit = () => {
    if (!canSubmit) return;
    if (announcementNeedsConfirm(sendAtIso, Date.now())) setConfirmSend(true);
    else void create();
  };

  const shell = (body: React.ReactNode) => (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: HEADER_TITLE, headerShown: true }} />
      {body}
    </View>
  );

  if (!allowed) {
    return shell(<EmptyState icon="lock-closed-outline" title="Admins only" message="This area is restricted to festival administrators." />);
  }
  if (!festivalId) {
    return shell(<EmptyState icon="megaphone-outline" title="No festival selected" message="Open the festival, then choose Announcements." />);
  }
  if (!loaded) return shell(<LoadingState label="Loading announcements…" />);
  if (isApiClientError(loadError) && loadError.status === 403) {
    return shell(<EmptyState icon="lock-closed-outline" title={COPY.noAccess.title} message={COPY.noAccess.text} />);
  }

  const submitLabel = when === 'now' ? (organizer ? COPY.organizer.submitNow : COPY.submitNow(recipients ?? 0)) : COPY.submitLater;

  return shell(
    <ScrollView
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[styles.scroll, { paddingBottom: Math.max(t.spacing[8], insets.bottom + t.spacing[6]) }]}
    >
      <Text style={styles.body}>{organizer ? COPY.organizer.intro(festivalName) : COPY.intro(festivalName)}</Text>
      <Text style={styles.body}>{organizer ? COPY.organizer.audience(recipients) : COPY.audience(recipients ?? 0)}</Text>
      {organizer && !pushAllowed ? <Text style={styles.body}>{COPY.organizer.noPush}</Text> : null}
      {notice ? <NoticeBanner notice={notice} onDismiss={dismissNotice} /> : null}

      <View style={styles.card}>
        <LabeledTextInput
          label={COPY.fields.title}
          value={title}
          onChangeText={setTitle}
          maxLength={ANNOUNCEMENT_TITLE_MAX}
          hint={COPY.fields.counter(title.length, ANNOUNCEMENT_TITLE_MAX)}
        />
        <LabeledTextInput
          label={COPY.fields.message}
          value={message}
          onChangeText={setMessage}
          maxLength={ANNOUNCEMENT_BODY_MAX}
          multiline
          hint={COPY.fields.counter(message.length, ANNOUNCEMENT_BODY_MAX)}
        />
        {!organizer ? (
          <View style={styles.group}>
            <Text style={styles.label}>{COPY.fields.importance}</Text>
            <View style={styles.row} accessibilityRole="radiogroup">
              {SEVERITIES.map((s) => (
                <Chip key={s} label={COPY.severityLabels[s]} active={severity === s} onPress={() => setSeverity(s)} />
              ))}
            </View>
          </View>
        ) : null}
        <ModalSelect label={COPY.fields.opens} value={screen} options={SCREEN_OPTIONS} onSelect={(v) => setScreen(v as AnnouncementScreen)} />
        <View style={styles.group}>
          <Text style={styles.label}>{COPY.fields.when}</Text>
          <View style={styles.row} accessibilityRole="radiogroup">
            {WHEN_OPTIONS.map((o) => (
              <Chip key={o.key} label={o.label} active={when === o.key} onPress={() => setWhen(o.key)} />
            ))}
          </View>
        </View>
        {when === 'later' ? (
          <>
            <DateField label="Send date" value={sendDate} onChangeText={setSendDate} hint={COPY.fields.sendAtLabel(Intl.DateTimeFormat().resolvedOptions().timeZone)} />
            <TimeField label="Send time" value={sendTime} onChangeText={setSendTime} required />
          </>
        ) : null}
        <AppPressable
          onPress={onSubmit}
          disabled={!canSubmit}
          style={[styles.primaryBtn, !canSubmit ? styles.btnDisabled : null]}
          accessibilityRole="button"
          accessibilityLabel={submitLabel}
          accessibilityState={{ disabled: !canSubmit, busy }}
        >
          <Text style={styles.primaryBtnText}>{busy ? 'Working…' : submitLabel}</Text>
        </AppPressable>
        {blockReason ? <Text style={styles.hint}>{blockReason}</Text> : null}
      </View>

      {loadError && items.length === 0 ? (
        <LoadErrorState
          title="Couldn't load announcements"
          message={mapErrorToUserMessage(loadError, 'Check your connection, then try again.')}
          action={{ label: 'Try again', onPress: () => void reload() }}
        />
      ) : items.length === 0 ? (
        <Text style={styles.hint}>{COPY.listEmpty}</Text>
      ) : (
        items.map((a) => {
          const status = announcementStatus(a);
          const whenText = new Date(status === 'sent' && a.sentAt ? a.sentAt : a.sendAt).toLocaleString(undefined, { timeZoneName: 'short' });
          return (
            <View key={a.id} style={styles.card}>
              <Text style={styles.itemTitle}>
                {a.severity === 'urgent' ? <Text style={styles.urgent}>{COPY.urgentTag} · </Text> : null}
                {a.title}
              </Text>
              <Text style={styles.hint}>{a.body}</Text>
              <Text style={styles.hint}>
                {organizer && status === 'sent' ? COPY.organizer.sentLine(whenText) : COPY.statusLine(status, whenText, a.recipientCount)}
              </Text>
              {status === 'scheduled' ? (
                <AppPressable
                  onPress={() => void cancel(a, false)}
                  disabled={busy}
                  style={[styles.secondaryBtn, busy ? styles.btnDisabled : null]}
                  accessibilityRole="button"
                  accessibilityLabel={`${COPY.rowCancel}: ${a.title}`}
                  accessibilityState={{ disabled: busy }}
                >
                  <Text style={styles.secondaryBtnText}>{COPY.rowCancel}</Text>
                </AppPressable>
              ) : null}
              {announcementCanTakeDown(a, loadedAt) ? (
                <AppPressable
                  onPress={() => setTakeDown(a)}
                  disabled={busy}
                  style={[styles.secondaryBtn, busy ? styles.btnDisabled : null]}
                  accessibilityRole="button"
                  accessibilityLabel={`${COPY.rowTakeDown}: ${a.title}`}
                  accessibilityState={{ disabled: busy }}
                >
                  <Text style={styles.secondaryBtnText}>{COPY.rowTakeDown}</Text>
                </AppPressable>
              ) : null}
            </View>
          );
        })
      )}

      <ConfirmDialog
        visible={confirmSend}
        title={COPY.confirmSend.title}
        message={organizer ? COPY.organizer.confirmText(pushAllowed) : COPY.confirmSend.text(recipients ?? 0)}
        confirmLabel={COPY.confirmSend.confirm}
        busy={busy}
        onConfirm={() => void create()}
        onCancel={() => setConfirmSend(false)}
      />
      <ConfirmDialog
        visible={!!takeDown}
        title={COPY.confirmTakeDown.title}
        message={COPY.confirmTakeDown.text}
        confirmLabel={COPY.confirmTakeDown.confirm}
        destructive
        busy={busy}
        onConfirm={() => (takeDown ? void cancel(takeDown, true) : undefined)}
        onCancel={() => setTakeDown(null)}
      />
    </ScrollView>,
  );
}

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const styles = useStyles();
  return (
    <AppPressable
      onPress={onPress}
      style={[styles.chip, active ? styles.chipActive : null]}
      accessibilityRole="radio"
      accessibilityState={{ checked: active }}
      accessibilityLabel={label}
    >
      <Text style={[styles.chipText, active ? styles.chipTextActive : null]}>{label}</Text>
    </AppPressable>
  );
}

const useStyles = makeStyles((t) => ({
  screen: { flex: 1, backgroundColor: t.colors.bg.primary },
  scroll: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[3],
    gap: t.spacing[3],
  },
  body: { ...typeStyle('body'), color: t.colors.text.secondary },
  card: {
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    padding: t.spacing[4],
    gap: t.spacing[3],
  },
  group: { gap: t.spacing[2] },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing[2] },
  label: { ...typeStyle('caption', 600), color: t.colors.text.primary },
  hint: { ...typeStyle('caption'), color: t.colors.text.muted },
  itemTitle: { ...typeStyle('body', 600), color: t.colors.text.primary },
  urgent: { color: t.colors.text.danger },
  chip: {
    minHeight: 44,
    paddingHorizontal: t.spacing[4],
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipActive: { backgroundColor: t.colors.accent.aqua, borderColor: t.colors.accent.aqua },
  chipText: { ...typeStyle('caption', 600), color: t.colors.text.secondary },
  chipTextActive: { color: t.colors.text.onLightAccent },
  primaryBtn: {
    minHeight: 44,
    paddingHorizontal: t.spacing[4],
    borderRadius: t.radii.default,
    backgroundColor: t.colors.accent.aqua,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: { ...typeStyle('body', 600), color: t.colors.text.onLightAccent },
  secondaryBtn: {
    minHeight: 44,
    paddingHorizontal: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.accent.aqua,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: { ...typeStyle('caption', 600), color: t.colors.accent.aqua },
  btnDisabled: { opacity: 0.5 },
}));
