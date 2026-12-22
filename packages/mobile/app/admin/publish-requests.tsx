import { useCallback, useEffect, useState } from 'react';
import { View, Text, FlatList, RefreshControl } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  declinePublishRequest,
  discardHeldAlerts,
  fetchReviewQueue,
  mapErrorToUserMessage,
  publishFestival,
  releaseHeldAlerts,
  type HeldAlertGroup,
  type ReviewQueue,
  type ReviewRequest,
} from '@festie/shared/services';
import { useAuthStore } from '@festie/shared/stores';
import { auditActionLabel, describeHeldChange } from '@festie/shared/utils';
import SectionLabel from '../../components/SectionLabel';
import EmptyState from '../../components/EmptyState';
import LoadErrorState from '../../components/LoadErrorState';
import LoadingState from '../../components/LoadingState';
import Button from '../../components/Button';
import { ConfirmDialog, LabeledTextInput, useNoticeScroll } from '../../components/admin';
import { makeStyles, typeStyle, useTokens } from '../../hooks/useTokens';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

/**
 * Admin — Publish requests. The native mirror of the review queue in the web
 * admin (packages/web/src/components/admin/AdminReviewQueue.tsx): requests, held
 * attendee alerts and recent organizer edits.
 *
 *   GET  /admin/organizations/review-queue         → requests, held, recentEdits
 *   POST /admin/festivals/:id/publish              → approve
 *   POST /admin/festivals/:id/publish/decline      → { note }
 *
 *   POST /admin/organizations/held-alerts/:id/release → Send alert
 *   DELETE /admin/organizations/held-alerts/:id       → Discard
 *
 * Approve, Decline, Send alert and Discard each go through a confirm step. Decline needs a note: the
 * owners read it. Hidden when ORGANIZER_PLATFORM_ENABLED is off
 * (user.organizerPlatform === false).
 *
 * Route: /admin/publish-requests.
 */

const TITLE = 'Publish requests';
const HELD_LINES_SHOWN = 5;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const people = (n: number) => (n === 1 ? '1 person' : `${n} people`);

type Confirm =
  | { kind: 'approve'; request: ReviewRequest }
  | { kind: 'decline'; request: ReviewRequest }
  | { kind: 'release'; held: HeldAlertGroup }
  | { kind: 'discard'; held: HeldAlertGroup };

