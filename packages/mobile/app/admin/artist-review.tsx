import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, RefreshControl, Linking } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ARTIST_REVIEW_KIND_LABEL,
  approveArtistReview,
  artistReviewApproveBody,
  fetchArtistReview,
  mapErrorToUserMessage,
  rejectArtistReview,
  withReauth,
} from '@festie/shared/services';
import { ApiClientError } from '@festie/shared/services/api';
import type { ArtistReviewItem } from '@festie/shared/services';
import { useAuthStore } from '@festie/shared/stores';
import { isHttpsUrl, isSafeExternalUrl } from '@festie/shared/utils';
import EmptyState from '../../components/EmptyState';
import LoadErrorState from '../../components/LoadErrorState';
import LoadingState from '../../components/LoadingState';
import { ConfirmDialog, LabeledTextInput, useNoticeScroll, useReauthPrompt } from '../../components/admin';
import { makeStyles, typeStyle, useTokens } from '../../hooks/useTokens';

/**
 * Admin: the artist review queue (the web Artist review tab). Researched link, merge and rename proposals,
 * approved or rejected one by one, each behind a confirm. A merge cannot be undone, so it also asks for a
 * recent password check. Importing a research batch is done on the web.
 */

const PAGE_SIZE = 25;

type Pending = { kind: 'approve'; item: ArtistReviewItem; candidateIndex: number; url?: string } | { kind: 'reject'; item: ArtistReviewItem };

function errorText(err: unknown): string {
  if (err instanceof ApiClientError && err.status === 409 && err.message) return `${err.message} Reload the list if it is stale.`;
  return mapErrorToUserMessage(err, "Couldn't save the decision. Try again.");
}

// 44pt tap target for a caption-size link (DESIGN.md touch targets).
const LINK_TARGET = { minHeight: 44, justifyContent: 'center' } as const;

function ExternalLink({ url, style }: { url: string; style: object }) {
  if (!isSafeExternalUrl(url)) return <Text style={style}>{url}</Text>;
  return (
    <TouchableOpacity
      onPress={() => void Linking.openURL(url)}
      style={LINK_TARGET}
      accessibilityRole="link"
      accessibilityLabel={`Open ${url}`}
    >
      <Text style={style}>{url}</Text>
    </TouchableOpacity>
  );
}

