import { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, FlatList, RefreshControl, Linking } from 'react-native';
import AppPressable from '../../components/AppPressable';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  api,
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
  listFestivalArtists,
  mapErrorToUserMessage,
  replaceArtistRow,
  settleArtistDraft,
  typeInArtistDraft,
  updateArtist,
  verifyArtist,
} from '@festie/shared/services';
import type { AdminArtist, AdminArtistRow, ArtistDraft, ArtistTextField, HeldArtistDraft } from '@festie/shared/services';
import { useAuthStore } from '@festie/shared/stores';
import { isSafeExternalUrl, platformLabel } from '@festie/shared/utils';
import EmptyState from '../../components/EmptyState';
import LoadErrorState from '../../components/LoadErrorState';
import LoadingState from '../../components/LoadingState';
import NoticeBanner from '../../components/admin/NoticeBanner';
import SpotifyCandidatesPanel from '../../components/admin/SpotifyCandidatesPanel';
import { ArtistMergePanel, ConfirmDialog, FilterChip, LabeledTextInput, useNoticeScroll, useUnsavedGuard } from '../../components/admin';
import { makeStyles, typeStyle, useTokens } from '../../hooks/useTokens';

/**
 * Admin: the Artists screen for one festival. Lists the artists on its sets and announced names,
 * rows with no links first. Tap a row to add or remove a link or change the note. An edit changes
 * every festival that lists the artist, past ones too, so the first save of an artist on other
 * festivals asks "Change it everywhere?". Each row saves on its own. It is a separate screen from
 * the festival editor. Verify and merge work here as on the Artists screen.
 * "Find Spotify links" opens the candidate picker for the artists that have no Spotify link.
 *
 *   ?id=<festivalId>  (required)
 */

type Notice = { text: string; error?: boolean };

const HEADER_TITLE = 'Festival artists';

type Show = 'all' | 'nolinks' | 'unverified';
const SHOW_OPTIONS: { key: Show; label: string }[] = [
  { key: 'all', label: 'All artists' },
  { key: 'nolinks', label: 'No links' },
  { key: 'unverified', label: 'Unverified' },
];

