import { useCallback, useEffect, useState } from 'react';
import { View, Text, FlatList, RefreshControl } from 'react-native';
import AppPressable from '../../components/AppPressable';
import { Stack, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  artistTitle,
  decideArtistSuggestion,
  describeSuggestedChanges,
  fetchArtistSuggestions,
  mapErrorToUserMessage,
} from '@festie/shared/services';
import type { ArtistSuggestion } from '@festie/shared/services';
import { useAuthStore } from '@festie/shared/stores';
import EmptyState from '../../components/EmptyState';
import LoadErrorState from '../../components/LoadErrorState';
import LoadingState from '../../components/LoadingState';
import { ConfirmDialog, PromptDialog, useNoticeScroll } from '../../components/admin';
import { makeStyles, typeStyle, useTokens } from '../../hooks/useTokens';

/**
 * Admin: the organizer suggestions for artists (Organizations > Artist suggestions on the web). An organizer's
 * change to an artist that another organization or an admin-only festival also uses, and every organizer
 * Spotify change, waits here. Accepting applies it to the artist and every festival that lists it. Rejecting
 * sends the organization your note. Hidden when the organizer platform is off, as on the web.
 */

type Action = { kind: 'accept' | 'reject'; suggestion: ArtistSuggestion };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const day = (iso: string) => {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? '' : new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

export default function AdminArtistSuggestionsScreen() {
  const t = useTokens();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const isAdmin = useAuthStore((s) => s.isAdmin);
  const organizerPlatform = useAuthStore((s) => s.user?.organizerPlatform !== false);

  const [list, setList] = useState<ArtistSuggestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [action, setAction] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const listRef = useNoticeScroll<FlatList<ArtistSuggestion>>(notice);

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      setList(await fetchArtistSuggestions('pending'));
    } catch {
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    if (!isAdmin || !organizerPlatform) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- load-once guard: nothing to fetch for non-admins or with the organizer platform off.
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
  }, [isAdmin, organizerPlatform, load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const decide = async (note?: string) => {
    if (!action || busy) return;
    const { kind, suggestion } = action;
    // The reject dialog stays open until the request succeeds, so a failure keeps the typed note.
    if (kind === 'accept') setAction(null);
    setBusy(true);
    setNotice(null);
    setRejectError(null);
    try {
      const result = await decideArtistSuggestion(suggestion.id, kind, kind === 'reject' ? note : undefined);
      setNotice({
        text:
          kind === 'accept'
            ? result.festivalsUpdated === 0
              ? `Applied to ${artistTitle(suggestion.artist)}. No festival copies needed updating.`
              : `Applied to ${artistTitle(suggestion.artist)} and ${plural(result.festivalsUpdated, 'festival')}.`
            : 'Rejected. The organization sees your note.',
      });
      setAction(null);
    } catch (err) {
      const text = mapErrorToUserMessage(err, "Couldn't decide the suggestion. Reload the list and try again.");
      if (kind === 'reject') setRejectError(text);
      else setNotice({ text, error: true });
    } finally {
      await load();
      setBusy(false);
    }
  };

  const title = 'Artist suggestions';
  if (!isAdmin || !organizerPlatform) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title, headerShown: true }} />
        <EmptyState
          icon="lock-closed-outline"
          title={isAdmin ? 'Not available' : 'Admins only'}
          message={isAdmin ? 'Organizer suggestions are switched off.' : 'This area is restricted to festival administrators.'}
        />
      </View>
    );
  }
  if (loading) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title, headerShown: true }} />
        <LoadingState label="Loading the suggestions" />
      </View>
    );
  }
  if (loadError && list.length === 0) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title, headerShown: true }} />
        <LoadErrorState
          title="Couldn't load the suggestions"
          message="Something went wrong reaching the server."
          action={{ label: 'Try again', onPress: () => void load() }}
        />
      </View>
    );
  }

  const target = action?.suggestion;

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title, headerShown: true }} />
      <FlatList
        ref={listRef}
        data={list}
        keyExtractor={(s) => s.id}
        extraData={[busy]}
        contentContainerStyle={[styles.scroll, { paddingBottom: Math.max(t.spacing[8], insets.bottom + t.spacing[6]) }]}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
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
          <View style={styles.header}>
            <Text style={styles.coverage}>{`Artist suggestions (${list.length})`}</Text>
            <Text style={styles.emptyHint}>
              Until you decide, every festival keeps the artist&apos;s current details. Accepting changes the artist everywhere it plays.
            </Text>
            <AppPressable
              onPress={() => router.push('/admin/artists')}
              style={styles.secondaryBtn}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Open Artists"
            >
              <Text style={styles.secondaryBtnText}>Open Artists</Text>
            </AppPressable>
            {loadError ? (
              <View style={styles.toolbar}>
                <Text style={styles.noticeError} accessibilityRole="alert">{"Couldn't refresh the list. These may be out of date."}</Text>
                <AppPressable onPress={() => void load()} style={styles.secondaryBtn} accessibilityRole="button" accessibilityLabel="Try again">
                  <Text style={styles.secondaryBtnText}>Try again</Text>
                </AppPressable>
              </View>
            ) : null}
            {notice ? (
              <Text style={[styles.noticeText, notice.error ? styles.noticeError : null]} accessibilityRole="alert" accessibilityLiveRegion="polite">
                {notice.text}
              </Text>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <EmptyState icon="checkmark-circle-outline" title="No pending artist suggestions" message="Accepted and rejected ones are not listed. New organizer changes to shared artists appear here." />
        }
        renderItem={({ item: s }) => {
          const merged = !!s.artist.mergedInto;
          return (
            <View style={styles.card}>
              <Text style={styles.setName}>{artistTitle(s.artist)}</Text>
              <Text style={styles.stageName}>
                {`${s.organization?.name ?? 'An organization'}${s.createdBy ? `, sent by ${s.createdBy}` : ''}. ${day(s.createdAt)}. The artist is on ${plural(s.festivalCount, 'festival')}.`}
              </Text>
              {describeSuggestedChanges(s.changes).map((line) => (
                <Text key={line} style={styles.changeLine}>{`• ${line}`}</Text>
              ))}
              {merged ? <Text style={styles.noticeError}>This artist was merged into another one. Reject the suggestion.</Text> : null}
              <View style={styles.toolbar}>
                <AppPressable
                  onPress={() => setAction({ kind: 'accept', suggestion: s })}
                  disabled={busy || merged}
                  style={[styles.secondaryBtn, busy || merged ? styles.btnDisabled : null]}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={`Accept the change to ${artistTitle(s.artist)}`}
                  accessibilityState={{ disabled: busy || merged }}
                >
                  <Text style={styles.secondaryBtnText}>Accept</Text>
                </AppPressable>
                <AppPressable
                  onPress={() => setAction({ kind: 'reject', suggestion: s })}
                  disabled={busy}
                  style={[styles.secondaryBtn, styles.dangerBtn, busy ? styles.btnDisabled : null]}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={`Reject the change to ${artistTitle(s.artist)}`}
                  accessibilityState={{ disabled: busy }}
                >
                  <Text style={[styles.secondaryBtnText, styles.dangerBtnText]}>Reject</Text>
                </AppPressable>
              </View>
            </View>
          );
        }}
      />

      <ConfirmDialog
        visible={action?.kind === 'accept'}
        title={target ? `Change ${artistTitle(target.artist)}?` : ''}
        message={
          target
            ? `${describeSuggestedChanges(target.changes).join('. ')}. It changes the artist on ${plural(target.festivalCount, 'festival')}, past ones too.`
            : ''
        }
        confirmLabel="Accept"
        onCancel={() => setAction(null)}
        onConfirm={() => void decide()}
      />
      <PromptDialog
        visible={action?.kind === 'reject'}
        title={target ? `Reject the change to ${artistTitle(target.artist)}?` : ''}
        message={`${rejectError ? `${rejectError} Your note is kept. ` : ''}The organization reads your note, so write why. Reject stays off until you write one.`}
        label="Reject note"
        placeholder="Why is it rejected?"
        confirmLabel="Reject"
        required
        destructive
        onCancel={() => {
          setAction(null);
          setRejectError(null);
        }}
        onConfirm={(note) => void decide(note)}
      />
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
    paddingTop: t.spacing[3],
    gap: t.spacing[3],
  },
  header: { gap: t.spacing[3] },
  coverage: { ...typeStyle('body', 600), color: t.colors.text.primary },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing[2] },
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
  dangerBtn: { borderColor: t.colors.accent.coral },
  dangerBtnText: { color: t.colors.text.danger },
  btnDisabled: { opacity: 0.5 },
  card: {
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    padding: t.spacing[4],
    gap: t.spacing[2],
  },
  noticeText: { ...typeStyle('body', 600), color: t.colors.text.primary },
  noticeError: { ...typeStyle('caption'), color: t.colors.text.danger },
  emptyHint: { ...typeStyle('caption'), color: t.colors.text.muted },
  setName: { ...typeStyle('body', 600), color: t.colors.text.primary },
  stageName: { ...typeStyle('caption'), color: t.colors.text.muted },
  changeLine: { ...typeStyle('body'), color: t.colors.text.primary },
}));
