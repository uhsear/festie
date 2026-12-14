import { useCallback, useEffect, useState } from 'react';
import { View, Text, FlatList } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  declinePublishRequest,
  fetchReviewQueue,
  mapErrorToUserMessage,
  publishFestival,
  type ReviewRequest,
} from '@festie/shared/services';
import { useAuthStore } from '@festie/shared/stores';
import SectionLabel from '../../components/SectionLabel';
import EmptyState from '../../components/EmptyState';
import LoadErrorState from '../../components/LoadErrorState';
import LoadingState from '../../components/LoadingState';
import Button from '../../components/Button';
import { ConfirmDialog, LabeledTextInput, useNoticeScroll } from '../../components/admin';
import { makeStyles, typeStyle, useTokens } from '../../hooks/useTokens';

/**
 * Admin — Publish requests. The native mirror of the review queue in the web
 * admin (packages/web/src/components/admin/AdminReviewQueue.tsx), requests only
 * (held alerts and recent organizer edits stay on the web).
 *
 *   GET  /admin/organizations/review-queue         → requests
 *   POST /admin/festivals/:id/publish              → approve
 *   POST /admin/festivals/:id/publish/decline      → { note }
 *
 * Approve and Decline each go through a confirm step. Decline needs a note: the
 * owners read it. Hidden when ORGANIZER_PLATFORM_ENABLED is off
 * (user.organizerPlatform === false).
 *
 * Route: /admin/publish-requests.
 */

const TITLE = 'Publish requests';

function requestSubLine(r: ReviewRequest): string {
  const day = new Date(r.requestedAt);
  const sent = Number.isNaN(day.getTime()) ? '' : ` Sent ${day.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}.`;
  return `${r.organizationName ?? 'No organization'}${r.verified ? ' (verified)' : ''}.${sent}`;
}

export default function AdminPublishRequestsScreen() {
  const t = useTokens();
  const styles = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const isAdmin = useAuthStore((s) => s.isAdmin);
  const organizerPlatform = useAuthStore((s) => s.user?.organizerPlatform);

  const [requests, setRequests] = useState<ReviewRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ text: string; error: boolean } | null>(null);
  const [declineId, setDeclineId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState<{ kind: 'approve' | 'decline'; request: ReviewRequest } | null>(null);

  const enabled = isAdmin && organizerPlatform !== false;
  const listRef = useNoticeScroll<FlatList<ReviewRequest>>(banner);

  const load = useCallback(async () => {
    setError(false);
    try {
      const queue = await fetchReviewQueue();
      setRequests(Array.isArray(queue?.requests) ? queue.requests : []);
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
    const { kind, request } = confirm;
    setBusy(true);
    try {
      if (kind === 'approve') {
        await publishFestival(request.festivalId);
        setBanner({ text: `${request.name} is live. The owners get an email.`, error: false });
      } else {
        await declinePublishRequest(request.festivalId, note.trim());
        setBanner({ text: 'Declined. The owners get the note by email.', error: false });
        setDeclineId(null);
        setNote('');
      }
      await load();
    } catch (err) {
      const fail = kind === 'approve' ? "Couldn't publish it. Open the festival to see what is missing." : "Couldn't decline the request. Try again.";
      setBanner({ text: mapErrorToUserMessage(err, fail), error: true });
    } finally {
      setConfirm(null);
      setBusy(false);
    }
  }, [confirm, note, load]);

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

  if (error) {
    return (
      <View style={styles.screen}>
        <LoadErrorState
          title="Couldn't load the queue"
          message="Something went wrong reaching the server."
          action={{ label: 'Try again', onPress: () => { setLoading(true); void load().finally(() => setLoading(false)); } }}
        />
        {header}
      </View>
    );
  }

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
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            {banner ? (
              <View style={[styles.banner, banner.error ? styles.bannerError : styles.bannerOk]} accessibilityRole="alert" accessibilityLiveRegion="polite">
                <Text style={[styles.bannerText, banner.error && styles.bannerTextError]}>{banner.text}</Text>
              </View>
            ) : null}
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
                    variant="danger"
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
      />

      <ConfirmDialog
        visible={!!confirm && !busy}
        title={confirm?.kind === 'approve' ? `Publish ${confirm.request.name}?` : `Decline ${confirm?.request.name ?? ''}?`}
        message={
          confirm?.kind === 'approve'
            ? 'It goes live for everyone and you cannot turn it back into a draft. Its owners get an email with the public link.'
            : 'The owners get your note by email and see it on the festival.'
        }
        confirmLabel={confirm?.kind === 'approve' ? 'Publish' : 'Decline'}
        destructive={confirm?.kind === 'decline'}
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
