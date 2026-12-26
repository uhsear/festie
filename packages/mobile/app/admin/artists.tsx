import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, FlatList, RefreshControl, Linking } from 'react-native';
import AppPressable from '../../components/AppPressable';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  artistChangedText,
  artistDraftChanges,
  artistDraftClash,
  artistDraftHasChanges,
  artistDraftOn,
  askedArtistDraft,
  artistTitle,
  changeEverywhereText,
  changedArtistFrom,
  dropArtistDraft,
  fieldsToAsk,
  hasArtistEdits,
  keepNewerArtists,
  listDuplicateArtists,
  mapErrorToUserMessage,
  refreshStaleSpotifyDetails,
  replaceArtistRow,
  searchArtists,
  settleArtistDraft,
  typeInArtistDraft,
  updateArtist,
  verifyArtist,
} from '@festie/shared/services';
import type { AdminArtist, AdminArtistRow, ArtistDraft, ArtistTextField, HeldArtistDraft } from '@festie/shared/services';
import { useAuthStore } from '@festie/shared/stores';
import { isSafeExternalUrl, platformLabel } from '@festie/shared/utils';
import NoticeBanner from '../../components/admin/NoticeBanner';
import EmptyState from '../../components/EmptyState';
import LoadErrorState from '../../components/LoadErrorState';
import LoadingState from '../../components/LoadingState';
import TextField from '../../components/TextField';
import { ArtistMergePanel, ConfirmDialog, FilterChip, LabeledTextInput, useNoticeScroll, useUnsavedGuard } from '../../components/admin';
import { makeStyles, typeStyle, useTokens } from '../../hooks/useTokens';

/**
 * Admin: the global artist repository (the web Artists tab). Search every artist, or list the possible
 * duplicates, then tap a row to edit it, verify an organizer's artist or merge it into another. An edit changes
 * every festival that lists the artist, past ones too, so the first save of an artist on other festivals asks
 * "Change it everywhere?". Each row saves on its own. The Artist review queue and the organizer Artist
 * suggestions are separate screens, linked at the top. Spotify candidates are picked per festival on the web.
 *
 *   ?q=<name>  (optional) starts the search
 */

type Scope = 'all' | 'duplicates';
type Notice = { text: string; error?: boolean };

/** Typing in the search box waits this long, so a name is one request, not one per key. */
const SEARCH_DELAY_MS = 300;