export default function AdminArtistReviewScreen() {
  const t = useTokens();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const isAdmin = useAuthStore((s) => s.isAdmin);
  const { ask, reauthDialog } = useReauthPrompt();

  const [items, setItems] = useState<ArtistReviewItem[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  // A page change keeps the list mounted, so scroll position and focus stay; only the first load shows the full-screen spinner.
  const [paging, setPaging] = useState(false);
  const loadedOnce = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const [selected, setSelected] = useState<Record<string, number>>({});
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const listRef = useNoticeScroll<FlatList<ArtistReviewItem>>(notice);

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      const page = await fetchArtistReview('pending', PAGE_SIZE, offset);
      if (page.items.length === 0 && page.total > 0 && offset > 0) {
        // The last row of the last page was decided: step back to the last page that still has rows.
        setOffset(Math.floor((page.total - 1) / PAGE_SIZE) * PAGE_SIZE);
        return;
      }
      setItems(page.items);
      setTotal(page.total);
    } catch {
      setLoadError(true);
    }
  }, [offset]);

  useEffect(() => {
    if (!isAdmin) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- load-once guard: non-admins have nothing to fetch, so clear the initial loading flag.
      setLoading(false);
      return;
    }
    let cancelled = false;
    if (loadedOnce.current) setPaging(true);
    else setLoading(true);
    load().finally(() => {
      loadedOnce.current = true;
      if (!cancelled) {
        setLoading(false);
        setPaging(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isAdmin, load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const run = async () => {
    if (!pending) return;
    const action = pending;
    setPending(null);
    setBusy(true);
    setNotice(null);
    const { item } = action;
    try {
      if (action.kind === 'approve') {
        const body = artistReviewApproveBody(item, { candidateIndex: action.candidateIndex, ...(action.url ? { url: action.url } : {}) });
        const result = await withReauth(() => approveArtistReview(item.id, body), ask, { retryWrongPassword: true });
        if (result === null) return;
        setNotice({
          text: `Applied to ${item.artistName}. ${result.festivalsUpdated} ${result.festivalsUpdated === 1 ? 'festival' : 'festivals'} updated.`,
        });
      } else {
        await rejectArtistReview(item.id, notes[item.id]?.trim() || undefined);
        setNotice({ text: `Rejected ${item.artistName}.` });
      }
      await load();
    } catch (err) {
      setNotice({ text: errorText(err), error: true });
      await load();
    } finally {
      setBusy(false);
    }
  };

  const title = 'Artist review';
  if (!isAdmin) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title, headerShown: true }} />
        <EmptyState icon="lock-closed-outline" title="Admins only" message="This area is restricted to festival administrators." />
      </View>
    );
  }
  if (loading) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title, headerShown: true }} />
        <LoadingState label="Loading the review queue" />
      </View>
    );
  }
  if (loadError && items.length === 0) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title, headerShown: true }} />
        <LoadErrorState
          title="Couldn't load the review queue"
          message="Something went wrong reaching the server."
          action={{ label: 'Try again', onPress: () => void load() }}
        />
      </View>
    );
  }

  const goToPage = (next: number) => {
    setOffset(next);
    // The pager is under the rows: show the top of the new page, not the bottom of the old one.
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  };

  const pendingItem = pending?.item;
  const merging = pendingItem?.kind === 'merge';

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title, headerShown: true }} />
      <FlatList
        ref={listRef}
        data={items}
        keyExtractor={(i) => i.id}
        extraData={[selected, typed, notes, busy]}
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
            <Text style={styles.coverage}>{`Artist review (${total})`}</Text>
            <TouchableOpacity
              onPress={() => router.push('/admin/artists')}
              style={styles.secondaryBtn}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Open the Artists screen"
            >
              <Text style={styles.secondaryBtnText}>Open Artists</Text>
            </TouchableOpacity>
            {loadError ? (
              <View style={styles.toolbar}>
                <Text style={styles.noticeError} accessibilityRole="alert">{"Couldn't refresh the list."}</Text>
                <TouchableOpacity onPress={() => void load()} style={styles.secondaryBtn} accessibilityRole="button" accessibilityLabel="Try again">
                  <Text style={styles.secondaryBtnText}>Try again</Text>
                </TouchableOpacity>
              </View>
            ) : null}
            {notice ? (
              <Text
                style={[styles.noticeText, notice.error ? styles.noticeError : null]}
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
              >
                {notice.text}
              </Text>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <EmptyState
            icon="checkmark-circle-outline"
            title="Nothing is waiting for review"
            message="To import a research batch, open Artist review on the web."
          />
        }
        ListFooterComponent={
          total > PAGE_SIZE ? (
            <View style={styles.toolbar}>
              <TouchableOpacity
                onPress={() => goToPage(Math.max(0, offset - PAGE_SIZE))}
                disabled={offset === 0 || busy || paging}
                style={[styles.secondaryBtn, offset === 0 || busy || paging ? styles.btnDisabled : null]}
                accessibilityRole="button"
                accessibilityLabel="Previous page"
              >
                <Text style={styles.secondaryBtnText}>Previous</Text>
              </TouchableOpacity>
              {paging ? (
                <Text style={styles.emptyHint} accessibilityRole="progressbar" accessibilityLabel="Loading the page">Loading…</Text>
              ) : (
                <Text style={styles.emptyHint}>{`${offset + 1} to ${offset + items.length} of ${total}`}</Text>
              )}
              <TouchableOpacity
                onPress={() => goToPage(offset + PAGE_SIZE)}
                disabled={offset + items.length >= total || busy || paging}
                style={[styles.secondaryBtn, offset + items.length >= total || busy || paging ? styles.btnDisabled : null]}
                accessibilityRole="button"
                accessibilityLabel="Next page"
              >
                <Text style={styles.secondaryBtnText}>Next</Text>
              </TouchableOpacity>
            </View>
          ) : undefined
        }
        renderItem={({ item }) => {
          const index = selected[item.id] ?? 0;
          const typedUrl = typed[item.id]?.trim() ?? '';
          const needsLink = item.kind === 'link';
          const link = typedUrl || item.candidates[index]?.spotifyUrl || '';
          const badTyped = typedUrl !== '' && !isHttpsUrl(typedUrl);
          const canApprove = !busy && !badTyped && (!needsLink || !!link);
          return (
            <View style={styles.card}>
              <Text style={styles.setName}>{item.artistName}</Text>
              <Text style={styles.stageName}>{`${ARTIST_REVIEW_KIND_LABEL[item.kind]} · ${item.festival || 'Any festival'}`}</Text>
              {item.kind !== 'link' && item.proposed.to ? <Text style={styles.stageName}>{`${item.proposed.from} to ${item.proposed.to}`}</Text> : null}
              {item.note ? <Text style={styles.stageName}>{item.note}</Text> : null}
              {item.merge ? <Text style={styles.stageName}>{`Merges ${item.merge.loserName} into ${item.merge.survivorName}`}</Text> : null}
              {item.current ? (
                <Text style={styles.stageName}>
                  {`Now: ${item.current.name}${item.kind === 'link' ? ` (Spotify: ${item.current.spotifyUrl ?? 'none'})` : ''}`}
                </Text>
              ) : null}

              {item.candidates.length === 0 && needsLink ? <Text style={styles.emptyHint}>No candidate. Type a link to approve one.</Text> : null}
              {item.candidates.map((candidate, i) => (
                <View key={`${candidate.spotifyUrl}-${i}`} style={styles.candidate}>
                  {needsLink ? (
                    <TouchableOpacity
                      onPress={() => {
                        setSelected((s) => ({ ...s, [item.id]: i }));
                        setTyped((s) => ({ ...s, [item.id]: '' }));
                      }}
                      style={styles.radioRow}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: !typedUrl && index === i }}
                      accessibilityLabel={`Use candidate ${i + 1} for ${item.artistName}`}
                    >
                      <View style={[styles.radio, !typedUrl && index === i ? styles.radioOn : null]} />
                      <Text style={styles.statusText}>{`${candidate.confidence} confidence`}</Text>
                    </TouchableOpacity>
                  ) : (
                    <Text style={styles.statusText}>{`${candidate.confidence} confidence`}</Text>
                  )}
                  {candidate.spotifyUrl ? <ExternalLink url={candidate.spotifyUrl} style={styles.linkText} /> : null}
                  {candidate.otherUrls.map((url) => (
                    <ExternalLink key={url} url={url} style={styles.linkText} />
                  ))}
                  {candidate.evidence ? <Text style={styles.stageName}>{candidate.evidence}</Text> : null}
                </View>
              ))}

              {needsLink ? (
                <LabeledTextInput
                  label={`Or type a link for ${item.artistName}`}
                  value={typed[item.id] ?? ''}
                  onChangeText={(text) => setTyped((s) => ({ ...s, [item.id]: text }))}
                  placeholder="https://open.spotify.com/artist/..."
                  keyboardType="url"
                  autoCapitalize="none"
                  maxLength={500}
                  editable={!busy}
                  error={badTyped ? 'Type a link that starts with https://.' : null}
                />
              ) : null}
              <LabeledTextInput
                label={`Reject note for ${item.artistName} (optional)`}
                value={notes[item.id] ?? ''}
                onChangeText={(text) => setNotes((s) => ({ ...s, [item.id]: text }))}
                placeholder="Reject note (optional)"
                maxLength={500}
                editable={!busy}
              />
              <View style={styles.toolbar}>
                <TouchableOpacity
                  onPress={() => setPending({ kind: 'approve', item, candidateIndex: index, ...(typedUrl ? { url: typedUrl } : {}) })}
                  disabled={!canApprove}
                  style={[styles.secondaryBtn, !canApprove ? styles.btnDisabled : null]}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={`Approve ${item.artistName}`}
                  accessibilityState={{ disabled: !canApprove }}
                >
                  <Text style={styles.secondaryBtnText}>Approve</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setPending({ kind: 'reject', item })}
                  disabled={busy}
                  style={[styles.secondaryBtn, busy ? styles.btnDisabled : null]}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={`Reject ${item.artistName}`}
                  accessibilityState={{ disabled: busy }}
                >
                  <Text style={styles.secondaryBtnText}>Reject</Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        }}
      />

      <ConfirmDialog
        visible={pending !== null}
        title={pending ? `${pending.kind === 'approve' ? (merging ? 'Merge' : 'Approve') : 'Reject'} ${pendingItem?.artistName}?` : ''}
        message={
          pending?.kind === 'reject'
            ? 'The proposal leaves the queue. Nothing changes on the artist.'
            : merging
              ? `This merges ${pendingItem?.merge?.loserName ?? 'the artist'} into ${pendingItem?.merge?.survivorName ?? 'the one that holds the link'}, on ${pendingItem?.festivalCount ?? 0} ${pendingItem?.festivalCount === 1 ? 'festival' : 'festivals'}, past ones too. It cannot be undone. You will be asked for your password.`
              : 'This changes the artist on every festival that lists it, past ones too.'
        }
        confirmLabel={pending?.kind === 'reject' ? 'Reject' : merging ? 'Merge' : 'Approve'}
        destructive={pending?.kind === 'reject' || merging}
        onCancel={() => setPending(null)}
        onConfirm={() => void run()}
      />
      {reauthDialog}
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
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: t.spacing[2] },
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
  card: {
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    padding: t.spacing[4],
    gap: t.spacing[2],
  },
  candidate: { gap: t.spacing[1] },
  noticeText: { ...typeStyle('body', 600), color: t.colors.text.primary },
  noticeError: { color: t.colors.text.danger },
  emptyHint: { ...typeStyle('caption'), color: t.colors.text.muted },
  setName: { ...typeStyle('body', 600), color: t.colors.text.primary },
  stageName: { ...typeStyle('caption'), color: t.colors.text.muted },
  statusText: { ...typeStyle('caption', 600), color: t.colors.text.secondary },
  linkText: { ...typeStyle('caption', 600), color: t.colors.accent.aqua },
  radioRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: t.spacing[2] },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: t.colors.border.input },
  radioOn: { borderColor: t.colors.accent.aqua, backgroundColor: t.colors.accent.aqua },
}));