export default function FestivalArtistsScreen() {
  const t = useTokens();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const isAdmin = useAuthStore((s) => s.isAdmin);
  const { id } = useLocalSearchParams<{ id?: string }>();
  const festivalId = typeof id === 'string' && id.length > 0 ? id : null;

  const [artists, setArtists] = useState<AdminArtistRow[] | null>(null);
  const [loading, setLoading] = useState(!!festivalId);
  const [loadError, setLoadError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [show, setShow] = useState<Show>('all');
  const [nameFilter, setNameFilter] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, HeldArtistDraft>>({});
  const [asked, setAsked] = useState<Set<string>>(new Set());
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [mergeId, setMergeId] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  // Key of the running request: 'save:<artistId>' or 'verify:<artistId>'.
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  // Per-row result, so a save deep in the list shows next to its buttons (the notice sits in the header).
  const [rowNote, setRowNote] = useState<{ id: string; text: string } | null>(null);
  const [festivalName, setFestivalName] = useState<string | null>(null);
  const dismissNotice = useCallback(() => setNotice(null), []);
  const scrollRef = useNoticeScroll<FlatList<AdminArtistRow>>(notice, { keepPosition: true });

  const load = useCallback(async () => {
    if (!festivalId) return;
    setLoadError(false);
    try {
      const list = await listFestivalArtists(festivalId);
      setArtists((shown) => keepNewerArtists(shown ?? [], list));
      // The name only labels the screen: a failed lookup leaves the plain title.
      api.get<{ name?: string }>(`/admin/festivals/${festivalId}`).then((f) => setFestivalName(f.name || null), () => undefined);
    } catch {
      setLoadError(true);
    }
  }, [festivalId]);

  useEffect(() => {
    if (!isAdmin || !festivalId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- load-once guard: nothing to fetch for non-admins / missing id; clear the initial loading flag.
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
  }, [isAdmin, festivalId, load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const shown = useMemo(() => {
    const needle = nameFilter.trim().toLowerCase();
    return (artists ?? []).filter((a) => (show === 'all' || (show === 'nolinks' ? a.linkCount === 0 : a.verified === false)) && (!needle || artistTitle(a).toLowerCase().includes(needle)));
  }, [artists, show, nameFilter]);
  const linked = (artists ?? []).filter((a) => a.linkCount > 0).length;
  const confirming = (artists ?? []).find((a) => a.id === confirmId) ?? null;
  const { leaveDialog } = useUnsavedGuard(hasArtistEdits(drafts, artists ?? []) && isAdmin);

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
      setArtists((list) => replaceArtistRow(list ?? [], saved.artist));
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
        setArtists((list) => replaceArtistRow(list ?? [], current));
        askAgain(current, artistDraftClash(sent, artist, current));
      } else {
        setNotice({ text: mapErrorToUserMessage(err, "Couldn't save. Try again."), error: true });
      }
    } finally {
      setBusy(null);
    }
  };

  const verify = async (artist: AdminArtistRow) => {
    setBusy(`verify:${artist.id}`);
    setNotice(null);
    setRowNote(null);
    try {
      const done = await verifyArtist(artist.id);
      setArtists((list) => replaceArtistRow(list ?? [], done));
      setNotice({ text: `Verified ${artist.name}.` });
      setRowNote({ id: artist.id, text: 'Verified' });
    } catch (err) {
      setNotice({ text: mapErrorToUserMessage(err, "Couldn't verify. Try again."), error: true });
    } finally {
      setBusy(null);
    }
  };

  const requestSave = (artist: AdminArtistRow) => {
    if (artist.alsoOn > 0 && !asked.has(artist.id)) setConfirmId(artist.id);
    else void save(artist);
  };

  if (!isAdmin) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title: HEADER_TITLE, headerShown: true }} />
        <EmptyState
          icon="lock-closed-outline"
          title="Admins only"
          message="This area is restricted to festival administrators."
        />
      </View>
    );
  }

  if (!festivalId) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title: HEADER_TITLE, headerShown: true }} />
        <EmptyState
          icon="musical-notes-outline"
          title="No festival selected"
          message="Open the admin festival list, then choose Artists."
        />
      </View>
    );
  }

  if (loading) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title: HEADER_TITLE, headerShown: true }} />
        <LoadingState label="Loading artists" />
      </View>
    );
  }

  if (!artists) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title: HEADER_TITLE, headerShown: true }} />
        <LoadErrorState
          title="Couldn't load artists"
          message="Something went wrong reaching the server."
          action={{ label: 'Try again', onPress: () => void load() }}
        />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: HEADER_TITLE, headerShown: true }} />
      <FlatList
        ref={scrollRef}
        data={shown}
        keyExtractor={(a) => a.id}
        extraData={[openId, drafts, busy, mergeId, rowNote]}
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={[styles.scroll, { paddingBottom: Math.max(t.spacing[8], insets.bottom + t.spacing[6]) }]}
        keyboardShouldPersistTaps="handled"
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
        {festivalName ? <Text style={styles.stageName}>{festivalName}</Text> : null}
        {artists.length > 0 ? (
          <Text style={styles.coverage}>
            {`${linked} of ${artists.length} ${artists.length === 1 ? 'artist has' : 'artists have'} a link.`}
          </Text>
        ) : null}

        <LabeledTextInput label="Find an artist" value={nameFilter} onChangeText={setNameFilter} placeholder="Artist name" autoCapitalize="none" />

        <View style={styles.toolbar} accessibilityRole="radiogroup">
          {SHOW_OPTIONS.map(({ key, label }) => (
            <FilterChip
              key={key}
              label={label}
              active={show === key}
              onPress={() => setShow(key)}
              accessibilityRole="radio"
              accessibilityState={{ checked: show === key }}
              accessibilityLabel={`Show artists: ${label}`}
            />
          ))}
        </View>

        {picking ? (
          <SpotifyCandidatesPanel festivalId={festivalId} onApplied={() => void load()} onClose={() => setPicking(false)} />
        ) : artists.some((a) => !a.links.spotify) ? (
          <AppPressable onPress={() => setPicking(true)} style={styles.secondaryBtn} accessibilityRole="button" accessibilityLabel="Find Spotify links">
            <Text style={styles.secondaryBtnText}>Find Spotify links</Text>
          </AppPressable>
        ) : null}

        {loadError ? (
          <View style={styles.card} accessibilityRole="alert">
            <Text style={[styles.noticeText, styles.noticeError]}>{"Couldn't refresh the artists."}</Text>
            <AppPressable onPress={() => void load()} style={styles.secondaryBtn} accessibilityRole="button" accessibilityLabel="Try again">
              <Text style={styles.secondaryBtnText}>Try again</Text>
            </AppPressable>
          </View>
        ) : null}

        {notice ? <NoticeBanner notice={notice} onDismiss={dismissNotice} /> : null}
          </View>
        }
        ListEmptyComponent={
          <Text style={styles.emptyHint}>{nameFilter.trim() ? `No artists match "${nameFilter.trim()}".` : show === 'nolinks' ? 'Every artist has a link.' : show === 'unverified' ? 'Every artist is verified.' : 'No artists yet.'}</Text>
        }
        renderItem={({ item: artist }) => {
            const open = openId === artist.id;
            const draft = draftOf(artist);
            const links = Object.entries(artist.links);
            const saving = busy === `save:${artist.id}`;
            return (
              <View key={artist.id} style={styles.card}>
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
                  {artist.verified === false ? <Text style={styles.stageName}>Unverified</Text> : null}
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
                        onMerged={(goneId) => {
                          setDrafts((d) => dropArtistDraft(d, goneId));
                          setOpenId(null);
                          setMergeId(null);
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
                        disabled={busy !== null || !artistDraftHasChanges(artist, draft)}
                        style={[styles.secondaryBtn, busy !== null || !artistDraftHasChanges(artist, draft) ? styles.btnDisabled : null]}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                        accessibilityLabel={`Save ${artist.name}`}
                        accessibilityState={{ busy: saving, disabled: busy !== null || !artistDraftHasChanges(artist, draft) }}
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
  screen: {
    flex: 1,
    backgroundColor: t.colors.bg.primary,
  },
  header: { gap: t.spacing[3] },
  scroll: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[3],
    gap: t.spacing[3],
  },
  coverage: {
    ...typeStyle('body', 600),
    color: t.colors.text.primary,
  },
  toolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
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
  secondaryBtnText: {
    ...typeStyle('caption', 600),
    color: t.colors.accent.aqua,
  },
  btnDisabled: {
    opacity: 0.5,
  },
  card: {
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    padding: t.spacing[4],
    gap: t.spacing[3],
  },
  noticeText: {
    ...typeStyle('body', 600),
    color: t.colors.text.primary,
  },
  noticeError: {
    color: t.colors.text.danger,
  },
  emptyHint: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  setName: {
    ...typeStyle('body', 600),
    color: t.colors.text.primary,
  },
  stageName: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  artistBlock: {
    gap: t.spacing[2],
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  statusText: {
    ...typeStyle('caption', 600),
    color: t.colors.text.secondary,
  },
  linkText: {
    ...typeStyle('caption', 600),
    color: t.colors.accent.aqua,
  },
  linkTarget: {
    minHeight: 44,
    minWidth: 44,
    justifyContent: 'center',
  },
  struck: {
    textDecorationLine: 'line-through',
  },
}));