function shortDay(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function requestSubLine(r: ReviewRequest): string {
  const day = new Date(r.requestedAt);
  const sent = Number.isNaN(day.getTime()) ? '' : ` Sent ${day.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}.`;
  return `${r.organizationName ?? 'No organization'}${r.verified ? ' (verified)' : ''}.${sent}`;
}

function confirmTitle(c: Confirm | null): string {
  if (!c) return '';
  if (c.kind === 'approve') return `Publish ${c.request.name}?`;
  if (c.kind === 'decline') return `Decline ${c.request.name}?`;
  return c.kind === 'release' ? `Send the alerts for ${c.held.name}?` : `Discard the alerts for ${c.held.name}?`;
}

function confirmMessage(c: Confirm | null): string {
  if (c?.kind === 'approve') return 'It goes live for everyone and you cannot turn it back into a draft. Its owners get an email with the public link.';
  if (c?.kind === 'release') return `${people(c.held.people)} get one alert about ${plural(c.held.changes, 'change')}. Pressing it twice sends nothing more.`;
  if (c?.kind === 'discard') return 'Nobody is told about these changes. You cannot undo this.';
  return 'The owners get your note by email and see it on the festival.';
}

export default function AdminPublishRequestsScreen() {
  const t = useTokens();
  const styles = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const isAdmin = useAuthStore((s) => s.isAdmin);
  const organizerPlatform = useAuthStore((s) => s.user?.organizerPlatform);

  const [requests, setRequests] = useState<ReviewRequest[]>([]);
  const [held, setHeld] = useState<HeldAlertGroup[]>([]);
  const [recentEdits, setRecentEdits] = useState<ReviewQueue['recentEdits']>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [banner, setBanner] = useState<{ text: string; error: boolean } | null>(null);
  const [declineId, setDeclineId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState<Confirm | null>(null);

  const enabled = isAdmin && organizerPlatform !== false;
  const listRef = useNoticeScroll<FlatList<ReviewRequest>>(banner);

  const load = useCallback(async () => {
    try {
      const queue = await fetchReviewQueue();
      setRequests(Array.isArray(queue?.requests) ? queue.requests : []);
      setHeld(Array.isArray(queue?.held) ? queue.held : []);
      setRecentEdits(Array.isArray(queue?.recentEdits) ? queue.recentEdits : []);
      setError(false);
      setLoaded(true);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- load-once guard: nothing to fetch, so clear the initial loading flag.
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    load().finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [enabled, load]);

  const runConfirmed = useCallback(async () => {
    if (!confirm) return;
    setBusy(true);
    try {
      if (confirm.kind === 'release') {
        const sent = await releaseHeldAlerts(confirm.held.festivalId);
        setBanner({ text: `Sent ${plural(sent.released, 'alert')} to ${people(sent.people)}.`, error: false });
      } else if (confirm.kind === 'discard') {
        await discardHeldAlerts(confirm.held.festivalId);
        setBanner({ text: 'Discarded. Nobody was told.', error: false });
      } else if (confirm.kind === 'approve') {
        await publishFestival(confirm.request.festivalId);
        setBanner({ text: `${confirm.request.name} is live. The owners get an email.`, error: false });
      } else {
        await declinePublishRequest(confirm.request.festivalId, note.trim());
        setBanner({ text: 'Declined. The owners get the note by email.', error: false });
        setDeclineId(null);
        setNote('');
      }
      await load();
    } catch (err) {
      const fail = {
        approve: "Couldn't publish it. Open the festival to see what is missing.",
        decline: "Couldn't decline the request. Try again.",
        release: "Couldn't send the alerts. Try again.",
        discard: "Couldn't discard the alerts. Try again.",
      }[confirm.kind];
      setBanner({ text: mapErrorToUserMessage(err, fail), error: true });
    } finally {
      setConfirm(null);
      setBusy(false);
    }
  }, [confirm, note, load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  // The confirmed action stays in `confirm` until it finishes, so the pressed button can show its own progress.
  const isWorking = (kind: Confirm['kind'], festivalId: string) =>
    busy && confirm?.kind === kind && ('held' in confirm ? confirm.held.festivalId : confirm.request.festivalId) === festivalId;

  const header = <Stack.Screen options={{ headerShown: true, title: TITLE }} />;

  if (!enabled) {
    return (
      <View style={styles.screen}>
        <EmptyState
          icon="lock-closed-outline"
          title={isAdmin ? 'Publish review is off' : 'Admins only'}
          message={isAdmin ? 'The organizer platform is not turned on.' : 'This area is restricted to festival administrators.'}
        />
        {header}
      </View>
    );
  }

  if (loading) {
    return (
      <View style={styles.screen}>
        <LoadingState label="Loading publish requests" />
        {header}
      </View>
    );
  }

  // A failed refresh keeps the loaded queue and shows a banner; the full-screen error is for the first load only.
  if (error && !loaded) {
    return (
      <View style={styles.screen}>
        <LoadErrorState
          title="Couldn't load the queue"
          message="Something went wrong reaching the server."
          action={{ label: 'Try again', onPress: () => void load() }}
        />
        {header}
      </View>
    );
  }

  // Held alerts message attendees, so they lead the list whenever any are waiting.
  const heldSection = (
    <>
          <SectionLabel>Held alerts ({held.length})</SectionLabel>
          <Text style={styles.sub}>An organizer&apos;s save does not message attendees by itself. You send these alerts, or discard them.</Text>
          {held.length === 0 ? (
            <EmptyState icon="notifications-off-outline" title="No alerts are held." />
          ) : (
            held.map((h) => (
              <View key={h.festivalId} style={styles.card}>
                <Text style={styles.name}>{h.name}</Text>
                <Text style={styles.sub}>
                  {h.organizationName ?? 'No organization'}. {plural(h.changes, 'held change')}, {people(h.people)} would be told.
                </Text>
                {h.items.slice(0, HELD_LINES_SHOWN).map((item, i) => (
                  <Text key={i} style={styles.heldLine}>
                    {describeHeldChange(item)}
                  </Text>
                ))}
                {h.items.length > HELD_LINES_SHOWN ? <Text style={styles.heldLine}>and {h.items.length - HELD_LINES_SHOWN} more</Text> : null}
                <View style={styles.actions}>
                  <Button
                    label="Send alert"
                    loadingLabel="Sending…"
                    loading={isWorking('release', h.festivalId)}
                    style={styles.flexBtn}
                    disabled={busy}
                    onPress={() => setConfirm({ kind: 'release', held: h })}
                    accessibilityLabel={`Send the alerts for ${h.name}`}
                  />
                  <Button
                    label="Discard"
                    loadingLabel="Discarding…"
                    loading={isWorking('discard', h.festivalId)}
                    variant="secondary"
                    style={styles.flexBtn}
                    disabled={busy}
                    onPress={() => setConfirm({ kind: 'discard', held: h })}
                    accessibilityLabel={`Discard the alerts for ${h.name}`}
                  />
                </View>
              </View>
            ))
          )}
    </>
  );

  return (
    <View style={styles.screen}>
      <FlatList
        ref={listRef}
        data={requests}
        keyExtractor={(r) => r.festivalId}
        contentContainerStyle={[styles.scroll, { paddingBottom: Math.max(t.spacing[6], insets.bottom + t.spacing[2]) }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            tintColor={t.colors.accent.aqua}
            colors={[t.colors.accent.aqua]}
            progressBackgroundColor={t.colors.bg.secondary}
          />
        }
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            {banner ? (
              <View style={[styles.banner, banner.error ? styles.bannerError : styles.bannerOk]} accessibilityRole="alert" accessibilityLiveRegion="polite">
                <Text style={[styles.bannerText, banner.error && styles.bannerTextError]}>{banner.text}</Text>
              </View>
            ) : null}
            {error ? (
              <View style={[styles.banner, styles.bannerError]} accessibilityRole="alert" accessibilityLiveRegion="polite">
                <Text style={[styles.bannerText, styles.bannerTextError]}>{"Couldn't refresh the queue. What you see may be out of date."}</Text>
                <Button label={RETRY_LABEL} size="sm" variant="secondary" onPress={() => void onRefresh()} loading={refreshing} />
              </View>
            ) : null}
            {held.length > 0 ? heldSection : null}
            <SectionLabel>Review queue ({requests.length})</SectionLabel>
          </View>
        }
        renderItem={({ item: r }) => (
          <View style={styles.card}>
            <Text style={styles.name}>{r.name}</Text>
            <Text style={styles.sub}>{requestSubLine(r)}</Text>
            {declineId === r.festivalId ? (
              <View style={styles.block}>
                <LabeledTextInput
                  label="What should they change?"
                  value={note}
                  onChangeText={setNote}
                  maxLength={500}
                  multiline
                  hint="The owners read this note by email and on the festival."
                />
                <View style={styles.actions}>
                  <Button
                    label="Cancel"
                    variant="secondary"
                    style={styles.flexBtn}
                    onPress={() => {
                      setDeclineId(null);
                      setNote('');
                    }}
                  />
                  <Button
                    label="Decline"
                    loadingLabel="Declining…"
                    loading={isWorking('decline', r.festivalId)}
                    variant="dangerOutline"
                    style={styles.flexBtn}
                    disabled={note.trim().length === 0 || busy}
                    onPress={() => setConfirm({ kind: 'decline', request: r })}
                    accessibilityLabel={`Send decline for ${r.name}`}
                    accessibilityHint={note.trim().length === 0 ? 'Write a note to enable Decline' : undefined}
                  />
                </View>
              </View>
            ) : (
              <View style={styles.actions}>
                <Button
                  label="Preview"
                  variant="secondary"
                  style={styles.flexBtn}
                  onPress={() => router.push(`/admin/festival-preview?id=${encodeURIComponent(r.festivalId)}`)}
                  accessibilityLabel={`Preview ${r.name}`}
                />
                <Button
                  label="Approve"
                  loadingLabel="Publishing…"
                  loading={isWorking('approve', r.festivalId)}
                  style={styles.flexBtn}
                  disabled={busy}
                  onPress={() => setConfirm({ kind: 'approve', request: r })}
                  accessibilityLabel={`Approve ${r.name}`}
                />
                <Button
                  label="Decline"
                  variant="secondary"
                  style={styles.flexBtn}
                  disabled={busy}
                  onPress={() => {
                    setNote('');
                    setDeclineId(r.festivalId);
                  }}
                  accessibilityLabel={`Decline ${r.name}`}
                />
              </View>
            )}
          </View>
        )}
        ListEmptyComponent={<EmptyState icon="checkmark-done-outline" title="Nothing is waiting for review." />}
        ListFooterComponent={
          <View style={styles.footerBlock}>
            <SectionLabel>Recent organizer edits on live festivals ({recentEdits.length})</SectionLabel>
            {recentEdits.length === 0 ? (
              <Text style={styles.sub}>No organizer has changed a live festival in the last 14 days.</Text>
            ) : (
              recentEdits.map((edit) => (
                <View key={edit.id} style={styles.card}>
                  <Text style={styles.editLine}>
                    {edit.name}: {auditActionLabel(edit.action)}
                  </Text>
                  <Text style={styles.sub}>
                    {edit.organizationName ?? 'No organization'}. {shortDay(edit.createdAt)}.
                  </Text>
                  <Button
                    label="Open"
                    variant="secondary"
                    style={styles.flexBtn}
                    onPress={() => router.push(`/admin/festival-edit?id=${encodeURIComponent(edit.festivalId)}`)}
                    accessibilityLabel={`Open ${edit.name}`}
                  />
                </View>
              ))
            )}
            {held.length === 0 ? heldSection : null}
          </View>
        }
      />

      <ConfirmDialog
        visible={!!confirm && !busy}
        title={confirmTitle(confirm)}
        message={confirmMessage(confirm)}
        confirmLabel={{ approve: 'Publish', decline: 'Decline', release: 'Send alert', discard: 'Discard' }[confirm?.kind ?? 'approve']}
        destructive={confirm?.kind === 'decline' || confirm?.kind === 'discard'}
        onConfirm={() => void runConfirmed()}
        onCancel={() => setConfirm(null)}
      />
      {header}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  screen: { flex: 1, backgroundColor: t.colors.bg.primary },
  scroll: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    paddingHorizontal: t.spacing[4],
    gap: t.spacing[2],
  },
  headerBlock: { gap: t.spacing[2] },
  card: {
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    padding: t.spacing[4],
    gap: t.spacing[2],
  },
  name: { ...typeStyle('title', 600), color: t.colors.text.primary },
  sub: { ...typeStyle('caption'), color: t.colors.text.secondary },
  footerBlock: { gap: t.spacing[2], marginTop: t.spacing[4] },
  editLine: { ...typeStyle('body'), color: t.colors.text.primary },
  heldLine: { ...typeStyle('body'), color: t.colors.text.secondary },
  block: { gap: t.spacing[2] },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing[2] },
  flexBtn: { flexGrow: 1, flexBasis: 96, minHeight: 44 },
  banner: {
    borderRadius: t.radii.default,
    borderWidth: 1,
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    backgroundColor: t.colors.bg.secondary,
  },
  bannerOk: { borderColor: t.colors.accent.aqua },
  bannerError: { borderColor: t.colors.accent.coral },
  bannerText: { ...typeStyle('body'), color: t.colors.text.primary },
  bannerTextError: { color: t.colors.text.danger },
}));