export default function AdminArtistsScreen() {
  const t = useTokens();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const isAdmin = useAuthStore((s) => s.isAdmin);
  // Hidden only when the server says the organizer platform is off, as the web tab does.
  const organizerPlatform = useAuthStore((s) => s.user?.organizerPlatform !== false);
  const { q: initialQuery } = useLocalSearchParams<{ q?: string }>();

  const [artists, setArtists] = useState<AdminArtistRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [scope, setScope] = useState<Scope>('all');
  const [query, setQuery] = useState(typeof initialQuery === 'string' ? initialQuery : '');
  const [noLinksOnly, setNoLinksOnly] = useState(false);
  const [searching, setSearching] = useState(false);
  const [unverifiedOnly, setUnverifiedOnly] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, HeldArtistDraft>>({});
  const [asked, setAsked] = useState<Set<string>>(new Set());
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [mergeId, setMergeId] = useState<string | null>(null);
  // Key of the running request: 'save:<id>', 'verify:<id>' or 'stale'.
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  // Per-row result, so a save deep in the list is visible next to its buttons (the notice sits in the header).
  const [rowNote, setRowNote] = useState<{ id: string; text: string } | null>(null);
  const dismissNotice = useCallback(() => setNotice(null), []);
  const listRef = useNoticeScroll<FlatList<AdminArtistRow>>(notice, { keepPosition: true });

  // Each load takes a number. A reply that arrives after a newer load started is dropped.
  const latestLoad = useRef(0);
  const load = useCallback(async () => {
    const mine = ++latestLoad.current;
    setLoadError(false);
    setSearching(true);
    try {
      const list = scope === 'duplicates' ? await listDuplicateArtists() : await searchArtists(query.trim());
      if (mine === latestLoad.current) setArtists((shown) => keepNewerArtists(shown, list));
    } catch {
      if (mine === latestLoad.current) setLoadError(true);
    } finally {
      if (mine === latestLoad.current) setSearching(false);
    }
  }, [scope, query]);

  useEffect(() => {
    if (!isAdmin) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- load-once guard: non-admins have nothing to fetch, so clear the initial loading flag.
      setLoading(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(
      () => {
        void load().finally(() => {
          if (!cancelled) setLoading(false);
        });
      },
      scope === 'all' && query.trim() ? SEARCH_DELAY_MS : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isAdmin, load, scope, query]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const shown = useMemo(
    () => artists.filter((a) => (!noLinksOnly || a.linkCount === 0) && (!unverifiedOnly || a.verified === false)),
    [artists, noLinksOnly, unverifiedOnly],
  );
  const linked = artists.filter((a) => a.linkCount > 0).length;
  const confirming = artists.find((a) => a.id === confirmId) ?? null;
  const { leaveDialog } = useUnsavedGuard(hasArtistEdits(drafts, artists) && isAdmin);

  const draftOf = (artist: AdminArtistRow) => artistDraftOn(artist, drafts[artist.id]);
  const patchDraft = (artist: AdminArtistRow, patch: Partial<ArtistDraft>) =>
    setDrafts((d) => ({ ...d, [artist.id]: typeInArtistDraft(artist, d[artist.id], patch) }));

  /** Says what somebody else changed, once: the next save sends the typed text over it. */
  const askAgain = (artist: AdminArtist, clash: ArtistTextField[]) => {
    setDrafts((d) => askedArtistDraft(d, artist, clash));
    setNotice({ text: artistChangedText(artist, clash), error: true });
  };

  const save = async (artist: AdminArtistRow) => {
    const sent = draftOf(artist);
    const clash = fieldsToAsk(artist, drafts[artist.id]);
    if (clash.length > 0) return askAgain(artist, clash);
    setAsked((s) => new Set(s).add(artist.id));
    setBusy(`save:${artist.id}`);
    setNotice(null);
    setRowNote(null);
    try {
      const saved = await updateArtist(artist.id, artist.updatedAt, artistDraftChanges(artist, sent));
      setArtists((list) => replaceArtistRow(list, saved.artist));
      setDrafts((d) => {
        const held = d[artist.id];
        return held ? { ...d, [artist.id]: settleArtistDraft(artist, held, sent, saved.artist) } : d;
      });
      setNotice({ text: `Saved ${artist.name}.` });
      setRowNote({ id: artist.id, text: 'Saved' });
    } catch (err) {
      const current = changedArtistFrom(err);
      if (current) {
        // The new version comes in under what was typed (artistDraftOn), so the edit is not lost.
        setArtists((list) => replaceArtistRow(list, current));
        askAgain(current, artistDraftClash(sent, artist, current));
      } else {
        setNotice({ text: mapErrorToUserMessage(err, "Couldn't save. Try again."), error: true });
      }
    } finally {
      setBusy(null);
    }
  };

  const requestSave = (artist: AdminArtistRow) => {
    if (artist.alsoOn > 0 && !asked.has(artist.id)) setConfirmId(artist.id);
    else void save(artist);
  };

  const verify = async (artist: AdminArtistRow) => {
    setBusy(`verify:${artist.id}`);
    setNotice(null);
    setRowNote(null);
    try {
      const done = await verifyArtist(artist.id);
      setArtists((list) => replaceArtistRow(list, done));
      setNotice({ text: `Verified ${artist.name}.` });
      setRowNote({ id: artist.id, text: 'Verified' });
    } catch (err) {
      setNotice({ text: mapErrorToUserMessage(err, "Couldn't verify. Try again."), error: true });
    } finally {
      setBusy(null);
    }
  };

  const refreshStale = async () => {
    setBusy('stale');
    setNotice(null);
    try {
      const done = await refreshStaleSpotifyDetails();
      const more = done.rateLimited ? ' Spotify asked us to slow down: run it again later.' : '';
      setNotice({
        text: `Checked ${done.checked}: updated ${done.updated}, unchanged ${done.unchanged}, Spotify lookup failed for ${done.unavailable + done.failed}.${more}`,
      });
      await load();
    } catch (err) {
      setNotice({ text: mapErrorToUserMessage(err, "Couldn't refresh Spotify data. Try again."), error: true });
    } finally {
      setBusy(null);
    }
  };

  const header = (
    <View style={styles.header}>
      <Text style={styles.coverage}>
        {`${linked} of ${artists.length} ${artists.length === 1 ? 'artist has' : 'artists have'} a link.`}
      </Text>
      <View style={styles.toolbar}>
        {(
          [
            { label: 'All artists', active: scope === 'all', toggle: () => { setScope('all'); setMergeId(null); } },
            { label: 'Possible duplicates', active: scope === 'duplicates', toggle: () => { setScope('duplicates'); setMergeId(null); } },
            { label: 'No links', active: noLinksOnly, toggle: () => setNoLinksOnly((v) => !v) },
            { label: 'Unverified', active: unverifiedOnly, toggle: () => setUnverifiedOnly((v) => !v) },
          ] as const
        ).map(({ label, active, toggle }) => (
          <FilterChip
            key={label}
            label={label}
            active={active}
            onPress={toggle}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
          />
        ))}
      </View>
      {scope === 'all' && searching && !loading ? (
        <Text style={styles.emptyHint} accessibilityLiveRegion="polite">Searching…</Text>
      ) : null}
      <View style={styles.toolbar}>
        <AppPressable
          onPress={() => router.push('/admin/artist-review')}
          style={styles.secondaryBtn}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Open Artist review"
        >
          <Text style={styles.secondaryBtnText}>Open Artist review</Text>
        </AppPressable>
        {organizerPlatform ? (
          <AppPressable
            onPress={() => router.push('/admin/artist-suggestions')}
            style={styles.secondaryBtn}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Open Artist suggestions"
          >
            <Text style={styles.secondaryBtnText}>Open Artist suggestions</Text>
          </AppPressable>
        ) : null}
        <AppPressable
          onPress={() => void refreshStale()}
          disabled={busy !== null}
          style={[styles.secondaryBtn, busy !== null ? styles.btnDisabled : null]}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Refresh old Spotify data"
          accessibilityState={{ busy: busy === 'stale', disabled: busy !== null }}
        >
          <Text style={styles.secondaryBtnText}>{busy === 'stale' ? 'Refreshing…' : 'Refresh old Spotify data'}</Text>
        </AppPressable>
      </View>
      {loadError && artists.length > 0 ? (
        <View style={styles.toolbar}>
          <Text style={[styles.noticeText, styles.noticeError]} accessibilityRole="alert">{"Couldn't refresh the list."}</Text>
          <AppPressable onPress={() => void load()} style={styles.secondaryBtn} accessibilityRole="button" accessibilityLabel="Try again">
            <Text style={styles.secondaryBtnText}>Try again</Text>
          </AppPressable>
        </View>
      ) : null}
      {notice ? <NoticeBanner notice={notice} onDismiss={dismissNotice} /> : null}
    </View>
  );

  if (!isAdmin) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title: 'Artists', headerShown: true }} />
        <EmptyState icon="lock-closed-outline" title="Admins only" message="This area is restricted to festival administrators." />
      </View>
    );
  }

  if (loading) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title: 'Artists', headerShown: true }} />
        <LoadingState label="Loading artists" />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: 'Artists', headerShown: true }} />
      {/* Outside the list so the search box stays in reach on a long list. */}
      {scope === 'all' ? (
        <View style={styles.searchRow}>
        <TextField
          style={styles.search}
          value={query}
          onChangeText={(text) => { setQuery(text); setMergeId(null); }}
          placeholder="Search by name"
          placeholderTextColor={t.colors.text.placeholder}
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel="Search artists"
        />
        </View>
      ) : null}
      <FlatList
        ref={listRef}
        data={shown}
        keyExtractor={(a) => a.id}
        extraData={[openId, drafts, mergeId, busy]}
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
        ListHeaderComponent={header}
        ListEmptyComponent={
          loadError ? (
            <LoadErrorState
              title="Couldn't load artists"
              message="Something went wrong reaching the server."
              action={{ label: 'Try again', onPress: () => void load() }}
            />
          ) : (
            <Text style={styles.emptyHint}>
              {query.trim() && scope === 'all' ? `No artists match "${query.trim()}".` : unverifiedOnly ? 'No unverified artists to show.' : noLinksOnly ? 'Every artist has a link.' : scope === 'duplicates' ? 'No possible duplicates.' : 'No artists to show.'}
            </Text>
          )
        }
        renderItem={({ item: artist }) => {
          const open = openId === artist.id;
          const draft = draftOf(artist);
          const links = Object.entries(artist.links);
          const saving = busy === `save:${artist.id}`;
          const changed = artistDraftHasChanges(artist, draft);
          return (
            <View style={styles.card}>
              <AppPressable
                onPress={() => {
                  setOpenId(open ? null : artist.id);
                  if (open) setMergeId(null);
                }}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityState={{ expanded: open }}
                accessibilityLabel={`${artistTitle(artist)}${artist.verified === false ? ', unverified' : ''}, ${open ? 'collapse' : 'edit'}`}
              >
                <Text style={styles.setName}>{artistTitle(artist)}</Text>
                {artist.verified === false ? <Text style={styles.badge}>Unverified</Text> : null}
                <Text style={styles.stageName}>
                  {links.length === 0 ? 'No links' : links.map(([platform]) => platformLabel(platform)).join(', ')}
                  {artist.alsoOn > 0 ? ` · Also on ${artist.alsoOn} ${artist.alsoOn === 1 ? 'festival' : 'festivals'}` : ''}
                </Text>
              </AppPressable>

              {open ? (
                <View style={styles.artistBlock}>
                  {links.map(([platform, url]) => {
                    const removed = draft.removed.includes(platform);
                    return (
                      <View key={platform} style={styles.statusRow}>
                        {isSafeExternalUrl(url) ? (
                          <AppPressable
                            onPress={() => void Linking.openURL(url)}
                            style={styles.linkTarget}
                            accessibilityRole="link"
                            accessibilityLabel={`Open ${artist.name} on ${platformLabel(platform)}`}
                          >
                            <Text style={[styles.linkText, removed ? styles.struck : null]}>{platformLabel(platform)}</Text>
                          </AppPressable>
                        ) : (
                          <Text style={styles.statusText}>{platformLabel(platform)}</Text>
                        )}
                        <AppPressable
                          onPress={() =>
                            patchDraft(artist, {
                              removed: removed ? draft.removed.filter((p) => p !== platform) : [...draft.removed, platform],
                            })
                          }
                          style={styles.linkTarget}
                          accessibilityRole="button"
                          accessibilityLabel={`${removed ? 'Keep' : 'Remove'} ${platformLabel(platform)} link for ${artist.name}`}
                        >
                          <Text style={styles.linkText}>{removed ? 'Keep' : 'Remove'}</Text>
                        </AppPressable>
                      </View>
                    );
                  })}
                  <LabeledTextInput
                    label={`Name for ${artist.name}`}
                    value={draft.name}
                    onChangeText={(text) => patchDraft(artist, { name: text })}
                    placeholder="Artist name"
                    maxLength={300}
                    editable={busy === null}
                  />
                  <LabeledTextInput
                    label={`Add link for ${artist.name}`}
                    value={draft.addLink}
                    onChangeText={(text) => patchDraft(artist, { addLink: text })}
                    placeholder="Paste a link. Festie detects the platform."
                    keyboardType="url"
                    autoCapitalize="none"
                    editable={busy === null}
                  />
                  {artist.sameName || artist.label ? (
                    <LabeledTextInput
                      label={`Note to tell ${artist.name} apart`}
                      value={draft.label}
                      onChangeText={(text) => patchDraft(artist, { label: text })}
                      placeholder="For example UK or Berlin"
                      maxLength={40}
                      editable={busy === null}
                    />
                  ) : null}
                  {mergeId === artist.id ? (
                    <ArtistMergePanel
                      artist={artist}
                      suggested={artists.filter((other) => artist.duplicateOf?.includes(other.id))}
                      onMerged={(goneId) => {
                        setDrafts((d) => dropArtistDraft(d, goneId));
                        setOpenId(null);
                        setNotice({ text: 'Merged.' });
                        void load();
                      }}
                      onStale={() => void load()}
                      onClose={() => setMergeId(null)}
                    />
                  ) : null}
                  <View style={styles.toolbar}>
                    <AppPressable
                      onPress={() => requestSave(artist)}
                      disabled={busy !== null || !changed}
                      style={[styles.secondaryBtn, busy !== null || !changed ? styles.btnDisabled : null]}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel={`Save ${artist.name}`}
                      accessibilityState={{ busy: saving, disabled: busy !== null || !changed }}
                    >
                      <Text style={styles.secondaryBtnText}>{saving ? 'Saving…' : 'Save'}</Text>
                    </AppPressable>
                    <AppPressable
                      onPress={() => setMergeId(artist.id)}
                      disabled={busy !== null || mergeId === artist.id}
                      style={[styles.secondaryBtn, busy !== null || mergeId === artist.id ? styles.btnDisabled : null]}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel={`Merge ${artist.name} into another artist`}
                    >
                      <Text style={styles.secondaryBtnText}>Merge into…</Text>
                    </AppPressable>
                    {artist.verified === false ? (
                      <AppPressable
                        onPress={() => void verify(artist)}
                        disabled={busy !== null}
                        style={[styles.secondaryBtn, busy !== null ? styles.btnDisabled : null]}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                        accessibilityLabel={`Verify ${artist.name}`}
                        accessibilityState={{ busy: busy === `verify:${artist.id}`, disabled: busy !== null }}
                      >
                        <Text style={styles.secondaryBtnText}>{busy === `verify:${artist.id}` ? 'Verifying…' : 'Verify'}</Text>
                      </AppPressable>
                    ) : null}
                  </View>
                  {rowNote?.id === artist.id ? <Text style={styles.statusText}>{rowNote.text}</Text> : null}
                </View>
              ) : null}
            </View>
          );
        }}
      />

      {leaveDialog}
      <ConfirmDialog
        visible={confirming !== null}
        title="Change everywhere?"
        message={confirming ? changeEverywhereText(confirming.name, confirming.alsoOn) : ''}
        confirmLabel="Change everywhere"
        onCancel={() => setConfirmId(null)}
        onConfirm={() => {
          const target = confirming;
          setConfirmId(null);
          if (target) void save(target);
        }}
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
  searchRow: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[3],
  },
  search: {
    ...typeStyle('body'),
    minHeight: 44,
    borderWidth: 1,
    borderColor: t.colors.border.input,
    borderRadius: t.radii.default,
    paddingHorizontal: t.spacing[3],
    color: t.colors.text.primary,
    marginBottom: 0,
  },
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
    gap: t.spacing[3],
  },
  noticeText: { ...typeStyle('body', 600), color: t.colors.text.primary },
  noticeError: { color: t.colors.text.danger },
  emptyHint: { ...typeStyle('caption'), color: t.colors.text.muted },
  setName: { ...typeStyle('body', 600), color: t.colors.text.primary },
  badge: { ...typeStyle('caption', 600), color: t.colors.text.secondary },
  stageName: { ...typeStyle('caption'), color: t.colors.text.muted },
  artistBlock: { gap: t.spacing[2] },
  statusRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  statusText: { ...typeStyle('caption', 600), color: t.colors.text.secondary },
  linkText: { ...typeStyle('caption', 600), color: t.colors.accent.aqua },
  linkTarget: { minHeight: 44, minWidth: 44, justifyContent: 'center' },
  struck: { textDecorationLine: 'line-through' },
}));
